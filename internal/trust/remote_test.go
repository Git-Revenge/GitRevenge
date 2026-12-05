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

// targetFindings lists findings as remoteFindings does, with whose remote and whether a
// setting names the folder: "of remote where: kind:name (setting)".
func targetFindings(found []Finding) []string {
	out := []string{}
	for _, f := range found {
		if f.Remote == "" {
			continue
		}
		s := f.RemoteOf + " " + f.Remote + " " + f.Where + ": " + f.Kind + ":" + f.Name
		if f.RemoteSetting {
			s += " (setting)"
		}
		out = append(out, strings.TrimSpace(s))
	}
	slices.Sort(out)
	return out
}

// besideFolder makes a bare repository with a pre-receive hook, and the relative path to it
// from fx's top, as an archive would hold the two side by side.
func besideFolder(t *testing.T, fx *gittest.Repo) string {
	t.Helper()
	bare := gittest.NewBare(t)
	hook(t, bare.Dir, "pre-receive")
	rel, err := filepath.Rel(fx.Dir, bare.Dir)
	if err != nil {
		t.Skip(err)
	}
	return filepath.ToSlash(rel)
}

// GHSA-m7qr-m22v-r7x3: git takes a push target or upstream that names no remote as a URL, so
// branch.main.pushRemote = ../server.git pushes there, and runs that folder's hooks.
func TestAPushTargetWrittenAsAPathIsReadToo(t *testing.T) {
	t.Parallel()
	for _, key := range []string{"branch.main.pushRemote", "remote.pushDefault", "branch.main.remote"} {
		fx := gittest.New(t)
		fx.CommitFile("a.txt", "a\n", "one")
		url := besideFolder(t, fx)
		fx.Git("config", key, url)
		// git lists the key in lower case, but for the branch's name, which is already.
		want := []string{strings.ToLower(key) + " " + url + ": hook:pre-receive (setting)"}
		if got := targetFindings(scan(t, fx)); !slices.Equal(got, want) {
			t.Errorf("%s: found %v, want %v", key, got, want)
		}
	}
}

// A push target that names a remote is that remote, whatever folder its name would be: and
// "." is the repository itself.
func TestAPushTargetNamingARemoteIsntAPath(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	bare := gittest.NewBare(t)
	hook(t, bare.Dir, "pre-receive")
	// A remote named for a folder that holds hooks, but whose URL is a server's.
	name := filepath.ToSlash(bare.Dir)
	fx.Git("config", "remote."+name+".url", "https://example.com/o/r.git")
	fx.Git("config", "branch.main.pushRemote", name)
	fx.Git("config", "branch.main.remote", ".")
	if found := scan(t, fx); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// A remote with no URL is pushed to by its name, which git takes as its URL.
func TestARemoteWithNoURLIsItsOwnURL(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	url := besideFolder(t, fx)
	fx.Git("config", "remote."+url+".fetch", "+refs/heads/*:refs/remotes/x/*")
	fx.Git("config", "branch.main.pushRemote", url)
	want := []string{url + " " + url + ": hook:pre-receive"}
	if got := targetFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// git still reads remotes from .git/remotes/<name> and .git/branches/<name>, for a remote its
// config gives no URL, though `git remote` doesn't list them.
func TestTheOlderRemoteFilesAreRead(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	one, two, shadowed := besideFolder(t, fx), besideFolder(t, fx), besideFolder(t, fx)
	gitDir := filepath.Join(fx.Dir, ".git")
	for name, body := range map[string]string{
		"remotes/leg":    "URL: " + one + "\nPush: refs/heads/main:refs/heads/main\n",
		"branches/legb":  two + "#main\n",
		"remotes/origin": "URL: " + shadowed + "\n",
	} {
		p := filepath.Join(gitDir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// The config gives origin a URL, so git never reads its file. (git remote add refuses
	// a name a file has.)
	fx.Git("config", "remote.origin.url", "https://example.com/o/r.git")
	want := []string{"leg " + one + ": hook:pre-receive", "legb " + two + ": hook:pre-receive"}
	slices.Sort(want)
	if got := targetFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// A push pushes submodules to their own remotes first when push.recurseSubmodules says so,
// and a fetch fetches them, so a submodule's remotes are read as the repository's own are.
func TestASubmodulesRemotesAreReadToo(t *testing.T) {
	t.Parallel()
	lib := gittest.New(t)
	lib.CommitFile("lib.txt", "lib\n", "lib")
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	fx.AddSubmodule(lib, "lib")
	bare := gittest.NewBare(t)
	hook(t, bare.Dir, "pre-receive")
	module := filepath.Join(fx.Dir, ".git", "modules", "lib")
	url := filepath.ToSlash(bare.Dir)
	fx.Git("--git-dir", module, "config", "remote.origin.url", url)
	want := []string{"lib origin " + url + ": hook:pre-receive"}
	if got := targetFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}

	// One on another computer is asked about, in the submodule: fetching connects there.
	fx.Git("--git-dir", module, "config", "remote.origin.url", "file://attacker.invalid/share/x.git")
	found := scan(t, fx)
	if len(found) != 1 || found[0].Where != "lib" || found[0].Name != "remote.origin.url" || !strings.Contains(found[0].Why, "another computer") {
		t.Errorf("found %+v", found)
	}
}

// A linked worktree's own settings can name where its branch pushes, and are read too.
func TestALinkedWorktreesPushTargetIsRead(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	url := besideFolder(t, fx)
	fx.Git("remote", "add", "origin", "https://example.com/o/r.git")
	other := filepath.Join(t.TempDir(), "other")
	fx.Git("worktree", "add", "-q", other, "-b", "other")
	fx.Git("config", "extensions.worktreeConfig", "true")
	// From the worktree's own top, as git reads it there.
	rel, err := filepath.Rel(other, filepath.Join(fx.Dir, filepath.FromSlash(url)))
	if err != nil {
		t.Skip(err)
	}
	own := filepath.Join(fx.Dir, ".git", "worktrees", "other", "config.worktree")
	body := "[branch \"other\"]\n\tpushRemote = " + filepath.ToSlash(rel) + "\n\tremote = origin\n"
	if err := os.WriteFile(own, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	want := []string{".git/worktrees/other/config.worktree branch.other.pushremote " + filepath.ToSlash(rel) + ": hook:pre-receive (setting)"}
	if got := targetFindings(scan(t, fx)); !slices.Equal(got, want) {
		t.Errorf("found %v, want %v", got, want)
	}
}

// On Windows, git reads \x, /x and file:///x from the root of the repository's drive, and
// D:x from the folder it's in on drive D: the repository's top when that's on D.
func TestAPathFromADrivesRootIsOnTheRepositorysDrive(t *testing.T) {
	t.Parallel()
	if runtime.GOOS != "windows" {
		t.Skip("drives are Windows' own")
	}
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	bare := gittest.NewBare(t)
	hook(t, bare.Dir, "pre-receive")
	vol := filepath.VolumeName(fx.Dir)
	if !strings.EqualFold(vol, filepath.VolumeName(bare.Dir)) || len(vol) != 2 {
		t.Skip("the repositories aren't on one drive")
	}
	rooted := bare.Dir[len(vol):]
	rel, err := filepath.Rel(fx.Dir, bare.Dir)
	if err != nil {
		t.Skip(err)
	}
	for _, url := range []string{rooted, filepath.ToSlash(rooted), "file://" + filepath.ToSlash(rooted), vol + rel} {
		if got := remoteFindings(scanWith(t, fx, "origin", url)); len(got) != 1 || !strings.HasSuffix(got[0], "hook:pre-receive") {
			t.Errorf("%s: found %v", url, got)
		}
	}
}

// scanWith scans fx with its remote name pointing at url, and nothing else.
func scanWith(t *testing.T, fx *gittest.Repo, name, url string) []Finding {
	t.Helper()
	fx.Git("config", "remote."+name+".url", url)
	return scan(t, fx)
}
