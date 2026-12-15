package main

import "golang.org/x/sys/windows"

var allowSetForegroundWindow = windows.NewLazySystemDLL("user32.dll").NewProc("AllowSetForegroundWindow")

// asfwAny lets any process bring its window forward (ASFW_ANY).
const asfwAny = ^uintptr(0)

// letRunningAppComeForward passes this launch's right to bring a window forward on: Windows
// lets only the app the user just started do that, and otherwise flashes the running app's
// taskbar button instead of showing it. The right lasts until the user next clicks or types.
func letRunningAppComeForward() {
	_, _, _ = allowSetForegroundWindow.Call(asfwAny)
}
