package graph

import (
	"fmt"
	"slices"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
)

func TestMergeKindOf(t *testing.T) {
	trunk := func(name string) bool { return name == "main" || name == "baseline" || name == "release/4.2" }
	cases := []struct {
		subject string
		parents int
		want    mergeKind
	}{
		{"Merge branch 'baseline' into feature/SC2-25402-keycloak", 2, mergeBack},
		{"Merge remote-tracking branch 'origin/baseline' into story/SC2-25383", 2, mergeBack},
		{"Merge remote-tracking branch 'origin/baseline' into baseline", 2, mergePull},
		{"Merge branch 'baseline' of github.com:acme/harbor into baseline", 2, mergePull},
		{"Merge branch 'main' of https://github.com/acme/harbor", 2, mergePull},
		{"Merge remote-tracking branch 'origin/main'", 2, mergePull},
		// A topic into a trunk is the real thing: it keeps its line.
		{"Merge branch 'feature/SC2-25402-keycloak' into baseline", 2, mergePlain},
		// So is one trunk into another.
		{"Merge branch 'release/4.2' into main", 2, mergePlain},
		{"Merge branch 'feature/x'", 2, mergePlain},
		{"Merge pull request #12 from acme/topic", 2, mergePlain},
		{"Merge branches 'a' and 'b' into main", 3, mergePlain},
		// GitLab quotes the branch merged into as well (#1224).
		{"Merge branch 'release/4.2' into 'main'", 2, mergePlain},
		{"Merge branch 'feature/x' into 'main'", 2, mergePlain},
		{"Merge branch 'baseline' into 'feature/x'", 2, mergeBack},
		{"Merge branch 'main' into 'main'", 2, mergePull},
		// Not a merge at all, whatever it says.
		{"Merge branch 'main' into topic", 1, mergePlain},
	}
	for _, c := range cases {
		if got := mergeKindOf(c.subject, c.parents, trunk); got != c.want {
			t.Errorf("%q: got %d, want %d", c.subject, got, c.want)
		}
	}
	// With no Trunk branches known there are no back-merges, only pulls.
	if got := mergeKindOf("Merge branch 'main' into topic", 2, nil); got != mergePlain {
		t.Errorf("no trunk: got %d", got)
	}
}

// buildSubjects lays out commits with the given subjects, main pinned at its tip.
func buildSubjects(t *testing.T, commits [][]int, subjects map[int]string, pins ...int) *Graph {
	t.Helper()
	g := New()
	var ids []string
	for _, p := range pins {
		ids = append(ids, fakeID(p))
	}
	g.Pin(ids)
	if len(pins) > 0 {
		g.SetTrunk(func(name string) bool { return name == "main" })
	}
	for i, ps := range commits {
		s := subjects[i]
		if s == "" {
			s = fmt.Sprint(i)
		}
		c := git.LogCommit{ID: fakeID(i), Subject: s, AuthorName: "a"}
		for _, p := range ps {
			c.Parents = append(c.Parents, fakeID(p))
		}
		if err := g.Add(c); err != nil {
			t.Fatal(err)
		}
	}
	return g
}

// fromNothing lists the rows of commits that a commit above them takes in, but no line comes
// down to: each starts a lane from nothing, cut off from what took it in. Only a branch tip
// may start a lane, and tips are the commits nothing takes in, and the Trunk tips given.
func fromNothing(commits [][]int, rows []Row, tips ...int) []int {
	taken := map[int]bool{}
	for _, ps := range commits {
		for _, p := range ps {
			taken[p] = true
		}
	}
	var out []int
	for i, r := range rows {
		if !taken[i] || slices.Contains(tips, i) {
			continue
		}
		if !slices.ContainsFunc(r.Up, func(s Seg) bool { return s.To == r.Col }) {
			out = append(out, i)
		}
	}
	return out
}

// crossing reports a line in a row that changes column: one across the graph.
func crossing(r Row) bool {
	for _, s := range append(append([]Seg{}, r.Up...), r.Down...) {
		if s.From != s.To {
			return true
		}
	}
	return false
}

// #1202: a branch that took main in drew a line to it across every lane between, and kept a
// lane open down to the main commit it took.
func TestBackMergeOpensNoLane(t *testing.T) {
	// 0: topic takes main in, parents [2 (topic), 3 (main)]; 1: main's tip [3];
	// 2: topic [4]; 3: main [4]; 4: root. Main's lane only starts at row 1, below the merge.
	commits := [][]int{{2, 3}, {3}, {4}, {4}, {}}
	g := buildSubjects(t, commits, map[int]string{0: "Merge branch 'main' into topic"}, 1)
	rows := g.Rows(0, len(commits))
	if !rows[0].Sync {
		t.Fatal("the back-merge should be a ring")
	}
	for i, r := range rows {
		if r.Width > 2 {
			t.Fatalf("row %d is %d lanes wide: a lane was opened down to main's commit", i, r.Width)
		}
	}
	if crossing(rows[0]) || crossing(rows[3]) {
		t.Fatalf("a line crosses the graph: row 0 %+v, row 3 %+v", rows[0], rows[3])
	}
	// Its parents are all still there.
	if rows[0].Parents != 2 {
		t.Fatalf("parents = %d", rows[0].Parents)
	}
	// A window from part way down agrees with the full layout.
	if w := g.Rows(2, 3); w[0].Col != rows[2].Col || w[1].Col != rows[3].Col || len(w[1].Up) != len(rows[3].Up) {
		t.Fatalf("window %+v differs from %+v", w, rows[2:])
	}
	// Main's lane reaches the commit, so nothing was laid out again.
	if n := fromNothing(commits, rows, 1); len(n) > 0 || g.Relaid() != 0 {
		t.Fatalf("rows %v start from nothing; laid out again %d times", n, g.Relaid())
	}
}

// #1202 still holds when main hasn't moved since it was taken in: the commit is main's tip,
// where main's own lane starts.
func TestBackMergeOfTheTrunkTipStaysARing(t *testing.T) {
	// 0: topic [1, 2], taking main in; 1: topic [3]; 2: main's tip [3]; 3: root.
	commits := [][]int{{1, 2}, {3}, {3}, {}}
	g := buildSubjects(t, commits, map[int]string{0: "Merge branch 'main' into topic"}, 2)
	rows := g.Rows(0, len(commits))
	if !rows[0].Sync || crossing(rows[0]) || g.Relaid() != 0 {
		t.Fatalf("the back-merge should be a ring with no line, laid out once: %+v, relaid %d", rows[0], g.Relaid())
	}
	if rows[2].Col != 0 {
		t.Fatalf("main's tip is in column %d", rows[2].Col)
	}
}

// #1225 case 2: a fork's main, pulled into a topic, reads as a back-merge, but no Trunk lane
// ever reaches what it took in. When that commit arrives the merge gets its line back, and
// the rows from it are laid out again.
func TestBackMergeNoTrunkLaneReachesJoinsBack(t *testing.T) {
	// 0: main's tip [4]; 1: the merge [2, 3]; 2: topic [4]; 3: the fork's commit [4]; 4: root.
	commits := [][]int{{4}, {2, 3}, {4}, {4}, {}}
	g := buildSubjects(t, commits, map[int]string{1: "Merge branch 'main' of https://example.com/fork/repo into topic"}, 0)
	rows := g.Rows(0, len(commits))
	if n := fromNothing(commits, rows, 0); len(n) > 0 {
		t.Fatalf("rows %v start from nothing: %+v", n, rows)
	}
	if rows[1].Sync {
		t.Fatal("the merge should be drawn as a plain merge now its line is back")
	}
	if !slices.ContainsFunc(rows[1].Down, func(s Seg) bool { return s.From == rows[1].Col && s.To == rows[3].Col }) {
		t.Fatalf("no line from the merge down to the fork's commit: %+v", rows[1].Down)
	}
	if g.Relaid() != 1 {
		t.Fatalf("laid out again %d times, want once", g.Relaid())
	}
	for start := range len(commits) {
		if w := g.Rows(start, 2); w[0].Col != rows[start].Col || !slices.Equal(w[0].Up, rows[start].Up) || !slices.Equal(w[0].Down, rows[start].Down) {
			t.Fatalf("row %d read from a window differs: %+v, want %+v", start, w[0], rows[start])
		}
	}
	// The lane the merge opened starts at the merge.
	if at, tip, ok := g.LaneStart(rows[3].Color); !ok || at != 1 || tip {
		t.Fatalf("LaneStart(%d) = %d, %v, %v; want the merge's row", rows[3].Color, at, tip, ok)
	}
}

// #1225 case 1, as the layout sees it: the Trunk is pinned but its tip is never listed, so
// its lane never starts. The merge gets its line back.
func TestBackMergeOfAnUnlistedTrunkJoinsBack(t *testing.T) {
	// 0: topic's tip [1]; 1: the merge [2, 3]; 2: topic [4]; 3: an old main commit [4]; 4.
	commits := [][]int{{1}, {2, 3}, {4}, {4}, {}}
	g := buildSubjects(t, commits, map[int]string{1: "Merge branch 'main' into topic"}, 99)
	rows := g.Rows(0, len(commits))
	if n := fromNothing(commits, rows); len(n) > 0 || rows[1].Sync {
		t.Fatalf("rows %v start from nothing, merge %+v", n, rows[1])
	}
}

// #1225 case 4: main was fast-forwarded onto a branch that had taken main in, so the
// back-merge sits on main's own lane. That lane goes on down the branch, and nothing would
// reach the main commit taken in: the merge keeps its line from the start.
func TestBackMergeOnATrunkLaneKeepsItsLine(t *testing.T) {
	// 0: main's tip, the merge [1, 2]; 1: topic [3]; 2: main before it moved [3]; 3: root.
	commits := [][]int{{1, 2}, {3}, {3}, {}}
	g := buildSubjects(t, commits, map[int]string{0: "Merge branch 'main' into topic"}, 0)
	rows := g.Rows(0, len(commits))
	if rows[0].Col != 0 || rows[0].Sync || !crossing(rows[0]) {
		t.Fatalf("the merge should be a plain one on main's lane, with its line: %+v", rows[0])
	}
	if n := fromNothing(commits, rows, 0); len(n) > 0 || g.Relaid() != 0 {
		t.Fatalf("rows %v start from nothing; laid out again %d times", n, g.Relaid())
	}
}

// Every merge of a random history reads as a back-merge, with main pinned: none of what they
// take in starts a lane from nothing, and the layout, joins and all, is the one a fresh pass
// gives when the merges that got their lines back read as plain merges from the start.
func TestBackMergesNeverLeaveALaneFromNothing(t *testing.T) {
	for seed := uint64(1); seed <= 6; seed++ {
		commits := randomDAG(1500, seed)
		back := map[int]string{}
		for i, ps := range commits {
			if len(ps) > 1 && (seed%2 == 0 || i%3 != 0) {
				back[i] = "Merge branch 'main' into topic"
			}
		}
		const pin = 7
		g := buildSubjects(t, commits, back, pin)
		rows := g.Rows(0, g.Len())
		if n := fromNothing(commits, rows, pin); len(n) > 0 {
			t.Fatalf("seed %d: rows %v start from nothing", seed, n)
		}
		if g.Relaid() == 0 {
			t.Fatalf("seed %d: nothing joined back; the history doesn't test it", seed)
		}
		// The back-merges still read as such keep their subjects; the rest are plain merges.
		kept := map[int]string{}
		for i, s := range back {
			if _, still := g.cfg.merges[int32(i)]; still {
				kept[i] = s
			}
		}
		fresh := buildSubjects(t, commits, kept, pin)
		if fresh.Relaid() != 0 {
			t.Fatalf("seed %d: a fresh pass with the joins made still joined back", seed)
		}
		for i, r := range fresh.Rows(0, fresh.Len()) {
			if w := rows[i]; w.Col != r.Col || w.Color != r.Color || w.Sync != r.Sync || !slices.Equal(w.Up, r.Up) || !slices.Equal(w.Down, r.Down) {
				t.Fatalf("seed %d row %d: %+v, a fresh pass gives %+v", seed, i, w, r)
			}
		}
		for _, start := range []int{0, 1, 127, 128, 129, 700, 1490} {
			for i, r := range g.Rows(start, 20) {
				if w := rows[start+i]; r.Col != w.Col || r.Color != w.Color || !slices.Equal(r.Up, w.Up) || !slices.Equal(r.Down, w.Down) {
					t.Fatalf("seed %d: row %d differs when read from window at %d", seed, start+i, start)
				}
			}
		}
		for i, r := range rows {
			if at, _, ok := g.LaneStart(r.Color); !ok || at > i {
				t.Fatalf("seed %d row %d: its lane starts at %d (%v)", seed, i, at, ok)
			}
		}
	}
}

// A branch that merges a commit a Trunk lane waits for is a ring whatever its subject says.
func TestMergeOfAWaitedTrunkCommitIsARing(t *testing.T) {
	// 0: main's tip [2]; 1: topic merges main's 2, parents [3, 2]; 2: main [4]; 3: topic [4]; 4.
	commits := [][]int{{2}, {3, 2}, {4}, {4}, {}}
	g := buildSubjects(t, commits, map[int]string{1: "Sync with upstream"}, 0)
	rows := g.Rows(0, len(commits))
	if !rows[1].Sync {
		t.Fatal("the merge of main's commit should be a ring")
	}
	if crossing(rows[1]) {
		t.Fatalf("a line runs from the merge across to main: %+v", rows[1].Down)
	}
}

// A pull whose remote side has commits of its own keeps the line to their lane, and is a ring.
func TestPullKeepsItsOwnLane(t *testing.T) {
	// 0: main pulls, parents [1, 2]; 1: main [3]; 2: the remote's commit [3]; 3: root.
	commits := [][]int{{1, 2}, {3}, {3}, {}}
	g := buildSubjects(t, commits, map[int]string{0: "Merge branch 'main' of github.com:acme/harbor"})
	rows := g.Rows(0, len(commits))
	if !rows[0].Sync {
		t.Fatal("the pull should be a ring")
	}
	if !crossing(rows[0]) {
		t.Fatalf("the pull's line to its remote side's lane went missing: %+v", rows[0].Down)
	}
}

// A topic merged into main is the real thing, and keeps its line.
func TestMergeIntoTrunkKeepsItsLine(t *testing.T) {
	// 0: main merges topic, parents [1, 2]; 1: main [3]; 2: topic [3]; 3: root.
	commits := [][]int{{1, 2}, {3}, {3}, {}}
	g := buildSubjects(t, commits, map[int]string{0: "Merge branch 'topic' into main"}, 0)
	rows := g.Rows(0, len(commits))
	if rows[0].Sync || !crossing(rows[0]) {
		t.Fatalf("a merge into main should keep its line and not be a ring: %+v", rows[0])
	}
}
