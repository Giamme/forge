//go:build !linux

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// nameWindow leaves the title to Wails: Windows shows it in the task bar, and macOS has no title bar to
// show it in.
func nameWindow(*application.WebviewWindow, string) {}
