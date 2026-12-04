package app

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestSplitCommand(t *testing.T) {
	t.Parallel()
	good := map[string][]string{
		`code -g {file}:{line}`: {"code", "-g", "{file}:{line}"},
		`"C:\Program Files\Microsoft VS Code\bin\code.cmd" -g {file}:{line}`:              {`C:\Program Files\Microsoft VS Code\bin\code.cmd`, "-g", "{file}:{line}"},
		`'/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl'  {file}:{line}`: {"/Applications/Sublime Text.app/Contents/SharedSupport/bin/subl", "{file}:{line}"},
		`vim "+{line}" {file}`: {"vim", "+{line}", "{file}"},
		`a""b ""`:              {"ab", ""},
		"\tnvim\t{file} ":      {"nvim", "{file}"},
	}
	for line, want := range good {
		got, err := splitCommand(line)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("splitCommand(%q) = %q, %v; want %q", line, got, err, want)
		}
	}
	for _, line := range []string{"", "   ", `code "{file}`, `code '{file}`} {
		if got, err := splitCommand(line); err == nil {
			t.Errorf("splitCommand(%q) = %q, want an error", line, got)
		}
	}
}

func TestFillCommand(t *testing.T) {
	t.Parallel()
	values := map[string]string{fileWord: `C:\repo\a b.txt`, lineWord: "12", folderWord: `C:\repo`}
	cases := []struct {
		args []string
		due  string
		want []string
	}{
		{[]string{"-g", "{file}:{line}"}, fileWord, []string{"-g", `C:\repo\a b.txt:12`}},
		// Without {file}, the file goes last.
		{[]string{"--new-window"}, fileWord, []string{"--new-window", `C:\repo\a b.txt`}},
		{nil, fileWord, []string{`C:\repo\a b.txt`}},
		{[]string{"-d", "{folder}"}, "", []string{"-d", `C:\repo`}},
		{[]string{"--wait"}, "", []string{"--wait"}},
	}
	for _, c := range cases {
		if got := fillCommand(c.args, values, c.due); !reflect.DeepEqual(got, c.want) {
			t.Errorf("fillCommand(%q, %q) = %q, want %q", c.args, c.due, got, c.want)
		}
	}
	// A value goes in as it is: a file named {line}.txt keeps its name.
	got := fillCommand([]string{"{file}"}, map[string]string{fileWord: "/r/{line}.txt", lineWord: "3"}, fileWord)
	if !reflect.DeepEqual(got, []string{"/r/{line}.txt"}) {
		t.Errorf("a placeholder in a value was filled in: %q", got)
	}
}

func TestBatchLine(t *testing.T) {
	t.Parallel()
	shell := `C:\Windows\System32\cmd.exe`
	// Every word in quotes, where cmd.exe takes & ^ ( ) as they are.
	got, err := batchLine(shell, []string{`C:\Code\bin\code.cmd`, "-g", `C:\repo\a&b (1)^!.txt:3`})
	want := `"C:\Windows\System32\cmd.exe" /d /v:off /s /c ""C:\Code\bin\code.cmd" "-g" "C:\repo\a&b (1)^!.txt:3""`
	if err != nil || got != want {
		t.Errorf("batchLine = %s, %v\nwant %s", got, err, want)
	}
	// A trailing backslash is doubled, so the quote after it stays a quote.
	got, _ = batchLine(shell, []string{`C:\t.cmd`, `C:\`})
	if want := `"C:\Windows\System32\cmd.exe" /d /v:off /s /c ""C:\t.cmd" "C:\\""`; got != want {
		t.Errorf("batchLine = %s\nwant %s", got, want)
	}
	// What cmd.exe would read even in quotes is refused.
	for _, bad := range []string{`C:\repo\100%.txt`, `C:\repo\%PATH%.txt`, `a"b`, "a\nb", "a\rb"} {
		if _, err := batchLine(shell, []string{`C:\t.cmd`, bad}); err == nil {
			t.Errorf("batchLine took %q", bad)
		}
	}
}

func TestExplorerLine(t *testing.T) {
	t.Parallel()
	explorer := `C:\Windows\explorer.exe`
	cases := []struct {
		p    string
		dir  bool
		want string
	}{
		{`C:\repo\a,b.txt`, false, `"C:\Windows\explorer.exe" /select,"C:\repo\a,b.txt"`},
		{`C:\my repo`, true, `"C:\Windows\explorer.exe" "C:\my repo"`},
		{`C:\`, true, `"C:\Windows\explorer.exe" "C:\."`},
	}
	for _, c := range cases {
		if got, err := explorerLine(explorer, c.p, c.dir); err != nil || got != c.want {
			t.Errorf("explorerLine(%q, %v) = %s, %v; want %s", c.p, c.dir, got, err, c.want)
		}
	}
	if _, err := explorerLine(explorer, "a\"b", false); err == nil {
		t.Error("explorerLine took a quote")
	}
}

func TestRevealArgs(t *testing.T) {
	t.Parallel()
	cases := []struct {
		goos, p string
		dir     bool
		want    []string
	}{
		// The Finder selects either in its folder: opening Tides.app would start it.
		{"darwin", "/r/Tides.app", true, []string{"/usr/bin/open", "-R", "/r/Tides.app"}},
		{"darwin", "/r/src/a.go", false, []string{"/usr/bin/open", "-R", "/r/src/a.go"}},
		{"linux", "/r", true, []string{"xdg-open", "/r"}},
		// Its folder, as this system writes it: /r/src on Linux.
		{"linux", "/r/src/a.go", false, []string{"xdg-open", filepath.Dir("/r/src/a.go")}},
	}
	for _, c := range cases {
		if got := revealArgs(c.goos, c.p, c.dir); !reflect.DeepEqual(got, c.want) {
			t.Errorf("revealArgs(%s, %s) = %q, want %q", c.goos, c.p, got, c.want)
		}
	}
}

func TestDefaultTerminal(t *testing.T) {
	t.Parallel()
	having := func(names ...string) func(string) (string, error) {
		return func(name string) (string, error) {
			for _, n := range names {
				if n == name {
					return "/bin/" + name, nil
				}
			}
			return "", exec.ErrNotFound
		}
	}
	cases := []struct {
		goos string
		have []string
		argv []string
		said string
	}{
		// Windows Terminal is given ".", and starts in the folder all the same.
		{"windows", []string{"wt.exe", "powershell.exe"}, []string{"/bin/wt.exe", "-d", "."}, "wt.exe -d ."},
		{"windows", []string{"powershell.exe"}, []string{"/bin/powershell.exe"}, "powershell.exe"},
		{"darwin", nil, []string{"/usr/bin/open", "-a", "Terminal", "/r"}, "open -a Terminal {folder}"},
		{"linux", []string{"xterm", "konsole"}, []string{"/bin/konsole"}, "konsole"},
	}
	for _, c := range cases {
		l, said, err := defaultTerminal(c.goos, "/r", having(c.have...))
		if err != nil || !reflect.DeepEqual(l.argv, c.argv) || said != c.said || l.dir != "/r" || !l.terminal {
			t.Errorf("%s with %q: %+v %q %v", c.goos, c.have, l, said, err)
		}
	}
	for _, goos := range []string{"windows", "linux"} {
		if _, _, err := defaultTerminal(goos, "/r", having()); err == nil {
			t.Errorf("%s with no terminal: no error", goos)
		}
	}
}

func TestOpenOutsideTheApp(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.Linear(1)
	fx.WriteFile("src/a b.txt", "one\ntwo\nthree\n")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	root, _ := filepath.Abs(tab.Path)
	var started []launch
	a.launchHook = func(l launch) error {
		started = append(started, l)
		return nil
	}
	last := func() launch {
		t.Helper()
		if len(started) == 0 {
			t.Fatal("nothing started")
		}
		l := started[len(started)-1]
		started = nil
		return l
	}
	file := filepath.Join(root, "src", "a b.txt")

	if err := a.OpenInEditor(tab.Path, "src/a b.txt", 2); err == nil || !strings.Contains(err.Error(), "Settings") {
		t.Fatalf("with no editor: %v", err)
	}
	// Any program that's there will do as the editor: it isn't started.
	prog, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	if err := a.SetPreference(Preferences{EditorCommand: `"` + prog + `" -g {file}:{line}`}, "editorCommand"); err != nil {
		t.Fatal(err)
	}
	if err := a.OpenInEditor(tab.Path, "src/a b.txt", 2); err != nil {
		t.Fatal(err)
	}
	home, _ := os.UserHomeDir()
	if l := last(); !reflect.DeepEqual(l.argv, []string{prog, "-g", file + ":2"}) || l.dir != home || l.terminal {
		t.Errorf("editor = %+v", l)
	}
	// No line is the first.
	if err := a.OpenInEditor(tab.Path, "src/a b.txt", 0); err != nil || last().argv[2] != file+":1" {
		t.Errorf("no line: %v", err)
	}
	for rel, want := range map[string]string{"../outside.txt": "outside the repository", "src": "is a folder", "gone.txt": "isn't in the working tree"} {
		if err := a.OpenInEditor(tab.Path, rel, 1); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("OpenInEditor(%s) = %v, want %q", rel, err, want)
		}
	}
	// A folder in the path that links out of the repository, and a file that does: the editor
	// would follow it. (Links need Developer Mode on Windows.)
	elsewhere := t.TempDir()
	if err := os.WriteFile(filepath.Join(elsewhere, "secret.txt"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(elsewhere, filepath.Join(root, "out")); err == nil {
		if err := a.OpenInEditor(tab.Path, "out/secret.txt", 1); err == nil || !strings.Contains(err.Error(), "outside the repository") {
			t.Errorf("through a folder link: %v", err)
		}
		if err := os.Symlink(filepath.Join(elsewhere, "secret.txt"), filepath.Join(root, "src", "notes.txt")); err != nil {
			t.Fatal(err)
		}
		if err := a.OpenInEditor(tab.Path, "src/notes.txt", 1); err == nil || !strings.Contains(err.Error(), "outside the repository") {
			t.Errorf("a file link out: %v", err)
		}
		// One that stays inside is opened.
		if err := os.Symlink(file, filepath.Join(root, "same.txt")); err != nil {
			t.Fatal(err)
		}
		if err := a.OpenInEditor(tab.Path, "same.txt", 1); err != nil {
			t.Errorf("a link inside: %v", err)
		}
		started = nil
	}

	// The file manager: the folder, a file selected, and for a file that's gone, its folder.
	for _, c := range []struct {
		file, p string
		dir     bool
	}{{"", root, true}, {"src/a b.txt", file, false}, {"src/gone.txt", filepath.Join(root, "src"), true}} {
		if err := a.ShowInFileManager(tab.Path, c.file); err != nil {
			t.Fatal(err)
		}
		want, _ := revealLaunch(c.p, c.dir)
		if l := last(); !reflect.DeepEqual(l, want) {
			t.Errorf("ShowInFileManager(%q) = %+v, want %+v", c.file, l, want)
		}
	}
	if err := a.ShowInFileManager(tab.Path, "../x"); err == nil {
		t.Error("showed a path outside the repository")
	}

	// A terminal named in Settings starts in the repository's folder.
	if err := a.SetPreference(Preferences{TerminalCommand: `"` + prog + `" -C {folder}`}, "terminalCommand"); err != nil {
		t.Fatal(err)
	}
	if err := a.OpenTerminal(tab.Path); err != nil {
		t.Fatal(err)
	}
	if l := last(); !reflect.DeepEqual(l.argv, []string{prog, "-C", root}) || l.dir != root || !l.terminal {
		t.Errorf("terminal = %+v", l)
	}
}

func TestCommandsSettingsRefuse(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	bad := map[string]string{
		"an open quote":   `code "{file}`,
		"two lines":       "code\n{file}",
		"not there":       "no-such-editor-anywhere {file}",
		"not a full path": filepath.Join("bin", "code") + " {file}",
	}
	if runtime.GOOS == "windows" {
		// A file Windows would open with its handler, not start.
		script := filepath.Join(t.TempDir(), "edit.txt")
		if err := os.WriteFile(script, nil, 0o600); err != nil {
			t.Fatal(err)
		}
		bad["not a program"] = `"` + script + `" {file}`
	}
	for name, command := range bad {
		for _, field := range []string{"editorCommand", "terminalCommand"} {
			err := a.SetPreference(Preferences{EditorCommand: command, TerminalCommand: command}, field)
			var said userError
			if !errors.As(err, &said) {
				t.Errorf("%s as %s: %v", name, field, err)
			}
		}
	}
	// Empty is none chosen: the system's terminal, and no editor.
	if err := a.SetPreference(Preferences{}, "editorCommand"); err != nil {
		t.Error(err)
	}
}
