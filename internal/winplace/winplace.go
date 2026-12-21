// Package winplace remembers where the app's window was: its size and position, whether it
// was maximised, and the screen it was on. The app saves that to window.json beside its
// settings and puts the window back there at the next start (#1339).
//
// A window's place belongs to one computer, and to its screens as they are now, so it's
// checked against the screens at startup: a screen that has gone, or a portable copy
// started on another computer, never leaves the window where it can't be seen.
//
// Every rectangle is in the units Wails gives: device-independent pixels on Windows and
// Linux, points on macOS, in one coordinate space for all the screens.
package winplace

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// FileName is the file the window's place is kept in, in the settings folder.
const FileName = "window.json"

// version is the file's format.
const version = 1

// Rect is a rectangle: its top left corner and its size.
type Rect struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

func (r Rect) right() int  { return r.X + r.Width }
func (r Rect) bottom() int { return r.Y + r.Height }

// overlap is the area r and o share, or 0.
func (r Rect) overlap(o Rect) int {
	w := min(r.right(), o.right()) - max(r.X, o.X)
	h := min(r.bottom(), o.bottom()) - max(r.Y, o.Y)
	if w <= 0 || h <= 0 {
		return 0
	}
	return w * h
}

// Screen is one screen: its name as the system gives it, and its work area, the part
// windows go in (the screen less its taskbar, Dock or menu bar).
type Screen struct {
	Name     string `json:"name"`
	WorkArea Rect   `json:"workArea"`
	// Primary marks the main screen. It isn't saved.
	Primary bool `json:"-"`
}

// State is what's kept of the window.
type State struct {
	Version int `json:"version"`
	// Bounds is the window's size and position when it's neither maximised nor minimised:
	// where it goes back to when a maximised window is restored.
	Bounds Rect `json:"bounds"`
	// Maximised is whether the window was maximised (zoomed on macOS, or full screen).
	Maximised bool `json:"maximised,omitempty"`
	// Screen is the screen the window was on, if Wails could say.
	Screen *Screen `json:"screen,omitempty"`
}

// Valid says whether s holds a size to restore.
func (s State) Valid() bool { return s.Bounds.Width > 0 && s.Bounds.Height > 0 }

// Load reads the window's place from path. ok is false when there's none to use: no file,
// one that can't be read, or one from a newer version.
func Load(path string) (s State, ok bool) {
	data, err := os.ReadFile(path)
	if err != nil {
		return State{}, false
	}
	if err := json.Unmarshal(data, &s); err != nil || s.Version > version || !s.Valid() {
		return State{}, false
	}
	return s, true
}

// Save writes s to path, through a temporary file in the same folder, so that a crash
// mid-write never leaves half a file.
func Save(path string, s State) error {
	s.Version = version
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("saving the window's place: %w", err)
	}
	tmp, err := os.CreateTemp(dir, FileName+".tmp-*")
	if err != nil {
		return fmt.Errorf("saving the window's place: %w", err)
	}
	defer func() { _ = os.Remove(tmp.Name()) }() // nothing to remove after the rename
	if _, err := tmp.Write(append(data, '\n')); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("saving the window's place: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("saving the window's place: %w", err)
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return fmt.Errorf("saving the window's place: %w", err)
	}
	return nil
}

// Place says where the window saved in s goes among the screens there are now. minW and
// minH are the window's smallest size. ok is false when s holds nothing to restore or
// there are no screens, and the window is left where the system puts it.
//
// The window goes on the screen it was on when that's still there, following it if the
// screens were rearranged. Otherwise it goes on the screen it overlaps most, and when it
// overlaps none, such as when its screen was unplugged, in the middle of the main screen.
// It's made to fit that screen's work area, and moved inside it if it hung off an edge.
func Place(s State, screens []Screen, minW, minH int) (r Rect, ok bool) {
	if !s.Valid() || len(screens) == 0 {
		return Rect{}, false
	}
	r = s.Bounds
	target, found := savedScreen(s.Screen, screens)
	if found {
		// The screen may have moved in the layout: the window moves with it.
		r.X += target.WorkArea.X - s.Screen.WorkArea.X
		r.Y += target.WorkArea.Y - s.Screen.WorkArea.Y
		if r.overlap(target.WorkArea) == 0 {
			// Maximised on this screen after it was last restored on another.
			r = centre(r, target.WorkArea)
		}
	} else {
		target, found = mostOverlapped(r, screens)
		if !found {
			target = primary(screens)
			r = centre(r, target.WorkArea)
		}
	}
	return fit(r, target.WorkArea, minW, minH), true
}

// savedScreen finds the screen saved, by its name. Two screens of one model can share a
// name; then the one whose work area is unchanged is it, and if none is, neither is used.
func savedScreen(saved *Screen, screens []Screen) (Screen, bool) {
	if saved == nil || saved.Name == "" {
		return Screen{}, false
	}
	var named []Screen
	for _, sc := range screens {
		if sc.Name == saved.Name {
			if sc.WorkArea == saved.WorkArea {
				return sc, true
			}
			named = append(named, sc)
		}
	}
	if len(named) == 1 {
		return named[0], true
	}
	return Screen{}, false
}

// mostOverlapped is the screen whose work area r overlaps most, if it overlaps any.
func mostOverlapped(r Rect, screens []Screen) (Screen, bool) {
	best, area := Screen{}, 0
	for _, sc := range screens {
		if a := r.overlap(sc.WorkArea); a > area {
			best, area = sc, a
		}
	}
	return best, area > 0
}

// primary is the main screen, or the first when none says it is.
func primary(screens []Screen) Screen {
	for _, sc := range screens {
		if sc.Primary {
			return sc
		}
	}
	return screens[0]
}

// centre moves r to the middle of area, keeping its size.
func centre(r Rect, area Rect) Rect {
	r.X = area.X + (area.Width-r.Width)/2
	r.Y = area.Y + (area.Height-r.Height)/2
	return r
}

// fit shrinks r to area, never below minW by minH, and moves it inside area. A window
// bigger than area even at its smallest goes to area's top left, so its title bar shows.
func fit(r Rect, area Rect, minW, minH int) Rect {
	r.Width = max(min(r.Width, area.Width), minW)
	r.Height = max(min(r.Height, area.Height), minH)
	r.X = clamp(r.X, area.X, area.right()-r.Width)
	r.Y = clamp(r.Y, area.Y, area.bottom()-r.Height)
	return r
}

// clamp keeps v between lo and hi, and at lo when hi is less than lo.
func clamp(v, lo, hi int) int {
	return max(min(v, hi), lo)
}
