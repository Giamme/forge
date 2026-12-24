// The app's own window: a module of its own, so forge-dash carries no webview (see main.go).
module github.com/Giamme/forge/dash/window

// The first Go whose linker takes -macsdk (MAC_SDK in dash/Makefile).
go 1.27.0

require (
	github.com/ebitengine/purego v0.11.1
	github.com/godbus/dbus/v5 v5.2.2
	github.com/wailsapp/wails/v3 v3.1.0
)

require (
	git.sr.ht/~jackmordaunt/go-toast/v2 v2.0.3 // indirect
	github.com/coder/websocket v1.8.14 // indirect
	github.com/go-ole/go-ole v1.3.0 // indirect
	golang.org/x/sys v0.51.0 // indirect
	golang.org/x/term v0.46.0 // indirect
)
