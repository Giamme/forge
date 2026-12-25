package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"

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
	if err = writeJSON(filepath.Join(stateDir, startFile), s); err == nil {
		err = goOnFrom(bundleFor(stateDir), stateDir, s, stderr)
	}
	fmt.Fprintf(stderr, "forge-dash-window: the window goes without a bundle: %v\n", err)
}

// goOnFrom brings the bundle app up to date and goes on from it. One that cannot be written is gone on from as it is.
func goOnFrom(app, stateDir string, s starter, stderr io.Writer) error {
	run, err := writeBundle(app, stateDir, s)
	if err != nil {
		fmt.Fprintf(stderr, "forge-dash-window: %s stays as it was: %v\n", app, err)
		run = filepath.Join(app, "Contents", "MacOS", title)
	}
	return goOn(run)
}

// goOnAsNew goes on as the window that an update brought, when the bundle app still has a copy of the one before.
func goOnAsNew(app, stateDir string, s starter, stderr io.Writer) {
	self, err := os.Executable()
	if err != nil || wentOn() {
		return
	}
	before, err := os.Stat(self)
	if err != nil {
		return
	}
	run, err := writeBundle(app, stateDir, s)
	if err == nil {
		if after, statErr := os.Stat(run); statErr != nil || os.SameFile(before, after) {
			return
		}
		err = goOn(run)
	}
	fmt.Fprintf(stderr, "forge-dash-window: the window stays as it was before the update: %v\n", err)
}

// knownBundles are the bundles of ours that the system knows of, wherever the person put them.
func knownBundles() (apps []string) {
	_, _ = purego.Dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	list := send(send(class("NSWorkspace"), "sharedWorkspace"), "URLsForApplicationsWithBundleIdentifier:", nsString(bundleID))
	for i := range objc.Send[int](list, objc.RegisterName("count")) {
		apps = append(apps, goString(send(send(list, "objectAtIndex:", i), "path")))
	}
	return apps
}

// iconAt is where the bundle stands among the person's programs, "" when it does not.
func iconAt(stateDir string) string {
	return iconBundle(stateDir, applicationFolders(os.Getenv), knownBundles)
}

func addIcon(stateDir string, s starter) (err error) {
	app := iconAt(stateDir)
	if app != "" {
		_, err = writeBundle(app, stateDir, s)
	} else {
		app, err = putBundle(stateDir, applicationFolders(os.Getenv), s)
	}
	if err == nil {
		makeKnown(app)
	}
	return err
}

func removeIcon(stateDir string) error {
	app := iconAt(stateDir)
	if app == "" {
		return nil
	}
	return takeBundle(app, stateDir)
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

// openByBundle opens the window for whoever pressed the icon of the bundle app.
func openByBundle(app string, o options) int {
	o.stateDir, o.smokeFile = stateOf(app), os.Getenv(smokeVariable)
	if o.stateDir == "" {
		didNotStart(io.Discard, errors.New("this "+bundleName+" is not whole any more"))
		return exitWindow
	}
	stderr, done := ownLog(o.stateDir)
	defer done()
	s, err := readStarter(filepath.Join(o.stateDir, startFile))
	switch {
	case errors.Is(err, os.ErrPermission):
		err = errors.New("this one is somebody else’s on this computer")
	case errors.Is(err, os.ErrNotExist):
		err = errors.New("what it kept of itself is gone from " + o.stateDir)
	}
	if err != nil {
		didNotStart(stderr, err)
		return exitWindow
	}
	if changedSince(filepath.Join(app, "Contents", "MacOS", title), s.Window, s.Program) {
		s.Version = versionOf(s.Program)
		goOnAsNew(app, o.stateDir, s, stderr)
	}
	return show(o, nil, s, stderr)
}

// openNew has the program that took the place of this one open its window, in the way that this one was opened. By the icon that
// is the system, and the new window starts the app: what the system asks for a program in one of Forge's terminals (asks), it asks
// in the name of the program that everything there comes from, as long as that runs. A window that ends would leave the app with
// nobody to speak for it.
func (d *desktop) openNew() error {
	if _, ok := ownBundle(); !ok || !d.starter.bare {
		return d.starter.openWindow(d.stderr)
	}
	return comesUp(d.o.stateDir, windowWait, func(ready string) error {
		args := append([]string{"-n", bundleFor(d.o.stateDir), "--args"}, asByIcon(d.o.stateDir, ready)...)
		said, err := exec.Command("/usr/bin/open", args...).CombinedOutput()
		if why := lastLine(string(said)); err != nil && why != "" {
			return errors.New(why)
		}
		return err
	})
}

// changedSince says whether one of files is newer than the program run of the bundle, which an update has not reached then. It
// goes by when the file came here, as one that came out of an archive says an older day of itself. To compare what is in them
// takes as long as all else that is done before the window opens.
func changedSince(run string, files ...string) bool {
	made, err := os.Stat(run)
	if err != nil {
		return true
	}
	for _, file := range files {
		info, err := os.Stat(file)
		if err != nil {
			return true
		}
		if came, ok := info.Sys().(*syscall.Stat_t); !ok || time.Unix(came.Ctimespec.Unix()).After(made.ModTime()) {
			return true
		}
	}
	return false
}
