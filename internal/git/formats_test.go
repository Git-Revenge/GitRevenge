package git

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/gittest"
)

func TestFormatsSaysHowARepositoryStoresItsData(t *testing.T) {
	t.Parallel()
	fx := gittest.New(t)
	ctx := context.Background()
	for _, tc := range []struct{ objects, refs string }{
		{"sha1", "files"},
		{"sha256", "reftable"},
		{"sha1", "reftable"},
		{"sha256", "files"},
	} {
		dir := filepath.Join(t.TempDir(), "repo")
		fx.Git("init", "-q", "--object-format="+tc.objects, "--ref-format="+tc.refs, dir)
		got, err := OpenRepo(newTestRunner(t), dir).Formats(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if want := (Formats{Objects: tc.objects, Refs: tc.refs}); got != want {
			t.Errorf("formats = %+v, want %+v", got, want)
		}
	}
}
