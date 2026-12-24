// The probe's stand-in for forge-dash: `open` has the window opened on the probe's page, as `forge dash open` does.
package main

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func main() {
	if strings.Join(os.Args[1:], " ") == "--version" {
		fmt.Println("forge-dash 0.25 (commit 0dc45de3)")
		return
	}
	link := "http://127.0.0.1:8799/?token=probe"
	fmt.Println("forge dash: " + link)
	self, _ := os.Executable()
	state := filepath.Join(filepath.Dir(self), "out", "state")
	cmd := exec.Command(filepath.Join(filepath.Dir(self), "forge-dash-window.exe"), "--state", state)
	cmd.Env = append(os.Environ(), "FORGE_DASH_PROGRAM="+self, "FORGE_DASH_VERSION=0.25")
	in, _ := cmd.StdinPipe()
	log, _ := os.OpenFile(filepath.Join(state, "window.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	cmd.Stdout, cmd.Stderr = log, log
	if err := cmd.Start(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	_, _ = io.WriteString(in, link+"\n")
	_ = in.Close()
	fmt.Fprintln(os.Stderr, "started", cmd.Process.Pid)
	if len(os.Args) > 2 && os.Args[2] == "--wait" {
		_ = cmd.Wait()
	}
}
