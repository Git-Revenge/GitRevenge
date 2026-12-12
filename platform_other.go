//go:build !linux

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// The Linux options are only needed on Linux.
func linuxAppOptions() application.LinuxOptions   { return application.LinuxOptions{} }
func linuxWindowOptions() application.LinuxWindow { return application.LinuxWindow{} }
