package git

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

// GHSA-cjfc-2j4g-cfrm: restoring a version reads and writes a file in the work tree. A path
// spelled out of the repository is refused, and nothing is written there.
func TestRestoringRefusesAPathSpelledOutOfTheRepository(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "base")
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	escaped := filepath.Join(filepath.Dir(fx.Dir), "escaped-"+filepath.Base(fx.Dir)+".txt")
	t.Cleanup(func() { _ = os.Remove(escaped) })
	rel := "../" + filepath.Base(escaped)
	if err := repo.WriteWorkFile(ctx, rel, []byte("x"), true); !errors.Is(err, ErrOutside) {
		t.Errorf("writing %s: %v, want ErrOutside", rel, err)
	}
	if _, err := os.Stat(escaped); err == nil {
		t.Error("a file was written outside the repository")
	}
	if _, _, err := repo.WorkFile(rel); !errors.Is(err, ErrOutside) {
		t.Errorf("reading %s: %v, want ErrOutside", rel, err)
	}
	if err := repo.WriteWorkFile(ctx, rel, nil, false); !errors.Is(err, ErrOutside) {
		t.Errorf("removing %s: %v, want ErrOutside", rel, err)
	}
}

// A file that is a symbolic link, or that sits under a folder that is one, is refused too:
// the file it leads to is neither read nor changed, and no folder is made on the way to it.
func TestRestoringIsNeverDoneThroughALink(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	fx.CommitFile("a.txt", "a\n", "base")
	dir, secret := outsideFile(t, "outside\n")
	link(t, secret, fx.Path("notes.txt"))
	link(t, dir, fx.Path("docs"))
	repo := OpenRepo(newTestRunner(t), fx.Dir)
	ctx := context.Background()

	// The file itself is a link.
	if data, _, err := repo.WorkFile("notes.txt"); !errors.Is(err, ErrSymlink) || len(data) != 0 {
		t.Errorf("reading through a link: %q, %v, want ErrSymlink", data, err)
	}
	if err := repo.WriteWorkFile(ctx, "notes.txt", []byte("changed\n"), true); !errors.Is(err, ErrSymlink) {
		t.Errorf("writing through a link: %v, want ErrSymlink", err)
	}
	if err := repo.WriteWorkFile(ctx, "notes.txt", nil, false); !errors.Is(err, ErrSymlink) {
		t.Errorf("removing a link: %v, want ErrSymlink", err)
	}

	// A folder on the way is a link: with the file's folder there, and with it still to make.
	for _, p := range []string{"docs/secret.txt", "docs/new.txt", "docs/deeper/still/new.txt"} {
		if err := repo.WriteWorkFile(ctx, p, []byte("changed\n"), true); !errors.Is(err, ErrOutside) {
			t.Errorf("writing %s: %v, want ErrOutside", p, err)
		}
		if _, _, err := repo.WorkFile(p); !errors.Is(err, ErrOutside) {
			t.Errorf("reading %s: %v, want ErrOutside", p, err)
		}
	}

	if got := mustRead(t, secret); got != "outside\n" {
		t.Errorf("the file outside the repository now holds %q", got)
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 {
		t.Errorf("the folder outside the repository now holds %v (%v)", entries, err)
	}

	// An ordinary file, in a folder that isn't there yet, is still written.
	if err := repo.WriteWorkFile(ctx, "new/folder/file.txt", []byte("ok\n"), true); err != nil {
		t.Errorf("writing an ordinary new file: %v", err)
	}
	if got := mustRead(t, fx.Path("new/folder/file.txt")); got != "ok\n" {
		t.Errorf("the new file holds %q", got)
	}
}
