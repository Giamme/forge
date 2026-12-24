//go:build !linux && !darwin

package term

// What runs in a terminal and where is not read on this system: a session goes by the program and the folder
// it was opened with.

const seesCommands = false

func argumentsOf(int) []string { return nil }

func folderOf(int) string { return "" }
