package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
)

// wentOn says whether the program went on from its bundle a moment ago.
func wentOn() bool {
	defer os.Unsetenv(bundledVariable) // it is for this one, and not for what the window starts
	return os.Getenv(bundledVariable) != ""
}

// makeKnown puts the bundle on the system's list of programs (Launch Services), by which it looks up who notifies. It does so
// by itself for a program that is opened by its icon. For this one, which takes the place of another in a terminal, it did not
// (macOS 15 to 27), and refused each notification at once: the person never saw the question whether Forge may.
func makeKnown(app string) {
	services, err := purego.Dlopen("/System/Library/Frameworks/CoreServices.framework/CoreServices", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return
	}
	at, err := purego.Dlsym(services, "LSRegisterURL")
	if err != nil {
		return
	}
	var register func(url objc.ID, anew bool) int32
	purego.RegisterFunc(&register, at)
	register(send(class("NSURL"), "fileURLWithPath:isDirectory:", nsString(app), true), true)
}

// goOn goes on as the program run, with the same arguments, the same input and the same process, so that whoever waits for the
// window still does. It answers only when that does not work.
func goOn(run string) error {
	if app, ok := bundleOf(run); ok {
		makeKnown(app)
	}
	return syscall.Exec(run, append([]string{run}, os.Args[1:]...), append(os.Environ(), bundledVariable+"=1"))
}

// goOnAsApp goes on from the bundle. When that does not work the window opens as it is, under the name of its file.
func goOnAsApp(stateDir string, s starter, stderr io.Writer) {
	program, err := os.Executable()
	if err != nil || wentOn() {
		return
	}
	if _, ok := bundleOf(program); ok {
		return
	}
	s.Window = program
	run, err := writeBundle(stateDir, s)
	if err == nil {
		err = goOn(run)
	}
	fmt.Fprintf(stderr, "forge-dash-window: the window goes without a bundle: %v\n", err)
}

// goOnAsNew goes on as the window that an update brought, when the bundle still has a copy of the one before.
func goOnAsNew(stateDir string, s starter, stderr io.Writer) {
	self, err := os.Executable()
	if err != nil || wentOn() {
		return
	}
	before, err := os.Stat(self)
	if err != nil {
		return
	}
	run, err := writeBundle(stateDir, s)
	if err == nil {
		if after, statErr := os.Stat(run); statErr != nil || os.SameFile(before, after) {
			return
		}
		err = goOn(run)
	}
	fmt.Fprintf(stderr, "forge-dash-window: the window stays as it was before the update: %v\n", err)
}

// starts says whether the system lets the window's program run: it is asked for its usage, which opens nothing. One that the
// system does not let is killed, and does not end by itself.
func starts(program string) bool {
	var ended *exec.ExitError
	err := exec.Command(program, "--help").Run()
	return err == nil || errors.As(err, &ended) && ended.Exited()
}

// ownBundle is the bundle that this program was started from.
func ownBundle() (string, bool) {
	program, err := os.Executable()
	if err != nil {
		return "", false
	}
	return bundleOf(program)
}

// alert says something in a box of the system's.
func alert(what, why string) {
	_ = exec.Command("/usr/bin/osascript", "-e", "on run said", "-e", "activate",
		"-e", "display alert (item 1 of said) message (item 2 of said) as critical", "-e", "end run", what, why).Run()
}

// openFromDock opens the window for whoever pressed the icon of the bundle: it has the app started, as `forge dash open` does,
// and shows it.
func openFromDock(app string) int {
	o := options{stateDir: filepath.Dir(app), smokeFile: os.Getenv(smokeVariable)}
	stderr, done := ownLog(o.stateDir)
	defer done()
	s, err := readStarter(filepath.Join(app, "Contents", "Resources", startFile))
	if err == nil {
		s.Version = versionOf(s.Program)
		goOnAsNew(o.stateDir, s, stderr)
		link, openErr := s.open(stderr)
		if openErr == nil {
			return show(o, link, s, stderr)
		}
		err = openErr
	}
	didNotStart(stderr, err)
	return exitWindow
}
