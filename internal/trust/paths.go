package trust

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// Some settings name a file git reads, or a place it reaches, as it works: an ignore file it
// reads on every status, the key file signing reads, a bundle it copies in before a fetch. In a
// repository's own config, one that leads to another computer makes git connect there, and on
// Windows the system signs in to that computer as the user; one that leads to a device or a pipe
// can keep git waiting. Those are asked about (settings.txt's ask:notplain kinds). A plain file
// or folder on this computer, or nothing yet, isn't: projects suggest
// blame.ignoreRevsFile = .git-blame-ignore-revs, for one.
//
// Nothing is opened to find out. A path on this computer is looked at with Lstat, a part at a
// time; one on another computer isn't looked at at all, since on Windows even a look connects.

// base is the folder git reads a relative path in p's config from: the working folder it runs
// in, or the git folder when there's none.
func (p place) base() string {
	if p.workTree != "" {
		return p.workTree
	}
	return p.gitDir
}

// plainPath reports whether a path a repository's config names, read as git reads it, leads to
// a file or folder on this computer through no link, or to nothing yet. base is the folder a
// relative path is read from.
func plainPath(value, base string) bool {
	// git takes this mark off, which only says a missing file is fine, and reads the rest.
	v := strings.TrimPrefix(value, ":(optional)")
	windows := runtime.GOOS == "windows"
	switch {
	case v == "" || v == "/dev/null" || windows && strings.EqualFold(v, "nul"):
		// No file, or the empty device, which Git for Windows reads /dev/null as.
		return true
	case windows && (strings.HasPrefix(v, `\`) || strings.HasPrefix(v, "/")):
		// \\server\share and //server/share; the devices, \\.\ and \\?\; \??\, which Windows
		// takes as it is; or the top of whichever drive git runs on. Asked about as written.
		return false
	case windows && strings.Contains(afterDrive(v), ":"):
		// A drive's current folder (C:x), or a stream inside a file (x:y).
		return false
	}
	var p string
	switch {
	case v == "~" || strings.HasPrefix(v, "~/"):
		home, err := os.UserHomeDir()
		if err != nil {
			return false
		}
		p = filepath.Join(home, filepath.FromSlash(strings.TrimPrefix(v[1:], "/")))
	case strings.HasPrefix(v, "~") || strings.HasPrefix(v, "%(prefix)/"):
		// Another user's home folder, or where git is installed: not followed.
		return false
	default:
		p = filepath.FromSlash(v)
		if !filepath.IsAbs(p) {
			p = filepath.Join(base, p)
		}
	}
	return plainPlace(base, filepath.Clean(p))
}

// plainURL reports whether an address a repository's config names is a server's (an http,
// https, ssh or git URL), which is where such settings point, or else, for a path or a file://
// URL, leads to a file or folder on this computer as plainPath says.
func plainURL(value, base string) bool {
	if runtime.GOOS == "windows" && (strings.HasPrefix(value, `\`) || strings.HasPrefix(value, "/")) {
		return false
	}
	dir, network, ok := remoteFolder(base, value)
	switch {
	case !ok:
		return true
	case network:
		return false
	}
	return plainPlace(base, dir)
}

// plainPlace reports whether p, a clean absolute path, leads to a file or folder through no
// link, or to nothing yet: not to a device or a pipe. When p is in base, the parts below base
// are the ones the repository's config chose, and they are what's looked at; otherwise every
// part is, from the top of the drive.
func plainPlace(base, p string) bool {
	rel, err := filepath.Rel(base, p)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		top := filepath.VolumeName(p) + string(filepath.Separator)
		if rel, err = filepath.Rel(top, p); err != nil {
			return false
		}
		base = top
	}
	parts := strings.Split(rel, string(filepath.Separator))
	for _, part := range parts {
		// On Windows a device's name, such as CON or COM1, is the device in any folder, even
		// one that isn't there.
		if part != "" && part != "." && !filepath.IsLocal(part) {
			return false
		}
	}
	at := base
	for _, part := range parts {
		if part == "" || part == "." {
			continue
		}
		at = filepath.Join(at, part)
		info, err := os.Lstat(at)
		switch {
		case errors.Is(err, fs.ErrNotExist):
			// Nothing there yet: git finds no file.
			return true
		case err != nil || git.LeadsElsewhere(at, info):
			return false
		case info.IsDir():
			continue
		}
		// A file ends the path.
		return git.PlainFile(info)
	}
	return true
}

// afterDrive returns a Windows path without the drive and separator that start it, as C:\ does.
func afterDrive(v string) string {
	if len(v) >= 3 && driveLetter(v) && (v[2] == '\\' || v[2] == '/') {
		return v[3:]
	}
	return v
}

// literalKey reports whether user.signingKey holds an SSH key written out in full, as git takes
// one: not a file at all.
func literalKey(value string) bool {
	return strings.HasPrefix(value, "key::") || strings.HasPrefix(value, "ssh-")
}

// readSmall reads a small file the scan needs from a git folder, such as a .git file naming a
// git folder, or false when it isn't a plain file of at most limit bytes. A pipe would keep the
// read waiting for something to write to it, and a device such as /dev/zero would never end, so
// neither is read: opened without waiting, a pipe is seen for what it is.
func readSmall(p string, limit int64) ([]byte, bool) {
	if info, err := os.Stat(p); err != nil || !git.PlainFile(info) || info.Size() > limit {
		return nil, false
	}
	f, err := os.OpenFile(p, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, false
	}
	defer func() { _ = f.Close() }()
	// Something put in its place since it was looked at isn't read either.
	if info, err := f.Stat(); err != nil || !git.PlainFile(info) {
		return nil, false
	}
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(b)) > limit {
		return nil, false
	}
	return b, true
}

// plainSharedIndexes reports whether every shared part of a split index in gitDir, which git
// reads along with the index, is a plain file.
func plainSharedIndexes(gitDir string) bool {
	entries, err := os.ReadDir(gitDir)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if !strings.HasPrefix(e.Name(), "sharedindex.") {
			continue
		}
		if info, err := os.Stat(filepath.Join(gitDir, e.Name())); err != nil || !git.PlainFile(info) {
			return false
		}
	}
	return true
}

// workTreeOf finds the working folder whose own settings are in the git folder gitDir: a
// linked working tree's, from the gitdir file git keeps there ("<working folder>/.git"), or
// the main one's, around .git; "" when it can't tell.
func workTreeOf(gitDir string) string {
	if data, ok := readSmall(filepath.Join(gitDir, "gitdir"), 4096); ok {
		if p := strings.TrimSpace(string(data)); p != "" {
			if !filepath.IsAbs(p) {
				// Written relative to the git folder (worktree.useRelativePaths).
				p = filepath.Join(gitDir, p)
			}
			return filepath.Dir(filepath.Clean(p))
		}
	}
	if filepath.Base(gitDir) == ".git" {
		return filepath.Dir(gitDir)
	}
	return ""
}
