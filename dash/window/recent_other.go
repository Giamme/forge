//go:build !darwin

package main

const keepsRecent = false

func knownRecent() []string { return nil }

func forgetRecent() {}

func noteRecent(string) {}
