//go:build windows

package app

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

// Process creation flags from the Windows API.
const (
	createNewConsole = 0x00000010
	createNoWindow   = 0x08000000
)

// startable says whether Windows starts prog itself: a program, or a batch file, which the app
// has cmd.exe run (see batchLine). Anything else, a script or a shortcut, needs the handler for
// its kind, which is what's never used here.
func startable(prog string) error {
	switch strings.ToLower(filepath.Ext(prog)) {
	case ".exe", ".com", ".bat", ".cmd":
		return nil
	}
	return userError(filepath.Base(prog) + " isn't a program Windows can start. Give an .exe, or a .cmd or .bat file.")
}

// revealLaunch has Explorer show p: a folder, or a file selected in its folder.
func revealLaunch(p string, dir bool) (launch, error) {
	explorer := filepath.Join(windowsDir(), "explorer.exe")
	line, err := explorerLine(explorer, p, dir)
	return launch{argv: []string{explorer}, line: line}, err
}

// windowsDir and systemDir are where Explorer and cmd.exe are, asked of Windows rather than
// looked for on the PATH or in the current folder.
func windowsDir() string {
	if d, err := windows.GetWindowsDirectory(); err == nil {
		return d
	}
	return `C:\Windows`
}

func systemDir() string {
	if d, err := windows.GetSystemDirectory(); err == nil {
		return d
	}
	return `C:\Windows\System32`
}

// command is how l starts. A batch file is run by cmd.exe with a command line of its own (see
// batchLine), told not to look for the commands it runs in the folder it runs in before the PATH.
// An editor's batch file has no window, which would flash up while it hands the file on; a
// terminal gets a console of its own.
func (l launch) command() (*exec.Cmd, error) {
	prog := l.argv[0]
	cmd := exec.Command(prog, l.argv[1:]...)
	cmd.Dir = l.dir
	attr := &syscall.SysProcAttr{CmdLine: l.line}
	switch strings.ToLower(filepath.Ext(prog)) {
	case ".bat", ".cmd":
		shell := filepath.Join(systemDir(), "cmd.exe")
		line, err := batchLine(shell, l.argv)
		if err != nil {
			return nil, err
		}
		cmd.Path = shell
		attr.CmdLine = line
		cmd.Env = append(os.Environ(), "NoDefaultCurrentDirectoryInExePath=1")
		if !l.terminal {
			attr.CreationFlags |= createNoWindow
		}
	case ".exe", ".com":
	default:
		return nil, startable(prog)
	}
	if l.terminal {
		attr.CreationFlags |= createNewConsole
	}
	cmd.SysProcAttr = attr
	return cmd, nil
}

func (l launch) start() error {
	cmd, err := l.command()
	if err != nil {
		return err
	}
	return startAlone(cmd)
}
