package boards

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/Giamme/forge/dash/internal/scheme"
)

// Look is how a frame is seen: in the dark, and with what the root of its page wears for that or for a mode of
// the tokens, a class or an attribute, as a script of the product sets one.
type Look struct {
	Dark  bool `json:"dark,omitempty"`
	Wears []struct {
		Name  string `json:"name"`
		Value string `json:"value"`
	} `json:"wears,omitempty"`
}

func (l Look) plain() bool { return !l.Dark && len(l.Wears) == 0 }

// aside are the folders of a board that no page loads from.
var aside = map[string]bool{"versions": true, "imported": true}

// inScheme are the kinds of files that ask which scheme somebody prefers.
var inScheme = map[string]bool{".html": true, ".css": true, ".svg": true, ".js": true, ".mjs": true}

// dressed copies the board in dir to work, with the design system where its pages look for that, as somebody sees it
// who prefers the dark, or the light: a browser that prints asks for the light, whatever is said to it. It answers
// the board's folder there.
func (b *Board) dressed(dir, work string, dark bool) (string, error) {
	to := filepath.Join(work, "boards", "board")
	if err := copied(dir, to, dark); err != nil {
		return "", err
	}
	if b.uses() {
		if err := copied(systemOf(dir), systemOf(to), dark); err != nil {
			return "", err
		}
	}
	return to, nil
}

func copied(from, to string, dark bool) error {
	return filepath.WalkDir(from, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(from, path)
		if err != nil {
			return err
		}
		target := filepath.Join(to, rel)
		if entry.IsDir() {
			if rel != "." && (strings.HasPrefix(entry.Name(), ".") || aside[rel]) {
				return filepath.SkipDir
			}
			return os.MkdirAll(target, 0o700)
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		if dark && inScheme[strings.ToLower(filepath.Ext(path))] {
			data = scheme.In(data, "dark")
		}
		return os.WriteFile(target, data, 0o600)
	})
}

// wear has the root of a page wear what a look says, once the page is read.
func wear(page string, l Look) error {
	if len(l.Wears) == 0 {
		return nil
	}
	words, err := json.Marshal(l.Wears)
	if err != nil {
		return err
	}
	file, err := os.OpenFile(page, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		return err
	}
	_, err = file.WriteString("\n<script>for (const { name, value } of " + string(words) + ") name === 'class' ? document.documentElement.classList.add(...value.split(' ').filter(Boolean)) : /^data-/.test(name) && document.documentElement.setAttribute(name, value)</script>\n")
	if closed := file.Close(); err == nil {
		err = closed
	}
	return err
}
