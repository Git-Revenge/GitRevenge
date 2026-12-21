// Package graph lays out commit history as rows and lanes for the commit graph view.
//
// Commits must be added children before parents, as `git log --date-order` produces them, and
// Add refuses one that comes after a parent. Layout is incremental: each Add places one more
// row.
//
// Only each row's node column and color are stored, plus a snapshot of the lane state every
// checkpointEvery rows, or further apart where the graph is wide (see checkpointGap). Rows
// replays from the nearest snapshot to produce the full edge data for a window, so memory
// grows with the number of commits, not commits × graph width.
package graph

import (
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"sort"
	"sync"

	"github.com/git-revenge/gitrevenge/internal/git"
)

const checkpointEvery = 128

// wideLanes is the width past which snapshots spread out: a graph twice as wide snapshots
// half as often. Snapshot memory is rows/gap × width, so it stops growing with width, and a
// window read replays at most about checkpointEvery × wideLanes lane steps. Date order puts
// the Linux kernel's parallel lines side by side, thousands of lanes wide; snapshotting
// that every 128 rows took the full-history heap from 467 MB to 641 MB.
const wideLanes = 1024

// checkpointGap is how many rows to lay out after a snapshot taken at the given width.
func checkpointGap(width int) int {
	return checkpointEvery * max(1, (width+wideLanes-1)/wideLanes)
}

// oid is a binary object ID. 32 bytes fits both SHA-1 (20) and SHA-256 (32) repositories.
type oid [32]byte

func parseOID(s string) (oid, error) {
	var o oid
	if len(s) > 64 || len(s)%2 != 0 {
		return o, fmt.Errorf("bad object id %q", s)
	}
	if _, err := hex.Decode(o[:], []byte(s)); err != nil {
		return o, fmt.Errorf("bad object id %q: %w", s, err)
	}
	return o, nil
}

// Seg is one line drawn in a row, between lane columns. Up segments run from the top of
// the row to its middle; Down segments from the middle to the bottom.
type Seg struct {
	From  int `json:"from"`
	To    int `json:"to"`
	Color int `json:"color"`
	// Kind is the branch kind of the lane the line belongs to (see SetTipKinds), or "".
	Kind string `json:"kind,omitempty"`
}

// Row is everything needed to draw one commit row.
type Row struct {
	Index int `json:"index"`
	// Col and Color place the commit's node.
	Col   int   `json:"col"`
	Color int   `json:"color"`
	Up    []Seg `json:"up"`
	Down  []Seg `json:"down"`
	// Pass and PassKind hold the lanes that run straight through the row, in a row from Page
	// (see there), and nothing in one from Rows.
	Pass     []int    `json:"pass,omitempty"`
	PassKind []string `json:"passKind,omitempty"`
	// Width is the number of lane columns used by this row.
	Width int `json:"width"`
	// Kind is the branch kind of the lane the commit sits on, or "" (see SetTipKinds).
	Kind string `json:"kind,omitempty"`
	// Match marks a commit a highlighting smart filter keeps. The graph doesn't know about
	// filters: whoever hands rows to a window says so here.
	Match bool `json:"match,omitempty"`
	// Edge marks a commit at a shallow clone's edge: its parents weren't fetched, and its
	// lanes run on below it as EdgeKind (#1006).
	Edge bool `json:"edge,omitempty"`
	// Sync marks a merge that only keeps a branch up with its trunk or its remote: a
	// back-merge or a pull (#1202). No line runs from it across the graph to the parent it
	// took in; it's drawn as a ring. Its parents are all still there.
	Sync bool `json:"sync,omitempty"`

	ID         string `json:"id"`
	Parents    int    `json:"parents"`
	Author     string `json:"author"`
	AuthorTime int64  `json:"authorTime"`
	Subject    string `json:"subject"`
}

type lane struct {
	want oid
	// pos is where want sits in Graph.parents, so a checkpoint can store the lane as a
	// position instead of a 32-byte ID.
	pos   int32
	color int
	// kind indexes Graph.kindNames: the branch kind this lane carries down from its tip.
	kind uint8
	used bool
}

type state struct {
	lanes     []lane
	nextColor int
}

// checkpoint is a state stored compactly: each lane as the position of the parent it waits
// for (-1 for a free lane) and its color. On a wide history (the Linux kernel runs to
// about 800 lanes) this is a sixth of the size of the state itself.
type checkpoint struct {
	row       int // the state before this row
	lanes     []cpLane
	nextColor int
}

type cpLane struct {
	pos   int32
	color int32
}

func (st state) pack(row int) checkpoint {
	cp := checkpoint{row: row, lanes: make([]cpLane, len(st.lanes)), nextColor: st.nextColor}
	for i, l := range st.lanes {
		cp.lanes[i] = cpLane{pos: -1}
		if l.used {
			cp.lanes[i] = cpLane{pos: l.pos, color: int32(l.color) | int32(l.kind)<<24}
		}
	}
	return cp
}

// unpack restores a checkpoint, reading each lane's commit ID back from parents.
func (cp checkpoint) unpack(parents []oid) state {
	st := state{lanes: make([]lane, len(cp.lanes)), nextColor: cp.nextColor}
	for i, l := range cp.lanes {
		if l.pos >= 0 {
			st.lanes[i] = lane{want: parents[l.pos], pos: l.pos, color: int(l.color & 0xffffff), kind: uint8(l.color >> 24), used: true}
		}
	}
	return st
}

// author is who wrote a commit: as the mailmap reads them, which is the name a row shows,
// and as the commit has them, which search still finds. A history has few of these next to
// its commits (45,000 for the Linux kernel's 1.5 million), so each commit holds an index.
type author struct {
	name, email       string
	written, writtenE string
}

// Graph holds commits and their layout. It is safe for one writer and many readers.
type Graph struct {
	mu sync.RWMutex

	hashLen int // bytes per object ID in this repository (20 or 32)

	ids          []oid
	parentStart  []int32 // parents of commit i are parents[parentStart[i]:parentStart[i+1]]
	parents      []oid
	index        map[oid]int32
	authorIdx    []int32
	authors      []author
	authorLookup map[author]int32
	times        []int64
	subjects     []string

	nodeCol   []uint16
	nodeColor []uint16
	// laneStart[c] is the row whose commit started the lane of colour c: a lane keeps its
	// colour from the commit that starts it down its first parents, and no two lanes share
	// one, so a colour names a lane. -1 for the first Trunk's lane, which Pin gives colour 0
	// before any row exists.
	laneStart []int32

	cur         state
	cfg         layout       // pinned lanes and tip kinds, fixed before the first Add
	checkpoints []checkpoint // in row order; the first is before row 0
	nextCP      int          // the row before which the next checkpoint is taken

	// skipped holds each commit a back-merge took in with no line down to it, trusting a Trunk
	// lane to get there (#1202), with the row of the first merge that did so, until the
	// commit's own row: see joinBack.
	skipped map[oid]int32
	// relaid counts the times joinBack laid rows out again.
	relaid int
}

// New returns an empty Graph.
func New() *Graph {
	return &Graph{
		parentStart:  []int32{0},
		index:        map[oid]int32{},
		authorLookup: map[author]int32{},
	}
}

// pinning holds Trunk lanes in the leftmost columns (ADR 0009). Columns below n only ever
// hold a pinned lane, so whether a lane is pinned follows from its column and checkpoints
// don't need to store it.
type pinning struct {
	tips map[oid]int // a Trunk branch's tip → its column
	n    int
}

// Pin holds the lanes of the given commits, Trunk branch tips in order, in columns 0, 1, …
// from their tip down their first parents: main reads as a straight spine at the left. It
// must be called before the first Add; duplicates and unknown IDs are ignored.
func (g *Graph) Pin(ids []string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.ids) > 0 {
		return
	}
	p := &pinning{tips: map[oid]int{}}
	for _, id := range ids {
		o, err := parseOID(id)
		if err != nil {
			continue
		}
		if _, dup := p.tips[o]; !dup {
			p.tips[o] = p.n
			p.n++
		}
	}
	if p.n > 0 {
		g.cfg.pins = p
		// Colour 0 is the first Trunk's; other lanes start from the next one.
		g.cur.nextColor = 1
		g.laneStart = []int32{-1}
	}
}

// layout is what a graph's layout depends on besides its commits.
type layout struct {
	pins *pinning
	// tipKind gives branch tips their kind; a lane started at a tip carries it down the
	// tip's first parents. kindNames[0] is "".
	tipKind   map[oid]uint8
	kindNames []string
	// edge holds a shallow clone's edge commits with the parents it hasn't got, and
	// shallow the kind their lanes take below them (see SetEdge).
	edge    map[oid][]oid
	shallow uint8
	// trunk says whether a branch name is a Trunk branch, for reading back-merges (see
	// SetTrunk); merges holds what each merge row's subject says it did, when that's not
	// plain.
	trunk  func(string) bool
	merges map[int32]mergeKind
}

// SetTrunk says which branch names are Trunk branches, so that a merge of one into another
// branch, in git's wording, is drawn as a ring and opens no lane down to the Trunk commit it
// took in: the Trunk's own lane reaches that commit (#1202). It must be called before the
// first Add, and only where the Trunk lanes are pinned.
func (g *Graph) SetTrunk(trunk func(name string) bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.ids) > 0 {
		return
	}
	g.cfg.trunk = trunk
}

// EdgeKind is the kind of a lane that runs on below a shallow clone's edge (#1006): the
// history goes on there, on the server, and the graph draws it dashed.
const EdgeKind = "shallow"

// SetEdge gives a shallow clone's edge commits the parents their commit objects name (#1006).
// git lists them with none, and the graph would draw each as a first commit. With these,
// which never arrive, their lanes run on to the end of the graph as EdgeKind. It must be
// called before the first Add.
func (g *Graph) SetEdge(edge map[string][]string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.ids) > 0 || len(edge) == 0 {
		return
	}
	g.cfg.edge = map[oid][]oid{}
	for id, ps := range edge {
		o, err := parseOID(id)
		if err != nil {
			continue
		}
		var parents []oid
		for _, p := range ps {
			if po, err := parseOID(p); err == nil {
				parents = append(parents, po)
			}
		}
		g.cfg.edge[o] = parents
	}
	if len(g.cfg.kindNames) == 0 {
		g.cfg.kindNames = []string{""}
	}
	if len(g.cfg.kindNames) < 256 {
		g.cfg.shallow = uint8(len(g.cfg.kindNames))
		g.cfg.kindNames = append(g.cfg.kindNames, EdgeKind)
	}
}

// SetTipKinds gives branch tips a kind ("docs", "release", …), which the lane starting at
// each carries down its first parents and rows report (Row.Kind, Seg.Kind). A tip on a Trunk
// lane leaves the lane's kind alone. It must be
// called before the first Add; at most 255 kinds.
func (g *Graph) SetTipKinds(tips map[string]string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.ids) > 0 || len(tips) == 0 {
		return
	}
	g.cfg.tipKind = map[oid]uint8{}
	// Kept if SetEdge came first: its kind stays where it is.
	if len(g.cfg.kindNames) == 0 {
		g.cfg.kindNames = []string{""}
	}
	codes := map[string]uint8{}
	for i, name := range g.cfg.kindNames {
		codes[name] = uint8(i)
	}
	for id, kind := range tips {
		o, err := parseOID(id)
		if err != nil || kind == "" {
			continue
		}
		c, ok := codes[kind]
		if !ok {
			if len(g.cfg.kindNames) == 256 {
				continue
			}
			c = uint8(len(g.cfg.kindNames))
			codes[kind] = c
			g.cfg.kindNames = append(g.cfg.kindNames, kind)
		}
		g.cfg.tipKind[o] = c
	}
}

func (c *layout) name(kind uint8) string {
	if int(kind) < len(c.kindNames) {
		return c.kindNames[kind]
	}
	return ""
}

// reserved is how many leftmost columns pinned lanes own.
func (p *pinning) reserved() int {
	if p == nil {
		return 0
	}
	return p.n
}

// isTip reports whether a Trunk lane starts at the commit.
func (p *pinning) isTip(id oid) bool {
	if p == nil {
		return false
	}
	_, ok := p.tips[id]
	return ok
}

// ErrOutOfOrder is Add's error for a commit that comes after one of its parents. Git's date
// order never lists one so, but a history git lists by date alone and git.Log puts in order
// itself can, past what Log holds back (#1190).
var ErrOutOfOrder = errors.New("a commit came after one of its parents")

// Add appends the next commit (children before parents) and lays out its row.
func (g *Graph) Add(c git.LogCommit) error {
	id, err := parseOID(c.ID)
	if err != nil {
		return err
	}
	ps := make([]oid, len(c.Parents))
	for i, p := range c.Parents {
		if ps[i], err = parseOID(p); err != nil {
			return err
		}
	}

	g.mu.Lock()
	defer g.mu.Unlock()
	// The parent's row is laid out, with no line down from here to it. Laying this one out
	// would open a lane that never ends.
	for _, p := range ps {
		if _, placed := g.index[p]; placed {
			return ErrOutOfOrder
		}
	}
	if g.hashLen == 0 {
		g.hashLen = len(c.ID) / 2
	}
	// git lists an edge commit with no parents: it has them, on the server.
	if edge, ok := g.cfg.edge[id]; ok && len(ps) == 0 {
		ps = edge
	}
	// A commit a back-merge took in, which no lane came down to after all: the merge gets its
	// line to it back (#1225). A Trunk tip is where its own lane starts, as #1202 meant.
	if at, ok := g.skipped[id]; ok {
		delete(g.skipped, id)
		if !g.cur.waiting(id) && !g.cfg.pins.isTip(id) {
			g.joinBack(at)
		}
	}
	row := len(g.ids)
	if row == g.nextCP {
		g.checkpoints = append(g.checkpoints, g.cur.pack(row))
		g.nextCP = row + checkpointGap(len(g.cur.lanes))
	}
	g.index[id] = int32(row)
	g.ids = append(g.ids, id)
	base := int32(len(g.parents))
	g.parents = append(g.parents, ps...)
	g.parentStart = append(g.parentStart, int32(len(g.parents)))
	who := author{name: c.AuthorName, email: c.AuthorEmail, written: c.WrittenName, writtenE: c.WrittenEmail}
	a, ok := g.authorLookup[who]
	if !ok {
		a = int32(len(g.authors))
		g.authors = append(g.authors, who)
		g.authorLookup[who] = a
	}
	g.authorIdx = append(g.authorIdx, a)
	g.times = append(g.times, c.AuthorTime)
	g.subjects = append(g.subjects, c.Subject)

	merge := mergeKindOf(c.Subject, len(ps), g.cfg.trunk)
	if merge != mergePlain {
		if g.cfg.merges == nil {
			g.cfg.merges = map[int32]mergeKind{}
		}
		g.cfg.merges[int32(row)] = merge
	}
	before := g.cur.nextColor
	col, color := step(&g.cur, &g.cfg, id, ps, base, nil, false, merge)
	for range g.cur.nextColor - before {
		g.laneStart = append(g.laneStart, int32(row))
	}
	g.nodeCol = append(g.nodeCol, uint16(min(col, 0xffff)))
	g.nodeColor = append(g.nodeColor, uint16(color%0x10000))
	if merge == mergeBack {
		// What the ring took in with no lane waiting for it, which a Trunk lane should reach.
		for _, p := range ps[1:] {
			if _, ok := g.skipped[p]; !ok && !g.cur.waiting(p) {
				if g.skipped == nil {
					g.skipped = map[oid]int32{}
				}
				g.skipped[p] = int32(row)
			}
		}
	}
	return nil
}

// joinBack gives the back-merge at row at its line to the commit it took in, which arrives
// with no lane come down to it: no Trunk lane reached it after all. It's someone else's main,
// or one rewritten since, which only the merge brings in (#1225). The merge is a plain one
// from now on, and the rows from the last checkpoint at or before it are laid out again,
// each with the lanes it had, but for those the line changes: a lane in a column of its own
// from the merge down, and lanes started after it, which may take another column or colour.
//
// It's rare, and costs no more than laying those rows out did. The rows were seen already,
// so Relaid goes up: whoever drew them draws them again.
func (g *Graph) joinBack(at int32) {
	delete(g.cfg.merges, at)
	k := sort.Search(len(g.checkpoints), func(k int) bool { return g.checkpoints[k].row > int(at) }) - 1
	cp := g.checkpoints[k]
	g.checkpoints = g.checkpoints[:k+1]
	g.nextCP = cp.row + checkpointGap(len(cp.lanes))
	// A lane's colour is given as it starts, so those started from here on are given again.
	g.laneStart = g.laneStart[:cp.nextColor]
	st := cp.unpack(g.parents)
	for i := cp.row; i < len(g.ids); i++ {
		if i == g.nextCP {
			g.checkpoints = append(g.checkpoints, st.pack(i))
			g.nextCP = i + checkpointGap(len(st.lanes))
		}
		ps := g.parents[g.parentStart[i]:g.parentStart[i+1]]
		before := st.nextColor
		col, color := step(&st, &g.cfg, g.ids[i], ps, g.parentStart[i], nil, false, g.cfg.merges[int32(i)])
		for range st.nextColor - before {
			g.laneStart = append(g.laneStart, int32(i))
		}
		g.nodeCol[i] = uint16(min(col, 0xffff))
		g.nodeColor[i] = uint16(color % 0x10000)
	}
	g.cur = st
	g.relaid++
}

// Relaid counts the times rows already laid out were laid out again, as a back-merge got its
// line back (#1225). Rows read before it went up may since have changed.
func (g *Graph) Relaid() int {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return g.relaid
}

// LaneStart returns the row of the commit that started the lane with the given colour (a
// Row's or Seg's Color), and whether that commit is the lane's own tip: a lane starts at a
// branch tip nothing above points to, or at a merge, which opens one for each parent after
// its first. ok is false for a colour no lane has, or a Trunk lane whose tip isn't read yet.
func (g *Graph) LaneStart(color int) (row int, tip, ok bool) {
	g.mu.RLock()
	defer g.mu.RUnlock()
	if color < 0 || color >= len(g.laneStart) {
		return 0, false, false
	}
	at := g.laneStart[color]
	if at < 0 {
		// The first Trunk's lane: it starts at that Trunk's tip, wherever that is.
		if g.cfg.pins == nil {
			return 0, false, false
		}
		for id, col := range g.cfg.pins.tips {
			if col != 0 {
				continue
			}
			if r, found := g.index[id]; found {
				return int(r), true, true
			}
		}
		return 0, false, false
	}
	return int(at), int(g.nodeColor[at]) == color%0x10000, true
}

// Subject returns the subject of the commit at row, or "" past the end.
func (g *Graph) Subject(row int) string {
	g.mu.RLock()
	defer g.mu.RUnlock()
	if row < 0 || row >= len(g.subjects) {
		return ""
	}
	return g.subjects[row]
}

// ID returns the full ID of the commit at row, or "" past the end.
func (g *Graph) ID(row int) string {
	g.mu.RLock()
	defer g.mu.RUnlock()
	if row < 0 || row >= len(g.ids) {
		return ""
	}
	return hex.EncodeToString(g.ids[row][:g.hashLen])
}

// Len returns the number of rows laid out so far.
func (g *Graph) Len() int {
	g.mu.RLock()
	defer g.mu.RUnlock()
	return len(g.ids)
}

// RowOf returns the row of the commit with the given full ID.
func (g *Graph) RowOf(id string) (int, bool) {
	o, err := parseOID(id)
	if err != nil {
		return 0, false
	}
	g.mu.RLock()
	defer g.mu.RUnlock()
	r, ok := g.index[o]
	return int(r), ok
}

// Commit is a row's commit without its lanes: what a list of commits needs.
type Commit struct {
	Index      int    `json:"index"`
	ID         string `json:"id"`
	Parents    int    `json:"parents"`
	Author     string `json:"author"`
	AuthorTime int64  `json:"authorTime"`
	Subject    string `json:"subject"`
	// First is the commit's first parent, or "" for a first commit. A shallow clone's edge
	// commit names the parent its object does, which isn't here (#1006).
	First string `json:"first,omitempty"`
	// Edge marks a shallow clone's edge commit.
	Edge bool `json:"edge,omitempty"`
}

// WrittenAuthor returns the author of the commit at row i as the commit writes them, before
// any mailmap, or two empty strings for a row that isn't there.
func (g *Graph) WrittenAuthor(i int) (name, email string) {
	g.mu.RLock()
	defer g.mu.RUnlock()
	if i < 0 || i >= len(g.authorIdx) {
		return "", ""
	}
	a := g.authors[g.authorIdx[i]]
	return a.written, a.writtenE
}

// RowsByWrittenAuthor returns the rows whose author, as the commit writes them, match says
// is theirs, in order. match is asked once for each different author.
func (g *Graph) RowsByWrittenAuthor(match func(name, email string) bool) []int {
	g.mu.RLock()
	defer g.mu.RUnlock()
	theirs := make([]bool, len(g.authors))
	some := false
	for i, a := range g.authors {
		theirs[i] = match(a.written, a.writtenE)
		some = some || theirs[i]
	}
	var out []int
	if !some {
		return out
	}
	for i, a := range g.authorIdx {
		if theirs[a] {
			out = append(out, i)
		}
	}
	return out
}

// Commits returns the commits of up to count rows starting at start. Without the lanes it
// costs next to nothing a row, so a selection of 100,000 rows can be read in one go.
func (g *Graph) Commits(start, count int) []Commit {
	g.mu.RLock()
	defer g.mu.RUnlock()
	start = max(start, 0)
	end := min(start+count, len(g.ids))
	if start >= end {
		return []Commit{}
	}
	out := make([]Commit, 0, end-start)
	for i := start; i < end; i++ {
		c := Commit{
			Index:      i,
			ID:         hex.EncodeToString(g.ids[i][:g.hashLen]),
			Parents:    int(g.parentStart[i+1] - g.parentStart[i]),
			Author:     g.authors[g.authorIdx[i]].name,
			AuthorTime: g.times[i],
			Subject:    g.subjects[i],
		}
		if c.Parents > 0 {
			c.First = hex.EncodeToString(g.parents[g.parentStart[i]][:g.hashLen])
		}
		if _, ok := g.cfg.edge[g.ids[i]]; ok && g.cfg.shallow != 0 {
			c.Edge = true
		}
		out = append(out, c)
	}
	return out
}

// Rows returns up to count rows starting at start, with full edge data: every line of every
// row is a Seg in Up or Down.
func (g *Graph) Rows(start, count int) []Row { return g.rows(start, count, false) }

// Page returns the same rows as Rows, packed for sending to the UI: the lanes that run
// straight through a row are left out of its Up and Down and listed in Pass. In a wide
// history nearly every lane of every row is one of those, other branches' lines on their way
// past. As a Seg in each half they are most of what would be sent (a 200-row page of an
// 800-lane graph is 320,000 of them, 11 MB of JSON), though the UI draws only the few dozen
// columns that fit.
//
// Pass is runs of neighbouring lanes of one kind, in column order: each run is its first
// column, how many lanes, then a colour for each. PassKind has each run's kind.
func (g *Graph) Page(start, count int) []Row { return g.rows(start, count, true) }

func (g *Graph) rows(start, count int, pack bool) []Row {
	g.mu.RLock()
	defer g.mu.RUnlock()
	n := len(g.ids)
	if start < 0 {
		start = 0
	}
	end := min(start+count, n)
	if start >= end {
		return []Row{}
	}

	// The last checkpoint at or before start.
	k := sort.Search(len(g.checkpoints), func(k int) bool { return g.checkpoints[k].row > start }) - 1
	cp := g.checkpoints[k]
	st := cp.unpack(g.parents)
	out := make([]Row, 0, end-start)
	for i := cp.row; i < end; i++ {
		ps := g.parents[g.parentStart[i]:g.parentStart[i+1]]
		merge := g.cfg.merges[int32(i)]
		if i < start {
			step(&st, &g.cfg, g.ids[i], ps, g.parentStart[i], nil, false, merge)
			continue
		}
		// Empty, not nil: the frontend iterates these, and nil marshals to JSON null.
		r := Row{Index: i, Up: []Seg{}, Down: []Seg{}}
		r.Col, r.Color = step(&st, &g.cfg, g.ids[i], ps, g.parentStart[i], &r, pack, merge)
		r.ID = hex.EncodeToString(g.ids[i][:g.hashLen])
		r.Parents = len(ps)
		r.Author = g.authors[g.authorIdx[i]].name
		r.AuthorTime = g.times[i]
		r.Subject = g.subjects[i]
		out = append(out, r)
	}
	return out
}

// step places the commit id with parents ps, advancing st by one row. base is where ps
// starts in Graph.parents. If row is non-nil,
// the segments drawn in this row are recorded in it. It returns the node column and color.
//
// With pack, a lane that isn't this commit's and isn't waiting for it goes in row.Pass, once,
// where otherwise it is a Seg in Up and another in Down (see Page). Such a lane is the same
// in both halves, since a row leaves alone every lane that's waiting for another commit. If a
// new lane were ever started in the column of one, its line is recorded in Up alone, as it is
// unpacked.
//
// Lanes keep their column while active, so lines run straight down; a freed column is
// reused by the next new lane. With pins, the leftmost columns belong to Trunk lanes: a
// Trunk tip takes its column even if a branch above reached it first, its first parent
// always continues there, and other lanes start to the right.
func step(st *state, cfg *layout, id oid, ps []oid, base int32, row *Row, pack bool, merge mergeKind) (col, color int) {
	pins := cfg.pins
	reserved := pins.reserved()
	col = -1
	for i, l := range st.lanes {
		if l.used && l.want == id {
			col = i
			break
		}
	}
	pinCol, isTip := -1, false
	if pins != nil {
		pinCol, isTip = pins.tips[id]
	}
	kind := cfg.tipKind[id]
	switch {
	case isTip && col != pinCol:
		// A Trunk tip: its own column, with any lanes waiting for it converging there.
		for len(st.lanes) <= pinCol {
			st.lanes = append(st.lanes, lane{})
		}
		col = pinCol
		color = pinColor(st, pinCol)
	case col < 0:
		// A branch tip nothing above points to: start a new lane.
		col = st.freeSlot(reserved)
		color = st.newColor()
	default:
		color = st.lanes[col].color
		// A kinded tip starts its kind here, except on a Trunk lane: a release or bot branch
		// sitting on main doesn't make main's older commits its own.
		if kind == 0 || (col < reserved && !isTip) {
			kind = st.lanes[col].kind
		}
	}
	if row != nil {
		row.Kind = cfg.name(kind)
	}
	// Below a shallow clone's edge commit the lanes run on as its parents, which the clone
	// hasn't got: they take the edge's kind, whatever the branch.
	down := kind
	if _, ok := cfg.edge[id]; ok && cfg.shallow != 0 {
		down = cfg.shallow
		if row != nil {
			row.Edge = true
		}
	}

	// Lines entering from above: lanes waiting for this commit converge on the node, the
	// rest pass straight through. Then clear every lane that was waiting for this commit.
	for i, l := range st.lanes {
		if !l.used {
			continue
		}
		if l.want == id {
			if row != nil {
				row.Up = append(row.Up, Seg{From: i, To: col, Color: l.color, Kind: cfg.name(l.kind)})
			}
			st.lanes[i] = lane{}
		} else if row != nil && !pack {
			row.Up = append(row.Up, Seg{From: i, To: i, Color: l.color, Kind: cfg.name(l.kind)})
		}
	}
	// start puts a new lane in a column. Packed, a lane it replaces there has only the top
	// half of its line in this row, which nothing else will record.
	start := func(at int, l lane) {
		if old := st.lanes[at]; pack && row != nil && old.used {
			row.Up = append(row.Up, Seg{From: at, To: at, Color: old.color, Kind: cfg.name(old.kind)})
		}
		st.lanes[at] = l
	}

	// Lines leaving downward: one per parent. A parent another lane already waits for joins
	// that lane; otherwise the first parent continues in this column and others get new lanes.
	var created []int // lanes started by this commit; tiny, so a slice beats a map
	for pi, p := range ps {
		target, tcolor := -1, 0
		if pi == 0 && col < reserved {
			// A Trunk lane holds its column: its first parent continues here even if another
			// lane already waits for it (that lane converges here when the parent arrives).
			target, tcolor = col, color
			// The Up pass cleared this column, so the lane starts again here for the parent.
			if l := st.lanes[col]; !l.used || l.want != p {
				start(target, lane{want: p, pos: base + int32(pi), color: tcolor, kind: down, used: true})
				created = append(created, target)
			}
			if row != nil {
				row.Down = append(row.Down, Seg{From: col, To: target, Color: color, Kind: cfg.name(down)})
			}
			continue
		}
		tkind := uint8(0)
		for i, l := range st.lanes {
			if l.used && l.want == p {
				target, tcolor, tkind = i, l.color, l.kind
				break
			}
		}
		// A back-merge on a Trunk lane, where the Trunk moved up to the branch that took it in:
		// the lane goes on down the branch's first parents, so no Trunk lane is left to reach
		// the commit taken in. The merge keeps its line, as a plain one (#1225).
		if pi > 0 && target < 0 && merge == mergeBack && col < reserved {
			merge = mergePlain
		}
		// A back-merge or a pull takes in a parent that another lane already reaches, so a
		// line to it would only cross every lane between: the commit is a ring instead. So is
		// a branch's merge of a commit a Trunk lane waits for, whatever its subject says. A
		// back-merge of a Trunk commit no lane waits for yet opens no lane down to it either:
		// the Trunk's own lane gets there (#1202). Either way nothing about the lanes changes.
		if pi > 0 && ((target >= 0 && (merge != mergePlain || (col >= reserved && target < reserved))) || (target < 0 && merge == mergeBack)) {
			if row != nil {
				row.Sync = true
			}
			continue
		}
		if target < 0 {
			if pi == 0 {
				// The first parent continues this lane, kind and all.
				target, tcolor, tkind = col, color, down
			} else {
				// A merge's other parents start lanes of no kind, but below the edge.
				target, tcolor = st.freeSlot(max(col+1, reserved)), st.newColor()
				if down != kind {
					tkind = down
				}
			}
			start(target, lane{want: p, pos: base + int32(pi), color: tcolor, kind: tkind, used: true})
			created = append(created, target)
		}
		if row != nil {
			segColor, segKind := tcolor, tkind
			if pi == 0 {
				segColor, segKind = color, down
			}
			row.Down = append(row.Down, Seg{From: col, To: target, Color: segColor, Kind: cfg.name(segKind)})
		}
	}
	if row != nil {
		// A pull is a ring even when its line stays, to a lane of its own.
		if merge != mergePlain {
			row.Sync = true
		}
		last, run := -2, -1 // the column of the lane packed before, and where its run's length is
		for i, l := range st.lanes {
			if !l.used || slices.Contains(created, i) {
				continue
			}
			if !pack {
				row.Down = append(row.Down, Seg{From: i, To: i, Color: l.color, Kind: cfg.name(l.kind)})
				continue
			}
			if kind := cfg.name(l.kind); run < 0 || i != last+1 || row.PassKind[len(row.PassKind)-1] != kind {
				run = len(row.Pass) + 1
				row.Pass = append(row.Pass, i, 0)
				row.PassKind = append(row.PassKind, kind)
			}
			row.Pass[run]++
			row.Pass = append(row.Pass, l.color)
			last = i
		}
		row.Width = len(st.lanes)
		if col+1 > row.Width {
			row.Width = col + 1
		}
	}
	// Drop trailing free lanes so the graph narrows again.
	for len(st.lanes) > 0 && !st.lanes[len(st.lanes)-1].used {
		st.lanes = st.lanes[:len(st.lanes)-1]
	}
	return col, color
}

// pinColor is the colour of a pinned lane: the first Trunk wears colour 0 (the theme's
// rose --lane-0), the others the next colours in turn.
func pinColor(st *state, pinCol int) int {
	if pinCol == 0 {
		return 0
	}
	return st.newColor()
}

// freeSlot returns the first unused lane at or after from, growing the lanes if needed.
// The returned slot is reserved only once the caller assigns it.
func (st *state) freeSlot(from int) int {
	for i := from; i < len(st.lanes); i++ {
		if !st.lanes[i].used {
			return i
		}
	}
	for len(st.lanes) < from {
		st.lanes = append(st.lanes, lane{})
	}
	st.lanes = append(st.lanes, lane{})
	return len(st.lanes) - 1
}

func (st *state) newColor() int {
	c := st.nextColor
	st.nextColor++
	return c
}

// waiting reports whether a lane waits for the commit.
func (st *state) waiting(id oid) bool {
	for _, l := range st.lanes {
		if l.used && l.want == id {
			return true
		}
	}
	return false
}
