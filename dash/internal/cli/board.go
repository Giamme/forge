package cli

import (
	"context"
	"encoding/json"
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

// board is `forge dash board <verb>`: write, check and picture a design board, a folder of pages in
// the repository. Every verb takes --json. None needs the app running.
func board(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageError(stderr, "board needs new, check, shot or schema")
	}
	verb := args[0]
	takes, bare := map[string]bool{}, map[string]bool{"json": true}
	switch verb {
	case "new":
		takes["in"] = true
		bare["system"] = true
	case "shot":
		takes["out"] = true
		takes["scale"] = true
		takes["frames"] = true
		takes["looks"] = true
		bare["pdf"] = true
	}
	flags, positional, err := options(args[1:], takes, bare)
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
		if flags["system"] == "true" {
			if len(positional) > 1 {
				return usageError(stderr, "board new --system takes one name at most")
			}
			name := "Design system"
			if len(positional) == 1 {
				name = positional[0]
			}
			dir := flags["in"]
			if dir == "" {
				dir = filepath.FromSlash(boards.SystemFolder)
			}
			return c.newSystem(dir, name)
		}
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
		return c.boardShot(ctx, positional, flags)
	}
	return usageError(stderr, "unknown board command: %s", verb)
}

// boardShot draws one frame of a board, or prints several with --pdf.
func (c *extCmd) boardShot(ctx context.Context, positional []string, flags map[string]string) int {
	pdf := flags["pdf"] == "true"
	switch {
	case !pdf && len(positional) != 2:
		return usageError(c.stderr, "board shot takes a board's folder and a frame's id")
	case pdf && len(positional) == 0:
		return usageError(c.stderr, "board shot --pdf takes a board's folder, and the ids of its frames or none for all")
	case !pdf && (flags["frames"] != "" || flags["looks"] != ""):
		return usageError(c.stderr, "--frames and --looks are for --pdf: a picture is of one frame")
	case pdf && flags["scale"] != "":
		return usageError(c.stderr, "a PDF has no --scale: it is as large as its frames, and sharp at any size")
	}
	scale := 1.0
	if s := flags["scale"]; s != "" {
		var err error
		if scale, err = strconv.ParseFloat(s, 64); err != nil || scale < 0.5 || scale > 4 {
			return usageError(c.stderr, "--scale is a number from 0.5 to 4")
		}
	}
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, shotTimeout)
	defer cancel()
	if pdf {
		frames := positional[1:]
		if flags["frames"] != "" {
			frames = append(frames, strings.Split(flags["frames"], ",")...)
		}
		looks := map[string]boards.Look{}
		if said := flags["looks"]; said != "" {
			if err := json.Unmarshal([]byte(said), &looks); err != nil {
				return usageError(c.stderr, "--looks is JSON, {\"<frame>\": {\"dark\": true, \"wears\": [{\"name\": \"class\", \"value\": \"dark\"}]}}: %v", err)
			}
		}
		return c.pdf(ctx, boardDir(positional[0]), frames, looks, flags["out"])
	}
	return c.shot(ctx, boardDir(positional[0]), positional[1], flags["out"], scale)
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

func (c *extCmd) newSystem(in, name string) int {
	dir, files, err := boards.NewSystem(in, name)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(map[string]any{"dir": dir, "files": files})
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Wrote %s: %s.\n", dir, strings.Join(files, ", "))
	fmt.Fprintf(c.stdout, "Next: say the tokens, write the components, then forge dash board check %s. The boards that you make from now on use it.\n", dir)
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

// pdf prints frames into one file; "-" gives the file itself on the standard output and leaves none.
func (c *extCmd) pdf(ctx context.Context, dir string, frames []string, looks map[string]boards.Look, out string) int {
	gives := out == "-"
	if gives {
		work, err := os.MkdirTemp("", "forge-pdf-")
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		defer os.RemoveAll(work)
		out = filepath.Join(work, "board.pdf")
	}
	paper, err := boards.PDF(ctx, browser.This(runtime.GOOS), dir, frames, looks, out)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if gives {
		data, err := os.ReadFile(out)
		if err == nil {
			_, err = c.stdout.Write(data)
		}
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		return launcher.ExitOK
	}
	if c.json {
		c.emit(paper)
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Wrote %s: %s, a sheet for each, printed by %s.\n", paper.File, strings.Join(paper.Frames, ", "), paper.Browser)
	return launcher.ExitOK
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
