package git

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Carried is what SwitchCarrying did with local changes that were in the way.
type Carried struct {
	// Stashed is true when changes were in the way, and so went through a stash.
	Stashed bool
	// Conflicted is true when putting them back conflicted. The stash is kept, and the
	// conflicted files are left to resolve.
	Conflicted bool
	// Untracked are files that were untracked where the branch has its own: they came back as
	// changes to its copies. Going back, SwitchCarrying makes them untracked again.
	Untracked []string
}

var (
	// ErrNotCarried means git refused a checkout for local changes it had nothing to stash in.
	ErrNotCarried = errors.New("there's nothing git can stash in the changes in the way")
	// ErrStillStashed means SwitchCarrying stopped after stashing the changes in the way:
	// they're in the stash it made, "Switching to" the ref.
	ErrStillStashed = errors.New("the changes in the way are in a stash")
)

// InTheWay reads err, from checking out ref, for git's refusal to overwrite local changes,
// and returns what was in the way; ok is false for any other error (#1229). An untracked file
// in the way counts as Removed unless ref has a file in its place: where ref has a folder,
// nothing can bring it back after the switch. SwitchCarrying carries the changes across when
// nothing is Removed.
func (r *Repo) InTheWay(ctx context.Context, ref string, err error) (o Overwritten, ok bool) {
	var gerr *Error
	if !errors.As(err, &gerr) {
		return o, false
	}
	if o, ok = ParseOverwritten(gerr.Stderr); !ok || len(o.Untracked) == 0 {
		return o, ok
	}
	types, terr := r.treeEntryTypes(ctx, r.checkoutTarget(ctx, ref), o.Untracked)
	var files []string
	for _, p := range o.Untracked {
		if terr == nil && types[p] == "blob" {
			files = append(files, p)
		} else {
			o.Removed = append(o.Removed, p)
		}
	}
	o.Untracked = files
	return o, true
}

// checkoutTarget is what Checkout(ref) checks out: a local branch, the local branch of a
// remote-tracking one when there is one, or ref itself.
func (r *Repo) checkoutTarget(ctx context.Context, ref string) string {
	if r.refExists(ctx, "refs/heads/"+ref) {
		return "refs/heads/" + ref
	}
	if r.refExists(ctx, "refs/remotes/"+ref) {
		if _, local, ok := strings.Cut(ref, "/"); ok && r.refExists(ctx, "refs/heads/"+local) {
			return "refs/heads/" + local
		}
		return "refs/remotes/" + ref
	}
	return ref
}

// treeEntryTypes says what each of paths is in commit's tree: "blob" for a file or a
// symlink, "tree" for a folder, "commit" for a submodule; paths it doesn't have are left out.
// It reads trees only, which a partial clone always has.
func (r *Repo) treeEntryTypes(ctx context.Context, commit string, paths []string) (map[string]string, error) {
	if err := CheckRevs(commit); err != nil {
		return nil, err
	}
	out, err := r.readCmd(ctx, Cmd{Args: append([]string{"ls-tree", "-z", commit, "--"}, paths...), Env: []string{"GIT_LITERAL_PATHSPECS=1"}})
	if err != nil {
		return nil, err
	}
	types := map[string]string{}
	for entry := range strings.SplitSeq(string(out), "\x00") {
		// "<mode> <type> <object>\t<path>"
		meta, path, found := strings.Cut(entry, "\t")
		if f := strings.Fields(meta); found && len(f) == 3 {
			types[path] = f[1]
		}
	}
	return types, nil
}

// SwitchCarrying checks out ref as Checkout does, and when local changes are in the way,
// carries them across: it stashes the files git names, checks out ref, and pops the stash,
// with what was staged staged again where git can do that (#1229). An untracked file in the
// way comes back over ref's own copy, as a change to it. When putting the changes back
// conflicts, the stash is kept and the conflicts are left to resolve, as popping it would.
//
// untrack are files to leave untracked after the switch: those an earlier SwitchCarrying
// made changes to the copies of the branch being left, when going back.
//
// A refusal it can't carry changes across, as for an untracked folder where ref has a file,
// comes back as git gave it, with nothing changed.
func (r *Repo) SwitchCarrying(ctx context.Context, ref string, untrack []string) (Carried, error) {
	var c Carried
	left := r.Head(ctx).Commit
	// The files to go back untracked are those still here, changed or not.
	var keep []string
	for _, p := range untrack {
		if _, err := os.Lstat(filepath.Join(r.dir, filepath.FromSlash(p))); err == nil && left != "" {
			keep = append(keep, p)
		}
	}
	id := ""
	if err := r.Checkout(ctx, ref); err != nil {
		o, ok := r.InTheWay(ctx, ref, err)
		if !ok || len(o.Removed) > 0 {
			return c, err
		}
		name := ref
		if IsCommitID(ref) {
			name = ref[:7]
		}
		var serr error
		id, serr = r.StashSave(ctx, "Switching to "+name, len(o.Untracked) > 0, slices.Concat(o.Changed, o.Untracked))
		if errors.Is(serr, ErrNothingToStash) {
			return c, fmt.Errorf("%w: %w", ErrNotCarried, err)
		} else if serr != nil {
			return c, serr
		}
		c.Stashed = true
		if err := r.Checkout(ctx, ref); err != nil {
			if perr := r.StashPopStaged(ctx, id); perr != nil {
				return c, fmt.Errorf("%w: %w, and putting them back failed: %w", ErrStillStashed, err, perr)
			}
			return c, err
		}
		c.Untracked = o.Untracked
	}
	// The files going back untracked return to the index as the branch left had them, so a
	// stash that changed them there merges cleanly; then they leave it.
	if len(keep) > 0 {
		if _, err := r.Write(ctx, pathspecCmd(keep, "restore", "--source="+left, "--staged", "--worktree")); err != nil {
			return c, stillStashed(id, err)
		}
	}
	if id != "" {
		// Not with --index while files are going back untracked: it resets the index to HEAD
		// before merging, which takes them out again, and the stash's changes to them then
		// clash with their going. What was staged is staged again after.
		staged := len(keep) == 0
		var err error
		if c.Conflicted, err = r.popCarried(ctx, id, c.Untracked, staged); err != nil {
			return c, stillStashed(id, err)
		}
		if !staged && !c.Conflicted {
			r.restage(ctx, id)
		}
	}
	if len(keep) > 0 {
		// -f as the index has the branch's copy, which is neither the file nor in HEAD; the
		// file stays as it is.
		if _, err := r.Write(ctx, pathspecCmd(keep, "rm", "--cached", "-f", "-q", "--ignore-unmatch")); err != nil {
			return c, err
		}
	}
	return c, nil
}

// popCarried pops the stash SwitchCarrying made, with what was staged staged again when staged
// is true, and puts untracked files back over the branch's copies of them, which git stash pop
// won't do: it doesn't write over a file that's there.
func (r *Repo) popCarried(ctx context.Context, id string, untracked []string, staged bool) (conflicted bool, err error) {
	if staged {
		err = r.StashPopStaged(ctx, id)
	} else {
		err = r.StashPop(ctx, id)
	}
	if errors.Is(err, ErrStashConflict) {
		return true, nil
	}
	var gerr *Error
	if len(untracked) == 0 || !errors.As(err, &gerr) || !strings.Contains(gerr.Stderr, "could not restore untracked files from stash") {
		return false, err
	}
	// git put back the tracked changes, conflicted or not, before giving up on the untracked
	// files, and kept the stash.
	u, err := r.ReadString(ctx, "rev-parse", "--verify", "-q", id+"^3")
	if err != nil {
		return false, err
	}
	if _, err := r.Write(ctx, pathspecCmd(untracked, "restore", "--source="+strings.TrimSpace(u), "--worktree")); err != nil {
		return false, err
	}
	st, err := r.Status(ctx)
	if err != nil {
		return false, err
	}
	if slices.ContainsFunc(st.Files, func(f FileStatus) bool { return f.Conflicted }) {
		return true, nil
	}
	return false, r.StashDrop(ctx, id)
}

// restage stages again what was staged when the stash id was made, after it was popped without
// --index, as git apply --cached can. It's left as the pop left it when that won't apply. New
// files are left out: the pop stages those itself.
func (r *Repo) restage(ctx context.Context, id string) {
	patch, err := r.Read(ctx, "diff-tree", "-r", "--binary", "--diff-filter=a", id+"^2^", id+"^2")
	if err != nil || len(bytes.TrimSpace(patch)) == 0 {
		return
	}
	_, _ = r.Write(ctx, Cmd{Args: []string{"apply", "--cached"}, Stdin: bytes.NewReader(patch)})
}

// stillStashed marks an error SwitchCarrying met after stashing, when the changes are still
// in the stash.
func stillStashed(id string, err error) error {
	if id == "" {
		return err
	}
	return fmt.Errorf("%w: %w", ErrStillStashed, err)
}
