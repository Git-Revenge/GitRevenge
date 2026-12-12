//go:build linux

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// linuxAppOptions names the app on Linux. ProgramName must match StartupWMClass in the
// packages' .desktop file, or desktops won't group the window with its launcher.
func linuxAppOptions() application.LinuxOptions {
	return application.LinuxOptions{ProgramName: "gitrevenge"}
}

// linuxWindowOptions badges the window. Rendering stays in software, as it was on Wails 2,
// because hardware acceleration can leave a blank window on some NVIDIA and DMABUF setups.
func linuxWindowOptions() application.LinuxWindow {
	return application.LinuxWindow{Icon: appIcon, WebviewGpuPolicy: application.WebviewGpuPolicyNever}
}
