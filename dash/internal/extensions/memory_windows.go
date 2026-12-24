package extensions

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

var globalMemoryStatus = windows.NewLazySystemDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx")

// memoryStatus is the system's MEMORYSTATUSEX.
type memoryStatus struct {
	length, load                              uint32
	total, free                               uint64
	totalPaged, freePaged, all, left, further uint64
}

// memory is how many bytes of memory this computer has.
func memory() (uint64, bool) {
	var s memoryStatus
	s.length = uint32(unsafe.Sizeof(s))
	ok, _, _ := globalMemoryStatus.Call(uintptr(unsafe.Pointer(&s)))
	return s.total, ok != 0
}
