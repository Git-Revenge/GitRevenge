package session

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/gittest"
	"github.com/git-revenge/gitrevenge/internal/graph"
)

// #1225: focused on a branch, only what the branch reaches is listed. Main, moved on since
// the branch took it in, isn't: no column is held for it, and the branch's merge of main
// keeps its line down to the commit it took in. A branch that does reach main's tip still has
// main held at the left.
func TestFocusPinsOnlyTheTrunkItReaches(t *testing.T) {
	m, _ := newManager(t)
	fx := gittest.New(t)
	fx.Commit("c1")
	fx.Branch("topic")
	fx.Commit("t1")
	fx.Checkout("main")
	m2 := fx.Commit("m2")
	fx.Checkout("topic")
	if err := fx.Merge("main"); err != nil {
		t.Fatal(err)
	}
	merge := fx.Head()
	fx.Commit("t2")
	fx.Checkout("main")
	m3 := fx.Commit("m3")
	fx.Branch("ahead")
	a1 := fx.Commit("a1")
	r, err := m.Open(context.Background(), fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	waitGraph(t, r, 7)
	row := func(g *graph.Graph, id string) graph.Row {
		t.Helper()
		i, ok := g.RowOf(id)
		if !ok {
			t.Fatalf("%s isn't in the graph", id[:7])
		}
		return g.Rows(i, 1)[0]
	}

	r.SetFocus(Focus{Branch: "topic"})
	waitGraph(t, r, 5)
	g, _ := r.Graph()
	if top := g.Rows(0, 1)[0]; top.Col != 0 {
		t.Errorf("topic's tip is in column %d: a column is held for a Trunk that isn't there", top.Col)
	}
	mr, mc := row(g, merge), row(g, m2)
	if mr.Sync || !slices.ContainsFunc(mr.Down, func(s graph.Seg) bool { return s.From != s.To && s.To == mc.Col }) {
		t.Errorf("the merge of main should keep its line down to what it took in: %+v", mr)
	}
	if !slices.ContainsFunc(mc.Up, func(s graph.Seg) bool { return s.To == mc.Col }) || g.Relaid() != 0 {
		t.Errorf("main's commit starts from nothing, or rows were laid out twice (%d): %+v", g.Relaid(), mc)
	}

	r.SetFocus(Focus{Branch: "ahead"})
	waitGraph(t, r, 4)
	g, _ = r.Graph()
	if a, tip := row(g, a1), row(g, m3); tip.Col != 0 || a.Col == 0 {
		t.Errorf("main's tip is in column %d and the branch above it in %d: main should be held at the left", tip.Col, a.Col)
	}
}

// #1225: a fork's main pulled into a topic reads as a back-merge, but main's lane never
// reaches what it took in. The merge gets its line back when that commit is read, and the
// view hears the rows it has were laid out again before the reader stops: a reader paused
// ahead of the view says nothing more until someone scrolls.
func TestJoinedBackMergeTellsTheView(t *testing.T) {
	m, _ := newManager(t)
	m.readAhead = 4
	var log progressLog
	m.OnGraph(log.add)
	fx := gittest.New(t)
	fx.Commit("c1")
	fx.Branch("fork")
	fx.Commit("f1")
	fx.Checkout("main")
	fx.Branch("topic")
	fx.Commit("t1")
	fx.Git("merge", "--no-ff", "-m", "Merge branch 'main' of https://example.com/fork/repo into topic", "fork")
	fx.Rewind(-time.Minute) // a minute on, as a commit moves the clock
	merge := fx.Head()
	fx.Git("branch", "-D", "fork")
	fx.Checkout("main")
	fx.Commit("m2")
	r, err := m.Open(context.Background(), fx.Dir)
	if err != nil {
		t.Fatal(err)
	}

	// Rows: m2, the merge, t1, f1, c1. Reading f1 joins it back, and the reader pauses there.
	log.waitFor(t, "rows laid out again", func(p GraphProgress) bool { return p.Relaid && !p.Done })
	g, _ := r.Graph()
	i, _ := g.RowOf(merge)
	if mr := g.Rows(i, 1)[0]; mr.Sync || !crossing(mr) {
		t.Fatalf("the merge should be a plain one with its line: %+v", mr)
	}
	r.DemandRows(10)
	log.waitFor(t, "done", func(p GraphProgress) bool { return p.Done && p.Rows == 5 })
}

// crossing reports a line in a row that changes column.
func crossing(r graph.Row) bool {
	return slices.ContainsFunc(append(slices.Clone(r.Up), r.Down...), func(s graph.Seg) bool { return s.From != s.To })
}
