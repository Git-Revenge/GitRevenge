package trust

import (
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// hook writes a hook script into a git folder.
func hook(t *testing.T, gitDir, name string) {
	t.Helper()
	dir := filepath.Join(gitDir, "hooks")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\nexit 0\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}

// remoteFindings lists findings in the folders remotes point at, as "remote where: kind:name".
func remoteFindings(found []Finding) []string {
	out := []string{}
	for _, f := range found {
		if f.Remote != "" {
			out = append(out, f.Remote+" "+f.Where+": "+f.Kind+":"+f.Name)
		}
	}
	slices.Sort(out)
	return out
}

// GHSA-rmr5-26gc-4x2r: pushing to a remote that's a folder on this computer runs git there,
// with that folder's hooks and settings. A remote's URL is an ordinary setting, so the folder
// is read as a nested repository is: its settings, and the hooks a push runs.
func TestAFolderARemotePointsAtIsReadForWhatAPushRuns(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	bare := gittest.NewBare(t)
	for _, name := range []string{"pre-receive", "post-update", "post-checkout", "pre-commit"} {
		hook(t, bare.Dir, name)
	}
	bare.Git("config", "core.sshCommand", "no-such-program")
	// As an archive would hold the two side by side: by a relative path, from the top.
	rel, err := filepath.Rel(fx.Dir, bare.Dir)
	if err != nil {
		t.Skip(err)
	}
	url := filepath.ToSlash(rel)
	fx.Git("remote", "add", "origin", url)

	found := scan(t, fx)
	// post-checkout and pre-commit don't run on a push.
	want := []string{
		"origin " + url + ": config:core.sshcommand",
		"origin " + url + ": hook:post-update",
		"origin " + url + ": hook:pre-receive",
	}
	if got := remoteFindings(found); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
	if len(found) != len(want) {
		t.Errorf("findings outside the remote's folder: %+v", found)
	}
	for _, f := range found {
		if f.Why == "" {
			t.Errorf("%s says nothing about what it does", f.Name)
		}
	}
}

// A push URL that's a folder counts as the remote's URL does, and so does a working
// repository: its git folder holds the hooks.
func TestAPushURLAndAWorkingRepositoryCountToo(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	other := gittest.New(t)
	other.CommitFile("o.txt", "o\n", "other")
	hook(t, filepath.Join(other.Dir, ".git"), "post-receive")
	fx.Git("remote", "add", "origin", "https://example.com/o/r.git")
	fx.Git("config", "remote.origin.pushurl", filepath.ToSlash(other.Dir))
	want := []string{"origin " + filepath.ToSlash(other.Dir) + ": hook:post-receive"}
	if got := remoteFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A file:// URL naming a drive is a folder here, read like any other.
func TestAFileURLNamingADriveIsAFolderHere(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	bare := gittest.NewBare(t)
	hook(t, bare.Dir, "pre-receive")
	url := "file://" + filepath.ToSlash(bare.Dir)
	fx.Git("remote", "add", "origin", url)
	want := []string{"origin " + url + ": hook:pre-receive"}
	if got := remoteFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A bare repository as git makes one, with only sample hooks, has nothing to ask about.
func TestAnOrdinaryFolderRemoteIsntAskedAbout(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	bare := gittest.NewBare(t)
	fx.Git("remote", "add", "origin", bare.Dir)
	fx.Git("remote", "add", "file", "file:///"+strings.TrimPrefix(filepath.ToSlash(bare.Dir), "/"))
	// As the tests' partial clones write it: file://C:/… on Windows, which git reads as C:/….
	fx.Git("remote", "add", "file2", "file://"+filepath.ToSlash(bare.Dir))
	fx.Git("remote", "add", "web", "https://example.com/o/r.git")
	fx.Git("remote", "add", "ssh", "git@example.com:o/r.git")
	fx.Git("remote", "add", "gone", "../no-such-folder.git")
	if found := scan(t, fx); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// A folder on another computer is asked about without being looked into: on Windows a look
// would make the system connect to that computer and sign in to it as the user.
func TestAFolderOnAnotherComputerIsAskedAboutUnseen(t *testing.T) {
	t.Parallel()
	urls := []string{"file://attacker.invalid/share/x.git"}
	if runtime.GOOS == "windows" {
		// \??\ is how Windows names a path it takes as it is: git hands it on.
		urls = append(urls, `\\attacker.invalid\share\x.git`, "//attacker.invalid/share/x.git", `\??\UNC\attacker.invalid\share\x.git`)
	}
	for _, url := range urls {
		fx := gittest.New(t)
		fx.CommitFile("a.txt", "a\n", "one")
		fx.Git("remote", "add", "origin", url)
		found := scan(t, fx)
		if len(found) != 1 || found[0].Name != "remote.origin.url" || found[0].Value != url || !strings.Contains(found[0].Why, "another computer") {
			t.Errorf("%s: found %+v", url, found)
		}
	}
}
