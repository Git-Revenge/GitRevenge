package app

import (
	"context"
	"os"
	"testing"
)

// previewed opens a patch preview from the clipboard in a repository's tab, and returns the
// tab's path, the preview's token and the folder its copy is kept in.
func previewed(t *testing.T, a *App, text func(mboxFile string) string) (path, token, dir string) {
	t.Helper()
	fx, mbox := seriesRepo(t)
	path = openForMap(t, a, fx)
	a.clipboardHook = func() (string, error) { return text(mbox), nil }
	pf, err := a.ReadClipboardPatches(path)
	if err != nil || pf.Token == "" {
		t.Fatalf("preview = %+v, %v", pf, err)
	}
	p := a.patches.get(pf.Token)
	if p == nil {
		t.Fatal("the preview isn't kept")
	}
	if _, err := os.Stat(p.dir); err != nil {
		t.Fatalf("the preview's folder: %v", err)
	}
	return path, pf.Token, p.dir
}

func mail(mboxFile string) string {
	b, _ := os.ReadFile(mboxFile)
	return string(b)
}

// #1178: a patch preview keeps a copy of what it was given in a folder of its own in the
// temp folder. Closing the repository's tab removes it, as closing the preview does.
func TestClosingATabRemovesItsPatchPreviews(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	path, token, dir := previewed(t, a, mail)
	// Another repository's preview stays.
	other := newTestApp(t)
	_, otherToken, otherDir := previewed(t, other, mail)

	if err := a.CloseRepo(path); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dir); err == nil {
		t.Error("the preview's folder is still in the temp folder after its tab closed")
	}
	if a.patches.get(token) != nil {
		t.Error("the preview is still kept after its tab closed")
	}
	if _, err := os.Stat(otherDir); err != nil || other.patches.get(otherToken) == nil {
		t.Errorf("another app's preview went too: %v", err)
	}
}

// Quitting removes every preview's folder.
func TestQuittingRemovesPatchPreviews(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	_, _, dir := previewed(t, a, mail)
	a.Shutdown(context.Background())
	if _, err := os.Stat(dir); err == nil {
		t.Error("the preview's folder is still in the temp folder after the app quit")
	}
}

// Closing one tab leaves another tab's preview alone.
func TestClosingATabLeavesOtherTabsPreviews(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	first, _, firstDir := previewed(t, a, mail)
	_, secondToken, secondDir := previewed(t, a, mail)
	if err := a.CloseRepo(first); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(firstDir); err == nil {
		t.Error("the closed tab's preview folder is still there")
	}
	if _, err := os.Stat(secondDir); err != nil || a.patches.get(secondToken) == nil {
		t.Errorf("the other tab's preview went too: %v", err)
	}
}
