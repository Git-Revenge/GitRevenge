package git

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func readLog(t *testing.T, fx *gittest.Repo, opts LogOptions) []LogCommit {
	t.Helper()
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	var out []LogCommit
	if err := repo.Log(context.Background(), opts, func(c LogCommit) error {
		out = append(out, c)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestLogLinear(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	shas := fx.Linear(3)

	got := readLog(t, fx, LogOptions{})
	if len(got) != 3 {
		t.Fatalf("got %d commits", len(got))
	}
	// Children first.
	for i, c := range got {
		if c.ID != shas[2-i] {
			t.Fatalf("commit %d = %s, want %s", i, c.ID, shas[2-i])
		}
	}
	if len(got[2].Parents) != 0 || got[0].Parents[0] != shas[1] {
		t.Fatalf("parents wrong: %v / %v", got[0].Parents, got[2].Parents)
	}
	if got[0].Subject != "commit 2" || got[0].AuthorName != "Test User" || got[0].AuthorEmail != "test@example.com" || got[0].AuthorTime == 0 {
		t.Fatalf("fields wrong: %+v", got[0])
	}
}

func TestLogIncludesAllBranchesAndMerges(t *testing.T) {
	t.Parallel()
	fx := gittest.WithMergeHistory(t)
	got := readLog(t, fx, LogOptions{})
	if len(got) != 6 {
		t.Fatalf("got %d commits, want 6 (including unmerged topic)", len(got))
	}
	if len(got[0].Parents) != 2 && got[0].Subject != "topic 1" {
		t.Fatalf("expected the merge or topic tip first, got %+v", got[0])
	}
	// Topological order: every commit appears before its parents.
	pos := map[string]int{}
	for i, c := range got {
		pos[c.ID] = i
	}
	for _, c := range got {
		for _, p := range c.Parents {
			if pos[p] <= pos[c.ID] {
				t.Fatalf("parent %s listed before child %s", p, c.ID)
			}
		}
	}
}

func TestLogSubjectWithSpecialCharacters(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	subject := "fix: handle ünïcødé, tabs\tand | pipes"
	fx.CommitFile("a.txt", "a", subject+"\n\nbody line\nmore body")
	got := readLog(t, fx, LogOptions{})
	if got[0].Subject != subject {
		t.Fatalf("subject = %q", got[0].Subject)
	}
}

func TestLogEmptyRepo(t *testing.T) {
	t.Parallel()
	if got := readLog(t, gittest.New(t), LogOptions{}); len(got) != 0 {
		t.Fatalf("empty repo returned %d commits", len(got))
	}
}

func TestLogDetachedHeadIncluded(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(2)
	fx.Git("checkout", "-q", "--detach")
	detached := fx.CommitFile("d.txt", "d", "detached work")
	got := readLog(t, fx, LogOptions{})
	if got[0].ID != detached {
		t.Fatalf("detached commit missing from log; first = %s", got[0].Subject)
	}
}

func TestLogMaxCountAndStop(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(10)
	if got := readLog(t, fx, LogOptions{MaxCount: 4}); len(got) != 4 {
		t.Fatalf("MaxCount: got %d", len(got))
	}

	repo := OpenRepo(newTestRunner(t), fx.Dir)
	stop := errors.New("enough")
	n := 0
	err := repo.Log(context.Background(), LogOptions{}, func(LogCommit) error {
		n++
		if n == 3 {
			return stop
		}
		return nil
	})
	if !errors.Is(err, stop) || n != 3 {
		t.Fatalf("err = %v after %d commits", err, n)
	}
}

func TestParseLogRecordRejectsGarbage(t *testing.T) {
	t.Parallel()
	if _, err := parseLogRecord([]byte("not a record")); err == nil || !strings.Contains(err.Error(), "unexpected") {
		t.Fatalf("err = %v", err)
	}
}

func TestLogOrphanBranchKeepsOtherHistory(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(2)
	fx.Git("checkout", "-q", "--orphan", "fresh")
	if got := readLog(t, fx, LogOptions{}); len(got) != 2 {
		t.Fatalf("got %d commits, want main's 2 while HEAD is unborn", len(got))
	}
}

// An orphan branch committed to alongside main, like gh-pages, interleaves with main by
// date instead of being listed as one block after it (#275).
func TestLogInterleavesParallelHistoriesByDate(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	m1 := fx.CommitFile("a.txt", "1", "main 1")
	fx.Git("checkout", "-q", "--orphan", "gh-pages")
	fx.Git("rm", "-rq", "--cached", ".")
	p1 := fx.CommitFile("index.html", "1", "pages 1")
	fx.Checkout("main")
	m2 := fx.CommitFile("a.txt", "2", "main 2")
	fx.Checkout("gh-pages")
	p2 := fx.CommitFile("index.html", "2", "pages 2")
	fx.Checkout("main")
	m3 := fx.CommitFile("a.txt", "3", "main 3")

	got := readLog(t, fx, LogOptions{})
	want := []string{m3, p2, m2, p1, m1}
	if len(got) != len(want) {
		t.Fatalf("got %d commits, want %d", len(got), len(want))
	}
	for i, c := range got {
		if c.ID != want[i] {
			t.Fatalf("row %d = %q, want the commits newest first across both branches", i, c.Subject)
		}
	}
}

func TestLogVeryLongSubject(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	long := strings.Repeat("x", 200*1024) // larger than the 64KB read buffer
	// Via a file: a 200KB -m argument exceeds the Windows command-line limit.
	msg := filepath.Join(t.TempDir(), "msg")
	if err := os.WriteFile(msg, []byte(long), 0o644); err != nil {
		t.Fatal(err)
	}
	fx.Git("commit", "--allow-empty", "-q", "-F", msg)
	fx.Linear(1)
	got := readLog(t, fx, LogOptions{})
	if len(got) != 3 || got[1].Subject != long {
		t.Fatalf("got %d commits; long subject intact = %v", len(got), len(got) > 1 && got[1].Subject == long)
	}
}

func TestCountCommitsMatchesLog(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	if n, err := repo.CountCommits(context.Background(), LogOptions{}); err != nil || n != 0 {
		t.Fatalf("empty repo count = %d, %v", n, err)
	}
	fx.Linear(3)
	fx.Branch("side")
	fx.Checkout("side")
	fx.CommitFile("side.txt", "x", "side")
	fx.Checkout("main")
	n, err := repo.CountCommits(context.Background(), LogOptions{})
	if err != nil {
		t.Fatal(err)
	}
	if want := len(readLog(t, fx, LogOptions{})); n != want {
		t.Fatalf("count = %d, log has %d", n, want)
	}
}

func TestLogIncludesTagsOutsideBranches(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(2)
	fx.Tag("v1", "")
	fx.Branch("side")
	fx.Checkout("side")
	lone := fx.CommitFile("side.txt", "x", "only reachable from a tag")
	fx.Tag("lone", "annotated")
	fx.Checkout("main")
	fx.Git("branch", "-D", "side")

	ids := map[string]bool{}
	for _, c := range readLog(t, fx, LogOptions{}) {
		ids[c.ID] = true
	}
	if !ids[lone] || len(ids) != 3 {
		t.Fatalf("log has %d commits (tag-only commit included: %v), want 3 with it", len(ids), ids[lone])
	}
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	if n, err := repo.CountCommits(context.Background(), LogOptions{}); err != nil || n != 3 {
		t.Fatalf("count = %d, %v; want 3", n, err)
	}
}

// #1076: besides HEAD, a log starts only from the branches and tags HEAD can't reach, by
// object id, and a hidden branch stays out as --exclude leaves it out. A branch or tag HEAD
// reaches adds nothing to the history, and git's ordered walk explores down to every
// starting point before it prints anything.
func TestLogStartsFromTheTipsHEADCantReach(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(2)
	fx.Tag("v1", "")
	fx.Git("branch", "behind", "HEAD~1")
	fx.Branch("feature")
	fx.Checkout("feature")
	feature := fx.CommitFile("f.txt", "f", "feature")
	fx.Checkout("main")
	fx.Branch("wip/try")
	fx.Checkout("wip/try")
	wip := fx.CommitFile("w.txt", "w", "wip")
	fx.Checkout("main")
	fx.Branch("gone")
	fx.Checkout("gone")
	fx.CommitFile("l.txt", "l", "only reachable from a tag")
	fx.Tag("lone", "annotated")
	fx.Checkout("main")
	fx.Git("branch", "-D", "gone")
	lone := fx.Git("rev-parse", "lone")

	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	got, err := repo.unreached(ctx, LogOptions{})
	if err != nil || !slices.Equal(got, []string{feature, wip, lone}) {
		t.Fatalf("unreached = %v, %v; want feature, wip/try and the lone tag", got, err)
	}
	if got, _ := repo.unreached(ctx, LogOptions{Exclude: []string{"wip/*"}}); !slices.Equal(got, []string{feature, lone}) {
		t.Fatalf("with wip/* hidden = %v; want feature and the lone tag", got)
	}
	// The tips go on stdin, after HEAD; what's listed is the whole history all the same.
	if c := repo.logCmd(ctx, LogOptions{}, "rev-list"); !slices.Contains(c.Args, "--stdin") || c.Stdin == nil {
		t.Fatalf("args %v, stdin %v; want the tips on stdin", c.Args, c.Stdin)
	}
	if n, err := repo.CountCommits(ctx, LogOptions{}); err != nil || n != 5 {
		t.Fatalf("count = %d, %v; want 5", n, err)
	}
	if n := len(readLog(t, fx, LogOptions{Exclude: []string{"wip/*"}})); n != 4 {
		t.Fatalf("log with wip/* hidden has %d commits, want 4", n)
	}
}

// Excluded branches leave the default starting points, local and remote-tracking, while
// HEAD stays even when it matches.
func TestLogExcludesHiddenBranches(t *testing.T) {
	t.Parallel()
	origin := gittest.New(t)
	origin.CommitFile("a.txt", "1", "base")
	origin.Branch("wip/try")
	origin.CommitFile("b.txt", "1", "wip only")
	origin.Checkout("main")
	fx := gittest.Clone(t, origin)
	fx.Git("branch", "wip/local", "origin/wip/try")

	subjects := func(opts LogOptions) []string {
		var out []string
		for _, c := range readLog(t, fx, opts) {
			out = append(out, c.Subject)
		}
		return out
	}
	if got := subjects(LogOptions{}); len(got) != 2 {
		t.Fatalf("without excludes = %v", got)
	}
	if got := subjects(LogOptions{Exclude: []string{"wip/*"}, Remotes: []string{"origin"}}); len(got) != 1 || got[0] != "base" {
		t.Fatalf("with wip/* excluded = %v", got)
	}
	// Excluding only local names leaves the remote-tracking branch in.
	if got := subjects(LogOptions{Exclude: []string{"wip/*"}}); len(got) != 2 {
		t.Fatalf("local-only exclude = %v", got)
	}
	fx.Checkout("wip/local")
	if got := subjects(LogOptions{Exclude: []string{"wip/*"}, Remotes: []string{"origin"}}); len(got) != 2 {
		t.Fatalf("HEAD on a hidden branch should keep it: %v", got)
	}
}

// #1059: a path-limited log keeps only the commits that changed something under the path,
// each joined to its nearest such ancestor, and a merge that brought nothing new there is left
// out, as git log -- <path> leaves it out.
func TestLogUnderAPath(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	c1 := fx.CommitFile("a/x.txt", "x\n", "c1: a")
	fx.CommitFile("b/y.txt", "y\n", "c2: b")
	fx.Branch("side")
	s1 := fx.CommitFile("a/x2.txt", "x2\n", "s1: a, on side")
	fx.CommitFile("b/z.txt", "z\n", "s2: b, on side")
	fx.Checkout("main")
	fx.CommitFile("b/w.txt", "w\n", "c3: b")
	if err := fx.Merge("side"); err != nil {
		t.Fatal(err)
	}
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	var got []LogCommit
	if err := repo.Log(ctx, LogOptions{Paths: []string{"a/"}}, func(c LogCommit) error {
		got = append(got, c)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].ID != s1 || got[1].ID != c1 {
		t.Fatalf("commits = %v", got)
	}
	// s1's real parent is s2's base, c2, which changed nothing in a/: git rewrites it to c1.
	if !slices.Equal(got[0].Parents, []string{c1}) || len(got[1].Parents) != 0 {
		t.Errorf("parents = %v, %v", got[0].Parents, got[1].Parents)
	}
	if n, err := repo.CountCommits(ctx, LogOptions{Paths: []string{"a/"}}); err != nil || n != 2 {
		t.Errorf("count = %d, %v", n, err)
	}
	// A file, too.
	if n, _ := repo.CountCommits(ctx, LogOptions{Paths: []string{"b/w.txt"}}); n != 1 {
		t.Errorf("count of one file = %d", n)
	}
	// Read literally: a glob character is just a character.
	if n, _ := repo.CountCommits(ctx, LogOptions{Paths: []string{"a/*"}}); n != 0 {
		t.Errorf("a glob was expanded: %d", n)
	}
}

// #1190: under a path, when git's date order is slow to start from tips HEAD can't reach, Log
// lists the history by date alone and puts it in order itself. side's commit is dated before
// its parent, so by date alone it comes last, after the parent.
func TestLogPutsAHistoryListedByDateAloneInOrder(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("other.txt", "o\n", "o: outside a/")
	b := fx.CommitFile("a/f.txt", "1\n", "b")
	x := fx.CommitFile("a/f.txt", "2\n", "x")
	p := fx.CommitFile("a/f.txt", "3\n", "p")
	d := fx.CommitFile("a/f.txt", "4\n", "d")
	fx.Git("checkout", "-q", "-b", "side", p)
	fx.Rewind(time.Hour)
	c := fx.CommitFile("a/g.txt", "c\n", "c: dated before its parent")
	fx.Checkout("main")

	ctx := context.Background()
	ids := func(repo *Repo, opts LogOptions) []string {
		t.Helper()
		var out []string
		if err := repo.Log(ctx, opts, func(lc LogCommit) error {
			out = append(out, lc.ID)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		return out
	}
	under := LogOptions{Paths: []string{"a/"}}
	inOrder := []string{d, c, p, x, b}

	repo := OpenRepo(newTestRunner(t), fx.Dir)
	// Git lists this history at once, in date order; and if not, holding 1,000 back would put
	// it in order all the same.
	if got := ids(repo, under); !slices.Equal(got, inOrder) {
		t.Fatalf("in date order = %v, want %v", got, inOrder)
	}
	// By date alone, holding one commit back, side's commit comes too late to go first.
	repo.SetReorder(-1, 1)
	if got := ids(repo, under); !slices.Equal(got, []string{d, p, x, b, c}) {
		t.Fatalf("by date alone, holding 1 back = %v; want side's commit last", got)
	}
	// Holding enough back puts it first.
	repo.SetReorder(-1, 10)
	if got := ids(repo, under); !slices.Equal(got, inOrder) {
		t.Fatalf("by date alone, holding 10 back = %v, want %v", got, inOrder)
	}
	// DateOrder keeps git's order.
	repo.SetReorder(-1, 1)
	if got := ids(repo, LogOptions{Paths: []string{"a/"}, DateOrder: true}); !slices.Equal(got, inOrder) {
		t.Fatalf("with DateOrder = %v, want %v", got, inOrder)
	}
	// A starting point in Extra, as a stash is, counts as one HEAD can't reach: with side
	// hidden, side's commit there is listed by date alone too.
	if got := ids(repo, LogOptions{Paths: []string{"a/"}, Exclude: []string{"side"}, Extra: []string{c}}); !slices.Equal(got, []string{d, p, x, b, c}) {
		t.Fatalf("from Extra, by date alone, holding 1 back = %v; want side's commit last", got)
	}
	// And so does a log without a path.
	if got := ids(repo, LogOptions{}); len(got) != 6 || got[1] != c {
		t.Fatalf("without a path = %v; want side's commit second of 6", got)
	}
}

// #1061: where a branch's history last touched a path, and how far its tip is past it.
func TestLastTouched(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	a1 := fx.CommitFile("a/x.txt", "x\n", "a1")
	fx.CommitFile("b/y.txt", "y\n", "b1")
	tip := fx.CommitFile("b/z.txt", "z\n", "b2")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	if id, later, err := repo.LastTouched(ctx, tip, "a/"); err != nil || id != a1 || later != 2 {
		t.Errorf("a/: %s, %d, %v", id, later, err)
	}
	// The tip touched it itself.
	if id, later, _ := repo.LastTouched(ctx, tip, "b/"); id != tip || later != 0 {
		t.Errorf("b/: %s, %d", id, later)
	}
	// Nothing in the history did.
	if id, later, _ := repo.LastTouched(ctx, tip, "c/"); id != "" || later != 0 {
		t.Errorf("c/: %s, %d", id, later)
	}
}

// #1062: a timeline focused on a file says when the oldest commit in it renamed the file.
func TestRenamedFrom(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	body := strings.Repeat("send an alert when the gust is over the limit\n", 8)
	fx.CommitFile("first.txt", "first\n", "first")
	fx.CommitFile("lib/sms.js", body, "add sms")
	fx.Git("mv", "lib/sms.js", "lib/texts.js")
	fx.Commit("call it texts")
	fx.CommitFile("lib/texts.js", body+"and log it\n", "log it")
	fx.CommitFile("src/alerts/gusts.js", "gusts\n", "add gusts")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	renamed := func(path string) string {
		t.Helper()
		old, err := repo.RenamedFrom(ctx, LogOptions{Paths: []string{path}})
		if err != nil {
			t.Fatalf("%s: %v", path, err)
		}
		return old
	}

	if got := renamed("lib/texts.js"); got != "lib/sms.js" {
		t.Errorf("a renamed file: %q", got)
	}
	// Its history before the rename is its own, with no rename in it.
	if got := renamed("lib/sms.js"); got != "" {
		t.Errorf("the old name: %q", got)
	}
	// Added under its own name, and in the first commit.
	if got := renamed("src/alerts/gusts.js"); got != "" {
		t.Errorf("an added file: %q", got)
	}
	if got := renamed("first.txt"); got != "" {
		t.Errorf("a file of the first commit: %q", got)
	}
	// Nothing touched it.
	if got := renamed("nowhere.js"); got != "" {
		t.Errorf("a file never there: %q", got)
	}
}
