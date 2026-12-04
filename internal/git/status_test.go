package git

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func status(t *testing.T, repo *Repo) map[string]FileStatus {
	t.Helper()
	st, err := repo.Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	m := map[string]FileStatus{}
	for _, f := range st.Files {
		m[f.Path] = f
	}
	return m
}

func TestStatusKinds(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.WriteFile("mod.txt", "a\n")
	fx.WriteFile("del.txt", "d\n")
	fx.WriteFile("old.txt", strings.Repeat("rename\n", 20))
	fx.WriteFile("both.txt", "1\n")
	fx.Commit("base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)

	fx.WriteFile("mod.txt", "b\n")     // unstaged modify
	fx.RemoveFile("del.txt")           // unstaged delete
	fx.Git("mv", "old.txt", "new.txt") // staged rename
	fx.WriteFile("added.txt", "new\n") // staged add
	fx.Git("add", "added.txt")
	fx.WriteFile("both.txt", "2\n") // staged, then modified again
	fx.Git("add", "both.txt")
	fx.WriteFile("both.txt", "3\n")
	fx.WriteFile("dir with space/untracked file.txt", "?") // untracked, nested

	s := status(t, repo)
	check := func(path, x, y string, staged, unstaged bool) {
		t.Helper()
		f, ok := s[path]
		if !ok {
			t.Fatalf("%s missing from status: %+v", path, s)
		}
		if f.Index != x || f.WorkTree != y || f.Staged() != staged || f.Unstaged() != unstaged {
			t.Fatalf("%s = %+v (staged %v unstaged %v)", path, f, f.Staged(), f.Unstaged())
		}
	}
	check("mod.txt", ".", "M", false, true)
	check("del.txt", ".", "D", false, true)
	check("added.txt", "A", ".", true, false)
	check("both.txt", "M", "M", true, true)
	check("new.txt", "R", ".", true, false)
	if s["new.txt"].OrigPath != "old.txt" {
		t.Fatalf("rename source = %q", s["new.txt"].OrigPath)
	}
	if u := s["dir with space/untracked file.txt"]; !u.Untracked || u.Staged() || !u.Unstaged() {
		t.Fatalf("untracked = %+v", u)
	}
}

func TestStatusBranchInfo(t *testing.T) {
	t.Parallel()
	local, _ := gittest.WithRemote(t, 1)
	local.CommitFile("x.txt", "x", "ahead")
	st, err := OpenRepo(newTestRunner(t), local.Dir).Status(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if st.Head != "main" || st.Upstream != "origin/main" || st.Ahead != 1 || st.Behind != 0 || st.Oid != local.Head() {
		t.Fatalf("status = %+v", st)
	}
}

func TestStatusConflictAndEmptyRepo(t *testing.T) {
	t.Parallel()
	fx := gittest.WithConflict(t)
	if f := status(t, OpenRepo(newTestRunner(t), fx.Dir))["conflict.txt"]; !f.Conflicted || f.Staged() || !f.Unstaged() {
		t.Fatalf("conflicted = %+v", f)
	}

	empty := gittest.New(t)
	empty.WriteFile("a.txt", "a")
	st, err := OpenRepo(newTestRunner(t), empty.Dir).Status(context.Background())
	if err != nil || st.Oid != "" || st.Head != "main" || len(st.Files) != 1 {
		t.Fatalf("empty repo status = %+v, %v", st, err)
	}
}

func TestStageUnstageRoundTrip(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("file.txt", "changed\n")
	// "br[ac]ket.txt" is a valid name on every OS but also a glob that would match
	// "braket.txt"; literal pathspecs must stage only the former.
	fx.WriteFile("br[ac]ket.txt", "literal\n")
	fx.WriteFile("braket.txt", "decoy\n")
	fx.WriteFile("other.txt", "x\n")

	if err := repo.Stage(ctx, []string{"file.txt", "br[ac]ket.txt"}); err != nil {
		t.Fatal(err)
	}
	s := status(t, repo)
	if !s["file.txt"].Staged() || !s["br[ac]ket.txt"].Staged() || s["braket.txt"].Staged() || s["other.txt"].Staged() {
		t.Fatalf("after stage: %+v", s)
	}
	if err := repo.Unstage(ctx, []string{"file.txt"}); err != nil {
		t.Fatal(err)
	}
	if s := status(t, repo); s["file.txt"].Staged() || !s["file.txt"].Unstaged() {
		t.Fatalf("after unstage: %+v", s["file.txt"])
	}
	if err := repo.StageAll(ctx); err != nil {
		t.Fatal(err)
	}
	if err := repo.UnstageAll(ctx); err != nil {
		t.Fatal(err)
	}
	for p, f := range status(t, repo) {
		if f.Staged() {
			t.Fatalf("%s still staged after UnstageAll", p)
		}
	}
}

func TestUnstageBeforeFirstCommit(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("a.txt", "a")
	fx.WriteFile("b.txt", "b")
	if err := repo.StageAll(ctx); err != nil {
		t.Fatal(err)
	}
	if err := repo.Unstage(ctx, []string{"a.txt"}); err != nil {
		t.Fatal(err)
	}
	s := status(t, repo)
	if !s["a.txt"].Untracked || !s["b.txt"].Staged() {
		t.Fatalf("after unstage on unborn HEAD: %+v", s)
	}
	if err := repo.UnstageAll(ctx); err != nil {
		t.Fatal(err)
	}
	if !status(t, repo)["b.txt"].Untracked {
		t.Fatal("UnstageAll on unborn HEAD should leave files untracked")
	}
}

func TestDiscard(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("keep.txt", "original\n", "base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fx.WriteFile("keep.txt", "staged\n")
	fx.Git("add", "keep.txt")
	fx.WriteFile("keep.txt", "staged plus unstaged\n")
	fx.WriteFile("junk/new.txt", "junk")

	s := status(t, repo)
	aside := newAside(t, fx)
	if _, err := repo.Discard(ctx, []FileStatus{s["keep.txt"], s["junk/new.txt"]}, aside); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("keep.txt")); string(b) != "staged\n" {
		t.Fatalf("discard should restore the staged version, got %q", b)
	}
	if _, err := os.Stat(fx.Path("junk/new.txt")); !os.IsNotExist(err) {
		t.Fatal("untracked file not deleted")
	}

	conflicted := FileStatus{Path: "c.txt", Conflicted: true}
	if _, err := repo.Discard(ctx, []FileStatus{conflicted}, newAside(t, fx)); !errors.Is(err, ErrConflicted) {
		t.Fatalf("err = %v", err)
	}
	escape := FileStatus{Path: "../outside.txt", Untracked: true, Index: "?", WorkTree: "?"}
	if _, err := repo.Discard(ctx, []FileStatus{escape}, newAside(t, fx)); err == nil {
		t.Fatal("path outside the repo must be refused")
	}
}

func newAside(t *testing.T, fx *gittest.Repo) string {
	t.Helper()
	aside, err := NewAside(filepath.Join(fx.Dir, ".git"), nil)
	if err != nil {
		t.Fatal(err)
	}
	return aside
}

// A discard takes files and links only. A folder in the list, such as a repository inside this
// one, stops it before anything moves; so does having nowhere to set things aside.
func TestDiscardLeavesFoldersAndNeedsAnAside(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\n", "a")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("a.txt", "two\n")
	inner := gittest.New(t)
	inner.CommitFile("x.txt", "inner\n", "inner")
	if err := os.Rename(inner.Dir, fx.Path("nested")); err != nil {
		t.Fatal(err)
	}

	s := status(t, repo)
	nested, ok := s["nested/"]
	if !ok {
		t.Fatalf("no nested/ in %v", s)
	}
	if _, err := repo.Discard(ctx, []FileStatus{s["a.txt"], nested}, newAside(t, fx)); !errors.Is(err, ErrNotFile) {
		t.Fatalf("discard with a folder = %v", err)
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "two\n" {
		t.Errorf("a.txt = %q, want it left alone", b)
	}
	if _, err := os.Stat(fx.Path("nested/x.txt")); err != nil {
		t.Errorf("the nested repository moved: %v", err)
	}
	for _, aside := range []string{"", "relative"} {
		if _, err := repo.Discard(ctx, []FileStatus{s["a.txt"]}, aside); !errors.Is(err, errNoAside) {
			t.Errorf("discard with aside %q = %v", aside, err)
		}
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "two\n" {
		t.Errorf("a.txt = %q, want it left alone", b)
	}
}

// A swap loses nothing: what's in the work tree goes into the other slot, even a file that came
// back after the discard, and swapping again brings it back. (Whether to swap is the app's to
// decide, by WorkPrint.) A link is set aside and put back as a link.
func TestSwapAsideKeepsBothSides(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\n", "a")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	fx.WriteFile("a.txt", "mine\n")
	fx.WriteFile("new.txt", "fresh\n")

	s := status(t, repo)
	aside := newAside(t, fx)
	paths, err := repo.Discard(ctx, []FileStatus{s["a.txt"], s["new.txt"]}, aside)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("new.txt", "someone else's\n")
	holds := func(when string, want map[string]string) {
		t.Helper()
		for name, content := range want {
			if b, _ := os.ReadFile(fx.Path(name)); string(b) != content {
				t.Errorf("%s: %s = %q, want %q", when, name, b, content)
			}
		}
	}
	if err := repo.SwapAside(ctx, aside, paths, SlotAfter, SlotBefore); err != nil {
		t.Fatal(err)
	}
	holds("after undo", map[string]string{"a.txt": "mine\n", "new.txt": "fresh\n"})
	if err := repo.SwapAside(ctx, aside, paths, SlotBefore, SlotAfter); err != nil {
		t.Fatal(err)
	}
	holds("after redo", map[string]string{"a.txt": "one\n", "new.txt": "someone else's\n"})

	link(t, "a.txt", fx.Path("alias"))
	s = status(t, repo)
	aside = newAside(t, fx)
	if _, err := repo.Discard(ctx, []FileStatus{s["alias"]}, aside); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(fx.Path("alias")); !os.IsNotExist(err) {
		t.Fatalf("alias still there: %v", err)
	}
	if err := repo.SwapAside(ctx, aside, []string{"alias"}, SlotAfter, SlotBefore); err != nil {
		t.Fatal(err)
	}
	if target, err := os.Readlink(fx.Path("alias")); err != nil || target != "a.txt" {
		t.Errorf("alias = %q, %v; want a link to a.txt", target, err)
	}
}

// Putting back writes over nothing: a file that turns up in a place it's putting one back in,
// as between its moving one out and the next one in, stops it, and what it had put back goes
// back into its slot.
func TestPutBackOverwritesNothing(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\n", "a")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	aside := newAside(t, fx)
	paths := []string{"first.txt", "second.txt"}
	for i, content := range []string{"first\n", "second\n"} {
		if err := os.WriteFile(slot(aside, i, SlotBefore), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	fx.WriteFile("second.txt", "in the way\n")

	if err := repo.putBack(aside, paths, SlotBefore); err == nil {
		t.Fatal("put a file back over another")
	}
	if _, err := os.Stat(fx.Path("first.txt")); !os.IsNotExist(err) {
		t.Errorf("first.txt was left in place: %v", err)
	}
	if b, _ := os.ReadFile(slot(aside, 0, SlotBefore)); string(b) != "first\n" {
		t.Errorf("slot 0 = %q, want first.txt back in it", b)
	}
	if b, _ := os.ReadFile(fx.Path("second.txt")); string(b) != "in the way\n" {
		t.Errorf("second.txt = %q, want it left alone", b)
	}
}

// A repository copied from somewhere else could have its discards folder lead out of it:
// nothing is kept there, and nothing there is pruned.
func TestAsidesStayInTheGitDirectory(t *testing.T) {
	t.Parallel()
	gitDir, elsewhere := t.TempDir(), t.TempDir()
	victim := filepath.Join(elsewhere, "keep-me")
	if err := os.Mkdir(victim, 0o755); err != nil {
		t.Fatal(err)
	}
	long := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(victim, long, long); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(gitDir, "gitrevenge"), 0o755); err != nil {
		t.Fatal(err)
	}
	link(t, elsewhere, AsideRoot(gitDir))

	PruneAsides(gitDir, 24*time.Hour, nil)
	if _, err := os.Stat(victim); err != nil {
		t.Errorf("pruned a folder outside the repository: %v", err)
	}
	if dir, err := NewAside(gitDir, nil); err == nil {
		t.Errorf("set aside in %s, outside the repository", dir)
	}

	// A level up: nothing is made in the folder a link there leads to.
	other, target := t.TempDir(), t.TempDir()
	link(t, target, filepath.Join(other, "gitrevenge"))
	if dir, err := NewAside(other, nil); err == nil {
		t.Errorf("set aside in %s, outside the repository", dir)
	}
	if entries, _ := os.ReadDir(target); len(entries) != 0 {
		t.Errorf("made %v outside the repository", entries)
	}
}

// Moving a file never writes over another.
func TestMoveOverwritesNothing(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	from, to := filepath.Join(dir, "from"), filepath.Join(dir, "to")
	for p, content := range map[string]string{from: "moving\n", to: "staying\n"} {
		if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := move(from, to); err == nil {
		t.Fatal("moved over a file")
	}
	for p, want := range map[string]string{from: "moving\n", to: "staying\n"} {
		if b, _ := os.ReadFile(p); string(b) != want {
			t.Errorf("%s = %q, want %q", filepath.Base(p), b, want)
		}
	}
}

// #1234: a discard with somewhere to set things aside moves them there, and SwapAside puts them
// back byte for byte, and takes them away again. The index is never touched.
func TestDiscardSetsAsideAndSwapsBack(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("keep.txt", "original\n", "base")
	fx.CommitFile("gone.txt", "tracked\n", "two")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fx.WriteFile("keep.txt", "staged\n")
	fx.Git("add", "keep.txt")
	mine := "staged plus\r\nunstaged \x00 bytes"
	fx.WriteFile("keep.txt", mine)
	fx.WriteFile("junk/new.bin", "\x00\x01 binary")
	fx.RemoveFile("gone.txt")
	index := fx.Git("ls-files", "-s")
	read := func(name string) string {
		b, err := os.ReadFile(fx.Path(name))
		if err != nil {
			return "(none)"
		}
		return string(b)
	}

	s := status(t, repo)
	names := []string{"keep.txt", "junk/new.bin", "gone.txt"}
	aside, err := NewAside(filepath.Join(fx.Dir, ".git"), names)
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(filepath.Join(aside, "files.txt")); string(b) != "0 \"keep.txt\"\n1 \"junk/new.bin\"\n2 \"gone.txt\"\n" {
		t.Errorf("files.txt = %q", b)
	}
	paths, err := repo.Discard(ctx, []FileStatus{s["keep.txt"], s["junk/new.bin"], s["gone.txt"]}, aside)
	if err != nil || !slices.Equal(paths, names) {
		t.Fatalf("discard = %v, %v", paths, err)
	}
	discarded := func(when string) {
		t.Helper()
		if read("keep.txt") != "staged\n" || read("junk/new.bin") != "(none)" || read("gone.txt") != "tracked\n" {
			t.Errorf("%s: %q, %q, %q", when, read("keep.txt"), read("junk/new.bin"), read("gone.txt"))
		}
	}
	discarded("after the discard")

	// Undo: back byte for byte, the deleted file deleted again.
	if err := repo.SwapAside(ctx, aside, paths, SlotAfter, SlotBefore); err != nil {
		t.Fatal(err)
	}
	if read("keep.txt") != mine || read("junk/new.bin") != "\x00\x01 binary" || read("gone.txt") != "(none)" {
		t.Errorf("after undo: %q, %q, %q", read("keep.txt"), read("junk/new.bin"), read("gone.txt"))
	}
	// Redo: thrown away again.
	if err := repo.SwapAside(ctx, aside, paths, SlotBefore, SlotAfter); err != nil {
		t.Fatal(err)
	}
	discarded("after redo")
	if got := fx.Git("ls-files", "-s"); got != index {
		t.Errorf("the index changed:\n%s\nwas\n%s", got, index)
	}
}

func TestPruneAsidesKeepsRecentAndNamedOnes(t *testing.T) {
	t.Parallel()
	gitDir := t.TempDir()
	old, _ := NewAside(gitDir, []string{"a"})
	kept, _ := NewAside(gitDir, []string{"b"})
	recent, _ := NewAside(gitDir, []string{"c"})
	long := time.Now().Add(-48 * time.Hour)
	for _, d := range []string{old, kept} {
		if err := os.Chtimes(d, long, long); err != nil {
			t.Fatal(err)
		}
	}
	PruneAsides(gitDir, 24*time.Hour, map[string]bool{filepath.Base(kept): true})
	for d, want := range map[string]bool{old: false, kept: true, recent: true} {
		if _, err := os.Stat(d); (err == nil) != want {
			t.Errorf("%s there = %v, want %v", filepath.Base(d), err == nil, want)
		}
	}
}

func TestCommitAndAmend(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	fx.WriteFile("a.txt", "a")
	fx.Git("add", "a.txt")
	msg := "Add a\n\n#123 keeps hash lines\nbody"
	sha, err := repo.Commit(ctx, msg, false)
	if err != nil {
		t.Fatal(err)
	}
	if sha != fx.Head() {
		t.Fatal("Commit should return the new HEAD")
	}
	if got, _ := repo.LastCommitMessage(ctx); got != msg {
		t.Fatalf("message = %q", got)
	}

	amended, err := repo.Commit(ctx, "Add a (reworded)", true)
	if err != nil {
		t.Fatal(err)
	}
	if amended == sha || fx.Git("rev-list", "--count", "HEAD") != "2" {
		t.Fatal("amend should replace the commit, not add one")
	}
	if _, err := repo.Commit(ctx, "   ", false); err == nil {
		t.Fatal("empty message accepted")
	}
}

func TestCommitHookFailureIsReported(t *testing.T) {
	t.Parallel()
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh for hooks")
	}
	fx := gittest.New(t)
	fx.Linear(1)
	hook := fx.Path(".git/hooks/pre-commit")
	if err := os.WriteFile(hook, []byte("#!/bin/sh\necho 'lint failed: fix me' >&2\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "a")
	fx.Git("add", "a.txt")
	_, err := OpenRepo(newTestRunner(t), fx.Dir).Commit(context.Background(), "msg", false)
	var gerr *Error
	if !errors.As(err, &gerr) || !strings.Contains(gerr.Stderr, "lint failed") {
		t.Fatalf("hook output should surface: %v", err)
	}
}

func TestCommitSignedWithSSH(t *testing.T) {
	t.Parallel()
	keygen, err := exec.LookPath("ssh-keygen")
	if err != nil {
		t.Skip("ssh-keygen not installed")
	}
	fx := gittest.New(t)
	fx.Linear(1)
	key := filepath.Join(t.TempDir(), "key")
	if out, err := exec.Command(keygen, "-q", "-t", "ed25519", "-N", "", "-f", key).CombinedOutput(); err != nil {
		t.Skipf("ssh-keygen failed: %v %s", err, out)
	}
	fx.Git("config", "gpg.format", "ssh")
	fx.Git("config", "user.signingkey", filepath.ToSlash(key))
	fx.Git("config", "commit.gpgsign", "true")
	repo := OpenRepo(newTestRunner(t), fx.Dir)

	sig := repo.CommitSigning(context.Background())
	if !sig.Enabled || sig.Format != "ssh" {
		t.Fatalf("signing = %+v", sig)
	}
	fx.WriteFile("s.txt", "signed")
	fx.Git("add", "s.txt")
	if _, err := repo.Commit(context.Background(), "signed commit", false); err != nil {
		t.Fatal(err)
	}
	if raw := fx.Git("cat-file", "commit", "HEAD"); !strings.Contains(raw, "gpgsig") {
		t.Fatal("commit should carry a signature when commit.gpgsign is set")
	}
}

func TestCommitIdentity(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	if got := repo.CommitIdentity(context.Background()); got != (Identity{Name: "Test User", Email: "test@example.com"}) {
		t.Fatalf("identity = %+v", got)
	}
}

func TestCommitNothingStaged(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.Linear(1)
	fx.WriteFile("unstaged.txt", "x")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	if _, err := repo.Commit(context.Background(), "msg", false); !errors.Is(err, ErrNothingStaged) {
		t.Fatalf("err = %v", err)
	}
	// Amending with nothing staged is how you reword the last commit.
	if _, err := repo.Commit(context.Background(), "reworded", true); err != nil {
		t.Fatal(err)
	}
}
