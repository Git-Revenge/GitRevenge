//go:build !windows

package main

// letRunningAppComeForward is a Windows matter: elsewhere the running app comes forward
// when it asks.
func letRunningAppComeForward() {}
