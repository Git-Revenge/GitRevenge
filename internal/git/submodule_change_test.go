package git

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// withSubmodule is a repository with a submodule at path, whose own repository has one commit.
func withSubmodule(t *testing.T, path string) (*gittest.Repo, string) {
	t.Helper()
	sub := gittest.New(t)
	sub.CommitFile("lib.txt", "library\n", "Library")
	fx := gittest.New(t)
	fx.CommitFile("app.txt", "app\n", "App")
	fx.AddSubmodule(sub, path)
	return fx, fx.Git("rev-parse", "HEAD:"+path)
}

// inside runs git in the submodule, as someone working in it would.
func inside(fx *gittest.Repo, path string, args ...string) string {
	return fx.Git(append([]string{"-C", path, "-c", "user.name=Test User", "-c", "user.email=test@example.com"}, args...)...)
}

// #1222: git status says what changed in a submodule, and Status keeps all of it.
func TestStatusSaysWhatChangedInASubmodule(t *testing.T) {
	t.Parallel()
	fx, _ := withSubmodule(t, "lib")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	check := func(when string, index, workTree string, commit, changes, untracked bool) {
		t.Helper()
		f := status(t, repo)["lib"]
		if !f.Submodule || f.Index != index || f.WorkTree != workTree || f.SubmoduleCommit != commit || f.SubmoduleChanges != changes || f.SubmoduleUntracked != untracked {
			t.Errorf("%s: %+v", when, f)
		}
	}
	fx.WriteFile("lib/lib.txt", "library, edited\n")
	check("edited inside", ".", "M", false, true, false)
	fx.WriteFile("lib/new.txt", "new\n")
	check("and a new file", ".", "M", false, true, true)
	inside(fx, "lib", "commit", "-qam", "Edit the library")
	check("committed inside", ".", "M", true, false, true)
	if err := os.Remove(fx.Path("lib/new.txt")); err != nil {
		t.Fatal(err)
	}
	check("only the commit moved", ".", "M", true, false, false)
	fx.Git("add", "lib")
	check("the new commit staged", "M", ".", false, false, false)
	fx.WriteFile("lib/lib.txt", "edited again\n")
	check("staged, and edited inside", "M", "M", false, true, false)
	if f := status(t, repo)["app.txt"]; f.Submodule {
		t.Errorf("a file isn't a submodule: %+v", f)
	}
}

// Opening a submodule never reads it as a file: each side is the commit it's on. Its work-tree
// side was a folder os.ReadFile failed on, and its other sides were taken for objects a
// partial clone hadn't downloaded.
func TestContentsOfASubmodule(t *testing.T) {
	t.Parallel()
	fx, recorded := withSubmodule(t, "vendor/lib")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	contents := func(from, to FileRef) FileContents {
		t.Helper()
		fc, err := repo.Contents(ctx, "vendor/lib", from, to, false)
		if err != nil {
			t.Fatal(err)
		}
		return fc
	}

	fx.WriteFile("vendor/lib/lib.txt", "library, edited\n")
	fc := contents(IndexVersion("vendor/lib"), WorkTreeVersion("vendor/lib"))
	if fc.Kind != "submodule" || !fc.Old.Submodule || !fc.New.Submodule || fc.Old.Commit != recorded || fc.New.Commit != recorded {
		t.Fatalf("changed inside: %+v", fc)
	}

	inside(fx, "vendor/lib", "commit", "-qam", "Edit the library")
	moved := inside(fx, "vendor/lib", "rev-parse", "HEAD")
	fc = contents(IndexVersion("vendor/lib"), WorkTreeVersion("vendor/lib"))
	if fc.Kind != "submodule" || fc.Old.Commit != recorded || fc.New.Commit != moved {
		t.Fatalf("commit moved: %+v", fc)
	}

	fx.Git("add", "vendor/lib")
	fc = contents(FileRef{Rev: "HEAD", Path: "vendor/lib"}, IndexVersion("vendor/lib"))
	if fc.Kind != "submodule" || fc.Old.Commit != recorded || fc.New.Commit != moved {
		t.Fatalf("staged: %+v", fc)
	}

	commit := fx.Commit("Move the library on")
	fc = contents(FileRef{Rev: commit + "^", Path: "vendor/lib"}, FileRef{Rev: commit, Path: "vendor/lib"})
	if fc.Kind != "submodule" || fc.Old.Commit != recorded || fc.New.Commit != moved || len(fc.Missing) != 0 {
		t.Fatalf("in a commit: %+v", fc)
	}
	added := fx.Git("rev-list", "-1", "HEAD^")
	fc = contents(FileRef{Rev: added + "^", Path: "vendor/lib"}, FileRef{Rev: added, Path: "vendor/lib"})
	if fc.Kind != "submodule" || fc.Old.Exists || fc.New.Commit != recorded {
		t.Fatalf("where it came in: %+v", fc)
	}
}

// A folder where a file was, with no .git of its own, isn't a version of the file: the file is
// gone from the work tree, where reading the folder failed.
func TestContentsOfAFileWhoseFolderTookItsPlace(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("notes", "a file\n", "Notes")
	if err := os.Remove(fx.Path("notes")); err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("notes/today.txt", "a folder now\n")
	fc, err := OpenRepo(newTestRunner(t), fx.Dir).Contents(context.Background(), "notes", IndexVersion("notes"), WorkTreeVersion("notes"), false)
	if err != nil || fc.Kind != "text" || fc.New.Exists || fc.New.Submodule || fc.Old.Text != "a file\n" {
		t.Fatalf("contents = %+v, %v", fc, err)
	}
}

// The conflict tool can't settle which commit a submodule should be on, and says so.
func TestConflictInASubmoduleSaysWhatItIs(t *testing.T) {
	t.Parallel()
	fx, _ := withSubmodule(t, "lib")
	start := inside(fx, "lib", "rev-parse", "HEAD")
	fx.Branch("topic")
	fx.WriteFile("lib/lib.txt", "as the topic has it\n")
	inside(fx, "lib", "commit", "-qam", "Topic's library")
	fx.Git("add", "lib")
	fx.Commit("Topic: move the library")
	fx.Checkout("main")
	fx.Git("submodule", "update", "-q")
	inside(fx, "lib", "checkout", "-q", start)
	fx.WriteFile("lib/lib.txt", "as main has it\n")
	inside(fx, "lib", "commit", "-qam", "Main's library")
	fx.Git("add", "lib")
	fx.Commit("Main: move the library")
	if err := fx.Merge("topic"); err == nil {
		t.Fatal("expected a conflict")
	}
	_, err := OpenRepo(newTestRunner(t), fx.Dir).Conflict(context.Background(), "lib")
	if err == nil || !strings.Contains(err.Error(), "lib is a submodule") {
		t.Fatalf("err = %v", err)
	}
}
