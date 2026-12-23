package userfile

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/Giamme/forge/dash/internal/paths"
)

// What follows is for the files that the app keeps for itself, which nobody edits: its notifications, its
// plans, its logs. A power cut can leave one empty, full of zeros or cut short, and a run with sudo one that
// the user cannot read. The app starts all the same.

// Load has parse read the file, which only the app writes. One that cannot be read, or that parse refuses,
// is moved aside, so that the app can keep a new one and what was in it is still there; note says so. It is
// "" when all is well, and when there is no file.
func (f *File) Load(parse func(data []byte) error, now time.Time) (note string) {
	data, err := f.read()
	if err == nil && data != nil {
		err = parse(data)
	}
	if err == nil {
		return ""
	}
	aside, failed := f.Aside(now)
	if failed != nil {
		return fmt.Sprintf("%s (%s) was not valid (%s) and could not be moved aside: %s", f.Name, f.Path, paths.Reason(err), failed)
	}
	return fmt.Sprintf("%s was not valid (%s); it was moved to %s", f.Name, paths.Reason(err), aside)
}

// maxLine is the longest line EachLine reads.
const maxLine = 1 << 20

// EachLine calls each with every line of a log, oldest first. A longer line than any the app writes (a
// crash can leave a stretch of zeros) is passed over, and those after it are not.
func EachLine(path string, each func(line []byte)) error {
	file, err := openLog(path, os.O_RDONLY)
	if err != nil {
		return err
	}
	defer file.Close()
	in := bufio.NewReaderSize(file, 64<<10)
	var line []byte
	long := false
	for {
		part, err := in.ReadSlice('\n')
		if long = long || len(line)+len(part) > maxLine; !long {
			line = append(line, part...)
		}
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if text := bytes.TrimRight(line, "\r\n"); !long && len(text) > 0 {
			each(text)
		}
		line, long = line[:0], false
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// AddLine adds a line to a log, made when it is not there, and returns the log's size. It starts on a line
// of its own also when the one before it was cut short, and it is there whole or not at all.
func AddLine(path string, line []byte) (size int64, err error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return 0, err
	}
	file, err := openLog(path, os.O_CREATE|os.O_RDWR)
	if err != nil {
		return 0, err
	}
	defer file.Close()
	size, err = file.Seek(0, io.SeekEnd)
	if err != nil {
		return 0, err
	}
	text := append(append(make([]byte, 0, len(line)+2), line...), '\n')
	last := []byte{'\n'}
	if size > 0 {
		if _, err := file.ReadAt(last, size-1); err != nil {
			return size, err
		}
	}
	if last[0] != '\n' {
		text = append([]byte{'\n'}, text...)
	}
	if _, err := file.Write(text); err != nil {
		_ = file.Truncate(size) // a full disk: no half of a line is left
		return size, err
	}
	return size + int64(len(text)), nil
}

// openLog opens a plain file: to open a pipe is to wait for its other end.
func openLog(path string, how int) (*os.File, error) {
	info, err := os.Stat(path)
	if err == nil && !info.Mode().IsRegular() {
		return nil, &fs.PathError{Op: "open", Path: path, Err: errors.New("it is not a plain file")}
	}
	return os.OpenFile(path, how, 0o600)
}
