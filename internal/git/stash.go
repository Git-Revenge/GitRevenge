package git

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"
)

// ErrNothingToStash means there are no local changes to stash.
var ErrNothingToStash = errors.New("no local changes to stash")

// ErrStashConflict means applying a stash conflicted with the work tree. The changes that
// applied cleanly are in place; conflicted files are marked as such, and (for pop) the stash
// is kept.
var ErrStashConflict = errors.New("stash applied with conflicts")

// ErrStashNotFound means no stash entry has the given commit ID.
var ErrStashNotFound = errors.New("stash not found")

// StashSave stashes local changes with an optional message and returns the new stash's
// commit ID. With includeUntracked, untracked files are stashed too. With paths, only those
// files' changes are stashed, staged and unstaged alike, and everything else stays as it is.
func (r *Repo) StashSave(ctx context.Context, message string, includeUntracked bool, paths []string) (id string, err error) {
	st, err := r.Status(ctx)
	if err != nil {
		return "", err
	}
	wanted := make(map[string]bool, len(paths))
	for _, p := range paths {
		wanted[p] = true
	}
	changed := false
	// A staged rename's old name is gone from the index, and git refuses a pathspec that
	// matches nothing there. Putting the old name back in the index, as a deletion still to
	// stage, lets both names go into the stash together.
	var renamedFrom []string
	for _, f := range st.Files {
		if len(paths) > 0 && !wanted[f.Path] && (f.OrigPath == "" || !wanted[f.OrigPath]) {
			continue
		}
		if !f.Untracked || includeUntracked {
			changed = true
		}
		if len(paths) > 0 && f.Index == "R" && f.OrigPath != "" {
			renamedFrom = append(renamedFrom, f.OrigPath)
			for _, p := range []string{f.Path, f.OrigPath} {
				if !wanted[p] {
					wanted[p] = true
					paths = append(paths, p)
				}
			}
		}
	}
	if !changed {
		return "", ErrNothingToStash
	}
	// git stash push with paths still records the whole index, so other files' staged changes
	// would go into the stash too, though they stay here. Those are taken out of the index
	// for the stash, and put back as they were afterwards, from a tree of the index as it is.
	var others []string
	if len(paths) > 0 {
		for _, f := range st.Files {
			if f.Staged() && !wanted[f.Path] && (f.OrigPath == "" || !wanted[f.OrigPath]) {
				others = append(others, f.Path)
				if f.OrigPath != "" {
					others = append(others, f.OrigPath)
				}
			}
		}
	}
	if len(others) > 0 {
		index, err := r.ReadString(ctx, "write-tree")
		if err != nil {
			return "", err
		}
		index = strings.TrimSpace(index)
		if _, err := r.Write(ctx, pathspecCmd(others, "reset", "-q")); err != nil {
			return "", err
		}
		defer func() {
			if _, rerr := r.Write(ctx, pathspecCmd(others, "restore", "--staged", "--source="+index)); rerr != nil && err == nil {
				id, err = "", rerr
			}
		}()
	}
	if len(renamedFrom) > 0 {
		if _, err := r.Write(ctx, pathspecCmd(renamedFrom, "reset", "-q")); err != nil {
			return "", err
		}
	}
	args := []string{"stash", "push"}
	if includeUntracked {
		args = append(args, "--include-untracked")
	}
	if strings.TrimSpace(message) != "" {
		args = append(args, "-m", message)
	}
	cmd := Cmd{Args: args}
	if len(paths) > 0 {
		cmd = pathspecCmd(paths, args...)
	}
	before := r.stashTop(ctx)
	if _, err = r.Write(ctx, cmd); err != nil {
		return "", err
	}
	// git says "No local changes to save" and exits 0 when it saved nothing, as it does for
	// a submodule changed only inside it, which status lists. The newest stash is then still
	// the one that was there, or there's none (#1220).
	if id = r.stashTop(ctx); id == "" || id == before {
		return "", ErrNothingToStash
	}
	return id, nil
}

// stashTop is the newest stash's commit ID, "" when there's none.
func (r *Repo) stashTop(ctx context.Context) string {
	id, err := r.ReadString(ctx, "rev-parse", "--verify", "-q", "refs/stash")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(id)
}

// StashIDs returns the commit IDs of stash entries, newest (stash@{0}) first.
func (r *Repo) StashIDs(ctx context.Context) ([]string, error) {
	if _, err := r.Read(ctx, "rev-parse", "--verify", "-q", "refs/stash"); err != nil {
		return nil, nil
	}
	out, err := r.ReadString(ctx, "log", "-g", "--format=%H", "refs/stash", "--")
	if err != nil {
		return nil, err
	}
	return strings.Fields(out), nil
}

// stashRef finds the current stash@{n} for a stash commit. Entries renumber as stashes are
// added and dropped, so actions name stashes by commit ID and resolve just before running.
func (r *Repo) stashRef(ctx context.Context, id string) (string, error) {
	ids, err := r.StashIDs(ctx)
	if err != nil {
		return "", err
	}
	for i, s := range ids {
		if s == id {
			return fmt.Sprintf("stash@{%d}", i), nil
		}
	}
	return "", ErrStashNotFound
}

// StashApply applies a stash, keeping it. StashPop applies it and drops it on success.
func (r *Repo) StashApply(ctx context.Context, id string) error {
	return r.stashApply(ctx, id, "apply")
}

// StashPop applies a stash and drops it if it applied without conflicts.
func (r *Repo) StashPop(ctx context.Context, id string) error { return r.stashApply(ctx, id, "pop") }

// StashPopStaged pops a stash with what was staged when it was made staged again, as a
// checkout keeps it (#1229). When git can't put the index back as it was, it pops the stash
// as StashPop does, with everything unstaged.
func (r *Repo) StashPopStaged(ctx context.Context, id string) error {
	err := r.stashApply(ctx, id, "pop", "--index")
	var gerr *Error
	if errors.As(err, &gerr) && strings.Contains(gerr.Stderr, "Try without --index") {
		return r.stashApply(ctx, id, "pop")
	}
	return err
}

func (r *Repo) stashApply(ctx context.Context, id, verb string, flags ...string) error {
	ref, err := r.stashRef(ctx, id)
	if err != nil {
		return err
	}
	_, err = r.Write(ctx, Cmd{Args: append(append([]string{"stash", verb}, flags...), ref)})
	var gerr *Error
	if errors.As(err, &gerr) && gerr.ExitCode == 1 {
		// git exits 1 both for conflicts and for refusing to touch local changes; only the
		// former leaves unmerged paths behind.
		if st, serr := r.Status(ctx); serr == nil {
			for _, f := range st.Files {
				if f.Conflicted {
					return ErrStashConflict
				}
			}
		}
	}
	return err
}

// StashDrop deletes a stash entry.
func (r *Repo) StashDrop(ctx context.Context, id string) error {
	ref, err := r.stashRef(ctx, id)
	if err != nil {
		return err
	}
	_, err = r.Write(ctx, Cmd{Args: []string{"stash", "drop", "-q", ref}})
	return err
}

// StashCommits lists the stash entries' commits, newest (stash@{0}) first, as Log gives
// commits, with all their parents: the commit the stash was made on, the index snapshot, and
// the untracked files' snapshot when there is one. Under a path, git can list the index
// snapshot in place of its stash, so the graph wants them all known before it reads (#1226).
func (r *Repo) StashCommits(ctx context.Context) ([]LogCommit, error) {
	if _, err := r.Read(ctx, "rev-parse", "--verify", "-q", "refs/stash"); err != nil {
		return nil, nil
	}
	out, err := r.Read(ctx, "log", "-g", "-z", "--format="+logFormat, "--no-show-signature", "refs/stash", "--")
	if err != nil {
		return nil, err
	}
	var commits []LogCommit
	for rec := range bytes.SplitSeq(out, []byte{0}) {
		if len(bytes.TrimSpace(rec)) == 0 {
			continue
		}
		c, err := parseLogRecord(rec)
		if err != nil {
			return nil, err
		}
		commits = append(commits, c)
	}
	return commits, nil
}
