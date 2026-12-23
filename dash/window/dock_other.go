//go:build !darwin

package main

// Only a Mac has a menu bar, and an icon that carries a number, that are the program's to fill.

func badge(string)              {}
func about(string)              {}
func systemQuits() bool         { return false }
func barTitles(string) []string { return nil }
func pick(string, string)       {}
func systemName() string        { return "" }
