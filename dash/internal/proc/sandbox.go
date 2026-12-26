package proc

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// AgentSandbox names the sandbox in which Codex or Claude Code runs the commands of its agent, where this program runs in one, and
// is empty elsewhere. What starts in there ends with the command. A sandbox of somebody's own making around a whole session is none
// of these: what starts in that one stays. scripts/forge_sandbox.py tells the same for forge's own programs.
func AgentSandbox() string {
	var by string
	switch runtime.GOOS {
	case "linux":
		data, _ := os.ReadFile("/proc/1/cmdline")
		by, _, _ = strings.Cut(string(data), "\x00")
	case "windows":
		by = account()
	}
	return agentSandbox(runtime.GOOS, by, os.Getenv)
}

// agentSandbox is AgentSandbox on a system where by is what the first of its processes was started as (Linux), or the user that this
// program runs as (Windows).
//
// On Linux a sandbox has a list of processes of its own, which begins with the program that made it. What Codex sets there is no
// sign: CODEX_SANDBOX_NETWORK_DISABLED is there too when the user let a command out of the sandbox. Nor is Codex itself, the first
// program of a container started for it. On Windows Codex has a user of its own for its commands; in its other two sandboxes there
// no Git Bash starts, so none of forge's commands.
func agentSandbox(system, by string, getenv func(string) string) string {
	if system == "linux" {
		by = filepath.Base(by)
	}
	const codex, claude = "Codex's sandbox", "Claude Code's sandbox"
	switch {
	case system == "darwin" && getenv("CODEX_SANDBOX") != "", system == "linux" && by == "codex-linux-sandbox",
		system == "windows" && strings.HasPrefix(by, "CodexSandbox"):
		return codex
	case (system == "darwin" || system == "linux" && by == "bwrap") && getenv("SANDBOX_RUNTIME") != "":
		return claude
	}
	return ""
}
