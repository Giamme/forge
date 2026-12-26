// Asks as the app does for the Python that it reads runs with, and, given forge's folder, for the Git Bash that runs forge.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"runtime"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/proc"
)

func main() {
	if len(os.Args) > 1 {
		argv, _ := command.Program(os.Args[1], runtime.GOOS, exec.LookPath, os.Getenv)
		fmt.Printf("  THE APP STARTS FORGE WITH: %q\n", argv)
		cmd := exec.Command(argv[0], append(argv[1:], "version")...)
		cmd.Env = command.ProgramEnv(os.Environ(), runtime.GOOS)
		proc.MSYSQuoting(cmd)
		out, err := cmd.CombinedOutput()
		fmt.Printf("%s  THE APP SAYS: %v\n", out, err)
		return
	}
	for _, name := range []string{"py", "python3", "python"} {
		path, err := forgefind.LookPath(name)
		fmt.Printf("  %s: %s %v\n", name, path, err)
	}
	python, err := forgefind.FindPython(runtime.GOOS)
	if err != nil {
		fmt.Println("  THE APP SAYS:", err)
		os.Exit(1)
	}
	fmt.Println("  THE APP TAKES:", python.Version, python.Command)
}
