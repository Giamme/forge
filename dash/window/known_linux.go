package main

import (
	"bytes"
	"fmt"
	"image/png"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// goByName has the desktop know the window from the moment that it is there (entry_linux.go).
func (d *desktop) goByName() {
	if d.starter.Program == "" {
		return // nobody said how the app is started
	}
	if err := d.writeEntry(); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: the desktop has the window without its name: %v\n", err)
	}
}

// introduce gives the window its title and its icon for lists of windows that know nothing of entries. Wails leaves one with no
// frame untitled on Linux. And GTK 4 sets no icon on a window, but the surface under it takes pictures.
func (d *desktop) introduce() {
	var (
		setTitle func(window uintptr, title string)
		surface  func(window uintptr) uintptr
		setIcons func(surface, list uintptr)
		newBytes func(data unsafe.Pointer, size uint64) uintptr
		oldBytes func(uintptr)
		texture  func(bytes, failed uintptr) uintptr
		release  func(uintptr)
		add      func(list, item uintptr) uintptr
		free     func(list uintptr)
	)
	if !fromGTK(map[any]string{&setTitle: "gtk_window_set_title", &surface: "gtk_native_get_surface",
		&setIcons: "gdk_toplevel_set_icon_list", &newBytes: "g_bytes_new", &oldBytes: "g_bytes_unref",
		&texture: "gdk_texture_new_from_bytes", &release: "g_object_unref", &add: "g_list_append", &free: "g_list_free"}) {
		return
	}
	icons := iconsForLists()
	application.InvokeSync(func() {
		window := uintptr(d.win.NativeWindow())
		if window == 0 {
			return
		}
		setTitle(window, title)
		var list uintptr
		for _, one := range icons {
			data := newBytes(unsafe.Pointer(&one[0]), uint64(len(one)))
			if picture := texture(data, 0); picture != 0 {
				list = add(list, picture)
				defer release(picture)
			}
			oldBytes(data)
		}
		if under := surface(window); under != 0 {
			setIcons(under, list)
		}
		free(list)
	})
}

// iconsForLists are the icon in the sizes that lists of windows have. An X server takes no more than 256 pixels.
func iconsForLists() (all [][]byte) {
	large, err := png.Decode(bytes.NewReader(icon))
	if err != nil {
		panic("icon.png: " + err.Error()) // a test reads it too
	}
	for _, size := range []int{16, 24, 32, 48, 64, 128, 256} {
		var one bytes.Buffer
		_ = png.Encode(&one, shrink(large, large.Bounds(), size))
		all = append(all, one.Bytes())
	}
	return all
}

func (d *desktop) inTaskbar() *taskbarReport { return nil }
func (d *desktop) takeLeave()                {}
func badge(*application.WebviewWindow, int)  {}
