package app

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Every call this package makes to Wails is in this file, so that moving to another Wails
// version changes this file and not its callers.

// shell is what the app keeps of Wails: the window, to put dialogs over.
type shell struct {
	window *application.WebviewWindow
}

// ServiceStartup is called by Wails when the app starts. The context marks that Wails is
// running: until it's set (and in tests) nothing here calls Wails.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	return nil
}

// ServiceShutdown is called by Wails when the app quits.
func (a *App) ServiceShutdown() error {
	a.shutdown()
	return nil
}

// AttachWindow passes files dropped on the window to the app (#1025). It's a function, not
// a method, so that Wails doesn't offer it to the frontend.
func AttachWindow(a *App, w *application.WebviewWindow) {
	a.shell.window = w
	w.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		a.filesDropped(e.Context().DroppedFiles())
	})
}

// raiseWindow brings the window forward, out of the Dock or taskbar if it was minimised:
// another gitrevenge command was run while the app was open (#1327).
func (a *App) raiseWindow() {
	w := a.shell.window
	if a.ctx == nil || w == nil {
		return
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
