package git

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Folding the staged changes into an earlier commit (#1238): they're committed as a fixup! for
// it, as git commit --fixup does, and an interactive rebase from its parent puts the fixup just
// after it, set to fold in, as --autosquash would. The plan names commits by id: autosquash
// matches the fixup to the oldest commit with that subject, and two commits can share one.

// FoldPlace is a commit as a place to fold the staged changes into.
type FoldPlace struct {
	// Commit is its full id, and Parent its first parent's, "" for a first commit.
	Commit  string
	Parent  string
	Subject string
	// Merge means it has more than one parent.
	Merge bool
	// OnHead means it's HEAD or in HEAD's history; Head that it's HEAD itself.
	OnHead bool
	Head   bool
	// MergesAfter means there's a merge between it and HEAD, which a rebase would flatten.
	MergesAfter bool
}

// FoldPlace reads commit as a place to fold the staged changes into.
func (r *Repo) FoldPlace(ctx context.Context, commit string) (FoldPlace, error) {
	if err := CheckRevs(commit); err != nil {
		return FoldPlace{}, err
	}
	line, err := r.ReadString(ctx, "log", "-1", "--format=%H %P%x1f%s", commit+"^{commit}", "--")
	if err != nil {
		return FoldPlace{}, err
	}
	idList, subject, _ := strings.Cut(line, "\x1f")
	ids := strings.Fields(idList)
	if len(ids) == 0 {
		return FoldPlace{}, fmt.Errorf("%q isn't a commit", commit)
	}
	p := FoldPlace{Commit: ids[0], Subject: subject, Merge: len(ids) > 2}
	if len(ids) > 1 {
		p.Parent = ids[1]
	}
	head, err := r.ReadString(ctx, "rev-parse", "--verify", "-q", "HEAD")
	if err != nil {
		return p, nil
	}
	p.Head = p.Commit == head
	p.OnHead = p.Head || r.isAncestor(ctx, p.Commit, head)
	if p.OnHead && !p.Head {
		merges, err := r.ReadString(ctx, "rev-list", "--merges", "-n", "1", p.Commit+"..HEAD", "--")
		if err != nil {
			return FoldPlace{}, err
		}
		p.MergesAfter = merges != ""
	}
	return p, nil
}

// CommitFixup commits the staged changes as a fixup! for target, as git commit --fixup does,
// and returns the new commit's id. Hooks run and signing follows git config, as for any commit.
func (r *Repo) CommitFixup(ctx context.Context, target string) (string, error) {
	if !isObjectID(target) {
		return "", fmt.Errorf("%q isn't a commit id", target)
	}
	return r.commitStaged(ctx, "commit", "--fixup="+target)
}

// AmendStaged adds the staged changes to the last commit, keeping its message.
func (r *Repo) AmendStaged(ctx context.Context) (string, error) {
	return r.commitStaged(ctx, "commit", "--amend", "--no-edit")
}

func (r *Repo) commitStaged(ctx context.Context, args ...string) (string, error) {
	// As in Commit, an empty commit is refused up front: git says so on stdout, not stderr.
	if !r.HasStaged(ctx) {
		return "", ErrNothingStaged
	}
	if _, err := r.Write(ctx, Cmd{Args: args, Env: []string{"GIT_EDITOR=true"}}); err != nil {
		return "", err
	}
	return r.ReadString(ctx, "rev-parse", "HEAD")
}

// FoldPlan is items, the plan of the commits after target's parent, with fixup moved to just
// after target, which comes first, and set to fold into it.
func FoldPlan(items []RebaseItem, target, fixup string) ([]RebaseItem, error) {
	var rest []RebaseItem
	var fix *RebaseItem
	for _, it := range items {
		if it.Commit == fixup {
			f := it
			f.Action = "fixup"
			fix = &f
			continue
		}
		rest = append(rest, it)
	}
	if fix == nil || len(rest) == 0 || rest[0].Commit != target {
		return nil, fmt.Errorf("%.7s isn't the first commit after its parent, or %.7s isn't on the branch", target, fixup)
	}
	return append([]RebaseItem{rest[0], *fix}, rest[1:]...), nil
}

// FoldRebase runs plan from base as InteractiveRebase does, setting aside the unstaged
// changes while it runs and putting them back at the end (--autostash). If it stops with
// conflicts it returns ErrConflicts, and the rebase stays in progress.
func (r *Repo) FoldRebase(ctx context.Context, base string, plan []RebaseItem) error {
	return r.interactiveRebase(ctx, base, plan, "--autostash")
}

// ForecastFold says what folding the staged changes into p's commit would do: its plan,
// replayed in memory with the staged changes as a fixup just after it. The fixup is a loose
// commit made from a copy of the index, which nothing points at. It returns the commits that
// would be written again, oldest first: the commit, then those after it.
func (r *Repo) ForecastFold(ctx context.Context, p FoldPlace) (PlanForecast, []RebaseItem, error) {
	if p.Parent == "" {
		return PlanForecast{}, nil, errors.New("a first commit has no parent to rebase from")
	}
	items, err := r.RebasePlan(ctx, p.Parent)
	if err != nil {
		return PlanForecast{}, nil, err
	}
	tree, err := r.indexTree(ctx)
	if err != nil {
		return PlanForecast{}, nil, err
	}
	fix, err := r.runner.Output(ctx, Cmd{Dir: r.dir, Args: []string{"commit-tree", tree, "-p", "HEAD", "-m", "fixup"}, Env: forecastIdentity})
	if err != nil {
		return PlanForecast{}, nil, err
	}
	plan, err := FoldPlan(append(items, RebaseItem{Commit: fix, Action: "pick"}), p.Commit, fix)
	if err != nil {
		return PlanForecast{}, nil, err
	}
	f, err := r.ForecastPlan(ctx, p.Parent, plan)
	return f, items, err
}

// indexTree writes the staged tree into the object store from a copy of the index, which
// isn't touched: write-tree takes its lock and saves a cache in it. Objects a partial clone
// never downloaded aren't looked for (--missing-ok): the tree only names them.
func (r *Repo) indexTree(ctx context.Context) (string, error) {
	p, err := r.ReadString(ctx, "rev-parse", "--git-path", "index")
	if err != nil {
		return "", err
	}
	if !filepath.IsAbs(p) {
		p = filepath.Join(r.dir, p)
	}
	tmp, err := copyToTemp(p, "gitrevenge-index-")
	if err != nil {
		return "", err
	}
	defer func() { _ = os.Remove(tmp) }()
	return r.runner.Output(ctx, Cmd{Dir: r.dir, Args: []string{"write-tree", "--missing-ok"}, Env: []string{"GIT_INDEX_FILE=" + tmp}})
}

// copyToTemp copies the file at p to a new temporary file and returns that file's path.
func copyToTemp(p, prefix string) (string, error) {
	in, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer func() { _ = in.Close() }()
	out, err := os.CreateTemp("", prefix)
	if err != nil {
		return "", err
	}
	_, err = io.Copy(out, in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		_ = os.Remove(out.Name())
		return "", err
	}
	return out.Name(), nil
}
