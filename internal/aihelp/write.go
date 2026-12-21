package aihelp

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// Rules are written to the repository's own config, never the global one (#1370): what one
// repository says of its tools is its own. A global rule is read, and changed by hand.

// patternFields are the fields of a rule that say what it matches, with what they hold.
var patternFields = []string{"email", "name", "key", "suffix", "maker"}

// ConfigKey is how git config names a tool's rule: "gitrevenge-help.Claude".
func ConfigKey(tool string) string { return Section + "." + tool }

// checkTool says what's wrong with a tool's name as a config section, or nil.
func checkTool(tool string) error {
	switch {
	case strings.TrimSpace(tool) == "":
		return errors.New("a rule needs the tool's name")
	case tool != strings.TrimSpace(tool):
		return errors.New("a tool's name can't start or end with a space")
	case strings.ContainsAny(tool, "\"\\\n\r\x00"):
		return fmt.Errorf("%q can't be a tool's name in git config", tool)
	case strings.EqualFold(tool, "assisted-by") || strings.EqualFold(tool, "generated-by"):
		return fmt.Errorf("%q is a trailer key: turn it off instead", tool)
	}
	return nil
}

// checkPattern says what's wrong with one of a rule's patterns, or nil.
func checkPattern(p string) error {
	if strings.TrimSpace(p) == "" || strings.ContainsAny(p, "\n\r\x00") {
		return fmt.Errorf("%q can't be a pattern", p)
	}
	return nil
}

// sectionName returns how the repository's config already spells a tool's section, or
// tool itself when it has none.
func sectionName(ctx context.Context, g *git.Repo, tool string) (string, error) {
	local, err := read(ctx, g, "--local", Local)
	if err != nil {
		return "", err
	}
	for _, r := range local {
		if strings.EqualFold(r.Tool, tool) {
			return r.Tool, nil
		}
	}
	return tool, nil
}

// SetRule writes a tool's rule into the repository's config: what it matches, in place of
// what the repository said of it before. Whether it's off is left as it was (see SetOff).
// A tool the built-in rules don't know needs something to match.
func SetRule(ctx context.Context, g *git.Repo, r Rule) error {
	if err := checkTool(r.Tool); err != nil {
		return err
	}
	all := slices.Concat(r.Emails, r.Names, r.Keys, r.Suffixes)
	for _, p := range all {
		if err := checkPattern(p); err != nil {
			return err
		}
	}
	builtIn := slices.ContainsFunc(builtIn, func(b Rule) bool { return strings.EqualFold(b.Tool, r.Tool) })
	if len(all) == 0 && !builtIn {
		return errors.New("a rule needs an address, a name, a key or a mark on a name to match")
	}
	name, err := sectionName(ctx, g, r.Tool)
	if err != nil {
		return err
	}
	for _, field := range patternFields {
		if err := unsetField(ctx, g, name, field); err != nil {
			return err
		}
	}
	write := func(field string, values []string) error {
		for _, v := range values {
			if _, err := g.Write(ctx, git.Cmd{Args: []string{"config", "--local", "--add", ConfigKey(name) + "." + field, strings.TrimSpace(v)}}); err != nil {
				return err
			}
		}
		return nil
	}
	if r.Maker = strings.TrimSpace(r.Maker); r.Maker != "" {
		if err := write("maker", []string{r.Maker}); err != nil {
			return err
		}
	}
	for _, f := range []struct {
		field  string
		values []string
	}{{"email", r.Emails}, {"name", r.Names}, {"key", r.Keys}, {"suffix", r.Suffixes}} {
		if err := write(f.field, f.values); err != nil {
			return err
		}
	}
	return tidy(ctx, g, name)
}

// RemoveRule takes a tool's rule out of the repository's config, off switch and all. A
// built-in tool goes back to its built-in rule.
func RemoveRule(ctx context.Context, g *git.Repo, tool string) error {
	if err := checkTool(tool); err != nil && !strings.EqualFold(tool, "assisted-by") && !strings.EqualFold(tool, "generated-by") {
		return err
	}
	name, err := sectionName(ctx, g, tool)
	if err != nil {
		return err
	}
	_, err = g.Write(ctx, git.Cmd{Args: []string{"config", "--local", "--remove-section", ConfigKey(name)}})
	var gerr *git.Error
	// No such section: it's gone, as asked.
	if errors.As(err, &gerr) && (gerr.ExitCode == 1 || gerr.ExitCode == 128) {
		return nil
	}
	return err
}

// SetOff turns a tool off for this repository, or on again: "show = none" in its rule. The
// names of the ByValue keys turn off reading those keys.
func SetOff(ctx context.Context, g *git.Repo, tool string, off bool) error {
	byValue := slices.ContainsFunc(ByValue, func(k string) bool { return strings.EqualFold(k, tool) })
	if err := checkTool(tool); err != nil && !byValue {
		return err
	}
	name, err := sectionName(ctx, g, tool)
	if err != nil {
		return err
	}
	if off {
		_, err = g.Write(ctx, git.Cmd{Args: []string{"config", "--local", "--replace-all", ConfigKey(name) + ".show", ShowNone}})
		return err
	}
	if err := unsetField(ctx, g, name, "show"); err != nil {
		return err
	}
	return tidy(ctx, g, name)
}

// unsetField takes every value of one field of a section out of the repository's config.
func unsetField(ctx context.Context, g *git.Repo, name, field string) error {
	_, err := g.Write(ctx, git.Cmd{Args: []string{"config", "--local", "--unset-all", ConfigKey(name) + "." + field}})
	var gerr *git.Error
	// Exit 5: it wasn't set, which is what was asked for.
	if errors.As(err, &gerr) && gerr.ExitCode == 5 {
		return nil
	}
	return err
}

// tidy takes away a section git left empty.
func tidy(ctx context.Context, g *git.Repo, name string) error {
	local, err := read(ctx, g, "--local", Local)
	if err != nil {
		return err
	}
	for _, r := range local {
		if strings.EqualFold(r.Tool, name) {
			return nil
		}
	}
	_, err = g.Write(ctx, git.Cmd{Args: []string{"config", "--local", "--remove-section", ConfigKey(name)}})
	var gerr *git.Error
	if errors.As(err, &gerr) && (gerr.ExitCode == 1 || gerr.ExitCode == 128) {
		return nil
	}
	return err
}
