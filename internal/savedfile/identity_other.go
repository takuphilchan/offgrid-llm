//go:build !windows && !linux && !darwin

package savedfile

import (
	"errors"
	"os"
)

func Identity(*os.File, bool) (string, error) {
	return "", errors.New("saved file identity unavailable")
}
