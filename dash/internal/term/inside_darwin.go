package term

import (
	"bytes"
	"encoding/binary"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/unix"
)

const seesCommands = true

// argumentsOf is the command line of a process, from the kern.procargs2 sysctl: how many arguments it has, the
// path of its program, zeroes, then the arguments, each ended by a zero. Without them (another user's
// process), its short name.
func argumentsOf(pid int) []string {
	data, err := unix.SysctlRaw("kern.procargs2", pid)
	if err != nil || len(data) < 4 {
		return shortNameOf(pid)
	}
	count := int(binary.NativeEndian.Uint32(data))
	data = data[4:]
	end := bytes.IndexByte(data, 0)
	if end < 0 || count < 1 {
		return shortNameOf(pid)
	}
	data = bytes.TrimLeft(data[end:], "\x00")
	var argv []string
	for len(argv) < count {
		end := bytes.IndexByte(data, 0)
		if end < 0 {
			break
		}
		argv = append(argv, string(data[:end]))
		data = data[end+1:]
	}
	if len(argv) == 0 {
		return shortNameOf(pid)
	}
	return argv
}

func shortNameOf(pid int) []string {
	info, err := unix.SysctlKinfoProc("kern.proc.pid", pid)
	if err != nil {
		return nil
	}
	name := unix.ByteSliceToString(info.Proc.P_comm[:])
	if name == "" {
		return nil
	}
	return []string{name}
}

// The proc_info system call (sys/proc_info.h): PROC_PIDVNODEPATHINFO fills a proc_vnodepathinfo, two
// vnode_info_path, the process's folder and its root. Each is a vnode_info of 152 bytes and a path of 1024.
const (
	procInfoPidInfo   = 2
	pidVnodePathInfo  = 9
	vnodeInfoSize     = 152
	maxPathLen        = 1024
	vnodePathInfoSize = 2 * (vnodeInfoSize + maxPathLen)
)

// folderOf is the folder a process is in: "" when that cannot be read.
func folderOf(pid int) string {
	var info [vnodePathInfoSize]byte
	n, _, errno := syscall.Syscall6(syscall.SYS_PROC_INFO, procInfoPidInfo, uintptr(pid), pidVnodePathInfo, 0,
		uintptr(unsafe.Pointer(&info[0])), vnodePathInfoSize)
	runtime.KeepAlive(&info)
	if errno != 0 || n < vnodeInfoSize+maxPathLen {
		return ""
	}
	return unix.ByteSliceToString(info[vnodeInfoSize : vnodeInfoSize+maxPathLen])
}
