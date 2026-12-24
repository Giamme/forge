package main

import (
	"syscall"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"
)

var enableMenuItem = syscall.NewLazyDLL("user32.dll").NewProc("EnableMenuItem")

// takeMouse shows the window's own menu (Restore, Move, Size, Minimise, Maximise, Close) at the pointer when the page asks for
// it: a title bar has it under the mouse's right button everywhere on Windows, and the page draws ours. The side buttons go
// back and forward by themselves in WebView2, as in Chrome.
func (d *desktop) takeMouse() {
	d.trimMenu()
	d.app.Event.On(eventMenu, func(*application.CustomEvent) {
		application.InvokeSync(func() {
			window := handle(d.win)
			menu := w32.GetSystemMenu(window, false)
			x, y, ok := w32.GetCursorPos()
			if menu == 0 || !ok {
				return
			}
			// What cannot be done now is grey by itself only where Windows shows the menu, as for Alt Space.
			large := w32.IsZoomed(window)
			for item, can := range map[uintptr]bool{w32.SC_RESTORE: large, w32.SC_MOVE: !large, w32.SC_SIZE: !large, w32.SC_MAXIMIZE: !large} {
				state := uintptr(w32.MF_ENABLED)
				if !can {
					state = w32.MF_GRAYED
				}
				_, _, _ = enableMenuItem.Call(uintptr(menu), item, state)
			}
			w32.SetForegroundWindow(window)
			if picked := w32.TrackPopupMenuCommand(menu, w32.TPM_RIGHTBUTTON, int32(x), int32(y), window, nil); picked != 0 {
				w32.PostMessage(window, w32.WM_SYSCOMMAND, picked, 0)
			}
		})
	})
}
