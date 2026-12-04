//go:build unix

package trust

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// fifo makes a pipe at p, or skips the test where there are none.
func fifo(t *testing.T, p string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(p, 0o600); err != nil {
		t.Skip("no pipes here: ", err)
	}
}

// A pipe or a device is asked about: git would wait on the one, or read the other forever. A
// link to one is asked about as a link.
func TestAPipeOrADeviceIsAskedAbout(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	fifo(t, filepath.Join(dir, "pipe"))
	asks := []string{"pipe", filepath.Join(dir, "pipe")}
	for _, device := range []string{"/dev/zero", "/dev/tty", "/dev/stdin", "/proc/self/fd/0"} {
		if _, err := os.Lstat(device); err == nil {
			asks = append(asks, device)
		}
	}
	for _, v := range asks {
		if why := whyIn(t, dir, "core.excludesfile", v); why == "" {
			t.Errorf("core.excludesFile = %q: not asked about", v)
		}
	}
	if why := whyIn(t, dir, "fetch.bundleuri", "pipe"); why == "" {
		t.Error("fetch.bundleURI = pipe: not asked about")
	}
	if why := whyIn(t, dir, "core.excludesfile", "/dev/null"); why != "" {
		t.Errorf("/dev/null: asked about (%s)", why)
	}
}

// The scan's own reads don't wait on a pipe: in place of a hook Git LFS might have written, a
// nested repository's .git, the index or the shared part of a split one, or a folder it lists.
func TestTheScanWaitsOnNoPipe(t *testing.T) {
	t.Parallel()
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	scanSoon := func(fx *gittest.Repo) ([]Finding, error) {
		t.Helper()
		gitDir := filepath.Join(fx.Dir, ".git")
		type result struct {
			found []Finding
			err   error
		}
		done := make(chan result, 1)
		go func() {
			found, err := Scan(context.Background(), git.NewRunner(bin), fx.Dir, gitDir, gitDir)
			done <- result{found, err}
		}()
		select {
		case r := <-done:
			return r.found, r.err
		case <-time.After(30 * time.Second):
			t.Fatal("the scan is still waiting on a pipe")
		}
		return nil, nil
	}
	repo := func() *gittest.Repo {
		fx := gittest.New(t)
		fx.CommitFile("a.txt", "a\n", "one")
		return fx
	}
	asks := func(fx *gittest.Repo, name, what string) {
		t.Helper()
		found, err := scanSoon(fx)
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if got := names(found); !slices.Contains(got, name) {
			t.Errorf("%s: found %v, want %s among them", what, got, name)
		}
	}

	fx := repo()
	nested := repo()
	id := strings.TrimSpace(nested.Git("rev-parse", "HEAD"))
	fx.Git("update-index", "--add", "--cacheinfo", "160000,"+id+",nested")
	fifo(t, filepath.Join(fx.Dir, "nested", ".git"))
	fifo(t, filepath.Join(fx.Dir, ".git", "hooks", "pre-push"))
	// The pipe can't be read to tell it's Git LFS's own hook, so it's asked about.
	asks(fx, "hook:pre-push", "a hook")

	// The index can't be listed, so whatever is nested in the repository is asked about.
	fx = repo()
	index := filepath.Join(fx.Dir, ".git", "index")
	if err := os.Remove(index); err != nil {
		t.Fatal(err)
	}
	fifo(t, index)
	asks(fx, "nested:", "the index")

	// git looks for the shared part of a split index beside the index.
	fx = repo()
	fx.Git("update-index", "--split-index")
	entries, err := os.ReadDir(filepath.Join(fx.Dir, ".git"))
	if err != nil {
		t.Fatal(err)
	}
	shared := ""
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), "sharedindex.") {
			shared = filepath.Join(fx.Dir, ".git", e.Name())
		}
	}
	if shared == "" {
		t.Fatal("git wrote no shared index")
	}
	if err := os.Remove(shared); err != nil {
		t.Fatal(err)
	}
	fifo(t, shared)
	asks(fx, "nested:", "the shared index")

	// Folders it lists for what's in them: the linked working trees' and the submodules' git
	// folders, which aren't there, and the hooks, which can't be read to say what runs. Go opens
	// a folder to list it as a folder, which a pipe fails at once.
	fx = repo()
	fifo(t, filepath.Join(fx.Dir, ".git", "worktrees"))
	fifo(t, filepath.Join(fx.Dir, ".git", "modules"))
	if _, err := scanSoon(fx); err != nil {
		t.Errorf("the linked working trees' and the submodules' folders: %v", err)
	}
	fx = repo()
	hooks := filepath.Join(fx.Dir, ".git", "hooks")
	if err := os.RemoveAll(hooks); err != nil {
		t.Fatal(err)
	}
	fifo(t, hooks)
	if _, err := scanSoon(fx); err == nil {
		t.Error("the hooks folder: no error")
	}
}
