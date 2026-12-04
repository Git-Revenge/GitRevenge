package git

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// A submodule is recorded by the commit it's on (#1222). When that commit moves, what someone
// wants to know before recording the new one is which way it went (#1240): commits the new one
// has that the old one hasn't, or commits it went back from. A submodule left behind by a pull
// is the second kind, and staging it would take back the commits the pull recorded. Only the
// submodule's own repository can say.

// SubmoduleMove is how a submodule's commit moved from one commit to another, read inside it.
type SubmoduleMove struct {
	// New counts the commits the second has that the first hasn't. Back counts the first's
	// that the second hasn't: an older commit, or one on another line.
	New  int `json:"new"`
	Back int `json:"back"`
	// Unknown says why they couldn't be counted: SubmoduleNotHere or SubmoduleMissing.
	Unknown string `json:"unknown,omitempty"`
}

const (
	// SubmoduleNotHere is a submodule with no repository here to read: not initialized, or
	// taken out since.
	SubmoduleNotHere = "not-checked-out"
	// SubmoduleMissing is a submodule whose repository hasn't got one of the two commits, such
	// as one a pull recorded that it hasn't fetched yet.
	SubmoduleMissing = "missing"
)

// maxMovesCounted is how many submodules one list counts the moves of, a git call each. Past
// it a row says only that the commit changed.
const maxMovesCounted = 20

// maxSubmoduleLog is how many commits SubmoduleLog lists each way.
const maxSubmoduleLog = 100

// submoduleDir is the folder of the submodule at rel, when it has a repository of its own
// there. Without one, git run in that folder would look up into this repository.
func (r *Repo) submoduleDir(rel string) (string, bool) {
	p, err := r.inside(rel)
	if err != nil {
		return "", false
	}
	// Not the repository itself: "" and "." are its own folder.
	if root, err := filepath.Abs(r.dir); err != nil || filepath.Clean(p) == filepath.Clean(root) {
		return "", false
	}
	if info, err := os.Lstat(p); err != nil || !info.IsDir() {
		return "", false
	}
	if _, err := os.Lstat(filepath.Join(p, ".git")); err != nil {
		return "", false
	}
	return p, true
}

// subCmd is a read of the submodule's own repository in dir. It never downloads what a partial
// clone is missing, and never takes its index lock.
func subCmd(dir string, args ...string) Cmd {
	return Cmd{Dir: dir, Args: args, Env: noLazyFetch, ReadOnly: true}
}

// moveOf counts the commits between from and to in the submodule at rel. to may be "HEAD", the
// commit checked out in it.
func (r *Repo) moveOf(ctx context.Context, rel, from, to string) SubmoduleMove {
	dir, ok := r.submoduleDir(rel)
	if !ok {
		return SubmoduleMove{Unknown: SubmoduleNotHere}
	}
	out, err := r.runner.Output(ctx, subCmd(dir, "rev-list", "--left-right", "--count", from+"..."+to, "--"))
	back, ahead, found := strings.Cut(out, "\t")
	b, berr := strconv.Atoi(back)
	n, nerr := strconv.Atoi(ahead)
	if err != nil || !found || berr != nil || nerr != nil {
		return SubmoduleMove{Unknown: SubmoduleMissing}
	}
	return SubmoduleMove{New: n, Back: b}
}

// CountSubmoduleMoves says which way each changed submodule's commit moved (#1240): its staged
// part from the commit HEAD records to the one staged, and its unstaged part from the one
// staged to the one checked out in it.
func (r *Repo) CountSubmoduleMoves(ctx context.Context, st *Status) {
	counted := 0
	count := func(rel, from, to string) *SubmoduleMove {
		if counted >= maxMovesCounted {
			return nil
		}
		counted++
		m := r.moveOf(ctx, rel, from, to)
		return &m
	}
	for i := range st.Files {
		f := &st.Files[i]
		if !f.Submodule || f.Conflicted {
			continue
		}
		if f.Index == "M" && IsCommitID(f.headID) && IsCommitID(f.indexID) {
			f.StagedMove = count(f.Path, f.headID, f.indexID)
		}
		if f.SubmoduleCommit && IsCommitID(f.indexID) {
			f.UnstagedMove = count(f.Path, f.indexID, "HEAD")
		}
	}
}

// SubmoduleLog is what moved between two of a submodule's commits (#1240), read inside it.
type SubmoduleLog struct {
	Move SubmoduleMove `json:"move"`
	// New lists the commits the second has that the first hasn't, newest first; Back the
	// first's that the second hasn't. Each stops at maxSubmoduleLog: Move has the counts.
	New  []SubmoduleCommit `json:"new"`
	Back []SubmoduleCommit `json:"back"`
	// Changed and Untracked count the files changed and the new files in it, not committed
	// there, when it was asked for the commit checked out in it.
	Changed   int `json:"changed"`
	Untracked int `json:"untracked"`
}

// SubmoduleCommit is one commit in a submodule's log.
type SubmoduleCommit struct {
	ID      string `json:"id"`
	Subject string `json:"subject"`
	Author  string `json:"author"`
	// When is the author date, in seconds.
	When int64 `json:"when"`
}

// SubmoduleLog reads what moved in the submodule at rel from commit from to commit to. With
// inside, to is the commit checked out in it, and what isn't committed in it is counted too.
func (r *Repo) SubmoduleLog(ctx context.Context, rel, from, to string, inside bool) (SubmoduleLog, error) {
	if !IsCommitID(from) || !IsCommitID(to) {
		return SubmoduleLog{}, fmt.Errorf("a submodule's log needs two commit ids, not %q and %q", from, to)
	}
	sl := SubmoduleLog{New: []SubmoduleCommit{}, Back: []SubmoduleCommit{}}
	sl.Move = r.moveOf(ctx, rel, from, to)
	if sl.Move.Unknown != "" {
		return sl, nil
	}
	dir, _ := r.submoduleDir(rel)
	var err error
	if sl.New, err = r.submoduleCommits(ctx, dir, from+".."+to, sl.Move.New); err != nil {
		return sl, err
	}
	if sl.Back, err = r.submoduleCommits(ctx, dir, to+".."+from, sl.Move.Back); err != nil {
		return sl, err
	}
	if inside {
		out, err := r.runner.Run(ctx, subCmd(dir, "status", "--porcelain=v2", "-z", "--untracked-files=all"))
		if err != nil {
			return sl, err
		}
		st, err := parseStatus(out)
		if err != nil {
			return sl, err
		}
		for _, f := range st.Files {
			if f.Untracked {
				sl.Untracked++
			} else {
				sl.Changed++
			}
		}
	}
	return sl, nil
}

// submoduleCommits lists the commits of a range in the submodule's repository in dir, newest
// first. n is how many there are: none needs no git call.
func (r *Repo) submoduleCommits(ctx context.Context, dir, span string, n int) ([]SubmoduleCommit, error) {
	commits := []SubmoduleCommit{}
	if n == 0 {
		return commits, nil
	}
	out, err := r.runner.Run(ctx, subCmd(dir, "log", "-z", "--no-show-signature", "--format=%H%x1f%aN%x1f%at%x1f%s",
		"--max-count="+strconv.Itoa(maxSubmoduleLog), span, "--"))
	if err != nil {
		return nil, err
	}
	for rec := range strings.SplitSeq(strings.TrimSuffix(string(out), "\x00"), "\x00") {
		f := strings.SplitN(rec, "\x1f", 4)
		if len(f) != 4 {
			continue
		}
		when, _ := strconv.ParseInt(f[2], 10, 64)
		commits = append(commits, SubmoduleCommit{ID: f[0], Author: f[1], When: when, Subject: f[3]})
	}
	return commits, nil
}

// UpdateSubmodule initializes the submodule at rel and checks out the commit recorded for it,
// with the submodules inside it: Update, for one submodule (#1240). It may fetch.
func (r *Repo) UpdateSubmodule(ctx context.Context, o NetOptions, rel string) error {
	if strings.Trim(rel, "./") == "" {
		return fmt.Errorf("no submodule named to update")
	}
	if _, err := r.inside(rel); err != nil {
		return err
	}
	c := o.cmd("submodule", "update", "--init", "--recursive", "--progress", "--", rel)
	c.Env = append(c.Env, "GIT_LITERAL_PATHSPECS=1")
	_, err := r.Write(ctx, c)
	return err
}
