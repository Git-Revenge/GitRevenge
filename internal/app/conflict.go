package app

import (
	"context"
	"errors"
	"path/filepath"

	"github.com/git-revenge/gitrevenge/internal/git"
)

// ConflictFile returns the base, ours, theirs and merged versions of a conflicted file.
func (a *App) ConflictFile(path, file string) (git.ConflictFile, error) {
	r, err := a.openRepo(path)
	if err != nil {
		return git.ConflictFile{}, err
	}
	return r.Git.Conflict(context.Background(), file)
}

// ResolveConflict saves content as the file's resolution and marks it resolved. encoding is
// the one ConflictFile gave the texts in, which content is in too.
func (a *App) ResolveConflict(path, file, content, encoding string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	ctx := context.Background()
	fp := fingerprintBefore(ctx, r.Git, file)
	if err := r.Git.ResolveWith(ctx, file, content, encoding); err != nil {
		if errors.Is(err, git.ErrNotUTF8) {
			return userError(filepath.Base(file) + " changed on disk since the conflict tool read it, so nothing was saved. Open it again to see it as it is now.")
		}
		if err := unencodable(file, err); err != nil {
			return err
		}
		return writeErr(err)
	}
	a.noteResolution(r, fp)
	return nil
}

// TakeConflictSide resolves a file with one whole side: "ours" or "theirs".
func (a *App) TakeConflictSide(path, file, side string) error {
	r, err := a.openRepo(path)
	if err != nil {
		return err
	}
	ctx := context.Background()
	fp := fingerprintBefore(ctx, r.Git, file)
	err = r.Git.TakeSide(ctx, file, git.ConflictSide(side))
	if errors.Is(err, git.ErrNotConflicted) {
		return userError(file + " is no longer conflicted.")
	}
	if err != nil {
		return writeErr(err)
	}
	a.noteResolution(r, fp)
	return nil
}
