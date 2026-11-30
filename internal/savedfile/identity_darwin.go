package savedfile

import (
	"errors"
	"fmt"
	"os"
	"runtime"

	"golang.org/x/sys/unix"
)

func Identity(file *os.File, directory bool) (string, error) {
	var st unix.Stat_t
	err := unix.Fstat(int(file.Fd()), &st)
	runtime.KeepAlive(file)
	if err != nil {
		return "", err
	}
	kind := uint16(unix.S_IFREG)
	if directory {
		kind = unix.S_IFDIR
	}
	if st.Mode&unix.S_IFMT != kind || st.Ino == 0 || st.Btim.Sec == 0 && st.Btim.Nsec == 0 {
		return "", errors.New("saved file identity unavailable")
	}
	return fmt.Sprintf("darwin:%x:%x:%x:%x", st.Dev, st.Ino, st.Btim.Sec, st.Btim.Nsec), nil
}
