package proc

import "testing"

func TestAgentSandboxGoesByItsFirstProgramItsUserOrWhatIsSet(t *testing.T) {
	for _, c := range []struct {
		system, by, set, want string
	}{
		{"linux", "/sbin/init", "", ""},
		{"linux", "codex-linux-sandbox", "", "Codex's sandbox"},
		{"linux", "/usr/local/bin/codex", "", ""},                     // a container started for Codex itself
		{"linux", "/sbin/init", "CODEX_SANDBOX_NETWORK_DISABLED", ""}, // the user let this command out of it
		{"linux", "/usr/bin/bwrap", "SANDBOX_RUNTIME", "Claude Code's sandbox"},
		{"linux", "bwrap", "", ""}, // somebody's own, around a whole session
		{"darwin", "", "", ""},
		{"darwin", "", "CODEX_SANDBOX", "Codex's sandbox"},
		{"darwin", "", "SANDBOX_RUNTIME", "Claude Code's sandbox"},
		{"windows", "ada", "SANDBOX_RUNTIME", ""},
		{"windows", "CodexSandboxOffline", "", "Codex's sandbox"},
		{"windows", "CodexSandboxOnline", "", "Codex's sandbox"},
	} {
		getenv := func(name string) string {
			if name == c.set {
				return "1"
			}
			return ""
		}
		if got := agentSandbox(c.system, c.by, getenv); got != c.want {
			t.Errorf("%s, by %q, %q set: %q, want %q", c.system, c.by, c.set, got, c.want)
		}
	}
}
