package main

import (
	"context"
	"net/url"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	// The file manager that takes such wishes from every program: https://www.freedesktop.org/wiki/Specifications/file-manager-interface/
	filesName = "org.freedesktop.FileManager1"
	filesPath = "/org/freedesktop/FileManager1"
	filesWait = 20 * time.Second // the first wish starts it. Where there is none, the bus says so at once.
	openWait  = 3 * time.Second  // xdg-open has handed the folder over by then, or it is the file manager itself
)

// pointAt asks the file manager for it. Where none takes such wishes, the one that opens folders gets the folder that it is in.
func (d *desktop) pointAt(path string) error {
	if bus, err := sessionBus(); err == nil {
		defer bus.Close()
		ctx, done := context.WithTimeout(context.Background(), filesWait)
		defer done()
		at := url.URL{Scheme: "file", Path: path}
		if bus.Object(filesName, filesPath).CallWithContext(ctx, filesName+".ShowItems", 0, []string{at.String()}, frontWord()).Err == nil {
			return nil
		}
	}
	opens := exec.Command("xdg-open", filepath.Dir(path))
	if err := opens.Start(); err != nil {
		return err
	}
	ended := make(chan error, 1)
	go func() { ended <- opens.Wait() }()
	select {
	case err := <-ended:
		return err
	case <-time.After(openWait):
		return nil
	}
}

// frontWord is the desktop's word that lets another program's window come in front of this one, which Wayland wants. It is empty
// where the desktop gives none.
func frontWord() (word string) {
	var (
		now     func() uintptr
		context func(display uintptr) uintptr
		opens   func(kind string, byAddress int32) uintptr
		id      func(context, app, files uintptr) *byte
		release func(uintptr)
		free    func(*byte)
	)
	if !fromGTK(map[any]string{&now: "gdk_display_get_default", &context: "gdk_display_get_app_launch_context", &opens: "g_app_info_get_default_for_type",
		&id: "g_app_launch_context_get_startup_notify_id", &release: "g_object_unref", &free: "g_free"}) {
		return ""
	}
	application.InvokeSync(func() {
		if x11() != nil {
			return
		}
		app := opens("inode/directory", 0)
		if app == 0 {
			return
		}
		defer release(app)
		launch := context(now())
		defer release(launch)
		if said := id(launch, app, 0); said != nil {
			word = textAt(said)
			free(said)
		}
	})
	return word
}
