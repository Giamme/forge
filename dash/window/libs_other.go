//go:build !linux

package main

// canShow is nil on macOS and Windows: their webviews come with the system (WebView2 with Windows 11,
// and with Edge on Windows 10).
func canShow() error { return nil }
