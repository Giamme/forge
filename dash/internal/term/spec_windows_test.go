package term

import (
	"os"
	"slices"
	"testing"
)

// Git for Windows puts only its folder cmd on PATH. A person who has it, as forge asks them to, finds its bash among the shells,
// and a terminal with it is the one that they know from Git Bash.
func TestGitBashIsAmongTheShellsAndStartsAsItsOwnWindowDoes(t *testing.T) {
	shells := Shells(os.Environ())
	at := slices.IndexFunc(shells, func(shell Shell) bool { return shell.Name == "Git Bash" })
	if at < 0 {
		t.Fatalf("no Git Bash among %+v", shells)
	}
	bash := shells[at].Path
	m := newTestManager(t, Options{Shell: func() string { return bash }})
	s := open(t, m, OpenRequest{})
	if got := s.Info().Command; !slices.Equal(got, []string{bash, "--login", "-i"}) {
		t.Fatalf("the terminal runs %q", got)
	}
	p, _ := attach(t, s, 0)
	// Which of the parts of MSYS2 it is built from is no matter: Git 2.56 went from MINGW64 to UCRT64.
	if err := s.Write([]byte("echo it is ${MSYSTEM:+Git Bash}, begun as a login shell: $(shopt -q login_shell && echo yes)\r")); err != nil {
		t.Fatal(err)
	}
	p.waitFor("it is Git Bash, begun as a login shell: yes")
}
