package app

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// Every call this package makes to the Wails runtime is in this file, so that moving to
// another Wails version (#1299) changes this file and not its callers.

// fileFilter is one entry in an open dialog's list of file types. pattern lists globs
// separated by semicolons, such as "*.patch;*.diff".
type fileFilter struct{ name, pattern string }

// openFileDialog asks for one file and returns its path, or "" if cancelled.
func (a *App) openFileDialog(title string, filters ...fileFilter) (string, error) {
	opts := runtime.OpenDialogOptions{Title: title}
	for _, f := range filters {
		opts.Filters = append(opts.Filters, runtime.FileFilter{DisplayName: f.name, Pattern: f.pattern})
	}
	return runtime.OpenFileDialog(a.ctx, opts)
}

// openDirectoryDialog asks for a folder and returns its path, or "" if cancelled.
func (a *App) openDirectoryDialog(title string) (string, error) {
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: title})
}

// saveFileDialog asks where to save a file and returns the path, or "" if cancelled.
func (a *App) saveFileDialog(title, defaultName string) (string, error) {
	return runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{Title: title, DefaultFilename: defaultName})
}

// clipboardGet returns the text on the clipboard.
func (a *App) clipboardGet() (string, error) {
	return runtime.ClipboardGetText(a.ctx)
}

// emitEvent sends an event to the frontend. Callers check that Wails has started.
func (a *App) emitEvent(name string, data any) {
	runtime.EventsEmit(a.ctx, name, data)
}

// listenForFileDrops passes files dropped on the window to filesDropped. main.go turns
// Wails' file drop on.
func (a *App) listenForFileDrops(ctx context.Context) {
	runtime.OnFileDrop(ctx, func(_, _ int, paths []string) { a.filesDropped(paths) })
}
