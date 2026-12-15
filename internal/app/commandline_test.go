package app

import (
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/version"
)

func open(paths ...string) []Request {
	var r []Request
	for _, p := range paths {
		r = append(r, Request{Kind: "open", Path: p})
	}
	return r
}

func requests(t *testing.T, dir string, args ...string) []Request {
	t.Helper()
	cl := ReadCommandLine(args, dir)
	if cl.Print != "" {
		t.Fatalf("%q printed %q", args, cl.Print)
	}
	return cl.Requests
}

func problem(t *testing.T, dir string, args ...string) string {
	t.Helper()
	got := requests(t, dir, args...)
	if len(got) != 1 || got[0].Kind != "problem" {
		t.Fatalf("%q gave %+v, want a problem", args, got)
	}
	return got[0].Problem
}

func TestPathsAreReadFromTheFolder(t *testing.T) {
	dir := t.TempDir()
	abs := filepath.Join(t.TempDir(), "kernel")
	got := requests(t, dir, ".", "sub/folder", abs, filepath.Join("..", "other"))
	want := open(dir, filepath.Join(dir, "sub", "folder"), abs, filepath.Join(filepath.Dir(dir), "other"))
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestNothingOnTheCommandLineAsksForNothing(t *testing.T) {
	if got := requests(t, t.TempDir()); len(got) != 0 {
		t.Errorf("got %+v", got)
	}
}

func TestAFileOpensTheRepositoryItsIn(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "main.c"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	// One that isn't there stays as named, for opening to say it wasn't found.
	got := requests(t, dir, "main.c", "gone.c")
	if want := open(dir, filepath.Join(dir, "gone.c")); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

// A folder named like a command still opens: ./log, or after --.
func TestAFolderNamedLikeACommand(t *testing.T) {
	dir := t.TempDir()
	want := open(filepath.Join(dir, "log"))
	for _, args := range [][]string{{"./log"}, {"--", "log"}} {
		if got := requests(t, dir, args...); !reflect.DeepEqual(got, want) {
			t.Errorf("%q gave %+v, want %+v", args, got, want)
		}
	}
	// After --, nothing is an option either.
	if got, want := requests(t, dir, "--", "-odd"), open(filepath.Join(dir, "-odd")); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

func TestVersionAndHelpPrint(t *testing.T) {
	for _, arg := range []string{"--version", "-v"} {
		if got := ReadCommandLine([]string{arg}, "").Print; got != "gitrevenge "+version.Version+"\n" {
			t.Errorf("%s printed %q", arg, got)
		}
	}
	for _, args := range [][]string{{"--help"}, {"-h"}, {"-C", "x", "--help"}} {
		cl := ReadCommandLine(args, "")
		if cl.Print != Usage || len(cl.Requests) != 0 {
			t.Errorf("%q gave %+v", args, cl)
		}
	}
	for _, command := range []string{"log", "blame", "show", "clone", "init", "apply", "search", "-C"} {
		if !strings.Contains(Usage, "gitrevenge "+command) && !strings.Contains(Usage, command+" <path>") {
			t.Errorf("--help doesn't mention %s", command)
		}
	}
}

func TestOptions(t *testing.T) {
	dir := t.TempDir()
	repo := filepath.Join(dir, "repo")
	// -C on its own opens its folder; with paths, they're read from it.
	for _, args := range [][]string{{"-C", "repo"}, {"-Crepo"}, {"-C", repo}} {
		if got := requests(t, dir, args...); !reflect.DeepEqual(got, open(repo)) {
			t.Errorf("%q gave %+v", args, got)
		}
	}
	if got, want := requests(t, dir, "-C", "repo", "sub"), open(filepath.Join(repo, "sub")); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	// Each -C is read from the one before, as git's are.
	if got, want := requests(t, dir, "-C", "a", "-C", "b"), open(filepath.Join(dir, "a", "b")); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	// What macOS adds when Finder starts an app is no option of ours.
	if got := requests(t, dir, "-psn_0_12345"); len(got) != 0 {
		t.Errorf("got %+v", got)
	}
	if p := problem(t, dir, "--new-window", "x"); !strings.Contains(p, "--new-window") || !strings.Contains(p, "--help") {
		t.Errorf("problem %q", p)
	}
	if p := problem(t, dir, "-C"); !strings.Contains(p, "-C needs a path") {
		t.Errorf("problem %q", p)
	}
}

func TestCommands(t *testing.T) {
	dir := t.TempDir()
	repo := filepath.Join(dir, "repo")
	tests := []struct {
		args []string
		want Request
	}{
		{[]string{"log", "src/main.c"}, Request{Kind: "log", Path: filepath.Join(dir, "src", "main.c")}},
		{[]string{"-C", "repo", "log", "main.c"}, Request{Kind: "log", Path: filepath.Join(repo, "main.c")}},
		{[]string{"blame", "main.c"}, Request{Kind: "blame", Path: filepath.Join(dir, "main.c")}},
		{[]string{"blame", "main.c:120"}, Request{Kind: "blame", Path: filepath.Join(dir, "main.c"), Line: 120}},
		{[]string{"blame", "odd:7:0"}, Request{Kind: "blame", Path: filepath.Join(dir, "odd:7")}},
		{[]string{"show", "a1b2c3d"}, Request{Kind: "show", Path: dir, Rev: "a1b2c3d"}},
		{[]string{"-C", "repo", "show", "HEAD~2"}, Request{Kind: "show", Path: repo, Rev: "HEAD~2"}},
		{[]string{"clone", "https://example.com/a.git"}, Request{Kind: "clone", URL: "https://example.com/a.git"}},
		{[]string{"clone", "git@example.com:a.git", "here"}, Request{Kind: "clone", URL: "git@example.com:a.git", Path: filepath.Join(dir, "here")}},
		{[]string{"init"}, Request{Kind: "init", Path: dir}},
		{[]string{"init", "new"}, Request{Kind: "init", Path: filepath.Join(dir, "new")}},
		{[]string{"-C", "repo", "init"}, Request{Kind: "init", Path: repo}},
		{[]string{"apply", "0001-a.patch", "0002-b.patch"}, Request{Kind: "apply", Path: dir, Files: []string{filepath.Join(dir, "0001-a.patch"), filepath.Join(dir, "0002-b.patch")}}},
		{[]string{"search", "TODO"}, Request{Kind: "search", Path: dir, Text: "TODO"}},
		{[]string{"-C", "repo", "search", "two", "words"}, Request{Kind: "search", Path: repo, Text: "two words"}},
	}
	for _, tt := range tests {
		got := requests(t, dir, tt.args...)
		if len(got) != 1 || !reflect.DeepEqual(got[0], tt.want) {
			t.Errorf("%q gave %+v, want %+v", tt.args, got, tt.want)
		}
	}
}

func TestCommandsMissingWhatTheyNeed(t *testing.T) {
	dir := t.TempDir()
	for args, says := range map[string]string{
		"log":           "log needs one file",
		"log a b":       "log needs one file",
		"blame":         "blame needs one file",
		"show":          "show needs one commit",
		"clone":         "clone needs a URL",
		"clone a b c":   "clone needs a URL",
		"init a b":      "init takes one folder",
		"apply":         "apply needs a patch",
		"search":        "search needs something",
		"search   ":     "search needs something",
		"-C repo apply": "apply needs a patch",
	} {
		if p := problem(t, dir, strings.Fields(args)...); !strings.Contains(p, says) {
			t.Errorf("%q: problem %q, want %q", args, p, says)
		}
	}
}

func TestBlameLineOnWindowsDrives(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("drive letters")
	}
	got := requests(t, `D:\work`, "blame", `C:\src\main.c:40`)
	if want := (Request{Kind: "blame", Path: `C:\src\main.c`, Line: 40}); len(got) != 1 || !reflect.DeepEqual(got[0], want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
}

// cmd reads "C:\repo\" as C:\repo" : the backslash escapes the closing quote.
func TestCmdsTrailingQuoteIsMended(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("cmd's quoting")
	}
	got := requests(t, `D:\work`, `C:\src\repo"`, `sub"`)
	if want := open(`C:\src\repo`, `D:\work\sub`); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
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

func TestRequestsAreTakenOnceInOrder(t *testing.T) {
	a := New()
	var events []string
	a.emitHook = func(name string, _ any) { events = append(events, name) }

	if got := a.TakeCommandLine(); got == nil || len(got) != 0 {
		t.Fatalf("before anything was asked got %#v, want an empty list", got)
	}
	FromCommandLine(a, open("/a", "/b"), false)
	FromCommandLine(a, nil, true) // a second gitrevenge that asks nothing only raises the window
	FromCommandLine(a, []Request{{Kind: "search", Path: "/c", Text: "x"}}, true)

	if want := []string{"cmdline:open", "cmdline:open"}; !slices.Equal(events, want) {
		t.Errorf("events %q, want %q", events, want)
	}
	want := append(open("/a", "/b"), Request{Kind: "search", Path: "/c", Text: "x"})
	if got := a.TakeCommandLine(); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	if got := a.TakeCommandLine(); len(got) != 0 {
		t.Errorf("taken twice: %+v", got)
	}
}

func TestRepoRelative(t *testing.T) {
	a := New()
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "src"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "src", "main.c"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	for file, want := range map[string]string{
		filepath.Join(root, "src", "main.c"): "src/main.c",
		// Gone from the working tree, its history is still there.
		filepath.Join(root, "src", "gone.c"): "src/gone.c",
	} {
		if got, err := a.RepoRelative(root, file); err != nil || got != want {
			t.Errorf("%s: got %q, %v; want %q", file, got, err, want)
		}
	}
	for _, file := range []string{root, filepath.Dir(root), filepath.Join(t.TempDir(), "x.c")} {
		if got, err := a.RepoRelative(root, file); err == nil {
			t.Errorf("%s: got %q, want an error", file, got)
		}
	}
}

// apply's files are the user's choice, as a file dialog's are: the preview may read them.
func TestApplysFilesBecomeReadable(t *testing.T) {
	a := New()
	dir := t.TempDir()
	file := filepath.Join(dir, "0001-fix.patch")
	if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	FromCommandLine(a, []Request{{Kind: "apply", Path: dir, Files: []string{file, dir, filepath.Join(dir, "gone.patch")}}}, false)
	if !a.chosen.has(file) || a.chosen.has(dir) || a.chosen.has(filepath.Join(dir, "gone.patch")) {
		t.Error("the patch file, and only it, is chosen")
	}
}

func TestResolveCommit(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx, _ := seriesRepo(t)
	path := openForMap(t, a, fx)
	head := strings.TrimSpace(fx.Git("rev-parse", "HEAD"))
	parent := strings.TrimSpace(fx.Git("rev-parse", "HEAD~1"))
	for rev, want := range map[string]string{head[:7]: head, "HEAD": head, "HEAD~1": parent, head: head} {
		if got, err := a.ResolveCommit(path, rev); err != nil || got != want {
			t.Errorf("%s: got %q, %v; want %q", rev, got, err, want)
		}
	}
	for _, rev := range []string{"no-such-branch", "--output=x", "0000000"} {
		if got, err := a.ResolveCommit(path, rev); err == nil || !strings.Contains(err.Error(), "no commit "+rev) {
			t.Errorf("%s: got %q, %v; want no commit", rev, got, err)
		}
	}
}
