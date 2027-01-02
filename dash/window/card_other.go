//go:build !linux

package main

import (
	"io"
	"os"
)

// useCard is for a Linux: on macOS and Windows the card always draws the page.
func useCard(string, io.Writer) bool { return false }

// givenEnv is the environment that this program was given.
func givenEnv() []string { return os.Environ() }
