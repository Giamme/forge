//go:build windows

package launcher

import "errors"

func mkfifo(string) error { return errors.New("no FIFOs on Windows") }
