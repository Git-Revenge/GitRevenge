package git

import (
	"bytes"
	"strings"
)

// A text file's lines end in "\n" or, as Git for Windows checks text out by default
// (core.autocrlf=true), in "\r\n".

// lineEnding is the line ending most of b's lines have: "\r\n" or "\n". Text with no line
// breaks, or as many of each, gets "\n".
func lineEnding(b []byte) string {
	crlf := bytes.Count(b, []byte("\r\n"))
	if crlf > bytes.Count(b, []byte("\n"))-crlf {
		return "\r\n"
	}
	return "\n"
}

// soleEnding is the line ending all of b's lines have, "\r\n" or "\n". false when it has
// both, or no line breaks.
func soleEnding(b []byte) (string, bool) {
	lf, crlf := bytes.Count(b, []byte("\n")), bytes.Count(b, []byte("\r\n"))
	switch {
	case lf == 0:
		return "", false
	case crlf == lf:
		return "\r\n", true
	case crlf == 0:
		return "\n", true
	}
	return "", false
}

// toLF is b with every "\r\n" turned into "\n".
func toLF(b []byte) []byte {
	return bytes.ReplaceAll(b, []byte("\r\n"), []byte("\n"))
}

// withLineEnding is text with every line ending in eol, "\r\n" or "\n". Its lines may end
// in either.
func withLineEnding(text, eol string) string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	if eol == "\r\n" {
		text = strings.ReplaceAll(text, "\n", "\r\n")
	}
	return text
}
