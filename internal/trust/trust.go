// Package trust finds what a repository would make git run.
//
// git takes orders from a repository's own .git/config and hooks: a program to run whenever
// files are checked for changes, a filter for every file read, a command to connect with.
// A clone never brings these along, so in a cloned repository they are the user's own. A
// repository that arrives with its .git folder already made (an archive, a shared folder, a
// USB stick) can hold whatever its maker put there, and git's own guard, safe.directory, only
// asks who owns the folder.
//
// Scan reads the config and lists the hooks before git has run anything they could act on.
// It knows which settings are harmless (settings.txt) and asks about the rest, so a setting it
// has never heard of is asked about, not let through. It reads the repositories nested inside
// the one opened too, since git runs commands in those as well.
package trust

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// Finding is one thing a repository would make git run, or that the scan can't vouch for.
type Finding struct {
	// Kind is "config" for a setting, "hook" for a hook script, or "nested" for nested
	// repositories the scan didn't get to.
	Kind string `json:"kind"`
	// Name is the setting's key, or the hook's file name.
	Name string `json:"name"`
	// Value is the setting's value; empty for a hook.
	Value string `json:"value"`
	// Why says what it does, to finish the sentence "This …".
	Why string `json:"why"`
	// Where says which nested repository, submodule's git folder or linked worktree it's
	// in, as a path from the repository's top with slashes; "" for the repository itself.
	// For a finding in the folder a remote points at, it's that folder as the remote's URL
	// names it.
	Where string `json:"where"`
	// Remote names the remote whose folder, on this computer, the finding is in: pushing to it
	// runs git there, and its hooks. When RemoteSetting is set, it's instead the setting that
	// names the folder itself, as branch.main.pushRemote = ../server.git does.
	Remote        string `json:"remote,omitempty"`
	RemoteSetting bool   `json:"remoteSetting,omitempty"`
	// RemoteOf says whose remote it is, as Where says it for a finding in that repository: ""
	// for the repository opened, or a nested repository, a submodule's git folder or a linked
	// worktree's own settings. A push pushes submodules to their own remotes first when
	// push.recurseSubmodules says so.
	RemoteOf string `json:"remoteOf,omitempty"`
}

// lfsFilter is what `git lfs install --local` writes: Git LFS's own filter, not a stranger's.
var lfsFilter = map[string][]string{
	"filter.lfs.clean":   {"git-lfs clean -- %f"},
	"filter.lfs.smudge":  {"git-lfs smudge -- %f", "git-lfs smudge --skip -- %f"},
	"filter.lfs.process": {"git-lfs filter-process", "git-lfs filter-process --skip"},
}

// lfsHooks are the hooks Git LFS installs, by file name.
var lfsHooks = []string{"pre-push", "post-checkout", "post-commit", "post-merge"}

// hookWhen says when git runs a hook, for the common ones.
var hookWhen = map[string]string{
	"pre-commit":            "runs when you commit",
	"prepare-commit-msg":    "runs when you commit",
	"commit-msg":            "runs when you commit",
	"post-commit":           "runs after you commit",
	"pre-push":              "runs when you push",
	"post-checkout":         "runs when you check out a branch",
	"post-merge":            "runs after a merge or a pull",
	"pre-rebase":            "runs when you rebase",
	"post-rewrite":          "runs after a rebase or an amend",
	"pre-merge-commit":      "runs when you merge",
	"reference-transaction": "runs whenever a branch or tag changes, including on fetch",
	"post-index-change":     "runs whenever staged files change",
	"fsmonitor-watchman":    "runs when files are checked for changes, if it's switched on",
	"pre-auto-gc":           "runs when git tidies the repository",
	"post-applypatch":       "runs after a patch is applied",
	"pre-applypatch":        "runs when a patch is applied",
	"applypatch-msg":        "runs when a patch is applied",
}

// receiveHooks are the hooks git runs in a repository that's pushed to, and when. In the folder
// a remote points at, they're the ones a push runs.
var receiveHooks = map[string]string{
	"pre-receive":           "runs when you push to it",
	"update":                "runs when you push to it",
	"proc-receive":          "runs when you push to it",
	"push-to-checkout":      "runs when you push to it",
	"reference-transaction": "runs when you push to it",
	"post-receive":          "runs after you push to it",
	"post-update":           "runs after you push to it",
}

// maxPlaces is how many repositories the scan reads: the one opened, those nested in it and
// its submodules' git folders. A repository with more is asked about, not half read in
// silence. A test lowers it.
var maxPlaces = 1000

// The scan's other limits.
const (
	// maxDepth is how deep repositories nested in nested repositories are followed.
	maxDepth = 8
	// maxModuleDirs is how many folders under .git/modules are looked into.
	maxModuleDirs = 20000
	// scanners is how many are read at once: each is a git process or two.
	scanners = 8
)

// place is one repository's files, as the scan reads them.
type place struct {
	// where names it in a finding: "" for the repository opened.
	where string
	// gitDir is its git folder, and common the one its config and hooks are in: the same
	// folder except for a linked worktree.
	gitDir, common string
	// workTree is its working folder, or "" for a submodule's git folder that has none yet.
	workTree string
	// remote names the remote whose folder this is, for a repository a remote points at, and
	// remoteSetting and remoteOf are as a Finding has them.
	remote        string
	remoteSetting bool
	remoteOf      string
}

// remoteURL is somewhere a repository's own settings or files would send a push: a remote's
// URL, or a setting that names a folder in place of a remote.
type remoteURL struct {
	// key is the setting or file that names it, name the remote it's for, or the setting's
	// key when setting is true, and url what git reads as the URL.
	key, name, url string
	setting        bool
	// of is where the repository it's from is, as place.where says it, and base the folder a
	// relative path in url is read from: that repository's top.
	of, base string
}

// scanner is one run of Scan.
type scanner struct {
	ctx    context.Context
	runner *git.Runner
	// root is the working folder of the repository opened.
	root string

	mu     sync.Mutex
	seen   map[string]bool
	places int
	// over is set once the scan has met more than it reads.
	over bool
	// formats is each git folder's object format when its config names one ("sha256").
	formats map[string]string
	// empty holds the empty git folders the indexes are listed from, by object format.
	empty map[string]string
	// remotes are where the repositories read would push: the one opened, those nested in it,
	// its submodules' git folders and its linked worktrees.
	remotes []remoteURL
	// remoteNames are the remotes the opened repository's config and files give a URL, which
	// a linked worktree's own settings may name.
	remoteNames map[string]bool
}

// Scan lists what the repository at root, whose git folders are gitDir and commonDir, would
// make git run, and what of its settings the scan can't vouch for: in its own config (and a
// worktree's config.worktree) and hook scripts, in the repositories nested inside it that git
// runs commands in, in the git folders of its submodules, and in its linked worktrees'
// settings. gitDir and commonDir are the same folder except in a linked worktree. Git LFS's
// own filter and hooks aren't listed.
//
// Nothing a repository names is run to find out, and git is never run with a repository's own
// settings in force. git reads each config file as data, from a folder outside the repository.
// The nested repositories are found by listing each index, which git reads as data too, from
// an empty git folder of the scan's own (see gitlinks).
func Scan(ctx context.Context, runner *git.Runner, root, gitDir, commonDir string) ([]Finding, error) {
	s := &scanner{ctx: ctx, runner: runner, root: root, seen: map[string]bool{}, formats: map[string]string{}, empty: map[string]string{}}
	defer s.cleanUp()
	top := place{gitDir: gitDir, common: commonDir, workTree: root}
	s.claim(top)
	found, err := s.read(top)
	if err != nil {
		return nil, err
	}
	// A linked worktree's own settings are in force once it's opened, and opening it later
	// isn't asked about: its repository is trusted by then.
	found = append(found, s.worktrees(top)...)
	// The repositories nested inside it, whatever its own settings say: a finding in the
	// repository itself mustn't keep one in a nested repository out of sight.
	rest := s.nested([]place{top}, 0)
	// The git folders of submodules, checked out or not: `git submodule update` checks one
	// out, and runs its hooks.
	rest = append(rest, s.modules(commonDir)...)
	// A remote that's a folder on this computer: pushing to it runs its hooks. A push pushes
	// submodules to their own remotes first when push.recurseSubmodules says so, so theirs
	// count as the repository's own do.
	own, others := s.remotesFrom()
	found = append(found, s.remoteFolders(own)...)
	rest = append(rest, s.remoteFolders(others)...)
	slices.SortStableFunc(rest, func(a, b Finding) int { return strings.Compare(a.Where, b.Where) })
	found = append(found, rest...)
	if s.over {
		found = append(found, Finding{Kind: "nested", Why: "holds more nested repositories than Git Revenge reads before it opens one"})
	}
	return found, nil
}

// claim counts a place towards the scan's limit and reports whether it's new and within it.
func (s *scanner) claim(p place) bool {
	key := filepath.Clean(p.gitDir)
	if resolved, err := filepath.EvalSymlinks(key); err == nil {
		key = resolved
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.seen[key] {
		return false
	}
	if s.places >= maxPlaces {
		s.over = true
		return false
	}
	s.seen[key] = true
	s.places++
	return true
}

// read lists what one repository's own config and hooks would run. An error is one reading
// the repository opened: a nested one that can't be read is a finding, since git would be run
// in it whatever it holds.
func (s *scanner) read(p place) (found []Finding, err error) {
	files := []string{filepath.Join(p.common, "config")}
	if wt := filepath.Join(p.gitDir, "config.worktree"); !slices.Contains(files, wt) {
		files = append(files, wt)
	}
	var all [][2]string
	for _, f := range files {
		entries, rerr := readConfig(s.ctx, s.runner, f)
		if rerr != nil {
			if p.where == "" {
				return nil, rerr
			}
			return []Finding{{Kind: "config", Name: filepath.Base(f), Why: "is a git config file the app couldn't read", Where: p.where}}, nil
		}
		all = append(all, entries...)
		for _, e := range entries {
			if e[0] == "extensions.objectformat" {
				s.mu.Lock()
				s.formats[p.gitDir] = strings.ToLower(strings.TrimSpace(e[1]))
				s.mu.Unlock()
			}
			if why := s.why(e[0], e[1], p); why != "" {
				found = append(found, Finding{Kind: "config", Name: e[0], Value: e[1], Why: why, Where: p.where, Remote: p.remote, RemoteSetting: p.remoteSetting, RemoteOf: p.remoteOf})
			}
		}
	}
	// Where it would push. The folder a remote points at is only read for what a push to it
	// runs: it doesn't push on from there.
	if p.remote == "" {
		rms, names, unread := s.remotesOf(p, all, nil, true)
		found = append(found, unread...)
		s.mu.Lock()
		s.remotes = append(s.remotes, rms...)
		if p.where == "" {
			s.remoteNames = names
		}
		s.mu.Unlock()
	}
	hooks, herr := os.ReadDir(filepath.Join(p.common, "hooks"))
	if herr != nil && !os.IsNotExist(herr) {
		if p.where == "" {
			return nil, herr
		}
		hooks = nil
	}
	for _, h := range hooks {
		name := h.Name()
		if h.IsDir() || strings.HasSuffix(name, ".sample") {
			continue
		}
		if slices.Contains(lfsHooks, name) && isLFSHook(filepath.Join(p.common, "hooks", name), name) {
			continue
		}
		why := hookWhen[name]
		if p.remote != "" {
			// Only a push runs anything in the folder a remote points at.
			if why = receiveHooks[name]; why == "" {
				continue
			}
		} else if why == "" {
			why = receiveHooks[name]
			if why == "" {
				why = "is a hook script git may run"
			}
		}
		found = append(found, Finding{Kind: "hook", Name: name, Why: why, Where: p.where, Remote: p.remote, RemoteSetting: p.remoteSetting, RemoteOf: p.remoteOf})
	}
	return found, nil
}

// maxOldRemotes is how many files the scan reads from each of a git folder's remotes and
// branches folders.
const maxOldRemotes = 200

// remotesOf lists where a repository's own config entries and files would send a push, as git
// reads them:
//   - each remote's URLs and push URLs;
//   - a remote with no URL, whose name git takes as its URL;
//   - the remotes the older files .git/remotes/<name> and .git/branches/<name> define, which git
//     still reads for a remote its config gives no URL (and `git remote` doesn't list);
//   - a push target or upstream (branch.<name>.pushRemote, remote.pushDefault,
//     branch.<name>.remote) that names none of those, which git takes as a URL:
//     branch.main.pushRemote = ../server.git pushes there.
//
// known are remotes another config gives a URL, as a linked worktree's settings may name the
// remotes its repository's config has. names are the remotes found here with a URL, and
// unread the files git would read that the scan couldn't. files says to read the older
// files: a linked worktree has its repository's.
func (s *scanner) remotesOf(p place, entries [][2]string, known map[string]bool, files bool) (rms []remoteURL, names map[string]bool, unread []Finding) {
	base := p.workTree
	if base == "" {
		base = p.gitDir
	}
	names = map[string]bool{}
	bare := map[string]bool{}
	var targets [][2]string
	for _, e := range entries {
		section, sub, variable, ok := splitKey(e[0])
		switch {
		case !ok || section != "remote" && section != "branch":
		case section == "remote" && sub != "":
			if variable != "url" && variable != "pushurl" {
				bare[sub] = true
				continue
			}
			names[sub] = true
			rms = append(rms, remoteURL{key: e[0], name: sub, url: e[1], of: p.where, base: base})
		case section == "remote" && variable == "pushdefault", section == "branch" && sub != "" && (variable == "pushremote" || variable == "remote"):
			targets = append(targets, e)
		}
	}
	has := func(name string) bool { return names[name] || known[name] }
	var old []remoteURL
	if files {
		old, unread = s.oldRemotes(p)
	}
	for _, o := range old {
		if !has(o.name) {
			o.of, o.base = p.where, base
			rms = append(rms, o)
			names[o.name] = true
		}
	}
	for _, name := range slices.Sorted(maps.Keys(bare)) {
		if !has(name) {
			rms = append(rms, remoteURL{key: "remote." + name, name: name, url: name, of: p.where, base: base})
			names[name] = true
		}
	}
	for _, t := range targets {
		if v := strings.TrimSpace(t[1]); v != "" && v != "." && !has(v) {
			rms = append(rms, remoteURL{key: t[0], name: t[0], url: v, setting: true, of: p.where, base: base})
		}
	}
	return rms, names, unread
}

// oldRemotes reads the remotes a git folder defines in the files git kept them in before they
// were settings: a "URL:" line for each URL in remotes/<name>, and the URL before any "#" in
// branches/<name>. git only looks for a name with no slash in it, so subfolders don't count.
func (s *scanner) oldRemotes(p place) (rms []remoteURL, unread []Finding) {
	for _, folder := range []string{"remotes", "branches"} {
		entries, err := os.ReadDir(filepath.Join(p.common, folder))
		if err != nil {
			continue
		}
		if len(entries) > maxOldRemotes {
			s.mu.Lock()
			s.over = true
			s.mu.Unlock()
			entries = entries[:maxOldRemotes]
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			key := ".git/" + folder + "/" + e.Name()
			data, ok := readSmall(filepath.Join(p.common, folder, e.Name()), 64<<10)
			if !ok {
				unread = append(unread, Finding{Kind: "config", Name: key, Why: "is a file naming a remote that the app couldn't read", Where: p.where})
				continue
			}
			for i, line := range strings.Split(string(data), "\n") {
				line = strings.TrimRight(line, " \t\r")
				switch {
				case folder == "branches" && i == 0:
					if url, _, _ := strings.Cut(strings.TrimSpace(line), "#"); url != "" {
						rms = append(rms, remoteURL{key: key, name: e.Name(), url: url})
					}
				case folder == "remotes" && strings.HasPrefix(line, "URL:"):
					if url := strings.TrimLeft(line[len("URL:"):], " \t"); url != "" {
						rms = append(rms, remoteURL{key: key, name: e.Name(), url: url})
					}
				}
			}
		}
	}
	return rms, unread
}

// remotesFrom splits where the repositories read would push into the opened repository's own
// and the others', each in a steady order.
func (s *scanner) remotesFrom() (own, others []remoteURL) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, rm := range s.remotes {
		if rm.of == "" {
			own = append(own, rm)
		} else {
			others = append(others, rm)
		}
	}
	slices.SortStableFunc(others, func(a, b remoteURL) int { return strings.Compare(a.of, b.of) })
	return own, others
}

// remoteFolders lists what the folders rms point at would run, for each that's a folder on
// this computer: pushing to one runs git there, which runs its hooks (pre-receive, post-update
// and the like) and follows its settings, and a remote's URL is an ordinary setting that isn't
// asked about. Only a folder's own config and the hooks a push runs are read: fetching from a
// folder runs nothing of its. A folder on another computer is asked about without being looked
// into: fetching from it connects there too.
func (s *scanner) remoteFolders(rms []remoteURL) []Finding {
	var found []Finding
	for _, rm := range rms {
		dir, network, ok := remoteFolder(rm.base, rm.url)
		switch {
		case !ok:
		case network:
			found = append(found, Finding{Kind: "config", Name: rm.key, Value: rm.url, Why: "points at a folder on another computer, and pushing there runs programs from that folder on this one", Where: rm.of})
		default:
			gitDir, ok := repoAt(dir)
			if !ok {
				continue
			}
			p := place{where: rm.url, gitDir: gitDir, common: commonOf(gitDir), remote: rm.name, remoteSetting: rm.setting, remoteOf: rm.of}
			if !s.claim(p) {
				continue
			}
			got, _ := s.read(p)
			found = append(found, got...)
		}
	}
	return found
}

// remoteFolder says where a remote URL points on this computer, as git reads it: a path, from
// the repository's top when it's relative, or a file:// URL. ok is false for a URL that
// isn't a folder (https, ssh). network says it's a folder on another computer (a Windows
// network path, or a file:// URL naming a host), which the scan doesn't look into: on Windows
// even a look makes the system connect to that computer and sign in to it as the user.
func remoteFolder(root, remote string) (dir string, network, ok bool) {
	u := strings.TrimSpace(remote)
	// Git for Windows reads D:repos\x as a path on drive D, where host:path elsewhere names
	// a server.
	local := git.ParseLocation(u).Place == git.PlaceLocal || runtime.GOOS == "windows" && driveLetter(u)
	if u == "" || !local && !strings.HasPrefix(strings.ToLower(u), "file://") {
		return "", false, false
	}
	if len(u) >= len("file://") && strings.EqualFold(u[:len("file://")], "file://") {
		after := u[len("file://"):]
		host, rest, _ := strings.Cut(after, "/")
		switch {
		case runtime.GOOS == "windows" && driveLetter(after):
			// file://C:/repos/x, which Git for Windows reads as C:/repos/x.
			u = after
		case host != "" && !strings.EqualFold(host, "localhost"):
			return "", true, true
		default:
			u = "/" + rest
			// file:///C:/repos/x names C:/repos/x.
			if runtime.GOOS == "windows" && driveLetter(u[1:]) {
				u = u[1:]
			}
		}
	}
	// \??\ is how Windows names a path it takes as it is, \??\UNC\server\share among them; git
	// hands it on, and Windows reaches whatever it names.
	if runtime.GOOS == "windows" && (strings.HasPrefix(u, `\\`) || strings.HasPrefix(u, "//") || strings.HasPrefix(u, `\??\`) || strings.HasPrefix(u, "/??/")) {
		return "", true, true
	}
	p := filepath.FromSlash(u)
	if runtime.GOOS == "windows" && !filepath.IsAbs(p) {
		switch vol := filepath.VolumeName(p); {
		case vol == "" && strings.HasPrefix(p, `\`):
			// \repos\x is from the root of the drive git is working on: the repository's.
			p = filepath.VolumeName(root) + p
		case vol != "" && strings.EqualFold(vol, filepath.VolumeName(root)):
			// D:repos\x is from the folder git is in on that drive: the repository's top.
			p = filepath.Join(root, p[len(vol):])
		case vol != "":
			// From the folder this process, and so git, last used on another drive.
			abs, err := filepath.Abs(p)
			if err != nil {
				return "", false, false
			}
			p = abs
		}
	}
	if !filepath.IsAbs(p) {
		p = filepath.Join(root, p)
	}
	return filepath.Clean(p), false, true
}

// driveLetter reports whether s starts with a Windows drive, as "C:" does.
func driveLetter(s string) bool {
	return len(s) >= 2 && s[1] == ':' && ('a' <= s[0] && s[0] <= 'z' || 'A' <= s[0] && s[0] <= 'Z')
}

// repoAt finds the git folder of the repository at dir: dir/.git, or dir itself when it's a
// bare repository. False when it's neither.
func repoAt(dir string) (string, bool) {
	if gitDir, ok := gitDirOf(dir); ok {
		return gitDir, true
	}
	if isGitDir(dir) {
		return dir, true
	}
	return "", false
}

// worktrees lists what the linked worktrees' own settings (config.worktree) would run, and
// the main worktree's when a linked one was opened.
func (s *scanner) worktrees(top place) []Finding {
	var found []Finding
	files := map[string]string{}
	if top.gitDir != top.common {
		files[filepath.Join(top.common, "config.worktree")] = ".git/config.worktree"
	}
	entries, _ := os.ReadDir(filepath.Join(top.common, "worktrees"))
	for _, e := range entries {
		if e.IsDir() {
			files[filepath.Join(top.common, "worktrees", e.Name(), "config.worktree")] = ".git/worktrees/" + e.Name() + "/config.worktree"
		}
	}
	own := filepath.Join(top.gitDir, "config.worktree")
	for _, f := range slices.Sorted(maps.Keys(files)) {
		if f == own {
			continue
		}
		where := files[f]
		entries, err := readConfig(s.ctx, s.runner, f)
		if err != nil {
			found = append(found, Finding{Kind: "config", Name: "config.worktree", Why: "is a git config file the app couldn't read", Where: where})
			continue
		}
		// git reads a relative path in these settings from the working tree they're for.
		p := place{where: where, gitDir: filepath.Dir(f), common: top.common, workTree: workTreeOf(filepath.Dir(f))}
		for _, e := range entries {
			if why := s.why(e[0], e[1], p); why != "" {
				found = append(found, Finding{Kind: "config", Name: e[0], Value: e[1], Why: why, Where: where})
			}
		}
		// Where it would push, by the remotes its own settings name or those of the
		// repository it shares.
		rms, _, _ := s.remotesOf(p, entries, s.remoteNames, false)
		s.mu.Lock()
		s.remotes = append(s.remotes, rms...)
		s.mu.Unlock()
	}
	return found
}

// nested lists what the repositories nested inside parents would run, and those nested in
// them, a level at a time.
func (s *scanner) nested(parents []place, depth int) []Finding {
	if len(parents) == 0 {
		return nil
	}
	if depth >= maxDepth {
		s.mu.Lock()
		s.over = true
		s.mu.Unlock()
		return nil
	}
	var (
		mu       sync.Mutex
		children []place
		found    []Finding
	)
	// Each parent's list is a git process, and so is each child's config: several at once.
	each(len(parents), func(i int) {
		paths, ok := s.gitlinks(parents[i])
		mu.Lock()
		defer mu.Unlock()
		if !ok {
			found = append(found, Finding{Kind: "nested", Why: "has an index the app couldn't read to find the repositories nested in it", Where: parents[i].where})
		}
		for _, rel := range paths {
			if child, ok := nestedAt(parents[i], rel); ok && s.claim(child) {
				children = append(children, child)
			}
		}
	})
	each(len(children), func(i int) {
		got, _ := s.read(children[i])
		mu.Lock()
		defer mu.Unlock()
		found = append(found, got...)
	})
	slices.SortFunc(children, func(a, b place) int { return strings.Compare(a.where, b.where) })
	return append(found, s.nested(children, depth+1)...)
}

// each runs fn for 0 to n-1, scanners of them at a time, and waits for them all.
func each(n int, fn func(i int)) {
	var wg sync.WaitGroup
	gate := make(chan struct{}, scanners)
	for i := range n {
		wg.Go(func() {
			gate <- struct{}{}
			defer func() { <-gate }()
			fn(i)
		})
	}
	wg.Wait()
}

// gitlinks lists the paths p's index records as repositories of their own: submodules, with or
// without an entry in .gitmodules. git status runs git in each one that's checked out. ok is
// false when the index couldn't be listed.
//
// The index is read as data: git lists it from an empty git folder of the scan's own, in a
// folder outside the repository, so none of the repository's settings is in force, whatever
// they are. A split index keeps part of itself in another file, which git looks for beside the
// index when its own git folder hasn't one, so it reads that from the repository too. Neither is
// read unless it's a plain file: git would wait on a pipe, or read a device forever.
func (s *scanner) gitlinks(p place) (paths []string, ok bool) {
	index := filepath.Join(p.gitDir, "index")
	info, err := os.Stat(index)
	if err != nil {
		// Nothing staged yet: nothing recorded.
		return nil, os.IsNotExist(err)
	}
	if !git.PlainFile(info) || !plainSharedIndexes(p.gitDir) {
		return nil, false
	}
	s.mu.Lock()
	format := s.formats[p.gitDir]
	s.mu.Unlock()
	gitDir, err := s.emptyGitDir(format)
	if err != nil {
		return nil, false
	}
	err = s.runner.Stream(s.ctx, git.Cmd{
		Dir:      os.TempDir(),
		Args:     []string{"ls-files", "--stage", "--sparse", "-z"},
		Env:      []string{"GIT_DIR=" + gitDir, "GIT_INDEX_FILE=" + index},
		ReadOnly: true,
	}, func(out io.Reader) error {
		br := bufio.NewReaderSize(out, 64*1024)
		for {
			rec, err := br.ReadBytes(0)
			// "<mode> <id> <stage>\t<path>": a repository of its own has mode 160000.
			if bytes.HasPrefix(rec, []byte("160000 ")) {
				if _, path, ok := bytes.Cut(bytes.TrimSuffix(rec, []byte{0}), []byte("\t")); ok {
					paths = append(paths, string(path))
				}
			}
			if err != nil {
				return nil
			}
		}
	})
	return paths, err == nil
}

// emptyGitDir returns a git folder with nothing in it but what makes it one, for listing an
// index whose objects are named in format ("" or "sha1", or "sha256"). It's made once a scan
// for each format, and removed when the scan ends.
func (s *scanner) emptyGitDir(format string) (string, error) {
	config := "[core]\n\trepositoryformatversion = 0\n"
	switch format {
	case "", "sha1":
		format = "sha1"
	case "sha256":
		config = "[core]\n\trepositoryformatversion = 1\n[extensions]\n\tobjectformat = sha256\n"
	default:
		return "", errors.New("an object format the app doesn't know: " + format)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if dir, ok := s.empty[format]; ok {
		return dir, nil
	}
	dir, err := os.MkdirTemp("", "gitrevenge-scan-")
	if err != nil {
		return "", err
	}
	s.empty[format] = dir
	for _, sub := range []string{"objects", "refs"} {
		if err := os.Mkdir(filepath.Join(dir, sub), 0o700); err != nil {
			return "", err
		}
	}
	for name, text := range map[string]string{"HEAD": "ref: refs/heads/main\n", "config": config} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			return "", err
		}
	}
	return dir, nil
}

// cleanUp removes the empty git folders a scan made.
func (s *scanner) cleanUp() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, dir := range s.empty {
		_ = os.RemoveAll(dir)
	}
}

// nestedAt finds the repository checked out at rel inside parent, or false when nothing is:
// a submodule that was never checked out has no git folder for git to work in.
func nestedAt(parent place, rel string) (place, bool) {
	if !filepath.IsLocal(filepath.FromSlash(rel)) {
		return place{}, false
	}
	dir := filepath.Join(parent.workTree, filepath.FromSlash(rel))
	gitDir, ok := gitDirOf(dir)
	if !ok {
		return place{}, false
	}
	where := rel
	if parent.where != "" {
		where = parent.where + "/" + rel
	}
	return place{where: where, gitDir: gitDir, common: commonOf(gitDir), workTree: dir}, true
}

// gitDirOf returns the git folder of the working folder dir: its .git folder, or the folder
// its .git file names.
func gitDirOf(dir string) (string, bool) {
	dotGit := filepath.Join(dir, ".git")
	info, err := os.Stat(dotGit)
	if err != nil {
		return "", false
	}
	if info.IsDir() {
		return dotGit, true
	}
	data, ok := readSmall(dotGit, 4096)
	if !ok {
		return "", false
	}
	target, ok := strings.CutPrefix(strings.TrimSpace(string(data)), "gitdir:")
	if target = strings.TrimSpace(target); !ok || target == "" {
		return "", false
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(dir, target)
	}
	return filepath.Clean(target), true
}

// commonOf returns the folder a git folder's config and hooks are in: itself, or for a
// linked worktree's the one its commondir file names.
func commonOf(gitDir string) string {
	data, ok := readSmall(filepath.Join(gitDir, "commondir"), 4096)
	if !ok {
		return gitDir
	}
	target := strings.TrimSpace(string(data))
	if target == "" {
		return gitDir
	}
	if !filepath.IsAbs(target) {
		target = filepath.Join(gitDir, target)
	}
	return filepath.Clean(target)
}

// modules lists what the git folders under commonDir/modules would run: one for each
// submodule that has been cloned, whether or not it's checked out. Those the nested scan
// read already aren't read twice.
func (s *scanner) modules(commonDir string) []Finding {
	var places []place
	looked := 0
	var walk func(dir, where string)
	walk = func(dir, where string) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		for _, e := range entries {
			if !e.IsDir() {
				continue
			}
			if looked++; looked > maxModuleDirs {
				s.mu.Lock()
				s.over = true
				s.mu.Unlock()
				return
			}
			sub, at := filepath.Join(dir, e.Name()), where+"/"+e.Name()
			if !isGitDir(sub) {
				// A submodule named "vendor/lib" keeps its git folder two levels down.
				walk(sub, at)
				continue
			}
			if p := (place{where: at, gitDir: sub, common: sub}); s.claim(p) {
				places = append(places, p)
			}
			// Its own submodules' git folders are inside it.
			walk(filepath.Join(sub, "modules"), at+"/modules")
		}
	}
	walk(filepath.Join(commonDir, "modules"), ".git/modules")

	var (
		mu    sync.Mutex
		found []Finding
	)
	each(len(places), func(i int) {
		got, _ := s.read(places[i])
		mu.Lock()
		defer mu.Unlock()
		found = append(found, got...)
	})
	return found
}

// isGitDir reports whether dir looks like a git folder: it has a HEAD and a config.
func isGitDir(dir string) bool {
	for _, name := range []string{"HEAD", "config"} {
		if info, err := os.Stat(filepath.Join(dir, name)); err != nil || info.IsDir() {
			return false
		}
	}
	return true
}

// readConfig lists one config file's settings as key and value, without following includes.
// git reads the file as data, from a folder outside the repository, so the repository's own
// settings aren't in force while it does. A missing file has none.
func readConfig(ctx context.Context, runner *git.Runner, file string) ([][2]string, error) {
	info, err := os.Stat(file)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	// A pipe or a device, which git would wait on, or read forever.
	if !git.PlainFile(info) {
		return nil, errors.New(file + " isn't a plain file")
	}
	out, err := runner.Run(ctx, git.Cmd{
		Dir:      os.TempDir(),
		Args:     []string{"config", "--file", file, "--list", "--no-includes", "-z"},
		ReadOnly: true,
	})
	if err != nil {
		return nil, err
	}
	var entries [][2]string
	for _, rec := range bytes.Split(out, []byte{0}) {
		if len(rec) == 0 {
			continue
		}
		// "key\nvalue"; a key with no "=" has no value, which git reads as true.
		key, value, _ := strings.Cut(string(rec), "\n")
		entries = append(entries, [2]string{key, value})
	}
	return entries, nil
}

// gitSections holds, for each git binary, the sections its own list of settings names.
var gitSections sync.Map

// reads reports whether git, or Git LFS, reads settings in section: those settings.txt has
// lines for, and those the installed git documents, which may be newer than the file. A
// section neither knows is another tool's own, and git does nothing with it. When git can't
// be asked, every section counts.
func (s *scanner) reads(section string) bool {
	if _, ok := settings()[section]; ok {
		return true
	}
	known, ok := gitSections.Load(s.runner.Bin())
	if !ok {
		keys, err := s.runner.ConfigKeys(s.ctx)
		if err != nil {
			return true
		}
		set := map[string]bool{}
		for _, k := range keys {
			if name, _, ok := strings.Cut(k, "."); ok {
				set[strings.ToLower(name)] = true
			}
		}
		known, _ = gitSections.LoadOrStore(s.runner.Bin(), set)
	}
	return known.(map[string]bool)[section]
}

// why says why a setting in p's config is one to ask about, or "" when it isn't.
func (s *scanner) why(key, value string, p place) string {
	if allowed, ok := lfsFilter[key]; ok && slices.Contains(allowed, value) {
		return ""
	}
	section, sub, variable, ok := splitKey(key)
	if !ok {
		return unknownWhy
	}
	r, ok := settings().find(section, sub, variable)
	if !ok {
		if s.reads(section) {
			return unknownWhy
		}
		return ""
	}
	switch r.kind {
	case "ok":
		return ""
	case "ask:notbool":
		// A true or false value only switches something of git's own on or off.
		if isTrue(value) || isFalse(value) {
			return ""
		}
	case "ask:true":
		if !isTrue(value) {
			return ""
		}
	case "ask:false":
		if !isFalse(value) {
			return ""
		}
	case "ask:nottrue":
		if isTrue(value) {
			return ""
		}
	case "ask:bang":
		if !strings.HasPrefix(strings.TrimSpace(value), "!") {
			return ""
		}
	case "ask:outsidemodules":
		// As git writes it for a submodule: a folder under the repository's own .git/modules,
		// which the scan reads.
		if p.workTree != "" && inside(filepath.Join(p.common, "modules"), resolve(p.workTree, value)) {
			return ""
		}
	case "ask:notplainpath":
		if plainPath(value, p.base()) {
			return ""
		}
	case "ask:notplainkey":
		if literalKey(value) || plainPath(value, p.base()) {
			return ""
		}
	case "ask:notplainurl":
		if plainURL(value, p.base()) {
			return ""
		}
	}
	// git gives every submodule's git folder a core.worktree that points back at where the
	// submodule is checked out.
	if section == "core" && variable == "worktree" && sub == "" && s.pointsBack(p, resolve(p.gitDir, value)) {
		return ""
	}
	return r.why
}

// pointsBack reports whether a core.worktree in p's config, naming the folder at, is the one
// git writes for a submodule. For a git folder the scan found nested in the repository opened,
// that's a folder inside the repository. For the repository opened, it's the folder opened,
// whose own .git leads back to p's git folder (#1245): git finds the repository from there
// without the setting, so it changes nothing. That's what a submodule opened as a repository
// of its own has. The .git is what settles it, since git reports whatever core.worktree names
// as the top folder: one around the folder opened, or inside it, has no .git of its own that
// leads back, and is asked about.
func (s *scanner) pointsBack(p place, at string) bool {
	if p.where != "" {
		return inside(s.root, at)
	}
	gitDir, ok := gitDirOf(at)
	return ok && same(s.root, at) && same(gitDir, p.gitDir)
}

// same reports whether a and b are the same folder, however either is spelled.
func same(a, b string) bool {
	ai, err := os.Stat(a)
	if err != nil {
		return false
	}
	bi, err := os.Stat(b)
	return err == nil && os.SameFile(ai, bi)
}

// resolve reads a path from a config value: as written when it's whole, else from base.
func resolve(base, value string) string {
	v := filepath.FromSlash(strings.TrimSpace(value))
	if !filepath.IsAbs(v) {
		v = filepath.Join(base, v)
	}
	return filepath.Clean(v)
}

// inside reports whether p is dir or somewhere under it, however either is spelled: the
// folders are compared as the file system knows them, a parent at a time.
func inside(dir, p string) bool {
	want, err := os.Stat(dir)
	if err != nil {
		return false
	}
	for {
		if info, err := os.Stat(p); err == nil && os.SameFile(want, info) {
			return true
		}
		parent := filepath.Dir(p)
		if parent == p {
			return false
		}
		p = parent
	}
}

// isLFSHook reports whether a hook file is the one Git LFS installs: a check that git-lfs is
// there, then "git lfs <name>". Anything else in the file, and it's listed like any other.
func isLFSHook(file, name string) bool {
	data, ok := readSmall(file, 4096)
	if !ok {
		return false
	}
	ran := false
	for _, line := range strings.Split(strings.ReplaceAll(string(data), "\r\n", "\n"), "\n") {
		line = strings.TrimSpace(line)
		switch {
		case line == "" || strings.HasPrefix(line, "#"):
		case line == `git lfs `+name+` "$@"`:
			ran = true
		case strings.HasPrefix(line, "command -v git-lfs >/dev/null 2>&1 || {") && strings.HasSuffix(line, "exit 2; }") &&
			!strings.ContainsAny(line, "`") && !strings.Contains(line, "$("):
		default:
			return false
		}
	}
	return ran
}
