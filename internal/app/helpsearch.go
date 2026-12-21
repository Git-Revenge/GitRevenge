package app

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"sync"

	"github.com/git-revenge/gitrevenge/internal/aihelp"
	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/graph"
	"github.com/git-revenge/gitrevenge/internal/session"
	"github.com/git-revenge/gitrevenge/internal/trailerindex"
)

// Search and filter by help (#1369): has:help finds the commits that say a tool helped,
// help:<tool> those that name one tool, and -has:help those that don't say, which isn't the
// same as no help. The Smart filters panel has a Help group, and the search box offers the
// same, all counted from one helpIndex so the counts agree everywhere.

// HelpKey is the smart filter's key for help: no trailer key can be spelt with a colon, so
// it can't be taken for one. Its values are HelpAny and HelpValue(tool).
const HelpKey = ":help"

// HelpAny is the Help group's value for a commit that says any tool helped.
const HelpAny = "help:"

// HelpKind is the kind of the Help group's values.
const HelpKind trailerindex.Kind = "help"

// HelpValue is the Help group's value for one tool, letter case ignored.
func HelpValue(tool string) string { return HelpAny + strings.ToLower(tool) }

// helpIndex is which commits say which tools helped, as one reading of the trailers and one
// graph read them: from the authors the graph holds and the trailers the reading does.
type helpIndex struct {
	// any is every commit that says a tool helped.
	any map[string]struct{}
	// byTool is the commits that name each tool, by HelpValue.
	byTool map[string]map[string]struct{}
	// tools are the tools, on the most commits first, with what to call them.
	tools []ToolCount

	// What it was worked out from.
	reading *trailerindex.Reading
	gen     uint64
	sig     string
	graph   *graph.Graph
	rows    int
}

// helpIndexes keeps each repository's helpIndex while what it was read from holds.
type helpIndexes struct {
	mu   sync.Mutex
	kept map[string]*helpIndex
}

// helpIndex returns which commits of the repository say which tools helped. It waits for a
// reading of the trailers, as a trailer search does.
func (a *App) helpIndex(ctx context.Context, r *session.Repo) *helpIndex {
	reading := a.trailerReading(ctx, r)
	rules := a.helpRules(ctx, r)
	g, _ := r.Graph()
	rows := 0
	if g != nil {
		rows = g.Len()
	}
	hs := &a.helpIndexes
	hs.mu.Lock()
	if k := hs.kept[r.Path]; k != nil && k.reading == reading && k.gen == readingGen(reading) && k.sig == rules.Signature() && k.graph == g && k.rows == rows {
		hs.mu.Unlock()
		return k
	}
	hs.mu.Unlock()
	idx := readHelp(rules, g, reading)
	idx.reading, idx.gen, idx.sig, idx.graph, idx.rows = reading, readingGen(reading), rules.Signature(), g, rows
	hs.mu.Lock()
	if hs.kept == nil {
		hs.kept = map[string]*helpIndex{}
	}
	hs.kept[r.Path] = idx
	hs.mu.Unlock()
	return idx
}

func readingGen(r *trailerindex.Reading) uint64 {
	if r == nil {
		return 0
	}
	return r.Gen()
}

// readHelp works out a helpIndex: the authors first, each different one asked once, then each
// key a tool can be named in, a pass over the reading for each tool its values name.
func readHelp(rules aihelp.Rules, g *graph.Graph, reading *trailerindex.Reading) *helpIndex {
	idx := &helpIndex{any: map[string]struct{}{}, byTool: map[string]map[string]struct{}{}, tools: []ToolCount{}}
	at := map[string]int{}
	add := func(tool, maker, id string) {
		v := HelpValue(tool)
		set := idx.byTool[v]
		if set == nil {
			set = map[string]struct{}{}
			idx.byTool[v] = set
			at[v] = len(idx.tools)
			idx.tools = append(idx.tools, ToolCount{Tool: tool, Maker: maker})
		}
		if _, ok := set[id]; !ok {
			set[id] = struct{}{}
			idx.tools[at[v]].Commits++
		}
		idx.any[id] = struct{}{}
	}
	if g != nil {
		for _, i := range g.RowsByWrittenAuthor(rules.AuthorSays) {
			name, email := g.WrittenAuthor(i)
			for _, h := range rules.Read(aihelp.Person{Name: name, Email: email}, nil) {
				add(h.Tool, h.Maker, g.ID(i))
			}
		}
	}
	if reading != nil {
		for _, key := range rules.TrailerKeys() {
			// Which tool each of the key's values names, and the tools named.
			named := map[string]string{}
			var tools []aihelp.Help
			for _, v := range reading.Values(key) {
				help := rules.Read(aihelp.Person{}, []git.Trailer{{Key: key, Value: v.Label}})
				if len(help) == 0 {
					continue
				}
				named[v.ID] = help[0].Tool
				if !slices.ContainsFunc(tools, func(h aihelp.Help) bool { return h.Tool == help[0].Tool }) {
					tools = append(tools, help[0])
				}
			}
			for _, h := range tools {
				for _, id := range reading.CommitsWhere(key, func(v trailerindex.Value) bool { return named[v.ID] == h.Tool }) {
					add(h.Tool, h.Maker, id)
				}
			}
		}
	}
	slices.SortStableFunc(idx.tools, func(x, y ToolCount) int {
		return cmp.Or(cmp.Compare(y.Commits, x.Commits), cmp.Compare(x.Tool, y.Tool))
	})
	return idx
}

// commits returns the commits a Help value keeps: HelpAny for any tool, else one tool's.
func (idx *helpIndex) commits(value string) map[string]struct{} {
	if value == HelpAny {
		return idx.any
	}
	return idx.byTool[strings.ToLower(value)]
}

// helpQuery reads a graph search for help: "has:help", "-has:help", "help:claude" and
// "-help:claude", letter case ignored. value is HelpAny or a tool's HelpValue, and not
// that the search is for the commits that don't say.
func helpQuery(query string) (value string, not, ok bool) {
	q := strings.ToLower(strings.TrimSpace(query))
	q, not = strings.CutPrefix(q, "-")
	if q == "has:help" {
		return HelpAny, not, true
	}
	if tool, found := strings.CutPrefix(q, "help:"); found && strings.TrimSpace(tool) != "" {
		return HelpValue(strings.TrimSpace(tool)), not, true
	}
	return "", false, false
}

// isHelpSearch reports whether a help query is one: in a repository whose commits write a
// Help: trailer of their own, "help:<text>" is a search of that trailer unless it names a tool
// a commit says helped.
func (a *App) isHelpSearch(ctx context.Context, r *session.Repo, value string) bool {
	if value == HelpAny || a.helpIndex(ctx, r).byTool[value] != nil {
		return true
	}
	_, theirs := a.trailerReading(ctx, r).Key("help")
	return !theirs
}

// helpSearch is SearchGraph for a help query.
func (a *App) helpSearch(ctx context.Context, r *session.Repo, g *graph.Graph, value string, not bool) graph.SearchResult {
	keep := a.helpIndex(ctx, r).commits(value)
	ids := make([]string, 0, len(keep))
	for id := range keep {
		ids = append(ids, id)
	}
	if not {
		return rowsBut(g, ids, maxSearchRows)
	}
	return rowsOf(g, ids, maxSearchRows)
}

// helpPanelKey is the Smart filters panel's Help group, under a filter q in lower case, as a
// key whose values are "Any tool" and each tool, on the most commits first. ok is false when
// no commit says a tool helped, or q matches nothing of it.
func helpPanelKey(idx *helpIndex, q string) (shown TrailerPanelKey, matches int, ok bool) {
	if len(idx.any) == 0 {
		return shown, 0, false
	}
	key := trailerindex.Key{ID: HelpKey, Label: "Help", Spellings: []trailerindex.Spelling{}, Kind: HelpKind, Commits: len(idx.any), Values: len(idx.tools)}
	values := []trailerindex.Value{{ID: HelpAny, Label: "Any tool", Kind: HelpKind, Commits: len(idx.any)}}
	for _, t := range idx.tools {
		values = append(values, trailerindex.Value{ID: HelpValue(t.Tool), Label: t.Tool, Kind: HelpKind, Commits: t.Commits})
	}
	if q == "" || trailerindex.ContainsFold(key.Label, q) || trailerindex.ContainsFold("ai tool", q) {
		return TrailerPanelKey{Key: key, Top: values}, 1, true
	}
	var top []trailerindex.Value
	for _, v := range values[1:] {
		if trailerindex.ContainsFold(v.Label, q) {
			top = append(top, v)
		}
	}
	return TrailerPanelKey{Key: key, Top: top}, len(top), len(top) > 0
}

// helpSuggestions are the search box's offers for help: "has:help" or "help:" as they're
// typed, and a tool's name, each with its count.
func helpSuggestions(idx *helpIndex, q string) []TrailerSuggestion {
	if len(idx.any) == 0 {
		return nil
	}
	lower := strings.ToLower(strings.TrimSpace(q))
	tool, typedHelp := strings.CutPrefix(lower, "help:")
	var out []TrailerSuggestion
	offer := func(value, label string, n int) {
		out = append(out, TrailerSuggestion{Key: HelpKey, KeyLabel: "Help", Value: value, Label: label, Kind: string(HelpKind), Commits: n})
	}
	// begun says whether what's typed is the start of a word.
	begun := func(word string) bool { return strings.HasPrefix(word, lower) }
	if begun("has:help") || begun("help") || typedHelp && tool == "" {
		offer(HelpAny, "Any tool", len(idx.any))
	}
	for _, t := range idx.tools {
		name := strings.ToLower(t.Tool)
		switch {
		case typedHelp && strings.HasPrefix(name, tool),
			!typedHelp && begun("help"),
			!typedHelp && len(lower) >= 2 && strings.Contains(name, lower):
			offer(HelpValue(t.Tool), t.Tool, t.Commits)
		}
	}
	return out
}

// helpPickLabel is how a Help pick shows on the filter strip, by its value.
func helpPickLabel(idx *helpIndex, value string) string {
	if value == HelpAny {
		return "Any tool"
	}
	for _, t := range idx.tools {
		if HelpValue(t.Tool) == value {
			return t.Tool
		}
	}
	return strings.TrimPrefix(value, HelpAny)
}
