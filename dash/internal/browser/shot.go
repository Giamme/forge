package browser

import (
	"context"
	"errors"
	"fmt"
	"html"
	"image"
	"image/draw"
	"image/png"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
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

// unseen is what every browser is told that works without a window in a profile deleted after. Such a profile has no password to
// keep, so it asks no store of them for a key: where that does not answer (a Mac's keychain that is locked, or that is not in the
// home folder), the browser waits for it.
var unseen = []string{
	"--headless=new",
	"--disable-gpu",
	"--mute-audio",
	"--no-first-run",
	"--no-default-browser-check",
	"--disable-extensions",
	"--disable-sync",
	"--use-mock-keychain",
	"--password-store=basic",
}

// Program is the browser's program to run directly: on macOS the one inside the .app.
func (c *Chromium) Program(goos string) string {
	if goos == "darwin" && strings.HasSuffix(c.Path, ".app") {
		return filepath.Join(c.Path, "Contents", "MacOS", strings.TrimSuffix(filepath.Base(c.Path), ".app"))
	}
	return c.Path
}

// Chromium makes no window narrower or lower than this: a page for a phone was laid out 500 pixels wide, and the picture
// was the left of it.
const narrowest, lowest = 500, 300

// Screenshot renders s.Page in c and writes the picture to s.Out. A page that is smaller than a window can be stands in a frame of
// its size there, and the picture is that frame.
func (m Machine) Screenshot(ctx context.Context, c *Chromium, s Shot) error {
	scale := s.Scale
	if scale <= 0 {
		scale = 1
	}
	width, height := max(s.Width, narrowest), max(s.Height, lowest)
	isFramed := width != s.Width || height != s.Height
	err := m.headless(ctx, c, s.Out, "shot.png", func(work string) (string, []string, error) {
		page := s.Page
		if s.Address != "" {
			page = s.Address
		}
		more := []string{
			fmt.Sprintf("--window-size=%d,%d", width, height),
			"--force-device-scale-factor=" + strconv.FormatFloat(scale, 'f', -1, 64),
			schemeOf(s.Dark),
		}
		if !isFramed {
			return page, more, nil
		}
		address, hosts := m.reached(page)
		framed := filepath.Join(work, "framed.html")
		text := fmt.Sprintf("<!doctype html>\n<meta charset=\"utf-8\">\n<body style=\"margin: 0; overflow: hidden\"><iframe width=\"%d\" height=\"%d\" style=\"display: block; border: 0\" src=\"%s\"></iframe>\n",
			s.Width, s.Height, html.EscapeString(address))
		// What is said last of the hosts counts: those that the page itself may ask.
		return framed, append(more, hosts), os.WriteFile(framed, []byte(text), 0o600)
	})
	if err != nil || !isFramed {
		return err
	}
	return cropped(s.Out, int(math.Round(float64(s.Width)*scale)), int(math.Round(float64(s.Height)*scale)))
}

// cropped leaves the first width by height pixels of a PNG, and nothing to do where it has no more than that.
func cropped(path string, width, height int) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	whole, err := png.Decode(file)
	file.Close()
	if err != nil {
		return fmt.Errorf("the picture does not read: %w", err)
	}
	part := image.Rect(0, 0, width, height).Intersect(whole.Bounds())
	if part == whole.Bounds() {
		return nil
	}
	cut := image.NewNRGBA(part)
	draw.Draw(cut, part, whole, part.Min, draw.Src)
	tmp, err := os.CreateTemp(filepath.Dir(path), ".shot-*")
	if err != nil {
		return err
	}
	err = png.Encode(tmp, cut)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	if err != nil {
		os.Remove(tmp.Name())
	}
	return err
}

// Sheet is a page of a PDF: an HTML file and its size in CSS pixels.
type Sheet struct {
	Page          string
	Width, Height int
}

// PDF prints pages into one file, a sheet of its size for each, with their words as words.
func (m Machine) PDF(ctx context.Context, c *Chromium, sheets []Sheet, out string) error {
	return m.headless(ctx, c, out, "sheets.pdf", func(work string) (string, []string, error) {
		page := filepath.Join(work, "sheets.html")
		return page, []string{"--no-pdf-header-footer"}, os.WriteFile(page, []byte(m.sheetsPage(sheets)), 0o600)
	})
}

// sheetsPage is a page that shows others one under another, each on a sheet of paper of its size.
func (m Machine) sheetsPage(sheets []Sheet) string {
	var css, body strings.Builder
	for i, s := range sheets {
		fmt.Fprintf(&css, "@page s%d { size: %dpx %dpx; margin: 0 }\n", i, s.Width, s.Height)
		fmt.Fprintf(&body, "<div style=\"page: s%d\"><iframe width=\"%d\" height=\"%d\" src=\"%s\"></iframe></div>\n", i, s.Width, s.Height, html.EscapeString(fileURL(m.OS, s.Page)))
	}
	return "<!doctype html>\n<meta charset=\"utf-8\">\n<style>\n" + css.String() +
		"body { margin: 0 }\ndiv { break-after: page; overflow: hidden }\ndiv:last-child { break-after: auto }\niframe { display: block; border: 0 }\n</style>\n" + body.String()
}

// reached is where a page is asked for, and the hosts that count: one at an address, forge's own, is asked for there and nowhere
// else, and for a file there are none.
func (m Machine) reached(page string) (address, hosts string) {
	if strings.HasPrefix(page, "http://127.0.0.1:") {
		return page, onlyHere
	}
	return fileURL(m.OS, page), "--host-resolver-rules=MAP * ~NOTFOUND"
}

// headless has c write a file of that name for a page, in a profile of its own that is deleted after, with no
// network (every host name resolves to nothing, so a page shows what it would show on the design board), and
// moves it to out. ask gives the page and what is said for it, in the folder that c works in.
func (m Machine) headless(ctx context.Context, c *Chromium, to, name string, ask func(work string) (string, []string, error)) error {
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
	defer removeSoon(work)
	written := filepath.Join(work, name)
	page, more, err := ask(work)
	if err != nil {
		return err
	}
	how := "--screenshot="
	if strings.HasSuffix(name, ".pdf") {
		how = "--print-to-pdf="
	}
	address, hosts := m.reached(page)
	args := append(slices.Clone(unseen),
		"--hide-scrollbars",
		"--user-data-dir="+filepath.Join(work, "profile"),
		hosts,
		// time for fonts, styles and the page's own scripts before the picture
		"--virtual-time-budget=2000",
		how+written,
	)
	// It says so once the file is there. What is left for it is to put its profile away, which is deleted: on a busy computer
	// that alone can take it ten seconds.
	done := make(chan struct{})
	said := &heard{words: "written to file", on: func() { close(done) }}
	_, runErr := c.attend(ctx, exec.Command(c.Program(m.OS), append(append(args, more...), address)...), said, done, 300*time.Millisecond)
	if info, err := os.Stat(written); err != nil || info.Size() == 0 {
		text := said.String()
		if strings.Contains(text, "--no-sandbox") {
			return ErrRootSandbox
		}
		if ctx.Err() != nil {
			return fmt.Errorf("%s took too long to draw the page", c.Name)
		}
		if runErr == nil {
			runErr = errors.New("it wrote nothing")
		}
		return fmt.Errorf("%s could not draw the page: %v%s", c.Name, runErr, lastLines(text, 3))
	}
	if err := os.MkdirAll(filepath.Dir(to), 0o755); err != nil {
		return err
	}
	return copyFile(written, to)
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
