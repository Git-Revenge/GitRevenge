package app

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"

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

// HelpRule is one rule for telling a tool in commits, as Settings shows it (#1370).
type HelpRule struct {
	aihelp.Rule
	// BuiltIn marks one of Git Revenge's own rules, which this repository can add to or turn
	// off but not remove.
	BuiltIn bool `json:"builtIn"`
	// Own is what this repository's config says of the tool, or nil when it says nothing:
	// what Edit and Remove change.
	Own *aihelp.Rule `json:"own"`
	// ConfigKey is how git config names the rule: "gitrevenge-help.Claude".
	ConfigKey string `json:"configKey"`
}

// HelpKeyRule is a trailer key that names a tool by its value, Assisted-by or Generated-by,
// which this repository can turn off.
type HelpKeyRule struct {
	Key       string `json:"key"`
	Off       bool   `json:"off"`
	ConfigKey string `json:"configKey"`
}

// HelpSettings are the rules in force in a repository, for Settings.
type HelpSettings struct {
	// Rules are the built-in rules, then the ones config adds, in that order.
	Rules []HelpRule    `json:"rules"`
	Keys  []HelpKeyRule `json:"keys"`
}

// HelpSettings returns the rules the repository at path tells tools by.
func (a *App) HelpSettings(path string) (HelpSettings, error) {
	out := HelpSettings{Rules: []HelpRule{}, Keys: []HelpKeyRule{}}
	r, err := a.openRepo(path)
	if err != nil {
		return out, err
	}
	ctx := context.Background()
	config, err := aihelp.LoadConfig(ctx, r.Git, true)
	if err != nil {
		return out, err
	}
	own := map[string]*aihelp.Rule{}
	for i := range config {
		if config[i].Scope == aihelp.Local {
			own[strings.ToLower(config[i].Tool)] = &config[i]
		}
	}
	builtIn := map[string]bool{}
	for _, b := range aihelp.BuiltInRules() {
		builtIn[strings.ToLower(b.Tool)] = true
	}
	for _, rule := range aihelp.Combine(config).List() {
		out.Rules = append(out.Rules, HelpRule{Rule: rule, BuiltIn: builtIn[strings.ToLower(rule.Tool)], Own: own[strings.ToLower(rule.Tool)], ConfigKey: aihelp.ConfigKey(rule.Tool)})
	}
	for _, k := range aihelp.ByValue {
		off := false
		for _, c := range config {
			if strings.EqualFold(c.Tool, k) && c.Off {
				off = true
			}
		}
		out.Keys = append(out.Keys, HelpKeyRule{Key: k, Off: off, ConfigKey: aihelp.ConfigKey(k)})
	}
	return out, nil
}

// SetHelpRule writes a tool's rule into the repository's own config, in place of what it said
// of the tool before.
func (a *App) SetHelpRule(path string, rule aihelp.Rule) (HelpSettings, error) {
	return a.changeHelp(path, func(ctx context.Context, g *git.Repo) error { return aihelp.SetRule(ctx, g, rule) })
}

// RemoveHelpRule takes a tool's rule out of the repository's own config. A built-in tool goes
// back to how Git Revenge tells it.
func (a *App) RemoveHelpRule(path, tool string) (HelpSettings, error) {
	return a.changeHelp(path, func(ctx context.Context, g *git.Repo) error { return aihelp.RemoveRule(ctx, g, tool) })
}

// SetHelpRuleOff turns a tool, or Assisted-by or Generated-by, off or on again in the
// repository at path.
func (a *App) SetHelpRuleOff(path, tool string, off bool) (HelpSettings, error) {
	return a.changeHelp(path, func(ctx context.Context, g *git.Repo) error { return aihelp.SetOff(ctx, g, tool, off) })
}

// changeHelp writes a change to the repository's help rules, and has everything read
// through them read again.
func (a *App) changeHelp(path string, change func(context.Context, *git.Repo) error) (HelpSettings, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return HelpSettings{Rules: []HelpRule{}, Keys: []HelpKeyRule{}}, err
	}
	if err := change(context.Background(), r.Git); err != nil {
		empty := HelpSettings{Rules: []HelpRule{}, Keys: []HelpKeyRule{}}
		// git's own failure is told as a write's; a rule that can't be written, in words.
		var gerr *git.Error
		if errors.As(err, &gerr) {
			return empty, writeErr(err)
		}
		return empty, userError(capitalize(err.Error()) + ".")
	}
	a.trailerPins.touch(r.Path)
	a.emit("trailers:rows", r.Path)
	return a.HelpSettings(path)
}
