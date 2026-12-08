package execution

import (
	"errors"
	"os/exec"
	"strconv"
	"testing"
)

func TestDarwinWaitAfterLeaderExit(t *testing.T) {
	for _, code := range []int{0, 7} {
		t.Run(strconv.Itoa(code), func(t *testing.T) {
			command := exec.Command("/bin/sh", "-c", "exit "+strconv.Itoa(code))
			_, wait, _, err := startOwned(command)
			if err != nil {
				t.Fatal(err)
			}
			// Observe exit without reaping, so wait installs its own process
			// watch after the leader has already terminated.
			observed := observeProcessExit(command.Process.Pid)
			waitErr := wait()
			if observed != nil {
				t.Fatal(observed)
			}
			if code == 0 {
				if waitErr != nil {
					t.Fatal(waitErr)
				}
				return
			}
			var exit *exec.ExitError
			if !errors.As(waitErr, &exit) || exit.ExitCode() != code {
				t.Fatalf("expected exit code %d, got %v", code, waitErr)
			}
		})
	}
}
