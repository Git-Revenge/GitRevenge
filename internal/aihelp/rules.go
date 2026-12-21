package aihelp

import (
	"context"
	"errors"
	"regexp"
	"slices"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// Section is the git config section a repository's own rules live in, one subsection for
// each tool, so they travel with the user's other settings and can be written by hand:
//
//	[gitrevenge-help "Tabnine"]
//	    email = *@tabnine.com
//	    name = Tabnine*
//	    key = Tabnine-Session
//	[gitrevenge-help "Cursor"]
//	    show = none
//
// email, name, key and suffix may each be said several times; email and name take *
// patterns. A rule named as a built-in one adds to it; show = none turns it off. A rule in
// a repository's own config replaces one for the same tool in the global config.
const Section = "gitrevenge-help"

// ShowNone is what "show" says to turn a tool's rule off.
const ShowNone = "none"

// Where a rule comes from.
const (
	BuiltIn = "built-in"
	Local   = "local"
	Global  = "global"
)

// Rule says how to know one tool.
type Rule struct {
	// Tool is the tool's name, Maker who makes it ("" when unknown).
	Tool  string `json:"tool"`
	Maker string `json:"maker"`
	// Emails and Names are patterns (* for any run of characters, letter case ignored) for
	// the tool as a co-author, author or committer.
	Emails []string `json:"emails"`
	Names  []string `json:"names"`
	// Keys are trailer keys that say this tool helped by themselves, whatever their value.
	Keys []string `json:"keys"`
	// Suffixes end a person's name when the tool helped them: Aider's "(aider)".
	Suffixes []string `json:"suffixes"`
	// Off is true when a rule turns the tool off (show = none).
	Off bool `json:"off"`
	// Scope is where the rule comes from: BuiltIn, Local or Global. A built-in rule that
	// config adds to or turns off keeps BuiltIn and says so in Changed.
	Scope   string `json:"scope"`
	Changed string `json:"changed"`
}

// builtIn are the tools known without any config, from what each writes into a commit as
// of December 2026. They are defaults, not a gate: config adds tools, adds to these, or
// turns them off.
var builtIn = []Rule{
	{Tool: "Claude", Maker: "Anthropic", Emails: []string{"noreply@anthropic.com"}},
	{Tool: "Codex", Maker: "OpenAI", Emails: []string{"noreply@openai.com"}},
	{Tool: "Cursor", Maker: "Anysphere", Emails: []string{"cursoragent@cursor.com"}},
	{Tool: "Copilot", Maker: "GitHub", Emails: []string{"copilot@github.com", "*+copilot@users.noreply.github.com"}, Names: []string{"copilot-swe-agent[bot]"}},
	{Tool: "Aider", Maker: "Aider", Emails: []string{"*@aider.chat"}, Suffixes: []string{"(aider)"}},
	{Tool: "Amp", Maker: "Sourcegraph", Emails: []string{"amp@ampcode.com"}, Keys: []string{"Amp-Thread-ID"}},
	{Tool: "Devin", Maker: "Cognition", Names: []string{"devin-ai-integration[bot]"}},
}

// BuiltInRules returns a copy of the rules known without config.
func BuiltInRules() []Rule {
	out := make([]Rule, len(builtIn))
	for i, r := range builtIn {
		r.Emails, r.Names, r.Keys, r.Suffixes = slices.Clone(r.Emails), slices.Clone(r.Names), slices.Clone(r.Keys), slices.Clone(r.Suffixes)
		r.Scope = BuiltIn
		out[i] = r
	}
	return out
}

// Rules are the rules in force for one repository.
type Rules struct {
	rules []Rule
	// offByValue are the ByValue keys, lower-cased, that config turns off: a
	// [gitrevenge-help "Assisted-by"] with show = none.
	offByValue map[string]bool
}

// Defaults returns the built-in rules alone.
func Defaults() Rules { return Combine(nil) }

// Combine returns the built-in rules with config's rules applied: a rule named as a
// built-in one (letter case ignored) adds its patterns to it or, with show = none, turns
// it off; any other rule is a tool of its own. A rule named after one of the ByValue keys
// turns that key's reading off with show = none.
func Combine(config []Rule) Rules {
	rs := Rules{rules: BuiltInRules()}
	for _, c := range config {
		if slices.ContainsFunc(ByValue, func(k string) bool { return strings.EqualFold(k, c.Tool) }) {
			if c.Off {
				if rs.offByValue == nil {
					rs.offByValue = map[string]bool{}
				}
				rs.offByValue[strings.ToLower(c.Tool)] = true
			}
			continue
		}
		i := slices.IndexFunc(rs.rules, func(r Rule) bool { return strings.EqualFold(r.Tool, c.Tool) })
		if i < 0 {
			rs.rules = append(rs.rules, c)
			continue
		}
		r := &rs.rules[i]
		if c.Off {
			r.Off = true
			r.Changed = c.Scope
			continue
		}
		r.Emails = appendNew(r.Emails, c.Emails)
		r.Names = appendNew(r.Names, c.Names)
		r.Keys = appendNew(r.Keys, c.Keys)
		r.Suffixes = appendNew(r.Suffixes, c.Suffixes)
		if c.Maker != "" {
			r.Maker = c.Maker
		}
		if len(c.Emails)+len(c.Names)+len(c.Keys)+len(c.Suffixes) > 0 || c.Maker != "" {
			r.Changed = c.Scope
		}
	}
	return rs
}

// List returns the rules in force, built-in ones first, for showing and for keying
// cached results.
func (rs Rules) List() []Rule {
	return slices.Clone(rs.rules)
}

// Signature is a short text that changes whenever the rules would read a commit
// differently, for keying caches.
func (rs Rules) Signature() string {
	var b strings.Builder
	for _, k := range ByValue {
		if rs.offByValue[strings.ToLower(k)] {
			b.WriteString("!" + strings.ToLower(k) + ";")
		}
	}
	for _, r := range rs.rules {
		if r.Off {
			b.WriteString("!")
		}
		b.WriteString(strings.ToLower(r.Tool))
		for _, l := range [][]string{r.Emails, r.Names, r.Keys, r.Suffixes} {
			b.WriteString("|" + strings.ToLower(strings.Join(l, ",")))
		}
		b.WriteString("|" + r.Maker + ";")
	}
	return b.String()
}

func appendNew(to, more []string) []string {
	for _, m := range more {
		if !slices.ContainsFunc(to, func(t string) bool { return strings.EqualFold(t, m) }) {
			to = append(to, m)
		}
	}
	return to
}

// Load reads the rules in force for a repository: the repository's own config, then the
// global config for tools the repository says nothing about, applied over the built-in
// rules. g may be a Repo opened outside any repository, which reads only the global rules.
func Load(ctx context.Context, g *git.Repo, inRepo bool) (Rules, error) {
	config, err := LoadConfig(ctx, g, inRepo)
	if err != nil {
		return Rules{}, err
	}
	return Combine(config), nil
}

// LoadConfig reads what config says, without the built-in rules: the repository's rules,
// then the global ones for tools the repository doesn't name.
func LoadConfig(ctx context.Context, g *git.Repo, inRepo bool) ([]Rule, error) {
	global, err := read(ctx, g, "--global", Global)
	if err != nil {
		return nil, err
	}
	var out []Rule
	said := map[string]bool{}
	if inRepo {
		local, err := read(ctx, g, "--local", Local)
		if err != nil {
			return nil, err
		}
		for _, r := range local {
			said[strings.ToLower(r.Tool)] = true
			out = append(out, r)
		}
	}
	for _, r := range global {
		if !said[strings.ToLower(r.Tool)] {
			out = append(out, r)
		}
	}
	return out, nil
}

// read returns one config file's rules in file order.
func read(ctx context.Context, g *git.Repo, flag, scope string) ([]Rule, error) {
	out, err := g.Read(ctx, "config", flag, "-z", "--get-regexp", `^`+regexp.QuoteMeta(Section)+`\.`)
	var gerr *git.Error
	// Exit 1: no such keys. A missing global file reads the same way.
	if errors.As(err, &gerr) && gerr.ExitCode == 1 {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var rules []*Rule
	byName := map[string]*Rule{}
	for entry := range strings.SplitSeq(string(out), "\x00") {
		key, value, _ := strings.Cut(entry, "\n")
		first, last := strings.Index(key, "."), strings.LastIndex(key, ".")
		if key == "" || first < 0 || first == last {
			continue
		}
		name, field := key[first+1:last], strings.ToLower(key[last+1:])
		r := byName[strings.ToLower(name)]
		if r == nil {
			r = &Rule{Tool: name, Emails: []string{}, Names: []string{}, Keys: []string{}, Suffixes: []string{}, Scope: scope}
			byName[strings.ToLower(name)] = r
			rules = append(rules, r)
		}
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		switch field {
		case "email":
			r.Emails = appendNew(r.Emails, []string{value})
		case "name":
			r.Names = appendNew(r.Names, []string{value})
		case "key":
			r.Keys = appendNew(r.Keys, []string{value})
		case "suffix":
			r.Suffixes = appendNew(r.Suffixes, []string{value})
		case "maker":
			r.Maker = value
		case "show":
			r.Off = strings.EqualFold(value, ShowNone)
		}
	}
	res := make([]Rule, 0, len(rules))
	for _, r := range rules {
		res = append(res, *r)
	}
	return res, nil
}
