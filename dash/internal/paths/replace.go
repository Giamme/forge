package paths

import (
	"os"
	"time"
)

// heldFor is how long Replace waits for the programs that have a file open.
const heldFor = 2 * time.Second

// Replace renames a file, over the one that has the name already if there is one, as os.Rename does. Windows lets no file
// be renamed or replaced for as long as any program has it open, and many look at one for a moment: a virus scanner, an
// editor, git. There it is tried again for a while.
func Replace(from, to string) error {
	end := time.Now().Add(heldFor)
	for wait := time.Millisecond; ; wait = min(2*wait, 50*time.Millisecond) {
		err := os.Rename(from, to)
		if err == nil || !held(err) || time.Now().After(end) {
			return err
		}
		time.Sleep(wait)
	}
}
