//go:build !windows

package main

// startURL is the page the window opens. Wails 2 served the app from wails://wails/ on macOS
// and Linux, and Wails 3 would serve it from wails://localhost/: a different origin, so the
// web view's local storage (panel sizes, map pins and the like) would start empty. Keeping
// the old address keeps the origin (#1299).
const startURL = "wails://wails/"
