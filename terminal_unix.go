//go:build !windows

package main

import "os"

// printToTerminal prints text for gitrevenge --version or --help and returns the exit code.
func printToTerminal(text string) int {
	if _, err := os.Stdout.WriteString(text); err != nil {
		return 1
	}
	return 0
}
