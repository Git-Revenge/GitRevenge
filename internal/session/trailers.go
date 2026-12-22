package session

import (
	"context"
	"errors"
	"log"
	"sync"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/trailerindex"
)

// trailerRetries are the pauses before a read that failed is tried again. What fails one is
// mostly gone in a moment, such as git's config being replaced just as git read it, which
// Windows refuses. A read that still fails after these waits for a branch or a tag to move.
var trailerRetries = []time.Duration{time.Second, 5 * time.Second, 30 * time.Second}

// trailerReader keeps an open repository's trailer index up to date, in the background.
//
// It reads once the graph has loaded as far as it will for now, so the first screen of
// commits isn't kept waiting by a walk of the whole history, and again whenever a branch
// or a tag has moved since. The index knows what it has read, so a look that finds nothing
// new costs two short git commands.
type trailerReader struct {
	index *trailerindex.Index
	src   trailerindex.Source
	// name is the repository, for the log.
	name   string
	report func(trailerindex.Status)

	mu sync.Mutex
	// stale is true until a read has finished since the refs last moved.
	stale   bool
	running bool
	closed  bool
	cancel  context.CancelFunc
	wg      sync.WaitGroup
	// failed is why the last read failed, nil once one has finished.
	failed error
	// tries counts the retries since a read finished or the refs moved, and again is the
	// next one, waiting.
	tries int
	again *time.Timer
}

func newTrailerReader(index *trailerindex.Index, src trailerindex.Source, name string, report func(trailerindex.Status)) *trailerReader {
	return &trailerReader{index: index, src: src, name: name, report: report, stale: true}
}

// refsMoved says a branch or a tag changed, so there may be commits that haven't been read.
func (t *trailerReader) refsMoved() {
	t.mu.Lock()
	t.stale, t.tries = true, 0
	t.mu.Unlock()
}

// err is why the last read failed, or nil.
func (t *trailerReader) err() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.failed
}

// kick starts a read, unless one is running or nothing has moved since the last one.
func (t *trailerReader) kick() {
	t.mu.Lock()
	if t.closed || t.running || !t.stale {
		t.mu.Unlock()
		return
	}
	t.running, t.stale = true, false
	if t.again != nil {
		t.again.Stop()
		t.again = nil
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.cancel = cancel
	t.wg.Add(1)
	t.mu.Unlock()
	go func() {
		defer t.wg.Done()
		// Commit messages only: in a partial clone nothing is downloaded behind it (#1010).
		err := t.index.Read(git.NoDownloads(ctx), t.src, t.report)
		cancel()
		t.mu.Lock()
		t.running, t.cancel = false, nil
		// A read that was overtaken, by a fetch that landed while it ran, looks again now. One
		// that failed is tried again after a pause, or sooner if the graph settles first.
		overtaken := err == nil && t.stale
		t.failed = err
		if err == nil {
			t.tries = 0
		} else if t.stale = true; !t.closed && !errors.Is(err, context.Canceled) {
			log.Printf("reading the trailers of %s: %v", t.name, err)
			if t.tries < len(trailerRetries) {
				t.again = time.AfterFunc(trailerRetries[t.tries], t.kick)
				t.tries++
			}
		}
		t.mu.Unlock()
		if overtaken {
			t.kick()
		}
	}()
}

// close stops a read that's under way, which keeps its place, and lets go of the index.
func (t *trailerReader) close() {
	t.mu.Lock()
	t.closed = true
	if t.again != nil {
		t.again.Stop()
	}
	if t.cancel != nil {
		t.cancel()
	}
	t.mu.Unlock()
	t.wg.Wait()
	t.index.Close()
}
