package app

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"unicode"

	"github.com/git-revenge/gitrevenge/internal/git"
	"github.com/git-revenge/gitrevenge/internal/semdiff"
	"github.com/git-revenge/gitrevenge/internal/settings"
)

// Preferences are the settings the settings panel edits.
type Preferences struct {
	// Theme is "light", "dark" or "" for the operating system's.
	Theme string `json:"theme"`
	// UITheme is the look of the whole window (#1144): a theme in uiThemes, or "" for Ink.
	UITheme string `json:"uiTheme"`
	// GraphDensity is "compact" or "" for the timeline.
	GraphDensity string `json:"graphDensity"`
	// ExperimentalViews are the experimental graph views switched on.
	ExperimentalViews []string `json:"experimentalViews"`
	UpdateChecks      bool     `json:"updateChecks"`
	// GitPath is a git executable to use instead of the one found automatically, or "".
	// It takes effect the next time the app starts.
	GitPath string `json:"gitPath"`
	// GitInUse is the git this session runs; read-only.
	GitInUse string `json:"gitInUse"`
	// CloneDir is the folder the clone dialog starts in, or "".
	CloneDir string `json:"cloneDir"`
	// EditorCommand opens a file in the user's editor, with {file} and {line}, or "" (#1236).
	EditorCommand string `json:"editorCommand"`
	// TerminalCommand opens a terminal in a repository's folder, or "" for TerminalDefault.
	TerminalCommand string `json:"terminalCommand"`
	// TerminalDefault is what an empty TerminalCommand opens on this system; read-only.
	TerminalDefault string `json:"terminalDefault"`
	// Zoom scales the interface, as a percentage (80 to 150).
	Zoom int `json:"zoom"`
	// TextSize is the interface text size, as a percentage: 100, 112 or 125 (#1116).
	TextSize int `json:"textSize"`
	// CodeSize is the code text size in pixels, 12 to 20 (#1117).
	CodeSize int `json:"codeSize"`
	// UIFont and CodeFont are the interface and code fonts (#1118): "" for the default one,
	// "system" for the operating system's, or a font's name. For the interface, the name of a
	// font that comes with the app (Inter, say) picks that one (#1147).
	UIFont   string `json:"uiFont"`
	CodeFont string `json:"codeFont"`
	// CodeTheme is the colours of file contents, apart from the window's theme (#1131): a family
	// in codeThemes, "ink" for Ink, or "" to match the window's theme (#1148). CodeGround is
	// "dark" or "light", or "" to follow the window.
	CodeTheme  string `json:"codeTheme"`
	CodeGround string `json:"codeGround"`
	// ForgeColors draws forge marks in their brands' colours rather than ink.
	ForgeColors bool `json:"forgeColors"`
	// DiffAlgorithm is the line diff for the diff views, or "" to follow each repository's
	// diff.algorithm.
	DiffAlgorithm string `json:"diffAlgorithm"`
	// DiffRibbon joins the split view's sides with the ribbon instead of padding them.
	DiffRibbon bool `json:"diffRibbon"`
	// HelpMarks marks the graph's commits that say an AI tool helped (#1370).
	HelpMarks bool `json:"helpMarks"`
	// DiffMoves shows lines that moved as moves.
	DiffMoves bool `json:"diffMoves"`
	// DiffCode reads files as code in the languages the app knows (semdiff.Languages), so
	// changes are counted by token. Off compares whole lines, as git does.
	DiffCode bool `json:"diffCode"`
	// DiffHideFormatting starts the diff views with formatting-only changes hidden. Views
	// that stage show every change whatever it says.
	DiffHideFormatting bool `json:"diffHideFormatting"`
	// Languages are the languages read as code, for the settings to list.
	Languages []string `json:"languages"`
}

// Zoom limits, as percentages.
const (
	minZoom = 80
	maxZoom = 150
)

// textSizes are the interface text sizes, as percentages: Default, Larger and Largest.
var textSizes = []int{100, 112, 125}

// The code text size's limits and default, in pixels.
const (
	minCodeSize     = 12
	maxCodeSize     = 20
	defaultCodeSize = 13
)

// uiThemes are the window's themes besides Ink, which is "" (#1144).
var uiThemes = []string{"corporate", "phosphor", "contrast"}

// codeThemes are the code colour families besides Ink, which is "ink" (#1131, #1148): the ids in
// frontend/scripts/code-themes.json (#1132), which TestCodeThemesMatchTheFrontend holds.
var codeThemes = []string{"ink-contrast", "phosphor", "github", "gruvbox", "solarized", "one", "catppuccin", "tokyo-night", "dracula", "nord"}

// systemFont is the font choice for the operating system's own.
const systemFont = "system"

// fontNameOK says whether a font name is one to keep: letters, numbers, spaces and a few marks
// that font names use, up to 64 characters. It goes into the page's styles as a quoted name, so
// quotes, backslashes and anything that could end the value aren't allowed.
func fontNameOK(name string) bool {
	if name == "" || len([]rune(name)) > 64 {
		return false
	}
	for i, r := range name {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
		case i > 0 && strings.ContainsRune(" ._'&+()-", r):
		default:
			return false
		}
	}
	return true
}

// gitOverride is the git executable chosen in settings, read before the settings store
// opens (discovery runs first).
func (a *App) gitOverride() string {
	path := a.settingsPath
	if path == "" {
		var err error
		if path, err = settings.DefaultPath(); err != nil {
			return ""
		}
	}
	return settings.Read(path).GitPath
}

// Preferences returns the settings the settings panel edits.
func (a *App) Preferences() (Preferences, error) {
	m, err := a.sessions()
	if err != nil {
		return Preferences{}, err
	}
	s := m.Settings().Get()
	zoom := s.Zoom
	if zoom == 0 {
		zoom = 100
	}
	textSize := s.TextSize
	if textSize == 0 {
		textSize = 100
	}
	codeSize := s.CodeSize
	if codeSize == 0 {
		codeSize = defaultCodeSize
	}
	return Preferences{
		Theme:              s.Theme,
		UITheme:            s.UITheme,
		GraphDensity:       s.GraphDensity,
		ExperimentalViews:  enabledViews(s),
		UpdateChecks:       !s.UpdateChecksOff,
		GitPath:            s.GitPath,
		GitInUse:           a.Environment().GitPath,
		CloneDir:           s.CloneDir,
		EditorCommand:      s.EditorCommand,
		TerminalCommand:    s.TerminalCommand,
		TerminalDefault:    terminalSaid(),
		Zoom:               zoom,
		TextSize:           textSize,
		CodeSize:           codeSize,
		UIFont:             s.UIFont,
		CodeFont:           s.CodeFont,
		CodeTheme:          s.CodeTheme,
		CodeGround:         s.CodeGround,
		ForgeColors:        s.ForgeColors,
		DiffAlgorithm:      s.DiffAlgorithm,
		DiffRibbon:         !s.DiffRibbonOff,
		HelpMarks:          !s.HelpMarksOff,
		DiffMoves:          !s.DiffMovesOff,
		DiffCode:           !s.DiffLinesOnly,
		DiffHideFormatting: s.DiffHideFormatting,
		Languages:          semdiff.Languages(),
	}, nil
}

// prefFields are the Preferences fields the settings panel saves, by their JSON names.
var prefFields = []string{"theme", "uiTheme", "graphDensity", "experimentalViews", "updateChecks", "gitPath", "cloneDir", "editorCommand", "terminalCommand", "zoom", "textSize", "codeSize", "uiFont", "codeFont", "codeTheme", "codeGround", "forgeColors", "diffAlgorithm", "diffRibbon", "diffMoves", "diffCode", "diffHideFormatting", "helpMarks"}

// SetPreferences checks and saves all of the settings panel's settings.
func (a *App) SetPreferences(p Preferences) error {
	return a.savePreferences(p, prefFields)
}

// SetPreference checks and saves one of p's fields, named as in JSON, leaving every other
// setting as it's stored. The settings panel saves each change as it's made, and other parts
// of the app (the zoom keys, the graph's view menu) change settings while it's open.
func (a *App) SetPreference(p Preferences, field string) error {
	if !slices.Contains(prefFields, field) {
		return userError("Unknown setting " + field + ".")
	}
	return a.savePreferences(p, []string{field})
}

// savePreferences checks the named fields of p and saves them, and only them.
func (a *App) savePreferences(p Preferences, fields []string) error {
	has := func(f string) bool { return slices.Contains(fields, f) }
	if has("theme") {
		switch p.Theme {
		case "", "light", "dark":
		default:
			return userError("Unknown theme " + p.Theme + ".")
		}
	}
	if has("uiTheme") && p.UITheme != "" && !slices.Contains(uiThemes, p.UITheme) {
		return userError("Unknown theme " + p.UITheme + ".")
	}
	if has("graphDensity") {
		switch p.GraphDensity {
		case "", "compact":
		default:
			return userError("Unknown graph density " + p.GraphDensity + ".")
		}
	}
	if has("experimentalViews") {
		for _, v := range p.ExperimentalViews {
			if !slices.Contains(experimentalViews, v) {
				return userError("Unknown graph view " + v + ".")
			}
		}
	}
	if has("diffAlgorithm") && p.DiffAlgorithm != "" && !slices.Contains(semdiff.Algorithms, p.DiffAlgorithm) {
		return userError("Unknown line diff " + p.DiffAlgorithm + ".")
	}
	if has("zoom") && (p.Zoom < minZoom || p.Zoom > maxZoom) {
		return userError("Zoom must be between 80% and 150%.")
	}
	// Left out, as by a caller from before it was a setting, it's the default.
	if p.TextSize == 0 {
		p.TextSize = 100
	}
	if has("textSize") && !slices.Contains(textSizes, p.TextSize) {
		return userError("Text size must be Default, Larger or Largest.")
	}
	if p.CodeSize == 0 {
		p.CodeSize = defaultCodeSize
	}
	if has("codeSize") && (p.CodeSize < minCodeSize || p.CodeSize > maxCodeSize) {
		return userError("Code text must be between 12 and 20 pixels.")
	}
	p.UIFont = strings.TrimSpace(p.UIFont)
	p.CodeFont = strings.TrimSpace(p.CodeFont)
	for _, f := range []struct{ field, font string }{{"uiFont", p.UIFont}, {"codeFont", p.CodeFont}} {
		if has(f.field) && f.font != "" && f.font != systemFont && !fontNameOK(f.font) {
			return userError("A font's name can have letters, numbers, spaces and . _ ' & + ( ) -, up to 64 characters.")
		}
	}
	if has("codeTheme") && p.CodeTheme != "" && p.CodeTheme != "ink" && !slices.Contains(codeThemes, p.CodeTheme) {
		return userError("Unknown code colours " + p.CodeTheme + ".")
	}
	if has("codeGround") {
		switch p.CodeGround {
		case "", "dark", "light":
		default:
			return userError("Unknown code ground " + p.CodeGround + ".")
		}
	}
	p.GitPath = strings.TrimSpace(p.GitPath)
	if has("gitPath") && p.GitPath != "" {
		in, err := git.Probe(context.Background(), p.GitPath)
		if err != nil {
			return userError("That doesn't look like a working git: " + err.Error())
		}
		if in.Version.Less(git.MinVersion) {
			return userError("That git is " + in.Version.String() + "; Git Revenge needs " + git.MinVersion.String() + " or newer.")
		}
	}
	p.CloneDir = strings.TrimSpace(p.CloneDir)
	if has("cloneDir") && p.CloneDir != "" {
		if !filepath.IsAbs(p.CloneDir) {
			return userError("Choose a full path for the clone folder.")
		}
		if info, err := os.Stat(p.CloneDir); err != nil || !info.IsDir() {
			return userError("The clone folder " + p.CloneDir + " doesn't exist.")
		}
	}
	p.EditorCommand = strings.TrimSpace(p.EditorCommand)
	p.TerminalCommand = strings.TrimSpace(p.TerminalCommand)
	for _, c := range []struct{ field, command string }{{"editorCommand", p.EditorCommand}, {"terminalCommand", p.TerminalCommand}} {
		if has(c.field) && c.command != "" {
			if err := checkCommand(c.command); err != nil {
				return err
			}
		}
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	zoom := p.Zoom
	if zoom == 100 {
		zoom = 0
	}
	return m.Settings().Update(func(s *settings.Settings) {
		if has("theme") {
			s.Theme = p.Theme
		}
		if has("uiTheme") {
			s.UITheme = p.UITheme
		}
		if has("graphDensity") {
			s.GraphDensity = p.GraphDensity
		}
		if has("experimentalViews") {
			s.ExperimentalViews = nil
			for _, v := range experimentalViews {
				if slices.Contains(p.ExperimentalViews, v) {
					s.ExperimentalViews = append(s.ExperimentalViews, v)
				}
			}
			// A view switched off stops showing.
			if !slices.Contains(s.ExperimentalViews, s.GraphView) {
				s.GraphView = ""
			}
		}
		if has("updateChecks") {
			s.UpdateChecksOff = !p.UpdateChecks
		}
		if has("gitPath") {
			s.GitPath = p.GitPath
		}
		if has("cloneDir") {
			s.CloneDir = p.CloneDir
		}
		if has("editorCommand") {
			s.EditorCommand = p.EditorCommand
		}
		if has("terminalCommand") {
			s.TerminalCommand = p.TerminalCommand
		}
		if has("zoom") {
			s.Zoom = zoom
		}
		if has("textSize") {
			s.TextSize = p.TextSize
			if s.TextSize == 100 {
				s.TextSize = 0
			}
		}
		if has("codeSize") {
			s.CodeSize = p.CodeSize
			if s.CodeSize == defaultCodeSize {
				s.CodeSize = 0
			}
		}
		if has("uiFont") {
			s.UIFont = p.UIFont
		}
		if has("codeFont") {
			s.CodeFont = p.CodeFont
		}
		if has("codeTheme") {
			s.CodeTheme = p.CodeTheme
		}
		if has("codeGround") {
			s.CodeGround = p.CodeGround
		}
		if has("forgeColors") {
			s.ForgeColors = p.ForgeColors
		}
		if has("diffAlgorithm") {
			s.DiffAlgorithm = p.DiffAlgorithm
		}
		if has("diffRibbon") {
			s.DiffRibbonOff = !p.DiffRibbon
		}
		if has("helpMarks") {
			s.HelpMarksOff = !p.HelpMarks
		}
		if has("diffMoves") {
			s.DiffMovesOff = !p.DiffMoves
		}
		if has("diffCode") {
			s.DiffLinesOnly = !p.DiffCode
		}
		if has("diffHideFormatting") {
			s.DiffHideFormatting = p.DiffHideFormatting
		}
	})
}

// ChooseFile shows a file picker and returns the chosen path, or "" if cancelled.
func (a *App) ChooseFile(title string) (string, error) {
	file, err := a.openFileDialog(title)
	if err == nil {
		a.chosen.add(file)
	}
	return file, err
}

// chosenFiles are the files the user picked in a file dialog this session. A method that
// reads a file the frontend names takes only these: the path comes back through the
// frontend, and the dialog is the proof that a person chose it.
type chosenFiles struct {
	mu    sync.Mutex
	paths map[string]bool
}

func (c *chosenFiles) add(file string) {
	if file == "" {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.paths == nil {
		c.paths = map[string]bool{}
	}
	c.paths[filepath.Clean(file)] = true
}

func (c *chosenFiles) has(file string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return file != "" && c.paths[filepath.Clean(file)]
}

// Keybindings returns the shortcuts the user has changed, by command id ("" for unbound).
func (a *App) Keybindings() (map[string]string, error) {
	m, err := a.sessions()
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for id, keys := range m.Settings().Get().Keybindings {
		out[id] = keys
	}
	return out, nil
}

// SetKeybindings replaces the user's shortcut changes. Each value is "" (unbound) or keys in
// "Mod+Shift+K" form ending in one key.
func (a *App) SetKeybindings(bindings map[string]string) error {
	for id, keys := range bindings {
		if id == "" || len(id) > 200 {
			return userError("A shortcut has no command.")
		}
		if keys == "" {
			continue
		}
		parts := strings.Split(keys, "+")
		if parts[len(parts)-1] == "" && !strings.HasSuffix(keys, "++") {
			return userError("The shortcut " + keys + " has no key.")
		}
		for _, mod := range parts[:len(parts)-1] {
			switch mod {
			case "Mod", "Shift", "Alt", "Ctrl", "Meta", "":
			default:
				return userError("Unknown modifier " + mod + " in " + keys + ".")
			}
		}
	}
	m, err := a.sessions()
	if err != nil {
		return err
	}
	return m.Settings().Update(func(s *settings.Settings) {
		s.Keybindings = map[string]string{}
		for id, keys := range bindings {
			s.Keybindings[id] = keys
		}
	})
}
