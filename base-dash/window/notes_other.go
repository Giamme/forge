//go:build windows

package main

import "github.com/wailsapp/wails/v3/pkg/application"

func systemNotes(*desktop) notifier                 { return nil }
func letForward(*application.WebviewWindow, string) {}
