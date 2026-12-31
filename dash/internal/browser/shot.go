package browser

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Shot is a page to render to a picture: an HTML file, or the address of one that this program serves, its viewport in CSS
// pixels, the device's pixel ratio, whether its reader prefers the dark, and the PNG to write.
type Shot struct {
	Page          string
	Address       string // in place of Page
	Dark          bool
	Width, Height int
	Scale         float64
	Out           string
}

// ErrRootSandbox is Screenshot's answer when the browser refused to run as root with its sandbox on.
// The app never turns the sandbox off.
var ErrRootSandbox = errors.New("the browser does not run as root with its sandbox on, and forge never turns the sandbox off: run it as your own user")

// Program is the browser's program to run directly: on macOS the one inside the .app.
func (c *Chromium) Program(goos string) string {
	if goos == "darwin" && strings.HasSuffix(c.Path, ".app") {
		return filepath.Join(c.Path, "Contents", "MacOS", strings.TrimSuffix(filepath.Base(c.Path), ".app"))
	}
	return c.Path
}

// Screenshot renders s.Page in c, headless, in a profile of its own that is deleted after, with no
// network (every host name resolves to nothing, so a page shows what it would show on the design
// board), and writes the picture to s.Out.
func (m Machine) Screenshot(ctx context.Context, c *Chromium, s Shot) error {
	base := ""
	if c.Snap != "" {
		// a snap reads no hidden folder and has a /tmp of its own
		base = m.snapDir(c.Snap)
		if err := os.MkdirAll(base, 0o700); err != nil {
			return err
		}
	}
	work, err := os.MkdirTemp(base, "shot-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(work)
	picture := filepath.Join(work, "shot.png")
	scale := s.Scale
	if scale <= 0 {
		scale = 1
	}
	address, hosts := fileURL(m.OS, s.Page), "--host-resolver-rules=MAP * ~NOTFOUND"
	if s.Address != "" {
		address, hosts = s.Address, onlyHere
	}
	args := []string{
		"--headless=new",
		"--disable-gpu",
		"--hide-scrollbars",
		"--mute-audio",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-extensions",
		"--disable-sync",
		"--user-data-dir=" + filepath.Join(work, "profile"),
		fmt.Sprintf("--window-size=%d,%d", s.Width, s.Height),
		"--force-device-scale-factor=" + strconv.FormatFloat(scale, 'f', -1, 64),
		schemeOf(s.Dark),
		hosts,
		// time for fonts, styles and the page's own scripts before the picture
		"--virtual-time-budget=2000",
		"--screenshot=" + picture,
		address,
	}
	cmd := exec.CommandContext(ctx, c.Program(m.OS), args...)
	cmd.WaitDelay = 2 * time.Second
	out, runErr := cmd.CombinedOutput()
	if info, err := os.Stat(picture); err != nil || info.Size() == 0 {
		text := string(out)
		if strings.Contains(text, "--no-sandbox") {
			return ErrRootSandbox
		}
		if ctx.Err() != nil {
			return fmt.Errorf("%s took too long to draw the page", c.Name)
		}
		if runErr == nil {
			runErr = errors.New("it wrote no picture")
		}
		return fmt.Errorf("%s could not draw the page: %v%s", c.Name, runErr, lastLines(text, 3))
	}
	if err := os.MkdirAll(filepath.Dir(s.Out), 0o755); err != nil {
		return err
	}
	return copyFile(picture, s.Out)
}

func lastLines(text string, n int) string {
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) == 1 && lines[0] == "" {
		return ""
	}
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return " (" + strings.Join(lines, " | ") + ")"
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp, err := os.CreateTemp(filepath.Dir(to), ".shot-*")
	if err != nil {
		return err
	}
	_, err = io.Copy(tmp, in)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), to)
	}
	if err != nil {
		os.Remove(tmp.Name())
	}
	return err
}
