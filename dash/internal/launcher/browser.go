package launcher

import (
	"html/template"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// BrowserWanted says whether `open` should open a browser: not with --no-browser, not with
// FORGE_DASH_BROWSER=off (as FORGE_UI_BROWSER=off works for forge-ui), and not where no browser can
// show (a Linux session with no display, such as SSH).
func BrowserWanted(noBrowser bool) bool {
	if noBrowser {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(os.Getenv("FORGE_DASH_BROWSER"))) {
	case "off", "0", "false", "no":
		return false
	}
	switch runtime.GOOS {
	case "darwin", "windows":
		return true
	}
	return os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "" || os.Getenv("BROWSER") != ""
}

var openPage = template.Must(template.New("open").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url={{.}}">
<title>forge dashboard</title></head>
<body><p><a href="{{.}}">Open the forge dashboard</a></p></body></html>
`))

// OpenBrowser opens link in the user's browser. The link carries the launch's token, and a command
// line can be read by every user of the machine, so the browser is given a file instead: a page in the
// state folder, readable by this user only, that sends it on to the link (as Jupyter does).
func OpenBrowser(stateDir, link string) error {
	page := filepath.Join(stateDir, "open.html")
	file, err := os.OpenFile(page, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	err = openPage.Execute(file, link)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	target := "file://" + filepath.ToSlash(page)
	if runtime.GOOS == "windows" {
		target = "file:///" + filepath.ToSlash(page)
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", target)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", target)
	default:
		if browser := firstBrowser(os.Getenv("BROWSER")); browser != "" {
			if strings.Contains(browser, "%s") {
				fields := strings.Fields(strings.ReplaceAll(browser, "%s", target))
				cmd = exec.Command(fields[0], fields[1:]...)
			} else {
				cmd = exec.Command(browser, target)
			}
		} else {
			cmd = exec.Command("xdg-open", target)
		}
	}
	proc.Detach(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	// A browser command that hangs must not hold `open`: wait a little, then leave it.
	done := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
	}
	return nil
}

// firstBrowser is the first command of $BROWSER, a list separated like PATH (Python's webbrowser reads
// it the same way).
func firstBrowser(value string) string {
	for _, entry := range filepath.SplitList(value) {
		if entry = strings.TrimSpace(entry); entry != "" {
			return entry
		}
	}
	return ""
}
