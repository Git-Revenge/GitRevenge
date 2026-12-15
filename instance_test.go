package main

import (
	"runtime"
	"strings"
	"testing"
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
