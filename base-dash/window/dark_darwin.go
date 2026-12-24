package main

import (
	"os/exec"
	"strings"
)

// systemDark says whether the system is dark. Wails knows it only once the app runs, and the window has
// its colour before that. The setting is there only while the system is dark.
func systemDark() (dark, known bool) {
	value, _ := exec.Command("/usr/bin/defaults", "read", "-g", "AppleInterfaceStyle").Output()
	return strings.TrimSpace(string(value)) == "Dark", true
}
