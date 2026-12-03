package app

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// switchFixture is main and feature/metric-units, which changes src/alerts.js's first line
// and adds notes.txt.
func switchFixture(t *testing.T) *gittest.Repo {
	t.Helper()
	fx := gittest.New(t)
	fx.CommitFile("src/alerts.js", "one\ntwo\nthree\nfour\nfive\n", "base")
	fx.Git("switch", "-q", "-c", "feature/metric-units")
	fx.CommitFile("src/alerts.js", "one, in metric\ntwo\nthree\nfour\nfive\n", "metric units")
	fx.CommitFile("notes.txt", "theirs\n", "notes")
	fx.Git("switch", "-q", "main")
	return fx
}

func fileText(t *testing.T, fx *gittest.Repo, name string) string {
	t.Helper()
	b, err := os.ReadFile(fx.Path(name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// #1229: a checkout refused for changes in the way says what's in the way and offers Stash
// and switch, which carries them across; undo carries them back, untracked as they were.
func TestCheckoutRefusedOffersStashAndSwitch(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := switchFixture(t)
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	mine := "one\ntwo\nthree\nfour\nfive, mine\n"
	fx.WriteFile("src/alerts.js", mine)
	fx.Git("add", "src/alerts.js")
	fx.WriteFile("notes.txt", "mine\n")

	err = a.BranchAction(tab.Path, "checkout", []string{"feature/metric-units"})
	if err == nil {
		t.Fatal("checked out with changes in the way")
	}
	p := a.TakeProblem(err.Error())
	if p == nil {
		t.Fatalf("no problem behind %q", err)
	}
	if want := "main has changes that feature/metric-units would overwrite: src/alerts.js and 1 more"; p.Title != want {
		t.Errorf("title %q, want %q", p.Title, want)
	}
	if want := "Nothing was checked out. Stash and switch sets them aside, checks out feature/metric-units and puts them back. feature/metric-units has its own notes.txt: yours comes back as a change to it."; p.Detail != want {
		t.Errorf("detail %q", p.Detail)
	}
	if want := []ProblemAction{{Kind: "stash-and-switch", Label: "Stash and switch", Ref: "feature/metric-units"}}; !slices.EqualFunc(p.Actions, want, func(x, y ProblemAction) bool { return x.Kind == y.Kind && x.Label == y.Label && x.Ref == y.Ref }) {
		t.Errorf("actions %+v", p.Actions)
	}
	if p.Path != tab.Path || !strings.Contains(p.Output, "src/alerts.js") {
		t.Errorf("path %q, output %q", p.Path, p.Output)
	}

	there := func(what string) {
		t.Helper()
		if cur := fx.Git("branch", "--show-current"); cur != "feature/metric-units" {
			t.Fatalf("%s: on %q", what, cur)
		}
		if got := fileText(t, fx, "src/alerts.js"); got != "one, in metric\ntwo\nthree\nfour\nfive, mine\n" {
			t.Errorf("%s: src/alerts.js has %q", what, got)
		}
		if got := fileText(t, fx, "notes.txt"); got != "mine\n" {
			t.Errorf("%s: notes.txt has %q", what, got)
		}
		// Git's output comes trimmed, so the first line has lost its leading space.
		if st := fx.Git("status", "--porcelain"); st != "M notes.txt\nM  src/alerts.js" {
			t.Errorf("%s: status %q", what, st)
		}
		if s := fx.Git("stash", "list"); s != "" {
			t.Errorf("%s: stashes left: %q", what, s)
		}
	}
	back := func(what string) {
		t.Helper()
		if cur := fx.Git("branch", "--show-current"); cur != "main" {
			t.Fatalf("%s: on %q", what, cur)
		}
		if got := fileText(t, fx, "src/alerts.js"); got != mine {
			t.Errorf("%s: src/alerts.js has %q", what, got)
		}
		if got := fileText(t, fx, "notes.txt"); got != "mine\n" {
			t.Errorf("%s: notes.txt has %q", what, got)
		}
		if st := fx.Git("status", "--porcelain"); st != "M  src/alerts.js\n?? notes.txt" {
			t.Errorf("%s: status %q", what, st)
		}
		if s := fx.Git("stash", "list"); s != "" {
			t.Errorf("%s: stashes left: %q", what, s)
		}
	}

	if err := a.StashAndSwitch(tab.Path, "feature/metric-units"); err != nil {
		t.Fatal(err)
	}
	there("stash and switch")
	if info := undoLabel(t, a, tab.Path); info.Undo != "Stash and switch to feature/metric-units" {
		t.Errorf("undo %+v", info)
	}
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	back("undo")
	if err := a.Redo(tab.Path); err != nil {
		t.Fatal(err)
	}
	there("redo")
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	back("undo again")
}

// #1229: changes that clash with the branch's come back with conflicts to resolve, the stash
// kept, and the switch can still be undone once they're resolved.
func TestStashAndSwitchConflict(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := switchFixture(t)
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("src/alerts.js", "one, mine\ntwo\nthree\nfour\nfive\n")

	err = a.StashAndSwitch(tab.Path, "feature/metric-units")
	if err == nil || err.Error() != "You're on feature/metric-units, and your changes came back with conflicts. Resolve the conflicted files; the stash has been kept." {
		t.Fatalf("err = %v", err)
	}
	if cur := fx.Git("branch", "--show-current"); cur != "feature/metric-units" {
		t.Fatalf("on %q", cur)
	}
	if st := fx.Git("status", "--porcelain"); st != "UU src/alerts.js" {
		t.Errorf("status %q", st)
	}
	if s := fx.Git("stash", "list"); !strings.HasSuffix(s, "On main: Switching to feature/metric-units") {
		t.Errorf("stash list %q", s)
	}
	if info := undoLabel(t, a, tab.Path); info.Undo != "Stash and switch to feature/metric-units" {
		t.Errorf("undo %+v", info)
	}

	// Resolved as the branch had it, plus a change of their own on another line.
	fx.WriteFile("src/alerts.js", "one, in metric\ntwo\nthree\nfour\nfive, resolved\n")
	fx.Git("add", "src/alerts.js")
	fx.Git("stash", "drop", "-q")
	if err := a.Undo(tab.Path); err != nil {
		t.Fatal(err)
	}
	if cur := fx.Git("branch", "--show-current"); cur != "main" {
		t.Fatalf("undo: on %q", cur)
	}
	if got := fileText(t, fx, "src/alerts.js"); got != "one\ntwo\nthree\nfour\nfive, resolved\n" {
		t.Errorf("undo: src/alerts.js has %q", got)
	}
}

// #1229: what nothing can bring back after the switch, as untracked files in a folder where
// the branch has a file, gets said, without Stash and switch.
func TestCheckoutRefusedForAFolder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := switchFixture(t)
	fx.Git("switch", "-q", "feature/metric-units")
	fx.CommitFile("build", "a file\n", "a build file")
	fx.Git("switch", "-q", "--detach", "main")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("build/out.txt", "built\n")

	err = a.BranchAction(tab.Path, "checkout", []string{"feature/metric-units"})
	p := a.TakeProblem(errText(err))
	if p == nil {
		t.Fatalf("no problem behind %v", err)
	}
	if want := "You have changes that feature/metric-units would overwrite: build"; p.Title != want {
		t.Errorf("title %q, want %q", p.Title, want)
	}
	if want := "Nothing was checked out. build can't come along, as feature/metric-units has a folder where you have a file, or a file where you have a folder. Move it out of the way, then check out again."; p.Detail != want {
		t.Errorf("detail %q", p.Detail)
	}
	if len(p.Actions) != 0 {
		t.Errorf("actions %+v", p.Actions)
	}
	// Asked anyway, it says the same and changes nothing.
	err = a.StashAndSwitch(tab.Path, "feature/metric-units")
	if p := a.TakeProblem(errText(err)); p == nil || p.Title != "You have changes that feature/metric-units would overwrite: build" {
		t.Errorf("stash and switch: %v", err)
	}
	if s := fx.Git("stash", "list"); s != "" {
		t.Errorf("stashed %q", s)
	}
	if _, err := os.Stat(fx.Path("build/out.txt")); err != nil {
		t.Error(err)
	}
}

func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}
