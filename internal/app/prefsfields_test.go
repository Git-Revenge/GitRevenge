package app

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/git-revenge/gitrevenge/internal/settings"
)

// #1096: the settings panel saves each change as it's made, one field at a time, while other
// parts of the app change settings too. A field save writes its field and nothing else.

func TestSetPreferenceKeepsChangesMadeMeanwhile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	open, err := a.Preferences() // what the panel read when it opened
	if err != nil {
		t.Fatal(err)
	}
	// Meanwhile: the Horizontal view is switched on and chosen, and the zoom changes.
	if err := a.SetPreference(Preferences{ExperimentalViews: []string{"horizontal"}}, "experimentalViews"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetGraphView("horizontal"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetPreference(Preferences{Zoom: 125}, "zoom"); err != nil {
		t.Fatal(err)
	}
	open.Theme = "dark"
	if err := a.SetPreference(open, "theme"); err != nil {
		t.Fatal(err)
	}
	got, _ := a.Preferences()
	if got.Theme != "dark" || got.Zoom != 125 || !slices.Equal(got.ExperimentalViews, []string{"horizontal"}) {
		t.Fatalf("after saving the theme: %+v", got)
	}
	m, _ := a.sessions()
	if v := m.Settings().Get().GraphView; v != "horizontal" {
		t.Fatalf("graph view = %q, want horizontal", v)
	}
}

func TestSetPreferenceChecksOnlyItsField(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	// A half-typed git path in the panel doesn't stop the theme saving.
	p := Preferences{Theme: "light", Zoom: 100, GitPath: filepath.Join(t.TempDir(), "gi")}
	if err := a.SetPreference(p, "theme"); err != nil {
		t.Fatalf("theme with a bad git path elsewhere: %v", err)
	}
	if err := a.SetPreference(p, "gitPath"); err == nil {
		t.Fatal("a git path that isn't there was saved")
	}
	for _, field := range []string{"gitInUse", "languages", "Theme", ""} {
		if err := a.SetPreference(p, field); err == nil {
			t.Errorf("%q: saved a field the panel doesn't save", field)
		}
	}
	got, _ := a.Preferences()
	if got.Theme != "light" || got.GitPath != "" {
		t.Fatalf("saved = %+v", got)
	}
}

func TestSetRepoPreferenceKeepsChangesMadeMeanwhile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	repo := t.TempDir()
	open, err := a.RepoPreferences(repo)
	if err != nil {
		t.Fatal(err)
	}
	// Meanwhile: the Kinds menu hides bot branches, the sidebar hides a branch and a remote,
	// and a quiet window is chosen.
	m, _ := a.sessions()
	if err := a.updateRepoSettings(m, a.repoKey(repo), func(rs *settings.RepoSettings) {
		rs.HideKinds = []string{"bot"}
		rs.Hide = []string{"wip/try"}
		rs.HideRemotes = []string{"upstream"}
	}); err != nil {
		t.Fatal(err)
	}
	if err := a.SetQuietDays(repo, 30); err != nil {
		t.Fatal(err)
	}
	open.SyncNotes = true
	if err := a.SetRepoPreference(repo, open, "syncNotes"); err != nil {
		t.Fatal(err)
	}
	rs := m.Settings().Get().Repo(a.repoKey(repo))
	if !rs.SyncNotes || !slices.Equal(rs.HideKinds, []string{"bot"}) || !slices.Equal(rs.Hide, []string{"wip/try"}) || !slices.Equal(rs.HideRemotes, []string{"upstream"}) || rs.QuietDays != 30 {
		t.Fatalf("after saving sync notes: %+v", rs)
	}
	if err := a.SetRepoPreference(repo, open, "remotes"); err == nil {
		t.Fatal("saved a field the panel doesn't save")
	}
	open.Hide = []string{"has space"}
	if err := a.SetRepoPreference(repo, open, "hide"); err == nil {
		t.Fatal("saved a pattern with a space")
	}
}

// Saving every field still leaves what these preferences don't cover: it used to rebuild the
// repository's settings and drop hidden remotes and the quiet window.
func TestSetRepoPreferencesKeepsWhatItDoesNotCover(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	repo := t.TempDir()
	m, _ := a.sessions()
	if err := a.updateRepoSettings(m, a.repoKey(repo), func(rs *settings.RepoSettings) {
		rs.HideRemotes = []string{"upstream"}
		rs.QuietDays = 14
		rs.StackParents = map[string]string{"feature/b": "feature/a"}
	}); err != nil {
		t.Fatal(err)
	}
	p, _ := a.RepoPreferences(repo)
	p.CleanupOnPull = true
	if err := a.SetRepoPreferences(repo, p); err != nil {
		t.Fatal(err)
	}
	rs := m.Settings().Get().Repo(a.repoKey(repo))
	if !rs.CleanupOnPull || !slices.Equal(rs.HideRemotes, []string{"upstream"}) || rs.QuietDays != 14 || rs.StackParents["feature/b"] != "feature/a" {
		t.Fatalf("after saving every field: %+v", rs)
	}
}

// #1116: the interface text size is one of three steps, kept as 0 when it's the default.
func TestTextSize(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	if got, _ := a.Preferences(); got.TextSize != 100 {
		t.Fatalf("text size before any is chosen = %d, want 100", got.TextSize)
	}
	for _, size := range []int{112, 125, 100} {
		if err := a.SetPreference(Preferences{TextSize: size}, "textSize"); err != nil {
			t.Fatalf("%d: %v", size, err)
		}
		if got, _ := a.Preferences(); got.TextSize != size {
			t.Fatalf("after saving %d: %d", size, got.TextSize)
		}
	}
	m, _ := a.sessions()
	if v := m.Settings().Get().TextSize; v != 0 {
		t.Fatalf("the default is stored as %d, want 0 (left out of settings.json)", v)
	}
	for _, size := range []int{90, 110, 150, -1} {
		if err := a.SetPreference(Preferences{TextSize: size}, "textSize"); err == nil {
			t.Errorf("%d: saved a size that isn't a step", size)
		}
	}
	// A full save from before the setting existed leaves it at the default.
	if err := a.SetPreferences(Preferences{Zoom: 100}); err != nil {
		t.Fatalf("a full save without a text size: %v", err)
	}
	if got, _ := a.Preferences(); got.TextSize != 100 {
		t.Fatalf("after a full save without one: %d", got.TextSize)
	}
}

// #1117: the code text size is 12 to 20 pixels, kept as 0 when it's the default, 13.
func TestCodeSize(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	if got, _ := a.Preferences(); got.CodeSize != 13 {
		t.Fatalf("code size before any is chosen = %d, want 13", got.CodeSize)
	}
	for _, size := range []int{12, 20, 16, 13} {
		if err := a.SetPreference(Preferences{CodeSize: size}, "codeSize"); err != nil {
			t.Fatalf("%d: %v", size, err)
		}
		if got, _ := a.Preferences(); got.CodeSize != size {
			t.Fatalf("after saving %d: %d", size, got.CodeSize)
		}
	}
	m, _ := a.sessions()
	if v := m.Settings().Get().CodeSize; v != 0 {
		t.Fatalf("the default is stored as %d, want 0 (left out of settings.json)", v)
	}
	for _, size := range []int{11, 21, -1} {
		if err := a.SetPreference(Preferences{CodeSize: size}, "codeSize"); err == nil {
			t.Errorf("%d: saved a size outside 12 to 20", size)
		}
	}
	// A full save from before the setting existed leaves it at the default.
	if err := a.SetPreference(Preferences{CodeSize: 18}, "codeSize"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetPreference(Preferences{Theme: "dark"}, "theme"); err != nil {
		t.Fatal(err)
	}
	if got, _ := a.Preferences(); got.CodeSize != 18 {
		t.Fatalf("saving another field changed the code size to %d", got.CodeSize)
	}
	if err := a.SetPreferences(Preferences{Zoom: 100}); err != nil {
		t.Fatalf("a full save without a code size: %v", err)
	}
	if got, _ := a.Preferences(); got.CodeSize != 13 {
		t.Fatalf("after a full save without one: %d", got.CodeSize)
	}
}

// #1118: the interface and code fonts are the bundled one, the system's, or a font's name,
// kept as typed (trimmed) whether or not this computer has it.
func TestFonts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	if got, _ := a.Preferences(); got.UIFont != "" || got.CodeFont != "" {
		t.Fatalf("fonts before any is chosen = %q, %q", got.UIFont, got.CodeFont)
	}
	for _, font := range []string{"system", "  Atkinson Hyperlegible ", "Berkeley Mono", "Noto Sans CJK JP", "Source Code Pro (TT)", "Ubuntu Mono-Regular", "Fira Code 5.2", "Iosevka Term_SS04", "Bitstream Vera Sans Mono", "Hack & Co", "Font+", "Schriftart Größe", "思源黑体", ""} {
		for _, field := range []string{"uiFont", "codeFont"} {
			if err := a.SetPreference(Preferences{UIFont: font, CodeFont: font}, field); err != nil {
				t.Fatalf("%s %q: %v", field, font, err)
			}
		}
		got, _ := a.Preferences()
		want := strings.TrimSpace(font)
		if got.UIFont != want || got.CodeFont != want {
			t.Fatalf("after saving %q: %q, %q", font, got.UIFont, got.CodeFont)
		}
	}
	for _, font := range []string{`Fira"; } body { color: red`, `a\b`, "semi;colon", "<b>", "-dash first", "tab\there", strings.Repeat("x", 65)} {
		if err := a.SetPreference(Preferences{UIFont: font}, "uiFont"); err == nil {
			t.Errorf("%q: saved a font name that isn't one", font)
		}
		if err := a.SetPreference(Preferences{CodeFont: font}, "codeFont"); err == nil {
			t.Errorf("%q: saved a code font name that isn't one", font)
		}
	}
	// One font's save leaves the other.
	if err := a.SetPreference(Preferences{UIFont: "system", CodeFont: "Berkeley Mono"}, "uiFont"); err != nil {
		t.Fatal(err)
	}
	if got, _ := a.Preferences(); got.UIFont != "system" || got.CodeFont != "" {
		t.Fatalf("saving the interface font: %q, %q", got.UIFont, got.CodeFont)
	}
}

// #1131: code colours are Ink ("") or a known family, on a ground that follows the window ("")
// or is always dark or light; each saves apart from the other.
func TestCodeColours(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	if got, _ := a.Preferences(); got.CodeTheme != "" || got.CodeGround != "" {
		t.Fatalf("code colours before any is chosen = %q, %q", got.CodeTheme, got.CodeGround)
	}
	for _, ground := range []string{"dark", "light", ""} {
		if err := a.SetPreference(Preferences{CodeGround: ground}, "codeGround"); err != nil {
			t.Fatalf("%q: %v", ground, err)
		}
		if got, _ := a.Preferences(); got.CodeGround != ground {
			t.Fatalf("after saving %q: %q", ground, got.CodeGround)
		}
	}
	for _, ground := range []string{"Dark", "follow", "sepia"} {
		if err := a.SetPreference(Preferences{CodeGround: ground}, "codeGround"); err == nil {
			t.Errorf("%q: saved a ground that isn't one", ground)
		}
	}
	// "ink" is Ink by name; "" matches the window's theme (#1148).
	for _, family := range append([]string{"ink", ""}, codeThemes...) {
		if err := a.SetPreference(Preferences{CodeTheme: family}, "codeTheme"); err != nil {
			t.Fatalf("%q: %v", family, err)
		}
	}
	for _, family := range []string{"Ink", "corporate", "vscode", `x"; }`} {
		if err := a.SetPreference(Preferences{CodeTheme: family}, "codeTheme"); err == nil {
			t.Errorf("%q: saved code colours that aren't a family", family)
		}
	}
	// One's save leaves the other.
	if err := a.SetPreference(Preferences{CodeGround: "dark"}, "codeGround"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetPreference(Preferences{CodeGround: "light"}, "codeTheme"); err != nil {
		t.Fatal(err)
	}
	if got, _ := a.Preferences(); got.CodeGround != "dark" {
		t.Fatalf("saving the code colours changed the ground to %q", got.CodeGround)
	}
}

// #1148: the window's theme is Ink ("") or one of uiThemes, kept apart from light or dark.
func TestUITheme(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	if got, _ := a.Preferences(); got.UITheme != "" {
		t.Fatalf("theme before any is chosen = %q", got.UITheme)
	}
	if err := a.SetPreference(Preferences{Theme: "dark"}, "theme"); err != nil {
		t.Fatal(err)
	}
	for _, theme := range append(slices.Clone(uiThemes), "") {
		if err := a.SetPreference(Preferences{UITheme: theme}, "uiTheme"); err != nil {
			t.Fatalf("%q: %v", theme, err)
		}
		if got, _ := a.Preferences(); got.UITheme != theme || got.Theme != "dark" {
			t.Fatalf("after saving %q: theme %q, light or dark %q", theme, got.UITheme, got.Theme)
		}
	}
	for _, theme := range []string{"ink", "Corporate", "dark", `x"; }`} {
		if err := a.SetPreference(Preferences{UITheme: theme}, "uiTheme"); err == nil {
			t.Errorf("%q: saved a theme that isn't one", theme)
		}
	}
}

// #1132: the families Go accepts are the ones the frontend makes, from the same sources.
func TestCodeThemesMatchTheFrontend(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile(filepath.Join("..", "..", "frontend", "scripts", "code-themes.json"))
	if err != nil {
		t.Fatal(err)
	}
	var sources struct {
		Families []struct {
			ID string `json:"id"`
		} `json:"families"`
	}
	if err := json.Unmarshal(raw, &sources); err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, f := range sources.Families {
		ids = append(ids, f.ID)
	}
	if !slices.Equal(ids, codeThemes) {
		t.Fatalf("code-themes.json has %v, Go accepts %v", ids, codeThemes)
	}
}
