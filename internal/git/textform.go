package git

import (
	"bytes"
	"context"
	"unicode/utf8"
)

// How a text file is stored, beyond what it says (#1239): how its lines end, and what it's
// encoded in. A diff of the text shows neither, and on Windows they make many of the diffs
// that confuse: a file that went from CRLF to LF, one in Windows-1252, a UTF-8 file that gained
// a byte-order mark.

// How a version's lines end (Side.EOL).
const (
	EOLLF    = "lf"
	EOLCRLF  = "crlf"
	EOLMixed = "mixed"
)

// What a version is encoded in, when it isn't plain UTF-8 (Side.Charset).
const (
	CharsetUTF8BOM = "utf-8-bom"
	CharsetUTF16LE = "utf-16le"
	CharsetUTF16BE = "utf-16be"
	CharsetNotUTF8 = "not-utf-8"
)

var (
	bomUTF8    = []byte{0xEF, 0xBB, 0xBF}
	bomUTF16LE = []byte{0xFF, 0xFE}
	bomUTF16BE = []byte{0xFE, 0xFF}
)

// eolOf is how b's lines end: EOLLF, EOLCRLF or EOLMixed, or "" when it has no line breaks. A
// CR on its own isn't a line break, as git counts them.
func eolOf(b []byte) string {
	lf, crlf := bytes.Count(b, []byte("\n")), bytes.Count(b, []byte("\r\n"))
	switch {
	case lf == 0:
		return ""
	case crlf == lf:
		return EOLCRLF
	case crlf == 0:
		return EOLLF
	}
	return EOLMixed
}

// utf16Of is CharsetUTF16LE or CharsetUTF16BE when b starts with UTF-16's byte-order mark, else
// "". Its characters take two bytes or four, so git compares it as binary, unless the
// working-tree-encoding attribute has it stored as UTF-8.
func utf16Of(b []byte) string {
	switch {
	case bytes.HasPrefix(b, bomUTF16LE):
		return CharsetUTF16LE
	case bytes.HasPrefix(b, bomUTF16BE):
		return CharsetUTF16BE
	}
	return ""
}

// charsetOf is what text b is encoded in, when that isn't plain UTF-8: UTF-16 or UTF-8 by its
// byte-order mark, or CharsetNotUTF8 for bytes UTF-8 can't read, which Contents shows as
// Windows-1252 (#1221). "" for plain UTF-8, ASCII included.
func charsetOf(b []byte) string {
	if c := utf16Of(b); c != "" {
		return c
	}
	if !utf8.Valid(b) {
		return CharsetNotUTF8
	}
	if bytes.HasPrefix(b, bomUTF8) {
		return CharsetUTF8BOM
	}
	return ""
}

// onlyEndings reports whether two versions of a file, read as checked out, differ only in how
// their lines end: they're the same with every line ending in LF. Read as checked out they may
// not differ at all, when git gives both the same endings: then what git stores is compared,
// which a commit that renormalized a file's line endings changed. stored says so, and
// oldEOL and newEOL are then the stored files' endings.
func (r *Repo) onlyEndings(ctx context.Context, from, to FileRef, olds, news []byte) (only, stored bool, oldEOL, newEOL string) {
	if !bytes.Equal(olds, news) {
		return sameButEndings(olds, news), false, "", ""
	}
	// The work tree's file is what's stored there; only versions in git can differ underneath.
	if from.Rev == "" || to.Rev == "" {
		return false, false, "", ""
	}
	a, err := r.storedBytes(ctx, from)
	if err != nil {
		return false, false, "", ""
	}
	b, err := r.storedBytes(ctx, to)
	if err != nil || bytes.Equal(a, b) || !sameButEndings(a, b) {
		return false, false, "", ""
	}
	return true, true, eolOf(a), eolOf(b)
}

// sameButEndings reports whether a and b are the same once each CRLF is read as LF. It walks
// both in place: a diff's texts may be megabytes, and most differ in more than that.
func sameButEndings(a, b []byte) bool {
	i, j := 0, 0
	for i < len(a) && j < len(b) {
		if a[i] == '\r' && i+1 < len(a) && a[i+1] == '\n' {
			i++
		}
		if b[j] == '\r' && j+1 < len(b) && b[j+1] == '\n' {
			j++
		}
		if a[i] != b[j] {
			return false
		}
		i++
		j++
	}
	return i == len(a) && j == len(b)
}

// storedBytes is a version's bytes as git stores them, before the filters that check it out.
func (r *Repo) storedBytes(ctx context.Context, v FileRef) ([]byte, error) {
	return r.readCmd(ctx, Cmd{Args: []string{"cat-file", "blob", v.spec()}, Env: noLazyFetch})
}

// spec is the version as git names it: "HEAD:a.txt", or ":a.txt" for the index.
func (v FileRef) spec() string {
	if v.Rev == ":" {
		return ":" + v.Path
	}
	return v.Rev + ":" + v.Path
}
