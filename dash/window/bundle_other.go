//go:build !darwin

package main

import "io"

// Only a Mac takes a program's name from a bundle.

func goOnAsApp(string, starter, io.Writer) {}
func ownBundle() (string, bool)            { return "", false }
func starts(string) bool                   { return true }
func openByBundle(string) int              { return exitWindow }
func knownBundles() []string               { return nil }
