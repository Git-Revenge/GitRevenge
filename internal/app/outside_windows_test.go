//go:build windows

package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A batch file, as VS Code's code.cmd is, gets a file's path whole, whatever cmd.exe would make of
// the characters in its name, and nothing in the name runs (#1236).
func TestBatchFileGetsItsArgumentsWhole(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	got := filepath.Join(dir, "got.txt")
	script := filepath.Join(dir, "editor.cmd")
	// Writes its two arguments as they come, quotes and all, which keep & and the rest to
	// themselves in its own echo too.
	if err := os.WriteFile(script, []byte("@echo off\r\n>\""+got+"\" echo [%1] [%2]\r\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	// Every character in the name is one Windows allows in a file's name.
	file := filepath.Join(dir, "x&mkdir pwned&rem (1)^ !x!.txt")
	cmd, err := launch{argv: []string{script, "-g", file + ":3"}, dir: dir}.command()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
	out, err := os.ReadFile(got)
	if err != nil {
		t.Fatal(err)
	}
	if want := `["-g"] ["` + file + `:3"]`; strings.TrimSpace(string(out)) != want {
		t.Errorf("the batch file got %s\nwant %s", out, want)
	}
	if _, err := os.Stat(filepath.Join(dir, "pwned")); err == nil {
		t.Fatal("a command in the file's name ran")
	}

	// A % would be read as a variable, so it isn't passed.
	if _, err := (launch{argv: []string{script, filepath.Join(dir, "100%.txt")}}).command(); err == nil {
		t.Error("a name with % went to cmd.exe")
	}
}
