// Command forge-dash is forge's optional dashboard app: one local server for the workbench page,
// started, reused and stopped by `forge dash open`, `status` and `stop`. See README.md.
package main

import (
	"os"

	"github.com/Giamme/forge/dash/internal/cli"
)

func main() {
	os.Exit(cli.Main(os.Args[1:], os.Stdout, os.Stderr))
}
