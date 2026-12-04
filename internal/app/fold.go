package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/session"
)

// Folding the staged changes into an earlier commit, from its menu in the graph (#1238).

// FoldTarget says whether the staged changes can go into a commit: folded into it, or
// committed as a fixup! for it.
type FoldTarget struct {
	// On means the commit is on the checked-out branch: only then does its menu offer either.
	On bool `json:"on"`
	// Head means it's the branch's newest commit: folding into it amends it, keeping its message.
	Head bool `json:"head"`
	// Why says why the staged changes can't be committed now, such as an operation in
	// progress; FoldWhy why they can't be folded into this commit. "" when they can.
	Why     string `json:"why"`
	FoldWhy string `json:"foldWhy"`
}

// FoldTarget says whether the staged changes can be folded into commit. stackParent is the
// checked-out branch's, as the graph knows it ("" for none): the commits below where the branch
// left it, or its remote's default branch, aren't the branch's own to fold into.
func (a *App) FoldTarget(path, commit, stackParent string) (FoldTarget, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return FoldTarget{}, err
	}
	t, _, err := a.foldTarget(context.Background(), path, r, commit, stackParent)
	return t, err
}

func (a *App) foldTarget(ctx context.Context, path string, r *session.Repo, commit, stackParent string) (FoldTarget, git.FoldPlace, error) {
	head := r.Git.Head(ctx)
	if head.Branch == "" {
		return FoldTarget{}, git.FoldPlace{}, nil
	}
	p, err := r.Git.FoldPlace(ctx, commit)
	if err != nil {
		return FoldTarget{}, p, friendly(err)
	}
	if !p.OnHead {
		return FoldTarget{}, p, nil
	}
	t := FoldTarget{On: true, Head: p.Head}
	switch {
	case p.Merge:
		t.FoldWhy = "It's a merge, which has no one change of its own to add them to."
	case !p.Head && p.Parent == "":
		t.FoldWhy = "It's the first commit: there's nothing before it to rebase from."
	case p.MergesAfter:
		t.FoldWhy = "There's a merge after it, which rebasing the commits after it would flatten."
	}
	if t.FoldWhy == "" {
		if base, _ := a.BranchPatchBase(path, head.Branch, stackParent); base != "" {
			if at, err := r.Git.ReadString(ctx, "merge-base", "HEAD", base); err == nil && r.Git.IsAncestor(ctx, p.Commit, at) {
				t.FoldWhy = "It's on " + base + " too, whose history folding into it would rewrite."
			}
		}
	}
	if st, err := r.Git.OperationState(ctx, r.GitDir); err == nil && st.Op != git.None {
		t.Why = "Finish the " + string(st.Op) + " in progress first."
	} else if out, _ := r.Git.ReadString(ctx, "ls-files", "--unmerged"); out != "" {
		t.Why = "Resolve the conflicted files first."
	} else if !r.Git.HasStaged(ctx) {
		t.Why = "Nothing is staged."
	}
	return t, p, nil
}

// PreviewFold says what folding the staged changes into commit would do: the commits written
// again, from it to the branch's tip, and whether the rebase would stop on conflicts. Nothing
// is changed.
func (a *App) PreviewFold(path, commit, stackParent string) (RebasePreview, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return RebasePreview{}, err
	}
	ctx := context.Background()
	t, p, err := a.foldTarget(ctx, path, r, commit, stackParent)
	if err != nil {
		return RebasePreview{}, err
	}
	if why := foldRefusal(t, commit); why != "" {
		return RebasePreview{}, userError(why)
	}
	branch := currentBranch(ctx, r.Git)
	out := RebasePreview{Branch: branch, Commits: []ForecastCommit{}, Conflicts: []ForecastConflict{}, Staged: stagedCount(ctx, r.Git)}
	if p.Head {
		// An amend: nothing is replayed, so nothing can conflict.
		out.Commits, out.CommitCount = []ForecastCommit{{ID: p.Commit, Subject: p.Subject}}, 1
		out.Pushed, out.Upstream = pushedSince(ctx, r.Git, branch, p.Parent)
		return out, nil
	}
	out.Unstaged = hasUnstaged(ctx, r.Git)
	if missing, err := r.Git.ReplayNeeds(ctx, p.Parent, "HEAD"); err != nil {
		return RebasePreview{}, friendly(err)
	} else if len(missing) > 0 {
		out.Missing = missing
		return out, nil
	}
	f, items, err := r.Git.ForecastFold(git.NoDownloads(ctx), p)
	if err != nil {
		return RebasePreview{}, friendly(err)
	}
	out.CommitCount = len(items)
	for i, it := range items {
		if i < git.ForecastListCap {
			out.Commits = append(out.Commits, ForecastCommit{ID: it.Commit, Subject: it.Subject})
		}
		if it.Commit == f.StopsAt {
			out.StopsAt, out.StopsAtSubject, out.StopsAtNumber = it.Commit, it.Subject, i+1
		}
	}
	// What doesn't apply may be the staged changes themselves, which aren't a commit yet.
	out.StopsOnStaged = f.StopsAt != "" && out.StopsAt == ""
	out.Conflicts = forecastConflicts(ctx, r.Git, f.Conflicts)
	out.Incomplete, out.Pushed, out.Upstream = f.Incomplete, f.Pushed, f.Upstream
	return out, nil
}

// FoldStaged folds the staged changes into commit, on the checked-out branch: a fixup! commit,
// then an interactive rebase from commit's parent that folds it in, as one step that undoes as
// one. Folding into the newest commit amends it, keeping its message. Unstaged changes are set
// aside while the rebase runs and put back after. If it stops on a conflict the banner takes
// over, and aborting there puts the staged changes back. It returns the commit the branch was
// at before, the old version for What changed?.
func (a *App) FoldStaged(path, commit, stackParent string) (string, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return "", err
	}
	ctx := context.Background()
	t, p, err := a.foldTarget(ctx, path, r, commit, stackParent)
	if err != nil {
		return "", err
	}
	if why := foldRefusal(t, commit); why != "" {
		return "", userError(why)
	}
	// Where the branch was, for What changed?: the reflog's last tip before the rebase is the
	// fixup! commit's.
	before := r.Git.Head(ctx).Commit
	label := foldLabel(p.Subject)
	err = a.record(r, label, kindFold, "", func() error {
		if p.Head {
			_, err := r.Git.AmendStaged(ctx)
			return err
		}
		return fold(ctx, r, p)
	})
	if errors.Is(err, git.ErrConflicts) {
		return "", userError("Folding stopped on a conflict. Resolve it, then use Continue in the banner, or Abort to have the changes staged again.")
	}
	if err = commitErr(err); err != nil {
		return "", err
	}
	return before, nil
}

// CommitFixup commits the staged changes as a fixup! for commit, on the checked-out branch, for
// folding in later: a rebase's preview offers to fold fixups into the commits they name.
func (a *App) CommitFixup(path, commit, stackParent string) (string, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return "", err
	}
	ctx := context.Background()
	t, p, err := a.foldTarget(ctx, path, r, commit, stackParent)
	if err != nil {
		return "", err
	}
	switch {
	case !t.On || t.Why != "":
		return "", userError(foldRefusal(FoldTarget{On: t.On, Why: t.Why}, commit))
	case p.Merge:
		return "", userError("It's a merge, which a fixup can't be folded into.")
	}
	var sha string
	err = a.record(r, "Commit “fixup! "+p.Subject+"”", kindCommit, "", func() error {
		var cerr error
		sha, cerr = r.Git.CommitFixup(ctx, p.Commit)
		return cerr
	})
	return sha, commitErr(err)
}

// foldRefusal says why the staged changes can't be folded into commit, or "".
func foldRefusal(t FoldTarget, commit string) string {
	switch {
	case !t.On:
		return shortRef(commit) + " isn't on the checked-out branch."
	case t.Why != "":
		return t.Why
	}
	return t.FoldWhy
}

// foldLabel names a fold for Undo.
func foldLabel(subject string) string {
	return "Fold into “" + subject + "”"
}

// fold commits the staged changes as a fixup for p's commit and rebases from its parent to fold
// it in. Stopped part way, the rebase is left to the banner, with a note that it's a fold; if
// it never started, the fixup is taken back into the staged changes.
func fold(ctx context.Context, r *session.Repo, p git.FoldPlace) error {
	before := r.Git.Head(ctx)
	fix, err := r.Git.CommitFixup(ctx, p.Commit)
	if err != nil {
		return err
	}
	items, err := r.Git.RebasePlan(ctx, p.Parent)
	var plan []git.RebaseItem
	if err == nil {
		plan, err = git.FoldPlan(items, p.Commit, fix)
	}
	if err == nil {
		err = writeFoldNote(r.GitDir, foldNote{fixup: fix, before: before.Commit, target: p.Commit})
	}
	if err == nil {
		err = r.Git.FoldRebase(ctx, p.Parent, plan)
		if err == nil {
			clearFoldNote(r.GitDir)
			return nil
		}
		if st, serr := r.Git.OperationState(ctx, r.GitDir); serr == nil && st.Op == git.Rebase {
			return err
		}
	}
	clearFoldNote(r.GitDir)
	if r.Git.Head(ctx) == (git.HeadState{Branch: before.Branch, Commit: fix}) {
		if rerr := r.Git.Reset(ctx, before.Commit, git.ResetSoft); rerr != nil {
			return errors.Join(err, rerr)
		}
	}
	return err
}

// stagedCount is how many files are staged.
func stagedCount(ctx context.Context, g *git.Repo) int {
	out, err := g.Read(ctx, "diff", "--cached", "--name-only", "-z")
	if err != nil {
		return 0
	}
	return strings.Count(string(out), "\x00")
}

// hasUnstaged says whether tracked files have changes that aren't staged.
func hasUnstaged(ctx context.Context, g *git.Repo) bool {
	_, err := g.Read(ctx, "diff", "--quiet")
	var gerr *git.Error
	return errors.As(err, &gerr)
}

// pushedSince says whether the branch's upstream has any of the commits after since ("" for
// all of them), so rewriting them will need a force push, and names it.
func pushedSince(ctx context.Context, g *git.Repo, branch, since string) (bool, string) {
	if branch == "" {
		return false, ""
	}
	up, err := g.ReadString(ctx, "rev-parse", "--abbrev-ref", "--symbolic-full-name", branch+"@{upstream}")
	if err != nil || up == "" {
		return false, ""
	}
	rng := "HEAD"
	if since != "" {
		rng = since + "..HEAD"
	}
	all, _ := g.ReadString(ctx, "rev-list", "--count", rng, "--")
	mine, _ := g.ReadString(ctx, "rev-list", "--count", rng, "^"+up, "--")
	return all != mine, up
}

// foldNoteFile, in the git folder, notes a fold whose rebase is under way: the fixup commit
// it made, which the rebase started from, where the branch was before that, and the commit
// folded into. A fold stopped on a conflict is finished or aborted from the banner, which
// reads it: finished, it undoes as one step, back to the changes staged; aborted, the changes
// are staged again.
const foldNoteFile = "gitrevenge-fold"

type foldNote struct{ fixup, before, target string }

func readFoldNote(gitDir string) (foldNote, bool) {
	data, err := os.ReadFile(filepath.Join(gitDir, foldNoteFile))
	if err != nil {
		return foldNote{}, false
	}
	f := strings.Split(strings.TrimRight(string(data), "\n"), "\n")
	if len(f) < 3 || f[0] == "" || f[1] == "" || f[2] == "" {
		return foldNote{}, false
	}
	return foldNote{fixup: f[0], before: f[1], target: f[2]}, true
}

func writeFoldNote(gitDir string, n foldNote) error {
	return os.WriteFile(filepath.Join(gitDir, foldNoteFile), []byte(n.fixup+"\n"+n.before+"\n"+n.target+"\n"), 0o644)
}

func clearFoldNote(gitDir string) {
	_ = os.Remove(filepath.Join(gitDir, foldNoteFile))
}

// foldUnderWay returns the note of the fold whose rebase is st, if st is one.
func foldUnderWay(gitDir string, st git.OperationState) (foldNote, bool) {
	n, ok := readFoldNote(gitDir)
	if !ok || st.Op != git.Rebase || st.OrigHead != n.fixup {
		return foldNote{}, false
	}
	return n, true
}

// unfold, after a fold's rebase is aborted, takes the fixup back into the staged changes: the
// branch goes back to where it was, and what the fixup held is staged again.
func unfold(ctx context.Context, g *git.Repo, n foldNote) error {
	head := g.Head(ctx)
	if head.Branch == "" || head.Commit != n.fixup {
		return nil
	}
	return g.Reset(ctx, n.before, git.ResetSoft)
}
