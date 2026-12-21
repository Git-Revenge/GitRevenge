package app

import (
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/aihelp"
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
