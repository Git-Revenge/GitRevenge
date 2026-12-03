package git

import (
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"
)

// A text file that isn't UTF-8 (#1221), in Windows-1252, Latin-1, Shift JIS or the like,
// reaches the page as Windows-1252: one character for each byte. Sent as it is, Go's JSON
// encoder would turn every byte that isn't UTF-8 into U+FFFD, and whatever the page sent back
// would be written with U+FFFD in its place. Every write turns the characters back into the
// same bytes (Encode), so staging or discarding part of such a file keeps every other byte.

// Windows1252 is the encoding given for text that isn't UTF-8. Its five unassigned bytes
// stand for the C1 control characters of the same number, so every byte has a character and
// every character its byte.
const Windows1252 = "windows-1252"

// ErrNotUTF8 means text that was read as UTF-8 isn't UTF-8 now.
var ErrNotUTF8 = errors.New("not UTF-8")

// UnencodableError means text holds a character its file's encoding has no byte for.
type UnencodableError struct {
	Char rune
}

func (e *UnencodableError) Error() string {
	return fmt.Sprintf("%q has no byte in Windows-1252", e.Char)
}

// cp1252 is Windows-1252's characters for bytes 0x80 to 0x9F; below and above them it agrees
// with Latin-1, where each byte is the character of the same number.
var cp1252 = [32]rune{
	0x20AC, 0x0081, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, // € ‚ ƒ „ … † ‡
	0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008D, 0x017D, 0x008F, // ˆ ‰ Š ‹ Œ Ž
	0x0090, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014, // ‘ ’ “ ” • – —
	0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x009D, 0x017E, 0x0178, // ˜ ™ š › œ ž Ÿ
}

// cp1252Byte is cp1252 the other way round.
var cp1252Byte = func() map[rune]byte {
	m := make(map[rune]byte, len(cp1252))
	for i, c := range cp1252 {
		m[c] = byte(0x80 + i)
	}
	return m
}()

// textEncoding is the encoding to give texts compared with each other: "" when they're all
// UTF-8, else Windows1252 for every one of them, so that the same bytes read the same.
func textEncoding(texts ...[]byte) string {
	for _, b := range texts {
		if !utf8.Valid(b) {
			return Windows1252
		}
	}
	return ""
}

// decode is b as text in encoding: as it is for "", else a Windows-1252 character per byte.
func decode(b []byte, encoding string) string {
	if encoding != Windows1252 {
		return string(b)
	}
	var s strings.Builder
	s.Grow(len(b) + len(b)/4)
	for _, c := range b {
		if c >= 0x80 && c < 0xA0 {
			s.WriteRune(cp1252[c-0x80])
		} else {
			s.WriteRune(rune(c))
		}
	}
	return s.String()
}

// Encode is text in encoding as bytes again, the way back from what Contents and Conflict
// give: unchanged for "", which is UTF-8, and a byte per character for Windows1252. A
// character Windows-1252 has no byte for is an *UnencodableError.
func Encode(text, encoding string) ([]byte, error) {
	switch encoding {
	case "":
		return []byte(text), nil
	case Windows1252:
	default:
		return nil, fmt.Errorf("unknown encoding %q", encoding)
	}
	b := make([]byte, 0, len(text))
	for _, c := range text {
		if c < 0x80 || (c >= 0xA0 && c <= 0xFF) {
			b = append(b, byte(c))
			continue
		}
		x, ok := cp1252Byte[c]
		if !ok {
			return nil, &UnencodableError{Char: c}
		}
		b = append(b, x)
	}
	return b, nil
}
