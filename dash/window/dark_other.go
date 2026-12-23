//go:build !darwin && !windows

package main

// systemDark is not known on Linux: what WebKitGTK takes for the system's choice is GTK's own business.
func systemDark() (dark, known bool) {
	return false, false
}
