package paths

import (
	"errors"
	"io/fs"
	"os"
	"strings"
)

// Reason is why something could not be done with a file, for a sentence that names the file already: without the call
// and the path of the error, which may be that of a file beside it that nobody knows.
func Reason(err error) string {
	for _, full := range noRoom {
		if errors.Is(err, full) {
			return "the disk is full"
		}
	}
	var at *fs.PathError
	var link *os.LinkError
	if errors.As(err, &at) {
		err = at.Err
	} else if errors.As(err, &link) {
		err = link.Err
	}
	return strings.TrimSuffix(err.Error(), ".") // Windows ends its own with one
}
