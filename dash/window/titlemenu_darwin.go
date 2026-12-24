package main

import "github.com/wailsapp/wails/v3/pkg/application"

// titleMenu is for Linux and Windows: a title bar on a Mac has no menu.
func titleMenu(*application.WebviewWindow) func() { return func() {} }
