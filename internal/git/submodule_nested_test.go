package git

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// nestRepo puts a repository of its own at path inside fx and records it in fx's index, as
// `git add` of a folder that is a repository does: with no entry in .gitmodules. It returns
// the nested repository's commit.
func nestRepo(t *testing.T, fx *gittest.Repo, path string) string {
	t.Helper()
	inner := gittest.New(t)
	head := inner.Linear(1)[0]
	to := filepath.Join(fx.Dir, filepath.FromSlash(path))
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(inner.Dir, to); err != nil {
		t.Skip("can't move a repository into place here: ", err)
	}
	fx.Git("add", path)
	fx.Commit("add " + path)
	return head
}

// #1176: git submodule status stops with "no submodule mapping found in .gitmodules" at a
// nested repository that .gitmodules doesn't name. The listing names it as what it is, and
// still lists the submodules proper.
func TestSubmodulesListsANestedRepositoryWithoutAMapping(t *testing.T) {
	t.Parallel()
	sub := gittest.New(t)
	subHead := sub.Linear(1)[0]
	fx := gittest.New(t)
	fx.Linear(1)
	fx.AddSubmodule(sub, "libs/sub")
	nestedHead := nestRepo(t, fx, "vendor/copied")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	// What git itself says, which is why the listing is put together by hand.
	if _, err := repo.Read(ctx, "submodule", "status", "--recursive"); !noSubmoduleMapping(err) {
		t.Fatalf("git submodule status: %v, want it to stop at the nested repository", err)
	}

	subs, err := repo.Submodules(ctx)
	if err != nil {
		t.Fatal(err)
	}
	want := []Submodule{
		{Path: "libs/sub", Commit: subHead, State: "ok"},
		{Path: "vendor/copied", Commit: nestedHead, State: SubmoduleNested},
	}
	if len(subs) != len(want) {
		t.Fatalf("subs = %+v", subs)
	}
	for i, w := range want {
		if got := subs[i]; got.Path != w.Path || got.Commit != w.Commit || got.State != w.State {
			t.Errorf("subs[%d] = %+v, want %+v", i, got, w)
		}
	}
}

// With no .gitmodules at all, the nested repository is still listed, and nothing fails.
func TestSubmodulesWithOnlyANestedRepository(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	head := nestRepo(t, fx, "tools")
	subs, err := OpenRepo(newTestRunner(t), fx.Dir).Submodules(context.Background())
	if err != nil || len(subs) != 1 || subs[0].Path != "tools" || subs[0].State != SubmoduleNested || subs[0].Commit != head {
		t.Fatalf("subs = %+v, %v", subs, err)
	}
}
