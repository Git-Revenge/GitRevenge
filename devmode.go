//go:build !production

package main

import (
	"io"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// devInstance is true in development builds, which are an app of their own beside an
// installed Git Revenge on the same data folder (#1327).
const devInstance = true

// devBrowserArgs opens WebView2's debugging port when GITREVENGE_DEBUG_PORT is set, so a
// live test can attach over CDP. Development builds only.
func devBrowserArgs() []string {
	if p := os.Getenv("GITREVENGE_DEBUG_PORT"); p != "" {
		return []string{"--remote-debugging-port=" + p}
	}
	return nil
}

// quitWhenDevRunnerGoes quits the app, as closing its window does, once its stdin closes. The
// dev runner (scripts/dev.mjs) sets GITREVENGE_QUIT_ON_STDIN_EOF and holds the app's stdin,
// so stopping the runner, however it's stopped, also stops the app, and its clean-up runs.
// Development builds only.
func quitWhenDevRunnerGoes(wapp *application.App) {
	if os.Getenv("GITREVENGE_QUIT_ON_STDIN_EOF") == "" {
		return
	}
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		log.Print("dev runner gone: quitting")
		wapp.Quit()
	}()
}
