//go:build !linux

package main

// takeOn is for Linux: Windows and macOS draw the edge of a window themselves, and their webviews know when the system is dark.
func (d *desktop) takeOn() {}
