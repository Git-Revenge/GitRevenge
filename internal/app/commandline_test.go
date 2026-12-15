package app

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"testing"
)

func TestPathsToOpenReadsRelativePathsFromTheFolder(t *testing.T) {
	dir := t.TempDir()
	abs := filepath.Join(t.TempDir(), "kernel")
	got := PathsToOpen([]string{".", "sub/folder", abs, filepath.Join("..", "other")}, dir)
	want := []string{dir, filepath.Join(dir, "sub", "folder"), abs, filepath.Join(filepath.Dir(dir), "other")}
	if !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

// Options are kept for later commands, and the arguments macOS can add (-psn_…) are options
// too. After "--" everything is a path, even one starting with "-".
func TestPathsToOpenSkipsOptionsUntilDoubleDash(t *testing.T) {
	dir := t.TempDir()
	got := PathsToOpen([]string{"--new-window", "-psn_0_12345", "", "repo", "--", "-odd", "--"}, dir)
	want := []string{filepath.Join(dir, "repo"), filepath.Join(dir, "-odd"), filepath.Join(dir, "--")}
	if !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestPathsToOpenTakesAFileForItsFolder(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "main.c"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	// One that isn't there stays as named, for opening to say it wasn't found.
	got := PathsToOpen([]string{"main.c", "gone.c"}, dir)
	want := []string{dir, filepath.Join(dir, "gone.c")}
	if !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestPathsToOpenWithNoArguments(t *testing.T) {
	if got := PathsToOpen(nil, t.TempDir()); len(got) != 0 {
		t.Errorf("got %q, want none", got)
	}
}

// cmd reads "C:\repo\" as C:\repo" : the backslash escapes the closing quote.
func TestPathsToOpenMendsCmdsTrailingQuote(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("cmd's quoting")
	}
	got := PathsToOpen([]string{`C:\src\repo"`, `sub"`}, `D:\work`)
	want := []string{`C:\src\repo`, `D:\work\sub`}
	if !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestCommandLineDirPrefersTheLaunchersFolderAndForgetsIt(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(cwdEnv, dir)
	if got := CommandLineDir(); got != dir {
		t.Errorf("got %q, want %q", got, dir)
	}
	// Nothing the app starts afterwards inherits it, and the next read is the process's own.
	if got := CommandLineDir(); got == dir || got == "" {
		t.Errorf("second read got %q, want the working folder", got)
	}
}

func TestPathsFromTheCommandLineAreTakenOnceInOrder(t *testing.T) {
	a := New()
	var events []string
	a.emitHook = func(name string, _ any) { events = append(events, name) }

	if got := a.TakePathsToOpen(); got == nil || len(got) != 0 {
		t.Fatalf("before anything was named got %#v, want an empty list", got)
	}
	OpenFromCommandLine(a, []string{"/a", "/b"}, false)
	OpenFromCommandLine(a, nil, true) // a second gitrevenge with no paths only raises the window
	OpenFromCommandLine(a, []string{"/c"}, true)

	if want := []string{"cmdline:open", "cmdline:open"}; !slices.Equal(events, want) {
		t.Errorf("events %q, want %q", events, want)
	}
	if got, want := a.TakePathsToOpen(), []string{"/a", "/b", "/c"}; !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
	if got := a.TakePathsToOpen(); len(got) != 0 {
		t.Errorf("taken twice: %q", got)
	}
}
