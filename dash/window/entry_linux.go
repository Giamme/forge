package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
)

// A Linux desktop knows a program by its entry among those installed: whose name and icon a window has in the overview and in the
// dock, and in whose name a notification stands. Without one GNOME calls the window by its id, with the icon of no program, and
// a press on a notification does not bring it to the front, but says that it is ready. So the window writes an entry of its own
// where the person's are, before it opens. It is in no list of programs until they want it there (NoDisplay; programs.go).
//
// The file is named by the window's id (LinuxOptions in window.go), which is how Wayland tells them to belong together.
const entryName = "applications/" + bundleID + ".desktop"

// unlisted is the line of an entry that the desktop does not list.
const unlisted = "NoDisplay=true\n"

func entryPath() string { return filepath.Join(dataFolder(os.Getenv), entryName) }

// picturePath is Forge's icon as a file, for the entry and for whoever shows a notification.
func picturePath(stateDir string) string { return filepath.Join(stateDir, "forge.png") }

func (d *desktop) iconPath() string { return picturePath(d.o.stateDir) }

// iconAt is where the entry is while the desktop lists it, "" when it does not.
func iconAt(string) string {
	at := entryPath()
	if now, err := os.ReadFile(at); err != nil || bytes.Contains(now, []byte(unlisted)) {
		return ""
	}
	return at
}

func addIcon(stateDir string, _ starter) error { return writeEntry(stateDir, true) }

// removeIcon leaves the entry there and takes it off the list: the window has its name from it.
func removeIcon(stateDir string) error {
	if iconAt(stateDir) == "" {
		return nil
	}
	return writeEntry(stateDir, false)
}

// writeEntry writes the entry, and the icon that it leads to.
func writeEntry(stateDir string, listed bool) error {
	program, err := os.Executable()
	if err != nil {
		return err
	}
	at, picture := entryPath(), picturePath(stateDir)
	if err := os.MkdirAll(filepath.Dir(at), 0o700); err != nil {
		return err
	}
	for _, file := range []struct {
		path string
		data []byte
	}{
		{picture, icon},
		{at, entry(program, stateDir, picture, listed)},
	} {
		// What is there already stays: a desktop reads all entries anew when one of them changes.
		if now, err := os.ReadFile(file.path); err == nil && bytes.Equal(now, file.data) {
			continue
		}
		if err := writeFile(file.path, file.data, 0o644); err != nil {
			return err
		}
	}
	return nil
}

// dataFolder is where the person's own programs keep what they bring.
func dataFolder(getenv func(string) string) string {
	if folder := getenv("XDG_DATA_HOME"); filepath.IsAbs(folder) {
		return folder
	}
	return filepath.Join(getenv("HOME"), ".local", "share")
}

// entry is the file (https://specifications.freedesktop.org/desktop-entry-spec/latest/). The program being gone takes it out of
// use (TryExec).
func entry(program, stateDir, picture string, listed bool) []byte {
	lines := "[Desktop Entry]\n" +
		"Type=Application\n" +
		"Name=" + title + "\n" +
		"Comment=" + tagline + "\n" +
		"Icon=" + entryValue(picture) + "\n" +
		"TryExec=" + entryValue(program) + "\n" +
		// The folders that were let go of on its icon (%F). It does not say that it opens folders (MimeType): on a desktop where
		// nothing else did, it would be what a press on any folder opens.
		"Exec=" + entryValue(entryWord(program)+" --state "+entryWord(stateDir)+" --start %F") + "\n" +
		"StartupWMClass=" + windowClass + "\n" +
		"StartupNotify=true\n" + // the desktop shows that it starts, until its window is there
		"SingleMainWindow=true\n" + // the desktop offers no second one
		"Categories=Development;\n" +
		"Keywords=agent;ai;claude;codex;run;terminal;\n"
	if !listed {
		lines += unlisted
	}
	return []byte(lines)
}

// entryWord is one word of a command in an entry, which is written as in a shell; a percent sign stands for something else there.
func entryWord(word string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`, "`", "\\`", `$`, `\$`, `%`, `%%`).Replace(word) + `"`
}

// entryValue is what stands behind a name in an entry.
func entryValue(value string) string {
	return strings.NewReplacer(`\`, `\\`, "\n", `\n`, "\r", `\r`, "\t", `\t`).Replace(value)
}
