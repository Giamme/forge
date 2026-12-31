package browser

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// onlyHere has every name of a host lead nowhere but this computer's own address, for a page that this program serves.
const onlyHere = "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"

// schemeOf is how a page is told that its reader prefers the light or the dark: without it a page has what this computer is
// set to.
func schemeOf(dark bool) string {
	if dark {
		return "--blink-settings=preferredColorScheme=0"
	}
	return "--blink-settings=preferredColorScheme=1"
}

// Visit opens the page at address, one that this program serves on 127.0.0.1, in c, without a window and in a profile of its
// own that is deleted after. It reaches no other host. It leaves the page open until done is closed, and then ends the
// browser and all that it started: nil, or why the browser ended before that.
func (m Machine) Visit(ctx context.Context, c *Chromium, address string, done <-chan struct{}) error {
	base := ""
	if c.Snap != "" {
		base = m.snapDir(c.Snap)
		if err := os.MkdirAll(base, 0o700); err != nil {
			return err
		}
	}
	work, err := os.MkdirTemp(base, "visit-")
	if err != nil {
		return err
	}
	defer removeSoon(work)
	cmd := exec.Command(c.Program(m.OS), append(slices.Clone(unseen),
		// a page that nobody sees goes on at its full speed
		"--disable-background-timer-throttling",
		"--disable-renderer-backgrounding",
		"--user-data-dir="+filepath.Join(work, "profile"),
		"--window-size=1600,1200",
		"--force-device-scale-factor=1",
		schemeOf(false),
		onlyHere,
		address,
	)...)
	said := &heard{}
	isEarly, runErr := c.attend(ctx, cmd, said, done, 3*time.Second)
	if !isEarly {
		return runErr
	}
	text := said.String()
	if strings.Contains(text, "--no-sandbox") {
		return ErrRootSandbox
	}
	if runErr == nil {
		runErr = errors.New("it ended before the page was done")
	}
	return fmt.Errorf("%s could not show the page: %v%s", c.Name, runErr, lastLines(text, 3))
}

// attend starts cmd, c without a window, and hears what it says. Once done is closed, or ctx is over, it ends the browser and all
// that it started, by force after grace. isEarly says that the browser ended by itself before that, and err how, or what else
// went wrong.
func (c *Chromium) attend(ctx context.Context, cmd *exec.Cmd, said *heard, done <-chan struct{}, grace time.Duration) (isEarly bool, err error) {
	cmd.Stdout, cmd.Stderr = said, said
	cmd.WaitDelay = 2 * time.Second
	proc.Group(cmd)
	if err := proc.Start(cmd); err != nil {
		return false, fmt.Errorf("%s does not start: %w", c.Name, err)
	}
	var runErr error
	ended := make(chan struct{})
	go func() {
		runErr = proc.Wait(cmd)
		close(ended)
	}()
	select {
	case <-done:
		proc.Stop(cmd, ended, grace)
		return false, nil
	case <-ctx.Done():
		proc.Stop(cmd, ended, grace)
		return false, ctx.Err()
	case <-ended:
	}
	select {
	case <-done: // it had done all, and ended by itself
		return false, nil
	default:
		return true, runErr
	}
}

// heard is what a browser says. on is called once it has said words.
type heard struct {
	mu    sync.Mutex
	text  bytes.Buffer
	words string
	on    func()
}

func (h *heard) Write(p []byte) (int, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	n, err := h.text.Write(p)
	if h.on != nil && bytes.Contains(h.text.Bytes(), []byte(h.words)) {
		h.on()
		h.on = nil
	}
	return n, err
}

func (h *heard) String() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.text.String()
}

// removeSoon deletes the folder of a browser that has just ended: a helper of it may still write a file there.
func removeSoon(dir string) {
	for range 20 {
		if os.RemoveAll(dir) == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}
