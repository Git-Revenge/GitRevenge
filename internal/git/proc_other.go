//go:build !windows

package git

import "os/exec"

func hideWindow(*exec.Cmd) {}

// stopsTree is for Windows, where the git the app starts is a launcher for the real one
// (#1174). Elsewhere the app starts git itself, and what git starts ends with it.
func stopsTree(*exec.Cmd) {}
