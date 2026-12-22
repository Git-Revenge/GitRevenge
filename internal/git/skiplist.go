package git

import (
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// A project can list commits that only moved code around, such as a formatter's run, for blame to
// look past (#1403). Git 2.98 finds the list by itself, an older git only when it's told where it
// is, and either stops at one line it can't read. So Git Revenge reads the lists, leaves out what
// git would stop at, and hands git the rest: blame then says the same on every git, and a bad
// line costs that line alone.

// SkipFile is the list a project keeps at the top of its working tree.
const SkipFile = ".git-blame-ignore-revs"

// maxSkipFile is the most of a list that's read: about 100,000 commits.
const maxSkipFile = 4 << 20

// SkipList is the commits blame looks past. The zero SkipList is none.
type SkipList struct {
	// Commits counts them.
	Commits int `json:"commits"`
	// Files are the lists they come from, as the project or its config names them.
	Files []string `json:"files"`
	// Problems are what couldn't be used, at most one for each list.
	Problems []SkipProblem `json:"problems"`
	ids      []string
}

// SkipProblem is why some or all of a list isn't used.
type SkipProblem struct {
	File string `json:"file"`
	// Setting says blame.ignoreRevsFile names the list; otherwise it's the project's SkipFile.
	Setting bool `json:"setting,omitempty"`
	// Kind is "line" (a line that's no full commit ID), "missing", "link", "large" or
	// "unreadable". All but "line" leave out the whole list.
	Kind string `json:"kind"`
	// Line, Text and More are a "line" problem's: the first such line, counting from 1, what
	// it says, and how many more there are.
	Line int    `json:"line,omitempty"`
	Text string `json:"text,omitempty"`
	More int    `json:"more,omitempty"`
}

// SkipList reads the project's list and the ones blame.ignoreRevsFile names. All of them count,
// as they do in git 2.98.
func (r *Repo) SkipList(ctx context.Context) (SkipList, error) {
	list := SkipList{Files: []string{}, Problems: []SkipProblem{}}
	type source struct {
		name, path string
		setting    bool
	}
	var sources []source
	named := r.skipFilesNamed(ctx)
	own := filepath.Join(r.dir, SkipFile)
	for _, name := range named {
		path := filepath.FromSlash(name)
		if !filepath.IsAbs(path) {
			path = filepath.Join(r.dir, path)
		}
		sources = append(sources, source{name: name, path: path, setting: true})
	}
	// Many projects have the setting name the same file, which is one list and not two.
	if !slices.ContainsFunc(sources, func(s source) bool { return filepath.Clean(s.path) == own }) {
		sources = append(sources, source{name: SkipFile, path: own})
	}
	idLen := 0
	for _, s := range sources {
		text, kind := readSkipFile(s.path, s.setting)
		if kind != "" {
			list.Problems = append(list.Problems, SkipProblem{File: s.name, Setting: s.setting, Kind: kind})
			continue
		}
		if len(text) == 0 {
			continue
		}
		if idLen == 0 {
			f, err := r.Formats(ctx)
			if err != nil {
				return SkipList{}, err
			}
			idLen = 40
			if f.Objects == "sha256" {
				idLen = 64
			}
		}
		ids, bad := parseSkipFile(text, idLen)
		if bad != nil {
			bad.File, bad.Setting = s.name, s.setting
			list.Problems = append(list.Problems, *bad)
		}
		if len(ids) > 0 {
			list.Files = append(list.Files, s.name)
			list.ids = append(list.ids, ids...)
		}
	}
	slices.Sort(list.ids)
	list.ids = slices.Compact(list.ids)
	list.Commits = len(list.ids)
	return list, ctx.Err()
}

// skipFilesNamed is what blame.ignoreRevsFile names. It can be set several times, and an empty
// one drops those before it.
func (r *Repo) skipFilesNamed(ctx context.Context) []string {
	out, err := r.Read(ctx, "config", "--type=path", "-z", "--get-all", "blame.ignoreRevsFile")
	if err != nil {
		return nil // exit 1: not set
	}
	var names []string
	for name := range strings.SplitSeq(strings.TrimSuffix(string(out), "\x00"), "\x00") {
		if name == "" {
			names = nil
			continue
		}
		if !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	return names
}

// readSkipFile reads a list, or says why it can't: a SkipProblem's Kind. The project's own list
// comes with the repository, so it's read only as a plain file: git doesn't follow a link there
// either. One a setting names is read as git reads it, links and all; opening a repository asks
// about a setting that leads off this computer (see internal/trust).
func readSkipFile(path string, setting bool) (text []byte, kind string) {
	look := os.Lstat
	if setting {
		look = os.Stat
	}
	st, err := look(path)
	switch {
	case os.IsNotExist(err):
		if setting {
			return nil, "missing"
		}
		return nil, ""
	case err != nil:
		return nil, "unreadable"
	case st.Mode()&os.ModeSymlink != 0:
		return nil, "link"
	case st.IsDir() && !setting:
		return nil, "" // a folder of that name is no list, and git passes over it
	case !st.Mode().IsRegular():
		return nil, "unreadable"
	case st.Size() > maxSkipFile:
		return nil, "large"
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "unreadable"
	}
	defer func() { _ = f.Close() }()
	text, err = io.ReadAll(io.LimitReader(f, maxSkipFile+1))
	switch {
	case err != nil:
		return nil, "unreadable"
	case len(text) > maxSkipFile:
		return nil, "large"
	}
	return text, ""
}

// parseSkipFile reads a list as git does: a commit ID on each line, in full, where # starts a
// comment. bad is about the lines that are neither, nil when there are none.
func parseSkipFile(text []byte, idLen int) (ids []string, bad *SkipProblem) {
	n := 0
	for raw := range bytes.SplitSeq(bytes.TrimPrefix(text, []byte("\xef\xbb\xbf")), []byte("\n")) {
		n++
		entry, _, _ := bytes.Cut(raw, []byte("#"))
		id := strings.TrimSpace(string(entry))
		if id == "" {
			continue
		}
		if lower := strings.ToLower(id); len(lower) == idLen && isHex(lower) {
			ids = append(ids, lower)
			continue
		}
		if bad != nil {
			bad.More++
			continue
		}
		shown := []rune(strings.ToValidUTF8(id, "\uFFFD"))
		if len(shown) > 48 {
			shown = append(shown[:47], '…')
		}
		bad = &SkipProblem{Kind: "line", Line: n, Text: string(shown)}
	}
	return ids, bad
}

// args are blame's arguments for the list, and what to call once blame has run. git's own reading
// of the lists is turned off either way, so what's skipped is only what the list holds.
func (l SkipList) args() (args []string, done func(), err error) {
	args, done = []string{"--no-ignore-revs-file"}, func() {}
	if len(l.ids) == 0 {
		return args, done, nil
	}
	f, err := os.CreateTemp("", "gitrevenge-skip-*")
	if err != nil {
		return nil, done, err
	}
	done = func() { _ = os.Remove(f.Name()) }
	_, werr := f.WriteString(strings.Join(l.ids, "\n") + "\n")
	if cerr := f.Close(); werr == nil {
		werr = cerr
	}
	if werr != nil {
		done()
		return nil, func() {}, werr
	}
	return append(args, "--ignore-revs-file="+f.Name()), done, nil
}

// Among returns which of ids are on the list, in their order.
func (l SkipList) Among(ids []string) []string {
	out := []string{}
	if len(l.ids) == 0 {
		return out
	}
	on := make(map[string]bool, len(l.ids))
	for _, id := range l.ids {
		on[id] = true
	}
	for _, id := range ids {
		if on[id] {
			out = append(out, id)
		}
	}
	return out
}
