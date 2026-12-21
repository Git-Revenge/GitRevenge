package app

import (
	"context"
	"log"
	"path/filepath"
	"reflect"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/git-revenge/gitrevenge/internal/appdirs"
	"github.com/git-revenge/gitrevenge/internal/winplace"
)

// Every call this package makes to Wails is in this file, so that moving to another Wails
// version changes this file and not its callers.

// shell is what the app keeps of Wails: the window, to put dialogs over, and what keeps
// its place between runs.
type shell struct {
	window *application.WebviewWindow
	place  *windowPlace
}

// The window's size the first time the app starts, and its smallest size. main.go gives
// them to Wails.
const (
	WindowWidth     = 1280
	WindowHeight    = 800
	WindowMinWidth  = 800
	WindowMinHeight = 500
)

// ServiceStartup is called by Wails when the app starts. The context marks that Wails is
// running: until it's set (and in tests) nothing here calls Wails.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	return nil
}

// ServiceShutdown is called by Wails when the app quits.
func (a *App) ServiceShutdown() error {
	if p := a.shell.place; p != nil {
		p.flush()
	}
	a.shutdown()
	return nil
}

// AttachWindow passes files dropped on the window to the app (#1025), and puts the window
// back where it was last time (#1339). The window must be created hidden: it's shown once
// it's in place. It's a function, not a method, so that Wails doesn't offer it to the
// frontend.
func AttachWindow(a *App, w *application.WebviewWindow) {
	a.shell.window = w
	w.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		a.filesDropped(e.Context().DroppedFiles())
	})
	path := ""
	if dir, err := appdirs.Config(); err == nil {
		path = filepath.Join(dir, winplace.FileName)
	}
	a.shell.place = keepPlace(w, path)
}

// raiseWindow brings the window forward, out of the Dock or taskbar if it was minimised:
// another gitrevenge command was run while the app was open (#1327).
func (a *App) raiseWindow() {
	w := a.shell.window
	if a.ctx == nil || w == nil {
		return
	}
	// Run again before the first window had shown: show it where it belongs.
	if p := a.shell.place; p != nil {
		p.restore()
	}
	if w.IsMinimised() {
		w.UnMinimise()
	}
	w.Show()
	w.Focus()
}

// openDialog starts an open dialog over the app's window, as Wails 2's were.
func (a *App) openDialog() *application.OpenFileDialogStruct {
	d := application.Get().Dialog.OpenFile()
	if a.shell.window != nil {
		d.AttachToWindow(a.shell.window)
	}
	return d
}

// fileFilter is one entry in an open dialog's list of file types. pattern lists globs
// separated by semicolons, such as "*.patch;*.diff".
type fileFilter struct{ name, pattern string }

// openFileDialog asks for one file and returns its path, or "" if cancelled.
func (a *App) openFileDialog(title string, filters ...fileFilter) (string, error) {
	d := a.openDialog().SetTitle(title).CanChooseFiles(true)
	for _, f := range filters {
		d.AddFilter(f.name, f.pattern)
	}
	return d.PromptForSingleSelection()
}

// openDirectoryDialog asks for a folder and returns its path, or "" if cancelled.
func (a *App) openDirectoryDialog(title string) (string, error) {
	return a.openDialog().SetTitle(title).
		CanChooseFiles(false).CanChooseDirectories(true).CanCreateDirectories(true).
		PromptForSingleSelection()
}

// saveFileDialog asks where to save a file and returns the path, or "" if cancelled.
func (a *App) saveFileDialog(title, defaultName string) (string, error) {
	d := application.Get().Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title: title, Filename: defaultName, CanCreateDirectories: true,
	})
	if a.shell.window != nil {
		d.AttachToWindow(a.shell.window)
	}
	return d.PromptForSingleSelection()
}

// clipboardGet returns the text on the clipboard, or "" when it holds none.
func (a *App) clipboardGet() (string, error) {
	text, _ := application.Get().Clipboard.Text()
	return text, nil
}

// emitEvent sends an event to the frontend. Callers check that Wails has started.
func (a *App) emitEvent(name string, data any) {
	application.Get().Event.Emit(name, data)
}

// How long the window stays still before its place is saved, and how long it waits for the
// page before it's shown anyway.
const (
	placeSettles = 500 * time.Millisecond
	showAnyway   = 3 * time.Second
)

// windowPlace keeps the window's place in window.json (#1339). The window starts hidden.
// Wails only knows the screens once it's running, so the window is put back in its place
// when the page has loaded, then shown. From then on, each move, resize or maximise saves
// where it is once it has settled, and closing the window saves it at once.
type windowPlace struct {
	w    *application.WebviewWindow
	path string // "" when there's no settings folder: the window isn't kept

	once sync.Once

	mu      sync.Mutex
	shown   bool           // in place and shown: before then, moves are Wails' own
	state   winplace.State // where it is now, as far as is known
	written winplace.State // what window.json holds
	settle  *time.Timer
}

func keepPlace(w *application.WebviewWindow, path string) *windowPlace {
	p := &windowPlace{w: w, path: path}
	w.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) { p.restore() })
	// If the page never says it's ready, the window still has to show.
	var later func()
	later = func() {
		if !p.restore() {
			time.AfterFunc(showAnyway/10, later)
		}
	}
	time.AfterFunc(showAnyway, later)

	for _, e := range []events.WindowEventType{
		events.Common.WindowDidMove, events.Common.WindowDidResize, events.Common.WindowDPIChanged,
		events.Common.WindowMaximise, events.Common.WindowUnMaximise, events.Common.WindowRestore,
		events.Common.WindowFullscreen, events.Common.WindowUnFullscreen,
	} {
		w.OnWindowEvent(e, func(*application.WindowEvent) { p.changed() })
	}
	// A hook runs before Wails closes the window, while it can still be asked where it is.
	w.RegisterHook(events.Common.WindowClosing, func(*application.WindowEvent) { p.save() })
	return p
}

// restore puts the window where it was last time and shows it, once. It says false when
// Wails hasn't made the window yet, and does nothing.
func (p *windowPlace) restore() bool {
	if p.w.NativeWindow() == nil {
		return false
	}
	p.once.Do(func() {
		st, ok := winplace.State{}, false
		if p.path != "" {
			st, ok = winplace.Load(p.path)
		}
		if ok {
			if r, placed := winplace.Place(st, screensNow(), WindowMinWidth, WindowMinHeight); placed {
				p.w.SetBounds(application.Rect{X: r.X, Y: r.Y, Width: r.Width, Height: r.Height})
				st.Bounds = r
			}
			// Maximised before it's shown, so it doesn't open small and then grow. Its
			// bounds above are where it goes when it's restored.
			if st.Maximised {
				p.w.Maximise()
			}
		}
		p.w.Show()
		p.mu.Lock()
		p.shown = true
		if ok {
			p.state, p.written = st, st
		}
		p.mu.Unlock()
		// Note where it ended up, as the first start has no window.json.
		p.changed()
	})
	return true
}

// screensNow are the screens as Wails sees them.
func screensNow() []winplace.Screen {
	var screens []winplace.Screen
	for _, s := range application.Get().Screen.GetAll() {
		screens = append(screens, winplace.Screen{Name: s.Name, WorkArea: placeRect(s.WorkArea), Primary: s.IsPrimary})
	}
	return screens
}

func placeRect(r application.Rect) winplace.Rect {
	return winplace.Rect{X: r.X, Y: r.Y, Width: r.Width, Height: r.Height}
}

// changed notes that the window moved or changed size: its place is saved once it settles.
func (p *windowPlace) changed() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if !p.shown {
		return
	}
	if p.settle == nil {
		p.settle = time.AfterFunc(placeSettles, p.save)
	} else {
		p.settle.Reset(placeSettles)
	}
}

// save notes where the window is now and writes it to window.json.
func (p *windowPlace) save() {
	if st, ok := p.capture(); ok {
		p.write(st)
	}
}

// capture asks Wails where the window is. A minimised window isn't anywhere to come back
// to, so it changes nothing; nor does a maximised one change the size it restores to.
func (p *windowPlace) capture() (winplace.State, bool) {
	p.mu.Lock()
	shown, st := p.shown, p.state
	p.mu.Unlock()
	if !shown || p.w.NativeWindow() == nil || p.w.IsMinimised() {
		return st, false
	}
	st.Maximised = p.w.IsMaximised() || p.w.IsFullscreen()
	if !st.Maximised {
		if b := p.w.Bounds(); b.Width > 0 && b.Height > 0 {
			st.Bounds = placeRect(b)
		}
	}
	if s, err := p.w.GetScreen(); err == nil && s != nil {
		st.Screen = &winplace.Screen{Name: s.Name, WorkArea: placeRect(s.WorkArea)}
	}
	p.mu.Lock()
	p.state = st
	p.mu.Unlock()
	return st, true
}

// write saves st to window.json, unless that's what it holds already.
func (p *windowPlace) write(st winplace.State) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.path == "" || !st.Valid() || reflect.DeepEqual(st, p.written) {
		return
	}
	if err := winplace.Save(p.path, st); err != nil {
		log.Printf("couldn't save the window's place: %v", err)
		return
	}
	p.written = st
}

// flush saves the last place noted, as the app quits. It doesn't ask Wails: on macOS,
// Cmd+Q quits without closing the window first, and by now the window may be gone.
func (p *windowPlace) flush() {
	p.mu.Lock()
	if p.settle != nil {
		p.settle.Stop()
	}
	st := p.state
	p.mu.Unlock()
	p.write(st)
}
