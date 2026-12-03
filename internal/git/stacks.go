package git

import (
	"context"
	"maps"
	"slices"
	"strings"
)

// MaxStackCandidates caps how many branches are checked as possible stack parents, and so
// what working out which tips are in which branch's history costs.
const MaxStackCandidates = 100

// maxCommonBase is the most branch tips given to git on its command line to find what they
// all have in common, well within Windows' 32,767 characters with SHA-256 names. With more,
// the history between them is read from their root commits.
const maxCommonBase = 200

// StackParents infers which local branch each local branch is stacked on. B is stacked on
// A when A isn't merged into trunk, A's tip is in B's history (and isn't B's tip too), and
// no other such branch sits between them: A is the nearest. skip leaves out branches that
// can't be parents, such as Trunk branches. trunk "" treats every local branch as unmerged.
//
// It reads the history between the branches once, however many there are, and works out
// which tips are in which branch's history itself. A git process for each candidate held up
// every reload of the graph by a second with two dozen branches (#1227).
func (r *Repo) StackParents(ctx context.Context, trunk string, skip func(name string) bool) (map[string]string, error) {
	args := []string{"for-each-ref", "--format=%(refname:short) %(objectname)"}
	if trunk != "" {
		args = append(args, "--no-merged="+trunk)
	}
	out, err := r.ReadString(ctx, append(args, "refs/heads")...)
	if err != nil {
		return nil, err
	}
	tips := map[string]string{}
	var cands []string
	for line := range strings.Lines(out) {
		name, sha, ok := strings.Cut(strings.TrimSpace(line), " ")
		if !ok {
			continue
		}
		tips[name] = sha
		if skip == nil || !skip(name) {
			cands = append(cands, name)
		}
	}
	slices.Sort(cands)
	cands = cands[:min(len(cands), MaxStackCandidates)]
	parents := map[string]string{}
	if len(cands) == 0 || len(tips) < 2 {
		return parents, nil
	}
	h, err := r.historyBetween(ctx, trunk, tips)
	if err != nil {
		return nil, err
	}

	// containers[A] is every local branch whose history holds A's tip, other than branches
	// sitting exactly on it. Only the unmerged can: a branch merged into trunk that held an
	// unmerged tip would have merged it too.
	containers := map[string]map[string]bool{}
	var wanted []string
	for _, a := range cands {
		containers[a] = map[string]bool{}
		wanted = append(wanted, tips[a])
	}
	h.want(wanted)
	for b, sha := range tips {
		held := h.holds(sha)
		for _, a := range cands {
			if tips[a] != sha && held[tips[a]] {
				containers[a][b] = true
			}
		}
	}

	for b := range tips {
		var under []string
		for _, a := range cands {
			if containers[a][b] {
				under = append(under, a)
			}
		}
		// The nearest: a candidate that no other candidate below b contains.
		for _, a := range under {
			nearest := true
			for _, c := range under {
				if c != a && containers[a][c] {
					nearest = false
					break
				}
			}
			if nearest {
				parents[b] = a
				break
			}
		}
	}
	return parents, nil
}

// branchHistory is the history between some branch tips, read once: the commits that aren't
// in trunk's history, or without a trunk, in every tip's. Commits are numbered in the order
// git lists them.
type branchHistory struct {
	ids     []string
	index   map[string]int32
	parents [][]int32
	// wanted marks the commits holds looks for, and everywhere holds those the history
	// leaves out: they are in every tip's history.
	wanted     []bool
	everywhere []string
	// seen marks the commits a walk has reached, with that walk's number, walk.
	seen []int32
	walk int32
}

// historyBetween reads the history between tips: the commits not merged into trunk, or
// without a trunk, the commits not in every tip's history. A tip it leaves out is in every
// branch's history.
func (r *Repo) historyBetween(ctx context.Context, trunk string, tips map[string]string) (*branchHistory, error) {
	shas := slices.Compact(slices.Sorted(maps.Values(tips)))
	var in strings.Builder
	for _, sha := range shas {
		in.WriteString(sha + "\n")
	}
	if trunk != "" {
		in.WriteString("^" + trunk + "\n")
	} else if len(shas) <= maxCommonBase {
		// What every tip holds can't tell them apart: the walk stops there. With no common
		// commit (unrelated histories), git says nothing and the walk goes on to the roots.
		out, err := r.ReadString(ctx, append([]string{"merge-base", "--octopus", "--all"}, shas...)...)
		if err == nil {
			for _, base := range strings.Fields(out) {
				in.WriteString("^" + base + "\n")
			}
		}
	}
	out, err := r.readCmd(ctx, Cmd{Args: []string{"rev-list", "--parents", "--stdin"}, Stdin: strings.NewReader(in.String())})
	if err != nil {
		return nil, err
	}
	var lines [][]string
	h := &branchHistory{index: map[string]int32{}}
	for line := range strings.Lines(string(out)) {
		f := strings.Fields(line)
		if len(f) == 0 {
			continue
		}
		h.index[f[0]] = int32(len(lines))
		h.ids = append(h.ids, f[0])
		lines = append(lines, f[1:])
	}
	h.parents = make([][]int32, len(lines))
	for i, ps := range lines {
		for _, p := range ps {
			// A parent outside is in trunk's history, or every tip's: no tip between them is
			// below it.
			if j, ok := h.index[p]; ok {
				h.parents[i] = append(h.parents[i], j)
			}
		}
	}
	h.seen = make([]int32, len(lines))
	return h, nil
}

// want sets the commits holds looks for.
func (h *branchHistory) want(shas []string) {
	h.wanted = make([]bool, len(h.ids))
	h.everywhere = nil
	for _, sha := range shas {
		if i, ok := h.index[sha]; ok {
			h.wanted[i] = true
		} else {
			h.everywhere = append(h.everywhere, sha)
		}
	}
}

// holds returns which of the commits wanted are in the history of from, a branch's tip,
// from itself included.
func (h *branchHistory) holds(from string) map[string]bool {
	held := map[string]bool{}
	for _, sha := range h.everywhere {
		held[sha] = true
	}
	start, ok := h.index[from]
	if !ok {
		return held
	}
	h.walk++
	stack := []int32{start}
	h.seen[start] = h.walk
	for len(stack) > 0 {
		i := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if h.wanted[i] {
			held[h.ids[i]] = true
		}
		for _, p := range h.parents[i] {
			if h.seen[p] != h.walk {
				h.seen[p] = h.walk
				stack = append(stack, p)
			}
		}
	}
	return held
}
