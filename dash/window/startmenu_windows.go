package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/w32"
	"golang.org/x/sys/windows"
)

// Windows lists a program in the Start menu by a shortcut in the folder of the person's programs, and finds it by name from the
// moment that it is there. Pinned to Start or to the taskbar, it is that shortcut too. It has the id of Forge's button in the
// taskbar (known_windows.go), so the window that it opens takes the place of what is pinned.
// https://learn.microsoft.com/windows/win32/shell/links

// shortcuts are the names for ours. The second is for who has the shortcut of another Forge there.
var shortcuts = []string{title + ".lnk", title + " Dashboard.lnk"}

func programsFolder() (string, error) {
	if named := os.Getenv(applicationsVariable); filepath.IsAbs(named) {
		return named, os.MkdirAll(named, 0o700)
	}
	return windows.KnownFolderPath(windows.FOLDERID_Programs, windows.KF_FLAG_CREATE)
}

// startArguments have this program open the app.
func startArguments(stateDir string) string {
	return "--state " + syscall.EscapeArg(stateDir) + " --start"
}

// iconAt is where the shortcut to this app is, "" when there is none.
func iconAt(stateDir string) string {
	folder, err := programsFolder()
	if err != nil {
		return ""
	}
	for _, name := range shortcuts {
		at := filepath.Join(folder, name)
		if says(at, appID, startArguments(stateDir)) {
			return at
		}
	}
	return ""
}

// says whether the shortcut at has all of texts in it, which it keeps as Windows writes letters.
func says(at string, texts ...string) bool {
	data, err := os.ReadFile(at)
	if err != nil {
		return false
	}
	for _, text := range texts {
		var wide strings.Builder
		for _, unit := range windows.StringToUTF16(text) {
			wide.Write([]byte{byte(unit), byte(unit >> 8)})
		}
		if !strings.Contains(string(data), strings.TrimSuffix(wide.String(), "\x00\x00")) {
			return false
		}
	}
	return true
}

func addIcon(stateDir string, _ starter) error {
	program, err := os.Executable()
	if err != nil {
		return err
	}
	folder, err := programsFolder()
	if err != nil {
		return err
	}
	at := iconAt(stateDir)
	if at != "" && says(at, program) {
		return nil
	}
	for _, name := range shortcuts {
		if _, err := os.Lstat(filepath.Join(folder, name)); at == "" && errors.Is(err, os.ErrNotExist) {
			at = filepath.Join(folder, name)
		}
	}
	if at == "" {
		return errors.New("there is another " + title + " in the Start menu")
	}
	return writeShortcut(at, program, stateDir)
}

func removeIcon(stateDir string) error {
	at := iconAt(stateDir)
	if at == "" {
		return nil
	}
	return os.Remove(at)
}

// The functions of a shortcut's three interfaces that are called here, by their places (shobjidl_core.h, objidl.h, propsys.h).
const (
	setDescription, setArguments, setIcon, setPath = 7, 11, 17, 20 // IShellLinkW

	save   = 6 // IPersistFile
	commit = 7 // IPropertyStore
)

var (
	shellLink   = syscall.GUID{Data1: 0x00021401, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	asShellLink = syscall.GUID{Data1: 0x000214f9, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}
	asFile      = syscall.GUID{Data1: 0x0000010b, Data4: [8]byte{0xc0, 0, 0, 0, 0, 0, 0, 0x46}}

	createInstance = syscall.NewLazyDLL("ole32.dll").NewProc("CoCreateInstance")
)

// writeShortcut has the shell write the shortcut at, on a thread of its own: COM belongs to one, and this one ends with it.
func writeShortcut(at, program, stateDir string) error {
	done := make(chan error, 1)
	go func() {
		runtime.LockOSThread()
		w32.CoInitializeEx(w32.COINIT_APARTMENTTHREADED)
		defer w32.CoUninitialize()
		done <- shortcut(at, program, stateDir)
	}()
	return <-done
}

func shortcut(at, program, stateDir string) error {
	var link, file, properties *comObject
	failed, _, _ := createInstance.Call(uintptr(unsafe.Pointer(&shellLink)), 0, w32.CLSCTX_INPROC_SERVER,
		uintptr(unsafe.Pointer(&asShellLink)), uintptr(unsafe.Pointer(&link)))
	if failed != 0 {
		return syscall.Errno(failed)
	}
	defer link.call(release)
	if err := link.call(queryInterface, uintptr(unsafe.Pointer(&asFile)), uintptr(unsafe.Pointer(&file))); err != nil {
		return err
	}
	defer file.call(release)
	if err := link.call(queryInterface, uintptr(unsafe.Pointer(&asPropertyStore)), uintptr(unsafe.Pointer(&properties))); err != nil {
		return err
	}
	defer properties.call(release)

	number := -iconID
	return errors.Join(
		link.call(setPath, uintptr(unsafe.Pointer(utf16Of(program)))),
		link.call(setArguments, uintptr(unsafe.Pointer(utf16Of(startArguments(stateDir))))),
		link.call(setIcon, uintptr(unsafe.Pointer(utf16Of(program))), uintptr(number)),
		link.call(setDescription, uintptr(unsafe.Pointer(utf16Of(tagline)))),
		(*propertyStore)(unsafe.Pointer(properties)).set(belongsTo, appID),
		properties.call(commit),
		file.call(save, uintptr(unsafe.Pointer(utf16Of(at))), 1),
	)
}
