package git

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestSkipCommitAndBack(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	first := fx.CommitFile("f.txt", "one\n", "add")
	second := fx.CommitFile("f.txt", "ONE\n", "Run the # formatter")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	list := filepath.Join(fx.Dir, SkipFile)
	is := func(when, want string) {
		t.Helper()
		got, err := os.ReadFile(list)
		if errors.Is(err, os.ErrNotExist) {
			got = []byte("(no file)")
		} else if err != nil {
			t.Fatal(err)
		}
		if string(got) != want {
			t.Errorf("%s: the list is %q; want %q", when, got, want)
		}
	}
	skip := func(commit string) {
		t.Helper()
		if p, err := repo.SkipCommit(ctx, commit); err != nil || !p.Listed || p.File != SkipFile {
			t.Fatalf("SkipCommit = %+v, %v", p, err)
		}
	}
	unskip := func(commit string) {
		t.Helper()
		if p, err := repo.UnskipCommit(ctx, commit); err != nil || p.Listed {
			t.Fatalf("UnskipCommit = %+v, %v", p, err)
		}
	}

	// The file is made with the first commit, and goes with the last.
	skip(second)
	is("a new list", "# Run the # formatter\n"+second+"\n")
	if lines, err := repo.Blame(ctx, "f.txt", "", must(repo.SkipList(ctx)), false); err != nil || len(lines) != 1 || lines[0].Commit != first {
		t.Errorf("blame should look past it at once: %+v, %v", lines, err)
	}
	skip(second)
	is("listed already", "# Run the # formatter\n"+second+"\n")
	unskip(second)
	is("the last one off", "(no file)")
	unskip(second)
	is("off already", "(no file)")

	// What's there stays: Windows line ends, a byte order mark, comments, blank lines, a last line
	// with no end, and a line that's no ID.
	kept := "\ufeff# Formatter runs\r\n\r\n" + first + " # the first\r\n4be07c1"
	fx.WriteFile(SkipFile, kept)
	skip(second)
	is("added", kept+"\r\n# Run the # formatter\r\n"+second+"\r\n")
	unskip(second)
	is("taken off", kept+"\r\n")

	// Someone's own comment above it stays, and so does one written after it.
	fx.WriteFile(SkipFile, "# Prettier 3\n"+second+" # moved\n"+first+"\n"+second+"\n")
	unskip(second)
	is("their comment", "# Prettier 3\n"+first+"\n")

	if _, err := repo.SkipCommit(ctx, second[:7]); err == nil {
		t.Error("a short ID should be refused")
	}
}

func TestSkipPlace(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	place := func(repo *Repo, commit, when string, want SkipPlace) {
		t.Helper()
		if p, err := repo.SkipPlace(ctx, commit); err != nil || p != want {
			t.Errorf("%s: %+v, %v; want %+v", when, p, err, want)
		}
	}
	fx := gittest.New(t)
	c := fx.CommitFile("f.txt", "one\n", "add")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	place(repo, c, "no list", SkipPlace{File: SkipFile})

	// The setting's list is used when the project has none under the usual name.
	fx.Git("config", "blame.ignoreRevsFile", "tools/skip.txt")
	place(repo, c, "the setting's file isn't there", SkipPlace{File: SkipFile})
	fx.WriteFile("tools/skip.txt", "# ours\n")
	place(repo, c, "the setting's file", SkipPlace{File: "tools/skip.txt"})
	fx.WriteFile(SkipFile, "# ours\n")
	place(repo, c, "both", SkipPlace{File: SkipFile})

	// On both lists, it comes off both.
	fx.WriteFile("tools/skip.txt", c+"\n# end\n")
	fx.WriteFile(SkipFile, c+"\n# end\n")
	if _, err := repo.UnskipCommit(ctx, c); err != nil {
		t.Fatal(err)
	}
	if l := must(repo.SkipList(ctx)); l.Commits != 0 {
		t.Errorf("still skipped: %+v", l)
	}

	// A list that's nobody's to commit isn't written: outside the repository, or under .git.
	outside := filepath.Join(t.TempDir(), "skip.txt")
	for _, name := range []string{outside, ".git/skip.txt"} {
		full := name
		if !filepath.IsAbs(name) {
			full = filepath.Join(fx.Dir, name)
		}
		if err := os.WriteFile(full, []byte(c+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		fx.Git("config", "blame.ignoreRevsFile", filepath.ToSlash(name))
		place(repo, c, name, SkipPlace{Listed: true, File: filepath.ToSlash(name), Why: "outside"})
		if _, err := repo.UnskipCommit(ctx, c); !errors.Is(err, ErrSkipPlace) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
	fx.Git("config", "--unset", "blame.ignoreRevsFile")

	// A tracked list that isn't on disk isn't replaced by a new one.
	fx.CommitFile(SkipFile, "# ours\n", "list")
	if err := os.Remove(filepath.Join(fx.Dir, SkipFile)); err != nil {
		t.Fatal(err)
	}
	place(repo, c, "deleted", SkipPlace{File: SkipFile, Why: "missing"})
	if _, err := repo.SkipCommit(ctx, c); !errors.Is(err, ErrSkipPlace) {
		t.Errorf("deleted: err = %v", err)
	}
	if err := os.Mkdir(filepath.Join(fx.Dir, SkipFile), 0o755); err != nil {
		t.Fatal(err)
	}
	place(repo, c, "a folder", SkipPlace{File: SkipFile, Why: "unreadable"})
	if err := os.Remove(filepath.Join(fx.Dir, SkipFile)); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("f.txt", filepath.Join(fx.Dir, SkipFile)); err != nil {
		t.Skip("no symbolic links here:", err)
	}
	place(repo, c, "a link", SkipPlace{File: SkipFile, Why: "link"})
	if _, err := repo.SkipCommit(ctx, c); !errors.Is(err, ErrSkipPlace) {
		t.Errorf("a link: err = %v", err)
	}
}
