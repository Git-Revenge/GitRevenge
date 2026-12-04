//go:build !windows

package app

import (
	"errors"
	"os/exec"
	"runtime"
	"syscall"
)

// startable: any program that's found can be started, a script too, which the system runs as its
// first line says.
func startable(string) error { return nil }

// revealLaunch has the Finder or the file manager show p (see revealArgs).
func revealLaunch(p string, dir bool) (launch, error) {
	return launch{argv: revealArgs(runtime.GOOS, p, dir)}, nil
}

// command is how l starts: in a session of its own, so it doesn't end with the terminal the app
// may have been started from.
func (l launch) command() (*exec.Cmd, error) {
	// A whole command line is for a Windows program that reads its own.
	if l.line != "" {
		return nil, errors.New("a whole command line is only for Windows")
	}
	cmd := exec.Command(l.argv[0], l.argv[1:]...)
	cmd.Dir = l.dir
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	return cmd, nil
}

func (l launch) start() error {
	cmd, err := l.command()
	if err != nil {
		return err
	}
	return startAlone(cmd)
}
