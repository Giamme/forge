package cli

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/boards"
	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/launcher"
)

// shotTimeout is how long shot waits for the browser to draw a frame.
var shotTimeout = 60 * time.Second

// board is `forge dash board <verb>`: write, check and picture a design board, a folder of frames in
// the repository (X21 of the extensions plan). Every verb takes --json. None needs the app running.
func board(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageError(stderr, "board needs new, check, shot or schema")
	}
	verb := args[0]
	takes := map[string]bool{}
	switch verb {
	case "new":
		takes["in"] = true
	case "shot":
		takes["out"] = true
		takes["scale"] = true
	}
	flags, positional, err := options(args[1:], takes, map[string]bool{"json": true})
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	c := &extCmd{stdout: stdout, stderr: stderr, json: flags["json"] == "true"}
	switch verb {
	case "schema":
		if len(positional) != 0 {
			return usageError(stderr, "board schema takes no argument")
		}
		_, _ = stdout.Write(boards.SchemaText())
		return launcher.ExitOK
	case "new":
		if len(positional) != 1 {
			return usageError(stderr, "board new takes one name")
		}
		in := flags["in"]
		if in == "" {
			in = filepath.FromSlash(boards.DefaultFolder)
		}
		return c.newBoard(positional[0], in)
	case "check":
		if len(positional) == 0 {
			return usageError(stderr, "board check needs a board's folder")
		}
		return c.checkBoards(positional)
	case "shot":
		if len(positional) != 2 {
			return usageError(stderr, "board shot takes a board's folder and a frame's id")
		}
		scale := 1.0
		if s := flags["scale"]; s != "" {
			if scale, err = strconv.ParseFloat(s, 64); err != nil || scale < 0.5 || scale > 4 {
				return usageError(stderr, "--scale is a number from 0.5 to 4")
			}
		}
		ctx, stop := signal.NotifyContext(ctx, os.Interrupt)
		defer stop()
		ctx, cancel := context.WithTimeout(ctx, shotTimeout)
		defer cancel()
		return c.shot(ctx, boardDir(positional[0]), positional[1], flags["out"], scale)
	}
	return usageError(stderr, "unknown board command: %s", verb)
}

// boardDir takes a board's folder or its board.json.
func boardDir(path string) string {
	abs, err := filepath.Abs(path)
	if err != nil {
		return path
	}
	if filepath.Base(abs) == boards.BoardName {
		if info, err := os.Stat(abs); err == nil && !info.IsDir() {
			return filepath.Dir(abs)
		}
	}
	return abs
}

func (c *extCmd) newBoard(name, in string) int {
	dir, files, err := boards.New(in, name)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(map[string]any{"dir": dir, "files": files})
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Wrote %s: %s.\n", dir, strings.Join(files, ", "))
	fmt.Fprintf(c.stdout, "Next: draw the frames, then forge dash board check %s, and forge dash board shot %s home to see one.\n", dir, dir)
	return launcher.ExitOK
}

// boardChecked is one board's check, as check --json gives it.
type boardChecked struct {
	OK     bool   `json:"ok"`
	Dir    string `json:"dir"`
	Name   string `json:"name,omitempty"`
	Frames int    `json:"frames"`
	boards.Result
}

func (c *extCmd) checkBoards(paths []string) int {
	code := launcher.ExitOK
	results := map[string]boardChecked{}
	for _, path := range paths {
		dir := boardDir(path)
		r := boardChecked{Dir: dir, Result: boards.Check(dir)}
		r.OK = r.Result.OK()
		if r.Board != nil {
			r.Name, r.Frames = r.Board.Name, len(r.Board.Frames)
		}
		if !r.OK {
			code = ExitProblems
		}
		results[path] = r
		if c.json {
			continue
		}
		if r.OK {
			fmt.Fprintf(c.stdout, "%s: a board the app shows (%q, %d frame(s))\n", path, r.Name, r.Frames)
		} else {
			fmt.Fprintf(c.stdout, "%s: %d problem(s)\n", path, len(r.Problems))
		}
		for _, p := range r.Problems {
			fmt.Fprintf(c.stdout, "  problem: %s\n", p)
		}
		for _, w := range r.Warnings {
			fmt.Fprintf(c.stdout, "  warning: %s\n", w)
		}
	}
	if c.json {
		c.emit(results)
	}
	return code
}

func (c *extCmd) shot(ctx context.Context, dir, frame, out string, scale float64) int {
	picture, err := boards.Shot(ctx, browser.This(runtime.GOOS), dir, frame, out, scale)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(picture)
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Wrote %s: the frame %q at %d x %d, drawn by %s.\n", picture.File, picture.Frame, picture.Width, picture.Height, picture.Browser)
	return launcher.ExitOK
}
