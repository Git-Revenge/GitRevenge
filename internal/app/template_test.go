package app

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// #1237: the commit box starts from the user's commit.template, and a commit whose message is
// still the template's is refused, as git refuses it. An amend may keep it: it starts from the
// last commit's message.
func TestCommitTemplateStartsTheBox(t *testing.T) {
	// Links on the way to a template aren't followed, and macOS's temp folder is behind one.
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	tpl := filepath.Join(dir, "message.txt")
	global := filepath.Join(dir, "gitconfig")
	for p, text := range map[string]string{
		tpl:    "[TIDE-] \n\nWhy:\n# Keep the summary short.\n",
		global: "[commit]\n\ttemplate = " + filepath.ToSlash(tpl) + "\n",
	} {
		if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// The app reads git config as the person using it does: this test's is the template's.
	t.Setenv("GIT_CONFIG_GLOBAL", global)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\n", "base")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}

	got, err := a.CommitTemplate(tab.Path)
	if err != nil {
		t.Fatal(err)
	}
	if got.Path != tpl || got.Summary != "[TIDE-] " || got.Body != "Why:" || !slices.Equal(got.Notes, []string{"Keep the summary short."}) || got.Problem != "" {
		t.Fatalf("template = %#v", got)
	}

	fx.WriteFile("a.txt", "two\n")
	fx.Git("add", "a.txt")
	if _, err := a.CommitChanges(tab.Path, "[TIDE-]\n\nWhy:", false); err == nil || !strings.Contains(err.Error(), "still your commit template's") {
		t.Fatalf("committing the template unchanged: %v, want it refused", err)
	}
	if fx.Git("log", "-1", "--format=%s") != "base" {
		t.Fatal("the template was committed")
	}
	if _, err := a.CommitChanges(tab.Path, "[TIDE-12] Fix the tide tables\n\nWhy: they were an hour out", false); err != nil {
		t.Fatal(err)
	}
	if _, err := a.CommitChanges(tab.Path, "[TIDE-]\n\nWhy:", true); err != nil {
		t.Fatalf("amending to the template's text: %v", err)
	}
}
