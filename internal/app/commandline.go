package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"

	"github.com/git-revenge/gitrevenge/internal/version"
)

// The gitrevenge command (#1327, #1329): `gitrevenge .` opens the repository you're in, and
// `gitrevenge log <file>`, `blame`, `show`, `clone`, `init`, `apply` and `search` open a view
// of one. The command line is read where the command was run, into requests, and queued
// here; the window takes them (TakeCommandLine) when it starts, and again whenever another
// gitrevenge hands its requests to the app that's already running. The window does each the
// way the app's own buttons do, so the trust question is asked as usual.

// cwdEnv names the folder the command was run in, when that isn't the process's own: on a
// Mac the launcher starts the app with `open`, which starts it in /.
const cwdEnv = "GITREVENGE_CWD"

// CommandLineDir is the folder relative paths on the command line are read from: the one
// the command was run in. It takes cwdEnv out of the environment, so that nothing the app
// starts (git, a terminal) inherits it.
func CommandLineDir() string {
	dir := os.Getenv(cwdEnv)
	_ = os.Unsetenv(cwdEnv)
	if dir != "" {
		return dir
	}
	dir, _ = os.Getwd()
	return dir
}

// Request is one thing the command line asked for. Path is always absolute.
type Request struct {
	// Kind is open, log, blame, show, clone, init, apply or search; or problem, when the
	// command line couldn't be read and Problem says why.
	Kind string `json:"kind"`
	// Path is the folder to open, the file for log and blame, the folder to clone into or
	// create a repository in (clone's is "" when none was named), and for show, apply and
	// search a folder in the repository to do it in.
	Path string `json:"path"`
	// Line is the line blame starts at, or 0.
	Line int `json:"line,omitempty"`
	// Rev is the commit show selects.
	Rev string `json:"rev,omitempty"`
	// URL is what clone clones.
	URL string `json:"url,omitempty"`
	// Text is what search looks for.
	Text string `json:"text,omitempty"`
	// Files are apply's patch files.
	Files []string `json:"files,omitempty"`
	// Problem says what was wrong with the command line.
	Problem string `json:"problem,omitempty"`
}

// CommandLine is what a command line asked for: something printed in the terminal, which
// doesn't start the app, or requests for the window.
type CommandLine struct {
	// Print is the text to print and exit with, for --version and --help.
	Print string `json:"-"`
	// Requests are for the window, in order.
	Requests []Request `json:"requests"`
}

// Usage is what gitrevenge --help prints.
const Usage = `Git Revenge: a desktop git client.

usage: gitrevenge [<path>...]            open the repository holding each path
       gitrevenge log <file>             the file's history
       gitrevenge blame <file>[:<line>]  blame through time, from that line
       gitrevenge show <commit>          select the commit in the graph
       gitrevenge clone <url> [<folder>] the clone dialog, filled in
       gitrevenge init [<folder>]        create a repository and open it
       gitrevenge apply <patch>...       preview applying patches or a diff
       gitrevenge search <text>...       find the text in the repository's files

  -C <path>   do show, apply or search in the repository at <path>, as git -C does
  --version   print the version
  -h, --help  print this

show, apply and search work in the repository you're in unless -C says otherwise.
When Git Revenge is already open, it does what was asked and comes forward. "git revenge"
does the same as gitrevenge, but git keeps --help for itself: use git revenge -h. To open a
folder named like a command, write ./log.
`

// ReadCommandLine reads args, the command line after the program's name, with relative paths
// read from dir.
func ReadCommandLine(args []string, dir string) CommandLine {
	var cl CommandLine
	problem := func(text string) CommandLine {
		return CommandLine{Requests: []Request{{Kind: "problem", Problem: text + " See gitrevenge --help."}}}
	}
	base := dir
	chdir := false
	i := 0
	// Options come before the command or paths. On a Mac, Finder may add -psn_….
options:
	for ; i < len(args); i++ {
		arg := args[i]
		switch {
		case arg == "--":
			i++
			return withPaths(cl, args[i:], base, chdir)
		case arg == "--version" || arg == "-v":
			return CommandLine{Print: "gitrevenge " + version.Version + "\n"}
		case arg == "--help" || arg == "-h":
			return CommandLine{Print: Usage}
		case arg == "-C":
			if i+1 >= len(args) || args[i+1] == "" {
				return problem("-C needs a path.")
			}
			i++
			base = absolutePath(args[i], base)
			chdir = true
		case strings.HasPrefix(arg, "-C") && len(arg) > 2:
			base = absolutePath(arg[2:], base)
			chdir = true
		case strings.HasPrefix(arg, "-psn_"):
		case strings.HasPrefix(arg, "-") && len(arg) > 1:
			return problem("gitrevenge has no option " + arg + ".")
		default:
			break options
		}
	}
	if i >= len(args) {
		return withPaths(cl, nil, base, chdir)
	}
	command, rest := args[i], args[i+1:]
	switch command {
	case "log", "blame":
		if len(rest) != 1 || rest[0] == "" {
			return problem("gitrevenge " + command + " needs one file.")
		}
		file, line := rest[0], 0
		if command == "blame" {
			file, line = fileAndLine(file)
		}
		cl.Requests = append(cl.Requests, Request{Kind: command, Path: absolutePath(file, base), Line: line})
	case "show":
		if len(rest) != 1 || rest[0] == "" {
			return problem("gitrevenge show needs one commit.")
		}
		cl.Requests = append(cl.Requests, Request{Kind: "show", Path: base, Rev: rest[0]})
	case "clone":
		if len(rest) < 1 || len(rest) > 2 || rest[0] == "" {
			return problem("gitrevenge clone needs a URL, and may name a folder.")
		}
		r := Request{Kind: "clone", URL: rest[0]}
		if len(rest) == 2 && rest[1] != "" {
			r.Path = absolutePath(rest[1], base)
		}
		cl.Requests = append(cl.Requests, r)
	case "init":
		if len(rest) > 1 {
			return problem("gitrevenge init takes one folder.")
		}
		r := Request{Kind: "init", Path: base}
		if len(rest) == 1 && rest[0] != "" {
			r.Path = absolutePath(rest[0], base)
		}
		cl.Requests = append(cl.Requests, r)
	case "apply":
		if len(rest) == 0 {
			return problem("gitrevenge apply needs a patch file or a diff.")
		}
		r := Request{Kind: "apply", Path: base}
		for _, f := range rest {
			if f != "" {
				r.Files = append(r.Files, absolutePath(f, base))
			}
		}
		cl.Requests = append(cl.Requests, r)
	case "search":
		text := strings.TrimSpace(strings.Join(rest, " "))
		if text == "" {
			return problem("gitrevenge search needs something to look for.")
		}
		cl.Requests = append(cl.Requests, Request{Kind: "search", Path: base, Text: text})
	default:
		return withPaths(cl, args[i:], base, chdir)
	}
	return cl
}

// withPaths adds a request to open each path. With none, -C's folder opens, if it was given.
func withPaths(cl CommandLine, paths []string, base string, chdir bool) CommandLine {
	for _, arg := range paths {
		if arg == "" {
			continue
		}
		p := absolutePath(arg, base)
		// A file stands for the folder it's in, so that its repository opens.
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			p = filepath.Dir(p)
		}
		cl.Requests = append(cl.Requests, Request{Kind: "open", Path: p})
	}
	if len(cl.Requests) == 0 && chdir {
		cl.Requests = append(cl.Requests, Request{Kind: "open", Path: base})
	}
	return cl
}

// lineSuffix is blame's :<line>, after the file.
var lineSuffix = regexp.MustCompile(`:([0-9]+)$`)

// fileAndLine splits blame's file:line. A file whose name ends in : and digits can be named
// with :0 after it, which is no line.
func fileAndLine(arg string) (string, int) {
	m := lineSuffix.FindStringSubmatchIndex(arg)
	// C:1 is a path on a drive, not a line.
	if m == nil || m[0] == 0 || runtime.GOOS == "windows" && m[0] == 1 {
		return arg, 0
	}
	line, err := strconv.Atoi(arg[m[2]:m[3]])
	if err != nil {
		return arg, 0
	}
	return arg[:m[0]], line
}

// absolutePath reads p from dir.
func absolutePath(p, dir string) string {
	if runtime.GOOS == "windows" {
		// cmd passes "C:\repo\" as C:\repo" : the backslash before the closing quote escapes
		// it. A path never ends in a quote, so it's the backslash that was meant.
		if cut, ok := strings.CutSuffix(p, `"`); ok {
			p = cut + `\`
		}
	}
	if filepath.IsAbs(p) {
		return filepath.Clean(p)
	}
	// A path on a drive but not from its root, such as D: or D:repo, is read from that
	// drive's own current folder, which only the process knows.
	if filepath.VolumeName(p) != "" || dir == "" {
		if abs, err := filepath.Abs(p); err == nil {
			return abs
		}
		return p
	}
	return filepath.Join(dir, p)
}

// commandLine holds requests from the command line until the window takes them.
type commandLine struct {
	mu       sync.Mutex
	requests []Request
}

// FromCommandLine queues requests for the window and tells it they're there. It is called
// as the app starts, and when another gitrevenge command hands its requests on, which also
// brings the window forward: then there may be none. It's a function, not a method, so that
// Wails doesn't offer it to the frontend.
func FromCommandLine(a *App, requests []Request, raise bool) {
	for _, r := range requests {
		// apply's files were named by the user, as if picked in a file dialog: the preview may
		// read them. Only regular files, as for files dropped on the window.
		for _, f := range r.Files {
			if info, err := os.Stat(f); err == nil && info.Mode().IsRegular() {
				a.chosen.add(f)
			}
		}
	}
	if len(requests) > 0 {
		a.cmdline.mu.Lock()
		a.cmdline.requests = append(a.cmdline.requests, requests...)
		a.cmdline.mu.Unlock()
		a.emit("cmdline:open", nil)
	}
	if raise {
		a.raiseWindow()
	}
}

// TakeCommandLine returns the requests from the command line that the window hasn't taken
// yet, once, in the order they were made.
func (a *App) TakeCommandLine() []Request {
	a.cmdline.mu.Lock()
	defer a.cmdline.mu.Unlock()
	requests := a.cmdline.requests
	a.cmdline.requests = nil
	if requests == nil {
		return []Request{}
	}
	return requests
}

// RepoRelative returns file as a path inside the repository at root, with forward slashes,
// for gitrevenge log and blame. Symbolic links in either are followed first, since git
// gives the root with them resolved.
func (a *App) RepoRelative(root, file string) (string, error) {
	resolved := func(p string) string {
		// The file itself may be gone (its history is still there), so its folder is resolved.
		if r, err := filepath.EvalSymlinks(p); err == nil {
			return r
		}
		if r, err := filepath.EvalSymlinks(filepath.Dir(p)); err == nil {
			return filepath.Join(r, filepath.Base(p))
		}
		return p
	}
	rel, err := filepath.Rel(resolved(root), resolved(file))
	if err != nil || rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", userError(file + " isn't a file in " + root + ".")
	}
	return filepath.ToSlash(rel), nil
}

// ResolveCommit returns the full id of the commit rev names in the repository at path, for
// gitrevenge show: a hash or a prefix of one, a branch, a tag, HEAD~2 and the like.
func (a *App) ResolveCommit(path, rev string) (string, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return "", err
	}
	sha, err := r.Git.ReadString(context.Background(), "rev-parse", "--verify", "--quiet", "--end-of-options", rev+"^{commit}")
	if errors.Is(err, context.Canceled) {
		return "", err
	}
	if err != nil || sha == "" {
		return "", userError("There's no commit " + rev + " in " + filepath.Base(r.Path) + ".")
	}
	return sha, nil
}
