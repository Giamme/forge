// Package boards is the format of a design board: a folder in the repository that holds a board's
// pages and components as HTML files, board.json that places the pages as frames, comments.json with
// the notes pinned on them, the stylesheets that they share, tokens.css and components.css, and
// components.json with what is said of the components. A project's design system is a board too, in
// design/system, whose tokens and components the other boards may use. The Design extension draws on
// them, an AI works on them with Design's tools or with the file tools it already has, and git keeps
// their history. Here are the format's schemas, its check, a starter board, and the picture of a frame
// (`forge dash board`).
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
	// ComponentsName says of its components what their markup does not.
	ComponentsName = "components.json"
	// Version is the format's version this app takes.
	Version = 1
	// MaxFile is the most a page, a stylesheet or a .json of a board may weigh: as the app's files.read reads.
	MaxFile = 2 << 20
	// MaxAsset is the most a picture or a font of a board may weigh: as the app takes them (MOST in Design's
	// view/files.js).
	MaxAsset = 20 << 20
	// ShotsDir is where shot puts a frame's picture when not told: a dot folder of the board, which
	// git leaves out and the app never lists.
	ShotsDir = ".shots"
	// DefaultFolder is where boards live in a project, the folder that Design declares.
	DefaultFolder = "design/boards"
	// SystemFolder is a project's design system, the board that the others may use.
	SystemFolder = "design/system"
	// KindSystem is the kind of that board.
	KindSystem = "system"
	// systemPath is how a board says a file of it, from its own folder: no other path leaves that.
	systemPath = "../../system/"
	// maxName is the most characters of a board's name, as its schema says.
	maxName = 80
)

//go:embed board.schema.json
var BoardSchema []byte

//go:embed comments.schema.json
var CommentsSchema []byte

//go:embed components.schema.json
var ComponentsSchema []byte

//go:embed all:template
var starter embed.FS

// ownTokens is the sheet that a board begins with which uses the design system: it says nothing yet.
//
//go:embed own.css
var ownTokens []byte

// Board is board.json.
type Board struct {
	Name     string    `json:"name"`
	About    string    `json:"about,omitempty"`
	Kind     string    `json:"kind,omitempty"`
	System   bool      `json:"system,omitempty"`
	Tokens   string    `json:"tokens,omitempty"`
	Start    string    `json:"start,omitempty"`
	Pages    []Page    `json:"pages,omitempty"`
	Sections []Section `json:"sections,omitempty"`
	Frames   []Frame   `json:"frames"`
}

// Page is one of several canvases of a board.
type Page struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// Section is a labelled area of the canvas.
type Section struct {
	ID     string  `json:"id"`
	Title  string  `json:"title"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  int     `json:"width"`
	Height int     `json:"height"`
	Page   string  `json:"page,omitempty"`
	Note   string  `json:"note,omitempty"`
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
	// Page is the id of the page it stands on, "" for the first.
	Page string `json:"page,omitempty"`
	// Modes are the modes of the tokens it shows, by their group.
	Modes  map[string]string `json:"modes,omitempty"`
	Source *Source           `json:"source,omitempty"`
}

// Source is the code that a frame was imported from, or stands for.
type Source struct {
	URL    string   `json:"url,omitempty"`
	Route  string   `json:"route,omitempty"`
	State  string   `json:"state,omitempty"`
	Files  []string `json:"files,omitempty"`
	Export string   `json:"export,omitempty"`
	Commit string   `json:"commit,omitempty"`
	Hash   string   `json:"hash,omitempty"`
	At     string   `json:"at,omitempty"`
}

// Components is components.json.
type Components struct {
	Components map[string]Component `json:"components"`
}

// Component is what is said of a component beside its markup.
type Component struct {
	About      string              `json:"about,omitempty"`
	Use        string              `json:"use,omitempty"`
	Avoid      string              `json:"avoid,omitempty"`
	Status     string              `json:"status,omitempty"`
	Instead    string              `json:"instead,omitempty"`
	Properties map[string]Property `json:"properties,omitempty"`
	Source     *ComponentSource    `json:"source,omitempty"`
}

// Property is what a copy of a component says for itself.
type Property struct {
	Kind      string `json:"kind"`
	About     string `json:"about,omitempty"`
	Element   string `json:"element,omitempty"`
	Attribute string `json:"attribute,omitempty"`
}

// ComponentSource is the code that a component stands for.
type ComponentSource struct {
	File   string `json:"file,omitempty"`
	Export string `json:"export,omitempty"`
	Import string `json:"import,omitempty"`
	Commit string `json:"commit,omitempty"`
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
	Name    string  `json:"name,omitempty"`
	At      string  `json:"at,omitempty"`
	Done    bool    `json:"done,omitempty"`
	Answer  string  `json:"answer,omitempty"`
	Replies []Reply `json:"replies,omitempty"`
}

// Reply is what somebody said about a note after it was pinned.
type Reply struct {
	By   string `json:"by"`
	Name string `json:"name,omitempty"`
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

// SchemaText is the schemas as one JSON text, for `forge dash board schema`.
func SchemaText() []byte {
	var out bytes.Buffer
	next := "{\n"
	for _, one := range []struct {
		name   string
		schema []byte
	}{{"board", BoardSchema}, {"comments", CommentsSchema}, {"components", ComponentsSchema}} {
		fmt.Fprintf(&out, "%s%q: %s", next, one.name, bytes.TrimSpace(one.schema))
		next = ",\n"
	}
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
// frame's page, tokens.css, components.css and an empty comments.json. Where the project has a design
// system, the board uses it. It returns the folder and the files written.
func New(in, name string) (string, []string, error) {
	name = strings.TrimSpace(name)
	slug := Slug(name)
	if slug == "" || utf8.RuneCountInString(name) > maxName {
		return "", nil, fmt.Errorf("a board's name needs a letter or a digit, and %d characters at most", maxName)
	}
	dir := filepath.Join(in, slug)
	uses := isSystem(systemOf(dir))
	quoted, _ := json.Marshal(name)
	return begin(dir, func(file string, data []byte) []byte {
		switch {
		case file == BoardName:
			data = bytes.Replace(data, []byte(`"NAME"`), quoted, 1)
			if uses {
				data = bytes.Replace(data, []byte(`  "tokens":`), []byte("  \"system\": true,\n  \"tokens\":"), 1)
			}
		case uses && file == "tokens.css":
			data = ownTokens
		case uses && path.Ext(file) == ".html":
			own := []byte(`    <link rel="stylesheet" href="../tokens.css" />`)
			data = bytes.Replace(data, own, append([]byte(`    <link rel="stylesheet" href="../../../system/tokens.css" />
    <link rel="stylesheet" href="../../../system/components.css" />
`), own...), 1)
		}
		return data
	})
}

// NewSystem writes a starter design system named name in dir: board.json with no frame yet, tokens.css,
// components.css and an empty comments.json. It returns the folder and the files written.
func NewSystem(dir, name string) (string, []string, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > maxName {
		return "", nil, fmt.Errorf("a design system's name has 1 to %d characters", maxName)
	}
	quoted, _ := json.Marshal(name)
	return begin(dir, func(file string, data []byte) []byte {
		if file == BoardName {
			return fmt.Appendf(nil, "{\n  \"forge_design_board\": %d,\n  \"kind\": %q,\n  \"name\": %s,\n  \"tokens\": \"tokens.css\",\n  \"frames\": []\n}\n", Version, KindSystem, quoted)
		}
		if strings.HasPrefix(file, "frames/") {
			return nil
		}
		return data
	})
}

// begin writes the files of the starter to a new folder, dir, each as says gives it; nil leaves one out.
func begin(dir string, says func(file string, data []byte) []byte) (string, []string, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", nil, err
	}
	if list, err := os.ReadDir(abs); err == nil && len(list) > 0 {
		return "", nil, fmt.Errorf("%s is not empty", abs)
	}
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
		if data = says(rel, data); data == nil {
			return nil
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

// systemOf is the folder of the design system that the board in dir may use: the one beside the folder of boards.
func systemOf(dir string) string { return filepath.Join(dir, "..", "..", "system") }

// uses says whether the board takes files of the project's design system.
func (b *Board) uses() bool { return b.System && b.Kind != KindSystem }

// place is where a file of the board in dir is on the disk, by its '/' path: the folder it has to stay in, and its path
// there.
func (b *Board) place(dir, name string) (root, rel string) {
	if rest, ok := strings.CutPrefix(name, systemPath); ok && b.uses() {
		return systemOf(dir), rest
	}
	return dir, name
}

// isSystem says that dir holds a design system.
func isSystem(dir string) bool {
	b, err := Read(dir)
	return err == nil && b.Kind == KindSystem
}
