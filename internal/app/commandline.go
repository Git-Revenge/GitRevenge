package app

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
)

// Opening repositories named on the command line (#1327): `gitrevenge .`, `gitrevenge
// ~/src/kernel`. The paths are read where the command was run and queued here; the window
// takes them (TakePathsToOpen) when it starts, and again whenever another `gitrevenge` hands
// its paths to the app that's already running. The window opens each the way it opens any
// repository, so the trust question is asked as usual.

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

// PathsToOpen reads the paths named in args, the command line after the program's name,
// with relative ones read from dir. A file stands for the folder it's in, so that its
// repository opens. An argument starting with "-" is an option and is skipped: there are
// none yet, and they're kept for later commands. "--" ends the options.
func PathsToOpen(args []string, dir string) []string {
	var paths []string
	options := true
	for _, arg := range args {
		if options && arg == "--" {
			options = false
			continue
		}
		if arg == "" || options && strings.HasPrefix(arg, "-") {
			continue
		}
		p := absolutePath(arg, dir)
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			p = filepath.Dir(p)
		}
		paths = append(paths, p)
	}
	return paths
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

// pathsToOpen holds paths named on the command line until the window takes them.
type pathsToOpen struct {
	mu    sync.Mutex
	paths []string
}

// OpenFromCommandLine queues paths for the window to open and tells it they're there. It is
// called as the app starts, and when another gitrevenge command hands its paths on, which
// also brings the window forward: then paths may be empty. It's a function, not a method,
// so that Wails doesn't offer it to the frontend.
func OpenFromCommandLine(a *App, paths []string, raise bool) {
	if len(paths) > 0 {
		a.cmdline.mu.Lock()
		a.cmdline.paths = append(a.cmdline.paths, paths...)
		a.cmdline.mu.Unlock()
		a.emit("cmdline:open", nil)
	}
	if raise {
		a.raiseWindow()
	}
}

// TakePathsToOpen returns the paths named on the command line that the window hasn't opened
// yet, once, in the order they were named.
func (a *App) TakePathsToOpen() []string {
	a.cmdline.mu.Lock()
	defer a.cmdline.mu.Unlock()
	paths := a.cmdline.paths
	a.cmdline.paths = nil
	if paths == nil {
		return []string{}
	}
	return paths
}
