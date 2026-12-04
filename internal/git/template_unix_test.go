//go:build !windows

package git

import (
	"context"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A pipe is refused without being opened: opening one waits until something writes to it, and
// reading it can go on forever.
func TestCommitTemplateRefusesAPipe(t *testing.T) {
	pipe := filepath.Join(realTempDir(t), "message.txt")
	if err := syscall.Mkfifo(pipe, 0o600); err != nil {
		t.Skipf("can't make a pipe here: %v", err)
	}
	r, _ := templateRepo(t, globalTemplate(pipe))
	done := make(chan CommitTemplate, 1)
	go func() { done <- r.CommitTemplate(context.Background()) }()
	select {
	case got := <-done:
		if got.Summary != "" || got.Problem != "It isn't a plain file." {
			t.Errorf("template = %#v", got)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("reading the template waited on the pipe")
	}
}
