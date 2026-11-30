package git

import (
	"context"
	"errors"
	"sync/atomic"
	"time"
)

// errSlow stops a listing Log has given up waiting for.
var errSlow = errors.New("gave up waiting for git's date order")

// unlessSlow runs list, passing on to fn what it lists, unless it lists nothing within after.
// Then it stops list and says the listing was slow, having passed nothing on: Log asks for
// the history another way (#1190).
func unlessSlow(ctx context.Context, after time.Duration, list func(context.Context, func(LogCommit) error) error, fn func(LogCommit) error) (slow bool, err error) {
	listing, stop := context.WithCancel(ctx)
	defer stop()
	// 0 is waiting for the first commit, 1 passing commits on, 2 given up.
	var state atomic.Int32
	timer := time.AfterFunc(after, func() {
		if state.CompareAndSwap(0, 2) {
			stop()
		}
	})
	defer timer.Stop()
	err = list(listing, func(c LogCommit) error {
		if state.Load() != 1 && !state.CompareAndSwap(0, 1) {
			return errSlow
		}
		return fn(c)
	})
	// A listing that ended before the wait did, even with nothing in it, wasn't slow, and one
	// stopped from outside isn't either.
	if state.CompareAndSwap(0, 1) || state.Load() != 2 || ctx.Err() != nil {
		return false, err
	}
	return true, nil
}

// window puts in order a history git lists by date alone, as Log does under a path when git's
// ordered walk is slow to start (#1190). The graph needs every commit before its parents.
// By date alone, a commit can come after one of its parents: one dated the same second as its
// parent, or before it by a clock that was wrong. On the Linux kernel that happened in every
// folder looked at, 403 times in six, and never more than 801 commits after the parent.
//
// So the window holds the latest commits back, size of them, and passes each on once size more
// have come, after any commit held that names it as a parent. A commit that comes later still,
// its parent passed on, goes through as it is, and the graph refuses it (graph.ErrOutOfOrder).
type window struct {
	size int
	fn   func(LogCommit) error
	// queue holds the commits in the order git listed them. queue[start:] is what's still held,
	// among commits passed on early to make way for a parent.
	queue []*heldCommit
	start int
	// waiting is how many commits are held.
	waiting int
	// held finds a held commit by id.
	held map[string]*heldCommit
	// early holds, by a parent not listed yet, the commits that name it: a parent usually
	// comes after its children.
	early map[string][]*heldCommit
}

type heldCommit struct {
	c LogCommit
	// children are the commits that name this one as a parent, as far as the window has seen,
	// in the order they came.
	children []*heldCommit
	passed   bool
}

func newWindow(size int, fn func(LogCommit) error) *window {
	return &window{size: size, fn: fn, held: map[string]*heldCommit{}, early: map[string][]*heldCommit{}}
}

// add takes the next commit git lists, and passes on the ones held long enough.
func (w *window) add(c LogCommit) error {
	h := &heldCommit{c: c, children: w.early[c.ID]}
	delete(w.early, c.ID)
	for _, p := range c.Parents {
		if parent, ok := w.held[p]; ok {
			// Listed after its parent: it goes first.
			parent.children = append(parent.children, h)
		} else {
			w.early[p] = append(w.early[p], h)
		}
	}
	w.held[c.ID] = h
	w.queue = append(w.queue, h)
	w.waiting++
	for w.waiting > w.size {
		if err := w.passOldest(); err != nil {
			return err
		}
	}
	return nil
}

// flush passes on everything still held, once git has listed the last commit.
func (w *window) flush() error {
	for w.waiting > 0 {
		if err := w.passOldest(); err != nil {
			return err
		}
	}
	return nil
}

// passOldest passes on the commit held longest.
func (w *window) passOldest() error {
	for w.queue[w.start].passed {
		w.queue[w.start] = nil
		w.start++
	}
	h := w.queue[w.start]
	w.queue[w.start] = nil
	w.start++
	if w.start >= 1024 && w.start*2 >= len(w.queue) {
		n := copy(w.queue, w.queue[w.start:])
		clear(w.queue[n:])
		w.queue = w.queue[:n]
		w.start = 0
	}
	return w.pass(h)
}

// pass passes h on, after the commits held that name it as a parent, and theirs before them.
// A commit it passes early, out of the order git listed it in, waits no longer: it has to come
// first.
func (w *window) pass(h *heldCommit) error {
	for _, child := range h.children {
		if !child.passed {
			if err := w.pass(child); err != nil {
				return err
			}
		}
	}
	c := h.c
	h.passed = true
	// What else still points at h, a parent's list of early children, has no use for the rest.
	h.c, h.children = LogCommit{}, nil
	w.waiting--
	delete(w.held, c.ID)
	return w.fn(c)
}
