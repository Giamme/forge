package term

import (
	"os"
	"strconv"
	"strings"
)

const seesCommands = true

// argumentsOf is the command line of a process: nil when it is gone.
func argumentsOf(pid int) []string {
	data, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/cmdline")
	if err != nil {
		return nil
	}
	line := strings.TrimRight(string(data), "\x00")
	if line == "" {
		return nil
	}
	return strings.Split(line, "\x00")
}

// folderOf is the folder a process is in: "" when that cannot be read.
func folderOf(pid int) string {
	dir, err := os.Readlink("/proc/" + strconv.Itoa(pid) + "/cwd")
	if err != nil || strings.HasSuffix(dir, " (deleted)") {
		return ""
	}
	return dir
}
