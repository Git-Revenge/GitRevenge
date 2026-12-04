package git

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Setting discarded changes aside (#1234). A discard keeps what it throws away in a folder of
// the git directory, where git doesn't look, so that Undo can put it back byte for byte, as it
// was: the content, the mode, a symbolic link as a link, or no file at all. A whole file is
// moved there rather than copied, so a large or binary one costs no time or room. A file that
// keeps some of its lines is copied first. Undo and Redo then swap what's set aside with what's
// in the work tree.

// AsideSlot is one side of a discard: each file as it was before, or as the discard left it.
type AsideSlot string

// The two sides of a discard. Undo moves the files out to SlotAfter and SlotBefore's back in;
// Redo the other way round.
const (
	SlotBefore AsideSlot = "before"
	SlotAfter  AsideSlot = "after"
)

// ErrNotFile means a path to discard is a folder, such as a repository inside this one: a
// discard takes files and links only.
var ErrNotFile = errors.New("is a folder, not a file")

// AsideRoot is the folder discards are kept in, under a repository's git directory.
func AsideRoot(gitDir string) string {
	return filepath.Join(gitDir, "gitrevenge", "discarded")
}

// ownRoot says whether AsideRoot and the folder above it are folders, rather than links or
// junctions that lead elsewhere: a repository copied from someone else's machine could have
// made them that, for PruneAsides to empty a folder of the user's.
func ownRoot(gitDir string) bool {
	for _, p := range []string{filepath.Join(gitDir, "gitrevenge"), AsideRoot(gitDir)} {
		if info, err := os.Lstat(p); err != nil || info.Mode().Type() != os.ModeDir {
			return false
		}
	}
	return true
}

// NewAside makes an empty folder under AsideRoot for one discard of paths, named for when it
// was made. A list of the paths goes in it, numbered as the slots are, for anyone looking in by
// hand.
func NewAside(gitDir string, paths []string) (string, error) {
	// A level at a time, each checked before the next is made in it: MkdirAll would follow a
	// link and make the rest wherever it leads.
	for _, p := range []string{filepath.Join(gitDir, "gitrevenge"), AsideRoot(gitDir)} {
		if err := os.Mkdir(p, 0o755); err != nil && !errors.Is(err, os.ErrExist) {
			return "", err
		}
		if info, err := os.Lstat(p); err != nil || info.Mode().Type() != os.ModeDir {
			return "", fmt.Errorf("%s isn't a folder of the repository's own", p)
		}
	}
	dir, err := os.MkdirTemp(AsideRoot(gitDir), time.Now().UTC().Format("20060102-150405-"))
	if err != nil {
		return "", err
	}
	var b strings.Builder
	for i, p := range paths {
		fmt.Fprintf(&b, "%d %s\n", i, strconv.Quote(p))
	}
	if err := os.WriteFile(filepath.Join(dir, asideList), []byte(b.String()), 0o644); err != nil {
		_ = os.RemoveAll(dir)
		return "", err
	}
	return dir, nil
}

// asideList names the list of paths NewAside writes.
const asideList = "files.txt"

// AsideHolds says whether aside holds any file it set aside: after a discard that failed,
// what it couldn't put back, which mustn't be thrown away with the folder.
func AsideHolds(aside string) bool {
	entries, err := os.ReadDir(aside)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if e.Name() != asideList {
			return true
		}
	}
	return false
}

// SameAsAside says whether the work tree's file at path is byte for byte what aside keeps for
// it in slot 0 of s: whether a write that failed left it as it was.
func (r *Repo) SameAsAside(aside, path string, s AsideSlot) bool {
	at, err := r.workPath(path)
	if err != nil {
		return false
	}
	now, err := os.ReadFile(at)
	if err != nil {
		return false
	}
	was, err := os.ReadFile(slot(aside, 0, s))
	return err == nil && bytes.Equal(now, was)
}

// PruneAsides removes the discards kept under gitDir that nothing has touched for age, except
// those keep names (by folder name): the ones a session can still undo.
func PruneAsides(gitDir string, age time.Duration, keep map[string]bool) {
	if !ownRoot(gitDir) {
		return
	}
	root := AsideRoot(gitDir)
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	for _, e := range entries {
		if keep[e.Name()] {
			continue
		}
		p := filepath.Join(root, e.Name())
		if info, err := os.Lstat(p); err == nil && info.Mode().Type() == os.ModeDir && time.Since(info.ModTime()) >= age {
			_ = os.RemoveAll(p)
		}
	}
}

// slot is where aside keeps paths[i] for side s.
func slot(aside string, i int, s AsideSlot) string {
	return filepath.Join(aside, strconv.Itoa(i)+"."+string(s))
}

// errNoAside stops anything setting files aside with nowhere made for them (NewAside): slots
// would land wherever the app happens to be running.
var errNoAside = errors.New("there's no folder to set the files aside in")

func checkAside(aside string) error {
	if !filepath.IsAbs(aside) {
		return errNoAside
	}
	return nil
}

// SetAside moves the work tree's files at paths into aside, as slot s: each file as it is, a
// symbolic link as a link, and nothing for one that isn't there. Either every file moves, or
// none does.
func (r *Repo) SetAside(ctx context.Context, aside string, paths []string, s AsideSlot) error {
	if err := checkAside(aside); err != nil {
		return err
	}
	release, err := r.writeTurn(ctx)
	if err != nil {
		return err
	}
	defer release()
	return r.setAside(aside, paths, s)
}

// SwapAside sets the work tree's files at paths aside as slot out, and puts slot in's back in
// their place: Undo and Redo of a discard. Nothing changes when it can't do all of it.
func (r *Repo) SwapAside(ctx context.Context, aside string, paths []string, out, in AsideSlot) error {
	if err := checkAside(aside); err != nil {
		return err
	}
	release, err := r.writeTurn(ctx)
	if err != nil {
		return err
	}
	defer release()
	if err := r.setAside(aside, paths, out); err != nil {
		return err
	}
	if err := r.putBack(aside, paths, in); err != nil {
		if back := r.putBack(aside, paths, out); back != nil {
			return errors.Join(err, back)
		}
		return err
	}
	return nil
}

// CopyAside copies the work tree's file at path into aside, as slot 0 of s, keeping its mode:
// what a discard of some of its lines is about to change. A symbolic link is refused, as
// writing through it is (ErrSymlink).
func (r *Repo) CopyAside(aside, path string, s AsideSlot) error {
	if err := checkAside(aside); err != nil {
		return err
	}
	at, err := r.workPath(path)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(at); errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return copyFile(at, slot(aside, 0, s))
}

func (r *Repo) setAside(aside string, paths []string, s AsideSlot) error {
	var moved []int
	back := func() {
		for _, i := range slices.Backward(moved) {
			if at, err := r.inside(paths[i]); err == nil {
				_ = move(slot(aside, i, s), at)
			}
		}
	}
	for i, p := range paths {
		at, err := r.inside(p)
		if err != nil {
			back()
			return fmt.Errorf("refusing to set %s aside: %w", p, err)
		}
		info, err := os.Lstat(at)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err == nil && !info.Mode().IsRegular() && info.Mode()&os.ModeSymlink == 0 {
			err = fmt.Errorf("%s %w", strings.TrimSuffix(p, "/"), ErrNotFile)
		}
		if err != nil {
			back()
			return err
		}
		if err := move(at, slot(aside, i, s)); err != nil {
			back()
			return fmt.Errorf("couldn't set %s aside: %w", p, err)
		}
		moved = append(moved, i)
	}
	return nil
}

// putBack moves slot s of aside back into the work tree, for each of paths it holds a file for.
// It overwrites nothing, and either every file goes back, or none does.
func (r *Repo) putBack(aside string, paths []string, s AsideSlot) error {
	var placed []int
	back := func() {
		for _, i := range slices.Backward(placed) {
			if at, err := r.inside(paths[i]); err == nil {
				_ = move(at, slot(aside, i, s))
			}
		}
	}
	for i, p := range paths {
		from := slot(aside, i, s)
		if _, err := os.Lstat(from); errors.Is(err, os.ErrNotExist) {
			continue
		}
		at, err := r.inside(p)
		if err != nil {
			back()
			return fmt.Errorf("refusing to put %s back: %w", p, err)
		}
		if _, err := os.Lstat(at); !errors.Is(err, os.ErrNotExist) {
			back()
			return fmt.Errorf("couldn't put %s back: there's a file in its place", p)
		}
		if err := os.MkdirAll(filepath.Dir(at), 0o755); err != nil {
			back()
			return err
		}
		if err := move(from, at); err != nil {
			back()
			return fmt.Errorf("couldn't put %s back: %w", p, err)
		}
		placed = append(placed, i)
	}
	return nil
}

// move renames from to to. Where it can't, as across drives (a linked worktree's git directory
// can be on another), it copies the file and removes it. It never writes over a file: rename
// would, so anything at to stops it.
func move(from, to string) error {
	if _, err := os.Lstat(to); !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("%s is in the way", to)
	}
	if err := os.Rename(from, to); err == nil {
		return nil
	}
	if err := copyFile(from, to); err != nil {
		_ = os.Remove(to)
		return err
	}
	if err := os.Remove(from); err != nil {
		_ = os.Remove(to)
		return err
	}
	return nil
}

// copyFile copies a file to a new one, keeping its permissions, or a symbolic link as a link.
func copyFile(from, to string) error {
	info, err := os.Lstat(from)
	if err != nil {
		return err
	}
	switch {
	case info.Mode()&os.ModeSymlink != 0:
		target, err := os.Readlink(from)
		if err != nil {
			return err
		}
		return os.Symlink(target, to)
	case !info.Mode().IsRegular():
		return fmt.Errorf("%s isn't a file", from)
	}
	src, err := os.Open(from)
	if err != nil {
		return err
	}
	defer func() { _ = src.Close() }()
	dst, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	if _, err := io.Copy(dst, src); err != nil {
		_ = dst.Close()
		return err
	}
	return dst.Close()
}

// writeTurn waits for the repository's turn to write, as Write does, and gives back its release.
func (r *Repo) writeTurn(ctx context.Context) (func(), error) {
	select {
	case r.writes <- struct{}{}:
		return func() { <-r.writes }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}
