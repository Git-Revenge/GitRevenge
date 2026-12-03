package git

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestStashSaveAndPop(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "base\n", "base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	if _, err := repo.StashSave(ctx, "nothing", false, nil); !errors.Is(err, ErrNothingToStash) {
		t.Fatalf("empty stash err = %v", err)
	}
	fx.WriteFile("a.txt", "changed\n")
	fx.WriteFile("untracked.txt", "u\n")
	if _, err := repo.StashSave(ctx, "wip one", false, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(fx.Path("untracked.txt")); err != nil {
		t.Fatal("untracked file should stay when not included")
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "base\n" {
		t.Fatal("tracked change should be stashed")
	}
	ids, _ := repo.StashIDs(ctx)
	if len(ids) != 1 {
		t.Fatalf("stash ids = %v", ids)
	}
	if err := repo.StashPop(ctx, ids[0]); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "changed\n" {
		t.Fatal("pop should restore the change")
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 0 {
		t.Fatal("pop should drop the stash")
	}
}

func TestStashIncludeUntrackedApplyDrop(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fx.WriteFile("new.txt", "n\n")
	if _, err := repo.StashSave(ctx, "", false, nil); !errors.Is(err, ErrNothingToStash) {
		t.Fatalf("only untracked without include: err = %v", err)
	}
	if _, err := repo.StashSave(ctx, "with untracked", true, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(fx.Path("new.txt")); !os.IsNotExist(err) {
		t.Fatal("untracked file should be stashed")
	}
	ids, _ := repo.StashIDs(ctx)
	if err := repo.StashApply(ctx, ids[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(fx.Path("new.txt")); err != nil {
		t.Fatal("apply should restore untracked files")
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 1 {
		t.Fatal("apply must keep the stash")
	}
	if err := repo.StashDrop(ctx, ids[0]); err != nil {
		t.Fatal(err)
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 0 {
		t.Fatal("drop should remove the stash")
	}
}

func TestStashActionsFollowRenumbering(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "0\n", "base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("a.txt", "first\n")
	_, _ = repo.StashSave(ctx, "first", false, nil)
	first, _ := repo.StashIDs(ctx)
	fx.WriteFile("a.txt", "second\n")
	_, _ = repo.StashSave(ctx, "second", false, nil)

	// "first" is now stash@{1}; dropping it by ID must not drop "second".
	if err := repo.StashDrop(ctx, first[0]); err != nil {
		t.Fatal(err)
	}
	if msg := fx.Git("stash", "list"); msg == "" || !strings.Contains(msg, "second") || strings.Contains(msg, "first") {
		t.Fatalf("stash list = %q", msg)
	}
	if err := repo.StashDrop(ctx, first[0]); !errors.Is(err, ErrStashNotFound) {
		t.Fatalf("dropping again: err = %v", err)
	}
}

func TestStashPopConflictKeepsStash(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "base\n", "base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("a.txt", "stashed\n")
	_, _ = repo.StashSave(ctx, "s", false, nil)
	fx.CommitFile("a.txt", "committed meanwhile\n", "conflicting")

	ids, _ := repo.StashIDs(ctx)
	if err := repo.StashPop(ctx, ids[0]); !errors.Is(err, ErrStashConflict) {
		t.Fatalf("err = %v", err)
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 1 {
		t.Fatal("a conflicted pop must keep the stash")
	}
}

// #1195: stashing only the files picked, staged and unstaged parts alike, leaves the rest.
func TestStashSomeFiles(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("part.txt", "base\n", "part")
	fx.CommitFile("kept.txt", "base\n", "kept")
	fx.CommitFile("old.txt", "moved\n", "old")
	fx.CommitFile("staged.txt", "base\n", "staged")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fx.WriteFile("part.txt", "staged\n")
	fx.Git("add", "part.txt")
	fx.WriteFile("part.txt", "staged and more\n")
	fx.WriteFile("kept.txt", "mine\n")
	fx.WriteFile("new.txt", "n\n")
	fx.Git("mv", "old.txt", "renamed.txt")
	// Staged changes of files not picked: they stay staged, and out of the stash.
	fx.WriteFile("staged.txt", "staged, not stashed\n")
	fx.WriteFile("added.txt", "added\n")
	fx.Git("add", "staged.txt", "added.txt")

	if _, err := repo.StashSave(ctx, "", false, []string{"new.txt"}); !errors.Is(err, ErrNothingToStash) {
		t.Fatalf("only an untracked file without include: err = %v", err)
	}
	// The rename is named by its new path only: its old one goes with it.
	id, err := repo.StashSave(ctx, "some", true, []string{"part.txt", "new.txt", "renamed.txt"})
	if err != nil {
		t.Fatal(err)
	}
	if want := fx.Git("rev-parse", "refs/stash"); id != want {
		t.Fatalf("id = %q, want %q", id, want)
	}
	if got := fx.Git("status", "--porcelain"); got != "A  added.txt\n M kept.txt\nM  staged.txt" {
		t.Fatalf("status after stashing some = %q", got)
	}
	if got := fx.Git("stash", "show", "--include-untracked", "--name-only", id); strings.Contains(got, "staged.txt") || strings.Contains(got, "added.txt") || strings.Contains(got, "kept.txt") {
		t.Fatalf("the stash holds files not picked: %q", got)
	}
	if b, _ := os.ReadFile(fx.Path("kept.txt")); string(b) != "mine\n" {
		t.Fatal("a file not picked must keep its change")
	}

	if err := repo.StashPop(ctx, id); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("part.txt")); string(b) != "staged and more\n" {
		t.Fatalf("part.txt = %q", b)
	}
	if _, err := os.Stat(fx.Path("new.txt")); err != nil {
		t.Fatal("the untracked file picked should come back")
	}
	if _, err := os.Stat(fx.Path("renamed.txt")); err != nil {
		t.Fatal("the rename should come back")
	}
}

// git stash push saves nothing for a submodule changed only inside it, and exits 0. The stash
// already on top was then taken for a new one, and Undo popped it (#1220).
func TestStashSaveWhenGitSavesNothing(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		older bool
		paths []string
	}{
		{"over an older stash", true, nil},
		{"over an older stash, by path", true, []string{"lib"}},
		{"with no stash", false, nil},
		{"with no stash, by path", false, []string{"lib"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			sub := gittest.New(t)
			sub.CommitFile("lib.txt", "library\n", "Library")
			fx := gittest.New(t)
			fx.CommitFile("app.txt", "app\n", "App")
			fx.AddSubmodule(sub, "lib")
			repo := OpenRepo(newTestRunner(t), fx.Dir)
			ctx := context.Background()
			older := ""
			if c.older {
				fx.WriteFile("app.txt", "app, half done\n")
				fx.Stash("half-done work on the app")
				older = fx.Git("rev-parse", "refs/stash")
			}
			fx.WriteFile("lib/lib.txt", "library, edited in place\n")

			if id, err := repo.StashSave(ctx, "", false, c.paths); !errors.Is(err, ErrNothingToStash) {
				t.Fatalf("StashSave = %q, %v; want ErrNothingToStash", id, err)
			}
			if ids, _ := repo.StashIDs(ctx); c.older && (len(ids) != 1 || ids[0] != older) || !c.older && len(ids) != 0 {
				t.Fatalf("stashes = %v, want only %q", ids, older)
			}
		})
	}
}

func TestStashSaveOverAnOlderStashGivesTheNewOne(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "base\n", "base")
	fx.WriteFile("a.txt", "older\n")
	fx.Stash("older")
	older := fx.Git("rev-parse", "refs/stash")
	fx.WriteFile("a.txt", "newer\n")

	id, err := OpenRepo(newTestRunner(t), fx.Dir).StashSave(context.Background(), "newer", false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := fx.Git("rev-parse", "refs/stash"); id != want || id == older {
		t.Fatalf("id = %q, want the new stash %q (the older one is %q)", id, want, older)
	}
}

// #1226: the graph hides a stash's snapshots before it reads the history, so it reads them with
// the stashes: newest first, as StashIDs gives them, each with every parent.
func TestStashCommitsHaveAllTheirParents(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	base := fx.CommitFile("a.txt", "base\n", "base")
	if got, err := repo.StashCommits(ctx); err != nil || got != nil {
		t.Fatalf("with no stash: %v, %v", got, err)
	}

	fx.WriteFile("a.txt", "one\n")
	fx.Git("stash", "push", "-m", "plain")
	fx.WriteFile("a.txt", "two\n")
	fx.WriteFile("u.txt", "u\n")
	fx.Git("stash", "push", "--include-untracked", "-m", "with untracked files")

	got, err := repo.StashCommits(ctx)
	if err != nil {
		t.Fatal(err)
	}
	ids, _ := repo.StashIDs(ctx)
	if len(got) != 2 || len(ids) != 2 || got[0].ID != ids[0] || got[1].ID != ids[1] {
		t.Fatalf("stash commits %v, want the stashes %v in order", got, ids)
	}
	for i, want := range []struct {
		subject string
		parents int
	}{{"On main: with untracked files", 3}, {"On main: plain", 2}} {
		c := got[i]
		if c.Subject != want.subject || len(c.Parents) != want.parents || c.Parents[0] != base {
			t.Errorf("stash %d: %q with parents %v, want %q with %d, the first %s", i, c.Subject, c.Parents, want.subject, want.parents, base[:7])
		}
		index := fx.Git("rev-parse", c.ID+"^2")
		if c.Parents[1] != index {
			t.Errorf("stash %d's second parent is %s, want its index snapshot %s", i, c.Parents[1][:7], index[:7])
		}
	}
}
