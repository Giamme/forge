//go:build unix

package launcher

import (
	"errors"
	"os"
	"syscall"
)

const openNoBlock = syscall.O_NONBLOCK

// tryLock takes an exclusive flock without waiting. busy is true when another holder has it.
func tryLock(file *os.File) (busy bool, err error) {
	err = syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
	if err == nil {
		return false, nil
	}
	return errors.Is(err, syscall.EWOULDBLOCK) || errors.Is(err, syscall.EAGAIN), err
}

func unlock(file *os.File) {
	_ = syscall.Flock(int(file.Fd()), syscall.LOCK_UN)
}
