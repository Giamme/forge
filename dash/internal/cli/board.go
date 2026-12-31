package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/Giamme/forge/dash/internal/boards"
	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
)

// shotTimeout is how long shot waits for the browser to draw a frame, and fullTimeout how long the full check of a board may take.
var (
	shotTimeout = 60 * time.Second
	fullTimeout = 10 * time.Minute
)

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
	case "check":
		bare["full"], bare["system-only"], bare["strict"] = true, true, true
	case "shot":
		takes["out"] = true
		takes["scale"] = true
		takes["scheme"] = true
		takes["mode"] = true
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
		how := checking{full: flags["full"] == "true", systemOnly: flags["system-only"] == "true", strict: flags["strict"] == "true"}
		if how.systemOnly && !how.full {
			return usageError(stderr, "--system-only is for --full: the files alone do not tell what the design system does not have")
		}
		if !how.full {
			return c.checkBoards(ctx, positional, how)
		}
		ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
		defer stop()
		return c.checkBoards(ctx, positional, how)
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
	if pdf && (flags["scheme"] != "" || flags["mode"] != "") {
		return usageError(c.stderr, "--scheme and --mode are for a picture: --looks says how a PDF shows its frames")
	}
	shown, err := shownOf(flags["scheme"], flags["mode"])
	if err != nil {
		return usageError(c.stderr, "%v", err)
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
	return c.shot(ctx, boardDir(positional[0]), positional[1], flags["out"], scale, shown)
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
	Full *boards.Full `json:"full,omitempty"`
}

// checking is how boards are checked: full also as a browser draws them, systemOnly held to their design system, and strict so
// that a warning is no pass.
type checking struct{ full, systemOnly, strict bool }

func (c *extCmd) checkBoards(ctx context.Context, paths []string, how checking) int {
	code := launcher.ExitOK
	results := map[string]boardChecked{}
	for _, path := range paths {
		r, err := checkBoard(ctx, boardDir(path), how)
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		problems, warnings := r.all()
		r.OK = len(problems) == 0 && (!how.strict || len(warnings) == 0)
		if !r.OK {
			code = ExitProblems
		}
		results[path] = r
		if !c.json {
			c.tell(path, r, problems, warnings)
		}
	}
	if c.json {
		c.emit(results)
	}
	return code
}

// checkBoard is the check of the board in dir.
func checkBoard(ctx context.Context, dir string, how checking) (boardChecked, error) {
	r := boardChecked{Dir: dir, Result: boards.Check(dir)}
	if r.Board == nil {
		return r, nil
	}
	r.Name, r.Frames = r.Board.Name, len(r.Board.Frames)
	if !how.full {
		return r, nil
	}
	ctx, cancel := context.WithTimeout(ctx, fullTimeout)
	defer cancel()
	full, err := boards.CheckFull(ctx, browser.This(runtime.GOOS), dir, how.systemOnly)
	r.Full = &full
	return r, err
}

// tell says in words what the check of a board found.
func (c *extCmd) tell(path string, r boardChecked, problems, warnings []extensions.Problem) {
	switch {
	case len(problems) > 0:
		fmt.Fprintf(c.stdout, "%s: %d problem(s)\n", path, len(problems))
	case !r.OK:
		fmt.Fprintf(c.stdout, "%s: %d warning(s), and --strict lets none pass\n", path, len(warnings))
	default:
		fmt.Fprintf(c.stdout, "%s: a board the app shows (%q, %d frame(s))\n", path, r.Name, r.Frames)
	}
	for _, p := range problems {
		fmt.Fprintf(c.stdout, "  problem: %s\n", p)
	}
	for _, w := range warnings {
		fmt.Fprintf(c.stdout, "  warning: %s\n", w)
	}
	if f := r.Full; f != nil {
		fmt.Fprintf(c.stdout, "  %s drew %d page(s) of it.", f.Browser, f.Drawn)
		if f.Score != nil {
			fmt.Fprintf(c.stdout, " Its design system: %s. %s", strings.ToLower(f.Score.Word), f.Score.Text)
		}
		fmt.Fprintln(c.stdout)
	}
}

// all is what is wrong with a board and what is likely so, from its files and from how it is drawn.
func (r boardChecked) all() (problems, warnings []extensions.Problem) {
	problems, warnings = slices.Clone(r.Problems), slices.Clone(r.Warnings)
	if r.Full != nil {
		for _, f := range r.Full.Findings {
			if f.Grave {
				problems = append(problems, f.Problem(r.Board))
			} else {
				warnings = append(warnings, f.Problem(r.Board))
			}
		}
	}
	return problems, warnings
}

// shownOf reads --scheme and --mode: group=name, several with a comma between them.
func shownOf(scheme, modes string) (boards.Shown, error) {
	look := boards.Shown{Scheme: scheme, Modes: map[string]string{}}
	if scheme != "" && scheme != "light" && scheme != "dark" {
		return look, errors.New("--scheme is light or dark")
	}
	for _, one := range strings.Split(modes, ",") {
		if one = strings.TrimSpace(one); one == "" {
			continue
		}
		group, name, ok := strings.Cut(one, "=")
		if !ok || !modeWord.MatchString(group) || !modeWord.MatchString(name) {
			return look, errors.New("--mode is a group and one of its names, such as density=compact")
		}
		look.Modes[group] = name
	}
	return look, nil
}

var modeWord = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)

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

func (c *extCmd) shot(ctx context.Context, dir, frame, out string, scale float64, shown boards.Shown) int {
	picture, err := boards.ShotIn(ctx, browser.This(runtime.GOOS), dir, frame, out, scale, shown)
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
