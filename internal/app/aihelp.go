package app

import (
	"cmp"
	"context"
	"slices"

	"github.com/git-revenge/gitrevenge/internal/aihelp"
	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/graph"
	"github.com/git-revenge/gitrevenge/internal/session"
	"github.com/git-revenge/gitrevenge/internal/trailerindex"
)

// A commit can say an AI tool helped write it: a co-author trailer naming a known tool's
// address, an Assisted-by or Generated-by trailer, or an author that is the tool. The graph
// marks such rows and the commit panel says which tool. It reads a disclosure only: a commit
// that says nothing is marked with nothing, and that says nothing either way (ADR to come
// with #1371).

// helpRules returns the rules in force for telling a tool in the repository's commits: the
// built-in ones with what its git config says. Kept until a config changes, like the
// trailer rules.
func (a *App) helpRules(ctx context.Context, r *session.Repo) aihelp.Rules {
	ps := &a.trailerPins
	ps.mu.Lock()
	rules, ok := ps.help[r.Path]
	ps.mu.Unlock()
	if ok {
		return rules
	}
	rules, err := aihelp.Load(ctx, r.Git, true)
	if err != nil {
		// A config that can't be read leaves the built-in rules, and is asked again next time.
		return aihelp.Defaults()
	}
	ps.mu.Lock()
	if ps.help == nil {
		ps.help = map[string]aihelp.Rules{}
	}
	ps.help[r.Path] = rules
	ps.mu.Unlock()
	return rules
}

// rowHelp returns what the tools some rows' commits say helped, by commit id: from each
// row's author, which the graph holds, and from its trailers, which the trailer reading
// holds. A commit that says nothing isn't in it. Like rowChips it never waits for a reading:
// until there is one, only authors count, and "trailers:rows" says when to ask again.
func (a *App) rowHelp(r *session.Repo, g *graph.Graph, rows []graph.Row, reading *trailerindex.Reading) map[string][]aihelp.Help {
	rules := a.helpRules(context.Background(), r)
	keys := rules.TrailerKeys()
	var out map[string][]aihelp.Help
	for _, row := range rows {
		name, email := g.WrittenAuthor(row.Index)
		var trailers []git.Trailer
		if reading != nil {
			for _, c := range reading.Chips(row.ID, keys) {
				trailers = append(trailers, git.Trailer{Key: c.KeyLabel, Value: c.Label})
			}
		}
		if help := rules.Read(aihelp.Person{Name: name, Email: email}, trailers); len(help) > 0 {
			if out == nil {
				out = map[string][]aihelp.Help{}
			}
			out[row.ID] = help
		}
	}
	return out
}

// commitHelp returns the tools a commit says helped, read from the commit itself: its
// author as written and its trailers.
func (a *App) commitHelp(ctx context.Context, r *session.Repo, c git.CommitDetail) []aihelp.Help {
	help := a.helpRules(ctx, r).Read(aihelp.Person{Name: c.Author.Name, Email: c.Author.Email}, c.Trailers)
	if help == nil {
		help = []aihelp.Help{}
	}
	return help
}

// toolOf returns how to tell a tool from a person in the repository's commits: the tool an
// identity is, or "" for a person (#1368).
func (a *App) toolOf(r *session.Repo) func(name, email string) string {
	return a.helpRules(context.Background(), r).IsTool
}

// ToolCount is one tool someone's commits say helped, and on how many.
type ToolCount struct {
	Tool    string `json:"tool"`
	Maker   string `json:"maker"`
	Commits int    `json:"commits"`
}

// PersonHelp is what someone's commits say about AI tools' help, for the card about them.
type PersonHelp struct {
	// Tools are the tools their commits say helped, on the most commits first.
	Tools []ToolCount `json:"tools"`
	// Said is how many of their commits say any tool helped, of the Of commits of theirs the
	// graph holds. The rest say nothing either way.
	Said int `json:"said"`
	Of   int `json:"of"`
}

// personHelp reads what the commits the graph holds by who say about tools' help: from the
// same author and trailers the rows' marks are read from, so the card and the rows agree.
// Nil while there's no graph, or no reading of the trailers.
func (a *App) personHelp(ctx context.Context, r *session.Repo, m *git.Mailmap, who git.Identity) *PersonHelp {
	g, _ := r.Graph()
	if g == nil {
		return nil
	}
	reading := a.trailerReading(ctx, r)
	if reading == nil {
		return nil
	}
	rules := a.helpRules(ctx, r)
	keys := rules.TrailerKeys()
	rows := g.RowsByWrittenAuthor(func(name, email string) bool {
		shown, _ := m.Resolve(git.Identity{Name: name, Email: email})
		return shown == who
	})
	out := &PersonHelp{Tools: []ToolCount{}, Of: len(rows)}
	at := map[string]int{}
	for _, i := range rows {
		name, email := g.WrittenAuthor(i)
		var trailers []git.Trailer
		for _, c := range reading.Chips(g.ID(i), keys) {
			trailers = append(trailers, git.Trailer{Key: c.KeyLabel, Value: c.Label})
		}
		help := rules.Read(aihelp.Person{Name: name, Email: email}, trailers)
		if len(help) == 0 {
			continue
		}
		out.Said++
		counted := map[string]bool{}
		for _, h := range help {
			if counted[h.Tool] {
				continue
			}
			counted[h.Tool] = true
			k, ok := at[h.Tool]
			if !ok {
				k = len(out.Tools)
				at[h.Tool] = k
				out.Tools = append(out.Tools, ToolCount{Tool: h.Tool, Maker: h.Maker})
			}
			out.Tools[k].Commits++
		}
	}
	slices.SortStableFunc(out.Tools, func(x, y ToolCount) int { return cmp.Compare(y.Commits, x.Commits) })
	return out
}
