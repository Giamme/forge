//go:build !darwin

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// systemCorner is nothing where the page draws the window's buttons itself.
func systemCorner(*application.WebviewWindow) *corner { return nil }
