package graph

import (
	"fmt"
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
