package git

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestSkipList(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	first := fx.CommitFile("f.txt", "one\n", "add")
	second := fx.CommitFile("f.txt", "ONE\n", "reformat")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	read := func() SkipList {
		t.Helper()
		l, err := repo.SkipList(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return l
	}
	problem := func(name string, want SkipProblem) {
		t.Helper()
		if l := read(); len(l.Problems) != 1 || l.Problems[0] != want {
			t.Errorf("%s: problems = %+v; want %+v", name, l.Problems, want)
		}
	}

	if l := read(); l.Commits != 0 || len(l.Files) != 0 || len(l.Problems) != 0 {
		t.Errorf("no list: %+v", l)
	}

	// Comments, blank lines, Windows line ends, a byte order mark and capitals are all fine, and
	// a commit listed twice is one.
	fx.WriteFile(SkipFile, "\ufeff# the formatter\r\n\r\n"+second+"  # run\r\n"+strings.ToUpper(second)+"\r\n")
	if l := read(); l.Commits != 1 || len(l.Files) != 1 || l.Files[0] != SkipFile || len(l.Problems) != 0 {
		t.Errorf("a good list: %+v", l)
	}

	// A line that's no full ID costs that line, and says which.
	fx.WriteFile(SkipFile, second+"\n# note\n"+first[:7]+"\nnonsense\n")
	problem("a short ID", SkipProblem{File: SkipFile, Kind: "line", Line: 3, Text: first[:7], More: 1})
	if l := read(); l.Commits != 1 {
		t.Errorf("the good line should still count: %+v", l)
	}

	// The setting's list counts as well as the project's.
	fx.WriteFile(SkipFile, second+"\n")
	fx.WriteFile("tools/skip.txt", first+"\n")
	fx.Git("config", "blame.ignoreRevsFile", "tools/skip.txt")
	if l := read(); l.Commits != 2 || len(l.Files) != 2 || len(l.Problems) != 0 {
		t.Errorf("both lists: %+v", l)
	}
	fx.Git("config", "blame.ignoreRevsFile", "gone.txt")
	problem("a setting's list that isn't there", SkipProblem{File: "gone.txt", Setting: true, Kind: "missing"})

	// Naming the project's own file makes one list of it, not two.
	fx.Git("config", "blame.ignoreRevsFile", "./"+SkipFile)
	fx.WriteFile(SkipFile, "nonsense\n")
	problem("the same file twice", SkipProblem{File: "./" + SkipFile, Setting: true, Kind: "line", Line: 1, Text: "nonsense"})
	// An empty setting drops the ones before it.
	fx.Git("config", "--add", "blame.ignoreRevsFile", "")
	problem("an emptied setting", SkipProblem{File: SkipFile, Kind: "line", Line: 1, Text: "nonsense"})
	fx.Git("config", "--unset-all", "blame.ignoreRevsFile")

	fx.WriteFile(SkipFile, strings.Repeat("#", maxSkipFile+1))
	problem("a huge file", SkipProblem{File: SkipFile, Kind: "large"})
	fx.RemoveFile(SkipFile)

	// A folder of that name is no list.
	fx.WriteFile(SkipFile+"/a.txt", "x\n")
	if l := read(); l.Commits != 0 || len(l.Problems) != 0 {
		t.Errorf("a folder: %+v", l)
	}
	if err := os.RemoveAll(fx.Path(SkipFile)); err != nil {
		t.Fatal(err)
	}

	// The project's list is never read through a link, which could lead anywhere.
	outside := filepath.Join(t.TempDir(), "outside")
	if err := os.WriteFile(outside, []byte(second+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, fx.Path(SkipFile)); err != nil {
		t.Skipf("no links here: %v", err)
	}
	problem("a link", SkipProblem{File: SkipFile, Kind: "link"})
	if l := read(); l.Commits != 0 {
		t.Errorf("a link's commits shouldn't count: %+v", l)
	}
}

// #1403: a line a listed commit changed goes to who had it before, and one it added stays with
// it; each says so, at any version, and for some lines only.
func TestBlameMarksSkippedLines(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fx := gittest.New(t)
	first := fx.CommitFile("f.js", "function total() {\nvar sum = 0\nreturn sum\n}\n", "write it")
	second := fx.CommitFile("f.js", "function total() {\n  let sum = 0\n\n  return sum\n}\n", "run the formatter")
	fx.WriteFile(SkipFile, second+"\n")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	skip := must(repo.SkipList(ctx))

	type mark struct {
		commit      string
		past, added bool
	}
	want := []mark{{first, false, false}, {first, true, false}, {second, false, true}, {first, true, false}, {first, false, false}}
	check := func(name string, got []BlameLine, err error, want []mark) {
		t.Helper()
		if err != nil || len(got) != len(want) {
			t.Fatalf("%s: %+v, %v", name, got, err)
		}
		for i, w := range want {
			if g := got[i]; g.Commit != w.commit || g.Past != w.past || g.Added != w.added {
				t.Errorf("%s, line %d: %s past %v added %v; want %+v", name, i+1, g.Commit, g.Past, g.Added, w)
			}
		}
	}
	lines, err := repo.Blame(ctx, "f.js", "", skip, false)
	check("the work tree", lines, err, want)
	lines, err = repo.Blame(ctx, "f.js", second, skip, false)
	check("at the skipped commit itself", lines, err, want)
	lines, err = repo.BlameRanges(ctx, "f.js", second, []BlameRange{{From: 2, To: 3}}, skip)
	check("lines 2 and 3", lines, err, want[1:3])
	lines, err = repo.BlameRanges(ctx, "f.js", "", []BlameRange{{From: 2, To: 2}}, SkipList{})
	check("line 2, nothing skipped", lines, err, []mark{{second, false, false}})
}
