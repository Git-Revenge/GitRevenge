//go:build production

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// devInstance is true in development builds, which are an app of their own beside an
// installed Git Revenge on the same data folder (#1327).
const devInstance = false

// Release builds have neither the debugging port nor the dev runner's stdin watch.
func devBrowserArgs() []string               { return nil }
func quitWhenDevRunnerGoes(*application.App) {}
