package git

import (
	"context"
	"errors"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// carryFixture is main and a branch "other" that changes a.txt's first line and adds
// notes.txt.
func carryFixture(t *testing.T) (*gittest.Repo, *Repo) {
	t.Helper()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\ntwo\nthree\nfour\nfive\n", "base")
	fx.CommitFile("b.txt", "b\n", "b")
	fx.Git("switch", "-q", "-c", "other")
	fx.CommitFile("a.txt", "one, other\ntwo\nthree\nfour\nfive\n", "other's a")
	fx.CommitFile("notes.txt", "theirs\n", "other's notes")
	fx.Git("switch", "-q", "main")
	return fx, OpenRepo(newTestRunner(t), fx.Dir)
}

func readFile(t *testing.T, fx *gittest.Repo, name string) string {
	t.Helper()
	b, err := os.ReadFile(fx.Path(name))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func wantStatus(t *testing.T, repo *Repo, what string, want map[string]string) {
	t.Helper()
	if got := statusCodes(t, repo); !maps.Equal(got, want) {
		t.Errorf("%s: status %v, want %v", what, got, want)
	}
}

func wantStashes(t *testing.T, repo *Repo, what string, n int) {
	t.Helper()
	if ids, _ := repo.StashIDs(context.Background()); len(ids) != n {
		t.Errorf("%s: %d stashes, want %d", what, len(ids), n)
	}
}

// #1229: Stash and switch carries a change git refused to switch with across, staged as it
// was, and leaves the changes that weren't in the way where they were.
func TestSwitchCarryingTrackedChange(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx, repo := carryFixture(t)
	fx.WriteFile("a.txt", "one\ntwo\nthree\nfour\nfive, mine\n")
	fx.Git("add", "a.txt")
	fx.WriteFile("b.txt", "b, mine\n")

	c, err := repo.SwitchCarrying(ctx, "other", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Stashed || c.Conflicted || len(c.Untracked) != 0 {
		t.Errorf("carried %+v", c)
	}
	if h := repo.Head(ctx); h.Branch != "other" {
		t.Errorf("on %+v, want other", h)
	}
	if got := readFile(t, fx, "a.txt"); got != "one, other\ntwo\nthree\nfour\nfive, mine\n" {
		t.Errorf("a.txt has %q", got)
	}
	wantStatus(t, repo, "after", map[string]string{"a.txt": "M.", "b.txt": ".M"})
	wantStashes(t, repo, "after", 0)

	// And back, the same way.
	c, err = repo.SwitchCarrying(ctx, "main", nil)
	if err != nil || !c.Stashed || c.Conflicted {
		t.Errorf("back: %+v, %v", c, err)
	}
	if got := readFile(t, fx, "a.txt"); got != "one\ntwo\nthree\nfour\nfive, mine\n" {
		t.Errorf("back: a.txt has %q", got)
	}
	wantStatus(t, repo, "back", map[string]string{"a.txt": "M.", "b.txt": ".M"})
	wantStashes(t, repo, "back", 0)

	// With nothing in the way, it's a checkout, carrying the changes as git does.
	fx.Git("restore", "--staged", "--worktree", "a.txt")
	c, err = repo.SwitchCarrying(ctx, "other", nil)
	if err != nil || c.Stashed {
		t.Errorf("nothing in the way: %+v, %v", c, err)
	}
	wantStatus(t, repo, "nothing in the way", map[string]string{"b.txt": ".M"})
}

// #1229: when the changes clash with the branch's, the stash is kept and the clash is left to
// resolve, as Pop stash leaves it.
func TestSwitchCarryingConflict(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx, repo := carryFixture(t)
	fx.WriteFile("a.txt", "one, mine\ntwo\nthree\nfour\nfive\n")

	c, err := repo.SwitchCarrying(ctx, "other", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Stashed || !c.Conflicted {
		t.Errorf("carried %+v, want a conflict", c)
	}
	if h := repo.Head(ctx); h.Branch != "other" {
		t.Errorf("on %+v, want other", h)
	}
	wantStatus(t, repo, "after", map[string]string{"a.txt": "UU"})
	wantStashes(t, repo, "after", 1)
	if msg := fx.Git("log", "-g", "-1", "--format=%gs", "refs/stash"); !strings.HasSuffix(msg, "Switching to other") {
		t.Errorf("the stash says %q", msg)
	}
}

// #1229: an untracked file where the branch has its own comes back over that copy, as a
// change to it, and goes back to being untracked on the way back. A change staged alongside
// it stays staged both ways.
func TestSwitchCarryingUntracked(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, mine string
		staged     bool
	}{{"mine", "mine\n", false}, {"theirs", "theirs\n", false}, {"staged", "mine\n", true}} {
		mine := tc.mine
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			ctx := context.Background()
			fx, repo := carryFixture(t)
			fx.WriteFile("notes.txt", mine)
			fx.WriteFile("a.txt", "one\ntwo\nthree\nfour\nfive, mine\n")
			a := ".M"
			if tc.staged {
				fx.Git("add", "a.txt")
				a = "M."
			}
			fx.WriteFile("other.txt", "not in the way\n")

			c, err := repo.SwitchCarrying(ctx, "other", nil)
			if err != nil {
				t.Fatal(err)
			}
			if !c.Stashed || c.Conflicted || !slices.Equal(c.Untracked, []string{"notes.txt"}) {
				t.Errorf("carried %+v", c)
			}
			if got := readFile(t, fx, "notes.txt"); got != mine {
				t.Errorf("notes.txt has %q", got)
			}
			want := map[string]string{"a.txt": a, "other.txt": "??"}
			if mine != "theirs\n" {
				want["notes.txt"] = ".M"
			}
			wantStatus(t, repo, "there", want)
			wantStashes(t, repo, "there", 0)

			back, err := repo.SwitchCarrying(ctx, "main", c.Untracked)
			if err != nil {
				t.Fatal(err)
			}
			if back.Conflicted || len(back.Untracked) != 0 {
				t.Errorf("back: %+v", back)
			}
			if h := repo.Head(ctx); h.Branch != "main" {
				t.Errorf("on %+v, want main", h)
			}
			if got := readFile(t, fx, "notes.txt"); got != mine {
				t.Errorf("back: notes.txt has %q", got)
			}
			if got := readFile(t, fx, "a.txt"); got != "one\ntwo\nthree\nfour\nfive, mine\n" {
				t.Errorf("back: a.txt has %q", got)
			}
			wantStatus(t, repo, "back", map[string]string{"a.txt": a, "notes.txt": "??", "other.txt": "??"})
			wantStashes(t, repo, "back", 0)
		})
	}
}

// #1229: with an untracked file in the way and a clash, the file still comes back and the
// stash is kept.
func TestSwitchCarryingUntrackedAndConflict(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx, repo := carryFixture(t)
	fx.WriteFile("notes.txt", "mine\n")
	fx.WriteFile("a.txt", "one, mine\ntwo\nthree\nfour\nfive\n")

	c, err := repo.SwitchCarrying(ctx, "other", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !c.Conflicted || !slices.Equal(c.Untracked, []string{"notes.txt"}) {
		t.Errorf("carried %+v", c)
	}
	if got := readFile(t, fx, "notes.txt"); got != "mine\n" {
		t.Errorf("notes.txt has %q", got)
	}
	wantStatus(t, repo, "after", map[string]string{"a.txt": "UU", "notes.txt": ".M"})
	wantStashes(t, repo, "after", 1)
}

// #1229: what can't come back after the switch, as an untracked folder where the branch has
// a file, stops it before anything is stashed.
func TestSwitchCarryingRefused(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx, repo := carryFixture(t)
	fx.Git("switch", "-q", "other")
	fx.CommitFile("build", "a file\n", "other's build file")
	fx.Git("switch", "-q", "main")
	fx.WriteFile("build/out.txt", "built\n")
	fx.WriteFile("a.txt", "one\ntwo\nthree\nfour\nfive, mine\n")

	_, err := repo.SwitchCarrying(ctx, "other", nil)
	var gerr *Error
	if !errors.As(err, &gerr) || !strings.Contains(gerr.Stderr, "would lose untracked files") {
		t.Errorf("err = %v, want git's refusal", err)
	}
	if h := repo.Head(ctx); h.Branch != "main" {
		t.Errorf("on %+v, want main", h)
	}
	wantStatus(t, repo, "after", map[string]string{"a.txt": ".M", "build/out.txt": "??"})
	wantStashes(t, repo, "after", 0)

	if _, err := repo.SwitchCarrying(ctx, "no-such-branch", nil); err == nil {
		t.Error("switched to a branch that isn't there")
	}
	wantStashes(t, repo, "a missing branch", 0)
}
