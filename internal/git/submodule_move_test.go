package git

import (
	"context"
	"strings"
	"testing"
)

// moved reads the status with each submodule's move counted, as the changes panel gets it.
func moved(t *testing.T, repo *Repo) map[string]FileStatus {
	t.Helper()
	st, err := repo.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	repo.CountLines(context.Background(), &st)
	repo.CountSubmoduleMoves(context.Background(), &st)
	m := map[string]FileStatus{}
	for _, f := range st.Files {
		m[f.Path] = f
	}
	return m
}

func isMove(t *testing.T, when string, got *SubmoduleMove, want SubmoduleMove) {
	t.Helper()
	if got == nil || *got != want {
		t.Errorf("%s: move %+v, want %+v", when, got, want)
	}
}

// #1240: a submodule's row says which way its commit moved: new commits, commits back, or both.
func TestStatusSaysWhichWayASubmoduleMoved(t *testing.T) {
	t.Parallel()
	fx, _ := withSubmodule(t, "lib")
	repo := OpenRepo(newTestRunner(t), fx.Dir)

	// Changed inside only: its commit didn't move.
	fx.WriteFile("lib/lib.txt", "library, edited\n")
	if f := moved(t, repo)["lib"]; !f.SubmoduleChanges || f.UnstagedMove != nil || f.StagedMove != nil {
		t.Errorf("changed inside: %+v", f)
	}
	inside(fx, "lib", "checkout", "--", "lib.txt")

	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "One")
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "Two")
	f := moved(t, repo)["lib"]
	isMove(t, "two commits inside", f.UnstagedMove, SubmoduleMove{New: 2})
	// Not git's "+1 −1" for the "Subproject commit" line: a submodule has no lines.
	if f.Added != 0 || f.Deleted != 0 || f.Binary {
		t.Errorf("lines counted for a submodule: %+v", f)
	}

	fx.Git("add", "lib")
	f = moved(t, repo)["lib"]
	isMove(t, "staged", f.StagedMove, SubmoduleMove{New: 2})
	if f.UnstagedMove != nil || f.Added != 0 || f.Deleted != 0 {
		t.Errorf("staged: %+v, unstaged move %+v", f, f.UnstagedMove)
	}

	// Staged, and moved again: each part has its own move, and neither has lines.
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "Three")
	f = moved(t, repo)["lib"]
	isMove(t, "staged part", f.StagedMove, SubmoduleMove{New: 2})
	isMove(t, "unstaged part", f.UnstagedMove, SubmoduleMove{New: 1})
	if f.StagedLines != nil || f.UnstagedLines != nil {
		t.Errorf("parts counted for a submodule: %+v, %+v", f.StagedLines, f.UnstagedLines)
	}
	fx.Git("add", "lib")

	// Recorded, then one back: what a pull that moved it leaves.
	fx.Commit("Move lib")
	inside(fx, "lib", "checkout", "-q", "HEAD~1")
	isMove(t, "one back", moved(t, repo)["lib"].UnstagedMove, SubmoduleMove{Back: 1})

	// A commit of its own from there: on another line.
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "Elsewhere")
	isMove(t, "both ways", moved(t, repo)["lib"].UnstagedMove, SubmoduleMove{New: 1, Back: 1})
}

// A commit the submodule hasn't got, as a pull records before it's fetched in the submodule,
// can't be counted, and says why.
func TestASubmoduleMoveToACommitItHasntGotIsntCounted(t *testing.T) {
	t.Parallel()
	fx, recorded := withSubmodule(t, "lib")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	elsewhere := strings.Repeat("1", len(recorded))
	fx.Git("update-index", "--cacheinfo", "160000,"+elsewhere+",lib")

	f := moved(t, repo)["lib"]
	isMove(t, "staged", f.StagedMove, SubmoduleMove{Unknown: SubmoduleMissing})
	isMove(t, "checked out", f.UnstagedMove, SubmoduleMove{Unknown: SubmoduleMissing})
}

// In a commit's file list, a submodule is a commit that moved, not a line (#1240).
func TestACommitsSubmoduleChangeSaysWhichWayItMoved(t *testing.T) {
	t.Parallel()
	fx, _ := withSubmodule(t, "lib")
	added := fx.Head()
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "One")
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "Two")
	fx.WriteFile("app.txt", "app, edited\n")
	id := fx.Commit("Move lib")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	files := func(id string) map[string]FileChange {
		t.Helper()
		changes, _, err := repo.ChangedFiles(context.Background(), CommitDetail{ID: id, Parents: []string{id + "~1"}})
		if err != nil {
			t.Fatal(err)
		}
		m := map[string]FileChange{}
		for _, c := range changes {
			m[c.Path] = c
		}
		return m
	}

	got := files(id)
	lib, app := got["lib"], got["app.txt"]
	if !lib.Submodule || lib.Status != "M" || lib.Added != 0 || lib.Deleted != 0 {
		t.Errorf("lib: %+v", lib)
	}
	isMove(t, "lib", lib.Move, SubmoduleMove{New: 2})
	if app.Submodule || app.Move != nil || app.Added != 1 || app.Deleted != 1 {
		t.Errorf("app.txt: %+v", app)
	}

	// Added: a submodule, with no move to count.
	if lib := files(added)["lib"]; !lib.Submodule || lib.Status != "A" || lib.Move != nil || lib.Added != 0 {
		t.Errorf("the commit that added it: %+v", lib)
	}

	// No longer checked out here: nothing to count in.
	fx.Git("submodule", "deinit", "-q", "-f", "lib")
	isMove(t, "not checked out", files(id)["lib"].Move, SubmoduleMove{Unknown: SubmoduleNotHere})
}

// Opening a submodule's change lists the commits between, each way, and what isn't committed in
// it when it's the commit checked out.
func TestSubmoduleLogListsTheCommitsBetween(t *testing.T) {
	t.Parallel()
	fx, recorded := withSubmodule(t, "lib")
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "One")
	inside(fx, "lib", "commit", "-q", "--allow-empty", "-m", "Two")
	two := inside(fx, "lib", "rev-parse", "HEAD")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	subjects := func(cs []SubmoduleCommit) string {
		var s []string
		for _, c := range cs {
			s = append(s, c.Subject)
		}
		return strings.Join(s, ", ")
	}

	sl, err := repo.SubmoduleLog(ctx, "lib", recorded, two, true)
	if err != nil {
		t.Fatal(err)
	}
	if sl.Move != (SubmoduleMove{New: 2}) || subjects(sl.New) != "Two, One" || len(sl.Back) != 0 || sl.Changed != 0 || sl.Untracked != 0 {
		t.Errorf("forward: %+v", sl)
	}
	if c := sl.New[0]; c.ID != two || c.Author != "Test User" || c.When == 0 {
		t.Errorf("a commit: %+v", c)
	}

	// The other way round, those are commits back.
	if sl, _ := repo.SubmoduleLog(ctx, "lib", two, recorded, false); sl.Move != (SubmoduleMove{Back: 2}) || subjects(sl.Back) != "Two, One" || len(sl.New) != 0 {
		t.Errorf("back: %+v", sl)
	}

	fx.WriteFile("lib/lib.txt", "library, edited\n")
	fx.WriteFile("lib/new.txt", "new\n")
	fx.WriteFile("lib/docs/more.txt", "more\n")
	if sl, _ := repo.SubmoduleLog(ctx, "lib", recorded, two, true); sl.Changed != 1 || sl.Untracked != 2 {
		t.Errorf("inside: %d changed, %d new, want 1 and 2", sl.Changed, sl.Untracked)
	}
	if sl, _ := repo.SubmoduleLog(ctx, "lib", recorded, two, false); sl.Changed != 0 || sl.Untracked != 0 {
		t.Errorf("not asked inside: %+v", sl)
	}

	// Only commit ids, and only a submodule: never this repository, or a path out of it.
	if _, err := repo.SubmoduleLog(ctx, "lib", "HEAD~1", two, false); err == nil {
		t.Error("a revision that isn't an id was read")
	}
	for _, rel := range []string{"", ".", "../lib", "app.txt", "missing"} {
		if sl, err := repo.SubmoduleLog(ctx, rel, recorded, two, false); err != nil || sl.Move.Unknown != SubmoduleNotHere {
			t.Errorf("%q: %+v, %v", rel, sl, err)
		}
	}
}
