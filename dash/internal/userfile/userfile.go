// Package userfile reads and replaces the small files the app keeps for the user, each whole: the
// settings, the layouts, what the extensions may do and what they keep. They are the user's: edited by
// hand, linked into a folder of dotfiles, on a disk that is full or a share that is away. None of that may
// cost the user what is in them, and every error is one sentence that says what is the matter with which
// file.
package userfile

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// File is one such file. It remembers the file it last read or wrote, to tell when another took its place.
// It is not safe for concurrent use.
type File struct {
	Path string
	Name string // what it is to a person: "the settings file"
	Most int64  // the most bytes the app reads

	last fs.FileInfo // nil when there was none
}

// UnreadError says why a file that is there was not read. What is in it is not known, so nothing may be
// written in its place.
type UnreadError struct {
	Name, Path string
	Err        error
}

func (e *UnreadError) Error() string {
	return fmt.Sprintf("%s (%s) cannot be read: %s; nothing is saved, so that what is in it is not lost", e.Name, e.Path, reason(e.Err))
}

func (e *UnreadError) Unwrap() error { return e.Err }

// reason is an error without the call and the path that a sentence names already.
func reason(err error) string {
	var at *fs.PathError
	var link *os.LinkError
	if errors.As(err, &at) {
		err = at.Err
	} else if errors.As(err, &link) {
		err = link.Err
	}
	return strings.TrimSuffix(err.Error(), ".") // Windows ends its own with one
}

// Read is the file's text, nil when there is no file. The byte order mark that some editors put before a
// text is left out. The error, an UnreadError, is for a file that is there and cannot be read.
func (f *File) Read() ([]byte, error) {
	data, err := f.read()
	if err != nil {
		return nil, &UnreadError{Name: f.Name, Path: f.Path, Err: err}
	}
	return data, nil
}

func (f *File) read() ([]byte, error) {
	f.last = nil
	info, err := look(f.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	f.last = info
	switch {
	case info.IsDir():
		return nil, errors.New("it is a folder")
	case info.Mode()&(fs.ModeNamedPipe|fs.ModeSocket|fs.ModeDevice) != 0:
		return nil, errors.New("it is not a plain file") // to open a pipe is to wait for its other end
	case info.Size() > f.Most:
		return nil, fmt.Errorf("it is over %d KB", f.Most>>10)
	}
	data, err := os.ReadFile(f.Path)
	if err != nil {
		return nil, err
	}
	return bytes.TrimPrefix(data, []byte("\xef\xbb\xbf")), nil
}

// look is os.Stat, with which file it is taken at once. On Windows that is otherwise asked when two are
// compared, and then of whatever file has the path by then.
func look(path string) (fs.FileInfo, error) {
	info, err := os.Stat(path)
	if err == nil {
		os.SameFile(info, info)
	}
	return info, err
}

// Changed says whether the file is another than the one last read or written here, or was changed since.
func (f *File) Changed() bool {
	now, err := look(f.Path)
	if err != nil {
		return f.last != nil || !errors.Is(err, fs.ErrNotExist)
	}
	return f.last == nil || !os.SameFile(f.last, now) || f.last.Size() != now.Size() || f.last.Mode() != now.Mode() ||
		!f.last.ModTime().Equal(now.ModTime())
}

// Replace puts a file with data, mode 0600, in the file's place, whole or not at all: a crash or a full disk
// leaves the old one. A link stays a link, and the file it leads to is replaced.
func (f *File) Replace(data []byte) error {
	if err := f.replace(data); err != nil {
		return fmt.Errorf("%s (%s) cannot be written: %w", f.Name, f.Path, &because{err})
	}
	f.last, _ = look(f.Path)
	return nil
}

// because says an error by its reason alone.
type because struct{ err error }

func (b *because) Error() string { return reason(b.err) }
func (b *because) Unwrap() error { return b.err }

func (f *File) replace(data []byte) error {
	if err := os.MkdirAll(filepath.Dir(f.Path), 0o700); err != nil {
		return err
	}
	to, err := follow(f.Path)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(to), "."+filepath.Base(to)+".*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err := tmp.Chmod(0o600); err != nil && !errors.Is(err, errors.ErrUnsupported) {
		tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return rename(tmp.Name(), to)
}

// rename is os.Rename. On Windows it is refused while another program (a virus scanner, a sync tool) has
// one of the two files open, which is over in a moment.
func rename(from, to string) error {
	err := os.Rename(from, to)
	for wait := 10 * time.Millisecond; err != nil && runtime.GOOS == "windows" && wait < 400*time.Millisecond; wait *= 2 {
		time.Sleep(wait)
		err = os.Rename(from, to)
	}
	return err
}

// Aside moves a file whose text is not what it should be out of the way, beside it as
// <path>.broken-<time>, for the user to mend, and returns where it is.
func (f *File) Aside(now time.Time) (string, error) {
	from, err := follow(f.Path)
	if err != nil {
		return "", &because{err}
	}
	name := fmt.Sprintf("%s.broken-%s", from, now.Format("20060102-150405"))
	aside := name
	for i := 2; ; i++ {
		if _, err := os.Lstat(aside); err != nil {
			break
		}
		aside = fmt.Sprintf("%s-%d", name, i)
	}
	if err := rename(from, aside); err != nil {
		return "", &because{err}
	}
	f.last = nil
	return aside, nil
}

// follow is the file that path leads to: path itself, or what a link points to, there or not.
func follow(path string) (string, error) {
	for range 16 {
		info, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) {
			return path, nil
		}
		if err != nil {
			return "", err
		}
		if info.Mode()&fs.ModeSymlink == 0 {
			return path, nil
		}
		to, err := os.Readlink(path)
		if err != nil {
			return "", err
		}
		if !filepath.IsAbs(to) {
			dir, err := filepath.EvalSymlinks(filepath.Dir(path)) // a ".." of the link starts at the real folder
			if err != nil {
				return "", err
			}
			to = filepath.Join(dir, to)
		}
		path = to
	}
	return "", errors.New("it is a link that leads in a circle")
}
