package boards

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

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

// page is a frame of the board in dir, and where its page is.
func (b *Board) page(dir, frameID string) (Frame, string, error) {
	f, ok := b.Frame(frameID)
	if !ok {
		ids := make([]string, len(b.Frames))
		for i, f := range b.Frames {
			ids[i] = f.ID
		}
		return f, "", fmt.Errorf("the board has no frame %q (its frames: %v)", frameID, ids)
	}
	root, rel := b.place(dir, f.File)
	page, err := extensions.Inside(root, filepath.FromSlash(rel))
	if err != nil {
		return f, "", fmt.Errorf("the frame's file %s is not in the board's folder", f.File)
	}
	return f, page, nil
}

// drawer is the browser that draws a board's frames.
func drawer(m browser.Machine) (*browser.Chromium, error) {
	c, err := m.FindChromium()
	if err != nil {
		return nil, fmt.Errorf("%w: shot draws a frame with the browser the app's window uses", err)
	}
	if c == nil {
		return nil, ErrNoBrowser
	}
	return c, nil
}

// Paper is a PDF as shot wrote it.
type Paper struct {
	Frames  []string `json:"frames"` // a sheet for each, in this order
	File    string   `json:"file"`
	Browser string   `json:"browser"`
}

// PDF prints frames of the board in dir into one PDF, a sheet of its size for each: those of frameIDs in their order,
// or all of them, a component's page aside. looks says how to show some of them, by their ids; of the others what their modes
// say of the dark holds. It returns where it went: out, else the board's .shots/<board or frame>.pdf.
func PDF(ctx context.Context, m browser.Machine, dir string, frameIDs []string, looks map[string]Look, out string) (Paper, error) {
	b, err := Read(dir)
	if err != nil {
		return Paper{}, err
	}
	if len(frameIDs) == 0 {
		for _, f := range b.Frames {
			if !strings.HasPrefix(f.File, "components/") {
				frameIDs = append(frameIDs, f.ID)
			}
		}
	}
	if len(frameIDs) == 0 {
		return Paper{}, errors.New("the board has no frame to print")
	}
	c, err := drawer(m)
	if err != nil {
		return Paper{}, err
	}
	work, err := os.MkdirTemp("", "forge-looks-")
	if err != nil {
		return Paper{}, err
	}
	defer os.RemoveAll(work)
	sheets := make([]browser.Sheet, len(frameIDs))
	for i, id := range frameIDs {
		f, page, err := b.page(dir, id)
		if err != nil {
			return Paper{}, err
		}
		look, said := looks[id]
		if !said {
			look.Dark = f.Modes["scheme"] == "dark"
		}
		if !look.plain() {
			// Each has a copy of its own: two frames may show one page in two looks.
			to, err := b.dressed(dir, filepath.Join(work, strconv.Itoa(i)), look.Dark)
			if err != nil {
				return Paper{}, err
			}
			root, rel := b.place(to, f.File)
			page = filepath.Join(root, filepath.FromSlash(rel))
			if err := wear(page, look); err != nil {
				return Paper{}, err
			}
		}
		sheets[i] = browser.Sheet{Page: page, Width: f.Width, Height: f.Height}
	}
	if out == "" {
		name := filepath.Base(dir)
		if len(frameIDs) == 1 {
			name = frameIDs[0]
		}
		out = filepath.Join(dir, ShotsDir, name+".pdf")
	}
	if out, err = filepath.Abs(out); err != nil {
		return Paper{}, err
	}
	if err := m.PDF(ctx, c, sheets, out); err != nil {
		return Paper{}, err
	}
	keepOut(filepath.Join(dir, ShotsDir))
	return Paper{Frames: frameIDs, File: out, Browser: c.Name}, nil
}

// Shot draws the frame of the board in dir to a PNG, at the frame's size, with no network, and
// returns where it went: out, else the board's .shots/<frame>.png.
func Shot(ctx context.Context, m browser.Machine, dir, frameID, out string, scale float64) (Picture, error) {
	b, err := Read(dir)
	if err != nil {
		return Picture{}, err
	}
	f, page, err := b.page(dir, frameID)
	if err != nil {
		return Picture{}, err
	}
	c, err := drawer(m)
	if err != nil {
		return Picture{}, err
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
