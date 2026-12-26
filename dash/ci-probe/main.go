// Asks as the app does for the Python that it reads runs with.
package main

import (
	"fmt"
	"os"
	"runtime"

	"github.com/Giamme/forge/dash/internal/forgefind"
)

func main() {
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
