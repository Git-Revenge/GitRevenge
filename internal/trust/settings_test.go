package trust

import (
	"context"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// whyOf says what the scan makes of one setting in the own config of a repository whose
// working folder is empty, by a path with no link on the way, as the scan has it from git.
func whyOf(t *testing.T, key, value string) string {
	t.Helper()
	return whyIn(t, physical(t), key, value)
}

// whyIn says what the scan makes of one setting in the own config of the repository at dir.
func whyIn(t *testing.T, dir, key, value string) string {
	t.Helper()
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	s := &scanner{ctx: context.Background(), runner: git.NewRunner(bin)}
	gitDir := filepath.Join(dir, ".git")
	return s.why(key, value, place{workTree: dir, gitDir: gitDir, common: gitDir})
}

func TestTheSettingsFileReads(t *testing.T) {
	t.Parallel()
	rules, err := parseRules(settingsText)
	if err != nil {
		t.Fatal(err)
	}
	if len(rules["core"]) < 50 || len(rules["lfs"]) < 40 {
		t.Errorf("settings.txt looks cut short: %d core lines, %d lfs lines", len(rules["core"]), len(rules["lfs"]))
	}
	for _, bad := range []string{"maybe core.editor", "ask core.editor", "ok core", "ok .editor"} {
		if _, err := parseRules(bad); err == nil {
			t.Errorf("%q was read as a line", bad)
		}
	}
}

// Keys are as git lists them: the section and the setting in lower case, the subsection as
// written.
func TestWhichSettingsAreAskedAbout(t *testing.T) {
	t.Parallel()
	tests := []struct {
		key, value string
		asks       bool
	}{
		// What everyday use leaves in a config.
		{"core.repositoryformatversion", "0", false},
		{"core.autocrlf", "input", false},
		{"core.fsmonitor", "true", false},
		{"core.fsmonitor", "", false},
		{"remote.origin.url", "https://example.com/o/r.git", false},
		{"remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*", false},
		{"remote.origin.gh-resolved", "base", false},
		{"branch.main.merge", "refs/heads/main", false},
		{"branch.feature/x.vscode-merge-base", "origin/main", false},
		{"user.email", "me@example.com", false},
		{"submodule.lib.url", "https://example.com/o/lib.git", false},
		{"submodule.lib.update", "rebase", false},
		{"http.postbuffer", "524288000", false},
		{"http.sslverify", "true", false},
		{"credential.https://example.com.username", "me", false},
		{"lfs.repositoryformatversion", "0", false},
		{"lfs.https://example.com/o/r.git/info/lfs.access", "basic", false},
		{"lfs.transfer.maxretries", "3", false},
		{"gui.wmstate", "normal", false},
		{"maintenance.commit-graph.auto", "100", false},
		{"core.protectntfs", "true", false},
		{"log.showsignature", "false", false},
		{"fetch.fsck.badtimezone", "ignore", false},
		{"receive.fsck.nullsha1", "warn", false},
		{"blame.ignorerevsfile", ".git-blame-ignore-revs", false},
		// Files git reads, and places it reaches, when they're plainly on this computer or a
		// server's: paths in the repository, nothing there yet, a key written out in full.
		{"core.excludesfile", ".myignore", false},
		{"core.excludesfile", ":(optional).myignore", false},
		{"core.excludesfile", "/dev/null", false},
		{"core.excludesfile", "", false},
		{"core.attributesfile", "attributes/extra", false},
		{"diff.orderfile", "order.txt", false},
		{"mailmap.file", ".mailmap-extra", false},
		{"fsck.skiplist", "skip.txt", false},
		{"fetch.fsck.skiplist", "skip.txt", false},
		{"receive.fsck.skiplist", "skip.txt", false},
		{"user.signingkey", "key::ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOx", false},
		{"user.signingkey", "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOx me@example.com", false},
		{"user.signingkey", "0123456789ABCDEF", false},
		{"fetch.bundleuri", "https://example.com/bundles/list", false},
		{"submodule.lib.url", "../lib.git", false},
		{"submodule.lib.url", "git@example.com:o/lib.git", false},
		{"lfs.url", "https://example.com/o/r.git/info/lfs", false},
		{"lfs.pushurl", "https://example.com/o/r.git/info/lfs", false},
		{"remote.origin.lfsurl", "https://example.com/o/r.git/info/lfs", false},
		{"remote.origin.lfspushurl", "https://example.com/o/r.git/info/lfs", false},
		// Another tool's own section: git does nothing with it.
		{"gitflow.branch.master", "main", false},
		{"svn-remote.svn.url", "https://example.com/svn", false},
		{"gitrevenge.cleanuponpull", "true", false},

		// Programs.
		{"core.fsmonitor", "watcher --stdin", true},
		{"core.sshcommand", "ssh -o x", true},
		{"alias.lfs", "!x", true},
		{"alias.co.command", "checkout", true},
		{"hook.lint.command", "x", true},
		{"hook.lint.event", "pre-commit", true},
		{"gpg.ssh.defaultkeycommand", "x", true},
		{"gpg.ssh.program", "x", true},
		{"gc.recentobjectshook", "x", true},
		{"tar.tar.gz.command", "x", true},
		{"rebase.instructionformat", "%s", true},
		{"mergetool.vimdiff.layout", "LOCAL,REMOTE", true},
		{"filter.x.process", "x", true},
		{"submodule.lib.update", "!x", true},
		{"lfs.extension.x.clean", "x %f", true},
		{"lfs.extension.x.priority", "0", true},
		{"lfs.customtransfer.x.path", "x", true},
		{"lfs.standalonetransferagent", "x", true},
		{"lfs.https://example.com/.standalonetransferagent", "x", true},
		// Where git connects, and whose word it takes.
		{"http.proxy", "http://proxy.example:8080", true},
		{"http.sslverify", "false", true},
		{"http.https://example.com/.sslcainfo", "ca.pem", true},
		{"credential.helper", "store", true},
		{"credential.https://example.com.helper", "store", true},
		{"credential.credentialstore", "plaintext", true},
		{"credential.protectprotocol", "false", true},
		{"gpg.ssh.allowedsignersfile", "signers", true},
		{"log.showsignature", "true", true},
		{"core.protectntfs", "false", true},
		{"branch.main.mergeoptions", "-s ours", true},
		// Files git reads, and places it reaches, that aren't plainly on this computer, or
		// that the check doesn't follow; and where git writes the repository's contents.
		{"core.excludesfile", "~someone/.gitignore", true},
		{"core.excludesfile", "%(prefix)/etc/gitignore", true},
		{"lfs.url", "file://attacker.invalid/share/r.git", true},
		{"lfs.pushurl", "file://attacker.invalid/share/r.git", true},
		{"remote.origin.lfsurl", "file://attacker.invalid/share/r.git", true},
		{"remote.origin.lfspushurl", "file://attacker.invalid/share/r.git", true},
		{"fetch.bundleuri", "file://attacker.invalid/share/b.bundle", true},
		{"submodule.lib.url", "file://attacker.invalid/share/lib.git", true},
		{"gc.repackfilterto", "filtered/pack", true},
		// A setting in a section git reads, that the file has no line for.
		{"core.somethinganewergitadded", "x", true},
		{"lfs.somethingnew", "x", true},
		{"remote.origin.somethingnew", "x", true},
		{"core.x.fsmonitor", "x", true},
	}
	for _, tt := range tests {
		why := whyOf(t, tt.key, tt.value)
		if (why != "") != tt.asks {
			t.Errorf("%s = %q: asked about %v (%q), want %v", tt.key, tt.value, why != "", why, tt.asks)
		}
	}
}

// The settings the scan's first list didn't have (GHSA-rmr5-26gc-4x2r), as git writes them.
func TestSettingsTheFirstListMissedAreFound(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	settings := map[string]string{
		"hook.lint.command":                "no-such-program",
		"hook.lint.event":                  "pre-commit",
		"lfs.extension.x.clean":            "no-such-program %f",
		"alias.lfs":                        "!no-such-program",
		"gpg.ssh.defaultKeyCommand":        "no-such-program",
		"lfs.customtransfer.x.path":        "no-such-program",
		"lfs.standalonetransferagent":      "x",
		"tar.tar.gz.command":               "no-such-program",
		"gc.recentObjectsHook":             "no-such-program",
		"rebase.instructionFormat":         "%s",
		"http.proxy":                       "http://proxy.example:8080",
		"http.sslVerify":                   "false",
		"trace2.eventTarget":               "trace.json",
		"core.somethingANewerGitMightAdd":  "x",
		"credential.https://x.example.foo": "x",
	}
	var want []string
	for key, value := range settings {
		fx.Git("config", key, value)
		first, last := strings.Index(key, "."), strings.LastIndex(key, ".")
		name := strings.ToLower(key)
		if first != last {
			name = strings.ToLower(key[:first]) + key[first:last] + strings.ToLower(key[last:])
		}
		want = append(want, "config:"+name)
	}
	slices.Sort(want)
	found := scan(t, fx)
	if got := names(found); !slices.Equal(got, want) {
		t.Errorf("found\n %v\nwant\n %v", got, want)
	}
	for _, f := range found {
		if f.Why == "" || f.Where != "" {
			t.Errorf("%s: why %q, where %q", f.Name, f.Why, f.Where)
		}
	}
}

// What Git LFS, git gui, the GitHub CLI, VS Code and git itself leave in a config that was
// never touched by hand: none of it is a reason to ask.
func TestWhatOrdinaryToolsWriteIsntAskedAbout(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "one")
	for key, value := range map[string]string{
		"filter.lfs.clean":                                     "git-lfs clean -- %f",
		"filter.lfs.smudge":                                    "git-lfs smudge -- %f",
		"filter.lfs.process":                                   "git-lfs filter-process",
		"filter.lfs.required":                                  "true",
		"lfs.repositoryformatversion":                          "0",
		"lfs.https://example.com/o/r.git/info/lfs.access":      "basic",
		"lfs.https://example.com/o/r.git/info/lfs.locksverify": "true",
		"remote.origin.url":                                    "https://example.com/o/r.git",
		"remote.origin.fetch":                                  "+refs/heads/*:refs/remotes/origin/*",
		"remote.origin.gh-resolved":                            "base",
		"remote.origin.promisor":                               "true",
		"remote.origin.partialclonefilter":                     "blob:none",
		"branch.main.remote":                                   "origin",
		"branch.main.merge":                                    "refs/heads/main",
		"branch.main.vscode-merge-base":                        "origin/main",
		"branch.main.gh-merge-base":                            "main",
		"gui.wmstate":                                          "normal",
		"gui.geometry":                                         "1205x669+182+182 216 255",
		"extensions.worktreeConfig":                            "true",
		"index.version":                                        "4",
		"maintenance.auto":                                     "false",
		"maintenance.strategy":                                 "incremental",
		"submodule.active":                                     ".",
		"submodule.lib.url":                                    "https://example.com/o/lib.git",
		"submodule.lib.active":                                 "true",
		"gitflow.branch.master":                                "main",
		"svn-remote.svn.url":                                   "https://example.com/svn",
		"blame.ignoreRevsFile":                                 ".git-blame-ignore-revs",
		"commit.gpgsign":                                       "true",
		"user.signingkey":                                      "ABCDEF",
		"pull.rebase":                                          "true",
		"http.postBuffer":                                      "524288000",
		"credential.https://dev.azure.com.useHttpPath":         "true",
		"core.longpaths":                                       "true",
		"core.sparseCheckout":                                  "true",
	} {
		fx.Git("config", key, value)
	}
	if found := scan(t, fx); len(found) != 0 {
		t.Errorf("found %+v", found)
	}
}

// Every setting the installed git documents has a line in settings.txt. For the release the
// file was last checked against, a setting without one fails the test. A newer git's new
// settings are only listed: the scan asks about them until they've been given a line, which
// is the safe side, and a release's checklist says to look (docs/RELEASING.md).
func TestEverySettingGitDocumentsHasALine(t *testing.T) {
	t.Parallel()
	bin, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git not installed")
	}
	r := git.NewRunner(bin)
	ctx := context.Background()
	keys, err := r.ConfigKeys(ctx)
	if err != nil {
		t.Skip("git help --config: ", err)
	}
	said, err := r.Output(ctx, git.Cmd{Args: []string{"version"}})
	if err != nil {
		t.Fatal(err)
	}
	version, err := git.ParseVersion(said)
	if err != nil {
		t.Fatal(err)
	}
	var missing []string
	for _, k := range keys {
		// A condition for includeIf, which git's list names beside the settings.
		if strings.HasPrefix(k, "hasconfig:") {
			continue
		}
		// A sample of the setting: "x" wherever its name takes any value.
		parts := strings.Split(k, ".")
		for i, p := range parts {
			if placeholder(p) {
				parts[i] = "x"
			}
		}
		section, sub, variable, ok := splitKey(strings.Join(parts, "."))
		if _, found := settings().find(section, sub, variable); !ok || !found {
			missing = append(missing, k)
		}
	}
	if len(missing) == 0 {
		return
	}
	if version.Major == auditedGit.Major && version.Minor == auditedGit.Minor {
		t.Errorf("git %s documents settings that settings.txt has no line for:\n  %s", version, strings.Join(missing, "\n  "))
		return
	}
	t.Logf("git %s (settings.txt was checked against %d.%d) documents settings it has no line for; the scan asks about them:\n  %s",
		version, auditedGit.Major, auditedGit.Minor, strings.Join(missing, "\n  "))
}
