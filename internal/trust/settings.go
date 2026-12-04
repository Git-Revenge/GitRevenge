package trust

import (
	_ "embed"
	"fmt"
	"strings"
	"sync"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// settingsText marks every setting git and Git LFS document as harmless or as one to ask
// about. It's the scan's whole idea of what a repository's own config may say: the file's
// first lines say how it reads.
//
//go:embed settings.txt
var settingsText string

// auditedGit is the newest git release whose documented settings have all been looked at and
// given a line in settings.txt. A newer git's new settings are asked about until they have
// been, and TestEverySettingGitDocumentsHasALine lists them.
var auditedGit = git.Version{Major: 2, Minor: 56}

// unknownWhy is said of a setting, in a section git reads, that settings.txt has no line for.
const unknownWhy = "is a setting this version of Git Revenge doesn't know, so it can't say it's harmless"

// How a line of settings.txt takes a setting's subsection.
const (
	subNone    = iota // the setting has no subsection: core.editor
	subAny            // any subsection: remote.<name>.url
	subLiteral        // this one: gpg.ssh.program
	subPrefix         // one that starts so: lfs.extension.<name>.clean
)

// rule is one line of settings.txt.
type rule struct {
	// kind is "ok", "ask" or one of the asks that depend on the value.
	kind string
	why  string
	// all matches every setting in the section: "advice.*".
	all     bool
	subKind int
	// sub is the subsection, or what it starts with, as written.
	sub string
	// variable is the setting's own name in lower case, or "*" for any.
	variable string
}

// rules holds settings.txt by section, in lower case.
type rules map[string][]rule

var settings = sync.OnceValue(func() rules {
	t, err := parseRules(settingsText)
	if err != nil {
		// The file is built into the app; a test reads it.
		panic(err)
	}
	return t
})

// placeholder reports whether part of a setting's name stands for any value: "<name>", "*".
func placeholder(s string) bool {
	return s == "*" || strings.HasPrefix(s, "<") && strings.HasSuffix(s, ">")
}

func parseRules(text string) (rules, error) {
	t := rules{}
	for n, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		kind, rest, ok := strings.Cut(line, " ")
		if !ok {
			return nil, fmt.Errorf("settings.txt line %d: no setting named", n+1)
		}
		pattern, why, _ := strings.Cut(rest, " = ")
		pattern, why = strings.TrimSpace(pattern), strings.TrimSpace(why)
		switch kind {
		case "ok":
		case "ask", "ask:notbool", "ask:true", "ask:false", "ask:nottrue", "ask:bang", "ask:outsidemodules",
			"ask:notplainpath", "ask:notplainkey", "ask:notplainurl":
			if why == "" {
				return nil, fmt.Errorf("settings.txt line %d: %s doesn't say why", n+1, pattern)
			}
		default:
			return nil, fmt.Errorf("settings.txt line %d: unknown kind %q", n+1, kind)
		}
		first, last := strings.Index(pattern, "."), strings.LastIndex(pattern, ".")
		if first <= 0 || last == len(pattern)-1 {
			return nil, fmt.Errorf("settings.txt line %d: %q isn't a setting's name", n+1, pattern)
		}
		section := strings.ToLower(pattern[:first])
		r := rule{kind: kind, why: why, variable: strings.ToLower(pattern[last+1:])}
		if placeholder(r.variable) {
			r.variable = "*"
		}
		switch sub := ""; {
		case first == last && r.variable == "*" && pattern[last+1:] == "*":
			r.all = true
		case first == last:
			r.subKind = subNone
		default:
			sub = pattern[first+1 : last]
			switch i := strings.LastIndex(sub, "."); {
			case placeholder(sub):
				r.subKind = subAny
			case i >= 0 && placeholder(sub[i+1:]):
				r.subKind, r.sub = subPrefix, sub[:i+1]
			default:
				r.subKind, r.sub = subLiteral, sub
			}
		}
		t[section] = append(t[section], r)
	}
	return t, nil
}

// splitKey splits a setting's name as git writes it in a listing: the section and the
// setting in lower case, and between them the subsection as written, which may hold dots.
func splitKey(key string) (section, sub, variable string, ok bool) {
	first, last := strings.Index(key, "."), strings.LastIndex(key, ".")
	if first <= 0 || last == len(key)-1 {
		return "", "", "", false
	}
	section, variable = strings.ToLower(key[:first]), strings.ToLower(key[last+1:])
	if first != last {
		sub = key[first+1 : last]
	}
	return section, sub, variable, true
}

// find returns the line that matches a setting most exactly: one that names the setting over
// one for any setting, then one that names its subsection over one for any.
func (t rules) find(section, sub, variable string) (rule, bool) {
	var best rule
	score := -1
	for _, r := range t[section] {
		s := 0
		if !r.all {
			if r.variable != "*" && r.variable != variable {
				continue
			}
			switch r.subKind {
			case subNone:
				if sub != "" {
					continue
				}
				s = 1
			case subAny:
				if sub == "" {
					continue
				}
				s = 1
			case subPrefix:
				if !strings.HasPrefix(sub, r.sub) || len(sub) == len(r.sub) {
					continue
				}
				s = 2
			case subLiteral:
				if sub != r.sub {
					continue
				}
				s = 3
			}
			if r.variable != "*" {
				s += 4
			}
		}
		if s > score {
			best, score = r, s
		}
	}
	return best, score >= 0
}

// isTrue and isFalse read a value as git reads a boolean. A setting with no value is true.
func isTrue(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "", "true", "yes", "on", "1":
		return true
	}
	return false
}

func isFalse(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "false", "no", "off", "0":
		return true
	}
	return false
}
