package git

import (
	"context"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// #1239: how a version's lines end, and what it's encoded in when that isn't plain UTF-8.
func TestEOLAndCharsetOf(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name, text, eol, charset string
	}{
		{"LF", "one\ntwo\n", EOLLF, ""},
		{"CRLF", "one\r\ntwo\r\n", EOLCRLF, ""},
		{"mixed", "one\r\ntwo\n", EOLMixed, ""},
		{"no line breaks", "one", "", ""},
		{"a CR alone isn't a line break", "one\rtwo\r", "", ""},
		{"the last line without one", "one\r\ntwo", EOLCRLF, ""},
		{"UTF-8 beyond ASCII", "café\n", EOLLF, ""},
		{"UTF-8 with a byte-order mark", "\xEF\xBB\xBFone\r\n", EOLCRLF, CharsetUTF8BOM},
		{"Windows-1252", "caf\xE9\n", EOLLF, CharsetNotUTF8},
		{"a byte-order mark before bytes that aren't UTF-8", "\xEF\xBB\xBFcaf\xE9\n", EOLLF, CharsetNotUTF8},
		{"UTF-16 LE", "\xFF\xFEo\x00n\x00e\x00", "", CharsetUTF16LE},
		{"UTF-16 BE", "\xFE\xFF\x00o\x00n\x00e", "", CharsetUTF16BE},
	}
	for _, c := range cases {
		b := []byte(c.text)
		// A UTF-16 file's line breaks are two bytes; Contents doesn't read them as text.
		if c.charset != CharsetUTF16LE && c.charset != CharsetUTF16BE {
			if got := eolOf(b); got != c.eol {
				t.Errorf("%s: eolOf = %q, want %q", c.name, got, c.eol)
			}
		}
		if got := charsetOf(b); got != c.charset {
			t.Errorf("%s: charsetOf = %q, want %q", c.name, got, c.charset)
		}
	}
}

func TestSameButEndings(t *testing.T) {
	t.Parallel()
	cases := []struct {
		a, b string
		same bool
	}{
		{"one\r\ntwo\r\n", "one\ntwo\n", true},
		{"one\r\ntwo\n", "one\ntwo\r\n", true},
		{"one\ntwo", "one\r\ntwo", true},
		{"", "", true},
		{"one\r\n", "one\n\n", false},
		{"one\r", "one", false},
		{"one\r\ntwo\r\n", "one\ntwo!\n", false},
		{"one\n", "one\ntwo\n", false},
		{"\r\n", "\n", true},
		{"a\rb\n", "ab\n", false},
	}
	for _, c := range cases {
		if got := sameButEndings([]byte(c.a), []byte(c.b)); got != c.same {
			t.Errorf("sameButEndings(%q, %q) = %v", c.a, c.b, got)
		}
		if got := sameButEndings([]byte(c.b), []byte(c.a)); got != c.same {
			t.Errorf("sameButEndings(%q, %q) = %v, the other way round", c.b, c.a, got)
		}
	}
}

// Contents says how each version is stored, and when two differ only in their line endings.
func TestContentsSaysHowAFileIsStored(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name                   string
		committed, disk        string
		config                 []string
		kind                   string
		oldEOL, newEOL         string
		oldCharset, newCharset string
		only                   bool
		endings                string
	}{
		{name: "a plain change", committed: "one\n", disk: "one\ntwo\n", kind: "text", oldEOL: EOLLF, newEOL: EOLLF},
		{name: "saved with CRLF, nothing else changed", committed: "one\ntwo\n", disk: "one\r\ntwo\r\n", kind: "text", oldEOL: EOLLF, newEOL: EOLCRLF, only: true},
		{name: "saved with CRLF, and a line changed", committed: "one\ntwo\n", disk: "one\r\nTWO\r\n", kind: "text", oldEOL: EOLLF, newEOL: EOLCRLF},
		{name: "one line saved with CRLF", committed: "one\ntwo\n", disk: "one\r\ntwo\n", kind: "text", oldEOL: EOLLF, newEOL: EOLMixed, only: true},
		{name: "a byte-order mark gained", committed: "one\n", disk: "\xEF\xBB\xBFone\n", kind: "text", oldEOL: EOLLF, newEOL: EOLLF, newCharset: CharsetUTF8BOM},
		{name: "Windows-1252 on both sides", committed: "caf\xE9\n", disk: "caf\xE9s\n", kind: "text", oldEOL: EOLLF, newEOL: EOLLF, oldCharset: CharsetNotUTF8, newCharset: CharsetNotUTF8},
		{name: "UTF-16", committed: "\xFF\xFEo\x00n\x00e\x00", disk: "\xFF\xFEt\x00w\x00o\x00", kind: "binary", oldCharset: CharsetUTF16LE, newCharset: CharsetUTF16LE},
		// A character UTF-16 writes without a zero byte, which isBinary would miss.
		{name: "UTF-16 without a zero byte", committed: "\xFF\xFE\x2D\x4E", disk: "\xFF\xFE\x2D\x4E\x2D\x4E", kind: "binary", oldCharset: CharsetUTF16LE, newCharset: CharsetUTF16LE},
		// Where git sets the endings aside (#1223), so does the diff: the endings are still
		// said, as read, and it isn't "only the endings".
		{name: "autocrlf, saved with LF", committed: "one\ntwo\n", disk: "one\nTWO\n", config: []string{"core.autocrlf", "true"}, kind: "text", oldEOL: EOLCRLF, newEOL: EOLLF, endings: "\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			fx := gittest.New(t)
			fx.CommitFile("f.txt", c.committed, "The file")
			if c.config != nil {
				fx.Git(append([]string{"config"}, c.config...)...)
			}
			fx.WriteFile("f.txt", c.disk)
			fc, err := OpenRepo(newTestRunner(t), fx.Dir).Contents(context.Background(), "f.txt", IndexVersion("f.txt"), WorkTreeVersion("f.txt"), false)
			if err != nil {
				t.Fatal(err)
			}
			got := [7]any{fc.Kind, fc.Old.EOL, fc.New.EOL, fc.Old.Charset, fc.New.Charset, fc.OnlyEndings, fc.Endings}
			want := [7]any{c.kind, c.oldEOL, c.newEOL, c.oldCharset, c.newCharset, c.only, c.endings}
			if got != want {
				t.Errorf("kind, EOLs, charsets, only endings, endings = %q, want %q", got, want)
			}
			if fc.StoredEndings {
				t.Error("StoredEndings set for the work tree's file")
			}
		})
	}
}

// A file whose stored line endings were renormalized reads the same on both sides as checked
// out, so the diff would show nothing: what git stores is what changed.
func TestContentsOfARenormalizedFile(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	// Stored with CRLF, as a checkout that doesn't convert commits it.
	fx.CommitFile("f.txt", "one\r\ntwo\r\n", "CRLF stored")
	fx.Git("config", "core.autocrlf", "true")
	fx.Git("add", "--renormalize", "f.txt")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()
	if got := fx.Git("ls-files", "--eol", "f.txt"); !strings.HasPrefix(got, "i/lf ") {
		t.Fatalf("the index doesn't hold LF after --renormalize: %q", got)
	}

	staged, err := repo.Contents(ctx, "f.txt", FileRef{Rev: "HEAD", Path: "f.txt"}, IndexVersion("f.txt"), false)
	if err != nil {
		t.Fatal(err)
	}
	if staged.Old.Text != staged.New.Text {
		t.Fatalf("as checked out the two differ: %q, %q", staged.Old.Text, staged.New.Text)
	}
	if !staged.OnlyEndings || !staged.StoredEndings || staged.Old.EOL != EOLCRLF || staged.New.EOL != EOLLF {
		t.Errorf("staged: only %v, stored %v, %q → %q", staged.OnlyEndings, staged.StoredEndings, staged.Old.EOL, staged.New.EOL)
	}

	// Committed, the commit's diff says the same.
	commit := fx.Commit("Renormalize")
	fc, err := repo.Contents(ctx, "f.txt", FileRef{Rev: commit + "~1", Path: "f.txt"}, FileRef{Rev: commit, Path: "f.txt"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if !fc.OnlyEndings || !fc.StoredEndings || fc.Old.EOL != EOLCRLF || fc.New.EOL != EOLLF {
		t.Errorf("commit: only %v, stored %v, %q → %q", fc.OnlyEndings, fc.StoredEndings, fc.Old.EOL, fc.New.EOL)
	}

	// A commit that changed what the file says too is a change like any other.
	fx.WriteFile("f.txt", "one\ntwo\nthree\n")
	fx.Git("add", "f.txt")
	more := fx.Commit("Three")
	fc, err = repo.Contents(ctx, "f.txt", FileRef{Rev: more + "~1", Path: "f.txt"}, FileRef{Rev: more, Path: "f.txt"}, false)
	if err != nil {
		t.Fatal(err)
	}
	if fc.OnlyEndings || fc.StoredEndings {
		t.Errorf("a change to the text: only %v, stored %v", fc.OnlyEndings, fc.StoredEndings)
	}
}

// An added file has nothing to compare its endings with.
func TestContentsOfAnAddedFileWithCRLF(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "A file")
	fx.WriteFile("f.txt", "one\r\ntwo\r\n")
	fc, err := OpenRepo(newTestRunner(t), fx.Dir).Contents(context.Background(), "f.txt", IndexVersion("f.txt"), WorkTreeVersion("f.txt"), false)
	if err != nil {
		t.Fatal(err)
	}
	if fc.Old.Exists || fc.New.EOL != EOLCRLF || fc.OnlyEndings {
		t.Errorf("old exists %v, new EOL %q, only endings %v", fc.Old.Exists, fc.New.EOL, fc.OnlyEndings)
	}
}
