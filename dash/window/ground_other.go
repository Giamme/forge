//go:build !linux

package main

// paintGround has nothing to add on Windows and macOS: Wails gives the window itself the colour there.
func paintGround(ground) {}
