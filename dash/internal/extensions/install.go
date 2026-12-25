package extensions

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// ErrInstalled is Install's error when the extensions folder has one with the same id already.
var ErrInstalled = errors.New("an extension with this id is installed already")

// ErrHasProblems is Install's error when the extension does not pass the check.
var ErrHasProblems = errors.New("the extension has problems")

// Why says err to a person: of an extension with problems, the first of them and how many there are.
func Why(err error, problems []Problem) string {
	if !errors.Is(err, ErrHasProblems) || len(problems) == 0 {
		return err.Error()
	}
	if problems[0].Newer {
		return problems[0].Problem + ". Update forge first (forge update)"
	}
	if more := len(problems) - 1; more > 0 {
		return fmt.Sprintf("it has %d problems, so it cannot run. The first: %s", more+1, problems[0])
	}
	return fmt.Sprintf("it has a problem, so it cannot run: %s", problems[0])
}

// Installed is what Install did.
type Installed struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Dir   string `json:"dir"`
	Key   string `json:"key"`
	Files int    `json:"files"`
	Bytes int64  `json:"bytes"`
	// Skipped are the files left out: dot files are never copied, and links are not followed.
	Skipped []string `json:"skipped,omitempty"`
	// Replaced says an extension with the same id was there and is now replaced.
	Replaced bool `json:"replaced,omitempty"`
	// Origin is the repository and commit it came from, when it came from one.
	Origin *Origin `json:"origin,omitempty"`
}

// Install copies the extension in the folder from into the extensions folder dir, as dir/<its id>. It
// checks it first: one with problems is not copied (the problems are returned with ErrHasProblems).
// replace lets it take the place of an installed one with the same id. Nothing is allowed: the app
// shows the extension's card, and it runs only once the card is accepted.
func Install(from, dir string, replace bool) (Installed, []Problem, error) {
	return install(from, dir, replace, nil)
}

// install copies the extension in from into dir, with origin written beside its manifest when given.
func install(from, dir string, replace bool, origin *Origin) (Installed, []Problem, error) {
	abs, err := filepath.Abs(from)
	if err != nil {
		return Installed{}, nil, err
	}
	switch info, err := os.Stat(abs); {
	case errors.Is(err, fs.ErrNotExist):
		return Installed{}, nil, fmt.Errorf("there is no folder %s", abs)
	case err != nil || !info.IsDir():
		return Installed{}, nil, fmt.Errorf("%s is not a folder", abs)
	}
	manifest, problems := Check(os.DirFS(abs), abs)
	if len(problems) > 0 || manifest == nil {
		return Installed{}, problems, ErrHasProblems
	}
	if dir == "" {
		return Installed{}, nil, errors.New("there is no extensions folder")
	}
	to := filepath.Join(dir, manifest.ID)
	done := Installed{ID: manifest.ID, Name: manifest.Name, Dir: to, Key: string(SourceUser) + ":" + manifest.ID}
	if same, _ := sameFolder(abs, to); same {
		return done, nil, fmt.Errorf("%s is the installed extension's own folder", abs)
	}
	_, err = os.Lstat(to)
	there := err == nil
	if there && !replace {
		return done, nil, fmt.Errorf("%s: %w", to, ErrInstalled)
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return done, nil, err
	}
	// Copy into a dot folder (the app skips those), then move it into place in one step.
	tmp := filepath.Join(dir, ".adding-"+manifest.ID+"-"+randomHex(6))
	if err := os.Mkdir(tmp, 0o700); err != nil {
		return done, nil, err
	}
	defer os.RemoveAll(tmp)
	if err := copyTree(abs, tmp, &done); err != nil {
		return done, nil, err
	}
	if origin != nil {
		data, _ := json.MarshalIndent(origin, "", "  ")
		if err := os.WriteFile(filepath.Join(tmp, OriginName), append(data, '\n'), 0o600); err != nil {
			return done, nil, err
		}
		done.Origin = origin
	}
	if there {
		old := filepath.Join(dir, ".removing-"+manifest.ID+"-"+randomHex(6))
		if err := os.Rename(to, old); err != nil {
			return done, nil, err
		}
		defer os.RemoveAll(old)
		done.Replaced = true
	}
	if err := os.Rename(tmp, to); err != nil {
		return done, nil, err
	}
	return done, nil, nil
}

// leftover is the name of a folder that Install or FetchRepo works in, beside the extensions.
var leftover = regexp.MustCompile(`^\.(?:fetching-[0-9]+|(adding|removing)-([a-z][a-z0-9-]{1,31})-[0-9a-f]{12})$`)

// Tidy clears what an install that was cut short, by a crash or a power cut, left in the extensions folder: a
// repository, or a copy that was not whole yet. None of them takes an hour. An extension that was being replaced and
// has nothing in its place is put back.
func (m *Manager) Tidy() {
	entries, err := os.ReadDir(m.opts.Dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		name := leftover.FindStringSubmatch(entry.Name())
		if name == nil || !entry.IsDir() {
			continue
		}
		at := filepath.Join(m.opts.Dir, entry.Name())
		if name[1] == "removing" && os.Rename(at, filepath.Join(m.opts.Dir, name[2])) == nil {
			continue // an empty place: a folder that is there and holds anything is not renamed over
		}
		if info, err := entry.Info(); err == nil && (name[1] == "removing" || m.opts.Now().Sub(info.ModTime()) > time.Hour) {
			_ = os.RemoveAll(at)
		}
	}
}

func copyTree(from, to string, done *Installed) error {
	return filepath.WalkDir(from, func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, name)
		if err != nil || rel == "." {
			return err
		}
		slash := filepath.ToSlash(rel)
		if strings.HasPrefix(d.Name(), ".") {
			done.Skipped = append(done.Skipped, slash)
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		target := filepath.Join(to, rel)
		switch {
		case d.IsDir():
			return os.Mkdir(target, 0o700)
		case !d.Type().IsRegular():
			done.Skipped = append(done.Skipped, slash)
			return nil
		}
		if done.Files++; done.Files > MaxFiles {
			return fmt.Errorf("the folder holds more than %d files", MaxFiles)
		}
		n, err := copyFile(name, target)
		done.Bytes += n
		if err == nil && done.Bytes > MaxBytes {
			err = fmt.Errorf("the folder holds more than %d MB", MaxBytes>>20)
		}
		return err
	})
}

func copyFile(from, to string) (int64, error) {
	in, err := os.Open(from)
	if err != nil {
		return 0, err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(out, io.LimitReader(in, MaxBytes+1))
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	return n, err
}

func sameFolder(a, b string) (bool, error) {
	ai, err := os.Stat(a)
	if err != nil {
		return false, err
	}
	bi, err := os.Stat(b)
	if err != nil {
		return false, err
	}
	return os.SameFile(ai, bi), nil
}

func randomHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
