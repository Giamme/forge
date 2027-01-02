package extensions

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// The starters `forge dash ext new` writes. __ID__ and __NAME__ are filled in, escaped for each file's kind. all: takes in the
// folder that is named __ID__, too.
//
//go:embed all:templates
var templateFiles embed.FS

// Templates names the starters: panel is a manifest, one panel that lists the runs and one action that
// reads; app is an app of its own, with a document in the project, an AI beside it and tools for it.
var Templates = []string{"panel", "app"}

//go:embed kit/components.json
var componentsJSON []byte

// IDPattern is what an extension's id must match (the schema says the same).
var IDPattern = regexp.MustCompile(`^[a-z][a-z0-9-]{1,31}$`)

// plainLetters are the Latin letters with a mark, or joined, as plain ones: "Attività" is "attivita".
var plainLetters = func() *strings.Replacer {
	var pairs []string
	for plain, marked := range map[string]string{
		"a": "àáâãäåāăą", "c": "çćĉċč", "d": "ďđð", "e": "èéêëēĕėęě", "g": "ĝğġģ", "h": "ĥħ", "i": "ìíîïĩīĭįı", "j": "ĵ", "k": "ķ", "l": "ĺļľŀł",
		"n": "ñńņňŉ", "o": "òóôõöøōŏő", "r": "ŕŗř", "s": "śŝşšș", "t": "ţťŧț", "u": "ùúûüũūŭůűų", "w": "ŵ", "y": "ýÿŷ", "z": "źżž",
		"ae": "æ", "oe": "œ", "ss": "ß", "th": "þ",
	} {
		for _, r := range marked {
			pairs = append(pairs, string(r), plain)
		}
	}
	return strings.NewReplacer(pairs...)
}()

// IDFor turns a name a person typed ("GitHub viewer") into an id the manifest takes ("github-viewer"),
// or "" when nothing of it is left.
func IDFor(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range plainLetters.Replace(strings.ToLower(name)) {
		switch {
		case r >= 0x300 && r <= 0x36f: // a mark of the letter before it
		case r >= 'a' && r <= 'z' || r >= '0' && r <= '9':
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			dash = false
			b.WriteRune(r)
		default:
			dash = true
		}
	}
	id := strings.TrimLeft(b.String(), "0123456789-")
	if len(id) > 32 {
		id = strings.TrimRight(id[:32], "-")
	}
	if !IDPattern.MatchString(id) {
		return ""
	}
	return id
}

// ErrExists is New's error when the folder is there and not empty.
var ErrExists = errors.New("the folder is there already and is not empty")

// New writes a starter (one of Templates, the first when template is "") for an extension called name into
// dir/<its id>, and returns that folder and the files it wrote, by their names in it.
func New(dir, name, template string) (string, []string, error) {
	if template == "" {
		template = Templates[0]
	}
	if !slices.Contains(Templates, template) {
		return "", nil, fmt.Errorf("there is no starter called %q: it is %s", template, strings.Join(Templates, " or "))
	}
	name = strings.TrimSpace(name)
	if name == "" || len([]rune(name)) > 60 || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		return "", nil, errors.New("the name is 1 to 60 characters on one line")
	}
	id := IDFor(name)
	if id == "" {
		return "", nil, fmt.Errorf("%q gives no id, which is 2 to 32 letters from a to z, digits and dashes, the first a letter: name it so, and write the name you want into its manifest afterwards", name)
	}
	if name == id {
		name = strings.ToUpper(id[:1]) + strings.ReplaceAll(id[1:], "-", " ")
	}
	to := filepath.Join(dir, id)
	if entries, err := os.ReadDir(to); err == nil && len(entries) > 0 {
		return to, nil, fmt.Errorf("%s: %w", to, ErrExists)
	}
	if err := os.MkdirAll(to, 0o755); err != nil {
		return to, nil, err
	}
	nameJSON, _ := json.Marshal(name)
	fill := map[string]*strings.Replacer{
		".json": strings.NewReplacer("__ID__", id, "__NAME__", string(nameJSON[1:len(nameJSON)-1])),
		".html": strings.NewReplacer("__ID__", id, "__NAME__", html.EscapeString(name)),
		"":      strings.NewReplacer("__ID__", id, "__NAME__", name),
	}
	var wrote []string
	from := "templates/" + template
	err := fs.WalkDir(templateFiles, from, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := templateFiles.ReadFile(p)
		if err != nil {
			return err
		}
		replacer, ok := fill[path.Ext(p)]
		if !ok {
			replacer = fill[""]
		}
		rel := strings.ReplaceAll(strings.TrimPrefix(p, from+"/"), "__ID__", id) // the folder of its skill
		target := filepath.Join(to, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(target, []byte(replacer.Replace(string(data))), 0o644); err != nil {
			return err
		}
		wrote = append(wrote, rel)
		return nil
	})
	return to, wrote, err
}

// SchemaText is what `forge dash ext schema` prints: everything an author (or a model) needs to write
// an extension, as one JSON text. manifest is forge-extension.json's schema (Contract 1), slots the places in
// the app's own panels a piece may show (Contract 10), bridge the method table the app's page and broker
// share (Contract 2), kit the kit's elements (Contract 4), icons the names of its icons.
func SchemaText() []byte {
	text, _ := json.MarshalIndent(struct {
		Version  int             `json:"forge_dash_extension"`
		Manifest json.RawMessage `json:"manifest"`
		Slots    []Slot          `json:"slots"`
		Bridge   json.RawMessage `json:"bridge"`
		Kit      json.RawMessage `json:"kit"`
		Icons    string          `json:"icons"`
	}{Version, SchemaJSON, Slots, apiJSON, componentsJSON, strings.Join(IconNames, " ")}, "", "  ")
	return append(text, '\n')
}

// KitTypes is the kit's forge-kit.d.ts, for an extension written in TypeScript: its pages load the kit from the app, so
// the tools that check and build it have no file to read the types from.
func KitTypes() []byte {
	text, _ := fs.ReadFile(Kit, "forge-kit.d.ts")
	return text
}
