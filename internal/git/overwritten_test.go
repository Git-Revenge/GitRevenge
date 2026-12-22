package git

import (
	"context"
	"errors"
	"os"
	"slices"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// #1229: what git says is in the way of a checkout, as git itself says it.
func TestParseOverwritten(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "base")
	fx.Git("switch", "-q", "-c", "other")
	fx.CommitFile("a.txt", "a, other\n", "other's a")
	fx.CommitFile("new file.txt", "theirs\n", "other's new file")
	fx.CommitFile("build", "a file\n", "other's build file")
	fx.Git("switch", "-q", "main")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	refusal := func() string {
		t.Helper()
		var gerr *Error
		if err := repo.Checkout(context.Background(), "other"); !errors.As(err, &gerr) {
			t.Fatalf("checkout = %v, want git's refusal", err)
		}
		return gerr.Stderr
	}
	want := func(what, stderr string, changed, untracked, removed []string) {
		t.Helper()
		o, ok := ParseOverwritten(stderr)
		if !ok || !slices.Equal(o.Changed, changed) || !slices.Equal(o.Untracked, untracked) || !slices.Equal(o.Removed, removed) {
			t.Errorf("%s: %+v, %v; want changed %v, untracked %v, removed %v\ngit said:\n%s", what, o, ok, changed, untracked, removed, stderr)
		}
		if len(changed)+len(untracked) > 0 && o.Op != "checkout" {
			t.Errorf("%s: op %q", what, o.Op)
		}
	}

	fx.WriteFile("a.txt", "a, mine\n")
	want("a changed file", refusal(), []string{"a.txt"}, nil, nil)
	fx.WriteFile("new file.txt", "mine\n")
	want("both", refusal(), []string{"a.txt"}, []string{"new file.txt"}, nil)
	fx.Git("checkout", "--", "a.txt")
	want("an untracked file", refusal(), nil, []string{"new file.txt"}, nil)
	fx.RemoveFile("new file.txt")
	// A folder whose untracked files a checkout would lose, where the branch has a file: its
	// heading names no operation.
	fx.WriteFile("build/out.txt", "built\n")
	want("a folder", refusal(), nil, nil, []string{"build"})

	if o, ok := ParseOverwritten("fatal: invalid reference: nope\n"); ok {
		t.Errorf("another error read as a refusal: %+v", o)
	}
	// A name git quotes, as it does one with a quote or a tab in it, comes unquoted.
	o, ok := ParseOverwritten("error: The following untracked working tree files would be removed by checkout:\n\t\"say \\\"hi\\\"\\tnow.txt\"\n\tplain.txt\nPlease move or remove them before you switch branches.\nAborting\n")
	if !ok || !slices.Equal(o.Removed, []string{"say \"hi\"\tnow.txt", "plain.txt"}) || o.Op != "checkout" {
		t.Errorf("quoted: %+v, %v", o, ok)
	}
}

// #1229: git says an untracked file "would be overwritten" where the branch has a folder in
// its place too; nothing could bring that back, so InTheWay counts it as removed.
func TestInTheWay(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "base")
	fx.Git("switch", "-q", "-c", "other")
	fx.CommitFile("docs/readme.md", "read me\n", "other's docs")
	fx.CommitFile("notes.txt", "theirs\n", "other's notes")
	fx.Git("switch", "-q", "main")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	fx.WriteFile("docs", "a file of mine\n")
	fx.WriteFile("notes.txt", "mine\n")

	err := repo.Checkout(ctx, "other")
	o, ok := repo.InTheWay(ctx, "other", err)
	if !ok || !slices.Equal(o.Untracked, []string{"notes.txt"}) || !slices.Equal(o.Removed, []string{"docs"}) {
		t.Errorf("%+v, %v; want notes.txt carried and docs removed\nfrom: %v", o, ok, err)
	}
	if _, ok := repo.InTheWay(ctx, "other", errors.New("not git's")); ok {
		t.Error("an error that isn't git's read as a refusal")
	}
}

// #1229: a stash popped after Stash and switch puts what was staged back staged, as a checkout
// keeps it; when git can't put the index back, it pops the stash with nothing staged.
func TestStashPopStaged(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\ntwo\nthree\nfour\nfive\n", "base")
	fx.CommitFile("b.txt", "b\n", "b")
	repo := OpenRepo(newTestRunner(t), fx.Dir)

	fx.WriteFile("a.txt", "one\ntwo\nthree\nfour\nfive, staged\n")
	fx.Git("add", "a.txt")
	fx.WriteFile("b.txt", "b, not staged\n")
	id, err := repo.StashSave(ctx, "", false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := repo.StashPopStaged(ctx, id); err != nil {
		t.Fatal(err)
	}
	if got := statusCodes(t, repo); got["a.txt"] != "M." || got["b.txt"] != ".M" {
		t.Errorf("after popping: %v, want a.txt staged and b.txt not", got)
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 0 {
		t.Errorf("the stash should be gone: %v", ids)
	}

	// The staged line itself changed since, so no git can put the index back: the rest of the
	// stash comes back with nothing staged. The file on disk has the line as it was before, or
	// the pop would conflict too. (A change beside the staged one won't do here: git before 2.98
	// refuses that as well, but 2.98 merges it and stages it again.)
	fx.WriteFile("a.txt", "one\ntwo\nthree\nfour\nfive\n")
	if id, err = repo.StashSave(ctx, "", false, nil); err != nil {
		t.Fatal(err)
	}
	fx.CommitFile("a.txt", "one\ntwo\nthree\nfour\nfive, since\n", "since")
	if err := repo.StashPopStaged(ctx, id); err != nil {
		t.Fatal(err)
	}
	if got := statusCodes(t, repo); len(got) != 1 || got["b.txt"] != ".M" {
		t.Errorf("after popping onto a moved index: %v, want only b.txt, unstaged", got)
	}
	if b := fx.Git("show", ":a.txt"); b != "one\ntwo\nthree\nfour\nfive, since" {
		t.Errorf("the index has %q", b)
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "one\ntwo\nthree\nfour\nfive, since\n" {
		t.Errorf("a.txt has %q", b)
	}
	if ids, _ := repo.StashIDs(ctx); len(ids) != 0 {
		t.Errorf("the stash should be gone after the second pop: %v", ids)
	}
}

// statusCodes returns each changed file's two-letter status, as "M." or ".M"; "??" when it's
// untracked and "UU" when it's conflicted.
func statusCodes(t *testing.T, repo *Repo) map[string]string {
	t.Helper()
	st, err := repo.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, f := range st.Files {
		switch {
		case f.Untracked:
			got[f.Path] = "??"
		case f.Conflicted:
			got[f.Path] = "UU"
		default:
			got[f.Path] = f.Index + f.WorkTree
		}
	}
	return got
}
