//go:build !windows

package app

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const testBundle = "/Applications/Git Revenge.app"

// noAdmin fails the test if the install asks for an administrator.
func noAdmin(t *testing.T) func(src string, targets []string) error {
	return func(string, []string) error {
		t.Helper()
		t.Error("asked for an administrator")
		return nil
	}
}

func TestInstallLauncherWritesARunnableScript(t *testing.T) {
	target := filepath.Join(t.TempDir(), "not", "there", "yet", "gitrevenge")
	script := launcherScript(testBundle)
	said, err := installLauncher([]string{target}, script, nil, noAdmin(t))
	if err != nil || !strings.Contains(said, "is installed") {
		t.Fatalf("said %q, err %v", said, err)
	}
	got, err := os.ReadFile(target)
	if err != nil || string(got) != script {
		t.Fatalf("wrote %q, err %v", got, err)
	}
	if info, _ := os.Stat(target); info.Mode().Perm() != 0o755 {
		t.Errorf("mode %v, want 0755", info.Mode().Perm())
	}
	if out, err := exec.Command("/bin/sh", "-n", target).CombinedOutput(); err != nil {
		t.Errorf("the script doesn't parse: %v\n%s", err, out)
	}

	// Asked again, it says so and changes nothing.
	said, err = installLauncher([]string{target}, script, nil, noAdmin(t))
	if err != nil || !strings.Contains(said, "already installed") {
		t.Errorf("the second time: said %q, err %v", said, err)
	}
}

// The script the app wrote runs open on the bundle with the arguments it was given.
func TestInstalledLauncherPassesItsArguments(t *testing.T) {
	dir := t.TempDir()
	// The same script, with a stand-in for /usr/bin/open that prints what it was run with.
	open := filepath.Join(dir, "open")
	if err := os.WriteFile(open, []byte("#!/bin/sh\nprintf '<%s>' \"$@\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	script := strings.Replace(launcherScript(`/Apps/It's here/Git Revenge.app`), "/usr/bin/open", shellQuote(open), 1)
	target := filepath.Join(dir, "gitrevenge")
	if _, err := installLauncher([]string{target}, script, nil, noAdmin(t)); err != nil {
		t.Fatal(err)
	}
	// Run from a folder of its own: the app is told that folder, since open starts it in /.
	cmd := exec.Command(target, "a repo", "two")
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	want := `<-n><-a></Apps/It's here/Git Revenge.app><--env><GITREVENGE_CWD=` + dir + `><--args><a repo><two>`
	if err != nil || string(out) != want {
		t.Errorf("ran with %s, err %v; want %s", out, err, want)
	}
}

func TestInstallLauncherReplacesItsOwnOlderScript(t *testing.T) {
	target := filepath.Join(t.TempDir(), "gitrevenge")
	if _, err := installLauncher([]string{target}, launcherScript("/Users/sam/Downloads/Git Revenge.app"), nil, noAdmin(t)); err != nil {
		t.Fatal(err)
	}
	script := launcherScript(testBundle)
	if said, err := installLauncher([]string{target}, script, nil, noAdmin(t)); err != nil || !strings.Contains(said, "is installed") {
		t.Fatalf("said %q, err %v", said, err)
	}
	if got, _ := os.ReadFile(target); string(got) != script {
		t.Errorf("still the older script:\n%s", got)
	}
}

func TestInstallLauncherLeavesSomeoneElsesCommand(t *testing.T) {
	target := filepath.Join(t.TempDir(), "gitrevenge")
	theirs := "#!/bin/sh\necho mine\n"
	if err := os.WriteFile(target, []byte(theirs), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := installLauncher([]string{target}, launcherScript(testBundle), nil, noAdmin(t)); err == nil {
		t.Error("no error for a command that isn't the app's")
	}
	if got, _ := os.ReadFile(target); string(got) != theirs {
		t.Errorf("their command was overwritten:\n%s", got)
	}
}

// Homebrew's cask links the command, either where the app would write it or in its own folder.
func TestInstallLauncherLeavesALinkedCommand(t *testing.T) {
	for _, where := range []string{"at the target", "elsewhere"} {
		t.Run(where, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(dir, "gitrevenge")
			link := target
			if where == "elsewhere" {
				link = filepath.Join(dir, "homebrew-gitrevenge")
			}
			if err := os.Symlink(filepath.Join(dir, "cask-wrapper.sh"), link); err != nil {
				t.Fatal(err)
			}
			said, err := installLauncher([]string{target}, launcherScript(testBundle), []string{link}, noAdmin(t))
			if err != nil || !strings.Contains(said, link) {
				t.Fatalf("said %q, err %v", said, err)
			}
			if where == "elsewhere" {
				if _, err := os.Lstat(target); err == nil {
					t.Error("wrote a second command beside the linked one")
				}
			}
		})
	}
}

// A folder this user can't write, as /usr/local/bin usually is, sends the script through the
// administrator's copy.
func TestInstallLauncherAsksAnAdministratorWhenItCannotWrite(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root can write anywhere")
	}
	locked := filepath.Join(t.TempDir(), "locked")
	if err := os.Mkdir(locked, 0o555); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(locked, "gitrevenge")
	script := launcherScript(testBundle)

	var copied string
	said, err := installLauncher([]string{target}, script, nil, func(src string, to []string) error {
		if len(to) != 1 || to[0] != target {
			t.Errorf("asked to copy to %q", to)
		}
		got, err := os.ReadFile(src)
		copied = string(got)
		return err
	})
	if err != nil || !strings.Contains(said, "is installed") {
		t.Fatalf("said %q, err %v", said, err)
	}
	if copied != script {
		t.Errorf("handed the administrator %q", copied)
	}

	// Turning down the password prompt isn't an error, and says nothing.
	said, err = installLauncher([]string{target}, script, nil, func(string, []string) error { return errCancelled })
	if said != "" || err != nil {
		t.Errorf("after cancelling: said %q, err %v", said, err)
	}

	failed := errors.New("no")
	if _, err = installLauncher([]string{target}, script, nil, func(string, []string) error { return failed }); !errors.Is(err, failed) {
		t.Errorf("after a failed copy: err %v", err)
	}
}

// git revenge: git-revenge is the same script, installed beside gitrevenge, behind one
// password prompt when the folder needs an administrator (#1329).
func TestInstallLauncherWritesBothCommands(t *testing.T) {
	dir := t.TempDir()
	targets := []string{filepath.Join(dir, "gitrevenge"), filepath.Join(dir, "git-revenge")}
	script := launcherScript(testBundle)
	said, err := installLauncher(targets, script, nil, noAdmin(t))
	if err != nil || !strings.Contains(said, "git revenge") {
		t.Fatalf("said %q, err %v", said, err)
	}
	for _, target := range targets {
		if got, err := os.ReadFile(target); err != nil || string(got) != script {
			t.Errorf("%s: wrote %q, err %v", target, got, err)
		}
	}
	// One of them out of date is installed again.
	if err := os.WriteFile(targets[1], []byte("#!/bin/sh\n"+launcherMark+"\nold\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if said, err := installLauncher(targets, script, nil, noAdmin(t)); err != nil || strings.Contains(said, "already") {
		t.Errorf("said %q, err %v", said, err)
	}
	if said, err := installLauncher(targets, script, nil, noAdmin(t)); err != nil || !strings.Contains(said, "already installed") {
		t.Errorf("said %q, err %v", said, err)
	}

	if os.Geteuid() == 0 {
		return
	}
	locked := filepath.Join(t.TempDir(), "locked")
	if err := os.Mkdir(locked, 0o555); err != nil {
		t.Fatal(err)
	}
	targets = []string{filepath.Join(locked, "gitrevenge"), filepath.Join(locked, "git-revenge")}
	asked := 0
	if _, err := installLauncher(targets, script, nil, func(_ string, to []string) error {
		asked++
		if len(to) != 2 || to[0] != targets[0] || to[1] != targets[1] {
			t.Errorf("asked to copy to %q", to)
		}
		return nil
	}); err != nil || asked != 1 {
		t.Errorf("asked an administrator %d times, err %v", asked, err)
	}
}

// --version and --help print in the terminal, which open can't do: they run the binary.
func TestInstalledLauncherPrintsWithTheBinary(t *testing.T) {
	dir := t.TempDir()
	bundle := filepath.Join(dir, "Git Revenge.app")
	bin := filepath.Join(bundle, "Contents", "MacOS")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin, "gitrevenge"), []byte("#!/bin/sh\nprintf 'binary<%s>' \"$@\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	open := filepath.Join(dir, "open")
	if err := os.WriteFile(open, []byte("#!/bin/sh\nprintf 'open'\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "gitrevenge")
	script := strings.Replace(launcherScript(bundle), "/usr/bin/open", shellQuote(open), 1)
	if _, err := installLauncher([]string{target}, script, nil, noAdmin(t)); err != nil {
		t.Fatal(err)
	}
	for args, want := range map[string]string{"--version": "binary<--version>", "-h": "binary<-h>", "--help": "binary<--help>", "log x": "open"} {
		out, err := exec.Command(target, strings.Fields(args)...).CombinedOutput()
		if err != nil || string(out) != want {
			t.Errorf("%s: got %q, err %v; want %q", args, out, err, want)
		}
	}
}
