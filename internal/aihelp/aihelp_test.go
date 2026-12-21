package aihelp

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// TestMain keeps the user's own git config out of the tests (see gittest.Main).
func TestMain(m *testing.M) { gittest.Main(m) }

var ris = Person{Name: "Ris Adams", Email: "ris@example.com"}

// readMsg is what the rules read in a message's trailers, by an author.
func readMsg(rs Rules, author Person, message string) []Help {
	return rs.Read(author, git.MessageTrailers(message))
}

func tools(help []Help) string {
	var out []string
	for _, h := range help {
		out = append(out, h.Tool+"/"+h.Kind+"/"+h.Name)
	}
	return strings.Join(out, ", ")
}

// Each tool is told by what it writes into a commit, as of December 2026.
func TestEachBuiltInToolIsToldByWhatItWrites(t *testing.T) {
	rs := Defaults()
	cases := []struct {
		name    string
		author  Person
		message string
		want    string
	}{
		{"claude, the model in the name", ris, "feat: tides\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>", "Claude/trailer/Claude Opus 5.5"},
		{"the key in another letter case", ris, "feat: tides\n\nCo-Authored-By: Claude Mythos 5.2 <noreply@anthropic.com>", "Claude/trailer/Claude Mythos 5.2"},
		{"codex", ris, "x\n\nCo-authored-by: Codex <noreply@openai.com>", "Codex/trailer/Codex"},
		{"cursor as co-author", ris, "x\n\nCo-authored-by: Cursor <cursoragent@cursor.com>", "Cursor/trailer/Cursor"},
		{"cursor as author", Person{Name: "Cursor Agent", Email: "cursoragent@cursor.com"}, "x", "Cursor/author/Cursor Agent"},
		{"copilot in vs code", ris, "x\n\nCo-authored-by: Copilot <copilot@github.com>", "Copilot/trailer/Copilot"},
		{"copilot's agent as author", Person{Name: "Copilot", Email: "198982749+Copilot@users.noreply.github.com"}, "x\n\nCo-authored-by: Ris Adams <ris@example.com>", "Copilot/author/Copilot"},
		{"aider's mark on a name", Person{Name: "Kit Mendes (aider)", Email: "kit@example.com"}, "x", "Aider/name/Aider"},
		{"amp's thread", ris, "x\n\nAmp-Thread-ID: https://ampcode.com/threads/T-1", "Amp/trailer/Amp"},
		{"amp as co-author and thread, once", ris, "x\n\nCo-authored-by: Amp <amp@ampcode.com>\nAmp-Thread-ID: https://ampcode.com/threads/T-1", "Amp/trailer/Amp"},
		{"devin as author", Person{Name: "devin-ai-integration[bot]", Email: "158243242+devin-ai-integration[bot]@users.noreply.github.com"}, "x", "Devin/author/devin-ai-integration[bot]"},
		{"the kernel's assisted-by", ris, "x\n\nAssisted-by: Claude:claude-opus-5-5 coccinelle sparse", "Claude/trailer/Claude:claude-opus-5-5"},
		{"generated-by names a tool in words", ris, "x\n\nGenerated-by: GitHub Copilot", "Copilot/trailer/GitHub Copilot"},
		{"assisted-by names a tool with no rule", ris, "x\n\nAssisted-by: Gemini CLI", "Gemini CLI/trailer/Gemini CLI"},
	}
	for _, c := range cases {
		if got := tools(readMsg(rs, c.author, c.message)); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

// Nothing is read into a commit that doesn't say: people, bots, prose, the subject.
func TestACommitThatDoesntSayGetsNothing(t *testing.T) {
	rs := Defaults()
	for name, c := range map[string]struct {
		author  Person
		message string
	}{
		"a person co-author":      {ris, "x\n\nCo-authored-by: Mo Okafor <mo@example.com>"},
		"dependabot as author":    {Person{Name: "dependabot[bot]", Email: "49699333+dependabot[bot]@users.noreply.github.com"}, "chore(deps): bump vite"},
		"dependabot co-author":    {ris, "x\n\nCo-authored-by: dependabot[bot] <support@github.com>"},
		"prose in the body":       {ris, "x\n\nGenerated with [Claude Code](https://claude.com/claude-code)"},
		"a subject like a key":    {ris, "Co-authored-by: Claude <noreply@anthropic.com>"},
		"aider as the whole name": {Person{Name: "(aider)"}, "x"},
		"an empty assisted-by":    {ris, "x\n\nAssisted-by: \nSigned-off-by: Ris Adams <ris@example.com>"},
	} {
		if got := readMsg(rs, c.author, c.message); len(got) != 0 {
			t.Errorf("%s: got %s, want nothing", name, tools(got))
		}
	}
}

// A person beside a tool leaves the tool alone, and two models of one tool are two lines.
func TestToolsAmongPeopleInOrder(t *testing.T) {
	msg := "x\n\nCo-authored-by: Mo Okafor <mo@example.com>\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>\nCo-authored-by: Claude Fable 5.2 <noreply@anthropic.com>\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>"
	got := readMsg(Defaults(), ris, msg)
	if tools(got) != "Claude/trailer/Claude Opus 5.5, Claude/trailer/Claude Fable 5.2" {
		t.Fatalf("got %s", tools(got))
	}
	if got[0].Maker != "Anthropic" || got[0].Key != "Co-authored-by" || got[0].Value != "Claude Opus 5.5 <noreply@anthropic.com>" {
		t.Fatalf("first = %+v", got[0])
	}
}

// Config adds tools, adds to built-in ones, and turns them off.
func TestCombineAddsExtendsAndTurnsOff(t *testing.T) {
	rs := Combine([]Rule{
		{Tool: "Tabnine", Emails: []string{"*@tabnine.com"}, Scope: Local},
		{Tool: "claude", Emails: []string{"bot@claude.example"}, Scope: Global},
		{Tool: "Cursor", Off: true, Scope: Local},
		{Tool: "Assisted-by", Off: true, Scope: Local},
	})
	cases := map[string]string{
		"x\n\nCo-authored-by: Tabnine <agent@tabnine.com>":     "Tabnine/trailer/Tabnine",
		"x\n\nCo-authored-by: Claude <bot@claude.example>":     "Claude/trailer/Claude",
		"x\n\nCo-authored-by: Claude <noreply@anthropic.com>":  "Claude/trailer/Claude",
		"x\n\nCo-authored-by: Cursor <cursoragent@cursor.com>": "",
		"x\n\nAssisted-by: Claude:claude-opus-5-5":             "",
		"x\n\nGenerated-by: Codex":                             "Codex/trailer/Codex",
	}
	for msg, want := range cases {
		if got := tools(readMsg(rs, ris, msg)); got != want {
			t.Errorf("%q: got %q, want %q", msg, got, want)
		}
	}
	if rs.Signature() == Defaults().Signature() {
		t.Fatal("the signature didn't change with the rules")
	}
	list := rs.List()
	if list[0].Tool != "Claude" || list[0].Changed != Global || list[2].Tool != "Cursor" || !list[2].Off {
		t.Fatalf("list = %+v", list[:3])
	}
}

// The keys asked of the trailer index follow the rules.
func TestTrailerKeys(t *testing.T) {
	if got := strings.Join(Defaults().TrailerKeys(), ","); got != "Co-authored-by,Assisted-by,Generated-by,Amp-Thread-ID" {
		t.Fatalf("keys = %s", got)
	}
	rs := Combine([]Rule{{Tool: "Amp", Off: true}, {Tool: "Generated-by", Off: true}})
	if got := strings.Join(rs.TrailerKeys(), ","); got != "Co-authored-by,Assisted-by" {
		t.Fatalf("keys = %s", got)
	}
}

// Rules are read from git config, the repository's before the global ones for the same tool.
func TestLoadReadsBothConfigsLocalFirst(t *testing.T) {
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	global := filepath.Join(t.TempDir(), "gitconfig")
	conf := "[gitrevenge-help \"Tabnine\"]\n\temail = *@tabnine.com\n[gitrevenge-help \"Windsurf\"]\n\tname = Windsurf*\n"
	if err := os.WriteFile(global, []byte(conf), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_CONFIG_GLOBAL", global)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	fx := gittest.New(t)
	fx.Git("config", "--local", "gitrevenge-help.tabnine.show", "none")
	fx.Git("config", "--local", "--add", "gitrevenge-help.Cursor.key", "Cursor-Session")
	g := git.OpenRepo(git.NewRunner(bin), fx.Dir)

	config, err := LoadConfig(context.Background(), g, true)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, r := range config {
		got = append(got, r.Tool+":"+r.Scope)
	}
	if strings.Join(got, ",") != "tabnine:local,Cursor:local,Windsurf:global" {
		t.Fatalf("config rules = %v", got)
	}
	rs, err := Load(context.Background(), g, true)
	if err != nil {
		t.Fatal(err)
	}
	if got := tools(readMsg(rs, ris, "x\n\nCo-authored-by: Tabnine <a@tabnine.com>")); got != "" {
		t.Errorf("Tabnine is off in the repository, got %q", got)
	}
	if got := tools(readMsg(rs, ris, "x\n\nCursor-Session: 42")); got != "Cursor/trailer/Cursor" {
		t.Errorf("Cursor's added key: got %q", got)
	}
	if got := tools(readMsg(rs, Person{Name: "Windsurf Agent"}, "x")); got != "Windsurf/author/Windsurf Agent" {
		t.Errorf("global Windsurf: got %q", got)
	}
	// Outside a repository only the global rules count.
	outside, err := LoadConfig(context.Background(), g, false)
	if err != nil || len(outside) != 2 {
		t.Fatalf("outside = %v, %v", outside, err)
	}
}

func TestSplitPerson(t *testing.T) {
	for in, want := range map[string]string{
		"Claude Opus 5.5 <noreply@anthropic.com>": "Claude Opus 5.5|noreply@anthropic.com",
		"noreply@anthropic.com":                   "|noreply@anthropic.com",
		"Claude":                                  "Claude|",
		"<amp@ampcode.com>":                       "|amp@ampcode.com",
	} {
		n, e := SplitPerson(in)
		if n+"|"+e != want {
			t.Errorf("%q: got %q", in, n+"|"+e)
		}
	}
}
