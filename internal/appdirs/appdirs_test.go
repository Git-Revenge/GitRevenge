package appdirs

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPortableDirNeedsADataFolderBesideTheExe(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "gitrevenge.exe")
	if got := portableDir(exe); got != "" {
		t.Errorf("with no data folder: %q, want none", got)
	}
	if err := os.WriteFile(filepath.Join(dir, "data"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if got := portableDir(exe); got != "" {
		t.Errorf("with a file named data: %q, want none", got)
	}
	if err := os.Remove(filepath.Join(dir, "data")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(dir, "data"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got, want := portableDir(exe), filepath.Join(dir, "data"); got != want {
		t.Errorf("with a data folder: %q, want %q", got, want)
	}
}

func TestFoldersOutsidePortableMode(t *testing.T) {
	// The test binary has no data folder beside it.
	if Portable() != "" {
		t.Skip("a data folder sits beside the test binary")
	}
	config, err := Config()
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(config) != Name {
		t.Errorf("config %q, want a folder named %s", config, Name)
	}
	cache, err := Cache()
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(cache) != Name {
		t.Errorf("cache %q, want a folder named %s", cache, Name)
	}
	if WebView() != "" {
		t.Errorf("web view %q, want WebView2's own choice", WebView())
	}
	if got := GitPath(`git\cmd\git.exe`); got != `git\cmd\git.exe` {
		t.Errorf("a relative gitPath became %q; it's only resolved in portable mode", got)
	}
}

func TestFoldersInPortableMode(t *testing.T) {
	root := t.TempDir()
	data := filepath.Join(root, "data")
	was := portable
	portable = func() string { return data }
	t.Cleanup(func() { portable = was })

	if got, _ := Config(); got != data {
		t.Errorf("config %q, want %q", got, data)
	}
	if got, want := func() string { c, _ := Cache(); return c }(), filepath.Join(data, "cache"); got != want {
		t.Errorf("cache %q, want %q", got, want)
	}
	if got, want := WebView(), filepath.Join(data, "webview"); got != want {
		t.Errorf("web view %q, want %q", got, want)
	}
	if got, want := GitPath(filepath.Join("PortableGit", "cmd", "git.exe")), filepath.Join(root, "PortableGit", "cmd", "git.exe"); got != want {
		t.Errorf("relative gitPath %q, want %q beside the exe", got, want)
	}
	abs := filepath.Join(t.TempDir(), "git.exe")
	if got := GitPath(abs); got != abs {
		t.Errorf("absolute gitPath %q, want it as it was", got)
	}
	if got := GitPath(""); got != "" {
		t.Errorf("no gitPath became %q", got)
	}
}
