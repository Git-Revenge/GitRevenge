package git

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

// CommitTemplate is the message commit.template starts a commit from (#1237). Only the user's
// own config counts, system and global: a repository's could name any file on the computer and
// have its text put in the commit box. The file is read only when it's a plain file that no link
// leads to, and it's only ever read: nothing runs it, or hands it to another program.
type CommitTemplate struct {
	// Path is the file the user's config names, as git resolves it: ~ expanded, and a relative
	// path taken from the repository's top folder. Empty when their config names none.
	Path string `json:"path"`
	// Summary and Body are the message the template starts: its first line, and the lines
	// after the blank one under it. Comment lines aren't part of it.
	Summary string `json:"summary"`
	Body    string `json:"body"`
	// Notes are the template's comment lines without the comment character: guidance for
	// writing the message, never part of it.
	Notes []string `json:"notes"`
	// Problem says why the file Path names isn't used, when it isn't: it isn't there, a link
	// leads to it, or it isn't a plain text file.
	Problem string `json:"problem"`
}

// Untouched reports whether msg is still the template's message, give or take spacing and blank
// lines: committing it would say nothing the template didn't. git refuses such a commit, and so
// does the app. A template with no message, only comment lines, is never untouched: an empty
// message is refused anyway.
func (t CommitTemplate) Untouched(msg string) bool {
	w := words(t.Summary + "\n" + t.Body)
	return w != "" && words(msg) == w
}

// words is s line by line, with each line's spacing at the ends, and blank lines, left out.
func words(s string) string {
	var lines []string
	for l := range strings.SplitSeq(s, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			lines = append(lines, l)
		}
	}
	return strings.Join(lines, "\n")
}

// templateLimit is the largest template read: a message's starting text is a few lines.
const templateLimit = 64 << 10

// CommitTemplate reads the commit template the user's own config names. It doesn't fail: a
// template that can't be used says why in Problem, and with none named, all is empty.
func (r *Repo) CommitTemplate(ctx context.Context) CommitTemplate {
	p := r.ownTemplatePath(ctx)
	if p == "" {
		return CommitTemplate{}
	}
	t := CommitTemplate{Path: p}
	text, problem := readTemplate(p)
	if problem != "" {
		t.Problem = problem
		return t
	}
	t.Summary, t.Body, t.Notes = splitTemplate(text, r.commentPrefix(ctx))
	return t
}

// ownTemplatePath is commit.template from system and global config, the last one set, as git
// resolves a path: with ~ expanded, and a relative one taken from the repository's top folder,
// where git commit runs. The repository's own config, and anything it includes, isn't read; nor
// is the app's own command-line value, which keeps git itself from reading any (baseArgs).
func (r *Repo) ownTemplatePath(ctx context.Context) string {
	out, err := r.Read(ctx, "config", "--show-scope", "--type=path", "-z", "--get-all", "commit.template")
	if err != nil {
		return "" // not set anywhere, or config git can't read
	}
	// -z ends the scope and the value each with a NUL.
	f := strings.Split(string(out), "\x00")
	var p string
	for i := 0; i+1 < len(f); i += 2 {
		if f[i] == "system" || f[i] == "global" {
			p = f[i+1]
		}
	}
	if p == "" {
		return ""
	}
	p = filepath.FromSlash(p)
	if !filepath.IsAbs(p) {
		p = filepath.Join(r.dir, p)
	}
	return filepath.Clean(p)
}

// commentPrefix is what starts a comment line: core.commentChar, or core.commentString, which
// is the same setting; "#" when neither is set. With "auto", git picks a character no line of
// the message starts with, so no line of a template is a comment, and the prefix is "".
func (r *Repo) commentPrefix(ctx context.Context) string {
	prefix := "#"
	out, err := r.Read(ctx, "config", "-z", "--get-regexp", `^core\.comment(char|string)$`)
	if err != nil {
		return prefix
	}
	// -z ends each entry with a NUL, and puts a newline between the key and the value. The
	// last one set wins.
	for entry := range strings.SplitSeq(string(out), "\x00") {
		if _, value, ok := strings.Cut(entry, "\n"); ok && value != "" {
			prefix = value
		}
	}
	if prefix == "auto" {
		return ""
	}
	return prefix
}

// readTemplate reads the template at p, a clean absolute path, or says why it won't.
func readTemplate(p string) (text, problem string) {
	if runtime.GOOS == "windows" && !onLocalDrive(p) {
		return "", "Only a template on a drive letter, such as C:, is read: reading a path like this one can connect to another computer."
	}
	at, err := linkOnTheWay(p)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return "", "It isn't there."
	case err != nil:
		return "", fmt.Sprintf("It can't be read: %v.", err)
	case at == p:
		return "", "It's a link, which can lead anywhere. Name the file itself in commit.template."
	case at != "":
		return "", fmt.Sprintf("A folder on the way to it, %s, is a link, which can lead anywhere. Name the file by a path without links in commit.template.", at)
	}
	before, err := os.Lstat(p)
	if err != nil {
		return "", fmt.Sprintf("It can't be read: %v.", err)
	}
	// A folder, a device, a pipe or a socket: not something to read a message from, and a pipe
	// could keep the read waiting forever.
	if before.Mode().Type()&(fs.ModeDir|fs.ModeDevice|fs.ModeCharDevice|fs.ModeNamedPipe|fs.ModeSocket) != 0 {
		return "", "It isn't a plain file."
	}
	// Opening a pipe would wait for something to write to it; non-blocking, it doesn't. A plain
	// file reads the same either way.
	f, err := os.OpenFile(p, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return "", fmt.Sprintf("It can't be read: %v.", err)
	}
	defer func() { _ = f.Close() }()
	info, err := f.Stat()
	if err != nil {
		return "", fmt.Sprintf("It can't be read: %v.", err)
	}
	if !PlainFile(info) {
		return "", "It isn't a plain file."
	}
	// Something put in its place since it was looked at, such as a link, isn't read either.
	if !os.SameFile(before, info) {
		return "", "It changed while it was being read."
	}
	tooBig := fmt.Sprintf("It's larger than %d KB, too large for a message's starting text.", templateLimit>>10)
	if info.Size() > templateLimit {
		return "", tooBig
	}
	b, err := io.ReadAll(io.LimitReader(f, templateLimit+1))
	if err != nil {
		return "", fmt.Sprintf("It can't be read: %v.", err)
	}
	if len(b) > templateLimit {
		return "", tooBig
	}
	if bytes.IndexByte(b, 0) >= 0 {
		return "", "It isn't text."
	}
	return string(b), ""
}

// onLocalDrive reports whether p, a clean absolute Windows path, is on a drive letter: not
// \\server\share, which reading connects to and offers your Windows sign-in, and not \\.\ or
// \\?\, which name devices and paths Windows takes as they are.
func onLocalDrive(p string) bool {
	v := filepath.VolumeName(p)
	return len(v) == 2 && v[1] == ':'
}

// linkOnTheWay returns the first part of p, a clean absolute path, that is a link, from the top
// folder down to p itself; "" when none is.
func linkOnTheWay(p string) (string, error) {
	vol := filepath.VolumeName(p)
	at := vol + string(filepath.Separator)
	for part := range strings.SplitSeq(p[len(vol):], string(filepath.Separator)) {
		if part == "" {
			continue
		}
		at = filepath.Join(at, part)
		info, err := os.Lstat(at)
		if err != nil {
			return "", err
		}
		if LeadsElsewhere(at, info) {
			return at, nil
		}
	}
	return "", nil
}

// LeadsElsewhere reports whether the item at p, as Lstat describes it, is a link: a symbolic
// link, or a junction, a folder Windows makes stand for another. Go calls a junction only
// irregular, as it does the placeholder cloud storage leaves for a file, which is the file;
// only a link has somewhere it leads to read.
func LeadsElsewhere(p string, info fs.FileInfo) bool {
	switch {
	case info.Mode()&fs.ModeSymlink != 0:
		return true
	case info.Mode()&fs.ModeIrregular != 0:
		_, err := os.Readlink(p)
		return err == nil
	}
	return false
}

// PlainFile reports whether info, from Stat or an open file's Stat, is a file whose contents can
// be read as they are: not a folder, a pipe, a device or a socket. On Windows Go calls a file
// irregular when another program keeps a mark on it, as cloud storage does on the placeholder it
// leaves for a file, which still reads as the file.
func PlainFile(info fs.FileInfo) bool {
	return info.Mode().IsRegular() || runtime.GOOS == "windows" && info.Mode().Type() == fs.ModeIrregular
}

// splitTemplate takes a template's text apart: its message, as a summary and a body, and its
// comment lines, the ones that start with prefix (none when it's ""). Lines keep their spacing,
// so a summary such as "[ABC-123] " is left ready to type after.
func splitTemplate(text, prefix string) (summary, body string, notes []string) {
	// Notepad starts a file with a byte order mark, and Windows ends lines with CR LF.
	text = strings.ReplaceAll(strings.TrimPrefix(text, "\ufeff"), "\r\n", "\n")
	var message []string
	for line := range strings.SplitSeq(text, "\n") {
		if note, ok := strings.CutPrefix(line, prefix); ok && prefix != "" {
			notes = append(notes, strings.TrimRight(strings.TrimPrefix(note, " "), " \t"))
			continue
		}
		message = append(message, line)
	}
	message = trimBlankLines(message)
	if len(message) > 0 {
		summary = message[0]
		body = strings.Join(trimBlankLines(message[1:]), "\n")
	}
	return summary, body, trimBlankLines(notes)
}

// trimBlankLines drops the blank lines at the start and end of lines.
func trimBlankLines(lines []string) []string {
	for len(lines) > 0 && strings.TrimSpace(lines[0]) == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}
