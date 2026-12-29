//go:build !linux

package main

// corner is the upper left corner of the window. Windows and macOS always say it.
func (d *desktop) corner() (x, y int, ok bool) {
	x, y = d.win.Position()
	return x, y, true
}
