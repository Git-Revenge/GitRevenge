//go:build !windows

package app

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// installLauncher writes script as the command at each of targets (gitrevenge, and git-revenge
// for git revenge) and returns what to tell the user. A command the app didn't write is left
// alone: a link, such as Homebrew makes (also looked for at each of others), or a file
// without launcherMark. When the folder can't be written as this user, the script goes to a
// temporary file and asAdmin copies it to every target, behind one password prompt. asAdmin
// returns errCancelled when the user turns down the password prompt.
func installLauncher(targets []string, script string, others []string, asAdmin func(src string, targets []string) error) (string, error) {
	for _, p := range append(slices.Clone(targets), others...) {
		info, err := os.Lstat(p)
		if err != nil {
			continue
		}
		if info.Mode()&fs.ModeSymlink != 0 {
			return "A gitrevenge command is already installed at " + p + ", by Homebrew or by hand. It was left as it is.", nil
		}
	}
	current := 0
	for _, target := range targets {
		switch existing, err := os.ReadFile(target); {
		case err == nil && string(existing) == script:
			current++
		case err == nil && !strings.Contains(string(existing), launcherMark):
			return "", userError("There's already a different " + filepath.Base(target) + " command at " + target + ". Remove it first if you want this one.")
		}
	}
	if current == len(targets) {
		return "The gitrevenge command is already installed.", nil
	}

	const installed = "The gitrevenge command is installed, and git revenge with it. A new terminal window has them."
	var err error
	for _, target := range targets {
		if err = writeLauncher(target, script); err != nil {
			break
		}
	}
	if err == nil {
		return installed, nil
	}
	if !errors.Is(err, fs.ErrPermission) {
		return "", err
	}
	tmp, err := os.CreateTemp("", "gitrevenge-launcher-*")
	if err != nil {
		return "", err
	}
	defer func() { _ = os.Remove(tmp.Name()) }()
	_, err = tmp.WriteString(script)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return "", err
	}
	switch err := asAdmin(tmp.Name(), targets); {
	case errors.Is(err, errCancelled):
		return "", nil
	case err != nil:
		return "", err
	}
	return installed, nil
}

// errCancelled is what an asAdmin returns when the user turned down the password prompt.
var errCancelled = errors.New("cancelled")

// writeLauncher writes the command as the current user, making its folder if need be.
func writeLauncher(target, script string) error {
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(target, []byte(script), 0o755); err != nil {
		return err
	}
	// WriteFile's mode is cut down by the umask, and isn't applied to a file that was there.
	return os.Chmod(target, 0o755)
}
