package app

import (
	"fmt"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/trailerindex"
)

func TestHelpQuery(t *testing.T) {
	for q, want := range map[string]string{
		"has:help":       "help: false",
		" HAS:Help ":     "help: false",
		"-has:help":      "help: true",
		"help:Claude":    "help:claude false",
		"-help:codex":    "help:codex true",
		"help: copilot ": "help:copilot false",
		"help:":          "no",
		"has:helper":     "no",
		"helpful":        "no",
		"has:note":       "no",
	} {
		value, not, ok := helpQuery(q)
		got := "no"
		if ok {
			got = fmt.Sprintf("%s %v", value, not)
		}
		if got != want {
			t.Errorf("%q: got %q, want %q", q, got, want)
		}
	}
}

// The search forms find what the rows' marks say (helpRepo: Claude on Ris's One and Two,
// Codex on Two, Copilot's agent the author of Five and Six; Three and Four say nothing).
func TestSearchByHelp(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	subjects := func(q string) string {
		t.Helper()
		res, err := a.SearchGraph(path, q)
		if err != nil {
			t.Fatal(err)
		}
		page, err := a.GraphRows(path, 0, 10)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, i := range res.Rows {
			out = append(out, page.Rows[i].Subject)
		}
		if res.Total != len(out) {
			t.Fatalf("%q: total %d, rows %v", q, res.Total, out)
		}
		return strings.Join(out, ",")
	}
	for q, want := range map[string]string{
		"has:help":     "Six,Five,Two,One",
		"help:claude":  "Two,One",
		"help:CODEX":   "Two",
		"help:copilot": "Six,Five",
		"-has:help":    "Four,Three",
		"-help:claude": "Six,Five,Four,Three",
		"help:gemini":  "",
	} {
		if got := subjects(q); got != want {
			t.Errorf("%q found %q, want %q", q, got, want)
		}
	}
}

// The Smart filters panel's Help group counts what the search finds, and filters by it.
func TestHelpGroupInThePanelAndTheFilter(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	panel, err := a.TrailerPanel(path, "", 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(panel.Keys) == 0 || panel.Keys[0].Key.ID != HelpKey || panel.Keys[0].Key.Commits != 4 {
		t.Fatalf("the first key = %+v", panel.Keys)
	}
	var got []string
	for _, v := range panel.Keys[0].Top {
		got = append(got, fmt.Sprintf("%s=%d", v.Label, v.Commits))
	}
	if strings.Join(got, ",") != "Any tool=4,Claude=2,Copilot=2,Codex=1" {
		t.Fatalf("the Help group = %v", got)
	}
	// A filter by the panel's narrower: a tool's name finds its row.
	narrow, err := a.TrailerPanel(path, "codex", 0)
	if err != nil || len(narrow.Keys) == 0 || narrow.Keys[0].Key.ID != HelpKey || len(narrow.Keys[0].Top) != 1 || narrow.Keys[0].Top[0].Label != "Codex" {
		t.Fatalf("narrowed to codex = %+v, %v", narrow.Keys, err)
	}
	more, err := a.TrailerMore(path, HelpKey, "", 50)
	if err != nil || len(more.Top) != 4 {
		t.Fatalf("more of Help = %+v, %v", more, err)
	}

	state, err := a.SetTrailerFilter(path, []trailerindex.Pick{{Key: HelpKey, Value: HelpValue("Claude")}}, true)
	if err != nil || state.Kept != 2 || len(state.Picks) != 1 || state.Picks[0].KeyLabel != "Help" || state.Picks[0].ValueLabel != "Claude" || state.Picks[0].Kind != string(HelpKind) {
		t.Fatalf("filtered to Claude = %+v, %v", state, err)
	}
	// Two tools are either-or, as two values of one key are.
	state, err = a.SetTrailerFilter(path, []trailerindex.Pick{{Key: HelpKey, Value: HelpValue("claude")}, {Key: HelpKey, Value: HelpValue("copilot")}}, true)
	if err != nil || state.Kept != 4 {
		t.Fatalf("Claude or Copilot = %+v, %v", state, err)
	}
	// With a trailer picked as well, both must hold.
	state, err = a.SetTrailerFilter(path, []trailerindex.Pick{{Key: HelpKey, Value: HelpAny}, {Key: "co-authored-by", Value: "person:Mo Okafor <mo@example.com>"}}, true)
	if err != nil || state.Kept != 1 || state.Picks[0].ValueLabel != "Any tool" {
		t.Fatalf("any tool with Mo = %+v, %v", state, err)
	}
	if state, err = a.SetTrailerFilter(path, nil, true); err != nil || len(state.Picks) != 0 {
		t.Fatalf("cleared = %+v, %v", state, err)
	}
}

// The search box offers help as it's typed, with the same counts.
func TestHelpSuggestions(t *testing.T) {
	t.Parallel()
	a, _, path := helpRepo(t)
	offered := func(q string) string {
		t.Helper()
		got, err := a.TrailerSuggest(path, q, 0)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, item := range got.Items {
			if item.Key == HelpKey {
				out = append(out, fmt.Sprintf("%s=%d", item.Label, item.Commits))
			}
		}
		return strings.Join(out, ",")
	}
	for q, want := range map[string]string{
		"has:h":   "Any tool=4",
		"help":    "Any tool=4,Claude=2,Copilot=2,Codex=1",
		"help:":   "Any tool=4,Claude=2,Copilot=2,Codex=1",
		"help:co": "Copilot=2,Codex=1",
		"claude":  "Claude=2",
		"c":       "",
		"mo":      "",
	} {
		if got := offered(q); got != want {
			t.Errorf("%q offered %q, want %q", q, got, want)
		}
	}
}
