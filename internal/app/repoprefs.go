package app

import (
	"context"
	"slices"
	"strings"

	"github.com/git-revenge/gitrevenge/internal/branchkind"
	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/session"
	"github.com/git-revenge/gitrevenge/internal/settings"
)

// KindPatterns are one branch kind's patterns in a repository.
type KindPatterns struct {
	Kind string `json:"kind"`
	// Patterns are the patterns in use: the repository's own, or the defaults.
	Patterns []string `json:"patterns"`
	// Custom is true when the repository overrides the defaults.
	Custom bool `json:"custom"`
	// Defaults are the built-in patterns, for showing and restoring.
	Defaults []string `json:"defaults"`
}

// RepoPreferences are the settings that belong to one repository.
type RepoPreferences struct {
	// Kinds lists every branch kind, in matching order.
	Kinds []KindPatterns `json:"kinds"`
	// Hide lists patterns of branches to leave out of the sidebar and the graph.
	Hide []string `json:"hide"`
	// HideKinds lists kinds whose branches are hidden (the graph's Kinds menu).
	HideKinds []string `json:"hideKinds"`
	// ShowKinds lists the kinds shown in full among those whose lanes otherwise fold to a line
	// a day (see FoldableKinds).
	ShowKinds []string `json:"showKinds"`
	// FoldableKinds are the kinds whose lanes can fold: machine commits, not somebody's work.
	FoldableKinds []string `json:"foldableKinds"`
	// BotAuthors lists patterns of author names and emails that are bots, on top of
	// BuiltInBotAuthor, which always applies.
	BotAuthors []string `json:"botAuthors"`
	// BuiltInBotAuthor is the author pattern that's always a bot, for showing.
	BuiltInBotAuthor string `json:"builtInBotAuthor"`
	CleanupOnPull    bool   `json:"cleanupOnPull"`
	SyncNotes        bool   `json:"syncNotes"`
}

// RepoPreferences returns the settings for the repository at path.
func (a *App) RepoPreferences(path string) (RepoPreferences, error) {
	path = a.repoKey(path)
	m, err := a.sessions()
	if err != nil {
		return RepoPreferences{}, err
	}
	rs := m.Settings().Get().Repo(path)
	out := RepoPreferences{Hide: nonNil(rs.Hide), HideKinds: nonNil(rs.HideKinds), ShowKinds: nonNil(rs.ShowKinds), FoldableKinds: slices.Clone(foldableKinds), BotAuthors: nonNil(rs.BotAuthors), BuiltInBotAuthor: branchkind.BuiltInBotAuthor, CleanupOnPull: rs.CleanupOnPull, SyncNotes: rs.SyncNotes}
	for _, k := range branchkind.Order {
		kp := KindPatterns{Kind: string(k), Defaults: nonNil(branchkind.Defaults[k])}
		if p, ok := rs.Kinds[string(k)]; ok {
			kp.Patterns, kp.Custom = nonNil(p), true
		} else {
			kp.Patterns = kp.Defaults
		}
		out.Kinds = append(out.Kinds, kp)
	}
	return out, nil
}

// repoPrefFields are the RepoPreferences fields that are saved, by their JSON names.
var repoPrefFields = []string{"kinds", "hide", "hideKinds", "botAuthors", "cleanupOnPull", "syncNotes"}

// SetRepoPreferences checks and saves the settings for the repository at path. A kind
// whose patterns equal its defaults is stored as using the defaults, so later changes to
// the defaults reach it. What these preferences don't cover (stack parents, hidden remotes,
// the quiet window, kinds shown in full) stays as it is.
func (a *App) SetRepoPreferences(path string, p RepoPreferences) error {
	return a.saveRepoPreferences(path, p, repoPrefFields)
}

// SetRepoPreference checks and saves one of p's fields for the repository at path, named as
// in JSON, leaving every other setting as it's stored: the settings panel saves each change
// as it's made, while the Kinds menu and the sidebar hide branches.
func (a *App) SetRepoPreference(path string, p RepoPreferences, field string) error {
	if !slices.Contains(repoPrefFields, field) {
		return userError("Unknown setting " + field + ".")
	}
	return a.saveRepoPreferences(path, p, []string{field})
}

// saveRepoPreferences checks the named fields of p and saves them, and only them.
func (a *App) saveRepoPreferences(path string, p RepoPreferences, fields []string) error {
	// What trailers are read through may have changed: the next reading looks again.
	defer a.trailerReadings.touch("")
	if strings.TrimSpace(path) == "" {
		return userError("No repository is open.")
	}
	path = a.repoKey(path)
	has := func(f string) bool { return slices.Contains(fields, f) }
	var kinds map[string][]string
	if has("kinds") {
		for _, kp := range p.Kinds {
			k := branchkind.Kind(kp.Kind)
			if !branchkind.Valid(k) {
				return userError("Unknown branch kind " + kp.Kind + ".")
			}
			pats, err := cleanPatterns(kp.Patterns)
			if err != nil {
				return err
			}
			if !kp.Custom || slices.Equal(pats, branchkind.Defaults[k]) {
				continue
			}
			if kinds == nil {
				kinds = map[string][]string{}
			}
			kinds[string(k)] = pats
		}
	}
	var hide, bots, hideKinds []string
	if has("hide") {
		var err error
		if hide, err = cleanPatterns(p.Hide); err != nil {
			return err
		}
	}
	if has("botAuthors") {
		var err error
		if bots, err = cleanAuthorPatterns(p.BotAuthors); err != nil {
			return err
		}
	}
	if has("hideKinds") {
		for _, k := range p.HideKinds {
			if !branchkind.Valid(branchkind.Kind(k)) {
				return userError("Unknown branch kind " + k + ".")
			}
			if !slices.Contains(hideKinds, k) {
				hideKinds = append(hideKinds, k)
			}
		}
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	err = a.updateRepoSettings(m, path, func(cur *settings.RepoSettings) {
		if has("kinds") {
			cur.Kinds = kinds
		}
		if has("hide") {
			cur.Hide = nilIfEmpty(hide)
		}
		if has("botAuthors") {
			cur.BotAuthors = nilIfEmpty(bots)
		}
		if has("hideKinds") {
			cur.HideKinds = hideKinds
		}
		if has("cleanupOnPull") {
			cur.CleanupOnPull = p.CleanupOnPull
		}
		if has("syncNotes") {
			cur.SyncNotes = p.SyncNotes
		}
	})
	if err != nil {
		return err
	}
	if r := m.Get(path); r != nil {
		r.ReloadGraph()
	}
	return nil
}

// HideBranch hides a branch (named without its remote) in the repository at path, or
// unhides it, by adding or removing that exact name in the hide patterns. Unhiding a branch
// that a wider pattern hides isn't possible here; the error names the pattern to change.
func (a *App) HideBranch(path, name string, hide bool) error {
	path = a.repoKey(path)
	name = strings.TrimSpace(name)
	if err := branchkind.CheckPattern(name); err != nil {
		return userError("Can't hide that branch: " + err.Error() + ".")
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	var wider string
	err = a.updateRepoSettings(m, path, func(rs *settings.RepoSettings) {
		rs.Hide = slices.DeleteFunc(rs.Hide, func(p string) bool { return p == name })
		if hide {
			rs.Hide = append(rs.Hide, name)
		} else {
			for _, p := range rs.Hide {
				if branchkind.Match(p, name) {
					wider = p
				}
			}
		}
	})
	if err != nil {
		return err
	}
	if r := m.Get(path); r != nil {
		r.ReloadGraph()
	}
	if wider != "" {
		return userError(name + " is still hidden by the pattern " + wider + ". Change it in Settings, under This repository.")
	}
	return nil
}

// MarkBranchKind makes a branch (named without its remote) a kind in the repository at
// path, or ordinary when kind is "", by adding its exact name to that kind's patterns and
// taking it out of the others. A kind that was using its defaults keeps them, plus the name.
// If a wider pattern of another kind still claims the branch, the error says which.
func (a *App) MarkBranchKind(path, name, kind string) error {
	path = a.repoKey(path)
	name = strings.TrimSpace(name)
	if err := branchkind.CheckPattern(name); err != nil {
		return userError("Can't mark that branch: " + err.Error() + ".")
	}
	k := branchkind.Kind(kind)
	if k != branchkind.None && !branchkind.Valid(k) {
		return userError("Unknown branch kind " + kind + ".")
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	var result branchkind.Kind
	err = a.updateRepoSettings(m, path, func(rs *settings.RepoSettings) {
		if rs.Kinds == nil {
			rs.Kinds = map[string][]string{}
		}
		for _, o := range branchkind.Order {
			pats, custom := rs.Kinds[string(o)]
			if !custom {
				pats = slices.Clone(branchkind.Defaults[o])
			}
			had := slices.Contains(pats, name)
			pats = slices.DeleteFunc(pats, func(p string) bool { return p == name })
			if o == k {
				pats = append(pats, name)
			}
			if o == k || had {
				if slices.Equal(pats, branchkind.Defaults[o]) {
					delete(rs.Kinds, string(o))
				} else {
					rs.Kinds[string(o)] = pats
				}
			}
		}
		if len(rs.Kinds) == 0 {
			rs.Kinds = nil
		}
		result = session.Rules(*rs).Kind(name)
	})
	if err != nil {
		return err
	}
	if r := m.Get(path); r != nil {
		r.ReloadGraph()
	}
	if result != k {
		return userError(name + " still matches a " + string(result) + " pattern. Change it in Settings, under This repository.")
	}
	return nil
}

// foldableKinds are the kinds whose lanes the graph folds to one line a day: commits a
// machine made, not somebody's work. Folding goes by the lane's kind, never by guessing from
// an author's name.
var foldableKinds = []string{string(branchkind.Bot), string(branchkind.Docs)}

// How the graph shows a kind's branches, as its Kinds menu offers.
const (
	kindShown  = "show"
	kindFolded = "fold"
	kindHidden = "hide"
)

// SetKindView sets how the graph shows every branch of a kind in the repository at path:
// "show" in full, "hide", or "fold", which is how Bot and Docs lanes show unless told
// otherwise: one line a day for each. Other kinds don't fold.
func (a *App) SetKindView(path, kind, view string) error {
	path = a.repoKey(path)
	if !branchkind.Valid(branchkind.Kind(kind)) {
		return userError("Unknown branch kind " + kind + ".")
	}
	folds := slices.Contains(foldableKinds, kind)
	switch view {
	case kindShown, kindHidden:
	case kindFolded:
		if !folds {
			return userError("Only Bot and Docs lanes fold.")
		}
	default:
		return userError("Unknown way to show a kind: " + view + ".")
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	err = a.updateRepoSettings(m, path, func(rs *settings.RepoSettings) {
		rs.HideKinds = slices.DeleteFunc(rs.HideKinds, func(k string) bool { return k == kind })
		rs.ShowKinds = slices.DeleteFunc(rs.ShowKinds, func(k string) bool { return k == kind })
		switch {
		case view == kindHidden:
			rs.HideKinds = append(rs.HideKinds, kind)
		case view == kindShown && folds:
			// Folding is what these kinds do when nothing is said, so showing is what's stored.
			rs.ShowKinds = append(rs.ShowKinds, kind)
		}
	})
	if err != nil {
		return err
	}
	if r := m.Get(path); r != nil {
		r.ReloadGraph()
	}
	return nil
}

// SetStackParent sets the branch a local branch is stacked on, in the repository at path:
// parent names a local branch, "" means not stacked, and auto drops the override so the
// stack is inferred again.
func (a *App) SetStackParent(path, branch, parent string, auto bool) error {
	branch, parent = strings.TrimSpace(branch), strings.TrimSpace(parent)
	if branch == "" || branch == parent {
		return userError("A branch can't be stacked on itself.")
	}
	return a.updateStackParents(path, func(parents map[string]string) {
		if auto {
			delete(parents, branch)
		} else {
			parents[branch] = parent
		}
	})
}

// updateStackParents changes the stack parents set by hand in the repository at path, then
// reloads its graph to show them.
func (a *App) updateStackParents(path string, change func(map[string]string)) error {
	path = a.repoKey(path)
	m, err := a.sessions()
	if err != nil {
		return err
	}
	err = a.updateRepoSettings(m, path, func(rs *settings.RepoSettings) {
		if rs.StackParents == nil {
			rs.StackParents = map[string]string{}
		}
		change(rs.StackParents)
		if len(rs.StackParents) == 0 {
			rs.StackParents = nil
		}
	})
	if err != nil {
		return err
	}
	if r := m.Get(path); r != nil {
		r.ReloadGraph()
	}
	return nil
}

// SetShowHidden shows the hidden branches of the repository at path again, or hides them,
// for this session only.
func (a *App) SetShowHidden(path string, show bool) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	r.SetShowHidden(show)
	return nil
}

// ShowingHidden reports whether the repository at path is showing its hidden branches.
func (a *App) ShowingHidden(path string) (bool, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return false, err
	}
	return r.ShowingHidden(), nil
}

// SetGraphFocus narrows the graph of the repository at path to one branch, or with stack to the
// stack it's in, replacing any branch focus it had. An empty branch ends the branch focus. A
// path focus stays either way (#1059): ClearGraphFocus ends both. It lasts for this session,
// or until the branch goes.
func (a *App) SetGraphFocus(path, branch string, stack bool) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	kept := r.Focus().Path
	if branch == "" {
		r.SetFocus(session.Focus{Path: kept})
		return nil
	}
	refs := r.Refs().All
	known := slices.ContainsFunc(refs, func(ref git.Ref) bool {
		if ref.Kind == git.LocalBranch {
			return ref.Short == branch
		}
		return ref.Kind == git.RemoteBranch && strings.HasSuffix(ref.Short, "/"+branch)
	})
	if !known {
		return userError("There's no branch named " + branch + " to focus on.")
	}
	r.SetFocus(session.Focus{Branch: branch, Stack: stack, Path: kept})
	return nil
}

// SetGraphPath narrows the graph of the repository at path to the commits that changed
// something under a folder or file of it (#1059), as git log -- <target> does, keeping any
// branch focus. A folder ends in a slash. An empty target ends the path focus. It lasts for
// this session.
func (a *App) SetGraphPath(path, target string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	clean, err := focusPath(target)
	if err != nil {
		return err
	}
	f := r.Focus()
	f.Path = clean
	r.SetFocus(f)
	return nil
}

// ClearGraphFocus ends every focus the graph of the repository at path has: a branch and a
// path both.
func (a *App) ClearGraphFocus(path string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	r.SetFocus(session.Focus{})
	return nil
}

// focusPath tidies a folder or file inside the repository for a path focus: forward slashes,
// none at the start, a folder's kept at the end. A path out of the repository is refused.
func focusPath(target string) (string, error) {
	p := strings.ReplaceAll(strings.TrimSpace(target), `\`, "/")
	folder := strings.HasSuffix(p, "/")
	p = strings.Trim(p, "/")
	if p == "" || p == "." {
		return "", nil
	}
	for _, part := range strings.Split(p, "/") {
		if part == "" || part == "." || part == ".." {
			return "", userError("“" + strings.TrimSpace(target) + "” isn't a folder or file inside the repository.")
		}
	}
	if folder {
		p += "/"
	}
	return p, nil
}

// GraphFocus returns what the graph of the repository at path is focused on.
func (a *App) GraphFocus(path string) (session.Focus, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return session.Focus{}, err
	}
	return r.Focus(), nil
}

// repoKey is the path a repository's settings are kept under: its work tree root, so a
// path inside the repository, a symlinked temp folder or a Windows short name all find the
// same settings. A path that isn't a repository is used as it is.
func (a *App) repoKey(path string) string {
	m, err := a.sessions()
	if err != nil {
		return path
	}
	if r := m.Get(path); r != nil {
		return r.Path
	}
	if root, err := m.Resolve(context.Background(), path); err == nil {
		return root
	}
	return path
}

// repoSettings returns the stored settings of the repository at path.
func (a *App) repoSettings(path string) settings.RepoSettings {
	path = a.repoKey(path)
	m, err := a.sessions()
	if err != nil {
		return settings.RepoSettings{Path: path}
	}
	return m.Settings().Get().Repo(path)
}

// branchRules returns the kind and hide rules for the repository at path.
func (a *App) branchRules(path string) branchkind.Rules {
	path = a.repoKey(path)
	m, err := a.sessions()
	if err != nil {
		return branchkind.New(nil, nil)
	}
	return session.Rules(m.Settings().Get().Repo(path))
}

// cleanPatterns trims patterns, drops blanks and duplicates, and checks each one.
func cleanPatterns(in []string) ([]string, error) {
	out := []string{}
	for _, p := range in {
		p = strings.TrimSpace(p)
		if p == "" || slices.Contains(out, p) {
			continue
		}
		if err := branchkind.CheckPattern(p); err != nil {
			return nil, userError("Branch pattern: " + err.Error() + ".")
		}
		out = append(out, p)
	}
	return out, nil
}

// cleanAuthorPatterns trims author patterns, drops blanks, duplicates and the built-in one,
// and checks each one.
func cleanAuthorPatterns(in []string) ([]string, error) {
	out := []string{}
	for _, p := range in {
		p = strings.TrimSpace(p)
		if p == "" || p == branchkind.BuiltInBotAuthor || slices.Contains(out, p) {
			continue
		}
		if err := branchkind.CheckAuthorPattern(p); err != nil {
			return nil, userError("Bot author pattern: " + err.Error() + ".")
		}
		out = append(out, p)
	}
	return out, nil
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return slices.Clone(s)
}

// GraphOutOf is how many commits the history of the repository at path has without its path
// focus, while one narrows the graph (#1060), so the toolbar can say 265 of 1,410. It is 0
// until counted, and with no path focus.
func (a *App) GraphOutOf(path string) (int, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return 0, err
	}
	return r.GraphOutOf(), nil
}

// GraphRenamedFrom is, while the graph of the repository at path is focused on a file, what
// the file was called before the oldest commit here that touched it, when that commit renamed
// it (#1062): the timeline follows no renames, so the window says its history before that
// isn't here, and offers File history, which follows them. It is "" until found, and with none.
func (a *App) GraphRenamedFrom(path string) (string, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return "", err
	}
	return r.GraphRenamedFrom(), nil
}

// nilIfEmpty stores an empty list as none, so it's left out of the settings file.
func nilIfEmpty(list []string) []string {
	if len(list) == 0 {
		return nil
	}
	return list
}
