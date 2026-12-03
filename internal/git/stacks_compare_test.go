package git

import (
	"context"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// #1227: reading the history between the branches once infers the same stacks as asking git
// which branches hold each candidate's tip, one candidate at a time, as it was done before.
func TestStackParentsAsOneCandidateAtATime(t *testing.T) {
	t.Parallel()
	type stacks = map[string]string
	for _, tc := range []struct {
		name string
		make func(fx *gittest.Repo)
		// main and none are the stacks with main as the trunk and with no trunk.
		main, none stacks
	}{
		{"a stack, a branch on another's tip, one alone, one merged", func(fx *gittest.Repo) {
			fx.CommitFile("a.txt", "1", "base")
			fx.Branch("one")
			fx.CommitFile("one.txt", "1", "one")
			fx.Branch("two")
			fx.CommitFile("two.txt", "1", "two")
			fx.Branch("three")
			fx.CommitFile("three.txt", "1", "three")
			fx.Git("branch", "side", "one")
			fx.Checkout("main")
			fx.Branch("solo")
			fx.CommitFile("solo.txt", "1", "solo")
			fx.Checkout("main")
			fx.Git("branch", "merged", "main")
		}, stacks{"two": "one", "three": "two"}, stacks{"one": "main", "side": "main", "solo": "main", "two": "one", "three": "two"}},
		{"a branch holding another through a merge", func(fx *gittest.Repo) {
			fx.CommitFile("a.txt", "1", "base")
			fx.Branch("a")
			fx.CommitFile("a1.txt", "1", "a1")
			fx.Checkout("main")
			fx.Branch("b")
			fx.CommitFile("b1.txt", "1", "b1")
			fx.Git("merge", "-q", "--no-ff", "-m", "Merge a into b", "a")
			fx.Branch("c")
			fx.CommitFile("c1.txt", "1", "c1")
			fx.Checkout("main")
			fx.CommitFile("m2.txt", "1", "m2")
		}, stacks{"b": "a", "c": "b"}, stacks{"b": "a", "c": "b"}},
		{"a back-merge of main", func(fx *gittest.Repo) {
			fx.CommitFile("a.txt", "1", "base")
			fx.Branch("a")
			fx.CommitFile("a1.txt", "1", "a1")
			fx.Checkout("main")
			fx.CommitFile("m2.txt", "1", "m2")
			fx.Checkout("a")
			fx.Git("merge", "-q", "--no-ff", "-m", "Merge main into a", "main")
			fx.Branch("b")
			fx.CommitFile("b1.txt", "1", "b1")
			fx.Checkout("main")
		}, stacks{"b": "a"}, stacks{"a": "main", "b": "a"}},
		{"criss-cross merges", func(fx *gittest.Repo) {
			fx.CommitFile("a.txt", "1", "base")
			fx.Branch("x")
			x1 := fx.CommitFile("x1.txt", "1", "x1")
			fx.Checkout("main")
			fx.Branch("y")
			y1 := fx.CommitFile("y1.txt", "1", "y1")
			fx.Checkout("x")
			fx.Git("merge", "-q", "--no-ff", "-m", "Merge y1 into x", y1)
			fx.Checkout("y")
			fx.Git("merge", "-q", "--no-ff", "-m", "Merge x1 into y", x1)
			fx.Checkout("x")
			fx.Branch("z")
			fx.CommitFile("z1.txt", "1", "z1")
			fx.Checkout("main")
		}, stacks{"z": "x"}, stacks{"x": "main", "y": "main", "z": "x"}},
		{"branches from one that hasn't moved, and an unrelated history", func(fx *gittest.Repo) {
			fx.CommitFile("a.txt", "1", "base")
			fx.CommitFile("a.txt", "2", "second")
			fx.Branch("dev")
			fx.Branch("f1")
			fx.CommitFile("f1.txt", "1", "f1")
			fx.Checkout("dev")
			fx.Branch("f2")
			fx.CommitFile("f2.txt", "1", "f2")
			fx.Git("checkout", "-q", "--orphan", "pages")
			fx.Git("rm", "-q", "-r", "--cached", ".")
			fx.CommitFile("index.html", "1", "pages")
			fx.Branch("pages-draft")
			fx.CommitFile("draft.html", "1", "draft")
			fx.Checkout("main")
		}, stacks{"pages-draft": "pages"}, stacks{"f1": "dev", "f2": "dev", "pages-draft": "pages"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			fx := gittest.New(t)
			tc.make(fx)
			repo := OpenRepo(newTestRunner(t), fx.Dir)
			ctx := context.Background()
			// Without a trunk every branch counts as unmerged, main too.
			for trunk, expected := range map[string]stacks{"main": tc.main, "": tc.none} {
				skip := func(n string) bool { return n == trunk }
				got, err := repo.StackParents(ctx, trunk, skip)
				if err != nil {
					t.Fatal(err)
				}
				want, err := stackParentsOneCandidateAtATime(ctx, repo, trunk, skip)
				if err != nil {
					t.Fatal(err)
				}
				if !maps.Equal(got, want) {
					t.Errorf("trunk %q: parents = %v, one candidate at a time %v", trunk, got, want)
				}
				if !maps.Equal(want, expected) {
					t.Errorf("trunk %q: one candidate at a time gives %v, the test expects %v", trunk, want, expected)
				}
			}
		})
	}
}

// #1227: however many branches there are, stack detection starts the same few git processes:
// the branches, and the history between them; without a trunk, also what they all share.
func TestStackParentsReadsTheHistoryOnce(t *testing.T) {
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "1", "base")
	want := map[string]string{}
	for i := range 12 {
		name := fmt.Sprintf("b%02d", i)
		if i > 0 {
			want[name] = fmt.Sprintf("b%02d", i-1)
		}
		fx.Branch(name)
		fx.CommitFile(name+".txt", "1", name)
	}
	fx.Checkout("main")
	// The runner passes the environment it starts with on to git, which writes a line for
	// each command it runs.
	trace := filepath.Join(t.TempDir(), "trace.txt")
	t.Setenv("GIT_TRACE", trace)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	for _, tc := range []struct {
		trunk string
		most  int
	}{{"main", 2}, {"", 3}} {
		skip := func(n string) bool { return n == tc.trunk }
		if _, err := repo.StackParents(ctx, tc.trunk, skip); err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(trace); err != nil {
			t.Fatal(err)
		}
		got, err := repo.StackParents(ctx, tc.trunk, skip)
		if err != nil {
			t.Fatal(err)
		}
		if tc.trunk == "" {
			// main is a branch like any other, and b00 sits on it.
			want["b00"] = "main"
		}
		if !maps.Equal(got, want) {
			t.Errorf("trunk %q: parents = %v, want %v", tc.trunk, got, want)
		}
		b, err := os.ReadFile(trace)
		if err != nil {
			t.Fatal(err)
		}
		var ran []string
		for line := range strings.Lines(string(b)) {
			if _, cmd, ok := strings.Cut(line, "trace: built-in: git "); ok {
				ran = append(ran, strings.Fields(cmd)[0])
			}
		}
		if len(ran) > tc.most {
			t.Errorf("trunk %q: %d git commands for 12 branches, want at most %d: %v", tc.trunk, len(ran), tc.most, ran)
		}
	}
}

// stackParentsOneCandidateAtATime is StackParents as it was before #1227: a `for-each-ref
// --contains` for each candidate.
func stackParentsOneCandidateAtATime(ctx context.Context, r *Repo, trunk string, skip func(name string) bool) (map[string]string, error) {
	args := []string{"for-each-ref", "--format=%(refname:short) %(objectname)"}
	if trunk != "" {
		args = append(args, "--no-merged="+trunk)
	}
	out, err := r.ReadString(ctx, append(args, "refs/heads")...)
	if err != nil {
		return nil, err
	}
	tips := map[string]string{}
	var cands []string
	for line := range strings.Lines(out) {
		name, sha, ok := strings.Cut(strings.TrimSpace(line), " ")
		if !ok {
			continue
		}
		tips[name] = sha
		if skip == nil || !skip(name) {
			cands = append(cands, name)
		}
	}
	slices.Sort(cands)
	cands = cands[:min(len(cands), MaxStackCandidates)]
	containers := map[string]map[string]bool{}
	for _, a := range cands {
		out, err := r.ReadString(ctx, "for-each-ref", "--contains="+tips[a], "--format=%(refname:short) %(objectname)", "refs/heads")
		if err != nil {
			return nil, err
		}
		set := map[string]bool{}
		for line := range strings.Lines(out) {
			name, sha, ok := strings.Cut(strings.TrimSpace(line), " ")
			if ok && name != a && sha != tips[a] {
				set[name] = true
			}
		}
		containers[a] = set
	}
	parents := map[string]string{}
	for b := range tips {
		var under []string
		for _, a := range cands {
			if containers[a][b] {
				under = append(under, a)
			}
		}
		for _, a := range under {
			nearest := true
			for _, c := range under {
				if c != a && containers[a][c] {
					nearest = false
					break
				}
			}
			if nearest {
				parents[b] = a
				break
			}
		}
	}
	return parents, nil
}
