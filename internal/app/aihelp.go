package app

import (
	"context"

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
