//go:build !darwin

package main

import "io"

// Only a Mac takes a program's name from a bundle.

func goOnAsApp(string, starter, io.Writer) {}
func ownBundle() (string, bool)            { return "", false }
func starts(string) bool                   { return true }
func openFromDock(string) int              { return exitWindow }
