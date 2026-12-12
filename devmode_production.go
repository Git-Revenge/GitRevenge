//go:build production

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// Release builds have neither the debugging port nor the dev runner's stdin watch.
func devBrowserArgs() []string               { return nil }
func quitWhenDevRunnerGoes(*application.App) {}
