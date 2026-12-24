// Package boards is the format of a design board: a folder in the repository that holds a board's
// pages and components as HTML files, board.json that places the pages as frames, comments.json with
// the notes pinned on them, and the stylesheets that they share, tokens.css and components.css. The
// Design extension draws on it, an AI works on it with Design's tools or with the file tools it
// already has, and git keeps its history. Here are the format's schemas, its check, a starter board,
// and the picture of a frame (`forge dash board`).
package boards

import (
	"bytes"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

const (
	// BoardName is the board's file, at the board folder's root.
	BoardName = "board.json"
	// CommentsName holds the notes pinned on its frames.
	CommentsName = "comments.json"
	// Version is the format's version this app takes.
	Version = 1
	// MaxFile is the most a board's file may weigh: as the app's files.read reads.
	MaxFile = 2 << 20
	// ShotsDir is where shot puts a frame's picture when not told: a dot folder of the board, which
	// git leaves out and the app never lists.
	ShotsDir = ".shots"
	// DefaultFolder is where boards live in a project, the folder that Design declares.
	DefaultFolder = "design/boards"
	// maxName is the most characters of a board's name, as its schema says.
	maxName = 80
)

//go:embed board.schema.json
var BoardSchema []byte

//go:embed comments.schema.json
var CommentsSchema []byte

//go:embed all:template
var starter embed.FS

// Board is board.json.
type Board struct {
	Name   string  `json:"name"`
	About  string  `json:"about,omitempty"`
	Tokens string  `json:"tokens,omitempty"`
	Start  string  `json:"start,omitempty"`
	Frames []Frame `json:"frames"`
}

// Frame is one screen of a board.
type Frame struct {
	ID     string  `json:"id"`
	Title  string  `json:"title"`
	File   string  `json:"file"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  int     `json:"width"`
	Height int     `json:"height"`
	Note   string  `json:"note,omitempty"`
}

// Comments is comments.json.
type Comments struct {
	Comments []Comment `json:"comments"`
}

// Comment is a note pinned on a spot of a frame.
type Comment struct {
	ID      string  `json:"id"`
	Frame   string  `json:"frame"`
	X       float64 `json:"x"`
	Y       float64 `json:"y"`
	Text    string  `json:"text"`
	By      string  `json:"by,omitempty"`
	At      string  `json:"at,omitempty"`
	Done    bool    `json:"done,omitempty"`
	Answer  string  `json:"answer,omitempty"`
	Replies []Reply `json:"replies,omitempty"`
}

// Reply is what somebody said about a note after it was pinned.
type Reply struct {
	By   string `json:"by"`
	Text string `json:"text"`
	At   string `json:"at,omitempty"`
}

// Frame finds a frame by its id.
func (b *Board) Frame(id string) (Frame, bool) {
	for _, f := range b.Frames {
		if f.ID == id {
			return f, true
		}
	}
	return Frame{}, false
}

// SchemaText is both schemas as one JSON text, for `forge dash board schema`.
func SchemaText() []byte {
	var out bytes.Buffer
	out.WriteString("{\n\"board\": ")
	out.Write(bytes.TrimSpace(BoardSchema))
	out.WriteString(",\n\"comments\": ")
	out.Write(bytes.TrimSpace(CommentsSchema))
	out.WriteString("\n}\n")
	return out.Bytes()
}

// Read reads a board folder's board.json, with no check: Check says what is wrong with it.
func Read(dir string) (*Board, error) {
	data, err := readLimited(filepath.Join(dir, BoardName))
	if err != nil {
		return nil, err
	}
	var b Board
	if err := json.Unmarshal(data, &b); err != nil {
		return nil, fmt.Errorf("%s does not read: %w", BoardName, err)
	}
	return &b, nil
}

// ReadComments reads a board's comments.json; none when there is no such file.
func ReadComments(dir string) (*Comments, error) {
	data, err := readLimited(filepath.Join(dir, CommentsName))
	if errors.Is(err, fs.ErrNotExist) {
		return &Comments{Comments: []Comment{}}, nil
	}
	if err != nil {
		return nil, err
	}
	var c Comments
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("%s does not read: %w", CommentsName, err)
	}
	return &c, nil
}

func readLimited(name string) ([]byte, error) {
	f, err := os.Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if info.IsDir() {
		return nil, fmt.Errorf("%s is a folder", filepath.Base(name))
	}
	if info.Size() > MaxFile {
		return nil, fmt.Errorf("%s is over 2 MB", filepath.Base(name))
	}
	return os.ReadFile(name)
}

// Slug is a board's folder name from its name: lower case letters, digits and dashes.
func Slug(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z' || r >= '0' && r <= '9':
			b.WriteRune(r)
			dash = false
		case b.Len() > 0 && !dash:
			b.WriteByte('-')
			dash = true
		}
	}
	slug := strings.Trim(b.String(), "-")
	return strings.TrimRight(slug[:min(len(slug), 64)], "-")
}

// New writes a starter board named name in a new folder of in: board.json with one frame, the
// frame's page, tokens.css, components.css and an empty comments.json. It returns the folder and the
// files written.
func New(in, name string) (string, []string, error) {
	name = strings.TrimSpace(name)
	slug := Slug(name)
	if slug == "" || utf8.RuneCountInString(name) > maxName {
		return "", nil, fmt.Errorf("a board's name needs a letter or a digit, and %d characters at most", maxName)
	}
	abs, err := filepath.Abs(filepath.Join(in, slug))
	if err != nil {
		return "", nil, err
	}
	if list, err := os.ReadDir(abs); err == nil && len(list) > 0 {
		return "", nil, fmt.Errorf("%s is not empty", abs)
	}
	quoted, _ := json.Marshal(name)
	var files []string
	err = fs.WalkDir(starter, "template", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel := strings.TrimPrefix(p, "template/")
		data, err := starter.ReadFile(p)
		if err != nil {
			return err
		}
		if rel == BoardName {
			data = bytes.Replace(data, []byte(`"NAME"`), quoted, 1)
		}
		target := filepath.Join(abs, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(target, data, 0o644); err != nil {
			return err
		}
		files = append(files, path.Clean(rel))
		return nil
	})
	if err != nil {
		return "", nil, err
	}
	return abs, files, nil
}
