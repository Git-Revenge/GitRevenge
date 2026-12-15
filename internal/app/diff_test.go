package app

import (
	"encoding/base64"
	"errors"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/gittest"
	"github.com/git-revenge/gitrevenge/internal/semdiff"
)

func TestFileContentsModes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "v1\n", "first")
	fx.CommitFile("a.txt", "v2\n", "second")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "v3\n")
	fx.Git("add", "a.txt")
	fx.WriteFile("a.txt", "v4\n")

	cases := []struct {
		mode, commit, old, new string
	}{
		{DiffCommit, fx.Head(), "v1\n", "v2\n"},
		{DiffStaged, "", "v2\n", "v3\n"},
		{DiffUnstaged, "", "v3\n", "v4\n"},
	}
	for _, c := range cases {
		fc, err := a.FileContents(tab.Path, c.mode, c.commit, "a.txt", "", false)
		if err != nil || fc.Old.Text != c.old || fc.New.Text != c.new {
			t.Errorf("%s: old %q new %q err %v", c.mode, fc.Old.Text, fc.New.Text, err)
		}
	}
	root := fx.Git("rev-list", "--max-parents=0", "HEAD")
	if fc, _ := a.FileContents(tab.Path, DiffCommit, root, "a.txt", "", false); fc.Old.Exists || fc.New.Text != "v1\n" {
		t.Fatalf("root commit = %+v", fc)
	}
}

func TestPartialStagingGuards(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "one\ntwo\n", "base")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("a.txt", "ONE\nTWO\n")

	// Stage the first line only, based on what the UI saw.
	if err := a.SetStagedContent(tab.Path, "a.txt", "one\ntwo\n", "ONE\ntwo\n", "", ""); err != nil {
		t.Fatal(err)
	}
	if got := fx.Git("show", ":a.txt"); got != "ONE\ntwo" {
		t.Fatalf("index = %q", got)
	}
	// A stale view (index changed since) is refused.
	if err := a.SetStagedContent(tab.Path, "a.txt", "one\ntwo\n", "x\n", "", ""); !errors.Is(err, errChanged) {
		t.Fatalf("stale stage err = %v", err)
	}

	// Discard the second line's change in the work tree.
	if _, err := a.SetWorkTreeContent(tab.Path, "a.txt", "ONE\nTWO\n", "ONE\ntwo\n", ""); err != nil {
		t.Fatal(err)
	}
	// The file changed on disk since the view: refuse rather than clobber.
	fx.WriteFile("a.txt", "edited elsewhere\n")
	if _, err := a.SetWorkTreeContent(tab.Path, "a.txt", "ONE\ntwo\n", "x\n", ""); !errors.Is(err, errChanged) {
		t.Fatalf("stale discard err = %v", err)
	}
	if b, _ := os.ReadFile(fx.Path("a.txt")); string(b) != "edited elsewhere\n" {
		t.Fatal("newer edits must not be overwritten")
	}
}

// #1221: a file that isn't UTF-8 comes a character per byte, so the page has its text and
// staging or discarding part of it keeps every other byte. Before, it came with U+FFFD in
// place of those bytes, and every hunk or line was refused as changed since.
func TestStagingPartOfAFileThatIsntUTF8(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	menu := func(price, end string) string {
		return "nom = \"caf\xe9\"\nville = \"Orl\xe9ans\"\nprix = " + price + "\nfin = \"" + end + "\"\n"
	}
	fx.CommitFile("menu.ini", menu("3", "d\xe9j\xe0"), "Add the menu")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("menu.ini", menu("4", "d\xe9j\xe0 vu"))

	fc, err := a.FileContents(tab.Path, DiffUnstaged, "", "menu.ini", "", false)
	if err != nil || fc.Encoding != git.Windows1252 || !strings.Contains(fc.Old.Text, "café") {
		t.Fatalf("contents = %+v, %v", fc, err)
	}
	// Stage the price only, as the page does: the index's text with that line changed.
	staged := strings.Replace(fc.Old.Text, "prix = 3", "prix = 4", 1)
	if err := a.SetStagedContent(tab.Path, "menu.ini", fc.Old.Text, staged, fc.Encoding, fc.Endings); err != nil {
		t.Fatal(err)
	}
	if got := fx.Git("show", ":menu.ini") + "\n"; got != menu("4", "d\xe9j\xe0") {
		t.Errorf("index = %q", got)
	}
	// Discard the other change.
	fc, _ = a.FileContents(tab.Path, DiffUnstaged, "", "menu.ini", "", false)
	kept := strings.Replace(fc.New.Text, " vu", "", 1)
	if _, err := a.SetWorkTreeContent(tab.Path, "menu.ini", fc.New.Text, kept, fc.Encoding); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("menu.ini")); string(b) != menu("4", "d\xe9j\xe0") {
		t.Errorf("work tree = %q", b)
	}

	// Text read as UTF-8, as the page had it before: refused as changed since.
	if err := a.SetStagedContent(tab.Path, "menu.ini", "nom = \"caf�\"\n", "x\n", "", ""); !errors.Is(err, errChanged) {
		t.Errorf("as UTF-8: %v", err)
	}
	// A character Windows-1252 has no byte for is refused, and says which.
	fc, _ = a.FileContents(tab.Path, DiffWorkTree, "", "menu.ini", "", false)
	_, err = a.SetWorkTreeContent(tab.Path, "menu.ini", fc.New.Text, fc.New.Text+"→\n", fc.Encoding)
	if err == nil || !strings.Contains(err.Error(), "“→” can't be written to menu.ini") {
		t.Errorf("unencodable: %v", err)
	}
	if b, _ := os.ReadFile(fx.Path("menu.ini")); string(b) != menu("4", "d\xe9j\xe0") {
		t.Errorf("work tree = %q", b)
	}
}

// #1223: a file saved with LF in a checkout that writes CRLF (core.autocrlf=true) shows only
// the lines whose content changed, as git counts them. Staging one hunk stores only that
// hunk, with LF as git stores it, and discarding one leaves the rest of the file with LF.
func TestStagingPartOfAFileSavedWithLFWhereGitWritesCRLF(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	lines := func(eol string, replace ...string) string {
		var b strings.Builder
		for i := 10; i < 30; i++ {
			b.WriteString(strconv.Itoa(i) + eol)
		}
		return strings.NewReplacer(replace...).Replace(b.String())
	}
	fx.CommitFile("f.txt", lines("\n"), "Twenty lines")
	fx.Git("config", "core.autocrlf", "true")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("f.txt", lines("\n", "12\n", "twelve\n", "27\n", "twenty-seven\n"))

	fc, err := a.FileContents(tab.Path, DiffUnstaged, "", "f.txt", "", false)
	if err != nil || fc.Endings != "\n" || fc.Old.Text != lines("\n") {
		t.Fatalf("contents = %+v, %v", fc, err)
	}
	// Stage line 12 only, as the page does: the index's text with that line changed.
	staged := strings.Replace(fc.Old.Text, "12\n", "twelve\n", 1)
	if err := a.SetStagedContent(tab.Path, "f.txt", fc.Old.Text, staged, fc.Encoding, fc.Endings); err != nil {
		t.Fatal(err)
	}
	if got := fx.Git("cat-file", "blob", ":f.txt") + "\n"; got != lines("\n", "12\n", "twelve\n") {
		t.Errorf("index = %q", got)
	}
	// Without the endings it was shown with, the staged side isn't what was shown.
	fc, _ = a.FileContents(tab.Path, DiffUnstaged, "", "f.txt", "", false)
	if err := a.SetStagedContent(tab.Path, "f.txt", fc.Old.Text, fc.Old.Text, fc.Encoding, ""); !errors.Is(err, errChanged) {
		t.Errorf("without endings: %v", err)
	}
	// Discard the other change.
	kept := strings.Replace(fc.New.Text, "twenty-seven\n", "27\n", 1)
	if _, err := a.SetWorkTreeContent(tab.Path, "f.txt", fc.New.Text, kept, fc.Encoding); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(fx.Path("f.txt")); string(b) != lines("\n", "12\n", "twelve\n") {
		t.Errorf("work tree = %q", b)
	}
}

func TestFileImage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	// A 1x1 PNG.
	png := "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
	fx.WriteFile("docs/img/dot.png", png)
	fx.WriteFile("docs/readme.md", "![dot](img/dot.png)")
	head := fx.Commit("docs with an image")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}

	img, err := a.FileImage(tab.Path, DiffCommit, head, "docs/img/dot.png")
	if err != nil || !strings.HasPrefix(img.URL, "data:image/png;base64,") || img.Missing != nil {
		t.Fatalf("FileImage(png) = %.40q, %v", img.URL, err)
	}
	for _, p := range []string{"docs/readme.md", "docs/missing.png", "../outside.png", "/etc/passwd"} {
		if img, err := a.FileImage(tab.Path, DiffUnstaged, "", p); err != nil || img.URL != "" || img.Missing != nil {
			t.Errorf("FileImage(%q) = %+v, %v; want empty", p, img, err)
		}
	}
}

func TestFileData(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	pdf := "%PDF-1.4\n\x00\x01\x02 binary bytes\n%%EOF\n"
	fx.WriteFile("docs/spec.pdf", pdf)
	head := fx.Commit("add a pdf")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	got, err := a.FileData(tab.Path, DiffCommit, head, "docs/spec.pdf")
	if err != nil {
		t.Fatal(err)
	}
	if raw, _ := base64.StdEncoding.DecodeString(got); string(raw) != pdf {
		t.Fatalf("FileData = %q", raw)
	}
	if got, err := a.FileData(tab.Path, DiffUnstaged, "", "docs/missing.pdf"); err != nil || got != "" {
		t.Fatalf("missing file = %q, %v", got, err)
	}
}

func TestFileDiffComparesTheVersions(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "keep\nold line\nkeep\n", "first")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "keep\nnew line\nkeep\n")
	fd, err := a.FileDiff(tab.Path, DiffUnstaged, "", "a.txt", "", false, ReadCode)
	if err != nil {
		t.Fatal(err)
	}
	if fd.Contents.New.Text != "keep\nnew line\nkeep\n" || fd.Diff == nil {
		t.Fatalf("got %+v", fd)
	}
	if len(fd.Diff.Blocks) != 1 || fd.Diff.Blocks[0].OldStart != 1 || fd.Diff.Blocks[0].NewEnd != 2 || fd.Diff.Algorithm != "myers" {
		t.Errorf("diff %+v, want line 2 changed, by myers", fd.Diff)
	}
	if want := 0; len(fd.Diff.Blocks[0].New) == 0 || fd.Diff.Blocks[0].New[0].From != want {
		t.Errorf("marks %+v, want the first word of line 2", fd.Diff.Blocks[0].New)
	}
}

func TestFileDiffFollowsGitsAlgorithmUnlessOneIsChosen(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\nb\n", "first")
	fx.Git("config", "diff.algorithm", "Histogram")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("a.txt", "a\nc\n")
	if got, _ := a.GitDiffAlgorithm(tab.Path); got != "histogram" {
		t.Errorf("git's algorithm = %q, want histogram", got)
	}
	fd, err := a.FileDiff(tab.Path, DiffUnstaged, "", "a.txt", "", false, ReadCode)
	if err != nil || fd.Diff.Algorithm != "histogram" {
		t.Fatalf("algorithm %v, %v; want histogram, from git", fd.Diff, err)
	}

	p, _ := a.Preferences()
	p.DiffAlgorithm, p.DiffMoves = "patience", false
	if err := a.SetPreferences(p); err != nil {
		t.Fatal(err)
	}
	if fd, _ = a.FileDiff(tab.Path, DiffUnstaged, "", "a.txt", "", false, ReadCode); fd.Diff.Algorithm != "patience" {
		t.Errorf("algorithm %s, want patience, as chosen", fd.Diff.Algorithm)
	}
	if p, _ = a.Preferences(); p.DiffAlgorithm != "patience" || p.DiffMoves || !p.DiffRibbon {
		t.Errorf("preferences %+v, want patience, no moves, the ribbon", p)
	}
	p.DiffAlgorithm = "quantum"
	if err := a.SetPreferences(p); err == nil {
		t.Error("took an unknown line diff")
	}
}

func TestFileDiffLeavesBinaryFilesUncompared(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("b.bin", "a\x00b", "first")
	tab, _ := a.OpenRepo(fx.Dir)
	fx.WriteFile("b.bin", "a\x00c")
	fd, err := a.FileDiff(tab.Path, DiffUnstaged, "", "b.bin", "", false, ReadCode)
	if err != nil || fd.Contents.Kind != "binary" || fd.Diff != nil {
		t.Errorf("got %+v, %v; want a binary file with no diff", fd, err)
	}
}

func TestFileDiffReadsCodeInTheFilesLanguage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	src := "package p\n\nconst maxHours = 0x30\n"
	fx.CommitFile("a.go", src, "first")
	fx.CommitFile("b.inc", src, "an include")
	fx.CommitFile(".gitattributes", "*.inc linguist-language=Go\n", "attributes")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	after := strings.Replace(src, "0x30", "48", 1)
	fx.WriteFile("a.go", after)
	fx.WriteFile("b.inc", after)
	for _, file := range []string{"a.go", "b.inc"} {
		// The patient read: on a busy machine even a small file can miss the quick one.
		fd, err := a.FileDiff(tab.Path, DiffUnstaged, "", file, "", false, ReadPatient)
		if err != nil {
			t.Fatal(err)
		}
		if fd.Diff.Engine != "code" || fd.Diff.Language != "Go" || len(fd.Diff.Blocks) != 1 || fd.Diff.Blocks[0].Kind != "format" {
			t.Errorf("%s: %+v, want it read as Go, formatting only", file, fd.Diff)
		}
		// Lines still say what the file is, so the view can offer reading it as code.
		fd, err = a.FileDiff(tab.Path, DiffUnstaged, "", file, "", false, ReadLines)
		if err != nil {
			t.Fatal(err)
		}
		if fd.Diff.Engine != "lines" || fd.Diff.Language != "Go" || fd.Diff.Blocks[0].Kind != "" {
			t.Errorf("%s by lines: %+v", file, fd.Diff)
		}
	}
	if _, err := a.FileDiff(tab.Path, DiffUnstaged, "", "a.go", "", false, "sideways"); err == nil {
		t.Error("took an unknown way to read")
	}

	p, _ := a.Preferences()
	if !p.DiffCode || p.DiffHideFormatting || len(p.Languages) != len(semdiff.Languages()) {
		t.Errorf("preferences %+v, want code on, formatting shown, every language", p)
	}
	p.DiffCode, p.DiffHideFormatting = false, true
	if err := a.SetPreferences(p); err != nil {
		t.Fatal(err)
	}
	if p, _ = a.Preferences(); p.DiffCode || !p.DiffHideFormatting {
		t.Errorf("preferences %+v, want lines only, formatting hidden", p)
	}
}

func TestFormattingOnlyMarksFilesWithNothingElse(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("fmt.go", "package p\n\nconst a = 0x30\n", "first")
	fx.CommitFile("real.go", "package p\n\nconst a = 1\n", "second")
	fx.CommitFile("notes.txt", "a\n", "third")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("fmt.go", "package p\n\nconst a = 48\n")
	fx.WriteFile("real.go", "package p\n\nconst a = 2\n")
	fx.WriteFile("notes.txt", "b\n")
	got, err := a.FormattingOnly(tab.Path, DiffUnstaged, "", []string{"fmt.go", "real.go", "notes.txt"})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(got, ",") != "fmt.go" {
		t.Errorf("formatting only: %q, want fmt.go", got)
	}
	fx.Git("add", "-A")
	fx.Git("commit", "-qm", "edits")
	head := strings.TrimSpace(fx.Git("rev-parse", "HEAD"))
	if got, _ = a.FormattingOnly(tab.Path, DiffCommit, head, []string{"fmt.go", "real.go"}); strings.Join(got, ",") != "fmt.go" {
		t.Errorf("in the commit: %q, want fmt.go", got)
	}
}

// #1070: a file whose quick read runs out of time, as a small one can on a busy machine, is
// read again with longer, and keeps its mark. It used to lose it, and macOS CI failed.
func TestFormattingOnlyReadsAgainWhenTheQuickReadRunsOut(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.reads.quick = time.Nanosecond
	fx := gittest.New(t)
	fx.CommitFile("fmt.go", "package p\n\nconst a = 0x30\n", "first")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("fmt.go", "package p\n\nconst a = 48\n")
	got, err := a.FormattingOnly(tab.Path, DiffUnstaged, "", []string{"fmt.go"})
	if err != nil || strings.Join(got, ",") != "fmt.go" {
		t.Errorf("formatting only: %q, %v; want fmt.go", got, err)
	}
}

// The app reads within semdiff's own limits; only tests give it longer (#1310).
func TestTheAppReadsCodeWithinSemdiffsLimits(t *testing.T) {
	a := New()
	if q, p := a.reads.quickRead(), a.reads.patientRead(); q != semdiff.QuickRead || p != semdiff.PatientRead {
		t.Errorf("reads in %v, then %v; want %v, then %v", q, p, semdiff.QuickRead, semdiff.PatientRead)
	}
}

func TestFileDiffReadsAScriptByItsFirstLine(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	fx := gittest.New(t)
	fx.CommitFile("deploy", "#!/bin/sh\necho 'a b'\n", "first")
	tab, err := a.OpenRepo(fx.Dir)
	if err != nil {
		t.Fatal(err)
	}
	fx.WriteFile("deploy", "#!/bin/sh\necho \"a b\"\n")
	fd, err := a.FileDiff(tab.Path, DiffUnstaged, "", "deploy", "", false, ReadPatient)
	if err != nil {
		t.Fatal(err)
	}
	if fd.Diff.Engine != "code" || fd.Diff.Language != "Shell" || len(fd.Diff.Blocks) != 1 || fd.Diff.Blocks[0].Kind != "format" {
		t.Errorf("%+v, want it read as Shell, formatting only", fd.Diff)
	}
}
