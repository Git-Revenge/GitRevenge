//go:build !linux

package main

// sessionBusAvailable is a Linux question: elsewhere Wails finds the running app without one.
func sessionBusAvailable() bool { return true }
