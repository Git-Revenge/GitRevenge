package git

import (
	"bytes"
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// Signature is an author or committer line.
type Signature struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	// Time is a Unix timestamp in seconds.
	Time int64 `json:"time"`
	// TZ is the offset as written by git, e.g. "+0200".
	TZ string `json:"tz"`
}

// CommitDetail is a commit's metadata and full message.
type CommitDetail struct {
	ID        string    `json:"id"`
	Parents   []string  `json:"parents"`
	Author    Signature `json:"author"`
	Committer Signature `json:"committer"`
	// Subject is the first line of the message; Body is the rest, trimmed, without the
	// trailers, which are in Trailers.
	Subject  string    `json:"subject"`
	Body     string    `json:"body"`
	Trailers []Trailer `json:"trailers"`
	Signed   bool      `json:"signed"`
}

// ReadCommit reads a commit through the persistent object reader.
func ReadCommit(o *ObjectReader, rev string) (CommitDetail, error) {
	info, data, err := o.Contents(rev)
	if err != nil {
		return CommitDetail{}, err
	}
	if info.Type != "commit" {
		return CommitDetail{}, fmt.Errorf("%s is a %s, not a commit", rev, info.Type)
	}
	c := parseCommit(data)
	c.ID = info.ID
	return c, nil
}

func parseCommit(data []byte) CommitDetail {
	c := CommitDetail{Parents: []string{}}
	header, msg, _ := bytes.Cut(data, []byte("\n\n"))
	for line := range strings.SplitSeq(string(header), "\n") {
		key, val, _ := strings.Cut(line, " ")
		switch key {
		case "parent":
			c.Parents = append(c.Parents, val)
		case "author":
			c.Author = parseSignature(val)
		case "committer":
			c.Committer = parseSignature(val)
		case "gpgsig", "gpgsig-sha256":
			c.Signed = true
		}
	}
	subject, body, _ := strings.Cut(string(msg), "\n")
	c.Subject = strings.TrimSpace(subject)
	c.Body, c.Trailers = SplitTrailers(strings.TrimSpace(body))
	if c.Trailers == nil {
		c.Trailers = []Trailer{} // JSON [] rather than null
	}
	return c
}

// parseSignature parses "Name <email> 1700000000 +0200".
func parseSignature(s string) Signature {
	var sig Signature
	lt, gt := strings.LastIndex(s, "<"), strings.LastIndex(s, ">")
	if lt < 0 || gt < lt {
		sig.Name = s
		return sig
	}
	sig.Name = strings.TrimSpace(s[:lt])
	sig.Email = s[lt+1 : gt]
	f := strings.Fields(s[gt+1:])
	if len(f) > 0 {
		sig.Time, _ = strconv.ParseInt(f[0], 10, 64)
	}
	if len(f) > 1 {
		sig.TZ = f[1]
	}
	return sig
}

// FileChange is one file changed by a commit.
type FileChange struct {
	// Status is A (added), M (modified), D (deleted), R (renamed), C (copied) or T (type change).
	Status string `json:"status"`
	Path   string `json:"path"`
	// OldPath is set for renames and copies.
	OldPath string `json:"oldPath,omitempty"`
	// Added and Deleted count changed lines. Both are 0 for a binary file, or if they
	// couldn't be read: they're only there to help scan a list.
	Added   int `json:"added"`
	Deleted int `json:"deleted"`
	// Binary means the file has no lines to count.
	Binary bool `json:"binary,omitempty"`
	// Submodule marks a submodule's change, mode 160000 on either side (#1240): it has no
	// lines. Move says which way its commit moved, when it did and could be counted.
	Submodule bool           `json:"submodule,omitempty"`
	Move      *SubmoduleMove `json:"move,omitempty"`
}

// ChangedFiles lists the files a commit changed relative to its first parent (or, for a
// root commit, everything it added). Renames are detected.
//
// In a partial clone, renames and line counts read the files' contents, which may never have
// been downloaded (#1010). Then the names come from the folder listings alone, with no
// renames and no counts, and missing lists the versions the counts need: one download, by
// the panel, brings them. Git isn't left to fail on them, which can take most of a minute.
func (r *Repo) ChangedFiles(ctx context.Context, c CommitDetail) (changes []FileChange, missing []string, err error) {
	commits := []string{"--root", c.ID}
	if len(c.Parents) > 0 {
		commits = []string{c.Parents[0], c.ID}
	}
	return r.changesOf(ctx, commits)
}

// ChangesBetween lists what changed from one commit's files to another's, as ChangedFiles
// does for a commit and its parent (#1019). from "" is for a commit with no parent here, a
// first commit or a shallow clone's edge commit: everything in to is added.
func (r *Repo) ChangesBetween(ctx context.Context, from, to string) (changes []FileChange, missing []string, err error) {
	commits := []string{"--root", to}
	if from != "" {
		commits = []string{from, to}
	}
	if err := CheckRevs(from, to); err != nil {
		return nil, nil, err
	}
	return r.changesOf(ctx, commits)
}

// changesOf lists the changes diff-tree finds for commits: a commit and its parent, or two
// commits.
func (r *Repo) changesOf(ctx context.Context, commits []string) (changes []FileChange, missing []string, err error) {
	if r.Partial(ctx) {
		if missing, err = r.changeContentsMissing(ctx, commits); err != nil {
			return nil, nil, err
		}
	}
	renames := "-M"
	if len(missing) > 0 {
		renames = "--no-renames"
	}
	// --raw, for the modes: a submodule's change is a commit that moved, not lines (#1240).
	args := append([]string{"diff-tree", "-r", "-z", "--raw", "--no-abbrev", renames, "--no-commit-id"}, commits...)
	out, err := r.readCmd(ctx, Cmd{Args: args, Env: noLazyFetch})
	if err != nil {
		return nil, nil, err
	}
	changes, links := parseRaw(out)
	r.countLinkMoves(ctx, changes, links)
	if len(missing) > 0 {
		return changes, missing, nil
	}
	args[slices.Index(args, "--raw")] = "--numstat"
	if counts, err := r.readCmd(ctx, Cmd{Args: args, Env: noLazyFetch}); err == nil {
		applyNumstat(changes, counts)
	}
	return changes, nil, nil
}

// parseRaw parses `diff-tree --raw -z` output: ":old-mode new-mode old-id new-id status" NUL
// path NUL, or for renames and copies the same with NUL old NUL new NUL. Changes with mode
// 160000 on either side are submodules'; links has, by index in changes, the two commits of
// each that stayed one.
func parseRaw(out []byte) (changes []FileChange, links map[int][2]string) {
	f := strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00")
	changes = []FileChange{}
	for i := 0; i < len(f); {
		meta := strings.Fields(f[i])
		if len(meta) != 5 || !strings.HasPrefix(meta[0], ":") || meta[4] == "" {
			i++
			continue
		}
		c := FileChange{Status: meta[4][:1]} // R100 → R
		switch {
		case (c.Status == "R" || c.Status == "C") && i+2 < len(f):
			c.OldPath, c.Path = f[i+1], f[i+2]
			i += 3
		case i+1 < len(f):
			c.Path = f[i+1]
			i += 2
		default:
			i = len(f)
			continue
		}
		oldMode, newMode := strings.TrimPrefix(meta[0], ":"), meta[1]
		if oldMode == "160000" || newMode == "160000" {
			c.Submodule = true
			if oldMode == newMode {
				if links == nil {
					links = map[int][2]string{}
				}
				links[len(changes)] = [2]string{meta[2], meta[3]}
			}
		}
		changes = append(changes, c)
	}
	return changes, links
}

// countLinkMoves counts, inside each submodule, how far the commit it records moved (#1240),
// for the first maxMovesCounted of them.
func (r *Repo) countLinkMoves(ctx context.Context, changes []FileChange, links map[int][2]string) {
	counted := 0
	for i := range changes {
		ids, ok := links[i]
		if !ok || counted >= maxMovesCounted || !IsCommitID(ids[0]) || !IsCommitID(ids[1]) {
			continue
		}
		counted++
		m := r.moveOf(ctx, changes[i].Path, ids[0], ids[1])
		changes[i].Move = &m
	}
}

// changeContentsMissing lists the versions a commit's changes need that a partial clone
// hasn't got: both sides of each changed file, from the folder listings, which it has.
func (r *Repo) changeContentsMissing(ctx context.Context, commits []string) ([]string, error) {
	args := append([]string{"diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", "--no-commit-id"}, commits...)
	out, err := r.readCmd(ctx, Cmd{Args: args, Env: noLazyFetch})
	if err != nil {
		return nil, err
	}
	var ids []string
	// -z --raw: ":old-mode new-mode old-id new-id status" NUL path NUL.
	for field := range strings.SplitSeq(string(out), "\x00") {
		f := strings.Fields(field)
		if len(f) < 5 || !strings.HasPrefix(f[0], ":") {
			continue
		}
		modes := []string{strings.TrimPrefix(f[0], ":"), f[1]}
		for i, id := range f[2:4] {
			// A submodule's commit isn't a file to download.
			if strings.Trim(id, "0") != "" && modes[i] != "160000" {
				ids = append(ids, id)
			}
		}
	}
	slices.Sort(ids)
	return r.MissingObjects(ctx, slices.Compact(ids))
}

// applyNumstat fills in line counts from `--numstat -z` output. A submodule's change has none:
// git counts the "Subproject commit" line it writes for one.
func applyNumstat(changes []FileChange, out []byte) {
	counts := parseNumstat(out)
	for i := range changes {
		if changes[i].Submodule {
			continue
		}
		if c, ok := counts[changes[i].Path]; ok {
			changes[i].Added, changes[i].Deleted, changes[i].Binary = c.added, c.deleted, c.binary
		}
	}
}

type lineCount struct {
	added, deleted int
	binary         bool
}

// parseNumstat parses `--numstat -z` output, by path: ADDED TAB DELETED TAB path NUL, or for
// renames and copies ADDED TAB DELETED TAB NUL old NUL new NUL. A binary file has - for both
// counts.
func parseNumstat(out []byte) map[string]lineCount {
	counts := map[string]lineCount{}
	f := strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00")
	for i := 0; i < len(f); i++ {
		added, rest, ok := strings.Cut(f[i], "\t")
		if !ok {
			continue
		}
		deleted, path, ok := strings.Cut(rest, "\t")
		if !ok {
			continue
		}
		if path == "" && i+2 < len(f) {
			path = f[i+2]
			i += 2
		}
		c := lineCount{binary: added == "-" && deleted == "-"}
		c.added, _ = strconv.Atoi(added)
		c.deleted, _ = strconv.Atoi(deleted)
		counts[path] = c
	}
	return counts
}

// parseNameStatus parses `--name-status -z` output: STATUS NUL path NUL, or for renames
// and copies STATUS NUL old NUL new NUL.
func parseNameStatus(out []byte) []FileChange {
	f := strings.Split(strings.TrimSuffix(string(out), "\x00"), "\x00")
	changes := []FileChange{}
	for i := 0; i < len(f); {
		status := f[i]
		if status == "" {
			i++
			continue
		}
		code := status[:1] // R100 → R
		if (code == "R" || code == "C") && i+2 < len(f) {
			changes = append(changes, FileChange{Status: code, OldPath: f[i+1], Path: f[i+2]})
			i += 3
			continue
		}
		if i+1 < len(f) {
			changes = append(changes, FileChange{Status: code, Path: f[i+1]})
		}
		i += 2
	}
	return changes
}
