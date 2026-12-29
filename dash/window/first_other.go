//go:build !darwin

package main

// showSelf is no: on Linux Wails shows the window as it is made. On Windows it has no frame of ours yet then, and waits for its
// first page.
const showSelf = false

func (d *desktop) showFirst() {}
