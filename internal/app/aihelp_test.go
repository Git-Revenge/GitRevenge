package app

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/aihelp"
	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func helpLine(help []aihelp.Help) string {
	var out []string
	for _, h := range help {
		out = append(out, h.Tool+"/"+h.Kind+"/"+h.Name)
	}
	return strings.Join(out, ",")
}

// helpOf waits for the graph's rows to carry the help marks want says, by subject, and ""
// for a row with none.
func helpOf(t *testing.T, a *App, path string, want map[string]string) {
	t.Helper()
	var got map[string]string
	for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		page, err := a.GraphRows(path, 0, 50)
		if err != nil {
			t.Fatal(err)
		}
		got = map[string]string{}
		for _, row := range page.Rows {
			got[row.Subject] = helpLine(page.Help[row.ID])
		}
		same := len(got) == len(want)
		for subject, line := range want {
			if got[subject] != line {
				same = false
			}
		}
		if same && !page.Loading {
			return
		}
	}
	t.Fatalf("the rows' help = %v, want %v", got, want)
}

// A commit that says a tool helped says so on its row and in its details; a commit that
// doesn't, and a bot's, say nothing. A rule in the repository's config adds a tool.
func TestHelpMarksOnRowsAndInDetails(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	commitAs(fx, "Ris Adams", "ris@example.com", "a.txt", "With Claude", "Co-authored-by: Claude Opus 5.5 <noreply@anthropic.com>")
	commitAs(fx, "Mo Okafor", "mo@example.com", "b.txt", "Alone")
	commitAs(fx, "Copilot", "198982749+Copilot@users.noreply.github.com", "c.txt", "By the agent", "Co-authored-by: Ris Adams <ris@example.com>")
	commitAs(fx, "dependabot[bot]", "49699333+dependabot[bot]@users.noreply.github.com", "d.txt", "Bump")
	commitAs(fx, "Jo Lin", "jo@example.com", "e.txt", "With Tabnine", "Co-authored-by: Tabnine <agent@tabnine.com>")
	path := openForMap(t, a, fx)
	trailersRead(t, a, path)
	graphRows(t, a, path, 5)

	helpOf(t, a, path, map[string]string{
		"With Claude":  "Claude/trailer/Claude Opus 5.5",
		"Alone":        "",
		"By the agent": "Copilot/author/Copilot",
		"Bump":         "",
		"With Tabnine": "",
	})

	head := strings.TrimSpace(fx.Git("rev-parse", "HEAD~4"))
	info, err := a.CommitDetail(path, head)
	if err != nil {
		t.Fatal(err)
	}
	if helpLine(info.Help) != "Claude/trailer/Claude Opus 5.5" || info.Help[0].Maker != "Anthropic" || info.Help[0].Key != "Co-authored-by" {
		t.Fatalf("the commit's help = %+v", info.Help)
	}
	alone := strings.TrimSpace(fx.Git("rev-parse", "HEAD~3"))
	if info, err := a.CommitDetail(path, alone); err != nil || info.Help == nil || len(info.Help) != 0 {
		t.Fatalf("a commit that says nothing: help = %#v, %v", info.Help, err)
	}

	// A rule in the repository's own config: the app hears its config changed.
	fx.Git("config", "--local", "gitrevenge-help.Tabnine.email", "*@tabnine.com")
	a.trailerPins.touch(path)
	helpOf(t, a, path, map[string]string{
		"With Claude":  "Claude/trailer/Claude Opus 5.5",
		"Alone":        "",
		"By the agent": "Copilot/author/Copilot",
		"Bump":         "",
		"With Tabnine": "Tabnine/trailer/Tabnine",
	})
}

// helpRepo is a history where tools helped some commits: Ris with Claude on two of three,
// Mo with a person, and two commits by Copilot's agent.
func helpRepo(t *testing.T) (*App, *gittest.Repo, string) {
	t.Helper()
	a := newTestApp(t)
	fx := gittest.New(t)
	commitAs(fx, "Ris Adams", "ris@example.com", "a.txt", "One", "Co-authored-by: Claude Opus 5.5 <noreply@anthropic.com>")
	commitAs(fx, "Ris Adams", "ris@example.com", "b.txt", "Two", "Co-authored-by: Claude Fable 5.2 <noreply@anthropic.com>", "Assisted-by: Codex")
	commitAs(fx, "Ris Adams", "ris@example.com", "c.txt", "Three")
	commitAs(fx, "Mo Okafor", "mo@example.com", "d.txt", "Four", "Co-authored-by: Ris Adams <ris@example.com>")
	commitAs(fx, "Copilot", "198982749+Copilot@users.noreply.github.com", "e.txt", "Five", "Co-authored-by: Mo Okafor <mo@example.com>")
	commitAs(fx, "Copilot", "198982749+Copilot@users.noreply.github.com", "f.txt", "Six")
	path := openForMap(t, a, fx)
	graphRows(t, a, path, 6)
	trailersRead(t, a, path)
	return a, fx, path
}

// Tools aren't people (#1368): People names them apart, and the mailmap's suggestions don't
// offer Claude's models as one person.
func TestToolsAreLeftOutOfPeople(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	list, err := a.People(path, PeopleRequest{})
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, p := range list.People {
		names = append(names, p.Name)
	}
	if strings.Join(names, ",") != "Ris Adams,Mo Okafor" || strings.Join(list.Tools, ",") != "Claude,Copilot" {
		t.Fatalf("people = %v, tools = %v", names, list.Tools)
	}
	if list.People[0].Commits != 3 || list.People[0].CoAuthored != 1 || list.People[1].CoAuthored != 1 {
		t.Fatalf("counts = %+v", list.People)
	}
	s, err := a.PeopleSuggestions(path, MailmapText{})
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Offers)+len(s.Shared)+len(s.Apart) != 0 {
		t.Fatalf("suggestions = %+v, want none", s)
	}
}

// A person's card says which tools their commits say helped, and on how many; an agent's card
// says it's the tool.
func TestCardsSayWhatHelpTheCommitsSay(t *testing.T) {
	t.Parallel()
	a, fx, path := helpRepo(t)
	ris, err := a.PersonCard(path, git.Identity{Name: "Ris Adams", Email: "ris@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	h := ris.Help
	if h == nil || h.Said != 2 || h.Of != 3 || len(h.Tools) != 2 || h.Tools[0] != (ToolCount{Tool: "Claude", Maker: "Anthropic", Commits: 2}) || h.Tools[1].Tool != "Codex" || h.Tools[1].Commits != 1 {
		t.Fatalf("Ris's help = %+v", h)
	}
	mo, err := a.PersonCard(path, git.Identity{Name: "Mo Okafor", Email: "mo@example.com"})
	if err != nil || mo.Help == nil || mo.Help.Said != 0 || mo.Help.Of != 1 || len(mo.Help.Tools) != 0 || mo.Tool != "" {
		t.Fatalf("Mo = %+v, %v", mo, err)
	}
	agent, err := a.PersonCard(path, git.Identity{Name: "Copilot", Email: "198982749+Copilot@users.noreply.github.com"})
	if err != nil || agent.Tool != "Copilot" || agent.Help != nil || agent.Commits != 2 {
		t.Fatalf("the agent = %+v, %v", agent, err)
	}
	card, err := a.AuthorCard(path, strings.TrimSpace(fx.Git("rev-parse", "HEAD")))
	if err != nil || card.Tool != "Copilot" {
		t.Fatalf("the agent's commit's card = %+v, %v", card, err)
	}
	card, err = a.AuthorCard(path, strings.TrimSpace(fx.Git("rev-parse", "HEAD~5")))
	if err != nil || card.Tool != "" {
		t.Fatalf("Ris's commit's card = %+v, %v", card, err)
	}
}

// Map Authors counts people: a tool co-author isn't one, and an agent author goes with the bots.
func TestMapAuthorsLeavesToolsOutOfPeople(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	m, err := a.mapAuthorsSince(path, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if m.People != 2 || m.Bots != 1 {
		var names []string
		for _, au := range m.Authors {
			names = append(names, au.Name)
		}
		t.Fatalf("people = %d, bots = %d: %v", m.People, m.Bots, names)
	}
	if ris := mapAuthor(t, m, "Ris Adams"); ris.Authored != 3 || ris.CoAuthored != 1 {
		t.Fatalf("Ris = %+v", ris)
	}
	if agent := mapAuthor(t, m, "Copilot"); !agent.Bot || agent.Commits != 2 {
		t.Fatalf("Copilot = %+v", agent)
	}
}

// The graph search's suggestions offer a person co-author, but not a tool as one.
func TestSearchSuggestionsDontOfferToolsAsPeople(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	for _, q := range []string{"co-authored-by: ", "claude", "anthropic"} {
		got, err := a.TrailerSuggest(path, q, 0)
		if err != nil {
			t.Fatal(err)
		}
		for _, item := range got.Items {
			if strings.Contains(item.Label, "anthropic") {
				t.Errorf("%q offered %+v", q, item)
			}
		}
	}
	got, err := a.TrailerSuggest(path, "co-authored-by: ris", 0)
	if err != nil || len(got.Items) != 1 || got.Items[0].Label != "Ris Adams <ris@example.com>" {
		t.Fatalf("Ris as a co-author = %+v, %v", got, err)
	}
}

// #1370: Settings lists the rules in force with their config keys, and a rule written there,
// or a tool turned off, changes the marks, the search and the people with it.
func TestHelpRulesFromSettings(t *testing.T) {
	t.Parallel()
	a, fx, path := helpRepo(t)
	got, err := a.HelpSettings(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Rules) < 7 || got.Rules[0].Tool != "Claude" || !got.Rules[0].BuiltIn || got.Rules[0].ConfigKey != "gitrevenge-help.Claude" || got.Rules[0].Own != nil {
		t.Fatalf("rules = %+v", got.Rules[:1])
	}
	if len(got.Keys) != 2 || got.Keys[0].Key != "Assisted-by" || got.Keys[0].Off {
		t.Fatalf("keys = %+v", got.Keys)
	}

	// Turning Copilot off takes its marks away, and Codex's Assisted-by with Assisted-by off.
	if _, err := a.SetHelpRuleOff(path, "Copilot", true); err != nil {
		t.Fatal(err)
	}
	if _, err := a.SetHelpRuleOff(path, "Assisted-by", true); err != nil {
		t.Fatal(err)
	}
	helpOf(t, a, path, map[string]string{"One": "Claude/trailer/Claude Opus 5.5", "Two": "Claude/trailer/Claude Fable 5.2", "Three": "", "Four": "", "Five": "", "Six": ""})
	res, err := a.SearchGraph(path, "has:help")
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Rows) != 2 {
		t.Fatalf("has:help with Copilot off: %v", res.Rows)
	}

	// A tool of the repository's own: Mo's commits are made with "Mo's bot", say.
	got, err = a.SetHelpRule(path, aihelp.Rule{Tool: "Okabot", Emails: []string{"mo@example.com"}})
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(got.Rules, func(r HelpRule) bool { return r.Tool == "Okabot" })
	if i < 0 || got.Rules[i].BuiltIn || got.Rules[i].Own == nil || got.Rules[i].Scope != aihelp.Local {
		t.Fatalf("Okabot = %+v", got.Rules)
	}
	if out := fx.Git("config", "--local", "--get", "gitrevenge-help.Okabot.email"); strings.TrimSpace(out) != "mo@example.com" {
		t.Fatalf("config says %q", out)
	}
	helpOf(t, a, path, map[string]string{"One": "Claude/trailer/Claude Opus 5.5", "Two": "Claude/trailer/Claude Fable 5.2", "Three": "", "Four": "Okabot/author/Mo Okafor", "Five": "Okabot/trailer/Mo Okafor", "Six": ""})

	// Taken away again, and turned on again, it's as it was.
	if _, err := a.RemoveHelpRule(path, "okabot"); err != nil {
		t.Fatal(err)
	}
	for _, tool := range []string{"Copilot", "Assisted-by"} {
		if _, err := a.SetHelpRuleOff(path, tool, false); err != nil {
			t.Fatal(err)
		}
	}
	helpOf(t, a, path, map[string]string{"One": "Claude/trailer/Claude Opus 5.5", "Two": "Claude/trailer/Claude Fable 5.2,Codex/trailer/Codex", "Three": "", "Four": "", "Five": "Copilot/author/Copilot", "Six": "Copilot/author/Copilot"})
	if out, _ := fx.TryGit("config", "--local", "--get-regexp", `^gitrevenge-help\.`); strings.TrimSpace(out) != "" {
		t.Fatalf("config left behind: %q", out)
	}

	// A rule that can't be written says why, in words.
	if _, err := a.SetHelpRule(path, aihelp.Rule{Tool: "Nothing"}); err == nil || !strings.Contains(err.Error(), "needs an address") {
		t.Fatalf("an empty rule: %v", err)
	}
}

// The help marks switch is on until it's turned off.
func TestHelpMarksPreference(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	p, err := a.Preferences()
	if err != nil || !p.HelpMarks {
		t.Fatalf("help marks start off: %+v, %v", p.HelpMarks, err)
	}
	p.HelpMarks = false
	if err := a.SetPreference(p, "helpMarks"); err != nil {
		t.Fatal(err)
	}
	if p, _ = a.Preferences(); p.HelpMarks {
		t.Fatal("help marks still on")
	}
}
