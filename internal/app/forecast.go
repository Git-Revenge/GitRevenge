package app

import (
	"context"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// ForecastConflict is a file a merge or rebase would stop on.
type ForecastConflict struct {
	Path string `json:"path"`
	// Places is how many separate conflicts the file would have; 0 when that can't be
	// counted, such as a binary file.
	Places int `json:"places"`
	// Combinable is how many of them read as code with the sides changing different tokens,
	// so the conflict tool would suggest them combined.
	Combinable int `json:"combinable"`
}

// ForecastCommit is a commit a merge would bring in or a rebase would write again.
type ForecastCommit struct {
	ID      string `json:"id"`
	Subject string `json:"subject"`
	Author  string `json:"author"`
	// FixupOf is the commit in the same list this one is a fixup! or squash! for, or "".
	FixupOf string `json:"fixupOf"`
}

// MergePreview is what merging a branch, tag or commit into the checked-out branch would do
// (issue #594). Nothing is changed to work it out.
type MergePreview struct {
	// Missing, in a partial clone, lists the file versions the forecast needs that were never
	// downloaded (#1010). Nothing else is filled in: the dialog downloads them and asks again.
	Missing []string `json:"missing,omitempty"`
	// Into is the checked-out branch, or "" when HEAD is detached.
	Into string `json:"into"`
	// AlreadyMerged means there is nothing to merge.
	AlreadyMerged bool `json:"alreadyMerged"`
	// FastForward means the checked-out branch can simply move forward: no merge commit is
	// needed, and nothing can conflict.
	FastForward bool `json:"fastForward"`
	// Commits come in newest first, up to a cap; CommitCount is how many there are in all.
	Commits     []ForecastCommit `json:"commits"`
	CommitCount int              `json:"commitCount"`
	// IntoOnly is how many commits the checked-out branch has that the other side doesn't.
	IntoOnly  int                `json:"intoOnly"`
	Files     int                `json:"files"`
	Conflicts []ForecastConflict `json:"conflicts"`
	// Unknown means the conflicts couldn't be worked out; Conflicts then says nothing.
	Unknown bool `json:"unknown"`
	// PastEdge means a shallow clone's history stops before where the two part (#1006): git
	// would merge them as unrelated. Nothing else is filled in; more history comes first.
	PastEdge bool `json:"pastEdge,omitempty"`
}

// RebasePreview is what rebasing the checked-out branch onto another commit would do.
type RebasePreview struct {
	// Missing is as for MergePreview.
	Missing []string `json:"missing,omitempty"`
	// Branch is the checked-out branch, or "" when HEAD is detached.
	Branch string `json:"branch"`
	// Commits are written again oldest first, up to a cap; CommitCount is how many in all.
	Commits     []ForecastCommit `json:"commits"`
	CommitCount int              `json:"commitCount"`
	// Fixups is how many of them are fixup! or squash! commits for another in the list.
	Fixups int `json:"fixups"`
	// UpToDate means the branch is already on top of the target.
	UpToDate bool `json:"upToDate"`
	// StopsAt is the first commit that wouldn't apply, with its subject and the files in
	// conflict there; "" when every commit tried applies.
	StopsAt        string             `json:"stopsAt"`
	StopsAtSubject string             `json:"stopsAtSubject"`
	StopsAtNumber  int                `json:"stopsAtNumber"`
	Conflicts      []ForecastConflict `json:"conflicts"`
	// Incomplete means not every commit could be tried; none of those tried conflicts.
	Incomplete bool `json:"incomplete"`
	// Pushed means some of these commits are already on Upstream, so a force push will be
	// needed afterwards.
	Pushed   bool   `json:"pushed"`
	Upstream string `json:"upstream"`
	// PastEdge is as for MergePreview: a rebase would write again every commit the clone has.
	PastEdge bool `json:"pastEdge,omitempty"`
	// For folding the staged changes into a commit (#1238): how many files are staged, whether
	// unstaged changes are set aside while it runs, and whether it's the staged changes that
	// wouldn't apply to the commit, rather than a commit after it.
	Staged        int  `json:"staged,omitempty"`
	Unstaged      bool `json:"unstaged,omitempty"`
	StopsOnStaged bool `json:"stopsOnStaged,omitempty"`
}

func forecastConflicts(ctx context.Context, g *git.Repo, in []git.ForecastConflict) []ForecastConflict {
	out := make([]ForecastConflict, 0, len(in))
	var paths []string
	for _, c := range in {
		if len(c.Texts) > 0 {
			paths = append(paths, c.Path)
		}
	}
	langs := fileLanguages(g, paths)
	for _, c := range in {
		out = append(out, ForecastConflict{Path: c.Path, Places: c.Places, Combinable: combinable(ctx, langs[c.Path], c.Texts)})
	}
	return out
}

func forecastCommits(in []git.ForecastCommit) []ForecastCommit {
	out := make([]ForecastCommit, 0, len(in))
	for _, c := range in {
		out = append(out, ForecastCommit{ID: c.ID, Subject: c.Subject, Author: c.Author, FixupOf: c.FixupOf})
	}
	return out
}

// currentBranch returns the checked-out branch's name, or "" when HEAD is detached.
func currentBranch(ctx context.Context, g *git.Repo) string {
	name, err := g.ReadString(ctx, "symbolic-ref", "--short", "-q", "HEAD")
	if err != nil {
		return ""
	}
	return name
}

// PreviewMerge says what merging source into the checked-out branch would do.
func (a *App) PreviewMerge(path, source string) (MergePreview, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return MergePreview{}, err
	}
	if strings.TrimSpace(source) == "" {
		return MergePreview{}, userError("Choose what to merge.")
	}
	ctx := context.Background()
	// Past a shallow clone's edge there's nothing to forecast, nor to download for it.
	if r.Git.PartsPastEdge(ctx, "HEAD", source) {
		return MergePreview{Into: currentBranch(ctx, r.Git), PastEdge: true, Commits: []ForecastCommit{}, Conflicts: []ForecastConflict{}}, nil
	}
	if missing, err := r.Git.MergeNeeds(ctx, "HEAD", source); err != nil {
		return MergePreview{}, friendly(err)
	} else if len(missing) > 0 {
		return MergePreview{Missing: missing, Commits: []ForecastCommit{}, Conflicts: []ForecastConflict{}}, nil
	}
	// Whatever else the merge reads (a rename's other side, say) isn't downloaded behind the
	// preview: it says the conflicts couldn't be checked, and the merge itself downloads.
	f, err := r.Git.ForecastMerge(git.NoDownloads(ctx), "HEAD", source)
	if err != nil {
		return MergePreview{}, friendly(err)
	}
	return MergePreview{
		Into: currentBranch(ctx, r.Git), AlreadyMerged: f.AlreadyMerged, FastForward: f.FastForward,
		Commits: forecastCommits(f.Commits), CommitCount: f.CommitCount, IntoOnly: f.OursOnly, Files: f.Files,
		Conflicts: forecastConflicts(ctx, r.Git, f.Conflicts), Unknown: f.Incomplete,
	}, nil
}

// PreviewRebase says what rebasing the checked-out branch onto another commit would do.
func (a *App) PreviewRebase(path, onto string) (RebasePreview, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return RebasePreview{}, err
	}
	if strings.TrimSpace(onto) == "" {
		return RebasePreview{}, userError("Choose what to rebase onto.")
	}
	ctx := context.Background()
	branch := currentBranch(ctx, r.Git)
	// A named branch has an upstream to check; a detached HEAD is just a commit.
	tip := branch
	if tip == "" {
		tip = "HEAD"
	}
	if r.Git.PartsPastEdge(ctx, tip, onto) {
		return RebasePreview{Branch: branch, PastEdge: true, Commits: []ForecastCommit{}, Conflicts: []ForecastConflict{}}, nil
	}
	if missing, err := r.Git.MergeNeeds(ctx, tip, onto); err != nil {
		return RebasePreview{}, friendly(err)
	} else if len(missing) > 0 {
		return RebasePreview{Missing: missing, Branch: branch, Commits: []ForecastCommit{}, Conflicts: []ForecastConflict{}}, nil
	}
	f, err := r.Git.ForecastRebase(git.NoDownloads(ctx), tip, onto)
	if err != nil {
		return RebasePreview{}, friendly(err)
	}
	p := RebasePreview{
		Branch: branch, Commits: forecastCommits(f.Commits), CommitCount: f.CommitCount, UpToDate: f.UpToDate,
		StopsAt: f.StopsAt, Conflicts: forecastConflicts(ctx, r.Git, f.Conflicts), Incomplete: f.Incomplete, Pushed: f.Pushed, Upstream: f.Upstream,
	}
	for i, c := range p.Commits {
		if c.FixupOf != "" {
			p.Fixups++
		}
		if c.ID == p.StopsAt {
			p.StopsAtSubject, p.StopsAtNumber = c.Subject, i+1
		}
	}
	return p, nil
}
