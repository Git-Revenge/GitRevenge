package trust

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// nest puts a repository of its own at path inside fx and records it in fx's index, as
// `git add` of a folder that is a repository does: with no .gitmodules entry.
func nest(t *testing.T, fx *gittest.Repo, path string) *gittest.Repo {
	t.Helper()
	sub := gittest.New(t)
	sub.CommitFile("s.txt", "s\n", "nested")
	to := filepath.Join(fx.Dir, filepath.FromSlash(path))
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(sub.Dir, to); err != nil {
		t.Skip("can't move a repository into place here: ", err)
	}
	sub.Dir = to
	fx.Git("add", path)
	fx.Commit("add " + path)
	return sub
}

// where lists findings as "where: kind:name".
func where(found []Finding) []string {
	out := []string{}
	for _, f := range found {
		out = append(out, f.Where+": "+f.Kind+":"+f.Name)
	}
	slices.Sort(out)
	return out
}

// GHSA-rmr5-26gc-4x2r: git status in a repository runs git in the repositories nested
// inside it, so their settings and hooks are read too, and a finding says where it is.
func TestANestedRepositorysSettingsAndHooksAreFound(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	sub := nest(t, fx, "vendor/lib")
	sub.Git("config", "core.fsmonitor", "no-such-program")
	hooks := filepath.Join(sub.Dir, ".git", "hooks")
	if err := os.MkdirAll(hooks, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(hooks, "post-checkout"), []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	found := scan(t, fx)
	want := []string{"vendor/lib: config:core.fsmonitor", "vendor/lib: hook:post-checkout"}
	if got := where(found); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A finding in the repository itself doesn't keep one in a nested repository out of the
// list. Someone shown a setting that looks innocent has to be shown the other one too, and so
// do the repositories nested in a nested one that has findings of its own.
func TestNestedRepositoriesAreListedWhateverTheOuterOnesSettings(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	outer := nest(t, fx, "tools")
	inner := nest(t, outer, "deep")
	fx.Git("config", "core.editor", "notepad")
	outer.Git("config", "core.pager", "less")
	inner.Git("config", "core.fsmonitor", "no-such-program")
	want := []string{": config:core.editor", "tools/deep: config:core.fsmonitor", "tools: config:core.pager"}
	if got := where(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

func TestARepositoryNestedInANestedOneIsRead(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	outer := nest(t, fx, "tools")
	inner := nest(t, outer, "deep/er")
	inner.Git("config", "core.sshCommand", "no-such-program")
	want := []string{"tools/deep/er: config:core.sshcommand"}
	if got := where(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A submodule as git sets one up has nothing to ask about: its git folder's core.worktree
// points back at where it's checked out.
func TestAnOrdinarySubmoduleIsntAskedAbout(t *testing.T) {
	t.Parallel()
	lib := gittest.New(t)
	lib.CommitFile("lib.txt", "lib\n", "lib")
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	fx.AddSubmodule(lib, "vendor/lib")
	if _, err := os.Stat(filepath.Join(fx.Dir, ".git", "modules", "vendor", "lib", "config")); err != nil {
		t.Fatalf("the submodule's git folder isn't where the test expects: %v", err)
	}
	if found := scan(t, fx); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// scanOpened scans the repository found from dir with the folders git reports for it, as
// opening it does. With core.worktree set, the top folder git reports is the one it names.
func scanOpened(t *testing.T, fx *gittest.Repo, dir string) []Finding {
	t.Helper()
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	out := fx.Git("-C", dir, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--path-format=absolute", "--git-common-dir")
	lines := strings.Split(out, "\n")
	if len(lines) != 3 {
		t.Fatalf("rev-parse said %q", out)
	}
	for i := range lines {
		lines[i] = filepath.Clean(filepath.FromSlash(strings.TrimSpace(lines[i])))
	}
	found, err := Scan(context.Background(), git.NewRunner(bin), lines[0], lines[1], lines[2])
	if err != nil {
		t.Fatal(err)
	}
	return found
}

// #1245: a submodule opened as a repository of its own has nothing to ask about either. Its git
// folder is the top one then, and the core.worktree git wrote in it points back at the folder
// opened, whose .git file names that git folder.
func TestASubmoduleOpenedOnItsOwnIsntAskedAbout(t *testing.T) {
	t.Parallel()
	lib := gittest.New(t)
	lib.CommitFile("lib.txt", "lib\n", "lib")
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	fx.AddSubmodule(lib, "vendor/lib")
	config := filepath.Join(fx.Dir, ".git", "modules", "vendor", "lib", "config")
	if worktree := fx.Git("config", "--file", config, "core.worktree"); worktree == "" {
		t.Fatal("git wrote no core.worktree for the submodule")
	}
	if found := scanOpened(t, fx, filepath.Join(fx.Dir, "vendor", "lib")); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// Only the folder opened, when its .git leads back: a top-level core.worktree anywhere else
// still asks, a folder inside the one opened included, since git would take that folder for
// the working files.
func TestATopLevelCoreWorktreeElsewhereAsks(t *testing.T) {
	t.Parallel()
	other := gittest.New(t)
	other.CommitFile("o.txt", "o\n", "other")
	for _, c := range []struct {
		name, value, open string
		asks              bool
	}{
		{"the folder itself, spelled from the git folder", "..", ".", false},
		{"the folder itself, written whole", "<root>", ".", false},
		{"a folder inside it", "../docs", "docs", true},
		{"a folder inside it, written whole", "<root>/docs", "docs", true},
		{"the folder around it", "../..", ".", true},
		{"another repository's folder", filepath.ToSlash(other.Dir), ".", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			fx := gittest.New(t)
			fx.CommitFile("docs/a.txt", "a\n", "one")
			value := strings.ReplaceAll(c.value, "<root>", filepath.ToSlash(fx.Dir))
			fx.Git("config", "core.worktree", value)
			got := names(scanOpened(t, fx, filepath.Join(fx.Dir, c.open)))
			if asks := slices.Contains(got, "config:core.worktree"); asks != c.asks {
				t.Errorf("core.worktree = %s: found %v, want it asked about: %v", value, got, c.asks)
			}
		})
	}
}

// A submodule's git folder is read whether or not the submodule is checked out: updating
// the submodules checks it out, and runs its hooks.
func TestASubmodulesGitFolderIsReadWhenItIsntCheckedOut(t *testing.T) {
	t.Parallel()
	lib := gittest.New(t)
	lib.CommitFile("lib.txt", "lib\n", "lib")
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	fx.AddSubmodule(lib, "lib")
	fx.Git("submodule", "deinit", "-f", "lib")
	module := filepath.Join(fx.Dir, ".git", "modules", "lib")
	if err := os.MkdirAll(filepath.Join(module, "hooks"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(module, "hooks", "post-checkout"), []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	want := []string{".git/modules/lib: hook:post-checkout"}
	if got := where(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A linked worktree's own settings are read when the repository is first opened: opening the
// worktree later isn't asked about, its repository being trusted by then.
func TestALinkedWorktreesOwnSettingsAreFound(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	other := filepath.Join(t.TempDir(), "other")
	fx.Git("worktree", "add", "-q", other, "-b", "other")
	fx.Git("config", "extensions.worktreeConfig", "true")
	own := filepath.Join(fx.Dir, ".git", "worktrees", "other", "config.worktree")
	if err := os.WriteFile(own, []byte("[core]\n\tsshCommand = no-such-program\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	want := []string{".git/worktrees/other/config.worktree: config:core.sshcommand"}
	if got := where(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// Looking is all Scan does, in a nested repository too: one set up to run a program the
// moment git checks its files runs nothing while the repository around it is scanned.
func TestScanningRunsNothingFromANestedRepository(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	sub := nest(t, fx, "lib")
	proof := filepath.Join(sub.Dir, "ran.txt")
	sub.Git("config", "core.fsmonitor", "echo ran > ran.txt; false")
	// Setting it ran git there, and so the program. Start clean.
	_ = os.Remove(proof)
	if found := scan(t, fx); len(found) != 1 {
		t.Errorf("found %+v", found)
	}
	if _, err := os.Stat(proof); err == nil {
		t.Error("scanning the repository ran a nested repository's program")
	}
}

// An index the scan can't list could record nested repositories it never reads, so the
// repository is asked about.
func TestAnIndexThatCantBeListedIsAFinding(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	if err := os.WriteFile(filepath.Join(fx.Dir, ".git", "index"), []byte("not an index"), 0o644); err != nil {
		t.Fatal(err)
	}
	found := scan(t, fx)
	if len(found) != 1 || found[0].Kind != "nested" || found[0].Where != "" || found[0].Why == "" {
		t.Errorf("found %+v", found)
	}
}

// A repository with nothing staged yet has no index, and nothing to list.
func TestARepositoryWithoutAnIndexHasNothingNested(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	if found := scan(t, fx); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// Past its limit the scan says so, and the repository is asked about.
func TestMoreNestedRepositoriesThanTheScanReadsIsAFinding(t *testing.T) {
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	nest(t, fx, "one")
	nest(t, fx, "two")
	was := maxPlaces
	maxPlaces = 2 // the repository itself, and one more
	defer func() { maxPlaces = was }()
	found := scan(t, fx)
	if len(found) != 1 || found[0].Kind != "nested" || found[0].Why == "" {
		t.Errorf("found %+v", found)
	}
}
