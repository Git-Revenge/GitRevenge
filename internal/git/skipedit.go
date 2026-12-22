package git

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode"
)

// Adding a commit to the list blame looks past, and taking it off again (#1418). Only a list
// that's a plain file in the working tree is written, so the change is there to look over and
// commit like any other. The rest of the file stays as it was, byte for byte.

// SkipPlace says whether a commit is on a list blame looks past, and where a change would go.
type SkipPlace struct {
	Listed bool `json:"listed"`
	// File is the list that holds the commit, or the one it would be added to.
	File string `json:"file"`
	// Why is why the lists can't be changed here: "link", "large", "unreadable", "missing" (the
	// project tracks its list, and the file isn't there), "outside" (File is a list that isn't
	// in the working tree) or "bare" (there's no working tree). "" when they can be.
	Why string `json:"why"`
}

// ErrSkipPlace is a change to the lists that can't be made. SkipPlace says why.
var ErrSkipPlace = errors.New("the list of commits blame skips can't be changed")

// skipSource is one list: the project's own, or one blame.ignoreRevsFile names.
type skipSource struct {
	name, path string
	setting    bool
}

// skipSources are the lists that count, whether or not they're there.
func (r *Repo) skipSources(ctx context.Context) []skipSource {
	var sources []skipSource
	own := filepath.Join(r.dir, SkipFile)
	for _, name := range r.skipFilesNamed(ctx) {
		path := filepath.FromSlash(name)
		if !filepath.IsAbs(path) {
			path = filepath.Join(r.dir, path)
		}
		sources = append(sources, skipSource{name: name, path: path, setting: true})
	}
	// Many projects have the setting name the same file, which is one list and not two.
	if !slices.ContainsFunc(sources, func(s skipSource) bool { return filepath.Clean(s.path) == own }) {
		sources = append(sources, skipSource{name: SkipFile, path: own})
	}
	return sources
}

// inWorkTree says whether a list is a plain file among the project's own files: not a link, not
// under .git, and not reached through a folder that leads out of the repository.
func (r *Repo) inWorkTree(s skipSource) bool {
	rel, err := filepath.Rel(r.dir, s.path)
	if err != nil {
		return false
	}
	first, _, _ := strings.Cut(filepath.ToSlash(rel), "/")
	if strings.EqualFold(first, ".git") {
		return false
	}
	_, err = r.inside(filepath.ToSlash(rel))
	return err == nil && !isLink(s.path)
}

// SkipPlace says whether commit, a full ID, is listed, and where adding it or taking it off
// would be written.
func (r *Repo) SkipPlace(ctx context.Context, commit string) (SkipPlace, error) {
	p, _, err := r.skipPlace(ctx, commit)
	return p, err
}

// skipPlace is SkipPlace with the lists to write: every one that holds the commit, or the one to
// add it to.
func (r *Repo) skipPlace(ctx context.Context, commit string) (SkipPlace, []skipSource, error) {
	if out, err := r.ReadString(ctx, "rev-parse", "--is-inside-work-tree"); err != nil || out != "true" {
		return SkipPlace{Why: "bare"}, nil, ctx.Err()
	}
	sources := r.skipSources(ctx)
	var holding []skipSource
	for _, s := range sources {
		if text, kind := readSkipFile(s.path, s.setting); kind == "" && holdsCommit(text, commit) {
			holding = append(holding, s)
		}
	}
	if len(holding) > 0 {
		// Off one list and still on another, blame would go on skipping it: all or none.
		for _, s := range holding {
			if !r.inWorkTree(s) {
				return SkipPlace{Listed: true, File: s.name, Why: "outside"}, nil, ctx.Err()
			}
		}
		return SkipPlace{Listed: true, File: holding[0].name}, holding, ctx.Err()
	}

	own := skipSource{name: SkipFile, path: filepath.Join(r.dir, SkipFile)}
	if _, err := os.Lstat(own.path); errors.Is(err, os.ErrNotExist) {
		// A project that keeps its list under another name, which the setting gives, gets the
		// commit there rather than a second list.
		for _, s := range sources {
			if !s.setting || !r.inWorkTree(s) {
				continue
			}
			if _, kind := readSkipFile(s.path, true); kind == "" {
				return SkipPlace{File: s.name}, []skipSource{s}, ctx.Err()
			}
		}
		// Left out by a sparse checkout, or deleted: a new file would stand in for the old one
		// and lose what it lists.
		if out, err := r.ReadString(ctx, "ls-files", "--", ":(top,literal)"+SkipFile); err != nil || out != "" {
			return SkipPlace{File: own.name, Why: "missing"}, nil, ctx.Err()
		}
		return SkipPlace{File: own.name}, []skipSource{own}, ctx.Err()
	}
	if _, kind := readSkipFile(own.path, false); kind != "" {
		return SkipPlace{File: own.name, Why: kind}, nil, ctx.Err()
	}
	if st, err := os.Lstat(own.path); err != nil || !st.Mode().IsRegular() {
		return SkipPlace{File: own.name, Why: "unreadable"}, nil, ctx.Err() // a folder of that name
	}
	return SkipPlace{File: own.name}, []skipSource{own}, ctx.Err()
}

// SkipCommit adds commit, a full ID, to the list, under a comment with its subject. One that's
// listed already is left as it is.
func (r *Repo) SkipCommit(ctx context.Context, commit string) (SkipPlace, error) {
	commit = strings.ToLower(commit)
	if len(commit) != 40 && len(commit) != 64 || !isHex(commit) {
		return SkipPlace{}, errors.New("only a full commit ID can go on the list")
	}
	p, files, err := r.skipPlace(ctx, commit)
	if err != nil || p.Listed {
		return p, err
	}
	if p.Why != "" {
		return p, ErrSkipPlace
	}
	note, err := r.skipNote(ctx, commit)
	if err != nil {
		return p, err
	}
	path := files[0].path
	text, err := os.ReadFile(path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return p, err
	}
	eol := "\n"
	if bytes.Contains(text, []byte("\r\n")) {
		eol = "\r\n"
	}
	if len(text) > 0 && !bytes.HasSuffix(text, []byte("\n")) {
		text = append(text, eol...)
	}
	if note != "" {
		text = append(text, note+eol...)
	}
	text = append(text, commit+eol...)
	if err := os.WriteFile(path, text, 0o644); err != nil {
		return p, err
	}
	p.Listed = true
	return p, nil
}

// UnskipCommit takes commit, a full ID, off every list that holds it, along with the comment
// SkipCommit puts above it. A list with nothing left in it goes.
func (r *Repo) UnskipCommit(ctx context.Context, commit string) (SkipPlace, error) {
	commit = strings.ToLower(commit)
	p, files, err := r.skipPlace(ctx, commit)
	if err != nil || !p.Listed {
		return p, err
	}
	if p.Why != "" {
		return p, ErrSkipPlace
	}
	note, err := r.skipNote(ctx, commit)
	if err != nil {
		note = "" // the commit isn't here any more: its line goes, and any comment stays
	}
	for _, s := range files {
		text, err := os.ReadFile(s.path)
		if errors.Is(err, os.ErrNotExist) {
			continue // named twice, as x and ./x: it went the first time
		}
		if err != nil {
			return p, err
		}
		left := withoutCommit(text, commit, note)
		if len(left) == 0 {
			err = os.Remove(s.path)
		} else {
			err = os.WriteFile(s.path, left, 0o644)
		}
		if err != nil {
			return p, err
		}
	}
	p.Listed = false
	return p, nil
}

// skipNote is the comment that goes above a commit on the list: its subject, on one line.
func (r *Repo) skipNote(ctx context.Context, commit string) (string, error) {
	subject, err := r.ReadString(ctx, "log", "-1", "--no-show-signature", "--encoding=UTF-8", "--format=%s", "--end-of-options", commit, "--")
	if err != nil {
		return "", err
	}
	subject = strings.Map(func(c rune) rune {
		if unicode.IsControl(c) || c == '\u2028' || c == '\u2029' {
			return ' '
		}
		return c
	}, strings.ToValidUTF8(subject, "\uFFFD"))
	if subject = strings.TrimSpace(subject); subject == "" {
		return "", nil
	}
	return "# " + subject, nil
}

// skipEntry is what a line of a list says once its comment is gone, in lower case.
func skipEntry(line []byte) string {
	entry, _, _ := bytes.Cut(bytes.TrimPrefix(line, []byte("\xef\xbb\xbf")), []byte("#"))
	return strings.ToLower(strings.TrimSpace(string(entry)))
}

func holdsCommit(text []byte, commit string) bool {
	for line := range bytes.SplitSeq(text, []byte("\n")) {
		if skipEntry(line) == strings.ToLower(commit) {
			return true
		}
	}
	return false
}

// withoutCommit is text without the lines that list commit, and without note where it's the
// line right above one.
func withoutCommit(text []byte, commit, note string) []byte {
	bom := []byte("\xef\xbb\xbf")
	marked := bytes.HasPrefix(text, bom)
	var out [][]byte
	for line := range bytes.SplitAfterSeq(bytes.TrimPrefix(text, bom), []byte("\n")) {
		if skipEntry(line) != commit {
			out = append(out, line)
			continue
		}
		if n := len(out); n > 0 && note != "" && strings.TrimRight(string(out[n-1]), "\r\n") == note {
			out = out[:n-1]
		}
	}
	left := bytes.Join(out, nil)
	if marked && len(left) > 0 {
		left = append(slices.Clone(bom), left...)
	}
	return left
}
