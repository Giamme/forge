// A stand-in AI harness for the extensions' end-to-end pass (#374): built as claude and codex first on
// PATH, so New extension opens it and never a real harness. It answers --version, says it is ready, and
// writes each line it is sent to harness-input.log beside it. As claude in a chat it answers what it was
// told to beforehand, and calls the chat's tools (chat.go). It reaches no network and calls no model.
package main

import (
	"bufio"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
)

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "--version" || os.Args[1] == "-v") {
		fmt.Println("1.0.0 (stand-in)")
		return
	}
	if slices.Contains(os.Args[1:], "--help") {
		fmt.Println(flags)
		return
	}
	self, err := os.Executable()
	if err != nil {
		os.Exit(2)
	}
	if slices.Contains(os.Args[1:], "-p") {
		if err := chat(filepath.Dir(self), os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	log := filepath.Join(filepath.Dir(self), "harness-input.log")
	// A real harness reads its terminal key by key. The terminal's own line editing would hold a typed
	// line until Enter, and macOS keeps no more than 1024 bytes of it (MAX_CANON): a long first message
	// would be cut. Where there is no stty (Windows), the console has no such limit.
	if stty, err := exec.LookPath("stty"); err == nil {
		cmd := exec.Command(stty, "-icanon", "min", "1", "time", "0")
		cmd.Stdin = os.Stdin
		_ = cmd.Run()
	}
	fmt.Print("stand-in harness: type a message, Enter sends it\r\n> ")
	lines := bufio.NewScanner(os.Stdin)
	lines.Buffer(make([]byte, 64<<10), 1<<20)
	for lines.Scan() {
		f, err := os.OpenFile(log, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
		if err == nil {
			fmt.Fprintln(f, lines.Text())
			_ = f.Close()
		}
		fmt.Print("noted\r\n> ")
	}
}
