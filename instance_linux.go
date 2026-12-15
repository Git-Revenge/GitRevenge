package main

import "github.com/godbus/dbus/v5"

// sessionBusAvailable says if there's a D-Bus session bus, which is how Wails finds the app
// already running on Linux. Without one (WSL, a shell over ssh) Wails would stop the app
// from starting, so each launch is its own app instead. Wails goes on to use the same
// shared connection.
func sessionBusAvailable() bool {
	_, err := dbus.ConnectSessionBus()
	return err == nil
}
