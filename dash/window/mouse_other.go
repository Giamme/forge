//go:build !linux && !darwin

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// watchSideButtons is for WebKit alone: WebView2 goes back and forward with them by itself, as Chrome does.
func watchSideButtons(*application.WebviewWindow, func(command string)) {}
