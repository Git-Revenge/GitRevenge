package app

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
)

// cliCommands are where the app installs its commands: gitrevenge, and git-revenge, which
// git runs for git revenge (#1329). /usr/local/bin is on everyone's PATH on a Mac (it's in
// /etc/paths), though writing there usually takes an administrator.
var cliCommands = []string{"/usr/local/bin/gitrevenge", "/usr/local/bin/git-revenge"}

// homebrewCommands are where Homebrew on Apple silicon links the commands its cask installs.
// On an Intel Mac it links them at cliCommands.
var homebrewCommands = []string{"/opt/homebrew/bin/gitrevenge", "/opt/homebrew/bin/git-revenge"}

// InstallCommandLineTool installs the gitrevenge command, which opens this app from a
// terminal, and returns what to tell the user. It returns "" when they turned down the
// password prompt.
func (a *App) InstallCommandLineTool() (string, error) {
	exe, err := os.Executable()
	if err == nil {
		exe, err = filepath.EvalSymlinks(exe)
	}
	if err != nil {
		return "", err
	}
	bundle, err := bundleOf(exe)
	if err != nil {
		return "", err
	}
	return installLauncher(cliCommands, launcherScript(bundle), homebrewCommands, copyAsAdmin)
}

// adminCopyScript is the AppleScript that copies the launcher to n targets as root, behind
// one password prompt. The paths reach it through the environment (GITREVENGE_CLI_DIR, _SRC
// and _TARGET0…), so none of them is ever spliced into the script's text.
func adminCopyScript(n int) string {
	var copies strings.Builder
	for i := range n {
		copies.WriteString(` & " && /usr/bin/install -m 0755 " & quoted form of (system attribute "GITREVENGE_CLI_SRC") & " " & quoted form of (system attribute "GITREVENGE_CLI_TARGET` + strconv.Itoa(i) + `")`)
	}
	return `do shell script "/bin/mkdir -p " & quoted form of (system attribute "GITREVENGE_CLI_DIR")` + copies.String() + ` with prompt "Git Revenge wants to install the gitrevenge command." with administrator privileges`
}

func copyAsAdmin(src string, targets []string) error {
	cmd := exec.Command("/usr/bin/osascript", "-e", adminCopyScript(len(targets)))
	cmd.Env = append(os.Environ(), "GITREVENGE_CLI_DIR="+filepath.Dir(targets[0]), "GITREVENGE_CLI_SRC="+src)
	for i, target := range targets {
		cmd.Env = append(cmd.Env, "GITREVENGE_CLI_TARGET"+strconv.Itoa(i)+"="+target)
	}
	out, err := cmd.CombinedOutput()
	if err == nil {
		return nil
	}
	// -128 is AppleScript's "User canceled".
	if strings.Contains(string(out), "(-128)") {
		return errCancelled
	}
	return userError("Couldn't install the gitrevenge command: " + strings.TrimSpace(string(out)))
}
