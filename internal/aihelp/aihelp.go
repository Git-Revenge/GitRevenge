// Package aihelp reads whether a commit says an AI tool helped write it, and which: from a
// co-author trailer that names a known tool's address, from a trailer that says so by its
// key (Assisted-by, Generated-by, Amp-Thread-ID), or from an author that is the tool itself
// or whose name carries its mark.
//
// The committer isn't read. A tool that commits for a person is the author too or names
// itself in a trailer, and the graph keeps only the author of each commit: reading the
// committer would mean a second pass over the history (2.5 minutes on the Linux kernel) and
// a commit marked in the panel but not on its row.
//
// It reads a disclosure, never a detection. A commit that says nothing gets nothing back,
// and that says nothing either way: most tools write no trailer, people turn them off, and
// anyone can add or remove one. Prose in a message's body ("Generated with Claude Code") is
// not read: it isn't a trailer, and a commit that carries it carries the trailer too.
package aihelp

import (
	"strings"

	"github.com/git-revenge/gitrevenge/internal/branchkind"
	"github.com/git-revenge/gitrevenge/internal/git"
)

// How a commit says a tool helped.
const (
	// KindTrailer: a trailer names the tool, so the commit says it helped.
	KindTrailer = "trailer"
	// KindAuthor: the author is the tool, so an agent made the commit.
	KindAuthor = "author"
	// KindName: the author's name carries the tool's mark, as Aider writes
	// "Kit Mendes (aider)". The author is still the person.
	KindName = "name"
)

// Help is one tool a commit says helped.
type Help struct {
	// Tool is the tool by its rule's name ("Claude"), Maker who makes it ("Anthropic"), or
	// "" when no rule says.
	Tool  string `json:"tool"`
	Maker string `json:"maker"`
	// Name is the tool as the commit writes it: "Claude Opus 5.5", which says the model.
	Name string `json:"name"`
	// Kind is how the commit says so: KindTrailer, KindAuthor or KindName.
	Kind string `json:"kind"`
	// Key is the trailer's key as written, or "Author".
	Key string `json:"key"`
	// Value is the trailer's value or the identity, as written, for showing which part of
	// the commit was read.
	Value string `json:"value"`
}

// Person is an author as the commit names them.
type Person struct {
	Name  string
	Email string
}

// ByValue are the trailer keys that say a tool helped by themselves, naming it in their
// value: the Linux kernel's "Assisted-by: AGENT_NAME:MODEL_VERSION [TOOL1] [TOOL2]", and
// "Generated-by: <tool>".
var ByValue = []string{"Assisted-by", "Generated-by"}

// coAuthor is the trailer key whose person may be a tool.
const coAuthor = "co-authored-by"

// Read returns the tools a commit says helped, in the order the commit says them: the
// author, then the trailers. A tool named twice the same way is returned
// once; named in two ways ("Claude Opus 5.5" and "Claude Fable 5.2"), twice.
func (rs Rules) Read(author Person, trailers []git.Trailer) []Help {
	var out []Help
	seen := map[string]bool{}
	add := func(h Help) {
		k := strings.ToLower(h.Tool + "\x00" + h.Name)
		if !seen[k] {
			seen[k] = true
			out = append(out, h)
		}
	}
	if author.Name != "" || author.Email != "" {
		value := ident(author.Name, author.Email)
		if r := rs.identity(author.Name, author.Email); r != nil {
			add(Help{Tool: r.Tool, Maker: r.Maker, Name: displayName(author.Name, r.Tool), Kind: KindAuthor, Key: "Author", Value: value})
		} else if r := rs.marked(author.Name); r != nil {
			add(Help{Tool: r.Tool, Maker: r.Maker, Name: r.Tool, Kind: KindName, Key: "Author", Value: value})
		}
	}
	for _, t := range trailers {
		key := strings.ToLower(t.Key)
		switch {
		case key == coAuthor:
			name, email := SplitPerson(t.Value)
			if r := rs.identity(name, email); r != nil {
				add(Help{Tool: r.Tool, Maker: r.Maker, Name: displayName(name, r.Tool), Kind: KindTrailer, Key: t.Key, Value: t.Value})
			}
		case rs.byValue(key):
			name := valueName(t.Value)
			if name == "" {
				continue
			}
			h := Help{Tool: name, Name: name, Kind: KindTrailer, Key: t.Key, Value: t.Value}
			if r := rs.named(name); r != nil {
				h.Tool, h.Maker = r.Tool, r.Maker
			}
			add(h)
		default:
			if r := rs.keyed(key); r != nil {
				add(Help{Tool: r.Tool, Maker: r.Maker, Name: r.Tool, Kind: KindTrailer, Key: t.Key, Value: t.Value})
			}
		}
	}
	return out
}

// TrailerKeys are the keys whose trailers Read looks at, for asking the trailer index
// about only those.
func (rs Rules) TrailerKeys() []string {
	keys := []string{"Co-authored-by"}
	for _, k := range ByValue {
		if !rs.offByValue[strings.ToLower(k)] {
			keys = append(keys, k)
		}
	}
	for _, r := range rs.rules {
		if !r.Off {
			keys = appendNew(keys, r.Keys)
		}
	}
	return keys
}

// AuthorSays reports whether an author alone says a tool helped: the tool, or its mark on
// a person's name.
func (rs Rules) AuthorSays(name, email string) bool {
	return rs.identity(name, email) != nil || rs.marked(name) != nil
}

// IsTool returns the tool an identity is, by its address or name, or "" for anyone else:
// for telling tools from people. A person whose name carries a tool's mark, as Aider
// writes "(aider)", is still a person.
func (rs Rules) IsTool(name, email string) string {
	if r := rs.identity(name, email); r != nil {
		return r.Tool
	}
	return ""
}

// identity finds the rule whose address or name matches a person, or nil.
func (rs Rules) identity(name, email string) *Rule {
	name, email = strings.ToLower(strings.TrimSpace(name)), strings.ToLower(strings.TrimSpace(email))
	for i := range rs.rules {
		r := &rs.rules[i]
		if r.Off {
			continue
		}
		for _, p := range r.Emails {
			if email != "" && branchkind.Match(strings.ToLower(p), email) {
				return r
			}
		}
		for _, p := range r.Names {
			if name != "" && branchkind.Match(strings.ToLower(p), name) {
				return r
			}
		}
	}
	return nil
}

// marked finds the rule whose mark ends a person's name ("Kit Mendes (aider)"), or nil.
func (rs Rules) marked(name string) *Rule {
	name = strings.ToLower(strings.TrimSpace(name))
	if name == "" {
		return nil
	}
	for i := range rs.rules {
		r := &rs.rules[i]
		if r.Off {
			continue
		}
		for _, s := range r.Suffixes {
			if s = strings.ToLower(strings.TrimSpace(s)); s != "" && strings.HasSuffix(name, s) && len(name) > len(s) {
				return r
			}
		}
	}
	return nil
}

// keyed finds the rule that a trailer key, lower-cased, belongs to, or nil.
func (rs Rules) keyed(key string) *Rule {
	for i := range rs.rules {
		r := &rs.rules[i]
		if r.Off {
			continue
		}
		for _, k := range r.Keys {
			if strings.EqualFold(k, key) {
				return r
			}
		}
	}
	return nil
}

// byValue reports whether a trailer key, lower-cased, names its tool in its value.
func (rs Rules) byValue(key string) bool {
	for _, k := range ByValue {
		if strings.EqualFold(k, key) {
			return !rs.offByValue[strings.ToLower(k)]
		}
	}
	return false
}

// named finds the rule for a tool a trailer names in words: "Claude", "GitHub Copilot",
// "claude-code". The rule's name has to stand as a word of its own in the value.
func (rs Rules) named(value string) *Rule {
	words := strings.FieldsFunc(strings.ToLower(value), func(c rune) bool {
		return (c < 'a' || c > 'z') && (c < '0' || c > '9')
	})
	for i := range rs.rules {
		r := &rs.rules[i]
		if r.Off {
			continue
		}
		tool := strings.ToLower(r.Tool)
		for _, w := range words {
			if w == tool {
				return r
			}
		}
	}
	return nil
}

// valueName is the tool an Assisted-by or Generated-by value names: "Claude:claude-opus-5-5
// coccinelle sparse" is "Claude:claude-opus-5-5" (the agent and its model; what follows are
// other tools used), "GitHub Copilot" is itself, and "Claude <noreply@anthropic.com>" is
// "Claude".
func valueName(value string) string {
	v := strings.TrimSpace(value)
	if i := strings.IndexByte(v, '<'); i >= 0 {
		v = strings.TrimSpace(v[:i])
	}
	if strings.Contains(v, ":") {
		v, _, _ = strings.Cut(v, " ")
	}
	return strings.TrimSpace(v)
}

// displayName is how a tool's person is shown: the name as written, since it says the model,
// or the tool's name when the commit gives none.
func displayName(name, tool string) string {
	if name = strings.TrimSpace(name); name != "" {
		return name
	}
	return tool
}

func ident(name, email string) string {
	if email == "" {
		return name
	}
	return strings.TrimSpace(name + " <" + email + ">")
}

// SplitPerson reads a "Name <email>" value; either part may be missing.
func SplitPerson(value string) (name, email string) {
	value = strings.TrimSpace(value)
	open := strings.LastIndexByte(value, '<')
	if open < 0 || !strings.HasSuffix(value, ">") {
		if strings.Contains(value, "@") && !strings.Contains(value, " ") {
			return "", value
		}
		return value, ""
	}
	return strings.TrimSpace(value[:open]), strings.TrimSpace(value[open+1 : len(value)-1])
}
