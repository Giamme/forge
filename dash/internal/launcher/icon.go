package launcher

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/browser"
)

// Forge among the programs of the computer, where it opens by its icon with no terminal: Forge.app in Applications on a Mac, a
// shortcut in the Start menu on Windows, an entry that a Linux desktop lists. The app's window knows how each system wants it
// (dash/window/programs.go) and does it; here it is asked to, by `forge dash icon` and by whoever installs the app, and where it
// is, by Settings.

// iconRecord is in the state folder once the app has had its icon. Who takes the icon away does not find it back after the next
// `forge dash install`, which adds it with --once.
const iconRecord = "icon.json"

// iconWait is long: on a Mac the window is copied and signed, and a virus scanner may read all of it first.
const iconWait = time.Minute

// Why a computer has nothing to open by an icon.
var (
	errNoWindow  = errors.New("the app’s own window is not installed: `forge dash install` fetches it")
	errNoDesktop = errors.New("there is no desktop here to have an icon on (neither DISPLAY nor WAYLAND_DISPLAY is set)")
)

func noneCanBe(err error) bool { return errors.Is(err, errNoWindow) || errors.Is(err, errNoDesktop) }

// Icon says where the app's icon is.
type Icon struct {
	At   string `json:"at"` // the bundle, the shortcut or the entry; empty when it is nowhere
	OS   string `json:"os"`
	None string `json:"none,omitempty"` // why there can be none here
}

// Place is where people look for a program on this system.
func (i Icon) Place() string {
	switch i.OS {
	case "darwin":
		return "in Applications"
	case "windows":
		return "in the Start menu"
	}
	return "among the desktop’s programs"
}

// FindIcon asks where the app's icon is.
func FindIcon(ctx context.Context, o Options) (Icon, error) {
	icon, err := o.icon(ctx, "where")
	if noneCanBe(err) {
		return Icon{OS: icon.OS, None: err.Error()}, nil
	}
	return icon, err
}

// icon has the window do what with the icon: add it, remove it, or say where it is.
func (o *Options) icon(ctx context.Context, what string) (Icon, error) {
	machine := browser.This(runtime.GOOS)
	if o.Machine != nil {
		machine = *o.Machine
	}
	answer := Icon{OS: machine.OS}
	program, err := machine.FindWindow(o.Self)
	if err != nil {
		return answer, err
	}
	if program == "" {
		if machine.OS == "linux" && machine.Getenv("DISPLAY") == "" && machine.Getenv("WAYLAND_DISPLAY") == "" {
			return answer, errNoDesktop
		}
		return answer, errNoWindow
	}
	ctx, cancel := context.WithTimeout(ctx, iconWait)
	defer cancel()
	cmd := exec.CommandContext(ctx, program, "--state", o.StateDir, "--icon", what)
	cmd.Env = append(os.Environ(), o.windowEnv()...)
	said := &strings.Builder{}
	cmd.Stderr = said
	out, err := cmd.Output()
	if err == nil {
		err = json.Unmarshal(out, &answer)
	}
	if err != nil {
		if why := strings.TrimPrefix(strings.TrimSpace(said.String()), "forge-dash-window: "); why != "" {
			err = errors.New(why)
		}
		return answer, err
	}
	return answer, nil
}

// PutIcon adds the app's icon, or takes it away again (o.Remove), and says so. With o.Once it adds it the first time only, later
// brings the one that is there up to date, and says nothing where there can be none.
func PutIcon(o Options) int {
	ctx, record := context.Background(), filepath.Join(o.StateDir, iconRecord)
	if o.Once && exists(record) {
		if icon, err := FindIcon(ctx, o); err == nil && icon.At != "" {
			_, _ = o.icon(ctx, "add") // else the next window does it
		}
		return ExitOK
	}
	what := "add"
	if o.Remove {
		what = "remove"
	}
	icon, err := o.icon(ctx, what)
	if o.Once && noneCanBe(err) {
		return ExitOK
	}
	if err != nil {
		o.say("error: %v", err)
		return ExitState
	}
	if !o.Remove {
		if err := os.WriteFile(record, []byte(fmt.Sprintf("{\"added\":%q}\n", time.Now().UTC().Format(time.RFC3339))), 0o600); err != nil {
			o.say("error: %v", err)
			return ExitState
		}
	}
	switch {
	case o.JSON:
		_ = json.NewEncoder(o.Stdout).Encode(icon)
	case o.Remove:
		fmt.Fprintf(o.Stdout, "Forge is not %s any more. `forge dash open` opens it.\n", icon.Place())
	default:
		fmt.Fprintf(o.Stdout, "Forge is %s now, and opens by its icon: %s\n", icon.Place(), icon.At)
	}
	return ExitOK
}
