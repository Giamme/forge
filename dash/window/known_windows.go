package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

// Windows calls a window by the file of its program, in the taskbar too, and who pins its button there pins that file, which has
// no app to show by itself. So this window says what it goes by, and what opens it:
// https://learn.microsoft.com/windows/win32/shell/appids

// appID is Forge's for the taskbar. Windows of the same one share a button, and what is pinned with it is theirs.
const appID = "Giamme.Forge"

var (
	shell32            = syscall.NewLazyDLL("shell32.dll")
	setProcessID       = shell32.NewProc("SetCurrentProcessExplicitAppUserModelID")
	propertiesOfWindow = shell32.NewProc("SHGetPropertyStoreForWindow")
	clearProperty      = syscall.NewLazyDLL("ole32.dll").NewProc("PropVariantClear")
)

// goByName has the taskbar take the window's button for Forge's from the moment that it is there.
func (d *desktop) goByName() {
	id := utf16Of(appID)
	_, _, _ = setProcessID.Call(uintptr(unsafe.Pointer(id)))
}

// introduce tells the taskbar the window's name and icon, and the command that opens Forge when its button is pinned.
func (d *desktop) introduce() {
	application.InvokeSync(func() { smallIcon(d.win) })
	if d.starter.Program == "" {
		return // nobody said how the app is started
	}
	program, err := os.Executable()
	if err == nil {
		err = writeJSON(filepath.Join(d.o.stateDir, startFile), d.starter)
	}
	if err == nil {
		err = keepIcon(d.o.stateDir, d.starter)
	}
	if err == nil {
		err = d.say(map[property]string{
			opensWith: syscall.EscapeArg(program) + " " + startArguments(d.o.stateDir),
			hasIcon:   program + ",-" + strconv.Itoa(iconID),
			goesBy:    title,
			belongsTo: appID,
		})
	}
	if err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the taskbar has the window without its name: %v\n", err)
	}
}

// takeLeave takes back what the window said before it closes. Windows keeps it for good otherwise.
func (d *desktop) takeLeave() {
	_ = d.say(map[property]string{opensWith: "", hasIcon: "", goesBy: "", belongsTo: ""})
}

// alert says something in a box of the system's.
func alert(what, why string) {
	const inFront = 0x00010000 // MB_SETFOREGROUND
	w32.MessageBox(0, why, what, w32.MB_OK|w32.MB_ICONERROR|inFront)
}

// property is one of the things that a window can say to the taskbar (propkey.h).
type property struct {
	of     syscall.GUID
	number uint32
}

var ofAppModel = syscall.GUID{Data1: 0x9F4C2855, Data2: 0x9F79, Data3: 0x4B39, Data4: [8]byte{0xA8, 0xD0, 0xE1, 0xD4, 0x2D, 0xE1, 0xD5, 0xF3}}

var (
	opensWith = property{ofAppModel, 2} // System.AppUserModel.RelaunchCommand
	hasIcon   = property{ofAppModel, 3} // System.AppUserModel.RelaunchIconResource
	goesBy    = property{ofAppModel, 4} // System.AppUserModel.RelaunchDisplayNameResource
	belongsTo = property{ofAppModel, 5} // System.AppUserModel.ID
)

// propertyText is a PROPVARIANT that holds a text, or nothing.
type propertyText struct {
	kind uint16
	_    [3]uint16
	text *uint16
	_    uintptr
}

const aText = 31 // VT_LPWSTR

var asPropertyStore = syscall.GUID{Data1: 0x886D8EEB, Data2: 0x8CF2, Data3: 0x4446, Data4: [8]byte{0x8D, 0x02, 0xCD, 0xBA, 0x1D, 0xBD, 0xCF, 0x99}}

// propertyStore is an IPropertyStore.
type propertyStore struct {
	calls *struct {
		queryInterface, addRef, release, getCount, getAt, getValue, setValue, commit uintptr
	}
}

// set says text of p. An empty one takes back what was said before.
func (store *propertyStore) set(p property, text string) error {
	var v propertyText
	if text != "" {
		v = propertyText{kind: aText, text: utf16Of(text)}
	}
	failed, _, _ := syscall.SyscallN(store.calls.setValue, uintptr(unsafe.Pointer(store)), uintptr(unsafe.Pointer(&p)), uintptr(unsafe.Pointer(&v)))
	if failed != 0 {
		return syscall.Errno(failed)
	}
	return nil
}

// say says all to the taskbar.
func (d *desktop) say(all map[property]string) error {
	return d.withProperties(func(store *propertyStore) error {
		for p, text := range all {
			if err := store.set(p, text); err != nil {
				return err
			}
		}
		return nil
	})
}

// said is what the window has said to the taskbar of p.
func (d *desktop) said(p property) string {
	text := ""
	_ = d.withProperties(func(store *propertyStore) error {
		var v propertyText
		failed, _, _ := syscall.SyscallN(store.calls.getValue, uintptr(unsafe.Pointer(store)), uintptr(unsafe.Pointer(&p)), uintptr(unsafe.Pointer(&v)))
		if failed == 0 && v.kind == aText && v.text != nil {
			text = w32.UTF16PtrToString(v.text)
		}
		_, _, _ = clearProperty.Call(uintptr(unsafe.Pointer(&v)))
		return nil
	})
	return text
}

// inTaskbar is what the smoke run finds in the taskbar's hands.
func (d *desktop) inTaskbar() *taskbarReport {
	return &taskbarReport{Name: d.said(goesBy), Icon: d.said(hasIcon), Opens: d.said(opensWith), ID: d.said(belongsTo)}
}

func (d *desktop) withProperties(do func(*propertyStore) error) error {
	window := d.win.NativeWindow()
	if window == nil {
		return errors.New("there is no window")
	}
	return application.InvokeSyncWithError(func() error {
		var store *propertyStore
		failed, _, _ := propertiesOfWindow.Call(uintptr(window), uintptr(unsafe.Pointer(&asPropertyStore)), uintptr(unsafe.Pointer(&store)))
		if failed != 0 {
			return syscall.Errno(failed)
		}
		defer syscall.SyscallN(store.calls.release, uintptr(unsafe.Pointer(store)))
		return do(store)
	})
}

// utf16Of is a text as Windows takes it.
func utf16Of(text string) *uint16 {
	p, err := syscall.UTF16PtrFromString(text)
	if err != nil {
		return new(uint16) // it has a zero in it: nothing
	}
	return p
}
