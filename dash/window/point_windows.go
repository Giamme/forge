package main

import (
	"fmt"
	"runtime"
	"syscall"
	"unsafe"
)

var (
	ole32      = syscall.NewLazyDLL("ole32.dll")
	enterCOM   = ole32.NewProc("CoInitializeEx")
	leaveCOM   = ole32.NewProc("CoUninitialize")
	freeOfCOM  = ole32.NewProc("CoTaskMemFree")
	nameToItem = shell32.NewProc("SHParseDisplayName")
	pointAtOne = shell32.NewProc("SHOpenFolderAndSelectItems")
)

// pointAt has the File Explorer show it. The Explorer may take its time, so this keeps off the window's own thread.
func (d *desktop) pointAt(path string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const oneThread = 0x2 // COINIT_APARTMENTTHREADED, which the calls below ask for
	if failed, _, _ := enterCOM.Call(0, oneThread); int32(failed) >= 0 {
		defer func() { _, _, _ = leaveCOM.Call() }()
	}
	var item unsafe.Pointer
	if failed, _, _ := nameToItem.Call(uintptr(unsafe.Pointer(utf16Of(path))), 0, uintptr(unsafe.Pointer(&item)), 0, 0); int32(failed) < 0 {
		return fmt.Errorf("SHParseDisplayName: %#x", uint32(failed))
	}
	defer func() { _, _, _ = freeOfCOM.Call(uintptr(item)) }()
	// With no items beside it, it is itself what is picked, in the folder above it.
	if failed, _, _ := pointAtOne.Call(uintptr(item), 0, 0, 0); int32(failed) < 0 {
		return fmt.Errorf("SHOpenFolderAndSelectItems: %#x", uint32(failed))
	}
	return nil
}
