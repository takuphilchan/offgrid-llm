package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

const pipeFixture = "OFFGRID_TEST_TERMINAL_HELD_PIPE"

func TestMain(m *testing.M) {
	if os.Getenv(pipeFixture) == "1" {
		switch len(os.Args) {
		case 3: // Act as the supervisor for this test's worker.
			if err := run(); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
		case 2:
			_ = json.NewEncoder(os.Stdout).Encode(map[string]any{"pid": os.Getpid(), "handle": os.Stdout.Fd()})
			_, _ = io.Copy(io.Discard, os.Stdin)
		default:
			os.Exit(2)
		}
		return
	}
	os.Exit(m.Run())
}

func TestStopWithWorkerOutputHandleStillOpen(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	host := exec.CommandContext(ctx, exe, exe, filepath.Join(t.TempDir(), "worker"))
	host.Env = append(os.Environ(), pipeFixture+"=1")
	host.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	in, err := host.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := host.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := host.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if host.ProcessState == nil {
			cancel()
			_ = host.Wait()
		}
	})
	frames := json.NewDecoder(out)
	var worker struct {
		PID    uint32
		Handle windows.Handle
	}
	if err := frames.Decode(&worker); err != nil {
		t.Fatal(err)
	}
	process, err := windows.OpenProcess(windows.PROCESS_DUP_HANDLE|windows.SYNCHRONIZE, false, worker.PID)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(process)
	// Retain a writer after the worker has exited. ConPTY can leave the
	// reader in this state during shutdown even though the job is empty.
	var retained windows.Handle
	if err := windows.DuplicateHandle(process, worker.Handle, windows.CurrentProcess(), &retained, 0, false, windows.DUPLICATE_SAME_ACCESS); err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(retained)
	if err := json.NewEncoder(in).Encode(map[string]string{"action": "stop"}); err != nil {
		t.Fatal(err)
	}
	var stopped struct {
		Type      string
		Confirmed bool
	}
	if err := frames.Decode(&stopped); err != nil {
		t.Fatal(err)
	}
	if stopped.Type != "stopped" || !stopped.Confirmed {
		t.Fatalf("unexpected terminal receipt %+v", stopped)
	}
	// Windows reports the empty job before the terminated process handle
	// finishes signalling. Verify the handle separately while keeping its
	// duplicated stdout writer open for the entire test.
	if state, err := windows.WaitForSingleObject(process, 5000); err != nil || state != windows.WAIT_OBJECT_0 {
		t.Fatalf("worker still alive after stop receipt: wait=%d, error=%v", state, err)
	}
	if err := host.Wait(); err != nil {
		t.Fatal(err)
	}
}
