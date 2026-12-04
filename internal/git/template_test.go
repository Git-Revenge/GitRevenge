package git

import (
	"context"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// realTempDir is t.TempDir with the links on the way to it followed. On macOS the temp folder
// is under /var, a link to /private/var, and a template a link leads to isn't read.
func realTempDir(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

func writeTemplate(t *testing.T, p, text string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

// templateRepo opens a repository whose user's global config is global, and returns it with
// the repository's fixture. The repository is opened at its folder with links followed, as git
// gives it (rev-parse --show-toplevel). It sets the environment, so its test can't be parallel.
func templateRepo(t *testing.T, global string) (*Repo, *gittest.Repo) {
	t.Helper()
	runner, _ := isolatedConfigRunner(t, global)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "First")
	top, err := filepath.EvalSymlinks(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	return OpenRepo(runner, top), fx
}

// globalTemplate is global config naming p as the commit template.
func globalTemplate(p string) string {
	return "[commit]\n\ttemplate = " + filepath.ToSlash(p) + "\n"
}

func TestCommitTemplateFromGlobalConfig(t *testing.T) {
	// Notepad's byte order mark and Windows line endings, a summary left ready to type after,
	// and comment lines between the message's.
	tpl := writeTemplate(t, filepath.Join(realTempDir(t), "message.txt"),
		"\ufeff[TIDE-] \r\n\r\nWhy:\r\n# Say what was wrong.\r\n\r\nHow:\r\n#\r\n#   feat, fix or docs\r\n\r\n")
	r, _ := templateRepo(t, globalTemplate(tpl))
	got := r.CommitTemplate(context.Background())
	want := CommitTemplate{Path: tpl, Summary: "[TIDE-] ", Body: "Why:\n\nHow:", Notes: []string{"Say what was wrong.", "", "  feat, fix or docs"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("template =\n%#v\nwant\n%#v", got, want)
	}
}

func TestCommitTemplateOnlyComments(t *testing.T) {
	tpl := writeTemplate(t, filepath.Join(realTempDir(t), "message.txt"), "# <type>: <subject>\n\n# Why this change?\n")
	r, _ := templateRepo(t, globalTemplate(tpl))
	got := r.CommitTemplate(context.Background())
	if got.Summary != "" || got.Body != "" || !reflect.DeepEqual(got.Notes, []string{"<type>: <subject>", "Why this change?"}) || got.Problem != "" {
		t.Errorf("template = %#v", got)
	}
	if got.Untouched("") {
		t.Error("an empty message is the template's, but that's refused as empty, not as the template")
	}
}

// A repository's own config can't name the template, nor can a file it includes: it could
// name any file on the computer.
func TestCommitTemplateIgnoresTheRepositorysConfig(t *testing.T) {
	dir := realTempDir(t)
	theirs := writeTemplate(t, filepath.Join(dir, "theirs.txt"), "Theirs\n")
	r, fx := templateRepo(t, "")
	fx.Git("config", "commit.template", filepath.ToSlash(theirs))
	if got := r.CommitTemplate(context.Background()); !reflect.DeepEqual(got, CommitTemplate{}) {
		t.Errorf("from the repository's config: %#v", got)
	}
	fx.Git("config", "--unset", "commit.template")
	writeTemplate(t, filepath.Join(dir, "included"), globalTemplate(theirs))
	fx.Git("config", "include.path", filepath.ToSlash(filepath.Join(dir, "included")))
	if got := r.CommitTemplate(context.Background()); !reflect.DeepEqual(got, CommitTemplate{}) {
		t.Errorf("from a file the repository's config includes: %#v", got)
	}
}

// The user's own template stands, whatever the repository's config says.
func TestCommitTemplateIsTheUsersOverTheRepositorys(t *testing.T) {
	dir := realTempDir(t)
	mine := writeTemplate(t, filepath.Join(dir, "mine.txt"), "Mine\n")
	theirs := writeTemplate(t, filepath.Join(dir, "theirs.txt"), "Theirs\n")
	r, fx := templateRepo(t, globalTemplate(mine))
	fx.Git("config", "commit.template", filepath.ToSlash(theirs))
	if got := r.CommitTemplate(context.Background()); got.Path != mine || got.Summary != "Mine" {
		t.Errorf("template = %#v, want mine", got)
	}
}

// A relative path is taken from the repository's top folder, where git commit runs, and ~ is
// the home folder, as git takes them.
func TestCommitTemplatePathsAsGitTakesThem(t *testing.T) {
	home := realTempDir(t)
	t.Setenv("HOME", home)
	inHome := writeTemplate(t, filepath.Join(home, ".gitmessage"), "From home\n")
	r, _ := templateRepo(t, "[commit]\n\ttemplate = ~/.gitmessage\n")
	if got := r.CommitTemplate(context.Background()); got.Path != inHome || got.Summary != "From home" {
		t.Errorf("~: %#v", got)
	}

	relative, fx := templateRepo(t, "[commit]\n\ttemplate = docs/message.txt\n")
	fx.WriteFile("docs/message.txt", "From the repository\n")
	if got := relative.CommitTemplate(context.Background()); got.Path != filepath.Join(relative.Dir(), "docs", "message.txt") || got.Summary != "From the repository" {
		t.Errorf("relative: %#v", got)
	}
}

// Comment lines start with core.commentChar, which the repository may set: it decides only which
// lines are guidance. With auto, git picks a character no line starts with, so none is.
func TestCommitTemplateCommentChar(t *testing.T) {
	tpl := writeTemplate(t, filepath.Join(realTempDir(t), "message.txt"), "#123 Summary\n; a note\n")
	r, fx := templateRepo(t, globalTemplate(tpl))
	fx.Git("config", "core.commentChar", ";")
	if got := r.CommitTemplate(context.Background()); got.Summary != "#123 Summary" || !reflect.DeepEqual(got.Notes, []string{"a note"}) {
		t.Errorf("commentChar ';': %#v", got)
	}
	fx.Git("config", "core.commentChar", "auto")
	if got := r.CommitTemplate(context.Background()); got.Summary != "#123 Summary" || got.Body != "; a note" || got.Notes != nil {
		t.Errorf("commentChar auto: %#v", got)
	}
}

// symlinkOrSkip makes a symbolic link, or skips the test where that takes rights the tests lack.
func symlinkOrSkip(t *testing.T, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("can't make a symbolic link here: %v", err)
	}
}

// No link on the way to the template is followed: a repository could make one lead to any file
// on the computer, and have its text put in the commit box.
func TestCommitTemplateFollowsNoLink(t *testing.T) {
	dir := realTempDir(t)
	secret := writeTemplate(t, filepath.Join(dir, "elsewhere", "secret.txt"), "A secret\n")

	t.Run("the template", func(t *testing.T) {
		link := filepath.Join(dir, "link.txt")
		symlinkOrSkip(t, secret, link)
		r, _ := templateRepo(t, globalTemplate(link))
		if got := r.CommitTemplate(context.Background()); got.Path != link || got.Summary != "" || !strings.HasPrefix(got.Problem, "It's a link") {
			t.Errorf("template = %#v", got)
		}
	})
	t.Run("a folder on the way", func(t *testing.T) {
		folder := filepath.Join(dir, "folder")
		symlinkOrSkip(t, filepath.Dir(secret), folder)
		r, _ := templateRepo(t, globalTemplate(filepath.Join(folder, "secret.txt")))
		if got := r.CommitTemplate(context.Background()); got.Summary != "" || !strings.Contains(got.Problem, "A folder on the way to it, "+folder+", is a link") {
			t.Errorf("template = %#v", got)
		}
	})
	t.Run("the repository's file a relative path names", func(t *testing.T) {
		r, _ := templateRepo(t, "[commit]\n\ttemplate = .gitmessage\n")
		symlinkOrSkip(t, secret, filepath.Join(r.Dir(), ".gitmessage"))
		if got := r.CommitTemplate(context.Background()); got.Summary != "" || !strings.HasPrefix(got.Problem, "It's a link") {
			t.Errorf("template = %#v", got)
		}
	})
	t.Run("a junction", func(t *testing.T) {
		if runtime.GOOS != "windows" {
			t.Skip("junctions are Windows's")
		}
		junction := filepath.Join(dir, "junction")
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", junction, filepath.Dir(secret)).CombinedOutput(); err != nil {
			t.Fatalf("mklink /J: %v\n%s", err, out)
		}
		r, _ := templateRepo(t, globalTemplate(filepath.Join(junction, "secret.txt")))
		if got := r.CommitTemplate(context.Background()); got.Summary != "" || !strings.Contains(got.Problem, "A folder on the way to it, "+junction+", is a link") {
			t.Errorf("template = %#v", got)
		}
	})
}

func TestCommitTemplateOnlyPlainTextFiles(t *testing.T) {
	dir := realTempDir(t)
	cases := []struct {
		name, path, problem string
	}{
		{"missing", filepath.Join(dir, "missing.txt"), "It isn't there."},
		{"a folder", dir, "It isn't a plain file."},
		{"too large", writeTemplate(t, filepath.Join(dir, "large.txt"), strings.Repeat("x", templateLimit+1)), "It's larger than 64 KB, too large for a message's starting text."},
		{"not text", writeTemplate(t, filepath.Join(dir, "binary.txt"), "Summary\x00\n"), "It isn't text."},
	}
	if runtime.GOOS == "windows" {
		// Refused before anything is read: reading would connect to the computer named.
		cases = append(cases, struct{ name, path, problem string }{"on another computer", `\\server.invalid\share\message.txt`, "Only a template on a drive letter, such as C:, is read: reading a path like this one can connect to another computer."})
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r, _ := templateRepo(t, globalTemplate(c.path))
			if got := r.CommitTemplate(context.Background()); got.Path != c.path || got.Summary != "" || got.Problem != c.problem {
				t.Errorf("template = %#v, want the problem %q", got, c.problem)
			}
		})
	}
	// Exactly the limit is read.
	at := writeTemplate(t, filepath.Join(dir, "at-limit.txt"), strings.Repeat("x", templateLimit))
	if text, problem := readTemplate(at); problem != "" || len(text) != templateLimit {
		t.Errorf("at the limit: %d bytes, %q", len(text), problem)
	}
}

// modeOnly is a file as Stat describes it, by its mode alone.
type modeOnly fs.FileMode

func (m modeOnly) Name() string       { return "x" }
func (m modeOnly) Size() int64        { return 0 }
func (m modeOnly) Mode() fs.FileMode  { return fs.FileMode(m) }
func (m modeOnly) ModTime() time.Time { return time.Time{} }
func (m modeOnly) IsDir() bool        { return fs.FileMode(m).IsDir() }
func (m modeOnly) Sys() any           { return nil }

// The placeholder cloud storage leaves for a file, which Go calls irregular on Windows, is read
// as the file; a folder, a pipe, a device or a socket isn't a file to read.
func TestWhatCountsAsAPlainFile(t *testing.T) {
	t.Parallel()
	for mode, want := range map[fs.FileMode]bool{
		0o644:                             true,
		fs.ModeIrregular:                  runtime.GOOS == "windows",
		fs.ModeDir | fs.ModeIrregular:     false,
		fs.ModeDir:                        false,
		fs.ModeSymlink:                    false,
		fs.ModeNamedPipe:                  false,
		fs.ModeDevice | fs.ModeCharDevice: false,
		fs.ModeSocket:                     false,
	} {
		if got := PlainFile(modeOnly(mode)); got != want {
			t.Errorf("%v: %v, want %v", mode, got, want)
		}
	}
}

func TestCommitTemplateUntouched(t *testing.T) {
	t.Parallel()
	tpl := CommitTemplate{Summary: "[TIDE-] ", Body: "Why:\n\nHow:"}
	for msg, want := range map[string]bool{
		"[TIDE-]\n\nWhy:\n\nHow:":              true,
		"  [TIDE-]\n\n\nWhy:  \nHow:\n":        true,
		"[TIDE-] \r\n\r\nWhy:\r\n\r\nHow:\r\n": true,
		"[TIDE-12] Fix\n\nWhy:\n\nHow:":        false,
		"[TIDE-]\n\nWhy: it broke\n\nHow:":     false,
		"[TIDE-]":                              false,
		"":                                     false,
	} {
		if got := tpl.Untouched(msg); got != want {
			t.Errorf("Untouched(%q) = %v, want %v", msg, got, want)
		}
	}
	if (CommitTemplate{}).Untouched("") {
		t.Error("no template: nothing is untouched")
	}
}

// git itself never reads a repository's commit.template for the app: folding staged changes into
// the last commit (commit --amend --no-edit) would read it, and refuse when it's the last
// commit's message, "Aborting commit; you did not edit the message." (baseArgs).
func TestGitReadsNoTemplateForTheApp(t *testing.T) {
	t.Parallel()
	repo, fx := openTestRepo(t)
	last := fx.Git("log", "-1", "--format=%B")
	theirs := writeTemplate(t, filepath.Join(t.TempDir(), "theirs.txt"), last+"\n")
	fx.Git("config", "commit.template", filepath.ToSlash(theirs))
	fx.WriteFile("b.txt", "b\n")
	fx.Git("add", "b.txt")
	if _, err := repo.AmendStaged(context.Background()); err != nil {
		t.Fatalf("fold into the last commit: %v", err)
	}
	if got := fx.Git("log", "-1", "--format=%B"); got != last {
		t.Errorf("message = %q, want %q", got, last)
	}
}
