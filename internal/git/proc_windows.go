package git

import (
	"os"
	"os/exec"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// createNoWindow is CREATE_NO_WINDOW from the Windows API.
const createNoWindow = 0x08000000

// hideWindow stops a console window from flashing up for every git call, since the
// app itself is a GUI process with no console to inherit.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}

// stopsTree makes stopping cmd end every process it started as well (#1174).
//
// The git on a Windows PATH, C:\Program Files\Git\cmd\git.exe, is Git for Windows' launcher:
// it starts the real git as a child and waits for it. Ending the launcher alone, which is all
// exec does by default, leaves the real git running: it goes on cloning, pushing or walking a
// history nobody is waiting for, and it holds the pipes its output goes to, so the call that
// was stopped only returns once WaitDelay runs out.
func stopsTree(cmd *exec.Cmd) {
	cmd.Cancel = func() error { return killTree(cmd.Process) }
}

// process is a running process, from a snapshot of them all.
type process struct{ id, parent uint32 }

// processes lists every process on the system, with the process that started each.
func processes() []process {
	snapshot, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer func() { _ = windows.CloseHandle(snapshot) }()
	var all []process
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snapshot, &e); err == nil; err = windows.Process32Next(snapshot, &e) {
		all = append(all, process{id: e.ProcessID, parent: e.ParentProcessID})
	}
	return all
}

// startedAt is when the process behind handle h started, in 100 ns units since 1601.
func startedAt(h windows.Handle) (int64, bool) {
	var created, exited, kernel, user windows.Filetime
	if err := windows.GetProcessTimes(h, &created, &exited, &kernel, &user); err != nil {
		return 0, false
	}
	return int64(created.HighDateTime)<<32 | int64(created.LowDateTime), true
}

// killTree ends root and every process it started, and the ones those started.
//
// Windows records which process started each one, by its number, and keeps that record after
// the starter has gone. A number is used again once its process has gone, though, so a process
// only counts as started by another when it's the younger of the two; and each one found is
// held open until the end, which keeps its number from being handed to a newcomer meanwhile.
func killTree(root *os.Process) error {
	if root == nil {
		return nil
	}
	rootID := uint32(root.Pid)
	// exec holds root open, so its number is still its own.
	started := map[uint32]int64{}
	if h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, rootID); err == nil {
		if at, ok := startedAt(h); ok {
			started[rootID] = at
		}
		_ = windows.CloseHandle(h)
	}
	// The one the app started goes first, so it starts nothing more.
	err := root.Kill()
	if len(started) == 0 {
		return err
	}
	var held []windows.Handle
	defer func() {
		for _, h := range held {
			_ = windows.CloseHandle(h)
		}
	}()
	// A process can start another between a listing and its own end, and a listing needn't
	// name a parent before its children: so list again until nothing new turns up.
	for range 16 {
		found := false
		for _, p := range processes() {
			parentStart, ours := started[p.parent]
			if _, known := started[p.id]; !ours || known {
				continue
			}
			h, oerr := windows.OpenProcess(windows.PROCESS_TERMINATE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, p.id)
			if oerr != nil {
				continue
			}
			at, ok := startedAt(h)
			if !ok || at < parentStart {
				_ = windows.CloseHandle(h)
				continue
			}
			started[p.id] = at
			held = append(held, h)
			found = true
			_ = windows.TerminateProcess(h, 1)
		}
		if !found {
			break
		}
	}
	return err
}
