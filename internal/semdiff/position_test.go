package semdiff

import (
	"strings"
	"testing"
	"time"
)

func TestLineOfAgreesWithLineCol(t *testing.T) {
	t.Parallel()
	tx := split("one\ntwo 😀 three\n\nlast")
	for off := 0; off < len(tx.s); off++ {
		line, _ := lineCol(tx, off)
		if got := lineOf(tx, off); got != line {
			t.Errorf("lineOf(%d) = %d, lineCol says %d", off, got, line)
		}
	}
}

// The cursor gives what measuring each offset from the line's start gives, in any order of
// asking: in order it carries on, out of order or on another line it starts again.
func TestUTF16CursorMatchesMeasuringFromTheStart(t *testing.T) {
	t.Parallel()
	tx := split("ab😀cd\nx😀😀y\n")
	type ask struct{ line, off int }
	asks := []ask{{0, 0}, {0, 2}, {0, 6}, {0, 8}, {0, 2}, {1, 1}, {1, 9}, {0, 8}, {1, 10}, {1, 0}}
	cur := newUTF16Cursor()
	for _, a := range asks {
		body := tx.body(a.line)
		want := utf16Len(body[:a.off])
		if got := cur.to(a.line, body, a.off); got != want {
			t.Errorf("line %d, byte %d: %d units, want %d", a.line, a.off, got, want)
		}
	}
}

// #1175: a minified file is one long line of many tokens. Finding each token's line used to
// measure the line up to it, twice per token: the square of the line's length, which made
// a 116 KB file take 7.5 s. Without the parser, so it times only that part, and sized so the
// old way takes over a minute.
func TestTokensOnOneLongLineCostLittle(t *testing.T) {
	const n = 200_000
	src := strings.Repeat("a;", n/2)
	toks := make([]tok, n)
	for i := range toks {
		toks[i] = tok{from: i, to: i + 1}
	}
	start := time.Now()
	v := newVersion(split(src), toks, map[int]bool{})
	if took := time.Since(start); took > 5*time.Second {
		t.Errorf("placing %d tokens on one line took %v", n, took)
	}
	if v.first[n-1] != 0 || v.last[n-1] != 0 {
		t.Errorf("the last token is on lines %d to %d, want 0", v.first[n-1], v.last[n-1])
	}
}
