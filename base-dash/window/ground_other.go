//go:build !linux

package main

// paintGround has nothing to add on Windows and macOS: Wails gives the window itself the colour there, and shows it
// only once the page has loaded.
func paintGround(ground) {}
