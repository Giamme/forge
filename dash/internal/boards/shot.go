package boards

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/extensions"
)

// ErrNoBrowser is Shot's answer when this computer has no browser to draw with.
var ErrNoBrowser = errors.New("no Chrome, Edge, Brave or Chromium was found: shot draws a frame with the browser the app's window uses. " +
	"Install one, or name it with " + browser.ChromeVariable)

// Picture is a frame's picture as shot wrote it.
type Picture struct {
	Frame   string  `json:"frame"`
	File    string  `json:"file"`
	Width   int     `json:"width"`  // in CSS pixels, the frame's
	Height  int     `json:"height"` // in CSS pixels
	Scale   float64 `json:"scale"`
	Browser string  `json:"browser"`
}

// keepOut has git leave the pictures of a board out, whoever made the board.
func keepOut(shots string) {
	ignore := filepath.Join(shots, ".gitignore")
	if _, err := os.Stat(shots); err != nil {
		return // the picture went elsewhere
	}
	if _, err := os.Stat(ignore); errors.Is(err, os.ErrNotExist) {
		_ = os.WriteFile(ignore, []byte("*\n"), 0o644) // a convenience: the picture is there without it
	}
}

// Shot draws the frame of the board in dir to a PNG, at the frame's size, with no network, and
// returns where it went: out, else the board's .shots/<frame>.png.
func Shot(ctx context.Context, m browser.Machine, dir, frameID, out string, scale float64) (Picture, error) {
	b, err := Read(dir)
	if err != nil {
		return Picture{}, err
	}
	f, ok := b.Frame(frameID)
	if !ok {
		ids := make([]string, len(b.Frames))
		for i, f := range b.Frames {
			ids[i] = f.ID
		}
		return Picture{}, fmt.Errorf("the board has no frame %q (its frames: %v)", frameID, ids)
	}
	root, rel := b.place(dir, f.File)
	page, err := extensions.Inside(root, filepath.FromSlash(rel))
	if err != nil {
		return Picture{}, fmt.Errorf("the frame's file %s is not in the board's folder", f.File)
	}
	c, err := m.FindChromium()
	if err != nil {
		return Picture{}, fmt.Errorf("%w: shot draws a frame with the browser the app's window uses", err)
	}
	if c == nil {
		return Picture{}, ErrNoBrowser
	}
	if scale <= 0 {
		scale = 1
	}
	if out == "" {
		out = filepath.Join(dir, ShotsDir, f.ID+".png")
	}
	if out, err = filepath.Abs(out); err != nil {
		return Picture{}, err
	}
	shot := browser.Shot{Page: page, Width: f.Width, Height: f.Height, Scale: scale, Out: out}
	if err := m.Screenshot(ctx, c, shot); err != nil {
		return Picture{}, err
	}
	keepOut(filepath.Join(dir, ShotsDir))
	return Picture{Frame: f.ID, File: out, Width: f.Width, Height: f.Height, Scale: scale, Browser: c.Name}, nil
}
