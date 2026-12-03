package app

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// StashAndSwitch checks out ref when local changes are in the way of it: it stashes them,
// checks out ref and puts them back, keeping the stash when that conflicts (#1229). It's one
// step to undo, which goes back the same way.
func (a *App) StashAndSwitch(path, ref string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	ctx := context.Background()
	before := r.Git.Head(ctx)
	// Said before anything moves: the file watcher can report it before this returns.
	a.undo.touch(r.Path)
	var c git.Carried
	r.Quietly(func() { c, err = r.Git.SwitchCarrying(ctx, ref, nil) })
	if err != nil {
		return a.remember(path, carryErr(ctx, r.Git, ref, err))
	}
	if after := r.Git.Head(ctx); after != before {
		a.undo.push(r.Path, undoEntry{Label: "Stash and switch to " + shortRef(ref), Kind: kindStashSwitch, Before: before, After: after, Untracked: c.Untracked})
		a.undoChanged(r.Path)
	}
	if c.Conflicted {
		return carriedConflicts(shortRef(ref))
	}
	return nil
}

// conflictsLeft is a switch that happened, with changes that came back conflicted: done as
// far as undo goes, with the conflicts to resolve.
type conflictsLeft struct{ msg string }

func (e *conflictsLeft) Error() string { return e.msg }

func carriedConflicts(onto string) error {
	return &conflictsLeft{"You're on " + onto + ", and your changes came back with conflicts. Resolve the conflicted files; the stash has been kept."}
}

// carryErr explains why changes couldn't be carried to ref.
func carryErr(ctx context.Context, g *git.Repo, ref string, err error) error {
	if p := checkoutProblem(ctx, g, ref, err); p != nil {
		return &problemErr{p}
	}
	if errors.Is(err, git.ErrNotCarried) {
		return userError("Nothing was checked out: git has nothing it can stash in the changes in the way.")
	}
	if errors.Is(err, git.ErrStillStashed) {
		why := err.Error()
		var gerr *git.Error
		if errors.As(err, &gerr) && gerr.Stderr != "" {
			why = gitMessage(gerr.Stderr).Error()
		}
		return userError("Stash and switch stopped partway, and your changes are in the stash \"Switching to " + shortRef(ref) + "\": " + why)
	}
	return branchErr(err)
}

// checkoutProblem explains a checkout of ref git refused because local changes were in the
// way, and offers Stash and switch when they can all come back after it (#1229). It's nil for
// any other error.
func checkoutProblem(ctx context.Context, g *git.Repo, ref string, err error) *Problem {
	o, ok := g.InTheWay(ctx, ref, err)
	if !ok {
		return nil
	}
	var gerr *git.Error
	errors.As(err, &gerr)
	output, hidden := tidyOutput(gerr.Stderr)
	p := &Problem{Output: output, Hidden: hidden, Full: strings.TrimSpace(gerr.Stderr), Actions: []ProblemAction{}}
	name := shortRef(ref)
	who := "You have"
	if b := g.Head(ctx).Branch; b != "" {
		who = b + " has"
	}
	p.Title = who + " changes that " + name + " would overwrite: " + fileAndMore(slices.Concat(o.Changed, o.Untracked, o.Removed))
	if len(o.Removed) > 0 {
		p.Detail = "Nothing was checked out. " + fileAndMore(o.Removed) + " can't come along, as " + name + " has a folder where you have a file, or a file where you have a folder. Move " + them(o.Removed) + " out of the way, then check out again."
		return p
	}
	p.Detail = "Nothing was checked out. Stash and switch sets them aside, checks out " + name + " and puts them back."
	switch len(o.Untracked) {
	case 0:
	case 1:
		p.Detail += " " + name + " has its own " + o.Untracked[0] + ": yours comes back as a change to it."
	default:
		p.Detail += " " + name + " has its own copies of " + fileAndMore(o.Untracked) + ": yours come back as changes to them."
	}
	p.Actions = []ProblemAction{{Kind: "stash-and-switch", Label: "Stash and switch", Ref: ref}}
	return p
}

// someOf names the first of files, and how many more there are.
func fileAndMore(files []string) string {
	if len(files) == 1 {
		return files[0]
	}
	return files[0] + " and " + strconv.Itoa(len(files)-1) + " more"
}

func them(files []string) string {
	if len(files) == 1 {
		return "it"
	}
	return "them"
}
