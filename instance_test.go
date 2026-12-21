package main

import (
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/git-revenge/gitrevenge/internal/app"
)

func TestEachDataFolderIsAnAppOfItsOwn(t *testing.T) {
	installed := instanceID("/home/sam/.config/GitRevenge", false)
	if instanceID("/home/sam/.config/GitRevenge", false) != installed {
		t.Error("one folder gave two names")
	}
	if instanceID("/media/usb/GitRevenge/data", false) == installed {
		t.Error("a portable copy shares the installed app's name")
	}
	if instanceID("/home/sam/.config/GitRevenge", true) == installed {
		t.Error("a development build shares the installed app's name")
	}
}

func TestOneFolderSpelledTwoWays(t *testing.T) {
	if runtime.GOOS != "windows" && runtime.GOOS != "darwin" {
		t.Skip("letter case counts here")
	}
	if instanceID(`C:\Users\Sam\AppData\Roaming\GitRevenge`, false) != instanceID(`c:\users\sam\appdata\roaming\gitrevenge`, false) {
		t.Error("letter case made two apps of one folder")
	}
}

// settle waits until h has nothing waiting and nothing in hand.
func settle(t *testing.T, h *handoff) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(time.Millisecond) {
		h.mu.Lock()
		idle := !h.busy && len(h.waiting) == 0
		h.mu.Unlock()
		if idle {
			return
		}
	}
	t.Fatal("the requests were never done")
}

// Wails takes other commands' messages one at a time, and on Windows holds the main thread
// while one waits its turn. Bringing the window forward needs that thread, so the callback
// has to return while the first command's raise is still waiting for it (#1341).
func TestHandoffReturnsBeforeTheWindowIsRaised(t *testing.T) {
	mainThread := make(chan struct{}) // closed when the main thread is free again
	var mu sync.Mutex
	var done []string
	calls := 0
	h := &handoff{do: func(requests []app.Request) {
		<-mainThread
		mu.Lock()
		defer mu.Unlock()
		calls++
		for _, r := range requests {
			done = append(done, r.Path)
		}
	}}

	added := make(chan struct{})
	go func() {
		for _, path := range []string{"a", "b", "c", "d"} {
			h.add([]app.Request{{Kind: "open", Path: path}})
		}
		close(added)
	}()
	select {
	case <-added:
	case <-time.After(5 * time.Second):
		t.Fatal("adding a command's requests waited for the window to be raised")
	}

	close(mainThread)
	settle(t, h)
	mu.Lock()
	defer mu.Unlock()
	if got := strings.Join(done, " "); got != "a b c d" {
		t.Errorf("did %q, want the four in the order they came", got)
	}
	// The first may have been taken alone before the rest came; the rest wait together.
	if calls > 2 {
		t.Errorf("raised the window %d times for one burst", calls)
	}
}

// A plain gitrevenge asks for nothing, and still brings the window forward.
func TestHandoffRaisesForACommandWithNoRequests(t *testing.T) {
	var mu sync.Mutex
	calls, requests := 0, 0
	h := &handoff{do: func(r []app.Request) {
		mu.Lock()
		defer mu.Unlock()
		calls++
		requests += len(r)
	}}
	h.add(nil)
	settle(t, h)
	mu.Lock()
	defer mu.Unlock()
	if calls != 1 || requests != 0 {
		t.Errorf("%d calls with %d requests, want one call with none", calls, requests)
	}
}

// On Linux the name is a D-Bus name: Wails refuses one whose parts start with a digit or
// hold anything but letters, digits, _ and -, and the app wouldn't start.
func TestInstanceIDIsADBusName(t *testing.T) {
	for _, dev := range []bool{false, true} {
		for _, dir := range []string{"/", "/home/sam/.config/GitRevenge", `C:\x`, "9"} {
			id := instanceID(dir, dev)
			for part := range strings.SplitSeq(id, ".") {
				if part == "" || part[0] >= '0' && part[0] <= '9' {
					t.Errorf("%q has the part %q", id, part)
				}
				if bad := strings.Trim(part, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-"); bad != "" {
					t.Errorf("%q holds %q", id, bad)
				}
			}
		}
	}
}
