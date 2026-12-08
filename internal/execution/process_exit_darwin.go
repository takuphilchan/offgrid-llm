package execution

import "golang.org/x/sys/unix"

func observeProcessExit(pid int) error {
	queue, err := unix.Kqueue()
	if err != nil {
		return err
	}
	defer unix.Close(queue)
	change := []unix.Kevent_t{{Ident: uint64(pid), Filter: unix.EVFILT_PROC, Flags: unix.EV_ADD | unix.EV_ONESHOT, Fflags: unix.NOTE_EXIT}}
	events := make([]unix.Kevent_t, 1)
	for {
		n, err := unix.Kevent(queue, change, events, nil)
		if err == unix.EINTR {
			change = nil
			continue
		}
		if n > 0 && events[0].Flags&unix.EV_ERROR != 0 {
			err = unix.Errno(events[0].Data)
		}
		// A short-lived child can exit before EVFILT_PROC attaches. The
		// caller still owns the unreaped child and obtains its status with Wait.
		if err == unix.ESRCH {
			return nil
		}
		if err != nil {
			return err
		}
		if n > 0 {
			return nil
		}
		change = nil
	}
}
