package app

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// discardFixture is a repository with every kind of file a discard takes: one partly staged,
// with CRLF and a NUL byte in what isn't staged; a binary one; a tracked file deleted; and an
// untracked file in a folder of its own.
func discardFixture(t *testing.T) (*gittest.Repo, map[string]string) {
	t.Helper()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\n", "a")
	fx.CommitFile("b.bin", "\x00\x01\x02", "b")
	fx.CommitFile("gone.txt", "tracked\n", "gone")
	fx.WriteFile("a.txt", "two\n")
	fx.Git("add", "a.txt")
	mine := map[string]string{
		"a.txt":        "two\r\nthree \x00\n",
		"b.bin":        "\x00\xff\x02 changed",
		"notes/new.md": "# Not yet tracked\r\n",
	}
	for name, content := range mine {
		fx.WriteFile(name, content)
	}
	fx.RemoveFile("gone.txt")
	mine["gone.txt"] = "(none)"
	return fx, mine
}

func readWork(fx *gittest.Repo, name string) string {
	b, err := os.ReadFile(fx.Path(name))
	if err != nil {
		return "(none)"
	}
	return string(b)
}

func asidesIn(t *testing.T, fx *gittest.Repo) []string {
	t.Helper()
	entries, _ := os.ReadDir(git.AsideRoot(filepath.Join(fx.Dir, ".git")))
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

// #1234: a discard can be undone. Undo puts back every file as it was, byte for byte, and the
// deleted one deleted; Redo throws them away again. The index never moves.
func TestDiscardAndUndoBringsFilesBackByteForByte(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, mine := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)
	index, head := fx.Git("ls-files", "-s"), fx.Head()
	files := []string{"a.txt", "b.bin", "gone.txt", "notes/new.md"}

	label, err := a.DiscardFiles(tab.Path, files)
	if err != nil || label != "Discard 4 files" {
		t.Fatalf("discard = %q, %v", label, err)
	}
	discarded := map[string]string{"a.txt": "two\n", "b.bin": "\x00\x01\x02", "gone.txt": "tracked\n", "notes/new.md": "(none)"}
	same := func(when string, want map[string]string) {
		t.Helper()
		for _, f := range files {
			if got := readWork(fx, f); got != want[f] {
				t.Errorf("%s: %s = %q, want %q", when, f, got, want[f])
			}
		}
		if fx.Git("ls-files", "-s") != index || fx.Head() != head {
			t.Errorf("%s: the index or HEAD moved", when)
		}
	}
	same("after the discard", discarded)
	if got := undoLabel(t, a, tab.Path); got.Undo != label {
		t.Fatalf("undo = %+v, want %q", got, label)
	}
	if n := len(asidesIn(t, fx)); n != 1 {
		t.Errorf("%d folders set aside, want 1", n)
	}

	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	same("after undo", mine)
	if got := undoLabel(t, a, tab.Path); got.Redo != label || got.Undo != "" {
		t.Errorf("after undo: %+v", got)
	}
	if err := a.Redo(tab.Path); err != nil {
		t.Fatal(err)
	}
	same("after redo", discarded)
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	same("after undoing again", mine)
}

// Undo leaves a file alone that changed after the discard, and says so; the step stays.
func TestUndoDiscardRefusesWhenAFileChangedSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, _ := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"a.txt"}); err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "edited after\n")
	err := a.Undo(tab.Path)
	if err == nil || !strings.Contains(err.Error(), "a.txt has changed since the discard, so it can't be undone safely") {
		t.Fatalf("undo after an edit: %v", err)
	}
	if kept := asidesIn(t, fx); len(kept) != 1 || !strings.Contains(err.Error(), kept[0]) {
		t.Errorf("the message should say where the discard is kept (%v): %v", kept, err)
	}
	if got := readWork(fx, "a.txt"); got != "edited after\n" {
		t.Errorf("a.txt = %q, want the edit kept", got)
	}
	if got := undoLabel(t, a, tab.Path); got.Undo != "Discard changes to a.txt" {
		t.Errorf("undo = %+v, want the step still there", got)
	}

	// A new file where a deleted one was is as much a change.
	if _, err := a.DiscardFiles(tab.Path, []string{"notes/new.md"}); err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("notes/new.md", "someone else's\n")
	if err := a.Undo(tab.Path); err == nil || readWork(fx, "notes/new.md") != "someone else's\n" {
		t.Errorf("undo over a new file: %v, %q", err, readWork(fx, "notes/new.md"))
	}
}

// Redo leaves files alone that changed after the undo, and says so.
func TestRedoDiscardRefusesWhenAFileChangedSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, mine := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"a.txt", "b.bin"}); err != nil {
		t.Fatal(err)
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("b.bin", "worked on again")
	if err := a.Redo(tab.Path); err == nil || !strings.Contains(err.Error(), "Some of the 2 files have changed since the discard was undone") {
		t.Fatalf("redo after an edit: %v", err)
	}
	if readWork(fx, "a.txt") != mine["a.txt"] || readWork(fx, "b.bin") != "worked on again" {
		t.Errorf("redo changed files: %q, %q", readWork(fx, "a.txt"), readWork(fx, "b.bin"))
	}
}

// A discard changed only files, so only files can stop its undo: a commit made in a terminal
// since, of other files, doesn't.
func TestUndoDiscardAfterACommitElsewhere(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, mine := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"b.bin", "notes/new.md"}); err != nil {
		t.Fatal(err)
	}
	fx.Git("commit", "-q", "-m", "the staged change to a.txt")
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{"b.bin", "notes/new.md"} {
		if got := readWork(fx, f); got != mine[f] {
			t.Errorf("%s = %q, want %q", f, got, mine[f])
		}
	}
}

// The executable bit comes back with the file, where the file system keeps one.
func TestUndoDiscardKeepsTheMode(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no executable bit on Windows")
	}
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "a")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("run.sh", "#!/bin/sh\n")
	if err := os.Chmod(fx.Path("run.sh"), 0o755); err != nil {
		t.Fatal(err)
	}

	if _, err := a.DiscardFiles(tab.Path, []string{"run.sh"}); err != nil {
		t.Fatal(err)
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(fx.Path("run.sh")); err != nil || info.Mode().Perm() != 0o755 {
		t.Errorf("run.sh = %v, %v; want mode 0755", info, err)
	}
}

// Discarding a hunk or lines from the diff is a step of Undo too.
func TestDiscardPartOfAFileAndUndo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\ntwo\n", "a")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("a.txt", "ONE\nTWO\n")

	label, err := a.SetWorkTreeContent(tab.Path, "a.txt", "ONE\nTWO\n", "ONE\ntwo\n", "")
	if err != nil || label != "Discard part of a.txt" || readWork(fx, "a.txt") != "ONE\ntwo\n" {
		t.Fatalf("discard part = %q, %q, %v", label, readWork(fx, "a.txt"), err)
	}
	if err := a.Undo(tab.Path); err != nil || readWork(fx, "a.txt") != "ONE\nTWO\n" {
		t.Fatalf("undo = %q, %v", readWork(fx, "a.txt"), err)
	}
	if err := a.Redo(tab.Path); err != nil || readWork(fx, "a.txt") != "ONE\ntwo\n" {
		t.Fatalf("redo = %q, %v", readWork(fx, "a.txt"), err)
	}
}

// What's set aside goes with its step: here, an undone discard that a new one makes
// unreachable by Redo.
func TestASetAsideFolderGoesWithItsStep(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, _ := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"a.txt"}); err != nil {
		t.Fatal(err)
	}
	first := asidesIn(t, fx)
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if _, err := a.DiscardFiles(tab.Path, []string{"b.bin"}); err != nil {
		t.Fatal(err)
	}
	now := asidesIn(t, fx)
	if len(first) != 1 || len(now) != 1 || now[0] == first[0] {
		t.Errorf("set aside: %v, then %v; want the undone discard's folder gone", first, now)
	}
}

// Past the end of the history, a discard's folder goes too.
func TestASetAsideFolderGoesPastTheHistorysEnd(t *testing.T) {
	t.Parallel()
	var u undoStacks
	dir := t.TempDir()
	aside := filepath.Join(dir, "kept")
	if err := os.Mkdir(aside, 0o755); err != nil {
		t.Fatal(err)
	}
	u.push("r", undoEntry{Label: "Discard changes to a.txt", Kind: kindDiscard, Aside: aside})
	for range maxUndo - 1 {
		u.push("r", undoEntry{Label: "Commit", Kind: kindCommit})
	}
	if _, err := os.Stat(aside); err != nil {
		t.Fatalf("gone too soon: %v", err)
	}
	u.push("r", undoEntry{Label: "Commit", Kind: kindCommit})
	if _, err := os.Stat(aside); !os.IsNotExist(err) {
		t.Errorf("still there past the end: %v", err)
	}
}

// Closing the tab ends what can undo a discard, but its files stay a day, for anyone who needs
// one back by hand; after that, the next discard clears them out.
func TestAClosedTabsDiscardsAreKeptForADay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, _ := discardFixture(t)
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"a.txt"}); err != nil {
		t.Fatal(err)
	}
	if err := a.CloseRepo(tab.Path); err != nil {
		t.Fatal(err)
	}
	kept := asidesIn(t, fx)
	tab, _ = a.OpenRepo(fx.Dir)
	if got := asidesIn(t, fx); len(kept) != 1 || len(got) != 1 {
		t.Fatalf("set aside: %v, then %v after opening again", kept, got)
	}
	old := time.Now().Add(-2 * keepClosed)
	if err := os.Chtimes(filepath.Join(git.AsideRoot(filepath.Join(fx.Dir, ".git")), kept[0]), old, old); err != nil {
		t.Fatal(err)
	}
	if _, err := a.DiscardFiles(tab.Path, []string{"b.bin"}); err != nil {
		t.Fatal(err)
	}
	if got := asidesIn(t, fx); len(got) != 1 || got[0] == kept[0] {
		t.Errorf("set aside now: %v, want only the new discard's", got)
	}
}

// A discard that's refused leaves nothing set aside and no step.
func TestARefusedDiscardKeepsNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "base\n", "base")
	fx.Git("checkout", "-q", "-b", "other")
	fx.CommitFile("a.txt", "theirs\n", "theirs")
	fx.Git("checkout", "-q", "-")
	fx.CommitFile("a.txt", "ours\n", "ours")
	if err := fx.Merge("other"); err == nil {
		t.Fatal("the merge should conflict")
	}
	tab, _ := a.OpenRepo(fx.Dir)

	if _, err := a.DiscardFiles(tab.Path, []string{"a.txt"}); err == nil || !strings.Contains(err.Error(), "Conflicted") {
		t.Fatalf("discard of a conflict: %v", err)
	}

	// A repository inside this one shows as a folder: that's for the user to delete.
	inner := gittest.New(t)
	inner.CommitFile("x.txt", "inner\n", "inner")
	if err := os.Rename(inner.Dir, fx.Path("nested")); err != nil {
		t.Fatal(err)
	}
	if _, err := a.DiscardFiles(tab.Path, []string{"nested/"}); err == nil || !strings.Contains(err.Error(), "Nothing was discarded: nested is a folder") {
		t.Fatalf("discard of a folder: %v", err)
	}
	if _, err := os.Stat(fx.Path("nested/x.txt")); err != nil {
		t.Errorf("the nested repository moved: %v", err)
	}
	if got := asidesIn(t, fx); len(got) != 0 {
		t.Errorf("set aside: %v", got)
	}
	if got := undoLabel(t, a, tab.Path); got.Undo != "" {
		t.Errorf("undo = %+v", got)
	}
}
