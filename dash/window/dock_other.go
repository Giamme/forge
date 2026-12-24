//go:build !darwin

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// Only a Mac has a menu bar, and an icon that carries a number, that are the program's to fill.

func plainMenus()                              {}
func badge(string)                             {}
func about(string)                             {}
func closeBox(*application.WebviewWindow) bool { return false }
func systemQuits() bool                        { return false }
