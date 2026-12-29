//go:build !windows

package paths

import "errors"

func downloadsKnownFolder() (string, error) {
	return "", errors.New("known folders are Windows'")
}
