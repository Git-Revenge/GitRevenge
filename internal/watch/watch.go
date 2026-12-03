// Package watch reports changes to a repository's refs, index, state and work tree (ADR-0005).
//
// It uses one native recursive subscription per tree (ReadDirectoryChangesW on Windows,
// FSEvents on macOS) rather than a watch per directory, so cost does not grow with the
// size of the work tree. Linux has no such subscription: inotify takes one watch per
// directory, ignored ones included, so a big tree can run into the system's limits.
package watch

import (
	"errors"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/syncthing/notify"
)

// IsLimit reports whether New failed because of the system's inotify limits: ENOSPC is too
// many watches, and EMFILE is too many inotify instances.
func IsLimit(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EMFILE)
}

// Kind says what part of the repository changed. Values combine as a bit set.
type Kind uint8

const (
	// Head means HEAD moved (checkout, commit, reset…).
	Head Kind = 1 << iota
	// Refs means branches, tags or remotes changed.
	Refs
	// Index means the staging area changed.
	Index
	// State means a merge, rebase, cherry-pick, revert or bisect started or ended.
	State
	// Config means .git/config changed (remotes, upstreams…).
	Config
	// WorkTree means files in the working tree changed.
	WorkTree
)

// All is every kind: what to assume changed when nothing was watching.
const All = Head | Refs | Index | State | Config | WorkTree

// Has reports whether k includes all of other.
func (k Kind) Has(other Kind) bool { return k&other == other }

// Names returns the set kinds as strings, for the frontend.
func (k Kind) Names() []string {
	names := []string{}
	for _, n := range []struct {
		k    Kind
		name string
	}{{Head, "head"}, {Refs, "refs"}, {Index, "index"}, {State, "state"}, {Config, "config"}, {WorkTree, "worktree"}} {
		if k.Has(n.k) {
			names = append(names, n.name)
		}
	}
	return names
}

// Options configures a Watcher.
type Options struct {
	// Root is the work tree root.
	Root string
	// GitDir is the repository's git directory; usually Root/.git, but it can live
	// elsewhere for linked worktrees and submodules.
	GitDir string
	// CommonDir is the git directory a linked worktree shares with the main one, which holds
	// the refs. Empty, or the same as GitDir, when there's nothing else to watch.
	CommonDir string
	// Debounce is how long the tree must be quiet before changes are reported. Default 150ms.
	Debounce time.Duration
	// MaxWait bounds how long a constant stream of changes can delay a report. Default 1s.
	MaxWait time.Duration
	// FilterWorkTree, if set, receives changed work-tree paths (relative, slash-separated)
	// and returns those that matter. It lets the caller drop ignored files.
	FilterWorkTree func(paths []string) []string
	// OnChange receives the combined kinds after each debounce window.
	OnChange func(Kind)
}

// Watcher watches one repository until Close is called.
type Watcher struct {
	opts   Options
	events chan notify.EventInfo
	done   chan struct{}
	wg     sync.WaitGroup
}

// New starts watching. Callers must Close the Watcher.
func New(opts Options) (*Watcher, error) {
	if opts.Debounce == 0 {
		opts.Debounce = 150 * time.Millisecond
	}
	if opts.MaxWait == 0 {
		opts.MaxWait = time.Second
	}
	opts.Root = filepath.Clean(opts.Root)
	opts.GitDir = filepath.Clean(opts.GitDir)
	if r, err := filepath.EvalSymlinks(opts.Root); err == nil {
		opts.Root = r
	}
	if g, err := filepath.EvalSymlinks(opts.GitDir); err == nil {
		opts.GitDir = g
	}
	if opts.CommonDir != "" {
		opts.CommonDir = filepath.Clean(opts.CommonDir)
		if c, err := filepath.EvalSymlinks(opts.CommonDir); err == nil {
			opts.CommonDir = c
		}
	}

	w := &Watcher{
		opts: opts,
		// Buffered so bursts (e.g. a checkout touching thousands of files) don't block
		// the OS callback while we debounce.
		events: make(chan notify.EventInfo, 4096),
		done:   make(chan struct{}),
	}
	if err := notify.Watch(filepath.Join(opts.Root, "..."), w.events, notify.All); err != nil {
		return nil, err
	}
	// A linked worktree's own git directory is inside the common one, so the common one covers
	// both, and a repository's usual .git is inside the root.
	watched := []string{opts.Root}
	for _, dir := range []string{opts.CommonDir, opts.GitDir} {
		if dir == "" || slices.ContainsFunc(watched, func(base string) bool { return within(dir, base) }) {
			continue
		}
		if err := notify.Watch(filepath.Join(dir, "..."), w.events, notify.All); err != nil {
			notify.Stop(w.events)
			return nil, err
		}
		watched = append(watched, dir)
	}
	w.wg.Add(1)
	go w.loop()
	return w, nil
}

// Close stops watching and waits for any pending report to finish.
func (w *Watcher) Close() {
	notify.Stop(w.events)
	close(w.done)
	w.wg.Wait()
}

func (w *Watcher) loop() {
	defer w.wg.Done()
	var (
		kinds     Kind
		workPaths = map[string]struct{}{}
		quiet     *time.Timer
		deadline  *time.Timer
		quietC    <-chan time.Time
		deadlineC <-chan time.Time
	)
	flush := func() {
		if quiet != nil {
			quiet.Stop()
		}
		if deadline != nil {
			deadline.Stop()
		}
		quietC, deadlineC = nil, nil
		if len(workPaths) > 0 {
			paths := make([]string, 0, len(workPaths))
			for p := range workPaths {
				paths = append(paths, p)
			}
			if w.opts.FilterWorkTree == nil || len(w.opts.FilterWorkTree(paths)) > 0 {
				kinds |= WorkTree
			}
			clear(workPaths)
		}
		if kinds != 0 && w.opts.OnChange != nil {
			w.opts.OnChange(kinds)
		}
		kinds = 0
	}

	for {
		select {
		case <-w.done:
			return
		case ev := <-w.events:
			k, rel := w.classify(ev.Path())
			if k == 0 && rel == "" {
				continue
			}
			kinds |= k
			if rel != "" {
				workPaths[rel] = struct{}{}
			}
			if quiet == nil {
				quiet = time.NewTimer(w.opts.Debounce)
			} else {
				quiet.Reset(w.opts.Debounce)
			}
			quietC = quiet.C
			if deadlineC == nil {
				if deadline == nil {
					deadline = time.NewTimer(w.opts.MaxWait)
				} else {
					deadline.Reset(w.opts.MaxWait)
				}
				deadlineC = deadline.C
			}
		case <-quietC:
			flush()
		case <-deadlineC:
			flush()
		}
	}
}

// classify maps an absolute path to the kind of change it represents. For work-tree files
// it returns the slash-separated path relative to the root instead.
func (w *Watcher) classify(path string) (Kind, string) {
	if rel, ok := relTo(path, w.opts.GitDir); ok {
		return classifyGitPath(rel), ""
	}
	if w.opts.CommonDir != "" {
		if rel, ok := relTo(path, w.opts.CommonDir); ok {
			return classifyCommonPath(rel), ""
		}
	}
	rel, ok := relTo(path, w.opts.Root)
	if !ok || rel == "." {
		return 0, ""
	}
	return 0, rel
}

// classifyGitPath maps a path inside the git directory (slash-separated) to a Kind. Lock
// files, objects and logs are ignored: the rename that completes a write is what counts.
func classifyGitPath(rel string) Kind {
	if strings.HasSuffix(rel, ".lock") {
		return 0
	}
	first, rest, _ := strings.Cut(rel, "/")
	switch first {
	case "worktrees":
		// Another worktree added, removed or switched branches, which changes what the refs
		// report. Its commits and the like are its own business.
		//
		// On Linux a new directory is watched a moment after it's made, so a quick `git worktree
		// add` can finish before anything inside .git/worktrees is seen. What is always seen is
		// the directory itself being made (the first worktree makes .git/worktrees, later ones
		// a folder in it), and on a slower checkout the watch is up before git removes "locked",
		// its last step.
		name, file, nested := strings.Cut(rest, "/")
		// With reftable, the worktree's HEAD is in its own reftable stack.
		if file == "reftable" || strings.HasPrefix(file, "reftable/") {
			return Refs
		}
		if strings.Contains(file, "/") {
			return 0
		}
		switch {
		case name == "", !nested, file == "HEAD", file == "gitdir", file == "locked":
			return Refs
		}
		return 0
	case "HEAD", "ORIG_HEAD":
		return Head
	case "refs", "packed-refs", "FETCH_HEAD":
		return Refs
	case "reftable":
		// A reftable repository (Git 3.0's default) keeps every ref in one stack: HEAD (whose
		// file is a stub that never changes), branches, tags, and the CHERRY_PICK_HEAD and
		// the like that say an operation is under way. Any write could be any of them.
		return Head | Refs | State
	case "index":
		return Index
	case "config":
		return Config
	case "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "BISECT_START",
		"rebase-merge", "rebase-apply", "sequencer":
		return State
	case "modules":
		// A submodule's own git folder (#1222). A commit made in it, in its own tab or in a
		// terminal, changes nothing else watched here, but its HEAD, branches and index are
		// what this repository's status reads to say what changed in it.
		if submoduleMoved(rest) {
			return WorkTree
		}
	}
	return 0
}

// submoduleMoved reports whether a path in .git/modules is one of a submodule's HEAD, index,
// branches or reftable stack. A submodule's name can have slashes in it, and a nested one's
// folder is under its parent's own modules folder, so the path is read from its end. Reflogs
// count too: git writes them with the refs they log.
func submoduleMoved(rest string) bool {
	parts := strings.Split(rest, "/")
	switch parts[len(parts)-1] {
	case "HEAD", "index", "packed-refs":
		return len(parts) > 1
	}
	for i, p := range parts[:len(parts)-1] {
		if p == "reftable" || p == "refs" && parts[i+1] == "heads" {
			return true
		}
	}
	return false
}

// classifyCommonPath maps a path inside a linked worktree's common git directory to a Kind.
// Only what's shared matters: the index and any merge in progress there belong to the main
// worktree. Its HEAD counts as a change to refs, because that says which branch it has out.
func classifyCommonPath(rel string) Kind {
	if rel == "HEAD" {
		return Refs
	}
	// The main worktree's HEAD in a reftable stack, like the file above, counts as refs.
	return classifyGitPath(rel) & (Refs | Config)
}

// relTo returns path relative to base, slash-separated, if path is base or inside it.
func relTo(path, base string) (string, bool) {
	rel, err := filepath.Rel(base, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", false
	}
	return filepath.ToSlash(rel), true
}

func within(path, base string) bool {
	_, ok := relTo(path, base)
	return ok
}
