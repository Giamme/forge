//go:build !linux

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// takeOn is for Linux: Windows and macOS draw the edge of a window themselves, and their webviews know when the system is dark.
func (d *desktop) takeOn() []application.Service { return nil }
