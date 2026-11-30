package savedfile

import (
	"errors"
	"fmt"
	"os"
	"runtime"

	"golang.org/x/sys/unix"
)

// Birth time distinguishes a newly created object even when the filesystem
// reuses an inode. Filesystems without this evidence can still verify bytes.
func Identity(file *os.File, directory bool) (string, error) {
	var st unix.Statx_t
	const required = unix.STATX_TYPE | unix.STATX_INO | unix.STATX_BTIME
	err := unix.Statx(int(file.Fd()), "", unix.AT_EMPTY_PATH|unix.AT_SYMLINK_NOFOLLOW, required, &st)
	runtime.KeepAlive(file)
	if err != nil {
		return "", err
	}
	kind := uint16(unix.S_IFREG)
	if directory {
		kind = unix.S_IFDIR
	}
	if st.Mask&required != required || st.Mode&unix.S_IFMT != kind || st.Ino == 0 {
		return "", errors.New("saved file identity unavailable")
	}
	return fmt.Sprintf("linux:%x:%x:%x:%x:%x", st.Dev_major, st.Dev_minor, st.Ino, st.Btime.Sec, st.Btime.Nsec), nil
}
