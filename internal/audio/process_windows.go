package audio

import (
	"fmt"
	"golang.org/x/sys/windows"
	"os/exec"
	"sync"
	"syscall"
	"unsafe"
)

func hideSpeechWindow(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }

var speechJob struct {
	sync.Once
	handle windows.Handle
	err    error
}

// The OS closes this non-inheritable job on service exit, including a crash.
// Only children started here are assigned; unrelated user processes are untouched.
func startSpeechProcess(cmd *exec.Cmd) error {
	speechJob.Do(func() {
		job, err := windows.CreateJobObject(nil, nil)
		if err != nil {
			speechJob.err = err
			return
		}
		info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{}
		info.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
		_, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info)))
		if err != nil {
			windows.CloseHandle(job)
			speechJob.err = err
			return
		}
		speechJob.handle = job
	})
	if speechJob.err != nil {
		return fmt.Errorf("create speech ownership job: %w", speechJob.err)
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	handle, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid))
	if err == nil {
		err = windows.AssignProcessToJobObject(speechJob.handle, handle)
		windows.CloseHandle(handle)
	}
	if err != nil {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return fmt.Errorf("attach speech ownership job: %w", err)
	}
	return nil
}
