package winplace

import (
	"os"
	"path/filepath"
	"testing"
)

const minW, minH = 800, 500

// Two screens side by side, the way Wails lays them out: a 1920×1080 main screen with a
// 40-pixel taskbar, and a second to its right.
var (
	left  = Screen{Name: `\\.\DISPLAY1`, WorkArea: Rect{0, 0, 1920, 1040}, Primary: true}
	right = Screen{Name: `\\.\DISPLAY2`, WorkArea: Rect{1920, 0, 2560, 1400}}
)

func TestPlace(t *testing.T) {
	saved := func(r Rect, on Screen) State { return State{Bounds: r, Screen: &on} }
	tests := []struct {
		name    string
		state   State
		screens []Screen
		want    Rect
	}{
		{
			name:    "the same screens: where it was",
			state:   saved(Rect{100, 80, 1280, 800}, left),
			screens: []Screen{left, right},
			want:    Rect{100, 80, 1280, 800},
		},
		{
			name:    "on the second screen",
			state:   saved(Rect{2200, 200, 1600, 1000}, right),
			screens: []Screen{left, right},
			want:    Rect{2200, 200, 1600, 1000},
		},
		{
			name:  "its screen moved to the other side: the window goes with it",
			state: saved(Rect{2200, 200, 1600, 1000}, right),
			screens: []Screen{
				{Name: left.Name, WorkArea: Rect{0, 0, 1920, 1040}, Primary: true},
				{Name: right.Name, WorkArea: Rect{-2560, 0, 2560, 1400}},
			},
			want: Rect{-2280, 200, 1600, 1000},
		},
		{
			name:    "its screen was unplugged: the middle of the main screen",
			state:   saved(Rect{2200, 200, 1600, 1000}, right),
			screens: []Screen{left},
			want:    Rect{160, 20, 1600, 1000},
		},
		{
			name:    "unplugged and too big for what's left: shrunk to fit",
			state:   saved(Rect{2000, 100, 2400, 1300}, right),
			screens: []Screen{left},
			want:    Rect{0, 0, 1920, 1040},
		},
		{
			name:    "hanging off the right edge: moved in",
			state:   saved(Rect{1000, 100, 1280, 800}, left),
			screens: []Screen{left},
			want:    Rect{640, 100, 1280, 800},
		},
		{
			name:    "above the top: moved down so the title bar shows",
			state:   saved(Rect{100, -300, 1280, 800}, left),
			screens: []Screen{left},
			want:    Rect{100, 0, 1280, 800},
		},
		{
			name:    "a screen smaller than the smallest window: its top left",
			state:   saved(Rect{100, 100, 1280, 800}, left),
			screens: []Screen{{Name: left.Name, WorkArea: Rect{0, 0, 1024, 400}, Primary: true}},
			want:    Rect{0, 0, 1024, 500},
		},
		{
			name:    "no screen saved: the screen it overlaps most",
			state:   State{Bounds: Rect{1800, 100, 1280, 800}},
			screens: []Screen{left, right},
			want:    Rect{1920, 100, 1280, 800},
		},
		{
			name:    "no screen saved and off every screen: the main screen",
			state:   State{Bounds: Rect{-32000, -32000, 1280, 800}},
			screens: []Screen{right, left},
			want:    Rect{320, 120, 1280, 800},
		},
		{
			name:    "a saved screen that's gone, the window still overlapping another",
			state:   saved(Rect{1700, 100, 1280, 800}, Screen{Name: "gone", WorkArea: Rect{1920, 0, 1920, 1080}}),
			screens: []Screen{left, right},
			want:    Rect{1920, 100, 1280, 800},
		},
		{
			name: "maximised on the second screen after last restored on the first: its middle",
			state: State{
				Bounds: Rect{100, 80, 1280, 800}, Maximised: true,
				Screen: &right,
			},
			screens: []Screen{left, right},
			want:    Rect{2560, 300, 1280, 800},
		},
		{
			name:  "two screens of one model: the one whose work area is unchanged",
			state: saved(Rect{2200, 200, 1280, 800}, Screen{Name: "DELL", WorkArea: Rect{1920, 0, 2560, 1400}}),
			screens: []Screen{
				{Name: "DELL", WorkArea: Rect{0, 0, 2560, 1400}, Primary: true},
				{Name: "DELL", WorkArea: Rect{1920, 0, 2560, 1400}},
			},
			want: Rect{2200, 200, 1280, 800},
		},
		{
			name: "Wayland: no position, only the size",
			// Wails reads 0,0 for a position on Wayland, and the compositor places the window.
			state:   saved(Rect{0, 0, 1500, 900}, Screen{Name: "DP-1", WorkArea: Rect{0, 0, 2560, 1440}}),
			screens: []Screen{{Name: "DP-1", WorkArea: Rect{0, 0, 2560, 1440}, Primary: true}},
			want:    Rect{0, 0, 1500, 900},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := Place(tt.state, tt.screens, minW, minH)
			if !ok {
				t.Fatal("Place gave nothing")
			}
			if got != tt.want {
				t.Errorf("Place = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestPlaceNothingToRestore(t *testing.T) {
	if _, ok := Place(State{}, []Screen{left}, minW, minH); ok {
		t.Error("an empty state was placed")
	}
	if _, ok := Place(State{Bounds: Rect{0, 0, 1280, 800}}, nil, minW, minH); ok {
		t.Error("a window was placed with no screens")
	}
}

func TestSaveAndLoad(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", FileName)
	want := State{Bounds: Rect{-1200, 40, 1100, 700}, Maximised: true, Screen: &left}
	if err := Save(path, want); err != nil {
		t.Fatal(err)
	}
	got, ok := Load(path)
	if !ok {
		t.Fatal("Load found nothing")
	}
	if got.Bounds != want.Bounds || !got.Maximised || got.Screen == nil || got.Screen.Name != left.Name || got.Screen.WorkArea != left.WorkArea {
		t.Errorf("Load = %+v (screen %+v), want %+v", got, got.Screen, want)
	}
	if got.Version != version {
		t.Errorf("version = %d, want %d", got.Version, version)
	}
	if got.Screen.Primary {
		t.Error("Primary was saved")
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Errorf("the folder holds %d files, want only %s", len(entries), FileName)
	}
}

func TestLoadNothingToUse(t *testing.T) {
	dir := t.TempDir()
	for name, content := range map[string]string{
		"broken": "{not json",
		"newer":  `{"version": 99, "bounds": {"x": 0, "y": 0, "width": 1280, "height": 800}}`,
		"empty":  `{"version": 1, "bounds": {"x": 0, "y": 0, "width": 0, "height": 0}}`,
	} {
		path := filepath.Join(dir, name+".json")
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if s, ok := Load(path); ok {
			t.Errorf("%s: Load = %+v, want nothing", name, s)
		}
	}
	if _, ok := Load(filepath.Join(dir, "missing.json")); ok {
		t.Error("a missing file was loaded")
	}
}
