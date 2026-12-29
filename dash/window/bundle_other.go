//go:build !darwin

package main

import "io"

// Only a Mac takes a program's name from a bundle.

func goOnAsApp(string, starter, io.Writer) {}
func ownBundle() (string, bool)            { return "", false }
func starts(string) bool                   { return true }
func openByBundle(string, options) int     { return exitWindow }
func knownBundles() []string               { return nil }

// openNew has the program that took the place of this one open its window.
func (d *desktop) openNew() error { return d.starter.openWindow(d.stderr) }
