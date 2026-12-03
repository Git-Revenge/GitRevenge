package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// GHSA-cjfc-2j4g-cfrm: a file that is a symbolic link in the work tree isn't restored
// through. The file it points at stays as it was, and the message says why.
func TestRestoringAFileThatIsALinkIsRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	first := fx.CommitFile("a.txt", "one\n", "first")
	fx.CommitFile("a.txt", "two\n", "second")
	tab, _ := a.OpenRepo(fx.Dir)
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("theirs\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(fx.Dir, "a.txt")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(fx.Dir, "a.txt")); err != nil {
		t.Skipf("can't make a symbolic link here: %v", err)
	}

	if _, err := a.RestorePlan(tab.Path, "a.txt", first, ""); err == nil || !strings.Contains(err.Error(), "symbolic link") {
		t.Errorf("plan: %v, want it refused as a symbolic link", err)
	}
	if done, err := a.RestoreVersion(tab.Path, "a.txt", first, ""); err == nil || !strings.Contains(err.Error(), "Nothing was changed") {
		t.Errorf("restore: %+v, %v, want it refused", done, err)
	}
	if _, err := a.RestoreVersion(tab.Path, "../"+filepath.Base(fx.Dir)+"-escaped.txt", first, "a.txt"); err == nil || !strings.Contains(err.Error(), "outside the repository") {
		t.Errorf("restore to a path out of the repository: %v, want it refused", err)
	}
	if b, _ := os.ReadFile(outside); string(b) != "theirs\n" {
		t.Errorf("the file outside the repository now holds %q", b)
	}
}

// #1082: restoring a version into the work tree, asking first, and Undo bringing back what
// was there, uncommitted changes and all. History and the index are left alone.
func TestRestoreAVersionAndUndoIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	first := fx.CommitFile("a.txt", "one\ntwo\n", "first")
	fx.CommitFile("a.txt", "one\nTWO\nthree\n", "second")
	head := fx.Head()
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("a.txt", "one\nTWO\nthree\nmine\n")
	read := func() string {
		b, _ := os.ReadFile(filepath.Join(fx.Dir, "a.txt"))
		return string(b)
	}

	plan, err := a.RestorePlan(tab.Path, "a.txt", first, "")
	if err != nil || plan.Added != 1 || plan.Removed != 3 || plan.Uncommitted != 1 {
		t.Fatalf("plan = %+v, %v", plan, err)
	}
	done, err := a.RestoreVersion(tab.Path, "a.txt", first, "")
	if err != nil || done.ID == "" || read() != "one\ntwo\n" {
		t.Fatalf("restored = %+v, %q, %v", done, read(), err)
	}
	if fx.Head() != head || fx.Git("diff", "--cached", "--name-only") != "" {
		t.Error("history or the index moved")
	}
	if err := a.UndoRestore(tab.Path, done.ID); err != nil || read() != "one\nTWO\nthree\nmine\n" {
		t.Fatalf("undo = %q, %v", read(), err)
	}
	if err := a.UndoRestore(tab.Path, done.ID); err == nil {
		t.Error("undid twice")
	}

	// Touched since: Undo says so and leaves the file alone.
	done, _ = a.RestoreVersion(tab.Path, "a.txt", first, "")
	fx.WriteFile("a.txt", "edited after\n")
	if err := a.UndoRestore(tab.Path, done.ID); err == nil || read() != "edited after\n" {
		t.Errorf("undo after an edit: %q, %v", read(), err)
	}
}

func TestRestoreABlocksLines(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\nold\nc\n", "first")
	second := fx.CommitFile("a.txt", "a\nnew\nc\n", "second")
	tab, _ := a.OpenRepo(fx.Dir)
	// A line went in above since: the block moved down, and is put back where it is now.
	fx.WriteFile("a.txt", "top\na\nnew\nc\n")
	done, err := a.RestoreBlock(tab.Path, "a.txt", "", second, 2, 2, []string{"old"}, "")
	b, _ := os.ReadFile(filepath.Join(fx.Dir, "a.txt"))
	if err != nil || done.ID == "" || string(b) != "top\na\nold\nc\n" {
		t.Fatalf("restored lines = %q, %v", b, err)
	}
	// Changed since: it says so, and writes nothing.
	fx.WriteFile("a.txt", "a\nedited\nc\n")
	if _, err := a.RestoreBlock(tab.Path, "a.txt", "", second, 2, 2, []string{"old"}, ""); err == nil {
		t.Error("put lines back over ones changed since")
	}
	if b, _ := os.ReadFile(filepath.Join(fx.Dir, "a.txt")); string(b) != "a\nedited\nc\n" {
		t.Errorf("the file changed: %q", b)
	}
}

// #1221: lines of a file that isn't UTF-8 come to the page a character per byte, and go back
// as the same bytes.
func TestRestoreLinesOfAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("menu.ini", "nom = \"caf\xe9\"\nprix = 3\n", "first")
	second := fx.CommitFile("menu.ini", "nom = \"bistro\"\nprix = 3\n", "second")
	tab, _ := a.OpenRepo(fx.Dir)
	done, err := a.RestoreBlock(tab.Path, "menu.ini", "", second, 1, 1, []string{"nom = \"café\""}, git.Windows1252)
	b, _ := os.ReadFile(filepath.Join(fx.Dir, "menu.ini"))
	if err != nil || done.ID == "" || string(b) != "nom = \"caf\xe9\"\nprix = 3\n" {
		t.Fatalf("restored lines = %q, %v", b, err)
	}
	// A character Windows-1252 has no byte for is refused, and the file left alone.
	fx.WriteFile("menu.ini", "nom = \"bistro\"\nprix = 3\n")
	if _, err := a.RestoreBlock(tab.Path, "menu.ini", "", second, 1, 1, []string{"nom = \"→\""}, git.Windows1252); err == nil || !strings.Contains(err.Error(), "“→” can't be written to menu.ini") {
		t.Errorf("unencodable: %v", err)
	}
	if b, _ := os.ReadFile(filepath.Join(fx.Dir, "menu.ini")); string(b) != "nom = \"bistro\"\nprix = 3\n" {
		t.Errorf("the file changed: %q", b)
	}
}
