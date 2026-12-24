//go:build !darwin

package main

func systemNotes(func(id string)) notifier { return nil }
