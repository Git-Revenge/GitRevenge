package app

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

// Opening a repository's folder and files with other programs (#1236): the file manager, the
// editor named in Settings, and a terminal. Nothing here goes through a shell, and a file is never
// handed to the system's own handler for its kind, which runs it when it's a script or a shortcut:
// that's what the trust question is there to prevent. Nor is git's core.editor used, which a
// repository's own config can set.

// launch is a program to start apart from the app: its words, the program first as found, and
// the folder it starts in. A terminal is a window of its own, where an editor may only pass the
// file on to a window it has open already.
type launch struct {
	argv []string
	// line is the whole command line, for a program that reads its own: Explorer (Windows only).
	line     string
	dir      string
	terminal bool
}

// start starts l, or tells the test hook what would start.
func (a *App) start(l launch) error {
	if a.launchHook != nil {
		return a.launchHook(l)
	}
	if err := l.start(); err != nil {
		var said userError
		if errors.As(err, &said) {
			return err
		}
		return userError("Couldn't start " + filepath.Base(l.argv[0]) + ": " + err.Error())
	}
	return nil
}

// startAlone starts cmd and leaves it to run. How it ends is no concern of the app's (Explorer
// exits 1 even when it opens the folder), but it's waited for, so it doesn't linger.
func startAlone(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	go func() { _ = cmd.Wait() }()
	return nil
}

// maxCommand is the longest command line Settings keeps.
const maxCommand = 2000

// What a command from Settings can ask for.
const (
	fileWord   = "{file}"
	lineWord   = "{line}"
	folderWord = "{folder}"
)

// splitCommand splits a command line from Settings into its words. Spaces separate words, and
// double or single quotes keep spaces in one. A backslash is only a backslash, as in a Windows
// path: no shell reads the line, so nothing else in it is special.
func splitCommand(line string) ([]string, error) {
	var words []string
	var word strings.Builder
	inWord := false
	var quote rune
	for _, c := range line {
		switch {
		case quote != 0:
			if c == quote {
				quote = 0
			} else {
				word.WriteRune(c)
			}
		case c == '"' || c == '\'':
			quote = c
			inWord = true
		case c == ' ' || c == '\t':
			if inWord {
				words = append(words, word.String())
				word.Reset()
				inWord = false
			}
		default:
			word.WriteRune(c)
			inWord = true
		}
	}
	if quote != 0 {
		return nil, fmt.Errorf("its %c has no closing %c", quote, quote)
	}
	if inWord {
		words = append(words, word.String())
	}
	if len(words) == 0 {
		return nil, errors.New("it's empty")
	}
	return words, nil
}

// fillCommand puts values in for the placeholders in a command's arguments, so "{file}:{line}"
// becomes one word. The program is never filled in: it's always the one Settings names. When a
// value is due and no argument asks for it, it goes last, as the file does for an editor command
// without {file}.
func fillCommand(args []string, values map[string]string, due string) []string {
	var pairs []string
	for _, k := range []string{fileWord, lineWord, folderWord} {
		if v, ok := values[k]; ok {
			pairs = append(pairs, k, v)
		}
	}
	fill := strings.NewReplacer(pairs...)
	out := make([]string, 0, len(args)+1)
	asked := due == ""
	for _, a := range args {
		asked = asked || strings.Contains(a, due)
		out = append(out, fill.Replace(a))
	}
	if !asked {
		out = append(out, values[due])
	}
	return out
}

// findProgram finds the program a command from Settings names: by its full path, or on the PATH.
// A path from the current folder isn't taken, since that folder may be a repository's. On macOS an
// app opened from the Finder has a short PATH, so Homebrew's folders are looked in too, as for git.
func findProgram(name string) (string, error) {
	if strings.ContainsAny(name, `/\`) {
		if !filepath.IsAbs(name) {
			return "", userError(name + " isn't a full path. Give the program's full path, or a name on your PATH.")
		}
		p, err := exec.LookPath(name)
		if err != nil {
			return "", userError("There's no program at " + name + ".")
		}
		return p, nil
	}
	if p, err := exec.LookPath(name); err == nil && filepath.IsAbs(p) {
		return p, nil
	}
	if runtime.GOOS == "darwin" {
		for _, dir := range []string{"/opt/homebrew/bin", "/usr/local/bin"} {
			if p, err := exec.LookPath(filepath.Join(dir, name)); err == nil {
				return p, nil
			}
		}
	}
	return "", userError("Couldn't find " + name + " on your PATH. Give its full path instead.")
}

// checkCommand says what's wrong with a command line for Settings, if anything: whether it can
// be read, and whether its program is there and one this system can start.
func checkCommand(line string) error {
	if len(line) > maxCommand {
		return userError("That command is too long.")
	}
	if strings.ContainsAny(line, "\r\n\x00") {
		return userError("A command is one line.")
	}
	words, err := splitCommand(line)
	if err != nil {
		return userError("That command can't be read: " + err.Error() + ".")
	}
	prog, err := findProgram(words[0])
	if err != nil {
		return err
	}
	return startable(prog)
}

// batchLine is the command line that has cmd.exe run a batch file with these arguments, the
// file first. A batch file is run by cmd.exe, which reads a command line itself rather than as
// programs do: & | < > ^ ( ) are commands of its own outside quotes, so every word goes in
// quotes; and %name% is a variable even inside them, so a word with a % in it is refused rather
// than run, as is one with a quote or a line break. A file's name can't have a quote in it on
// Windows, but it can have the rest. /d leaves out the AutoRun commands in the registry, /v:off
// leaves ! alone, and /s takes the outer quotes off, keeping every quote inside.
func batchLine(shell string, argv []string) (string, error) {
	var b strings.Builder
	b.WriteString(`"` + shell + `" /d /v:off /s /c "`)
	for i, w := range argv {
		if strings.ContainsAny(w, "%\"\r\n\x00") {
			return "", userError("Couldn't pass " + w + " to " + filepath.Base(argv[0]) + ": Windows would read the % or quote in it. Give the program's .exe in Settings › Other apps instead.")
		}
		if i > 0 {
			b.WriteByte(' ')
		}
		// A backslash before the closing quote would make it a quote in the word for the
		// program the batch file passes it on to: trailing ones are doubled.
		trailing := len(w) - len(strings.TrimRight(w, `\`))
		b.WriteString(`"` + w + strings.Repeat(`\`, trailing) + `"`)
	}
	b.WriteByte('"')
	return b.String(), nil
}

// explorerLine is the command line that has Explorer show a folder, or a file selected in its
// folder. Explorer reads its own command line: a comma ends a switch unless it's in quotes, so
// the path goes in quotes, and a quote can't be in a Windows path at all.
func explorerLine(explorer, p string, dir bool) (string, error) {
	if strings.ContainsAny(p, "\"\r\n\x00") {
		return "", userError("Explorer can't be given " + p + ".")
	}
	// A folder at the top of a drive, C:\, would end in a backslash before the quote.
	if strings.HasSuffix(p, `\`) {
		p += "."
	}
	if dir {
		return fmt.Sprintf(`"%s" "%s"`, explorer, p), nil
	}
	return fmt.Sprintf(`"%s" /select,"%s"`, explorer, p), nil
}

// revealArgs has the Finder or a Linux file manager show a folder, or a file in its folder. The
// Finder shows either selected in the folder it's in, since opening a folder whose name ends in
// .app would start it. Linux has no one way to select a file, so its folder opens.
func revealArgs(goos, p string, dir bool) []string {
	if goos == "darwin" {
		return []string{"/usr/bin/open", "-R", p}
	}
	if !dir {
		p = filepath.Dir(p)
	}
	return []string{"xdg-open", p}
}

// linuxTerminals are the terminals looked for on Linux, in order: the system's own choice, then
// the usual ones. Each starts in the folder it's started in.
var linuxTerminals = []string{"x-terminal-emulator", "gnome-terminal", "konsole", "xfce4-terminal", "kitty", "alacritty", "xterm"}

// defaultTerminal is what an empty Terminal in Settings opens in folder, found with find, and how
// Settings says it: Windows Terminal, or PowerShell without it; Terminal on a Mac; and on Linux the
// first of linuxTerminals that's there. Windows Terminal is given "." rather than the folder, which
// starts it in the folder all the same: it reads a ; in its arguments as the start of a command.
func defaultTerminal(goos, folder string, find func(string) (string, error)) (launch, string, error) {
	switch goos {
	case "windows":
		if p, err := find("wt.exe"); err == nil {
			return launch{argv: []string{p, "-d", "."}, dir: folder, terminal: true}, "wt.exe -d .", nil
		}
		if p, err := find("powershell.exe"); err == nil {
			return launch{argv: []string{p}, dir: folder, terminal: true}, "powershell.exe", nil
		}
	case "darwin":
		return launch{argv: []string{"/usr/bin/open", "-a", "Terminal", folder}, dir: folder, terminal: true}, "open -a Terminal {folder}", nil
	default:
		for _, name := range linuxTerminals {
			if p, err := find(name); err == nil {
				return launch{argv: []string{p}, dir: folder, terminal: true}, name, nil
			}
		}
	}
	return launch{}, "", userError("Couldn't find a terminal. Name one in Settings › Other apps.")
}

// ShowInFileManager shows a repository's folder in the system's file manager, or one of its files
// there, selected (#1236). A file that's gone shows the folder it was in, or the nearest one above
// it that's still there.
func (a *App) ShowInFileManager(path, file string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	root, err := filepath.Abs(r.Git.Dir())
	if err != nil {
		return err
	}
	p := root
	if file != "" {
		if p, err = r.Git.WorkTreeFile(file); err != nil {
			return userError("Can't show " + file + ": it's outside the repository.")
		}
	}
	for {
		if info, err := os.Lstat(p); err == nil {
			l, err := revealLaunch(p, info.IsDir())
			if err != nil {
				return err
			}
			return a.start(l)
		}
		up := filepath.Dir(p)
		if p == root || up == p {
			return userError("The repository's folder isn't there any more.")
		}
		p = up
	}
}

// OpenInEditor opens a file of a repository's working tree in the editor named in Settings, at a
// line, or the first when line is 0 (#1236). The editor starts in the home folder: a program can
// look in the folder it starts in for what it runs or loads, and a repository's could hold anything.
func (a *App) OpenInEditor(path, file string, line int) error {
	m, err := a.sessions()
	if err != nil {
		return err
	}
	command := m.Settings().Get().EditorCommand
	if command == "" {
		return userError("Choose an editor in Settings › Other apps first.")
	}
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	p, err := r.Git.WorkTreeFile(file)
	if err != nil {
		return userError("Can't open " + file + ": it's outside the repository.")
	}
	info, err := os.Stat(p)
	if err != nil {
		return userError(file + " isn't in the working tree.")
	}
	if info.IsDir() {
		return userError(file + " is a folder.")
	}
	words, err := splitCommand(command)
	if err != nil {
		return userError("The editor command in Settings can't be read: " + err.Error() + ".")
	}
	prog, err := findProgram(words[0])
	if err != nil {
		return err
	}
	root, _ := filepath.Abs(r.Git.Dir())
	args := fillCommand(words[1:], map[string]string{fileWord: p, lineWord: strconv.Itoa(max(line, 1)), folderWord: root}, fileWord)
	home, err := os.UserHomeDir()
	if err != nil {
		home = ""
	}
	return a.start(launch{argv: append([]string{prog}, args...), dir: home})
}

// OpenTerminal opens a terminal in a repository's folder (#1236): the one named in Settings, or
// the system's own.
func (a *App) OpenTerminal(path string) error {
	m, err := a.sessions()
	if err != nil {
		return err
	}
	command := m.Settings().Get().TerminalCommand
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	root, err := filepath.Abs(r.Git.Dir())
	if err != nil {
		return err
	}
	if command == "" {
		l, _, err := defaultTerminal(runtime.GOOS, root, exec.LookPath)
		if err != nil {
			return err
		}
		return a.start(l)
	}
	words, err := splitCommand(command)
	if err != nil {
		return userError("The terminal command in Settings can't be read: " + err.Error() + ".")
	}
	prog, err := findProgram(words[0])
	if err != nil {
		return err
	}
	args := fillCommand(words[1:], map[string]string{folderWord: root}, "")
	return a.start(launch{argv: append([]string{prog}, args...), dir: root, terminal: true})
}

// terminalSaid is how Settings says what an empty Terminal opens on this system.
func terminalSaid() string {
	_, said, err := defaultTerminal(runtime.GOOS, "", exec.LookPath)
	if err != nil {
		return ""
	}
	return said
}
