//go:build !darwin

package main

// smokeOnMac is nothing where the page draws the window's buttons itself and the window is the whole program.
func (d *desktop) smokeOnMac() *macReport { return nil }
