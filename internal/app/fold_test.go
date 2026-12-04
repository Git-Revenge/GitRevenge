package app

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// fileAt reads name as commit has it.
func fileAt(fx *gittest.Repo, commit, name string) string {
	return fx.Git("show", commit+":"+name)
}

func TestFoldIntoTheThirdCommitBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "Add a")
	target := fx.CommitFile("b.txt", "b\n", "Add b")
	fx.CommitFile("c.txt", "c\n", "Add c")
	tip := fx.CommitFile("d.txt", "d\n", "Add d")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	// A fix to what the target added, staged; and a change that isn't staged, which the rebase
	// sets aside and puts back.
	fx.WriteFile("b.txt", "b, fixed\n")
	fx.Git("add", "b.txt")
	fx.WriteFile("c.txt", "c, not staged\n")

	ft, err := a.FoldTarget(tab.Path, target, "")
	if err != nil || !ft.On || ft.Head || ft.Why != "" || ft.FoldWhy != "" {
		t.Fatalf("FoldTarget = %+v, %v", ft, err)
	}
	p, err := a.PreviewFold(tab.Path, target, "")
	if err != nil {
		t.Fatal(err)
	}
	if p.CommitCount != 3 || p.Commits[0].ID != target || p.StopsAt != "" || p.StopsOnStaged || len(p.Conflicts) != 0 || p.Staged != 1 || !p.Unstaged || p.Pushed {
		t.Fatalf("preview = %+v", p)
	}

	before, err := a.FoldStaged(tab.Path, target, "")
	if err != nil {
		t.Fatal(err)
	}
	// Where the branch was, not the fixup! commit the rebase started from.
	if before != tip {
		t.Fatalf("FoldStaged said the branch was at %s, not %s", before, tip)
	}
	if got := fx.Git("rev-parse", "--abbrev-ref", "HEAD"); got != "main" {
		t.Fatalf("on %q after the fold", got)
	}
	if got := fx.Git("log", "--format=%s", "main"); got != "Add d\nAdd c\nAdd b\nAdd a" {
		t.Fatalf("the branch's commits are now:\n%s", got)
	}
	folded := fx.Git("rev-parse", "HEAD~2")
	if got := fileAt(fx, folded, "b.txt"); got != "b, fixed" {
		t.Fatalf("Add b now has b.txt = %q", got)
	}
	// The commits after it change what they changed before.
	for _, n := range []string{"HEAD~1", "HEAD"} {
		was := strings.Replace(n, "HEAD", tip, 1)
		if fx.Git("diff", was+"~1", was) != fx.Git("diff", n+"~1", n) {
			t.Fatalf("%s changes something else now", n)
		}
	}
	if got := fx.Git("diff", "--cached", "--name-only"); got != "" {
		t.Fatalf("still staged: %q", got)
	}
	if got, _ := os.ReadFile(fx.Path("c.txt")); string(got) != "c, not staged\n" {
		t.Fatalf("the unstaged change is now %q", got)
	}
	if st, _ := a.RepoState(tab.Path); st.Operation != "" {
		t.Fatalf("still in progress: %+v", st)
	}
	if _, ok := readFoldNote(fx.Path(".git")); ok {
		t.Fatal("the fold's note was left behind")
	}

	// One undo: the branch is back, the fix staged again, the other change still unstaged.
	if info, _ := a.UndoState(tab.Path); info.Undo != "Fold into “Add b”" {
		t.Fatalf("undo = %q", info.Undo)
	}
	after := fx.Head()
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if fx.Head() != tip {
		t.Fatalf("after Undo main is at %s, want %s", fx.Head(), tip)
	}
	if got := fx.Git("diff", "--cached"); !strings.Contains(got, "+b, fixed") || strings.Contains(got, "c.txt") {
		t.Fatalf("staged after Undo:\n%s", got)
	}
	if got := fx.Git("diff", "--name-only"); got != "c.txt" {
		t.Fatalf("unstaged after Undo: %q", got)
	}
	// And Redo folds it again.
	if err := a.Redo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if fx.Head() != after || fx.Git("diff", "--cached", "--name-only") != "" {
		t.Fatal("Redo should put the branch back on the fold, with nothing staged")
	}
}

// foldConflict makes main with two commits changing one line, the second of which the staged
// change changes again: folded into the first, it doesn't apply.
func foldConflict(t *testing.T) (*gittest.Repo, string, string) {
	fx := gittest.New(t)
	fx.CommitFile("base.txt", "base\n", "Base")
	first := fx.CommitFile("f.txt", "one\n", "First")
	second := fx.CommitFile("f.txt", "two\n", "Second")
	fx.WriteFile("f.txt", "two, fixed\n")
	fx.Git("add", "f.txt")
	return fx, first, second
}

func TestFoldThatStopsOnAConflict(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, first, second := foldConflict(t)
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	index := func() []byte {
		b, err := os.ReadFile(fx.Path(".git/index"))
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	was := index()
	p, err := a.PreviewFold(tab.Path, first, "")
	if err != nil {
		t.Fatal(err)
	}
	if !p.StopsOnStaged || p.StopsAt != "" || len(p.Conflicts) != 1 || p.Conflicts[0].Path != "f.txt" {
		t.Fatalf("preview = %+v", p)
	}
	if !bytes.Equal(index(), was) {
		t.Fatal("the preview changed the index")
	}

	// Stopped: the banner says it's a fold; aborting has the change staged again.
	if _, err := a.FoldStaged(tab.Path, first, ""); err == nil || !strings.Contains(err.Error(), "Abort to have the changes staged again") {
		t.Fatalf("err = %v", err)
	}
	st, _ := a.RepoState(tab.Path)
	if st.Operation != "rebase" || st.FoldInto != first || st.FoldFrom != second || len(st.Conflicts) != 1 {
		t.Fatalf("state = %+v", st)
	}
	if err := a.RunOperationAction(tab.Path, "abort"); err != nil {
		t.Fatal(err)
	}
	if fx.Head() != second || fx.Git("rev-parse", "--abbrev-ref", "HEAD") != "main" {
		t.Fatalf("after Abort HEAD is %s", fx.Git("log", "--oneline", "-3"))
	}
	if got := fx.Git("diff", "--cached"); !strings.Contains(got, "+two, fixed") {
		t.Fatalf("staged after Abort:\n%s", got)
	}
	if info, _ := a.UndoState(tab.Path); info.Undo != "" {
		t.Fatalf("nothing happened, yet undo = %q", info.Undo)
	}
	if _, ok := readFoldNote(fx.Path(".git")); ok {
		t.Fatal("the note outlived the abort")
	}

	// Again, resolved this time: it stops on the staged change, then on Second over it.
	if _, err := a.FoldStaged(tab.Path, first, ""); err == nil {
		t.Fatal("it should stop on the conflict again")
	}
	resolve(t, fx, "f.txt", "one, fixed\n")
	if err := a.RunOperationAction(tab.Path, "continue"); err != nil {
		t.Fatal(err)
	}
	if st, _ := a.RepoState(tab.Path); st.Operation == "rebase" {
		resolve(t, fx, "f.txt", "two, fixed\n")
		if err := a.RunOperationAction(tab.Path, "continue"); err != nil {
			t.Fatal(err)
		}
	}
	if st, _ := a.RepoState(tab.Path); st.Operation != "" {
		t.Fatalf("still going: %+v", st)
	}
	if got := fileAt(fx, "HEAD~1", "f.txt"); got != "one, fixed" {
		t.Fatalf("First has %q", got)
	}
	// Finished from the banner, it still undoes as one step, back to the change staged.
	if info, _ := a.UndoState(tab.Path); info.Undo != "Fold into “First”" {
		t.Fatalf("undo = %q", info.Undo)
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if fx.Head() != second || !strings.Contains(fx.Git("diff", "--cached"), "+two, fixed") {
		t.Fatalf("after Undo: %s\n%s", fx.Git("log", "--oneline", "-3"), fx.Git("diff", "--cached"))
	}
}

func TestFoldIntoTheNewestCommitAmendsIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "Add a")
	tip := fx.CommitFile("b.txt", "b\n", "Add b\n\nWith a body.")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("b.txt", "b, fixed\n")
	fx.Git("add", "b.txt")
	if ft, _ := a.FoldTarget(tab.Path, tip, ""); !ft.On || !ft.Head || ft.Why != "" || ft.FoldWhy != "" {
		t.Fatalf("FoldTarget = %+v", ft)
	}
	if p, err := a.PreviewFold(tab.Path, tip, ""); err != nil || p.CommitCount != 1 || p.Unstaged || len(p.Conflicts) != 0 {
		t.Fatalf("preview = %+v, %v", p, err)
	}
	if _, err := a.FoldStaged(tab.Path, tip, ""); err != nil {
		t.Fatal(err)
	}
	if got := fx.Git("log", "-1", "--format=%B"); got != "Add b\n\nWith a body." {
		t.Fatalf("message = %q", got)
	}
	if fileAt(fx, "HEAD", "b.txt") != "b, fixed" || fx.Git("rev-list", "--count", "HEAD") != "2" {
		t.Fatal("the change should be in the newest commit, with no commit added")
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if fx.Head() != tip || !strings.Contains(fx.Git("diff", "--cached"), "+b, fixed") {
		t.Fatal("Undo should put the commit back, with the change staged")
	}
}

// foldTargets returns FoldTarget for the repository at path, failing the test on an error.
func foldTargets(t *testing.T, a *App, path string) func(commit string) FoldTarget {
	return func(commit string) FoldTarget {
		t.Helper()
		ft, err := a.FoldTarget(path, commit, "")
		if err != nil {
			t.Fatal(err)
		}
		return ft
	}
}

// checkFoldWhy checks each commit is offered, with FoldWhy starting with want ("" for none).
func checkFoldWhy(t *testing.T, target func(string) FoldTarget, cases [][3]string) {
	t.Helper()
	for _, c := range cases {
		name, commit, want := c[0], c[1], c[2]
		ft := target(commit)
		if !ft.On || ft.Why != "" || !strings.HasPrefix(ft.FoldWhy, want) || (want == "") != (ft.FoldWhy == "") {
			t.Errorf("%s: %+v", name, ft)
		}
	}
}

func TestFoldTargetSaysWhereItCantGo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	origin := gittest.NewBare(t)
	fx := gittest.New(t)
	root := fx.CommitFile("a.txt", "a\n", "Root")
	pushed := fx.CommitFile("b.txt", "b\n", "Pushed")
	fx.AddRemote("origin", origin)
	fx.Git("push", "-q", "-u", "origin", "main")
	fx.Branch("side")
	other := fx.CommitFile("s.txt", "s\n", "On side only")
	fx.Checkout("main")
	mine := fx.CommitFile("c.txt", "c\n", "Mine")
	last := fx.CommitFile("d.txt", "d\n", "Last")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	target := foldTargets(t, a, tab.Path)
	if ft := target(last); !ft.On || ft.Why != "Nothing is staged." {
		t.Fatalf("nothing staged: %+v", ft)
	}
	fx.WriteFile("d.txt", "d, fixed\n")
	fx.Git("add", "d.txt")
	checkFoldWhy(t, target, [][3]string{
		{"the newest", last, ""},
		{"the branch's own", mine, ""},
		{"on origin/main", pushed, "It's on origin/main too"},
		{"the first commit", root, "It's the first commit"},
	})
	// A commit only on another branch isn't offered at all, nor anything on a detached HEAD.
	if ft := target(other); ft.On {
		t.Errorf("on another branch: %+v", ft)
	}
	if _, err := a.FoldStaged(tab.Path, other, ""); err == nil || !strings.Contains(err.Error(), "isn't on the checked-out branch") {
		t.Errorf("folding into another branch's commit: %v", err)
	}
	fx.Git("checkout", "-q", "--detach")
	if ft := target(last); ft.On {
		t.Errorf("detached: %+v", ft)
	}
}

func TestFoldTargetAroundMerges(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "Root")
	before := fx.CommitFile("b.txt", "b\n", "Before the merge")
	fx.Branch("side")
	merged := fx.CommitFile("s.txt", "s\n", "On side, merged")
	fx.Checkout("main")
	fx.CommitFile("c.txt", "c\n", "On main")
	if err := fx.Merge("side"); err != nil {
		t.Fatal(err)
	}
	merge := fx.Head()
	last := fx.CommitFile("d.txt", "d\n", "After the merge")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("d.txt", "d, fixed\n")
	fx.Git("add", "d.txt")
	checkFoldWhy(t, foldTargets(t, a, tab.Path), [][3]string{
		{"after the merge", last, ""},
		{"the merge", merge, "It's a merge"},
		{"before it", before, "There's a merge after it"},
		{"brought in by it", merged, "There's a merge after it"},
	})
	if _, err := a.CommitFixup(tab.Path, merge, ""); err == nil {
		t.Error("a fixup for a merge should be refused")
	}
}

func TestFoldTargetFirstCommitWithoutABase(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	root := fx.CommitFile("a.txt", "a\n", "Root")
	fx.CommitFile("b.txt", "b\n", "Next")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "a, fixed\n")
	fx.Git("add", "a.txt")
	if ft, _ := a.FoldTarget(tab.Path, root, ""); !ft.On || !strings.HasPrefix(ft.FoldWhy, "It's the first commit") {
		t.Fatalf("root: %+v", ft)
	}
	// Committed as a fixup instead, for folding in later.
	sha, err := a.CommitFixup(tab.Path, root, "")
	if err != nil {
		t.Fatal(err)
	}
	if fx.Head() != sha || fx.Git("log", "-1", "--format=%s") != "fixup! Root" {
		t.Fatalf("made %s", fx.Git("log", "--oneline", "-1"))
	}
	if info, _ := a.UndoState(tab.Path); info.Undo != "Commit “fixup! Root”" {
		t.Fatalf("undo = %q", info.Undo)
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(fx.Git("diff", "--cached"), "+a, fixed") {
		t.Fatal("Undo should have the change staged again")
	}
}

func TestFoldTargetStopsWhereTheStackStarts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "Root")
	fx.Branch("bottom")
	low := fx.CommitFile("b.txt", "b\n", "On bottom")
	fx.Branch("top")
	high := fx.CommitFile("c.txt", "c\n", "On top")
	fx.CommitFile("d.txt", "d\n", "Top's tip")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("c.txt", "c, fixed\n")
	fx.Git("add", "c.txt")
	if ft, _ := a.FoldTarget(tab.Path, low, "bottom"); !strings.HasPrefix(ft.FoldWhy, "It's on bottom too") {
		t.Fatalf("below the stack's parent: %+v", ft)
	}
	if ft, _ := a.FoldTarget(tab.Path, high, "bottom"); ft.FoldWhy != "" || ft.Why != "" {
		t.Fatalf("top's own: %+v", ft)
	}
}
