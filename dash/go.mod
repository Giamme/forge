module github.com/Giamme/forge/dash

go 1.26.0

// The front end's npm packages are not Go code, and a few ship .go files: keep ./... out of them.
ignore ./web/node_modules

require (
	github.com/coder/websocket v1.8.16
	github.com/creack/pty v1.1.24
	golang.org/x/sys v0.51.0
)
