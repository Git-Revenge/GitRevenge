package aihelp

import (
	"context"
	"os/exec"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// writeRepo is a repository for the writers' tests, and a way to read its config back.
func writeRepo(t *testing.T) (*git.Repo, func() string) {
	t.Helper()
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	fx := gittest.New(t)
	g := git.OpenRepo(git.NewRunner(bin), fx.Dir)
	said := func() string {
		out, err := g.Read(context.Background(), "config", "--local", "--get-regexp", `^gitrevenge-help\.`)
		if err != nil {
			return ""
		}
		return strings.TrimSpace(string(out))
	}
	return g, said
}

// #1370: Settings writes a tool's rule to the repository's own config, in place of what it
// said before, and takes it away whole.
func TestSetRuleWritesTheRepositorysOwnRule(t *testing.T) {
	ctx := context.Background()
	g, said := writeRepo(t)
	if err := SetRule(ctx, g, Rule{Tool: "Tabnine", Maker: "Tabnine", Emails: []string{"*@tabnine.com"}, Keys: []string{"Tabnine-Run"}}); err != nil {
		t.Fatal(err)
	}
	want := "gitrevenge-help.Tabnine.maker Tabnine\ngitrevenge-help.Tabnine.email *@tabnine.com\ngitrevenge-help.Tabnine.key Tabnine-Run"
	if got := said(); got != want {
		t.Fatalf("config:\n%s\nwant\n%s", got, want)
	}
	// An edit replaces what was said, in the spelling already there.
	if err := SetRule(ctx, g, Rule{Tool: "TABNINE", Names: []string{"Tabnine*"}}); err != nil {
		t.Fatal(err)
	}
	if got := said(); got != "gitrevenge-help.Tabnine.name Tabnine*" {
		t.Fatalf("after the edit:\n%s", got)
	}
	rs, err := Load(ctx, g, true)
	if err != nil {
		t.Fatal(err)
	}
	if got := tools(readMsg(rs, Person{Name: "Tabnine Agent"}, "x")); got != "Tabnine/author/Tabnine Agent" {
		t.Errorf("the written rule tells Tabnine: got %q", got)
	}
	if err := RemoveRule(ctx, g, "tabnine"); err != nil {
		t.Fatal(err)
	}
	if got := said(); got != "" {
		t.Fatalf("after removing it: %q", got)
	}
	// Taking away what isn't there is no error.
	if err := RemoveRule(ctx, g, "tabnine"); err != nil {
		t.Fatal(err)
	}
}

func TestSetRuleRefusesWhatCantBeARule(t *testing.T) {
	ctx := context.Background()
	g, said := writeRepo(t)
	for _, r := range []Rule{
		{Tool: ""},
		{Tool: " Spaced "},
		{Tool: `Quo"te`, Emails: []string{"a@b"}},
		{Tool: "Assisted-by", Emails: []string{"a@b"}},
		{Tool: "Nothing"},
		{Tool: "Blank", Emails: []string{"  "}},
	} {
		if err := SetRule(ctx, g, r); err == nil {
			t.Errorf("%+v was written", r)
		}
	}
	// A built-in tool can be given a maker alone.
	if err := SetRule(ctx, g, Rule{Tool: "Claude", Maker: "Anthropic, PBC"}); err != nil {
		t.Fatal(err)
	}
	if got := said(); got != "gitrevenge-help.Claude.maker Anthropic, PBC" {
		t.Fatalf("config: %q", got)
	}
}

// Turning a built-in tool off and on again leaves its added patterns as they were.
func TestSetOffTurnsAToolOffInTheRepository(t *testing.T) {
	ctx := context.Background()
	g, said := writeRepo(t)
	if err := SetRule(ctx, g, Rule{Tool: "Cursor", Keys: []string{"Cursor-Session"}}); err != nil {
		t.Fatal(err)
	}
	if err := SetOff(ctx, g, "cursor", true); err != nil {
		t.Fatal(err)
	}
	if err := SetOff(ctx, g, "Assisted-by", true); err != nil {
		t.Fatal(err)
	}
	rs, err := Load(ctx, g, true)
	if err != nil {
		t.Fatal(err)
	}
	if got := tools(readMsg(rs, ris, "x\n\nCursor-Session: 1\nAssisted-by: Codex")); got != "" {
		t.Errorf("Cursor and Assisted-by are off, got %q", got)
	}
	if err := SetOff(ctx, g, "Cursor", false); err != nil {
		t.Fatal(err)
	}
	if err := SetOff(ctx, g, "assisted-by", false); err != nil {
		t.Fatal(err)
	}
	if got := said(); got != "gitrevenge-help.Cursor.key Cursor-Session" {
		t.Fatalf("after turning them on again:\n%s", got)
	}
}
