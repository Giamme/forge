//go:build !darwin

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// Only a Mac has a menu bar, and a box about the program, that are the program's to fill.

func keepPlain()                                   {}
func about(string)                                 {}
func closeBox(*application.WebviewWindow) bool     { return false }
func closeSheet(*application.WebviewWindow)        {}
func standInDock(*application.WebviewWindow, bool) {}
func systemQuits() bool                            { return false }
