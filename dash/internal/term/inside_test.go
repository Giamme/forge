package term

import "testing"

func TestACommandIsCalledByItsNameAndItsPlainWords(t *testing.T) {
	for _, c := range []struct {
		argv []string
		want string
	}{
		{nil, ""},
		{[]string{"npm run dev"}, "npm run dev"},
		{[]string{"/usr/bin/make", "-j8", "build"}, "make"},
		{[]string{"make", "build"}, "make build"},
		{[]string{"cargo", "test", "--release"}, "cargo test"},
		{[]string{"docker", "compose", "up", "web"}, "docker compose up"},
		{[]string{"git", "push", "origin", "main"}, "git push origin"},
		{[]string{"-zsh"}, "zsh"},
		{[]string{"bash", "deploy.sh", "staging"}, "deploy staging"},
		{[]string{"bash", "-c", "make && make install"}, "bash"},
		{[]string{"node", "/usr/local/bin/codex"}, "codex"},
		{[]string{"node", "--max-old-space-size=4096", "/usr/lib/node_modules/npm/bin/npm-cli.js", "test"}, "npm test"},
		{[]string{"node", "/x/node_modules/vite/dist/index.js"}, "vite"},
		{[]string{"python3", "-m", "pytest", "-q"}, "pytest"},
		{[]string{"python3.12", "train.py", "small"}, "train small"},
		{[]string{"python3"}, "python3"},
		{[]string{"mysql", "-psecret", "shop"}, "mysql"},
		{[]string{"curl", "https://user:secret@example.com"}, "curl"},
		{[]string{"env", "TOKEN=secret", "run"}, "env"},
		{[]string{"vim", "notes.md"}, "vim notes.md"},
		{[]string{"echo", "averyveryveryverylongwordthatdoesnotfitinatab"}, "echo"},
		{[]string{`C:\Program Files\Git\bin\git.exe`, "status"}, "git status"},
	} {
		if got := runsOf(c.argv); got != c.want {
			t.Errorf("%q is called %q, not %q", c.argv, got, c.want)
		}
	}
}
