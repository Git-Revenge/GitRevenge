package git

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"testing"
	"time"

	"golang.org/x/sys/windows"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// childrenOf lists the processes that id started, waiting for the first to show up.
func childrenOf(t *testing.T, id uint32) []uint32 {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(50 * time.Millisecond) {
		var kids []uint32
		for _, p := range processes() {
			if p.parent == id {
				kids = append(kids, p.id)
			}
		}
		if len(kids) > 0 {
			return kids
		}
	}
	return nil
}

// gone reports whether the process numbered id has ended, giving it a moment to.
func gone(id uint32) bool {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, id)
	if err != nil {
		return true
	}
	defer func() { _ = windows.CloseHandle(h) }()
	event, _ := windows.WaitForSingleObject(h, 5000)
	return event == windows.WAIT_OBJECT_0
}

// #1174: a process that starts another and waits for it is the shape of Git for Windows'
// launcher. Stopping it ends the one it started too, and the call comes back at once, where
// it used to wait out WaitDelay with the second process still running.
func TestStoppingACommandEndsWhatItStarted(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	// cmd.exe starts ping and waits; ping takes a minute, and holds the pipe stderr goes to.
	cmd := exec.CommandContext(ctx, "cmd.exe", "/c", "ping -n 60 127.0.0.1 > NUL")
	hideWindow(cmd)
	stopsTree(cmd)
	cmd.WaitDelay = 30 * time.Second
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		t.Skip("can't start cmd.exe: ", err)
	}
	kids := childrenOf(t, uint32(cmd.Process.Pid))
	if len(kids) == 0 {
		cancel()
		_ = cmd.Wait()
		t.Skip("cmd.exe started nothing to stop")
	}

	began := time.Now()
	cancel()
	_ = cmd.Wait()
	if took := time.Since(began); took > 5*time.Second {
		t.Errorf("the stopped command came back after %v: something it started still held its output", took)
	}
	for _, id := range kids {
		if !gone(id) {
			t.Errorf("process %d, started by the command, is still running after it was stopped", id)
		}
	}
}

// The same through the runner, with the git on the PATH: a command that would wait on its
// input for ever comes back at once when it's stopped. Where that git is a launcher, the
// real git behind it used to keep the call waiting two seconds.
func TestAStoppedGitCommandReturnsAtOnce(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	r := newTestRunner(t)
	// A pipe nothing is written to: git reads it directly, and waits.
	in, hold, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = in.Close(); _ = hold.Close() }()

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		_, err := r.Run(ctx, Cmd{Dir: fx.Dir, Args: []string{"cat-file", "--batch"}, Stdin: in})
		done <- err
	}()
	time.Sleep(1500 * time.Millisecond) // long enough for the launcher to have started git
	began := time.Now()
	cancel()
	select {
	case err := <-done:
		if took := time.Since(began); took > 1500*time.Millisecond {
			t.Errorf("the stopped command came back after %v (%v)", took, err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("the stopped command never came back")
	}
}
