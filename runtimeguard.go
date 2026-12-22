package main

import "net/http"

// runtimePath is where the page's calls to the Go side arrive.
const runtimePath = "/wails/runtime"

// onlyTheRuntime lets a call through to the Go side only when the app's own page made it: a
// POST carrying the header Wails' runtime puts on each of its calls.
//
// Wails takes a call from anything that asks for runtimePath, a plain GET with the call in its
// query included. A link, a picture or a frame can make such a GET, so an address in a
// repository's file would be enough to run any method the app binds. None of those can send a
// header of its own; only a script in the page can, and the page runs none but the app's
// (contentPolicy.ts).
func onlyTheRuntime(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == runtimePath && (r.Method != http.MethodPost || r.Header.Get("x-wails-client-id") == "") {
			http.Error(w, "not a call from the app", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
