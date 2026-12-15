package main

import (
	"os"

	"golang.org/x/sys/windows"
)

var attachConsole = windows.NewLazySystemDLL("kernel32.dll").NewProc("AttachConsole")

// attachParentProcess is AttachConsole's ATTACH_PARENT_PROCESS.
const attachParentProcess = ^uintptr(0)

// printToTerminal prints text for gitrevenge --version or --help and returns the exit code.
// The app is a GUI program, which Windows starts without a console. When its output goes to
// a file or a pipe, those come with it; otherwise it borrows the console of the terminal it
// was started from (gitrevenge.cmd waits for it, so the prompt comes after).
func printToTerminal(text string) int {
	if _, err := os.Stdout.WriteString(text); err == nil {
		return 0
	}
	if ok, _, _ := attachConsole.Call(attachParentProcess); ok == 0 {
		return 1
	}
	out, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0)
	if err != nil {
		return 1
	}
	defer func() { _ = out.Close() }()
	if _, err := out.WriteString(text); err != nil {
		return 1
	}
	return 0
}
