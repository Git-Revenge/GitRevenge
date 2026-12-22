package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOnlyTheRuntimeCallsTheGoSide(t *testing.T) {
	const call = `{"object":0,"method":0,"args":{}}`
	query := runtimePath + "?object=0&method=0&args=%7B%7D"
	for _, c := range []struct {
		name, method, target, body, client string
		through                            bool
	}{
		{"the runtime's own call", http.MethodPost, runtimePath, call, "abc", true},
		{"a link or a picture", http.MethodGet, query, "", "", false},
		{"a GET with the header", http.MethodGet, query, "", "abc", false},
		{"a HEAD", http.MethodHead, query, "", "", false},
		{"a form's POST, with the call in the query", http.MethodPost, query, "", "", false},
		{"a POST without the header", http.MethodPost, runtimePath, call, "", false},
		{"the path spelled with an escape", http.MethodGet, "/wails/%72untime?object=0&method=0", "", "", false},
		{"the page", http.MethodGet, "/", "", "", true},
		{"the runtime's script", http.MethodGet, "/wails/runtime.js", "", "", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			reached := false
			h := onlyTheRuntime(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true }))
			r := httptest.NewRequest(c.method, c.target, strings.NewReader(c.body))
			if c.client != "" {
				r.Header.Set("x-wails-client-id", c.client)
			}
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if reached != c.through {
				t.Errorf("reached the app = %t, want %t", reached, c.through)
			}
			if !c.through && w.Code != http.StatusForbidden {
				t.Errorf("status %d, want 403", w.Code)
			}
		})
	}
}
