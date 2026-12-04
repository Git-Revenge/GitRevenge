package session

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/git-revenge/gitrevenge/internal/branchkind"
	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/graph"
)

// DefaultReadAhead is how many rows the loader reads past the furthest row the UI has
// asked for before it pauses. Memory then grows with how far someone has scrolled, not
// with the size of the repository.
const DefaultReadAhead = 30000

// firstScreen is how many rows a load under a new focus or filter reads before it takes the
// old graph's place. It's more than the tallest window shows, and the rest streams in after.
const firstScreen = 100

// GraphProgress reports loading progress for a repository's commit graph.
type GraphProgress struct {
	Rows int
	Done bool
	// Paused means the reader stopped ahead of the viewport; scrolling further, jumping to
	// a commit or searching reads on.
	Paused bool
	// Estimate is about how many rows the whole history has (from git rev-list --count),
	// or 0 until it's known. Once Done, it equals Rows.
	Estimate int
	// Reset means a reloaded graph replaced the displayed one, so cached rows are stale.
	Reset bool
	// Relaid means rows already read were laid out again, as a back-merge got its line back
	// (#1225): the rows are the same commits, but their lanes may have moved.
	Relaid bool
	// RefsReady is set on the update sent when refs finish loading during a first load,
	// so the UI can re-fetch rows to pick up their labels.
	RefsReady bool
	// Late is news that arrived beside a load under a path focus: the labels, the whole
	// history's count, a rename. The rest of the update says nothing new; the UI reads
	// those again and leaves the rows' state as it was.
	Late bool
	Err  error
}

// graphLoader owns a repository's commit graph and reloads it on demand. It streams
// `git log` into the graph and pauses the reader once it is ahead of what the UI needs;
// blocking the reader blocks git on its output pipe, so nothing more is read or parsed.
type graphLoader struct {
	repo       *git.Repo
	onProgress func(GraphProgress)
	ahead      int
	// firstScreen is firstScreen; tests set it lower.
	firstScreen int
	// rules returns the repository's current branch rules (hide patterns, kinds); nil means
	// the defaults.
	rules func() branchkind.Rules
	// stackOverrides returns the repository's stack parent overrides; nil skips stacks.
	stackOverrides func() map[string]string
	// onReload, if set, is called as each load of the graph starts: whatever else is kept
	// about the history may be behind too.
	onReload func()

	mu sync.Mutex
	// started is set once a first load has been asked for. A tab restored at launch isn't
	// loaded until it's shown or its turn comes to warm up (see Manager.warm).
	started bool
	// sig is where the refs stood just before the latest load read them (git.RefsState), or
	// "" while that isn't known; sigReady is closed once it is. See refresh.
	sig      string
	sigReady chan struct{}
	// mailmap is how the mailmap stood just before the latest load, as sig is for refs: a
	// row's author is the name the mailmap gave it when it was read.
	mailmap git.MailmapState
	// stopped is set by stop: the repository is closing, and nothing loads after that.
	stopped bool
	// showHidden puts hidden branches back in the graph, for this session only.
	showHidden bool
	// focus narrows the graph to one branch or stack, for this session only.
	focus Focus
	// filter narrows it to the commits a smart filter keeps, for this session only, and
	// looked is how many commits the load under it has looked through.
	filter *Filter
	looked int
	// times are the author times of every commit the last finished load under a filter
	// looked through, sorted: what a day held before the filter took commits out of it.
	times []int64
	// total is how many commits the history being loaded has, filter aside; 0 until counted.
	total int
	// outOf is how many commits the history has without a path focus, counted only under one
	// (#1060): the chip says 265 of 1,410. 0 until counted, or with no path focus.
	outOf int
	// pathLabels holds, under a path focus, the labels of branches whose tips changed nothing
	// there, by the commit where their history last did (#1061); nil until found.
	pathLabels map[string][]git.Ref
	// renamedFrom is, under a focus on a file, what the file was called before the oldest
	// commit here that touched it, when that commit renamed it (#1062); "" otherwise.
	renamedFrom string
	current     *graph.Graph
	// outdated says current no longer shows what's asked for, because the focus or a filter
	// changed. A load takes its place once it fills a first screen, not at the read-ahead
	// pause. Under a path, rows come slowly, and 30,000 of them took seconds while the old
	// graph stayed up (#1076).
	outdated bool
	// dateOrder keeps loads under the path focus to git's date order (git.LogOptions). By date
	// alone, which git.Log may ask for under a path, a commit came after one of its parents
	// further back than Log puts right, and the graph refused it (#1190). A new focus clears it.
	dateOrder bool
	// narrowed says current was loaded under a filter: it holds only what the filter keeps.
	// filter is what the next load will be under, which isn't always what's shown.
	narrowed bool
	refs     *RefIndex
	loading  bool
	paused   bool
	estimate int
	// want is the furthest row the UI has asked for.
	want int
	// unbounded counts callers that need the reader to keep going (finding a commit,
	// searching), so it doesn't pause while they wait.
	unbounded int
	// wake nudges a paused reader to check whether it may go on.
	wake chan struct{}
	// changed is closed and replaced whenever the graph advances, waking waiters.
	changed chan struct{}
	cancel  context.CancelFunc
	// cancelAfter ends what a load starts that may outlast it: the labels and the whole
	// history's count under a path focus. The next reload or stop calls it; the load's own
	// cancel is gone once it has ended.
	cancelAfter context.CancelFunc
	// wg tracks load goroutines so stop can wait for their git processes to exit.
	wg sync.WaitGroup
}

func newGraphLoader(repo *git.Repo, ahead int, onProgress func(GraphProgress)) *graphLoader {
	ready := make(chan struct{})
	close(ready)
	return &graphLoader{
		repo:        repo,
		onProgress:  onProgress,
		ahead:       ahead,
		firstScreen: firstScreen,
		wake:        make(chan struct{}, 1),
		changed:     make(chan struct{}),
		sigReady:    ready,
	}
}

// RefIndex holds a repository's refs, indexed by the commit they point at.
type RefIndex struct {
	All      []git.Ref
	ByCommit map[string][]git.Ref
}

func newRefIndex(refs []git.Ref) *RefIndex {
	idx := &RefIndex{All: refs, ByCommit: make(map[string][]git.Ref, len(refs))}
	for _, r := range refs {
		idx.ByCommit[r.Commit] = append(idx.ByCommit[r.Commit], r)
	}
	return idx
}

// Focus narrows the graph to one branch, or to the whole stack it's in: the opposite of hiding
// a branch. As with hiding, the name has no remote, so its remote-tracking copies come too. The
// zero Focus is no focus.
//
// Path narrows it to the commits that changed something under a folder or file (#1059), as
// git log -- <path> does: each joined to its nearest such ancestor, so the lanes still show
// where work branched off and came back. It stacks with a branch: that branch's history,
// under the path.
type Focus struct {
	Branch string `json:"branch"`
	Stack  bool   `json:"stack"`
	Path   string `json:"path"`
}

// annotate sets each branch's kind and whether the rules hide it. Unless they're being
// shown, hidden branches stay in All (the sidebar counts them) but get no label in the
// graph. A focused branch (focused holds full ref names) always gets its label.
func (idx *RefIndex) annotate(rules branchkind.Rules, remotes []string, show bool, focused map[string]bool) {
	idx.ByCommit = make(map[string][]git.Ref, len(idx.All))
	for i, r := range idx.All {
		name := r.Short
		switch r.Kind {
		case git.RemoteBranch:
			name = branchkind.Strip(r.Short, remotes)
			idx.All[i].Hidden = rules.Hidden(name) || rules.RemoteHidden(strings.TrimSuffix(r.Short, "/"+name))
			idx.All[i].BranchKind = string(rules.Kind(name))
			idx.All[i].KindPrefix = rules.Prefix(name)
		case git.LocalBranch:
			idx.All[i].Hidden = rules.Hidden(name)
			idx.All[i].BranchKind = string(rules.Kind(name))
			idx.All[i].KindPrefix = rules.Prefix(name)
		}
		idx.All[i].Focused = focused[r.Name]
		if !idx.All[i].Hidden || show || idx.All[i].Focused {
			idx.ByCommit[r.Commit] = append(idx.ByCommit[r.Commit], idx.All[i])
		}
	}
}

// SetShowHidden shows or hides the hidden branches again, and reloads the graph.
func (l *graphLoader) SetShowHidden(show bool) {
	l.mu.Lock()
	changed := l.showHidden != show
	l.showHidden = show
	l.mu.Unlock()
	if changed {
		l.reload()
	}
}

// ShowingHidden reports whether hidden branches are being shown.
func (l *graphLoader) ShowingHidden() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.showHidden
}

// SetFocus narrows the graph to focus, replacing any focus it had, and reloads it.
func (l *graphLoader) SetFocus(focus Focus) {
	l.mu.Lock()
	changed := l.focus != focus
	l.focus = focus
	l.outdated = l.outdated || changed
	l.dateOrder = l.dateOrder && !changed
	l.mu.Unlock()
	if changed {
		l.reload()
	}
}

// Focus returns what the graph is focused on.
func (l *graphLoader) Focus() Focus {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.focus
}

// Filter narrows the graph to some of its commits: the ones a smart filter keeps.
//
// The commits that stay are no longer neighbours, so the graph doesn't pretend they are:
// they're strung on one lane, newest first, each shown as the child of the next. Everything
// else that narrows the graph still does: a filter shows what passes it and the focus and
// the hidden branches too.
type Filter struct {
	// Keep holds the ids of the commits that stay.
	Keep map[string]struct{}
	// Sig tells one filter from another, so setting the same one again reloads nothing.
	Sig string
	// Until, when set, is the commit the walk ends at: a history search running under the
	// filter (#995) has looked at nothing older yet, so a reload needn't walk past it to find
	// nothing more. A load that ends there doesn't count the history it didn't reach. One that
	// never meets the commit walks to the end, as without it.
	Until string
}

// errUntil ends a load's walk at its filter's Until commit.
var errUntil = errors.New("reached the filter's end")

// SetFilter narrows the graph to what filter keeps, or with nil shows everything again, and
// reloads it if that's a change.
func (l *graphLoader) SetFilter(filter *Filter) {
	l.mu.Lock()
	was, now := "", ""
	if l.filter != nil {
		was = l.filter.Sig
	}
	if filter != nil {
		now = filter.Sig
	}
	changed := was != now || (l.filter == nil) != (filter == nil)
	l.filter = filter
	// A history search's filter, which ends at its Until, is the same view growing as the
	// search finds more (#995). It swaps in as a refresh does, so each step doesn't reset
	// the graph twice.
	l.outdated = l.outdated || (changed && (filter == nil || filter.Until == ""))
	started := l.started
	l.mu.Unlock()
	if changed && started {
		l.reload()
	}
}

// Authored says how many commits of the history under the filter were authored in each of
// some spans of time, each a start and an end in Unix seconds, the end not included: what a
// day held before the filter took commits out of it. ok is false with no filter, or while
// the history is still being looked through.
func (l *graphLoader) Authored(spans [][2]int64) (counts []int, ok bool) {
	l.mu.Lock()
	times := l.times
	on := l.filter != nil
	l.mu.Unlock()
	if !on || times == nil {
		return nil, false
	}
	counts = make([]int, len(spans))
	for i, span := range spans {
		from, _ := slices.BinarySearch(times, span[0])
		to, _ := slices.BinarySearch(times, span[1])
		counts[i] = max(0, to-from)
	}
	return counts, true
}

// Filtered reports whether a filter is narrowing the graph, how many commits the load
// under it has looked through so far, kept or passed over, and how many the history has
// in all (0 until that's counted).
// maxLabelReads is how many branches labelPath asks git about at once.
const maxLabelReads = 8

// labelAfterRows is how many rows a path focus shows before labelPath starts asking about
// branches: more than a screen.
const labelAfterRows = 150

// labelPath finds, for each branch shown, the newest commit in its history that touched path
// and how far its tip is past it, so a branch whose tip changed nothing there is labelled
// where its history last did (#1061). It runs beside the load, one git rev-list for each
// branch, and the rows never wait for it: the labels arrive with a progress update.
func (l *graphLoader) labelPath(ctx context.Context, g *graph.Graph, idx *RefIndex, path string) {
	defer l.wg.Done()
	// The rows go first. On the Linux kernel with 300 branches, asking about them all while
	// the first screen of mm/ was still being read took it from 3 s to 11 s.
	for {
		l.mu.Lock()
		done := l.current == g && !l.loading
		l.mu.Unlock()
		if done || g.Len() >= labelAfterRows {
			break
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(50 * time.Millisecond):
		}
	}
	var (
		mu     sync.Mutex
		wg     sync.WaitGroup
		labels = map[string][]git.Ref{}
		slots  = make(chan struct{}, maxLabelReads)
	)
	for _, list := range idx.ByCommit {
		for _, ref := range list {
			if ref.Kind != git.LocalBranch && ref.Kind != git.RemoteBranch {
				continue
			}
			wg.Add(1)
			go func() {
				defer wg.Done()
				select {
				case slots <- struct{}{}:
				case <-ctx.Done():
					return
				}
				defer func() { <-slots }()
				id, later, err := l.repo.LastTouched(ctx, ref.Commit, path)
				if err != nil || later == 0 {
					return
				}
				ref.Later = later
				// The label isn't where HEAD is, so it never says "you're here".
				ref.Head = false
				mu.Lock()
				labels[id] = append(labels[id], ref)
				mu.Unlock()
			}()
		}
	}
	wg.Wait()
	for _, list := range labels {
		slices.SortFunc(list, func(a, b git.Ref) int { return strings.Compare(a.Name, b.Name) })
	}
	l.mu.Lock()
	if ctx.Err() != nil {
		l.mu.Unlock()
		return
	}
	l.pathLabels = labels
	l.mu.Unlock()
	l.report(GraphProgress{Late: true})
}

// findRename looks, under a focus on a file, for a rename at the oldest commit here that
// touched it (#1062): the window says the history before it isn't in the timeline. It runs
// beside the load, under opts with the path, and may outlast it: ctx is cancelled by the
// next reload or stop.
func (l *graphLoader) findRename(ctx context.Context, opts git.LogOptions) {
	defer l.wg.Done()
	old, err := l.repo.RenamedFrom(ctx, opts)
	if err != nil || old == "" {
		return
	}
	l.mu.Lock()
	if ctx.Err() != nil {
		l.mu.Unlock()
		return
	}
	l.renamedFrom = old
	l.mu.Unlock()
	l.report(GraphProgress{Late: true})
}

// RenamedFrom is, under a focus on a file, what it was called before the oldest commit here
// that touched it, when that commit renamed it; "" until found, or with none.
func (l *graphLoader) RenamedFrom() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.renamedFrom
}

// PathLabels is, under a path focus, the labels of branches whose tips changed nothing under
// the path, by the commit where their history last did; nil until found, or with no path
// focus.
func (l *graphLoader) PathLabels() map[string][]git.Ref {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.pathLabels
}

// OutOf is how many commits the history has without the path focus, while one narrows it;
// 0 until counted, or with no path focus.
func (l *graphLoader) OutOf() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.outOf
}

func (l *graphLoader) Filtered() (on bool, looked, total int) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.filter != nil, l.looked, l.total
}

// focusedRefs returns the full names of the refs focus covers, which is none once its branch
// has gone.
func (l *graphLoader) focusedRefs(ctx context.Context, focus Focus, rules branchkind.Rules, remotes []string) (map[string]bool, error) {
	names := []string{focus.Branch}
	if focus.Stack && l.stackOverrides != nil {
		list, err := l.repo.Refs(ctx)
		if err != nil {
			return nil, err
		}
		names = StackMembers(focus.Branch, Stacks(ctx, l.repo, list, rules, l.stackOverrides()))
	}
	wanted := map[string]bool{}
	for _, n := range names {
		wanted["refs/heads/"+n] = true
		for _, rm := range remotes {
			wanted["refs/remotes/"+rm+"/"+n] = true
		}
	}
	args := []string{"for-each-ref", "--format=%(refname)"}
	for ref := range wanted {
		args = append(args, ref)
	}
	out, err := l.repo.ReadString(ctx, args...)
	if err != nil {
		return nil, err
	}
	found := map[string]bool{}
	// A pattern also matches what's under it, so refs/heads/a would bring in refs/heads/a/b.
	for ref := range strings.Lines(out) {
		if ref = strings.TrimSpace(ref); wanted[ref] {
			found[ref] = true
		}
	}
	return found, nil
}

// reachedPins keeps the Trunk tips, of those given, that a focused ref's history holds: the
// ones a load under the focus lists.
func reachedPins(ctx context.Context, repo *git.Repo, pins []string, focused map[string]bool) []string {
	refs := slices.Sorted(maps.Keys(focused))
	var kept []string
	for _, pin := range pins {
		// A pattern also matches what's under it, so only the focused refs themselves count.
		out, err := repo.ReadString(ctx, append([]string{"for-each-ref", "--format=%(refname)", "--contains=" + pin}, refs...)...)
		if err != nil {
			kept = append(kept, pin) // pinned, as before this asked
			continue
		}
		for ref := range strings.Lines(out) {
			if focused[strings.TrimSpace(ref)] {
				kept = append(kept, pin)
				break
			}
		}
	}
	return kept
}

// refResult is a load's refs, or the error reading them.
type refResult struct {
	idx *RefIndex
	err error
}

// start begins the first load, unless one has begun.
func (l *graphLoader) start() {
	l.mu.Lock()
	first := !l.started
	l.started = true
	l.mu.Unlock()
	if first {
		l.reload()
	}
}

// reloadStarted reloads a graph that has loaded before. One that hasn't will read
// everything as it is when its first load comes.
func (l *graphLoader) reloadStarted() {
	l.mu.Lock()
	started := l.started
	l.mu.Unlock()
	if started {
		l.reload()
	}
}

// refresh brings up to date a graph that nothing has been keeping so: a repository is only
// watched while it's on screen, so its refs may have moved since its graph loaded. It loads
// a graph that never has, and reloads one only if HEAD or a ref isn't where the last load
// found it, which two short git calls can say. Reading the history again is the expensive
// part, and a tab that hasn't changed should come back as it was.
func (l *graphLoader) refresh(ctx context.Context) {
	l.mu.Lock()
	first := !l.started
	l.started = true
	l.mu.Unlock()
	if first {
		l.reload()
		return
	}
	var was string
	var names git.MailmapState
	for {
		// A load that has only just begun hasn't said where the refs stood yet.
		l.mu.Lock()
		ready := l.sigReady
		l.mu.Unlock()
		select {
		case <-ready:
		case <-ctx.Done():
			return
		}
		l.mu.Lock()
		latest := l.sigReady == ready
		was = l.sig
		names = l.mailmap
		l.mu.Unlock()
		if latest {
			break
		}
	}
	if was != "" {
		now, err := l.repo.RefsState(ctx)
		if ctx.Err() != nil {
			return
		}
		if err == nil && now == was && l.repo.MailmapState(ctx).Same(names) {
			return
		}
	}
	l.reload()
}

// mailmapMoved reports whether names may read differently from the way the displayed graph
// has them, after a change to the work tree or, with config, to the repository's settings.
// A change to the work tree only asks the file system, since most of them are someone
// saving a source file.
func (l *graphLoader) mailmapMoved(ctx context.Context, config bool) bool {
	l.mu.Lock()
	started, was := l.started, l.mailmap
	l.mu.Unlock()
	if !started {
		return false
	}
	if config {
		return !l.repo.MailmapState(ctx).Same(was)
	}
	return was.FilesMoved()
}

// settled waits until the graph has loaded as far as it will for now: to the end, or to
// where the reader pauses ahead of the viewport. It reports false if ctx ended first.
func (l *graphLoader) settled(ctx context.Context) bool {
	l.mu.Lock()
	for l.loading && !l.paused {
		changed := l.changed
		l.mu.Unlock()
		select {
		case <-changed:
		case <-ctx.Done():
			return false
		}
		l.mu.Lock()
	}
	l.mu.Unlock()
	return true
}

// Refs returns the refs matching the displayed graph.
func (l *graphLoader) Refs() *RefIndex {
	l.start()
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.refs == nil {
		return newRefIndex(nil)
	}
	return l.refs
}

// Graph returns the graph to display and whether more of it may still load (it is reading
// or paused). The graph may be partial. Asking starts the first load, if nothing has.
func (l *graphLoader) Graph() (*graph.Graph, bool) {
	l.start()
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.current, l.loading
}

// Status reports whether the reader is paused ahead of the viewport, and the estimated
// size of the whole history (0 until known).
func (l *graphLoader) Status() (paused bool, estimate int) {
	l.start()
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.paused, l.estimate
}

// Demand records that the UI wants rows up to row, so a paused reader reads on.
func (l *graphLoader) Demand(row int) {
	l.start()
	l.mu.Lock()
	defer l.mu.Unlock()
	if row > l.want {
		l.want = row
		l.nudgeLocked()
	}
}

// LoadUntil keeps the reader going past the read-ahead limit until found reports true for
// the displayed graph or the history ends, and returns that graph. A background reload
// keeps the old graph displayed, so found may be satisfied by it.
func (l *graphLoader) LoadUntil(ctx context.Context, found func(*graph.Graph) bool) (*graph.Graph, error) {
	g, _, err := l.loadUntil(ctx, found)
	return g, err
}

// loadUntil is LoadUntil, and says as well whether the graph it returns was loaded under a
// filter, as of the moment it was the one being shown.
func (l *graphLoader) loadUntil(ctx context.Context, found func(*graph.Graph) bool) (*graph.Graph, bool, error) {
	l.start()
	l.mu.Lock()
	l.unbounded++
	l.nudgeLocked()
	defer func() {
		l.mu.Lock()
		l.unbounded--
		l.mu.Unlock()
	}()
	for {
		g, loading, changed := l.current, l.loading, l.changed
		if g != nil && (!loading || found(g)) {
			narrowed := l.narrowed
			l.mu.Unlock()
			return g, narrowed, nil
		}
		l.mu.Unlock()
		select {
		case <-changed:
		case <-ctx.Done():
			return nil, false, ctx.Err()
		}
		l.mu.Lock()
	}
}

// nudgeLocked wakes a paused reader, if there is one.
func (l *graphLoader) nudgeLocked() {
	select {
	case l.wake <- struct{}{}:
	default:
	}
}

// notifyLocked wakes everything waiting in LoadUntil.
func (l *graphLoader) notifyLocked() {
	close(l.changed)
	l.changed = make(chan struct{})
}

func (l *graphLoader) report(p GraphProgress) {
	if l.onProgress != nil {
		l.onProgress(p)
	}
}

// reload starts loading the graph, cancelling any load in flight. The first load streams
// into the visible graph so the first screen appears quickly. Later loads build a fresh
// graph off-screen. A refresh swaps it in once it reaches the read-ahead limit or ends, so it
// never blanks the view. A load under a new focus or filter swaps in once it fills a first
// screen (see outdated).
func (l *graphLoader) reload() {
	if l.onReload != nil {
		l.onReload()
	}
	l.mu.Lock()
	l.loadLocked()
}

// loadLocked is reload, without telling onReload: it's called with l.mu held, and lets go of
// it.
func (l *graphLoader) loadLocked() {
	if l.stopped {
		// A reload asked for as the tab closes: by a change the watcher saw a moment before,
		// or by the refresh that follows coming on screen.
		l.mu.Unlock()
		return
	}
	if l.cancel != nil {
		l.cancel()
	}
	if l.cancelAfter != nil {
		l.cancelAfter()
	}
	ctx, cancel := context.WithCancel(context.Background())
	l.cancel = cancel
	after, cancelAfter := context.WithCancel(context.Background())
	l.cancelAfter = cancelAfter
	g := graph.New()
	if l.current == nil {
		l.current = g
		l.narrowed = l.filter != nil
		l.outdated = false
	}
	l.loading = true
	l.started = true
	l.sig = ""
	sigReady := make(chan struct{})
	l.sigReady = sigReady
	show := l.showHidden
	focus := l.focus
	filter := l.filter
	dateOrder := l.dateOrder
	l.looked = 0
	l.times = nil
	l.outOf = 0
	l.pathLabels = nil
	l.renamedFrom = ""
	// Counted before the lock is let go, so that stop, which takes it to say nothing more
	// loads, never starts waiting with a load about to be added.
	l.wg.Add(1)
	l.mu.Unlock()
	rules := branchkind.New(nil, nil)
	if l.rules != nil {
		rules = l.rules()
	}

	go func() {
		defer l.wg.Done()
		// Where the refs stand, taken before anything below reads them, so what this load
		// shows is at least that new (see refresh). It runs beside the one read that doesn't
		// look at refs, so the first rows don't wait for it.
		sigCh := make(chan string, 1)
		go func() {
			sig, _ := l.repo.RefsState(ctx)
			sigCh <- sig
		}()
		// And where the mailmap stands, before the log below reads it for the same reason.
		names := l.repo.MailmapState(ctx)
		var remotes []string
		if rs, err := l.repo.Remotes(ctx); err == nil {
			for _, r := range rs {
				remotes = append(remotes, r.Name)
			}
		}
		sig := <-sigCh
		l.mu.Lock()
		if ctx.Err() == nil {
			l.sig = sig
			l.mailmap = names
		}
		l.mu.Unlock()
		close(sigReady)

		var focused map[string]bool
		if focus.Branch != "" {
			var err error
			focused, err = l.focusedRefs(ctx, focus, rules, remotes)
			if ctx.Err() != nil {
				return // superseded or closed; the newer load reports
			}
			if err == nil && len(focused) == 0 {
				// Its branch has gone, so there's no branch left to focus on; a path stays.
				l.mu.Lock()
				if l.focus == focus {
					l.focus = Focus{Path: focus.Path}
				}
				l.mu.Unlock()
			}
		}

		// Read refs alongside the log rather than before it: with thousands of refs they can
		// take longer than the first screen of history.
		refsCh := make(chan refResult, 1)
		go func() {
			list, err := l.repo.Refs(ctx)
			if err == nil && l.stackOverrides != nil {
				annotateStacks(list, Stacks(ctx, l.repo, list, rules, l.stackOverrides()))
			}
			idx := newRefIndex(list)
			idx.annotate(rules, remotes, show, focused)
			first := false
			l.mu.Lock()
			if l.refs == nil && ctx.Err() == nil {
				l.refs = idx
				first = true
			}
			l.mu.Unlock()
			if first {
				l.report(GraphProgress{Rows: g.Len(), RefsReady: true})
			}
			if focus.Path != "" && err == nil {
				l.wg.Add(1)
				go l.labelPath(after, g, idx, focus.Path)
			}
			refsCh <- refResult{idx, err}
		}()
		var refs *refResult
		awaitRefs := func() refResult {
			if refs == nil {
				r := <-refsCh
				refs = &r
			}
			return *refs
		}

		// Stashes appear as single rows on their base commit. A stash commit's other parents
		// (its index and untracked-files snapshots) are internal: the edges to them are dropped
		// and the commits hidden. They're known before the walk, because under a path git can
		// list a stash's index snapshot in the stash's place (#1226): see inPlaceOf.
		stashCommits, _ := l.repo.StashCommits(ctx)
		var stashIDs []string
		stashes := map[string]bool{}
		hidden := map[string]bool{}
		// inPlaceOf maps each stash's index snapshot to the stash, and listed holds the stashes
		// the walk has reached.
		inPlaceOf := map[string]git.LogCommit{}
		listed := map[string]bool{}
		for _, s := range stashCommits {
			stashIDs = append(stashIDs, s.ID)
			stashes[s.ID] = true
			if len(s.Parents) > 1 {
				inPlaceOf[s.Parents[1]] = s
				for _, p := range s.Parents[1:] {
					hidden[p] = true
				}
			}
		}
		// Under a filter there's one lane and nothing to pin to it. Under a path the Trunk tips
		// mostly aren't in the history at all (their last commits changed nothing there), so
		// nothing is pinned either.
		if filter == nil && focus.Path == "" {
			pins, kinds := KindTips(ctx, l.repo, rules, remotes, show)
			if len(focused) > 0 {
				// Only what the focus reaches is listed. A Trunk whose tip isn't in it would hold
				// an empty column, and its back-merges would wait for a lane that never starts.
				// With no Trunk left, they're plain merges and keep their lines (#1225).
				pins = reachedPins(ctx, l.repo, pins, focused)
			}
			g.Pin(pins)
			g.SetTipKinds(kinds)
			// A merge of a Trunk branch into another is a ring, with no lane down to it (#1202):
			// the Trunk's pinned lane reaches what it took in. With nothing pinned, nothing would.
			if len(pins) > 0 {
				g.SetTrunk(func(name string) bool { return rules.Kind(name) == branchkind.Trunk })
			}
		}
		if filter == nil {
			// A shallow clone's edge commits keep their lanes running on (#1006): its history
			// doesn't begin there. Without the edge they read as first commits, as before.
			if edge, err := l.repo.ShallowEdge(ctx); err == nil {
				g.SetEdge(edge)
			}
		}
		opts := git.LogOptions{Extra: stashIDs}
		if len(focused) > 0 {
			// Only what the focus reaches: not HEAD, tags or stashes.
			opts = git.LogOptions{}
			for ref := range focused {
				opts.Revs = append(opts.Revs, ref)
			}
			slices.Sort(opts.Revs)
		} else if !show {
			opts.Exclude, opts.Remotes = rules.Hide(), remotes
		}
		if focus.Path != "" {
			// What the path leaves out of: the same history without it.
			whole := opts
			l.wg.Add(1)
			go func() {
				defer l.wg.Done()
				n, err := l.repo.CountCommits(after, whole)
				if err != nil {
					return
				}
				l.mu.Lock()
				counted := after.Err() == nil
				if counted {
					l.outOf = n
				}
				l.mu.Unlock()
				if counted {
					l.report(GraphProgress{Late: true})
				}
			}()
			opts.Paths = []string{focus.Path}
			opts.DateOrder = dateOrder
			if !strings.HasSuffix(focus.Path, "/") {
				l.wg.Add(1)
				go l.findRename(after, opts)
			}
		}

		// The size of the whole history, for the scrollbar while the reader is paused. It
		// slightly overcounts (stash snapshots are hidden), so the UI calls it approximate.
		var counted atomic.Int64
		go func() {
			n, err := l.repo.CountCommits(ctx, opts)
			if err != nil || ctx.Err() != nil {
				return
			}
			l.mu.Lock()
			if ctx.Err() == nil {
				l.total = n
			}
			l.mu.Unlock()
			// A filter keeps at most what it holds, however long the history is.
			if filter != nil {
				n = min(n, len(filter.Keep))
			}
			counted.Store(int64(n))
			l.mu.Lock()
			shown := l.current == g && l.loading
			if shown {
				l.estimate = n
			}
			paused := l.paused
			l.mu.Unlock()
			if shown {
				l.report(GraphProgress{Rows: g.Len(), Paused: paused, Estimate: n})
			}
		}()

		// swapLocked shows g in place of the graph it is reloading. The caller holds l.mu.
		swapLocked := func(r refResult) {
			l.current = g
			l.narrowed = filter != nil
			l.refs = r.idx
			l.estimate = int(counted.Load())
			// A newer load is for what's asked for now; it cancelled this one under l.mu.
			if ctx.Err() == nil {
				l.outdated = false
			}
			l.notifyLocked()
		}

		const every = 100 * time.Millisecond
		last := time.Now()
		// relaidNews says whether rows already read were laid out again since it last said
		// (graph.Relaid, #1225), for the next update to carry. A graph that isn't shown yet is
		// read afresh when it's swapped in, so news from before then needs no telling.
		seenRelaid := 0
		relaidNews := func() bool {
			r := g.Relaid()
			news := r != seenRelaid
			seenRelaid = r
			return news
		}
		// Under a filter a kept commit is added once the next one is known, as its child:
		// held is the one waiting.
		var held *git.LogCommit
		// reachedUntil says the walk has met the filter's Until commit, kept: it ends there.
		reachedUntil := false
		looked := 0
		var times []int64
		err := l.repo.Log(ctx, opts, func(c git.LogCommit) error {
			if s, ok := inPlaceOf[c.ID]; ok && !listed[s.ID] {
				// Under a path, a stash whose changes there were all staged is the same there as
				// its index snapshot, so git follows the snapshot and lists it in the stash's place.
				// The stash's row goes there, on the snapshot's parent: the commit the stash was
				// made on, or the nearest before it that changed something under the path (#1226).
				// A stash git follows to its untracked-files snapshot instead, one that took away
				// all the path's files without staging that and kept no untracked files there,
				// isn't listed at all, and has no row.
				s.Parents = c.Parents
				c = s
			}
			if hidden[c.ID] {
				return nil
			}
			if stashes[c.ID] {
				listed[c.ID] = true
				c.Parents = stashBase(c.Parents, hidden)
			}
			if filter != nil {
				looked++
				times = append(times, c.AuthorTime)
				if looked%1024 == 0 {
					l.mu.Lock()
					l.looked = looked
					l.mu.Unlock()
				}
				if _, keep := filter.Keep[c.ID]; !keep {
					// Passed over. The reader still stops for breath, or a filter that keeps
					// little would read a long history to its end before showing anything.
					if err := ctx.Err(); err != nil {
						return err
					}
					if filter.Until != "" && c.ID == filter.Until {
						return errUntil
					}
					return nil
				}
				if filter.Until != "" && c.ID == filter.Until {
					// Kept and the last to look at: it's the oldest, with nothing after it.
					reachedUntil = true
				}
				kept := c
				before := held
				held = &kept
				if before == nil {
					if reachedUntil {
						return errUntil
					}
					return nil // the newest kept commit: it waits for the one after it
				}
				before.Parents = []string{kept.ID}
				c = *before
			}
			if err := g.Add(c); err != nil {
				return err
			}
			n := g.Len()
			if time.Since(last) >= every {
				last = time.Now()
				relaid := relaidNews()
				l.mu.Lock()
				shown := l.current == g
				if shown {
					l.notifyLocked()
				}
				est := l.estimate
				l.mu.Unlock()
				if shown {
					l.report(GraphProgress{Rows: n, Estimate: est, Relaid: relaid})
				}
			}
			l.showEarly(ctx, g, n, awaitRefs, swapLocked)
			if err := l.pauseIfAhead(ctx, g, n, awaitRefs, swapLocked, relaidNews); err != nil || !reachedUntil {
				return err
			}
			return errUntil
		})
		if errors.Is(err, graph.ErrOutOfOrder) && !dateOrder {
			// Listed by date alone, a commit came after one of its parents, further back than
			// Log holds commits to put them right (#1190). Load the focus again in git's date
			// order, which can't go wrong so, unless a newer load has taken over. What's on
			// screen stays until the new load takes its place, as a refresh's does.
			l.mu.Lock()
			if ctx.Err() != nil {
				l.mu.Unlock()
				return
			}
			l.dateOrder = true
			l.loadLocked()
			return
		}
		// Ended at the filter's Until: what's shown is whole for the history it reached.
		partial := errors.Is(err, errUntil)
		if partial {
			err = nil
		}
		// The last commit kept has nothing after it.
		if err == nil && held != nil {
			held.Parents = nil
			err = g.Add(*held)
		}
		if filter != nil {
			l.mu.Lock()
			switch {
			case ctx.Err() != nil || err != nil:
			case partial:
				// Not the whole history: counts and day totals wait for a load that is.
				l.looked, l.times = 0, nil
			default:
				l.looked = looked
				slices.Sort(times)
				l.times = times
			}
			l.mu.Unlock()
		}
		r := awaitRefs()
		if ctx.Err() != nil {
			return // superseded or closed; the newer load reports
		}
		if err == nil {
			err = r.err
		}
		l.mu.Lock()
		l.current = g
		l.narrowed = filter != nil
		l.refs = r.idx
		l.loading = false
		l.paused = false
		l.estimate = g.Len()
		l.cancel = nil
		if ctx.Err() == nil {
			l.outdated = false
		}
		l.notifyLocked()
		l.mu.Unlock()
		l.report(GraphProgress{Rows: g.Len(), Done: true, Estimate: g.Len(), Err: err})
	}()
}

// stashBase is the one parent a stash's row keeps, of the parents the log gave it: the first
// that isn't a snapshot, which hidden holds. That's the commit the stash was made on, or under
// a path the nearest before it that changed something there. When none did, git names the
// snapshots alone and the row has no parent: the stash brought the path in.
func stashBase(parents []string, hidden map[string]bool) []string {
	for _, p := range parents {
		if !hidden[p] {
			return []string{p}
		}
	}
	return nil
}

// showEarly shows g, the graph a load is reading, once it fills a first screen if the graph on
// screen is outdated, and lets the load read on. See outdated.
func (l *graphLoader) showEarly(ctx context.Context, g *graph.Graph, n int, awaitRefs func() refResult, swapLocked func(refResult)) {
	if n < l.firstScreen {
		return
	}
	l.mu.Lock()
	ready := l.current != g && l.outdated
	l.mu.Unlock()
	if !ready {
		return
	}
	r := awaitRefs() // before taking the lock: the refs goroutine needs it
	l.mu.Lock()
	if ctx.Err() != nil || l.current == g {
		l.mu.Unlock()
		return
	}
	swapLocked(r)
	est := l.estimate
	l.mu.Unlock()
	l.report(GraphProgress{Rows: n, Estimate: est, Reset: true})
}

// pauseIfAhead blocks the reader while g has n rows and is far enough ahead of what the
// UI and any waiters need. An off-screen reload that gets this far is swapped in first.
// relaid says whether rows were laid out again since the last update, which the pause's
// update carries: nothing else would until the reader goes on.
func (l *graphLoader) pauseIfAhead(ctx context.Context, g *graph.Graph, n int, awaitRefs func() refResult, swapLocked func(refResult), relaid func() bool) error {
	for {
		l.mu.Lock()
		if l.unbounded > 0 || n < l.want+l.ahead {
			l.mu.Unlock()
			return nil
		}
		reset := false
		if l.current != g {
			l.mu.Unlock()
			r := awaitRefs() // before taking the lock: the refs goroutine needs it
			l.mu.Lock()
			swapLocked(r)
			reset = true
		}
		l.paused = true
		l.notifyLocked()
		est := l.estimate
		l.mu.Unlock()
		l.report(GraphProgress{Rows: n, Paused: true, Estimate: est, Reset: reset, Relaid: relaid()})
		select {
		case <-l.wake:
		case <-ctx.Done():
			return ctx.Err()
		}
		l.mu.Lock()
		l.paused = false
		l.mu.Unlock()
	}
}

// stop cancels any load and waits for it to finish, so no git process is left holding
// files in the repository (on Windows that would block deleting or moving it). Anything
// waiting in LoadUntil is released.
func (l *graphLoader) stop() {
	l.mu.Lock()
	l.stopped = true
	if l.cancel != nil {
		l.cancel()
		l.cancel = nil
	}
	if l.cancelAfter != nil {
		l.cancelAfter()
		l.cancelAfter = nil
	}
	l.mu.Unlock()
	l.wg.Wait()
	l.mu.Lock()
	l.loading = false
	l.paused = false
	l.notifyLocked()
	l.mu.Unlock()
}
