package git

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Remote is a configured remote repository. Remotes fills in the names and URLs; the rest
// comes from RemoteDetails.
type Remote struct {
	Name     string `json:"name"`
	FetchURL string `json:"fetchUrl"`
	// PushURL is the first URL a push goes to, and PushURLs every one of them: the
	// remote's pushurl entries, or its URL when it has none.
	PushURL  string   `json:"pushUrl"`
	PushURLs []string `json:"pushUrls"`

	// Location is where FetchURL points.
	Location Location `json:"location"`
	// Pushes are PushURLs, each with the remote whose own URL it is.
	Pushes []PushTarget `json:"pushes"`
	// Prune is remote.<name>.prune, nil when it isn't set.
	Prune *bool `json:"prune"`
	// TagOpt is remote.<name>.tagOpt: "", "--tags" or "--no-tags".
	TagOpt string `json:"tagOpt"`
	// SkipFetchAll keeps the remote out of a fetch of every remote.
	SkipFetchAll bool `json:"skipFetchAll"`
	// FetchRefspecs are remote.<name>.fetch, in order.
	FetchRefspecs []string `json:"fetchRefspecs"`
	// FetchedAt is when the remote was last fetched, in Unix seconds, or 0 when that isn't
	// known.
	FetchedAt int64 `json:"fetchedAt"`
	// Hidden says the repository's settings hide every branch of this remote. Git knows
	// nothing of it; the app fills it in.
	Hidden bool `json:"hidden,omitempty"`
}

// Remotes lists configured remotes.
func (r *Repo) Remotes(ctx context.Context) ([]Remote, error) {
	out, err := r.ReadString(ctx, "remote", "-v")
	if err != nil {
		return nil, err
	}
	byName := map[string]*Remote{}
	var order []string
	for line := range strings.SplitSeq(out, "\n") {
		// "origin\thttps://example.com/x.git (fetch)"
		name, rest, ok := strings.Cut(line, "\t")
		if !ok {
			continue
		}
		url, kind, _ := strings.Cut(rest, " ")
		rm, seen := byName[name]
		if !seen {
			rm = &Remote{Name: name}
			byName[name] = rm
			order = append(order, name)
		}
		if kind == "(push)" {
			// A remote with several pushurl entries has a (push) line for each.
			if rm.PushURL == "" {
				rm.PushURL = url
			}
			rm.PushURLs = append(rm.PushURLs, url)
		} else {
			rm.FetchURL = url
		}
	}
	remotes := make([]Remote, 0, len(order))
	for _, n := range order {
		remotes = append(remotes, *byName[n])
	}
	return remotes, nil
}

// checkRemoteName refuses names git could misread as options in later commands (such as
// "git fetch -x") or that can't form remote-tracking ref names.
func (r *Repo) checkRemoteName(ctx context.Context, name string) error {
	if name == "" || strings.HasPrefix(name, "-") {
		return fmt.Errorf("%q: %w", name, ErrInvalidName)
	}
	if _, err := r.Read(ctx, "check-ref-format", "refs/remotes/"+name+"/x"); err != nil {
		return fmt.Errorf("%q: %w", name, ErrInvalidName)
	}
	return nil
}

// AddRemote adds a remote.
func (r *Repo) AddRemote(ctx context.Context, name, url string) error {
	if err := r.checkRemoteName(ctx, name); err != nil {
		return err
	}
	_, err := r.Write(ctx, Cmd{Args: []string{"remote", "add", "--", name, url}})
	return err
}

// RemoveRemote deletes a remote and its remote-tracking branches.
func (r *Repo) RemoveRemote(ctx context.Context, name string) error {
	if err := CheckRevs(name); err != nil {
		return err
	}
	_, err := r.Write(ctx, Cmd{Args: []string{"remote", "remove", name}})
	return err
}

// RenameRemote renames a remote, updating its remote-tracking branches and upstreams.
func (r *Repo) RenameRemote(ctx context.Context, from, to string) error {
	if err := CheckRevs(from); err != nil {
		return err
	}
	if err := r.checkRemoteName(ctx, to); err != nil {
		return err
	}
	_, err := r.Write(ctx, Cmd{Args: []string{"remote", "rename", from, to}})
	return err
}

// SetRemoteURL changes a remote's URL (fetch and push).
func (r *Repo) SetRemoteURL(ctx context.Context, name, url string) error {
	_, err := r.Write(ctx, Cmd{Args: []string{"remote", "set-url", "--", name, url}})
	return err
}

// Progress is one update from a network operation.
type Progress struct {
	// Phase is git's label, e.g. "Receiving objects"; Line is the raw text.
	Phase   string `json:"phase"`
	Percent int    `json:"percent"`
	Line    string `json:"line"`
}

var progressRE = regexp.MustCompile(`^(?:remote: )?([A-Za-z ]+):\s+(\d+)%`)

// ParseProgress extracts a phase and percentage from a git progress line, if it has one.
func ParseProgress(line string) Progress {
	p := Progress{Line: line, Percent: -1}
	if m := progressRE.FindStringSubmatch(line); m != nil {
		p.Phase = strings.TrimSpace(m[1])
		p.Percent, _ = strconv.Atoi(m[2])
	}
	return p
}

// NetOptions configures a network command.
type NetOptions struct {
	// Env carries the askpass bridge settings for credential prompts.
	Env []string
	// OnProgress receives progress updates.
	OnProgress func(Progress)
}

func (o NetOptions) cmd(args ...string) Cmd {
	c := Cmd{Args: args, Env: o.Env}
	if o.OnProgress != nil {
		c.Progress = func(line string) { o.OnProgress(ParseProgress(line)) }
	}
	return c
}

// pruneByDefault returns the options that make a fetch drop the remote-tracking branches
// whose branch the remote deleted, the one place the app goes past git's own default (#923).
// It's fetch.prune=true at the command's own scope, and only when no config file sets
// fetch.prune: then that setting decides. A remote's own remote.<name>.prune is read ahead of
// fetch.prune by git, so `prune = false` on a remote keeps its branches either way. Only
// remote-tracking branches are dropped, never a local branch, and never tags.
func (r *Repo) pruneByDefault(ctx context.Context) []string {
	if _, err := r.Read(ctx, "config", "--get", "fetch.prune"); err == nil {
		return nil
	}
	return []string{"-c", "fetch.prune=true"}
}

// Fetch downloads from remote (or every remote when remote is empty), dropping
// remote-tracking branches whose branch the remote deleted unless config says not to (see
// pruneByDefault). It only updates refs/remotes and tags, so it runs alongside other
// operations rather than waiting in the write queue.
func (r *Repo) Fetch(ctx context.Context, remote string, o NetOptions) error {
	if err := CheckRevs(remote); err != nil {
		return err
	}
	args := append(r.pruneByDefault(ctx), "fetch", "--progress")
	if remote == "" {
		args = append(args, "--all")
	} else {
		args = append(args, remote)
	}
	c := o.cmd(args...)
	c.Dir = r.dir
	_, err := r.runner.Run(ctx, c)
	return err
}

// FetchBranch fetches one branch of a remote into its remote-tracking branch, and nothing
// else: no other branches, no tags, nothing pruned.
func (r *Repo) FetchBranch(ctx context.Context, remote, branch string, o NetOptions) error {
	if err := CheckRevs(remote, branch); err != nil {
		return err
	}
	// One branch would leave FETCH_HEAD naming only it, and Tidy would read every other
	// branch as deleted on the remote.
	c := o.cmd("fetch", "--progress", "--no-tags", "--no-write-fetch-head", remote, "+refs/heads/"+branch+":refs/remotes/"+remote+"/"+branch)
	c.Dir = r.dir
	_, err := r.runner.Run(ctx, c)
	return err
}

// RemoteBranches returns every remote-tracking branch's short name, without the remotes'
// HEADs, for telling what a fetch dropped.
func (r *Repo) RemoteBranches(ctx context.Context) map[string]bool {
	out, err := r.Read(ctx, "for-each-ref", "--format=%(refname:short)%00%(symref)", "refs/remotes/")
	names := map[string]bool{}
	if err != nil {
		return names
	}
	for line := range strings.SplitSeq(string(out), "\n") {
		name, symref, _ := strings.Cut(line, "\x00")
		if name != "" && symref == "" {
			names[name] = true
		}
	}
	return names
}

// RemoteBranchesWith returns the remote-tracking branches whose history holds commit, by short
// name, without the remotes' HEADs: the copies of it others may have (#1228).
func (r *Repo) RemoteBranchesWith(ctx context.Context, commit string) ([]string, error) {
	if err := CheckRevs(commit); err != nil {
		return nil, err
	}
	out, err := r.Read(ctx, "for-each-ref", "--contains="+commit, "--format=%(refname:short)%00%(symref)", "refs/remotes/")
	if err != nil {
		return nil, err
	}
	var names []string
	for line := range strings.SplitSeq(string(out), "\n") {
		name, symref, _ := strings.Cut(line, "\x00")
		if name != "" && symref == "" {
			names = append(names, name)
		}
	}
	return names, nil
}

// FetchFailure is a remote that a fetch of every remote couldn't fetch.
type FetchFailure struct {
	Remote string
	// Output is what git said about it.
	Output string
}

// couldNotFetch is the line git closes a failed remote with when it fetches several: one
// wording when it takes them in turn, another when fetch.parallel has it take them together.
var couldNotFetch = regexp.MustCompile(`(?m)^(?:error: [Cc]ould not fetch (.+?)|could not fetch '(.+)' \(exit code: -?\d+\))\r?$`)

// FetchFailures lists the remotes a failed fetch of every remote says it couldn't fetch, each
// with what git printed before saying so. It's empty for any other error, and for a
// repository with one remote, which git fetches without naming it.
func FetchFailures(err error) []FetchFailure {
	var gerr *Error
	if !errors.As(err, &gerr) {
		return nil
	}
	var failed []FetchFailure
	last := 0
	for _, m := range couldNotFetch.FindAllStringSubmatchIndex(gerr.Stderr, -1) {
		name := m[2:4]
		if name[0] < 0 {
			name = m[4:6]
		}
		failed = append(failed, FetchFailure{
			Remote: gerr.Stderr[name[0]:name[1]],
			Output: strings.TrimSpace(gerr.Stderr[last:m[0]]),
		})
		last = m[1]
	}
	return failed
}

// FetchAllRemotes names the remotes a fetch of every remote asks: all of them but those whose
// config (skipFetchAll, skipDefaultUpdate) keeps them out of it.
func (r *Repo) FetchAllRemotes(ctx context.Context) ([]string, error) {
	remotes, err := r.Remotes(ctx)
	if err != nil {
		return nil, err
	}
	// Exits 1 when no remote sets either, which leaves nothing to skip.
	out, _ := r.ReadString(ctx, "config", "--type=bool", "--get-regexp", `^remote\..*\.skip(fetchall|defaultupdate)$`)
	skip := map[string]bool{}
	for line := range strings.SplitSeq(out, "\n") {
		// "remote.<name>.skipfetchall true"; git reads both keys into one setting, last one wins.
		key, value, ok := strings.Cut(strings.TrimSpace(line), " ")
		if !ok {
			continue
		}
		name := strings.TrimPrefix(key[:strings.LastIndex(key, ".")], "remote.")
		skip[name] = value == "true"
	}
	names := make([]string, 0, len(remotes))
	for _, rm := range remotes {
		if !skip[rm.Name] {
			names = append(names, rm.Name)
		}
	}
	return names, nil
}

// PullMode chooses how pull integrates upstream changes.
type PullMode string

// Pull modes. PullDefault follows the user's pull.rebase / pull.ff config.
const (
	PullDefault PullMode = ""
	PullFFOnly  PullMode = "ff-only"
	PullMerge   PullMode = "merge"
	PullRebase  PullMode = "rebase"
)

// Pull fetches and integrates the current branch's upstream.
func (r *Repo) Pull(ctx context.Context, mode PullMode, o NetOptions) error {
	// Pruning as Fetch does, so a deleted upstream shows as gone straight away.
	args := append(r.pruneByDefault(ctx), "pull", "--progress")
	switch mode {
	case PullFFOnly:
		args = append(args, "--ff-only")
	case PullMerge:
		args = append(args, "--no-rebase")
	case PullRebase:
		args = append(args, "--rebase")
	}
	c := o.cmd(args...)
	c.Env = append(c.Env, "GIT_EDITOR=true") // merge commits keep git's message
	_, err := r.Write(ctx, c)
	return err
}

// Why PullBranch refused. In each case the branch is left where it was.
var (
	// ErrNoUpstream means the branch doesn't track anything.
	ErrNoUpstream = errors.New("branch has no upstream")
	// ErrUpstreamGone means the remote no longer has the branch being tracked.
	ErrUpstreamGone = errors.New("upstream no longer exists")
	// ErrBranchDiverged means both sides have commits, so a fast-forward can't work.
	ErrBranchDiverged = errors.New("branch has diverged from its upstream")
	// ErrBranchInUse means a worktree, rebase or bisect is using the branch.
	ErrBranchInUse = errors.New("branch is in use")
)

// ErrBranchMoved means a branch isn't at the commit MoveBranch expected.
var ErrBranchMoved = errors.New("branch moved")

// BranchUpstream returns the remote a branch tracks and the full name of the branch there.
func (r *Repo) BranchUpstream(ctx context.Context, branch string) (remote, merge string, err error) {
	remote, _ = r.ReadString(ctx, "config", "--get", "branch."+branch+".remote")
	merge, _ = r.ReadString(ctx, "config", "--get", "branch."+branch+".merge")
	if remote == "" || merge == "" {
		return "", "", ErrNoUpstream
	}
	return remote, merge, nil
}

// PullBranch fast-forwards a branch that isn't checked out from its upstream, returning where
// it was and where it is now. Only the ref moves, so the working tree and index aren't touched.
// A branch that only has commits of its own has nothing to pull, which isn't an error.
func (r *Repo) PullBranch(ctx context.Context, branch string, o NetOptions) (from, to string, err error) {
	if err := CheckRevs(branch); err != nil {
		return "", "", err
	}
	remote, merge, err := r.BranchUpstream(ctx, branch)
	if err != nil {
		return "", "", err
	}
	ref := "refs/heads/" + branch
	if from, err = r.ReadString(ctx, "rev-parse", "--verify", "-q", ref); err != nil {
		return "", "", err
	}
	// The remote's name comes from config, and reaches fetch as a plain argument.
	if err := CheckRevs(remote, merge); err != nil {
		return "", "", err
	}
	// No leading + in the refspec: git itself refuses anything but a fast-forward, or a branch
	// that a worktree, rebase or bisect is using, even if that started after any check here.
	_, err = r.Write(ctx, o.cmd("fetch", "--progress", remote, merge+":"+ref))
	var gerr *Error
	if errors.As(err, &gerr) {
		switch {
		case strings.Contains(gerr.Stderr, "refusing to fetch into"):
			return "", "", ErrBranchInUse
		case strings.Contains(gerr.Stderr, "couldn't find remote ref"):
			return "", "", ErrUpstreamGone
		case strings.Contains(gerr.Stderr, "[rejected]"), strings.Contains(gerr.Stderr, "non-fast-forward"):
			// git rejects anything that isn't forward, including a branch that's purely ahead.
			if _, aerr := r.Read(ctx, "merge-base", "--is-ancestor", branch+"@{upstream}", ref); aerr == nil {
				return from, from, nil
			}
			return "", "", ErrBranchDiverged
		}
	}
	if err != nil {
		return "", "", err
	}
	to, err = r.ReadString(ctx, "rev-parse", "--verify", "-q", ref)
	return from, to, err
}

// MoveBranch points a branch that isn't checked out at target, if it's still at expect.
func (r *Repo) MoveBranch(ctx context.Context, branch, expect, target string) error {
	if err := CheckRevs(branch, expect, target); err != nil {
		return err
	}
	tip, err := r.ReadString(ctx, "rev-parse", "--verify", "-q", "refs/heads/"+branch)
	if err != nil || tip != expect {
		return ErrBranchMoved
	}
	// git refuses to force a branch that a worktree has checked out.
	_, err = r.Write(ctx, Cmd{Args: []string{"branch", "-f", branch, target}})
	return err
}

// PushOptions selects what Push sends.
type PushOptions struct {
	Remote string
	// Refspec is what to push, e.g. "main", "refs/tags/v1.0", or ":branch" to delete.
	Refspec string
	// SetUpstream records the pushed branch as the local branch's upstream.
	SetUpstream bool
	// ForceWithLease overwrites the remote branch only if it is where we last saw it.
	ForceWithLease bool
}

// Push sends refs to a remote.
func (r *Repo) Push(ctx context.Context, p PushOptions, o NetOptions) error {
	_, err := r.PushWithReport(ctx, p, o)
	return err
}

// PushBranches force pushes several branches to a remote in one step, all or none, each only if
// the remote has it where it was last seen, and records them as upstreams. A refspec is
// "branch:refs/heads/branch".
func (r *Repo) PushBranches(ctx context.Context, remote string, refspecs []string, o NetOptions) error {
	args := append([]string{"push", "--progress", "--atomic", "--force-with-lease", "--set-upstream", "--", remote}, refspecs...)
	c := o.cmd(args...)
	c.Dir = r.dir
	_, err := r.runner.Run(ctx, c)
	return err
}

// RemoteHost returns the server a remote URL is on, in lower case and without a port, or ""
// when the URL names none (a folder on this machine, say).
func RemoteHost(remoteURL string) string {
	host, _ := webLocation(remoteURL)
	return host
}

// webLocation extracts the host and "owner/repo" path from an https, ssh or scp-style
// (git@host:owner/repo.git) remote URL.
func webLocation(remoteURL string) (host, path string) {
	u := strings.TrimSpace(remoteURL)
	if i := strings.Index(u, "://"); i >= 0 {
		u = u[i+3:]
		if at := strings.LastIndex(u, "@"); at >= 0 && at < strings.Index(u+"/", "/") {
			u = u[at+1:]
		}
		host, path, _ = strings.Cut(u, "/")
		host, _, _ = strings.Cut(host, ":") // drop a port
	} else {
		// scp-style: [user@]host:path. Git reads C:\repo, or a slash before the colon, as a
		// path on this machine.
		if localPath(u) {
			return "", ""
		}
		if at := strings.Index(u, "@"); at >= 0 {
			u = u[at+1:]
		}
		var ok bool
		if host, path, ok = strings.Cut(u, ":"); !ok {
			return "", ""
		}
	}
	path = strings.TrimSuffix(strings.Trim(path, "/"), ".git")
	return strings.ToLower(host), path
}
