package trust

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// write puts a small file at p, making the folders on the way.
func write(t *testing.T, p string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("x\n"), 0o644); err != nil {
		t.Fatal(err)
	}
}

// physical is a new temporary folder by a path with no link on the way: on macOS the
// temporary folders are under /var, which is one.
func physical(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

// A path that leads to a plain file or folder, or to nothing yet, isn't asked about, whether
// it's in the repository or elsewhere on this computer; one that a link is on the way to is.
func TestAPathIsLookedAtAPartAtATime(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	write(t, filepath.Join(dir, "sub", "plain.txt"))
	other := physical(t)
	write(t, filepath.Join(other, "plain.txt"))
	for _, v := range []string{
		"sub/plain.txt",
		"sub",
		"sub/missing/x",
		"missing",
		"../" + filepath.Base(dir) + "/sub/plain.txt",
		filepath.Join(other, "plain.txt"),
		filepath.ToSlash(filepath.Join(other, "plain.txt")),
		filepath.Join(other, "missing", "x"),
	} {
		if why := whyIn(t, dir, "core.excludesfile", v); why != "" {
			t.Errorf("core.excludesFile = %q: asked about (%s)", v, why)
		}
	}

	if err := os.Symlink(filepath.Join(dir, "sub", "plain.txt"), filepath.Join(dir, "link.txt")); err != nil {
		t.Skip("no symbolic links here: ", err)
	}
	if err := os.Symlink(filepath.Join(dir, "sub"), filepath.Join(dir, "linked")); err != nil {
		t.Skip("no symbolic links to folders here: ", err)
	}
	for _, v := range []string{"link.txt", "linked/plain.txt", "linked/missing", filepath.Join(dir, "linked", "plain.txt")} {
		if why := whyIn(t, dir, "core.excludesfile", v); why == "" {
			t.Errorf("core.excludesFile = %q: not asked about, though a link is on the way", v)
		}
	}
	// A key is a path too, unless it's written out in full.
	if why := whyIn(t, dir, "user.signingkey", "link.txt"); why == "" {
		t.Error("user.signingKey through a link: not asked about")
	}
	// And so is a file:// URL, or a path, where an address goes.
	for _, v := range []string{"linked/r.git", "file://" + filepath.ToSlash(filepath.Join(dir, "linked"))} {
		if why := whyIn(t, dir, "lfs.url", v); why == "" {
			t.Errorf("lfs.url = %q: not asked about, though a link is on the way", v)
		}
	}
}

// ~/ is the home folder, as git reads it; ~name/, someone else's, isn't followed.
func TestAPathFromTheHomeFolder(t *testing.T) {
	home := physical(t)
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	write(t, filepath.Join(home, ".gitignore"))
	for _, v := range []string{"~/.gitignore", "~/missing", "~", ":(optional)~/.gitignore"} {
		if why := whyOf(t, "core.excludesfile", v); why != "" {
			t.Errorf("core.excludesFile = %q: asked about (%s)", v, why)
		}
	}
	if err := os.Symlink(filepath.Join(home, ".gitignore"), filepath.Join(home, "link")); err != nil {
		t.Skip("no symbolic links here: ", err)
	}
	if why := whyOf(t, "core.excludesfile", "~/link"); why == "" {
		t.Error("~/link: not asked about, though it's a link")
	}
}

// On Windows, a path that names another computer or a device is asked about as it's written,
// without being looked at: even a look would make Windows connect to that computer.
func TestWindowsPathsToAnotherComputerOrADevice(t *testing.T) {
	t.Parallel()
	if runtime.GOOS != "windows" {
		t.Skip("Windows's own ways of naming another computer or a device")
	}
	for _, v := range []string{
		`\\attacker.invalid\share\x`,
		"//attacker.invalid/share/x",
		`\\.\pipe\x`,
		`\\?\UNC\attacker.invalid\share\x`,
		`\??\UNC\attacker.invalid\share\x`,
		"/??/UNC/attacker.invalid/share/x",
		`\x`,
		`:(optional)\\attacker.invalid\share\x`,
		"CON",
		"conout$",
		"sub/COM1",
		`no-such-folder\LPT1`,
		"C:x",
		"x:stream",
	} {
		if why := whyOf(t, "core.excludesfile", v); why == "" {
			t.Errorf("core.excludesFile = %q: not asked about", v)
		}
	}
	for key, v := range map[string]string{
		"user.signingkey":      `\\attacker.invalid\share\key`,
		"fetch.bundleuri":      `\\attacker.invalid\share\b.bundle`,
		"lfs.url":              "//attacker.invalid/share/r.git",
		"submodule.lib.url":    `\??\UNC\attacker.invalid\share\lib.git`,
		"remote.origin.lfsurl": `\x`,
	} {
		if why := whyOf(t, key, v); why == "" {
			t.Errorf("%s = %q: not asked about", key, v)
		}
	}
	for _, v := range []string{"NUL", "nul", `C:\no-such-folder\x`, "C:/no-such-folder/x"} {
		if why := whyOf(t, "core.excludesfile", v); why != "" {
			t.Errorf("core.excludesFile = %q: asked about (%s)", v, why)
		}
	}
}

// A linked working tree's own settings are read from its own folder, as git reads them there;
// the main one's from the folder around .git.
func TestTheWorkingFolderOfAGitFolder(t *testing.T) {
	t.Parallel()
	dir := physical(t)
	admin := filepath.Join(dir, "repo", ".git", "worktrees", "wt")
	if err := os.MkdirAll(admin, 0o755); err != nil {
		t.Fatal(err)
	}
	wt := filepath.Join(dir, "wt")
	if err := os.WriteFile(filepath.Join(admin, "gitdir"), []byte(filepath.Join(wt, ".git")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := workTreeOf(admin); got != wt {
		t.Errorf("linked: %q, want %q", got, wt)
	}
	// As worktree.useRelativePaths writes it.
	if err := os.WriteFile(filepath.Join(admin, "gitdir"), []byte("../../../../wt/.git\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := workTreeOf(admin); got != wt {
		t.Errorf("linked, relative: %q, want %q", got, wt)
	}
	if got, want := workTreeOf(filepath.Join(dir, "repo", ".git")), filepath.Join(dir, "repo"); got != want {
		t.Errorf("main: %q, want %q", got, want)
	}
	if got := workTreeOf(filepath.Join(dir, "bare.git")); got != "" {
		t.Errorf("bare: %q, want none", got)
	}
}
