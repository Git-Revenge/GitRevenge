package git

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/git-revenge/gitrevenge/internal/branchkind"
)

// LogCommit is one commit as read from `git log`.
type LogCommit struct {
	ID      string
	Parents []string
	// AuthorName and AuthorEmail are the author as the mailmap git reads gives them: the
	// .mailmap in the work tree, and mailmap.file or mailmap.blob when set. That's what
	// `git log` shows in a terminal, so the two agree.
	AuthorName  string
	AuthorEmail string
	// WrittenName and WrittenEmail are the author as the commit has them. They're the same
	// as the two above unless a mailmap line says otherwise.
	WrittenName  string
	WrittenEmail string
	// AuthorTime is a Unix timestamp in seconds.
	AuthorTime int64
	Subject    string
}

// LogOptions selects which history Log reads.
type LogOptions struct {
	// Revs are the starting points. Empty means every branch, remote-tracking branch and tag,
	// plus HEAD (so a detached HEAD is included).
	Revs []string
	// Extra revisions are added to the default starting points (used for stash commits).
	Extra []string
	// Exclude lists glob patterns of branches to leave out of the default starting points,
	// matched against the branch name without refs/heads/ or the remote (see Remotes).
	Exclude []string
	// Remotes are the remote names, so Exclude also applies to remote-tracking branches.
	Remotes []string
	// MaxCount limits the number of commits; 0 means no limit.
	MaxCount int
	// Paths, when set, keeps only the commits that changed something under them, as git log
	// -- <path> does, each with its parents rewritten to its nearest such ancestors so the
	// lanes still hold together (#1059). They're read literally: no glob is expanded.
	Paths []string
	// DateOrder keeps Log to git's date order under Paths, where a slow start would have it list
	// the history by date alone and put it in order itself (see Log).
	DateOrder bool
}

// reorderAfter is how long Log waits under a path for git's date order to list a first commit,
// when the log starts from tips HEAD can't reach or stashes, before it lists the history by
// date alone instead (#1190). On the Linux kernel, the first commits under Documentation/ come within a
// quarter of a second from HEAD and tips near it, and after 3.4 s from a tip on v5.10.
const reorderAfter = 500 * time.Millisecond

// reorderWindow is how many commits Log holds back to put a history listed by date alone in
// order (see window).
const reorderWindow = 1000

// SetReorder changes how long Log waits for git's date order under a path before it lists the
// history by date alone, and how many commits it then holds back to put it in order. A
// negative after lists by date alone at once, and zero keeps either default. Tests use it,
// before anything reads the log.
func (r *Repo) SetReorder(after time.Duration, window int) {
	r.reorderAfter, r.reorderWindow = after, window
}

// logFormat separates fields with US (0x1f). Records are NUL-terminated via -z, and none of
// these fields can contain NUL.
const logFormat = "%H%x1f%P%x1f%aN%x1f%aE%x1f%an%x1f%ae%x1f%at%x1f%s"

// Log streams commits in date order, calling fn for each as git produces it. Returning an
// error from fn stops git and is returned from Log.
//
// Date order still lists every child before its parents, which the graph layout needs, but
// otherwise follows committer date, so parallel lines of history (an orphan gh-pages, a
// long-running branch) interleave as they happened. --topo-order kept each line together
// and drew them as stacked blocks (#275).
//
// The walk is incremental, and the first commits arrive quickly, when the
// repository has a commit-graph file (`git commit-graph write`, or fetch.writeCommitGraph).
// Without one, git must walk the whole history before printing anything.
//
// Under a path, one more thing can hold the first commits up. Before the ordered walk lists
// anything, it explores the history down to its oldest starting point, checking each commit
// on the way against the path. A tip HEAD can't reach that's far behind HEAD sets that depth:
// on the Linux kernel, one on v5.10 held the first commits under Documentation/ up for 3.4 s
// (#1190). An old stash does the same. So when the log starts from tips HEAD can't reach, or
// from opts.Extra, and git has listed nothing after reorderAfter, Log stops it, asks for the
// history by date alone, which comes at once, and puts it in order itself (see window).
// Nothing has reached fn by then. opts.DateOrder keeps git's order.
func (r *Repo) Log(ctx context.Context, opts LogOptions, fn func(LogCommit) error) error {
	if err := CheckRevs(append(slices.Clone(opts.Revs), opts.Extra...)...); err != nil {
		return err
	}
	args := []string{"log", "-z", "--format=" + logFormat, "--no-show-signature"}
	if opts.MaxCount > 0 {
		args = append(args, "--max-count="+strconv.Itoa(opts.MaxCount))
	}
	if len(opts.Paths) > 0 {
		// Without it, %P names a commit's real parents, which a path-limited history leaves out.
		args = append(args, "--parents")
	}
	cmd, tips := r.logCmdTips(ctx, opts, args...)
	ordered := cmd
	ordered.Args = slices.Insert(slices.Clone(cmd.Args), 1, "--date-order")
	if len(opts.Paths) == 0 || opts.DateOrder || len(tips)+len(opts.Extra) == 0 {
		return r.readLog(ctx, ordered, fn)
	}
	after, size := reorderAfter, reorderWindow
	if r.reorderAfter != 0 {
		after = r.reorderAfter
	}
	if r.reorderWindow > 0 {
		size = r.reorderWindow
	}
	if after > 0 {
		slow, err := unlessSlow(ctx, after, func(ctx context.Context, pass func(LogCommit) error) error {
			return r.readLog(ctx, ordered, pass)
		}, fn)
		if !slow {
			return err
		}
	}
	if len(tips) > 0 {
		// The ordered walk read the tips from stdin: they go again.
		cmd.Stdin = strings.NewReader(strings.Join(tips, "\n") + "\n")
	}
	w := newWindow(size, fn)
	if err := r.readLog(ctx, cmd, w.add); err != nil {
		return err
	}
	return w.flush()
}

// readLog runs cmd, a git log in logFormat, and calls fn for each commit as git lists it.
// Returning an error from fn stops git and is returned.
func (r *Repo) readLog(ctx context.Context, cmd Cmd, fn func(LogCommit) error) error {
	err := r.streamCmd(ctx, cmd, func(rd io.Reader) error {
		br, ok := rd.(*bufio.Reader)
		if !ok {
			br = bufio.NewReaderSize(rd, 64*1024)
		}
		for {
			rec, err := br.ReadSlice(0)
			if errors.Is(err, bufio.ErrBufferFull) {
				// A record longer than the buffer (a very long subject). ReadSlice's result is
				// only valid until the next read, so copy it before reading the rest.
				head := append([]byte(nil), rec...)
				rest, err2 := br.ReadBytes(0)
				rec = slices.Concat(head, rest)
				err = err2
			}
			if len(rec) > 0 && rec[len(rec)-1] == 0 {
				rec = rec[:len(rec)-1]
			}
			if len(rec) > 0 {
				c, perr := parseLogRecord(rec)
				if perr != nil {
					return perr
				}
				if ferr := fn(c); ferr != nil {
					return ferr
				}
			}
			if errors.Is(err, io.EOF) {
				return nil
			}
			if err != nil {
				return err
			}
		}
	})
	if isEmptyRepoLogError(err) {
		return nil
	}
	return err
}

// logCmd is git with lead's arguments, starting where a log over opts starts, then "--" and
// its paths.
//
// With no revisions asked for, it starts from HEAD and from the branches, remote branches and
// tags HEAD can't reach. There can be thousands of those, so they're fed on stdin. The tips
// HEAD reaches add nothing to what's listed, but each one costs. Before git's ordered walk
// prints anything, it explores down to the oldest starting point, and under a path it checks
// every commit on the way against the path. On the Linux kernel with 300 branches at old tags,
// the first 100 commits under Documentation/ took 3.3 s from every tip and 0.4 s from these
// (#1076). Tags alone did the same at 953 tags: a second instead of 90 ms.
func (r *Repo) logCmd(ctx context.Context, opts LogOptions, lead ...string) Cmd {
	c, _ := r.logCmdTips(ctx, opts, lead...)
	return c
}

// logCmdTips is logCmd, and says which tips HEAD can't reach it feeds git on stdin: none when
// the log starts anywhere else.
func (r *Repo) logCmdTips(ctx context.Context, opts LogOptions, lead ...string) (Cmd, []string) {
	args := slices.Clone(lead)
	var tips []string
	if len(opts.Revs) == 0 {
		// HEAD is only valid once it points at a commit (not in an empty repo or on an
		// orphan branch).
		if _, err := r.Read(ctx, "rev-parse", "--verify", "-q", "HEAD"); err != nil {
			args = append(append(args, refGlobs(opts)...), "--tags")
		} else if tips, err = r.unreached(ctx, opts); err != nil {
			args = append(append(args, refGlobs(opts)...), "HEAD", "--tags")
		} else {
			args = append(args, "HEAD")
			if len(tips) > 0 {
				args = append(args, "--stdin")
			}
		}
	} else {
		args = append(args, opts.Revs...)
	}
	args = append(args, opts.Extra...)
	// "--" stops revs from being read as paths.
	args = append(args, "--")
	for _, p := range opts.Paths {
		args = append(args, ":(literal)"+p)
	}
	c := Cmd{Args: args}
	if len(tips) > 0 {
		c.Stdin = strings.NewReader(strings.Join(tips, "\n") + "\n")
	}
	return c, tips
}

// refGlobs starts a log from every branch and remote branch except those opts hides. Each
// --exclude applies to the next --branches or --remotes only.
func refGlobs(opts LogOptions) []string {
	var args []string
	for _, p := range opts.Exclude {
		args = append(args, "--exclude="+p)
	}
	args = append(args, "--branches")
	if len(opts.Exclude) > 0 {
		for _, rm := range opts.Remotes {
			// A remote's HEAD names one of its branches, which is listed anyway; leaving it
			// out keeps a hidden default branch hidden.
			args = append(args, "--exclude="+rm+"/HEAD")
			for _, p := range opts.Exclude {
				args = append(args, "--exclude="+rm+"/"+p)
			}
		}
	}
	return append(args, "--remotes")
}

// unreached returns where a log starts besides HEAD: the branches, remote branches and tags
// HEAD can't reach, as object ids. The branches opts hides are left out, as refGlobs leaves
// them out.
func (r *Repo) unreached(ctx context.Context, opts LogOptions) ([]string, error) {
	out, err := r.ReadString(ctx, "for-each-ref", "--no-merged=HEAD", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes", "refs/tags")
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	var tips []string
	for _, line := range strings.Split(out, "\n") {
		id, ref, ok := strings.Cut(line, " ")
		if !ok || seen[id] || hidden(ref, opts) {
			continue
		}
		seen[id] = true
		tips = append(tips, id)
	}
	return tips, nil
}

// hidden reports whether opts leaves ref out of a log's starting points: a branch or remote
// branch that refGlobs's --exclude patterns drop. branchkind.Match is git's wildmatch as
// --exclude uses it.
func hidden(ref string, opts LogOptions) bool {
	if len(opts.Exclude) == 0 {
		return false
	}
	matches := func(prefix, name string) bool {
		return slices.ContainsFunc(opts.Exclude, func(p string) bool { return branchkind.Match(prefix+p, name) })
	}
	if name, ok := strings.CutPrefix(ref, "refs/heads/"); ok {
		return matches("", name)
	}
	if name, ok := strings.CutPrefix(ref, "refs/remotes/"); ok {
		for _, rm := range opts.Remotes {
			if name == rm+"/HEAD" || matches(rm+"/", name) {
				return true
			}
		}
	}
	return false
}

// CountCommits counts the commits Log would list for opts, ignoring MaxCount. It is cheap
// with a commit-graph file, and gives the graph a size before the history has loaded.
func (r *Repo) CountCommits(ctx context.Context, opts LogOptions) (int, error) {
	if err := CheckRevs(append(slices.Clone(opts.Revs), opts.Extra...)...); err != nil {
		return 0, err
	}
	out, err := r.readCmd(ctx, r.logCmd(ctx, opts, "rev-list", "--count"))
	if isEmptyRepoLogError(err) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(strings.TrimSpace(string(out)))
}

func parseLogRecord(rec []byte) (LogCommit, error) {
	// Trim the newline git may emit between records in some modes.
	rec = bytes.TrimLeft(rec, "\n")
	f := bytes.SplitN(rec, []byte{0x1f}, 8)
	if len(f) != 8 {
		return LogCommit{}, fmt.Errorf("unexpected log record %q", rec)
	}
	t, err := strconv.ParseInt(string(f[6]), 10, 64)
	if err != nil {
		return LogCommit{}, fmt.Errorf("bad author time in log record %q", rec)
	}
	var parents []string
	if len(f[1]) > 0 {
		parents = strings.Fields(string(f[1]))
	}
	return LogCommit{
		ID:           string(f[0]),
		Parents:      parents,
		AuthorName:   string(f[2]),
		AuthorEmail:  string(f[3]),
		WrittenName:  string(f[4]),
		WrittenEmail: string(f[5]),
		AuthorTime:   t,
		Subject:      string(f[7]),
	}, nil
}

// isEmptyRepoLogError reports whether err is git refusing to log a repository that has no
// commits yet, which is an empty history rather than a failure.
func isEmptyRepoLogError(err error) bool {
	var gerr *Error
	if !errors.As(err, &gerr) {
		return false
	}
	// With no refs at all, git falls back to HEAD and reports it as unborn.
	return strings.Contains(gerr.Stderr, "does not have any commits yet") ||
		strings.Contains(gerr.Stderr, "bad revision 'HEAD'")
}

// LastTouched finds the newest commit in tip's history that changed something under path,
// and how many commits tip is past it (#1061): a branch whose tip changed nothing there is
// labelled at that commit in a timeline focused on the path. id is "" when nothing in tip's
// history touched it, and later is 0 when tip itself did.
func (r *Repo) LastTouched(ctx context.Context, tip, path string) (id string, later int, err error) {
	if err := CheckRevs(tip); err != nil {
		return "", 0, err
	}
	out, err := r.ReadString(ctx, "rev-list", "-1", tip, "--", ":(literal)"+path)
	if err != nil {
		return "", 0, err
	}
	id = strings.TrimSpace(out)
	if id == "" || id == tip {
		return id, 0, nil
	}
	n, err := r.ReadString(ctx, "rev-list", "--count", id+".."+tip, "--")
	if err != nil {
		return "", 0, err
	}
	later, err = strconv.Atoi(strings.TrimSpace(n))
	return id, later, err
}

// RenamedFrom says what a file was called before the oldest commit in the history opts names
// that touched it, when that commit renamed it there (#1062). opts.Paths holds the file. A
// timeline focused on a file follows no renames, as git log -- <path> doesn't: git can follow
// one for a single file's own history only, never across a graph. So the history before the
// rename isn't in the timeline, and the window says so. old is "" when that commit added or
// changed the file without a rename, or nothing in the history touched it.
func (r *Repo) RenamedFrom(ctx context.Context, opts LogOptions) (old string, err error) {
	if len(opts.Paths) != 1 {
		return "", errors.New("RenamedFrom takes one file")
	}
	if err := CheckRevs(append(slices.Clone(opts.Revs), opts.Extra...)...); err != nil {
		return "", err
	}
	// Oldest last, as the timeline lays it out.
	b, err := r.readCmd(ctx, r.logCmd(ctx, opts, "rev-list", "--date-order"))
	if isEmptyRepoLogError(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	out := strings.TrimSpace(string(b))
	oldest := out[strings.LastIndexByte(out, '\n')+1:]
	if oldest == "" {
		return "", nil
	}
	return r.RenamedAt(ctx, oldest, opts.Paths[0])
}

// RenamedAt says what commit renamed path from, against its first parent: "" when it didn't
// rename anything to path, or has no parent here (a first commit, or a shallow clone's edge).
func (r *Repo) RenamedAt(ctx context.Context, commit, path string) (old string, err error) {
	if err := CheckRevs(commit); err != nil {
		return "", err
	}
	parent, err := r.ReadString(ctx, "rev-parse", "--verify", "-q", commit+"^")
	if err != nil {
		return "", nil
	}
	// Every file, not only this one: a rename is found from the file that went away.
	raw, err := r.readCmd(ctx, Cmd{Args: []string{"diff-tree", "-r", "-z", "--name-status", "-M", "--no-commit-id", strings.TrimSpace(parent), commit}, Env: noLazyFetch})
	if err != nil {
		return "", err
	}
	for _, c := range parseNameStatus(raw) {
		if c.Status == "R" && c.Path == path {
			return c.OldPath, nil
		}
	}
	return "", nil
}
