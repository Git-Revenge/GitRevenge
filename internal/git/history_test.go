package git

import (
	"context"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestFileHistoryFollowsRenames(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("old.txt", strings.Repeat("content\n", 10), "create")
	fx.CommitFile("other.txt", "x", "unrelated")
	fx.CommitFile("old.txt", strings.Repeat("content\n", 10)+"more\n", "edit")
	fx.Git("mv", "old.txt", "new.txt")
	fx.Commit("rename")
	fx.CommitFile("new.txt", strings.Repeat("content\n", 10)+"more\nand more\n", "edit after rename")

	hist, stop, err := OpenRepo(newTestRunner(t), fx.Dir).FileHistory(context.Background(), "new.txt")
	if err != nil || stop != nil {
		t.Fatal(err, stop)
	}
	var subjects []string
	for _, c := range hist {
		subjects = append(subjects, c.Subject)
	}
	if strings.Join(subjects, ",") != "edit after rename,rename,edit,create" {
		t.Fatalf("history = %v", subjects)
	}
	if hist[1].Status != "R" || hist[1].OldPath != "old.txt" || hist[1].Path != "new.txt" {
		t.Fatalf("rename entry = %+v", hist[1])
	}
	if hist[2].Path != "old.txt" || hist[3].Status != "A" {
		t.Fatalf("older entries should use the old name: %+v / %+v", hist[2], hist[3])
	}
	if hist[0].Author != "Test User" || hist[0].Time == 0 || !IsCommitID(hist[0].ID) {
		t.Fatalf("fields = %+v", hist[0])
	}
}

func TestBlame(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	first := fx.CommitFile("f.go", "package main\n\nfunc a() {}\n", "add a")
	second := fx.CommitFile("f.go", "package main\n\nfunc a() {}\nfunc b() {}\n", "add b")
	repo := OpenRepo(newTestRunner(t), fx.Dir)

	lines, err := repo.Blame(context.Background(), "f.go", "", SkipList{}, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(lines) != 4 {
		t.Fatalf("got %d lines", len(lines))
	}
	if lines[0].Commit != first || lines[0].Summary != "add a" || lines[0].Line != "package main" {
		t.Fatalf("line 1 = %+v", lines[0])
	}
	if lines[3].Commit != second || lines[3].Summary != "add b" || lines[3].Line != "func b() {}" || lines[3].Author != "Test User" {
		t.Fatalf("line 4 = %+v", lines[3])
	}

	// Uncommitted edits are attributed to the work tree.
	fx.WriteFile("f.go", "package main\n\nfunc a() {}\nfunc b() {}\nfunc c() {}\n")
	lines, _ = repo.Blame(context.Background(), "f.go", "", SkipList{}, false)
	if last := lines[len(lines)-1]; !strings.HasPrefix(last.Commit, "0000000") {
		t.Fatalf("uncommitted line = %+v", last)
	}
	// At a revision.
	lines, _ = repo.Blame(context.Background(), "f.go", first, SkipList{}, false)
	if len(lines) != 3 {
		t.Fatalf("blame at first commit = %d lines", len(lines))
	}
}

// #1403: a list of commits for blame to skip that git can't read doesn't stop blame. Git 2.98
// reads .git-blame-ignore-revs by itself; any git reads the file blame.ignoreRevsFile names.
func TestBlameWithAnUnreadableSkipList(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	first := fx.CommitFile("f.txt", "one\ntwo\n", "add")
	second := fx.CommitFile("f.txt", "ONE\ntwo\n", "reformat")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	credited := func(name, want string) {
		t.Helper()
		skip := must(repo.SkipList(ctx))
		lines, err := repo.Blame(ctx, "f.txt", "", skip, false)
		if err != nil || len(lines) != 2 || lines[0].Commit != want || lines[1].Commit != first {
			t.Errorf("%s: %+v, %v; want line 1 from %s", name, lines, err, want)
		}
		part, err := repo.BlameRanges(ctx, "f.txt", second, []BlameRange{{From: 1, To: 1}}, skip)
		if err != nil || len(part) != 1 || part[0].Commit != want {
			t.Errorf("%s, line 1 only: %+v, %v; want %s", name, part, err, want)
		}
	}

	fx.WriteFile(".git-blame-ignore-revs", second[:7]+"\n")
	credited("a short ID in git 2.98's own file", second)
	fx.RemoveFile(".git-blame-ignore-revs")

	fx.Git("config", "blame.ignoreRevsFile", "skip.txt")
	credited("a list that isn't there", second)
	fx.WriteFile("skip.txt", "not a commit\n")
	credited("a list with a line that's no ID", second)
	fx.WriteFile("skip.txt", second+"\n")
	credited("a good list still counts", first)
	// With skipping turned off no list counts, whichever way git would have found it.
	if lines, err := repo.Blame(ctx, "f.txt", "", SkipList{}, false); err != nil || lines[0].Commit != second || lines[0].Past {
		t.Errorf("not skipping: %+v, %v; want line 1 from %s", lines, err, second)
	}

	if _, err := repo.Blame(ctx, "gone.txt", "", SkipList{}, false); err == nil {
		t.Error("a file that isn't there should still fail")
	}
}
