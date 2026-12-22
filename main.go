// Command gitrevenge is the Git Revenge desktop git client.
package main

import (
	"embed"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/git-revenge/gitrevenge/internal/app"
	"github.com/git-revenge/gitrevenge/internal/appdirs"
	"github.com/git-revenge/gitrevenge/internal/askpass"
	"github.com/git-revenge/gitrevenge/internal/pathenv"
)

//go:embed all:frontend/dist
var assets embed.FS

// appIcon is the window and About icon on every OS. On Windows the exe's own icon resource
// (build/windows/icon.ico, linked in as a .syso) comes first; this is the fallback.
//
//go:embed build/appicon.png
var appIcon []byte

func main() {
	// Started by git or ssh to ask for a credential: relay it to the running app and exit.
	if askpass.IsHelper() {
		os.Exit(askpass.RunHelper(os.Stdout, os.Stderr))
	}

	// Started by the Windows installer or uninstaller to put the launcher's folder on the
	// PATH, or take it off: do that and exit.
	if code, handled := pathenv.Run(os.Args[1:], os.Stderr); handled {
		os.Exit(code)
	}

	// What the command line asks for, such as gitrevenge . or gitrevenge log <file> (#1327,
	// #1329). --version and --help print and exit here, without starting anything.
	cl := app.ReadCommandLine(os.Args[1:], app.CommandLineDir())
	if cl.Print != "" {
		os.Exit(printToTerminal(cl.Print))
	}

	carryOverWebStorage()

	a := app.New()

	wapp := application.New(application.Options{
		Name:     "Git Revenge",
		Icon:     appIcon,
		Services: []application.Service{application.NewService(a)},
		Assets:   application.AssetOptions{Handler: application.AssetFileServerFS(assets), Middleware: onlyTheRuntime},
		// When Git Revenge is already running, this launch hands it the paths and exits here.
		SingleInstance: singleInstance(a, cl.Requests),
		// Closing the window or Cmd+Q quits the whole app on macOS, as it does elsewhere (#176).
		Mac: application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		// In portable mode the web view keeps its storage in the data folder too (#1298).
		Windows: application.WindowsOptions{AdditionalBrowserArgs: devBrowserArgs(), WebviewUserDataPath: appdirs.WebView()},
		Linux:   linuxAppOptions(),
	})
	win := wapp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:     "Git Revenge",
		Width:     app.WindowWidth,
		Height:    app.WindowHeight,
		MinWidth:  app.WindowMinWidth,
		MinHeight: app.WindowMinHeight,
		// Hidden until AttachWindow has put it back where it was last time (#1339).
		Hidden: true,
		// The page's origin is where the web view keeps its local storage (panel sizes, map
		// pins and the like), so it stays what Wails 2 served (startURL).
		URL:              startURL,
		BackgroundColour: application.NewRGB(26, 22, 20),
		// Files dropped on the window open the patches preview (#1025). The page never
		// navigates to a dropped file (linkGuard.ts, and Wails' own drop handler).
		EnableFileDrop: true,
		Linux:          linuxWindowOptions(),
	})
	app.AttachWindow(a, win)
	app.FromCommandLine(a, cl.Requests, false)
	quitWhenDevRunnerGoes(wapp)

	if err := wapp.Run(); err != nil {
		log.Fatal(err)
	}
}
