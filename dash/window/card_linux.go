package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
)

// WebKitGTK has the graphics card draw a page, or leaves it to the processor. The second is many times slower: it has no layers, so
// that whatever changes has the whole window drawn anew, and a picture of WebGL is fetched from where it was drawn each time.
//
// Wails asks for the second on a computer with an Nvidia card (init in its application_linux_purego.go). The finished picture went to
// the window in a buffer that Nvidia's driver did not hand over, and the window stayed empty or ended. But only the handing over has to
// do without the card: WebKit can have it draw, and give the picture to the window through the computer's memory. Debian's and Ubuntu's
// WebKit does so by itself on such a computer, and here the window asks for it.
const (
	noBuffers = "WEBKIT_DISABLE_DMABUF_RENDERER"   // no such buffers, and WebKit then leaves the card out altogether
	byMemory  = "WEBKIT_DMABUF_RENDERER_FORCE_SHM" // no such buffers, and the card draws
	noCard    = "WEBKIT_DISABLE_COMPOSITING_MODE"  // the processor draws: how a person says so
)

// cardFile keeps what the card did not work with (cardSetup), so that the window leaves it out from its start until that is another.
const cardFile = "window-card.json"

type cardNote struct {
	Failed string `json:"failed"`
}

// drawnByCard are the settings that have the card draw where Wails, or the person, asked for a page without those buffers. There are
// none where nobody did, and where the person wants the processor to draw.
func drawnByCard(getenv func(string) string) map[string]string {
	if off(getenv(noBuffers)) || !off(getenv(noCard)) {
		return nil
	}
	return map[string]string{noBuffers: "0", byMemory: cmp.Or(getenv(byMemory), "1")}
}

func off(setting string) bool { return setting == "" || setting == "0" }

// useCard has the card draw the page, and says whether it changed something for that. To be called before the window has a webview:
// WebKit reads its settings once.
func useCard(stateDir string, stderr io.Writer) bool {
	settings := drawnByCard(os.Getenv)
	if settings == nil {
		return false
	}
	setup := cardSetup()
	if readCardNote(stateDir).Failed == setup {
		fmt.Fprintf(stderr, "forge-dash-window: the processor draws the page: the graphics card did not with %s\n", setup)
		return false
	}
	for name, value := range settings {
		if err := os.Setenv(name, value); err != nil {
			return false
		}
	}
	fmt.Fprintf(stderr, "forge-dash-window: the graphics card draws the page, with %s\n", setup)
	return true
}

// cardSetup is what it depends on whether the card draws a page: Nvidia's driver and WebKit, by their versions.
func cardSetup() string {
	driver, _ := os.ReadFile("/sys/module/nvidia/version")
	var major, minor, micro func() uint32
	webkit := "WebKit"
	if fromWebKit(map[any]string{&major: "webkit_get_major_version", &minor: "webkit_get_minor_version", &micro: "webkit_get_micro_version"}) {
		webkit = fmt.Sprintf("WebKit %d.%d.%d", major(), minor(), micro())
	}
	if version := strings.TrimSpace(string(driver)); version != "" {
		return "Nvidia's driver " + version + " and " + webkit
	}
	return webkit
}

func readCardNote(stateDir string) (note cardNote) {
	if data, err := os.ReadFile(filepath.Join(stateDir, cardFile)); err == nil {
		_ = json.Unmarshal(data, &note)
	}
	return note
}

// cardFails is asked when the page's process has ended by itself. Where the card was brought in by this window and the app's page has
// not been there once, the card is why: the second time the window opens anew with the processor drawing, and remembers it.
func (d *desktop) cardFails() bool {
	if !d.byCard || d.was.Load() || d.fell.Add(1) < 2 {
		return false
	}
	setup := cardSetup()
	fmt.Fprintf(d.stderr, "forge-dash-window: the graphics card does not draw the page with %s: opening again without it\n", setup)
	if err := writeJSON(filepath.Join(d.o.stateDir, cardFile), cardNote{Failed: setup}); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: %v\n", err)
		return false // it would go round and round
	}
	if err := d.startOver(); err != nil {
		fmt.Fprintf(d.stderr, "forge-dash-window: %v\n", err)
		return false
	}
	return true
}

// startOver goes on as this program from its start, in the same process, so that whoever waits for the window still does. It answers
// only when that does not work.
func (d *desktop) startOver() error {
	program, err := os.Executable()
	if err != nil {
		return err
	}
	in, out, err := os.Pipe()
	if err != nil {
		return err
	}
	if link := d.current(); link != nil {
		_, err = io.WriteString(out, link.String()+"\n") // a pipe takes that much before anybody reads
	}
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = syscall.Dup3(int(in.Fd()), 0, 0)
	}
	if err != nil {
		return err
	}
	d.stopListening()
	return syscall.Exec(program, os.Args, withSetting(givenEnv(), noBuffers, "1"))
}

// givenEnv is the environment for what the window starts: those two settings as this program was given them, and not as it, and Wails,
// have set them for its own webview. What it starts is the app, and the app's terminals have programs in them that bring a webview too.
func givenEnv() []string {
	ours := func(set string) bool {
		name, _, _ := strings.Cut(set, "=")
		return name == noBuffers || name == byMemory
	}
	env := slices.DeleteFunc(os.Environ(), ours)
	given, _ := os.ReadFile("/proc/self/environ")
	for set := range strings.SplitSeq(string(given), "\x00") {
		if ours(set) {
			env = append(env, set)
		}
	}
	return env
}

// withSetting is env with name set to value, and to nothing else: of two C takes the first.
func withSetting(env []string, name, value string) []string {
	return append(slices.DeleteFunc(env, func(set string) bool { return strings.HasPrefix(set, name+"=") }), name+"="+value)
}
