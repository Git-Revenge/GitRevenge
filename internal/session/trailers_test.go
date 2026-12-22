package session

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/trailerindex"
)

// failingSource is an empty history whose first reads fail.
type failingSource struct {
	fails int32
	reads atomic.Int32
}

func (s *failingSource) HistoryTips(context.Context) ([]string, error) {
	if s.reads.Add(1) <= s.fails {
		return nil, errors.New("unable to access '.git/config': Permission denied")
	}
	return nil, nil
}
func (s *failingSource) MissingObjects(context.Context, []string) ([]string, error) { return nil, nil }
func (s *failingSource) CountMessages(context.Context, git.MessageRange) (int, error) {
	return 0, nil
}
func (s *failingSource) CommitMessages(context.Context, git.MessageRange, func(id, message string) error) error {
	return nil
}

// A read that fails is tried again on its own (#1361): on Windows, git can't read its config
// in the instant another git replaces it, and nothing else may ever start another read.
func TestTrailerReadIsTriedAgain(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := &failingSource{fails: 2}
		r := newTrailerReader(trailerindex.New(), src, "repo", nil)
		defer r.close()
		r.kick()
		synctest.Wait()
		if r.err() == nil || r.index.Status().Done || src.reads.Load() != 1 {
			t.Fatalf("after one read: err %v, %+v, %d reads", r.err(), r.index.Status(), src.reads.Load())
		}
		time.Sleep(time.Second)
		synctest.Wait()
		if r.err() == nil || src.reads.Load() != 2 {
			t.Fatalf("after a second: err %v, %d reads", r.err(), src.reads.Load())
		}
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if r.err() != nil || !r.index.Status().Done {
			t.Fatalf("after the third read: err %v, %+v", r.err(), r.index.Status())
		}
		time.Sleep(time.Hour)
		if n := src.reads.Load(); n != 3 {
			t.Fatalf("%d reads, want no more once one finished", n)
		}
	})
}

// One that keeps failing is left until a branch or a tag moves, and closing drops a retry.
func TestTrailerReadGivesUp(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		src := &failingSource{fails: 1000}
		r := newTrailerReader(trailerindex.New(), src, "repo", nil)
		r.kick()
		time.Sleep(time.Hour)
		synctest.Wait()
		if n := src.reads.Load(); n != 4 {
			t.Fatalf("%d reads, want the first and three more", n)
		}
		r.refsMoved()
		r.kick()
		synctest.Wait()
		r.close()
		time.Sleep(time.Hour)
		if n := src.reads.Load(); n != 5 {
			t.Fatalf("%d reads, want one after the refs moved and none once closed", n)
		}
	})
}
