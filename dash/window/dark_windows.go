package main

import "github.com/wailsapp/wails/v3/pkg/w32"

// systemDark says whether the system is dark, as Wails reads it.
func systemDark() (dark, known bool) {
	return w32.IsCurrentlyDarkMode(), true
}
