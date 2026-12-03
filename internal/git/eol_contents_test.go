package git

import (
	"context"
	"strconv"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// twenty is twenty numbered lines ending in eol, with the replacements given: lines 10 to 20,
// the ones whose text no other line ends with.
func twenty(eol string, replace ...string) string {
	var b strings.Builder
	for i := 1; i <= 20; i++ {
		b.WriteString(strconv.Itoa(i) + eol)
	}
	return strings.NewReplacer(replace...).Replace(b.String())
}

// changedLines counts the lines two texts differ in, line by line, endings included.
func changedLines(a, b string) int {
	la, lb := strings.SplitAfter(a, "\n"), strings.SplitAfter(b, "\n")
	n := 0
	for i := range max(len(la), len(lb)) {
		if i >= len(la) || i >= len(lb) || la[i] != lb[i] {
			n++
		}
	}
	return n
}

// #1223: a file whose lines don't end as git checks it out is compared as git compares it.
// When git sets line endings aside for the file, the other side comes with the file's own
// endings, and only lines whose content changed differ. When git counts them, so does the diff.
func TestContentsOfAFileWhoseLinesDontEndAsCheckedOut(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		// committed with core.autocrlf=false, then config and attributes set for the check.
		committed, attributes, disk string
		config                      []string
		from                        string
		endings                     string
		changed                     int
	}{
		{name: "autocrlf, saved with LF", committed: twenty("\n"), config: []string{"core.autocrlf", "true"}, disk: twenty("\n", "12\n", "twelve\n"), from: ":", endings: "\n", changed: 1},
		{name: "autocrlf, saved with LF, against HEAD", committed: twenty("\n"), config: []string{"core.autocrlf", "true"}, disk: twenty("\n", "12\n", "twelve\n"), from: "HEAD", endings: "\n", changed: 1},
		{name: "autocrlf, saved with CRLF as checked out", committed: twenty("\n"), config: []string{"core.autocrlf", "true"}, disk: twenty("\r\n", "12\r\n", "twelve\r\n"), from: ":", changed: 1},
		{name: "autocrlf input, saved with CRLF", committed: twenty("\n"), config: []string{"core.autocrlf", "input"}, disk: twenty("\r\n", "12\r\n", "twelve\r\n"), from: ":", endings: "\r\n", changed: 1},
		{name: "text eol=lf, saved with CRLF", committed: twenty("\n"), attributes: "* text eol=lf\n", disk: twenty("\r\n", "12\r\n", "twelve\r\n"), from: ":", endings: "\r\n", changed: 1},
		{name: "autocrlf, saved with mixed endings", committed: twenty("\n"), config: []string{"core.autocrlf", "true"}, disk: twenty("\n", "12\n", "twelve\n", "15\n", "15\r\n"), from: ":", endings: "\n", changed: 2},
		// git counts every line: so does the diff.
		{name: "no conversion, saved with CRLF", committed: twenty("\n"), disk: twenty("\r\n", "12\r\n", "twelve\r\n"), from: ":", changed: 20},
		{name: "autocrlf, CRLF stored, saved with LF", committed: twenty("\r\n"), config: []string{"core.autocrlf", "true"}, disk: twenty("\n", "12\n", "twelve\n"), from: ":", changed: 20},
		{name: "-text, saved with CRLF", committed: twenty("\n"), config: []string{"core.autocrlf", "true"}, attributes: "*.txt -text\n", disk: twenty("\r\n", "12\r\n", "twelve\r\n"), from: ":", changed: 20},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			fx := gittest.New(t)
			fx.CommitFile("f.txt", c.committed, "Twenty lines")
			if c.attributes != "" {
				fx.CommitFile(".gitattributes", c.attributes, "Attributes")
			}
			if c.config != nil {
				fx.Git(append([]string{"config"}, c.config...)...)
			}
			fx.WriteFile("f.txt", c.disk)
			from := FileRef{Rev: c.from, Path: "f.txt"}
			if c.from == ":" {
				from = IndexVersion("f.txt")
			}
			fc, err := OpenRepo(newTestRunner(t), fx.Dir).Contents(context.Background(), "f.txt", from, WorkTreeVersion("f.txt"), false)
			if err != nil {
				t.Fatal(err)
			}
			if fc.Endings != c.endings || fc.New.Text != c.disk {
				t.Errorf("endings %q, new as on disk %v", fc.Endings, fc.New.Text == c.disk)
			}
			if n := changedLines(fc.Old.Text, fc.New.Text); n != c.changed {
				t.Errorf("%d lines differ, want %d: old %q", n, c.changed, fc.Old.Text)
			}
		})
	}
}

// The staged side, read again to check it's what was shown, comes in the same form.
func TestVersionAsWithEndings(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("f.txt", twenty("\n"), "Twenty lines")
	fx.Git("config", "core.autocrlf", "true")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	if got, err := repo.VersionAs(ctx, IndexVersion("f.txt"), "", ""); err != nil || got != twenty("\r\n") {
		t.Errorf("as checked out: %q, %v", got, err)
	}
	if got, err := repo.VersionAs(ctx, IndexVersion("f.txt"), "", "\n"); err != nil || got != twenty("\n") {
		t.Errorf("with LF: %q, %v", got, err)
	}
}
