package app

import (
	"os"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestConflictBindings(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.WithConflict(t)
	tab, _ := a.OpenRepo(fx.Dir)

	cf, err := a.ConflictFile(tab.Path, "conflict.txt")
	if err != nil || cf.Ours.Text != "ours\n" {
		t.Fatalf("conflict = %+v, %v", cf, err)
	}
	if err := a.ResolveConflict(tab.Path, "conflict.txt", "merged\n", ""); err != nil {
		t.Fatal(err)
	}
	if err := a.TakeConflictSide(tab.Path, "conflict.txt", "ours"); err == nil || err.Error() != "conflict.txt is no longer conflicted." {
		t.Fatalf("err = %v", err)
	}
	// All conflicts resolved: the merge can be continued from the banner.
	if err := a.RunOperationAction(tab.Path, "continue"); err != nil {
		t.Fatal(err)
	}
	if st, _ := a.RepoState(tab.Path); st.Operation != "" {
		t.Fatalf("operation still in progress: %+v", st)
	}
}

// #1221: the conflict tool has a file that isn't UTF-8 a character per byte, and saves the
// result as the same bytes. What can't be written that way is refused, and says why.
func TestResolvingAConflictInAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	menu := func(price string) string { return "nom = \"caf\xe9\"\nprix = " + price + "\n" }
	fx.CommitFile("menu.ini", menu("3"), "Add the menu")
	fx.Branch("topic")
	fx.CommitFile("menu.ini", menu("5"), "Topic: five")
	fx.Checkout("main")
	fx.CommitFile("menu.ini", menu("4"), "Main: four")
	if err := fx.Merge("topic"); err == nil {
		t.Fatal("expected a conflict")
	}
	tab, _ := a.OpenRepo(fx.Dir)
	cf, err := a.ConflictFile(tab.Path, "menu.ini")
	if err != nil || cf.Encoding != git.Windows1252 {
		t.Fatalf("conflict = %+v, %v", cf, err)
	}
	was, _ := os.ReadFile(fx.Path("menu.ini"))
	if err := a.ResolveConflict(tab.Path, "menu.ini", cf.Ours.Text+"→\n", cf.Encoding); err == nil || !strings.Contains(err.Error(), "“→” can't be written to menu.ini") {
		t.Errorf("unencodable: %v", err)
	}
	if err := a.ResolveConflict(tab.Path, "menu.ini", cf.Ours.Text, ""); err == nil || !strings.HasPrefix(err.Error(), "menu.ini changed on disk since the conflict tool read it") {
		t.Errorf("as UTF-8: %v", err)
	}
	if b, _ := os.ReadFile(fx.Path("menu.ini")); string(b) != string(was) {
		t.Errorf("written: %q", b)
	}
	if err := a.ResolveConflict(tab.Path, "menu.ini", cf.Ours.Text, cf.Encoding); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("menu.ini")); string(b) != menu("4") {
		t.Errorf("resolved = %q", b)
	}
}
