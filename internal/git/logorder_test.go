package git

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"
)

// wc is a commit for the window: an id and its parents.
func wc(id string, parents ...string) LogCommit { return LogCommit{ID: id, Parents: parents} }

// throughWindow passes commits, in the order given, through a window holding size back, and
// returns their ids in the order it passes them on.
func throughWindow(t *testing.T, size int, commits ...LogCommit) []string {
	t.Helper()
	var out []string
	w := newWindow(size, func(c LogCommit) error {
		out = append(out, c.ID)
		return nil
	})
	for _, c := range commits {
		if err := w.add(c); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.flush(); err != nil {
		t.Fatal(err)
	}
	return out
}

// #1190: a commit listed after its parent goes before it, if it comes while the parent is
// held. One that comes later goes through as it is, for the graph to refuse.
func TestWindowPutsALateChildBeforeItsParent(t *testing.T) {
	listed := []LogCommit{wc("d", "p"), wc("p", "x"), wc("x", "b"), wc("b"), wc("c", "p")}
	for size, want := range map[int][]string{
		10: {"d", "c", "p", "x", "b"},
		3:  {"d", "c", "p", "x", "b"},
		// p goes once two more have come, before c.
		2: {"d", "p", "x", "b", "c"},
		1: {"d", "p", "x", "b", "c"},
	} {
		if got := throughWindow(t, size, listed...); !slices.Equal(got, want) {
			t.Errorf("holding %d back: %v, want %v", size, got, want)
		}
	}
}

// h comes after its parent g, and k, h's child, came before h, as children do. Putting h
// before g puts k before both.
func TestWindowKeepsAChildListedFirstBeforeAParentItMoves(t *testing.T) {
	got := throughWindow(t, 2, wc("g"), wc("k", "h"), wc("h", "g"))
	if want := []string{"k", "h", "g"}; !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// A merge listed after one of its parents goes before both.
func TestWindowPutsALateMergeFirst(t *testing.T) {
	got := throughWindow(t, 10, wc("a", "r"), wc("m", "a", "b"), wc("b", "r"), wc("r"))
	if want := []string{"m", "a", "b", "r"}; !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// A history already in order comes through as it was, past where the window drops what it
// has passed on.
func TestWindowLeavesAnOrderedHistoryAlone(t *testing.T) {
	var listed []LogCommit
	var want []string
	for i := range 5000 {
		id := fmt.Sprint(i)
		listed = append(listed, wc(id, fmt.Sprint(i+1)))
		want = append(want, id)
	}
	if got := throughWindow(t, 10, listed...); !slices.Equal(got, want) {
		t.Fatalf("the order changed: %d commits came through, beginning %v", len(got), got[:min(5, len(got))])
	}
}

// #1190: a listing that passes nothing on within the wait is stopped and called slow. Nothing
// it lists after that is passed on.
func TestUnlessSlowGivesUpOnASlowListing(t *testing.T) {
	var passed []string
	keep := func(c LogCommit) error {
		passed = append(passed, c.ID)
		return nil
	}
	for _, late := range []bool{false, true} {
		slow, err := unlessSlow(context.Background(), 10*time.Millisecond, func(ctx context.Context, pass func(LogCommit) error) error {
			<-ctx.Done()
			if late {
				return pass(wc("late"))
			}
			return ctx.Err()
		}, keep)
		if !slow || err != nil {
			t.Fatalf("listing late %v: slow %v, %v; want slow", late, slow, err)
		}
	}
	if len(passed) != 0 {
		t.Fatalf("passed on %v from a listing given up on", passed)
	}
}

// A listing that starts in time isn't slow, nor one that ends with nothing in it, nor one
// stopped from outside.
func TestUnlessSlowKeepsAListingThatStarts(t *testing.T) {
	var passed []string
	keep := func(c LogCommit) error {
		passed = append(passed, c.ID)
		return nil
	}
	slow, err := unlessSlow(context.Background(), time.Hour, func(_ context.Context, pass func(LogCommit) error) error {
		for _, id := range []string{"a", "b", "c"} {
			if err := pass(wc(id)); err != nil {
				return err
			}
		}
		return nil
	}, keep)
	if slow || err != nil || !slices.Equal(passed, []string{"a", "b", "c"}) {
		t.Fatalf("slow %v, %v, passed on %v; want all three passed on", slow, err, passed)
	}
	empty := func(context.Context, func(LogCommit) error) error { return nil }
	if slow, err := unlessSlow(context.Background(), time.Hour, empty, keep); slow || err != nil {
		t.Fatalf("an empty listing: slow %v, %v", slow, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	waits := func(ctx context.Context, _ func(LogCommit) error) error {
		<-ctx.Done()
		return ctx.Err()
	}
	if slow, err := unlessSlow(ctx, time.Hour, waits, keep); slow || !errors.Is(err, context.Canceled) {
		t.Fatalf("stopped from outside: slow %v, %v", slow, err)
	}
}

// What fn returns stops the window and comes back from add, or from flush.
func TestWindowStopsAtAnError(t *testing.T) {
	stop := errors.New("stop")
	var seen []string
	w := newWindow(1, func(c LogCommit) error {
		seen = append(seen, c.ID)
		return stop
	})
	if err := w.add(wc("a", "b")); err != nil {
		t.Fatalf("add held a and returned %v", err)
	}
	if err := w.add(wc("b")); !errors.Is(err, stop) {
		t.Fatalf("add = %v, want fn's error", err)
	}
	if !slices.Equal(seen, []string{"a"}) {
		t.Fatalf("passed on %v, want a only", seen)
	}
}
