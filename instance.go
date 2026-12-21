package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"runtime"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/git-revenge/gitrevenge/internal/app"
	"github.com/git-revenge/gitrevenge/internal/appdirs"
)

// requestsKey carries a second gitrevenge's requests to the app already running, read
// where that command was run (#1327, #1329).
const requestsKey = "requests"

// singleInstance keeps Git Revenge to one app per data folder: a second gitrevenge hands
// what it was asked for to the running app, which does it and comes forward, and exits.
// Two apps on one settings file would overwrite each other's tabs and recent list. A
// portable copy, a test run on a scratch data folder and a development build each have their
// own. It returns nil, every launch its own app as before, where Wails couldn't tell.
func singleInstance(a *app.App, requests []app.Request) *application.SingleInstanceOptions {
	dir, err := appdirs.Config()
	if err != nil || !sessionBusAvailable() {
		return nil
	}
	sent, _ := json.Marshal(requests)
	// Before Wails finds out which this launch is: if it's the second, the running app is
	// to come forward.
	letRunningAppComeForward()
	later := &handoff{do: func(requests []app.Request) { app.FromCommandLine(a, requests, true) }}
	return &application.SingleInstanceOptions{
		UniqueID:       instanceID(dir, devInstance),
		AdditionalData: map[string]string{requestsKey: string(sent)},
		OnSecondInstanceLaunch: func(d application.SecondInstanceData) {
			var requests []app.Request
			_ = json.Unmarshal([]byte(d.AdditionalData[requestsKey]), &requests)
			later.add(requests)
		},
	}
}

// handoff does what other gitrevenge commands asked the running app for, in the order they
// came, on a goroutine of its own.
//
// Wails calls OnSecondInstanceLaunch from the one goroutine that takes those commands'
// messages out of a channel holding one. On Windows the messages are put in by the main
// thread, which waits when the channel is full. Bringing the window forward needs the main
// thread, so a callback that did it itself left each waiting for the other once three
// commands came together, and the app froze (#1341). So the callback only adds to the
// queue, and never waits for anything.
type handoff struct {
	// do does the requests and brings the window forward.
	do func(requests []app.Request)

	mu      sync.Mutex
	waiting [][]app.Request
	busy    bool
}

// add queues one command's requests, none for a plain gitrevenge, and returns at once.
func (h *handoff) add(requests []app.Request) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.waiting = append(h.waiting, requests)
	if !h.busy {
		h.busy = true
		go h.run()
	}
}

// run does what's waiting until nothing is. Commands that came while it was busy are done
// together, so a burst of them brings the window forward once, not once each.
func (h *handoff) run() {
	for {
		h.mu.Lock()
		if len(h.waiting) == 0 {
			h.busy = false
			h.mu.Unlock()
			return
		}
		var requests []app.Request
		for _, r := range h.waiting {
			requests = append(requests, r...)
		}
		h.waiting = nil
		h.mu.Unlock()
		h.do(requests)
	}
}

// instanceID names the app for its data folder dir. On Linux it's a D-Bus name, so its parts
// are letters, digits and underscores, and none starts with a digit.
func instanceID(dir string, dev bool) string {
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		// Their file systems ignore letter case, so one folder can be spelled two ways.
		dir = strings.ToLower(dir)
	}
	sum := sha256.Sum256([]byte(dir))
	id := "com.gitrevenge.gitrevenge.d" + hex.EncodeToString(sum[:8])
	if dev {
		id += ".dev"
	}
	return id
}
