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
	var first string
	if runtime.GOOS == "linux" {
		data, _ := os.ReadFile("/proc/1/cmdline")
		first, _, _ = strings.Cut(string(data), "\x00")
	}
	return agentSandbox(runtime.GOOS, first, os.Getenv)
}

// agentSandbox is AgentSandbox on a system whose list of processes begins with a program started as first. On Linux a sandbox has a
// list of its own, which begins with the program that made it. What Codex sets there is no sign: CODEX_SANDBOX_NETWORK_DISABLED is
// there too when the user let a command out of the sandbox. Nor is Codex itself, the first program of a container started for it.
func agentSandbox(system, first string, getenv func(string) string) string {
	if system == "linux" {
		first = filepath.Base(first)
	}
	const codex, claude = "Codex's sandbox", "Claude Code's sandbox"
	switch {
	case system == "darwin" && getenv("CODEX_SANDBOX") != "", system == "linux" && first == "codex-linux-sandbox":
		return codex
	case (system == "darwin" || system == "linux" && first == "bwrap") && getenv("SANDBOX_RUNTIME") != "":
		return claude
	}
	return ""
}
