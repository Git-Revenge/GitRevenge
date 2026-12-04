package app

import (
	"context"
	"errors"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/session"
)

// Discarding with a way back (#1234). What a discard throws away is set aside under the git
// directory (git.NewAside), and the discard becomes a step of the toolbar's Undo, such as
// "Discard 3 files". Undo puts the files back as they were, while nothing has touched them
// since, and Redo throws them away again. What's set aside goes when its step leaves the
// history, or a day after the repository's tab closes, when nothing can undo it any more.

// keepClosed is how long what a discard set aside is kept once nothing can undo it.
const keepClosed = 24 * time.Hour

// DiscardFiles throws away unstaged changes to the given paths and deletes untracked ones,
// keeping what it throws away for Undo. What to do with each path is decided from a fresh
// status, not from the caller. label is the Undo step it made, "" when it changed nothing.
func (a *App) DiscardFiles(path string, files []string) (label string, err error) {
	r, err := a.openRepo(path)
	if err != nil {
		return "", err
	}
	ctx := context.Background()
	st, err := r.Git.Status(ctx)
	if err != nil {
		return "", err
	}
	want := map[string]bool{}
	for _, f := range files {
		want[f] = true
	}
	var targets []git.FileStatus
	var names []string
	for _, f := range st.Files {
		// A submodule's changes are its own to throw away (#1222).
		if want[f.Path] && !f.Submodule && (f.Untracked || f.WorkTree != "." || f.Conflicted) {
			targets = append(targets, f)
			names = append(names, f.Path)
		}
	}
	if len(targets) == 0 {
		return "", nil
	}
	aside, err := a.newAside(r, names)
	if err != nil {
		return "", err
	}
	a.undo.touch(r.Path)
	paths, err := r.Git.Discard(ctx, targets, aside)
	if err != nil {
		if git.AsideHolds(aside) {
			// It couldn't put everything back: this is all there is of it.
			return "", userError("Discarding failed partway, and some files couldn't be put back. They are in " + aside + ".\n\n" + err.Error())
		}
		_ = os.RemoveAll(aside)
		switch {
		case errors.Is(err, git.ErrConflicted):
			return "", userError("Conflicted files can't be discarded here. Resolve the conflict or abort the operation instead.")
		case errors.Is(err, git.ErrNotFile):
			return "", userError("Nothing was discarded: " + err.Error() + ". A folder, such as a repository inside this one, is yours to delete outside the app.")
		}
		return "", writeErr(err)
	}
	return a.recordDiscard(r, discardLabel(targets), aside, paths), nil
}

// newAside makes the folder a discard of paths keeps them in, clearing out those that nothing
// can undo any more.
func (a *App) newAside(r *session.Repo, paths []string) (string, error) {
	git.PruneAsides(r.GitDir, keepClosed, a.undo.asides(r.Path))
	dir, err := git.NewAside(r.GitDir, paths)
	if err != nil {
		return "", userError("Nothing was discarded: a copy couldn't be kept to bring it back.\n\n" + err.Error())
	}
	return dir, nil
}

// recordDiscard makes a discard of paths, set aside in aside, a step of Undo, and gives back
// its label. With no fingerprint to tell later whether undoing is safe, it can't offer one, and
// gives back "": what was set aside stays for a day all the same.
func (a *App) recordDiscard(r *session.Repo, label, aside string, paths []string) string {
	ctx := context.Background()
	mark, err := r.Git.WorkPrint(ctx, paths)
	if err != nil {
		return ""
	}
	h := r.Git.Head(ctx)
	a.undo.push(r.Path, undoEntry{Label: label, Kind: kindDiscard, Aside: aside, Files: paths, Mark: mark, Before: h, After: h})
	a.undoChanged(r.Path)
	return label
}

// applyDiscard undoes or redoes a discard: it swaps the files with what's set aside, while
// they're as the last step left them. HEAD and the index don't come into it: a discard
// changed neither, and putting its files back doesn't either.
func applyDiscard(ctx context.Context, g *git.Repo, e *undoEntry, undo bool) error {
	if _, err := os.Stat(e.Aside); err != nil {
		return userError("What was discarded is no longer kept, so it can't be brought back.")
	}
	now, err := g.WorkPrint(ctx, e.Files)
	if err != nil {
		return err
	}
	if now != e.Mark {
		return discardMoved(e, undo)
	}
	out, in := git.SlotAfter, git.SlotBefore
	if !undo {
		out, in = git.SlotBefore, git.SlotAfter
	}
	if err := g.SwapAside(ctx, e.Aside, e.Files, out, in); err != nil {
		return userError("Nothing was changed: " + err.Error())
	}
	if mark, err := g.WorkPrint(ctx, e.Files); err == nil {
		e.Mark = mark
	}
	return nil
}

// discardMoved says the files of a discard changed after it, or after its undo.
func discardMoved(e *undoEntry, undo bool) error {
	what := baseName(e.Files[0]) + " has changed since"
	if len(e.Files) > 1 {
		what = "Some of the " + strconv.Itoa(len(e.Files)) + " files have changed since"
	}
	if !undo {
		return userError(what + " the discard was undone, so it can't be redone safely.")
	}
	return userError(what + " the discard, so it can't be undone safely. What it threw away is kept in " + e.Aside + " for now.")
}

// discardLabel names a discard of files for Undo: "Discard changes to a.txt", "Delete
// notes.md", "Discard 3 files".
func discardLabel(files []git.FileStatus) string {
	fresh := 0
	for _, f := range files {
		if f.Untracked {
			fresh++
		}
	}
	if len(files) == 1 {
		if fresh == 1 {
			return "Delete " + baseName(files[0].Path)
		}
		return "Discard changes to " + baseName(files[0].Path)
	}
	if fresh == len(files) {
		return "Delete " + strconv.Itoa(len(files)) + " files"
	}
	return "Discard " + strconv.Itoa(len(files)) + " files"
}

// partLabel names a discard of some of a file's lines for Undo.
func partLabel(file string) string {
	return "Discard part of " + baseName(file)
}

// baseName is the last part of a path git gave, with slashes.
func baseName(p string) string {
	return p[strings.LastIndex(p, "/")+1:]
}
