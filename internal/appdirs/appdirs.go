// Package appdirs says where the app keeps its own files: settings, caches and the web view's
// storage. Normally that's the system's folders. On Windows, a folder named data beside
// gitrevenge.exe turns on portable mode, and everything goes in it instead, so a copy on a
// removable drive leaves nothing on the computer it runs on (#1298).
package appdirs

import (
	"os"
	"path/filepath"
	"runtime"
	"sync"
)

// Name is the folder the app's files go in under the system's folders.
const Name = "GitRevenge"

var portable = sync.OnceValue(func() string {
	if runtime.GOOS != "windows" {
		return ""
	}
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return portableDir(exe)
})

// portableDir is the data folder beside exe, or "" when there's none.
func portableDir(exe string) string {
	dir := filepath.Join(filepath.Dir(exe), "data")
	if info, err := os.Stat(dir); err == nil && info.IsDir() {
		return dir
	}
	return ""
}

// Portable is the data folder when the app runs in portable mode, or "".
func Portable() string { return portable() }

// Config is the folder settings are kept in: GitRevenge under the system's config folder
// (%APPDATA% on Windows), or the data folder itself in portable mode.
func Config() (string, error) {
	if p := portable(); p != "" {
		return p, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, Name), nil
}

// Cache is the folder caches are kept in: GitRevenge under the system's cache folder
// (%LOCALAPPDATA% on Windows), or data\cache in portable mode.
func Cache() (string, error) {
	if p := portable(); p != "" {
		return filepath.Join(p, "cache"), nil
	}
	base, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, Name), nil
}

// WebView is the folder WebView2 keeps the page's storage in: data\webview in portable mode,
// or "" for WebView2's own choice (%APPDATA%\gitrevenge.exe).
func WebView() string {
	if p := portable(); p != "" {
		return filepath.Join(p, "webview")
	}
	return ""
}

// GitPath resolves gitPath from settings. In portable mode a relative path is taken from the
// folder gitrevenge.exe is in, so a git on the same removable drive is found wherever the
// drive is mounted. Otherwise, and for an absolute path, it's returned as it is.
func GitPath(gitPath string) string {
	p := portable()
	if gitPath == "" || p == "" || filepath.IsAbs(gitPath) {
		return gitPath
	}
	return filepath.Join(filepath.Dir(p), gitPath)
}
