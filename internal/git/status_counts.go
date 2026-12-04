package git

import (
	"context"
	"path"
	"strings"
)

// maxCountedFiles is how many changed files get line counts. Past this the counts stop
// being worth reading, and the list still works without them.
const maxCountedFiles = 200

// CountLines fills in line counts for the changed files. They only help scan a list, so a
// failure, as in a repository with no commits yet, just leaves them at zero.
func (r *Repo) CountLines(ctx context.Context, st *Status) {
	if len(st.Files) == 0 || len(st.Files) > maxCountedFiles {
		return
	}
	args := []string{"diff", "HEAD", "--numstat", "-z", "--"}
	for _, f := range st.Files {
		if !f.Untracked {
			args = append(args, f.Path)
		}
	}
	if args[len(args)-1] == "--" {
		return
	}
	out, err := r.Read(ctx, args...)
	if err != nil {
		return
	}
	counts := parseNumstat(out)
	for i := range st.Files {
		// A submodule has no lines: git counts the "Subproject commit" line it writes for one.
		// Its row says which way its commit moved instead (#1240).
		if c, ok := counts[st.Files[i].Path]; ok && !st.Files[i].Submodule {
			st.Files[i].Added, st.Files[i].Deleted, st.Files[i].Binary = c.added, c.deleted, c.binary
		}
	}
	r.countParts(ctx, st)
}

// countParts counts the staged and unstaged parts apart for files that have both, which the
// changes panel lists twice. Only those files: for the rest the count against HEAD is the one
// part they have.
func (r *Repo) countParts(ctx context.Context, st *Status) {
	var both []string
	for _, f := range st.Files {
		if f.Staged() && f.WorkTree != "." && !f.Submodule {
			both = append(both, f.Path)
		}
	}
	if len(both) == 0 {
		return
	}
	read := func(extra ...string) map[string]lineCount {
		args := append(append([]string{"diff", "--numstat", "-z"}, extra...), "--")
		out, err := r.Read(ctx, append(args, both...)...)
		if err != nil {
			return nil
		}
		return parseNumstat(out)
	}
	staged, unstaged := read("--cached"), read()
	part := func(counts map[string]lineCount, path string) *LineCounts {
		c, ok := counts[path]
		if !ok {
			return nil
		}
		return &LineCounts{Added: c.added, Deleted: c.deleted, Binary: c.binary}
	}
	for i := range st.Files {
		f := &st.Files[i]
		if f.Staged() && f.WorkTree != "." {
			f.StagedLines, f.UnstagedLines = part(staged, f.Path), part(unstaged, f.Path)
		}
	}
}

// MarkCaseClashes flags changed files whose names differ from another tracked file's only by
// letter case. A case-insensitive filesystem can only hold one of them, so git sees a change
// nobody made. It looks only in the folders of the changed files, so it stays cheap on a big
// repository, and a failure just leaves nothing flagged. Where the filesystem tells case
// apart, it flags new files that would clash on Windows and macOS instead (see markCaseTwins).
func (r *Repo) MarkCaseClashes(ctx context.Context, st *Status) {
	if len(st.Files) == 0 || len(st.Files) > maxCountedFiles {
		return
	}
	ignore, err := r.ReadString(ctx, "config", "--bool", "core.ignorecase")
	if err != nil || strings.TrimSpace(ignore) != "true" {
		// Here the filesystem keeps them apart, so the risk is adding a twin instead.
		r.markCaseTwins(ctx, st)
		return
	}
	folders := map[string]bool{}
	for _, f := range st.Files {
		if !f.Untracked {
			folders[path.Dir(f.Path)] = true
		}
	}
	if len(folders) == 0 {
		return
	}
	args := []string{"--literal-pathspecs", "ls-files", "-z", "--"}
	for folder := range folders {
		args = append(args, folder)
	}
	out, err := r.ReadString(ctx, args...)
	if err != nil {
		return
	}
	// A conflicted file is listed once per stage, so count each spelling once.
	seen := map[string]bool{}
	names := map[string]int{}
	for name := range strings.SplitSeq(out, "\x00") {
		if name != "" && !seen[name] {
			seen[name] = true
			names[strings.ToLower(name)]++
		}
	}
	for i := range st.Files {
		st.Files[i].CaseClash = !st.Files[i].Untracked && names[strings.ToLower(st.Files[i].Path)] > 1
	}
}
