//go:build windows

package cli

import (
	"fmt"
	"os"
	"testing"

	"golang.org/x/sys/windows"
)

// TestTheWindowOfGitBashIsATerminal: a pipe is none, but for the one that its window is to a program of Windows' own.
func TestTheWindowOfGitBashIsATerminal(t *testing.T) {
	for name, want := range map[string]bool{
		fmt.Sprintf("msys-1888ae32e00d56aa-pty%d-from-master-nat", os.Getpid()): true,
		fmt.Sprintf("forge-test-%d", os.Getpid()):                               false,
	} {
		path := `\\.\pipe\` + name
		words, err := windows.UTF16PtrFromString(path)
		if err != nil {
			t.Fatal(err)
		}
		pipe, err := windows.CreateNamedPipe(words, windows.PIPE_ACCESS_DUPLEX, 0, 1, 4096, 4096, 0, nil)
		if err != nil {
			t.Fatal(err)
		}
		window, err := os.OpenFile(path, os.O_RDWR, 0)
		if err != nil {
			t.Fatal(err)
		}
		if got := isTerminal(window); got != want {
			t.Errorf("isTerminal(%s) = %v, want %v", name, got, want)
		}
		window.Close()
		windows.CloseHandle(pipe)
	}
}
