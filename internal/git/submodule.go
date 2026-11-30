package git

import (
	"context"
	"errors"
	"slices"
	"strings"
)

// Submodule is one submodule and its state.
type Submodule struct {
	Path string `json:"path"`
	// Commit is the commit currently checked out (or recorded, when not initialized).
	Commit string `json:"commit"`
	// State is "ok", "uninitialized", "modified" (checked-out commit differs from the one
	// recorded in the superproject), "conflict", or SubmoduleNested.
	State string `json:"state"`
	// Describe is git's description of the commit, e.g. "v1.2-3-gabc" or "heads/main".
	Describe string `json:"describe"`
}

// SubmoduleNested is the state of a folder that is a repository of its own, recorded in the
// index as a submodule is, with no entry in .gitmodules: what `git add` of such a folder
// leaves, with a warning. git's submodule commands refuse to go on when they meet one.
const SubmoduleNested = "nested"

// Submodules lists submodules recursively, and the nested repositories that .gitmodules
// doesn't name (SubmoduleNested), which git submodule status stops at (#1176).
func (r *Repo) Submodules(ctx context.Context) ([]Submodule, error) {
	// Raw output: the first column is a status flag, and " " (up to date) is significant,
	// so the output must not be trimmed.
	out, err := r.Read(ctx, "submodule", "status", "--recursive")
	if err == nil {
		return parseSubmodules(out), nil
	}
	if !noSubmoduleMapping(err) {
		return nil, err
	}
	return r.submodulesByPath(ctx)
}

// noSubmoduleMapping reports whether git stopped at a submodule path .gitmodules doesn't name.
func noSubmoduleMapping(err error) bool {
	var gerr *Error
	return errors.As(err, &gerr) && strings.Contains(gerr.Stderr, "no submodule mapping found in .gitmodules")
}

func parseSubmodules(out []byte) []Submodule {
	subs := []Submodule{}
	for line := range strings.SplitSeq(strings.TrimRight(string(out), "\r\n"), "\n") {
		line = strings.TrimRight(line, "\r")
		if s, ok := parseSubmoduleLine(line); ok {
			subs = append(subs, s)
		}
	}
	return subs
}

// submodulesByPath lists a repository's submodules when some path the index records as one
// has no entry in .gitmodules: git is asked about the paths that have one, and the others
// are listed as the nested repositories they are, at the commit the index records.
func (r *Repo) submodulesByPath(ctx context.Context) ([]Submodule, error) {
	mapped, subs, err := r.recordedSubmodules(ctx)
	if err != nil {
		return nil, err
	}
	if len(mapped) > 0 {
		status := func(args ...string) ([]byte, error) {
			return r.readCmd(ctx, Cmd{Args: append(append([]string{"submodule", "status"}, args...), mapped...), Env: []string{"GIT_LITERAL_PATHSPECS=1"}})
		}
		out, err := status("--recursive", "--")
		if noSubmoduleMapping(err) {
			// One of them holds a nested repository of its own: without what's inside them.
			out, err = status("--")
		}
		if err != nil {
			return nil, err
		}
		subs = append(subs, parseSubmodules(out)...)
	}
	slices.SortFunc(subs, func(a, b Submodule) int { return strings.Compare(a.Path, b.Path) })
	return subs, nil
}

// recordedSubmodules sorts the paths the index records as repositories of their own: mapped
// are the ones .gitmodules names, the submodules proper, and nested the ones it doesn't.
func (r *Repo) recordedSubmodules(ctx context.Context) (mapped []string, nested []Submodule, err error) {
	recorded, err := r.readCmd(ctx, Cmd{Args: []string{"ls-files", "--stage", "-z"}})
	if err != nil {
		return nil, nil, err
	}
	// Exits 1 when .gitmodules is missing or names no paths: then none is a submodule by name.
	named := map[string]bool{}
	listed, _ := r.readCmd(ctx, Cmd{Args: []string{"config", "--file", ".gitmodules", "-z", "--get-regexp", `^submodule\..*\.path$`}})
	for entry := range strings.SplitSeq(string(listed), "\x00") {
		if _, path, ok := strings.Cut(entry, "\n"); ok {
			named[path] = true
		}
	}
	nested = []Submodule{}
	for entry := range strings.SplitSeq(string(recorded), "\x00") {
		// "<mode> <id> <stage>\t<path>": a repository of its own has mode 160000.
		meta, path, ok := strings.Cut(entry, "\t")
		f := strings.Fields(meta)
		if !ok || len(f) != 3 || f[0] != "160000" {
			continue
		}
		if named[path] {
			mapped = append(mapped, path)
			continue
		}
		nested = append(nested, Submodule{Path: path, Commit: f[1], State: SubmoduleNested})
	}
	return mapped, nested, nil
}

// parseSubmoduleLine reads one line of `git submodule status`:
// "<flag><sha> <path>[ (<describe>)]" where flag is ' ', '-', '+' or 'U'.
func parseSubmoduleLine(line string) (Submodule, bool) {
	if len(line) < 42 {
		return Submodule{}, false
	}
	s := Submodule{State: "ok"}
	switch line[0] {
	case '-':
		s.State = "uninitialized"
	case '+':
		s.State = "modified"
	case 'U':
		s.State = "conflict"
	}
	rest := line[1:]
	sha, rest, ok := strings.Cut(rest, " ")
	if !ok {
		return Submodule{}, false
	}
	s.Commit = sha
	if i := strings.LastIndex(rest, " ("); i >= 0 && strings.HasSuffix(rest, ")") {
		s.Describe = rest[i+2 : len(rest)-1]
		rest = rest[:i]
	}
	s.Path = rest
	return s, true
}

// UpdateSubmodules initializes and checks out the recorded commit of every submodule
// (recursively). It may fetch, so it uses the network options for credentials. A nested
// repository that .gitmodules doesn't name isn't a submodule to update, and git refuses to
// update any while one is in its way: the ones .gitmodules names are then updated by path.
func (r *Repo) UpdateSubmodules(ctx context.Context, o NetOptions) error {
	c := o.cmd("submodule", "update", "--init", "--recursive", "--progress")
	_, err := r.Write(ctx, c)
	if !noSubmoduleMapping(err) {
		return err
	}
	mapped, _, lerr := r.recordedSubmodules(ctx)
	if lerr != nil || len(mapped) == 0 {
		return lerr
	}
	c = o.cmd(append([]string{"submodule", "update", "--init", "--recursive", "--progress", "--"}, mapped...)...)
	c.Env = append(c.Env, "GIT_LITERAL_PATHSPECS=1")
	_, err = r.Write(ctx, c)
	return err
}
