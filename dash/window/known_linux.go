package main

import (
	"bytes"
	"image/png"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// introduce gives the window its title and its icon for the system's lists of windows (a task bar, the overview). Wails leaves
// one with no frame untitled on Linux. And GTK 4 knows an icon by the entry of a program among those installed, which this one
// has not: but the surface under the window takes pictures. GTK is loaded already, as Wails loads it.
func (d *desktop) introduce() {
	gtk, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return
	}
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
	for call, name := range map[any]string{&setTitle: "gtk_window_set_title", &surface: "gtk_native_get_surface",
		&setIcons: "gdk_toplevel_set_icon_list", &newBytes: "g_bytes_new", &oldBytes: "g_bytes_unref",
		&texture: "gdk_texture_new_from_bytes", &release: "g_object_unref", &add: "g_list_append", &free: "g_list_free"} {
		purego.RegisterLibFunc(call, gtk, name)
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
func goByName()                              {}
func (d *desktop) takeLeave()                {}
func badge(*application.WebviewWindow, int)  {}
func openFromTaskbar(string) int             { return exitUsage } // it is for Windows
