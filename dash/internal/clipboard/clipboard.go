// Package clipboard puts text on the system clipboard through the system's own tool, for the app's
// desktop window: its webview (WKWebView, WebKitGTK, WebView2) can refuse the page's clipboard, so the
// page asks the app (POST /app/clipboard) when the browser will not.
package clipboard

import (
	"context"
	"errors"
	"os/exec"
	"strings"
	"time"
)

// MaxText is the most the app puts on the clipboard at once.
const MaxText = 1 << 20

// ErrNoTool says no clipboard tool was found (Linux without wl-copy, xclip or xsel).
var ErrNoTool = errors.New("no clipboard tool found: install wl-clipboard, xclip or xsel")

// windowsCopy reads the text as UTF-8 from stdin and sets it; clip.exe would mangle anything not ASCII.
const windowsCopy = "[Console]::InputEncoding=[Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())"

// Command is the program that sets the clipboard from its stdin on this system.
func Command(goos string, getenv func(string) string, lookPath func(string) (string, error)) ([]string, error) {
	switch goos {
	case "darwin":
		return []string{"pbcopy"}, nil
	case "windows":
		return []string{"powershell", "-NoProfile", "-NonInteractive", "-Command", windowsCopy}, nil
	}
	var tries [][]string
	if getenv("WAYLAND_DISPLAY") != "" {
		tries = append(tries, []string{"wl-copy", "--type", "text/plain;charset=utf-8"})
	}
	tries = append(tries, []string{"xclip", "-selection", "clipboard", "-in"}, []string{"xsel", "--clipboard", "--input"})
	for _, argv := range tries {
		if _, err := lookPath(argv[0]); err == nil {
			return argv, nil
		}
	}
	return nil, ErrNoTool
}

// Run runs argv with text on its stdin. Its output goes nowhere: xclip and wl-copy stay behind to
// serve the clipboard, and would hold a pipe open.
func Run(argv []string, text string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Stdin = strings.NewReader(text)
	return cmd.Run()
}
