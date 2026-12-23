// Package themes knows the app's theme files: the schema a theme keeps to (schema.json, written by the
// page's tests from the page's own rules, so both check alike), the check a file passes before the app
// takes it, and the themes folder beside the settings, where a person or a model can drop a theme for
// the app to offer (Settings, Themes). `forge dash theme` is its command line.
package themes

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

//go:embed schema.json
var SchemaJSON []byte

// Schema is the part of schema.json the check reads.
type Schema struct {
	Version int `json:"version"`
	Colours []struct {
		Name  string `json:"name"`
		Dark  string `json:"dark"`
		Light string `json:"light"`
	} `json:"colours"`
	Shared []struct {
		Name    string   `json:"name"`
		Kind    string   `json:"kind"`
		Default string   `json:"default"`
		Min     *float64 `json:"min"`
		Max     *float64 `json:"max"`
		Options []string `json:"options"`
	} `json:"shared"`
	Patterns map[string]string `json:"patterns"`
	Contrast struct {
		Min   float64 `json:"min"`
		Pairs []struct {
			Text   string `json:"text"`
			Ground string `json:"ground"`
		} `json:"pairs"`
	} `json:"contrast"`
}

// Load reads the embedded schema.
func Load() (*Schema, error) {
	var s Schema
	if err := json.Unmarshal(SchemaJSON, &s); err != nil {
		return nil, fmt.Errorf("the theme schema does not read: %w", err)
	}
	return &s, nil
}

// MaxFile is the largest theme file the app reads.
const MaxFile = 256 << 10

var forbidden = regexp.MustCompile(`[;{}<>\\]`)

// Result is what a check found: problems stop the app from taking the file; warnings do not.
type Result struct {
	Name     string   `json:"name,omitempty"`
	Problems []string `json:"problems"`
	Warnings []string `json:"warnings"`
}

// OK says the app would take the file.
func (r Result) OK() bool { return len(r.Problems) == 0 }

// Check reads a theme file as the page's Import does, and says what is wrong with it.
func (s *Schema) Check(data []byte) Result {
	r := Result{Problems: []string{}, Warnings: []string{}}
	if len(data) > MaxFile {
		r.Problems = append(r.Problems, fmt.Sprintf("the file is over %d KB", MaxFile>>10))
		return r
	}
	var file map[string]json.RawMessage
	if err := json.Unmarshal(data, &file); err != nil {
		r.Problems = append(r.Problems, "it is not a JSON object: "+err.Error())
		return r
	}
	var version int
	if raw, ok := file["forge_dash_theme"]; !ok || json.Unmarshal(raw, &version) != nil || version < 1 || version > s.Version {
		r.Problems = append(r.Problems, fmt.Sprintf(`"forge_dash_theme" must be a number from 1 to %d`, s.Version))
	}
	var name string
	if raw, ok := file["name"]; !ok || json.Unmarshal(raw, &name) != nil || strings.TrimSpace(name) == "" || len([]rune(name)) > 60 {
		r.Problems = append(r.Problems, `"name" must be text of 1 to 60 characters`)
	}
	r.Name = strings.TrimSpace(name)
	if raw, ok := file["about"]; ok {
		var about string
		if json.Unmarshal(raw, &about) != nil {
			r.Problems = append(r.Problems, `"about" must be text`)
		}
	}
	for key := range file {
		switch key {
		case "forge_dash_theme", "name", "about", "dark", "light", "shared":
		default:
			r.Warnings = append(r.Warnings, fmt.Sprintf("%q is not part of a theme and is left out", key))
		}
	}
	colours := map[string]bool{}
	for _, c := range s.Colours {
		colours[c.Name] = true
	}
	modes := map[string]map[string]string{}
	for _, mode := range []string{"dark", "light"} {
		values := s.readMap(file, mode, &r)
		for key, value := range values {
			if !colours[key] {
				r.Problems = append(r.Problems, fmt.Sprintf("%s.%s: there is no colour token by that name", mode, key))
				continue
			}
			if !s.matches("colour", value) {
				r.Problems = append(r.Problems, fmt.Sprintf("%s.%s: %q is not a colour the app takes (#rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba(), hsl() or hsla())", mode, key, value))
			}
		}
		modes[mode] = values
	}
	shared := s.readMap(file, "shared", &r)
	keys := make([]string, 0, len(shared))
	for key := range shared {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		if problem := s.sharedProblem(key, shared[key]); problem != "" {
			r.Problems = append(r.Problems, "shared."+key+": "+problem)
		}
	}
	r.Warnings = append(r.Warnings, s.lowContrast(modes)...)
	sort.Strings(r.Problems)
	return r
}

func (s *Schema) readMap(file map[string]json.RawMessage, key string, r *Result) map[string]string {
	raw, ok := file[key]
	if !ok {
		return map[string]string{}
	}
	var values map[string]string
	if err := json.Unmarshal(raw, &values); err != nil {
		r.Problems = append(r.Problems, fmt.Sprintf("%q must be an object of text values", key))
		return map[string]string{}
	}
	return values
}

// closed says every bracket and quote of a value has its other half: without it, it takes the rules after it
// along. The page's validValue has the same check.
func closed(value string) bool {
	open, quote := 0, rune(0)
	for _, c := range value {
		switch {
		case quote != 0:
			if c == quote {
				quote = 0
			}
		case c == '"' || c == '\'':
			quote = c
		case c == '(':
			open++
		case c == ')':
			if open--; open < 0 {
				return false
			}
		}
	}
	return open == 0 && quote == 0
}

func (s *Schema) matches(kind, value string) bool {
	pattern, ok := s.Patterns[kind]
	if !ok || forbidden.MatchString(value) || !closed(value) {
		return false
	}
	re, err := regexp.Compile(pattern)
	return err == nil && re.MatchString(strings.TrimSpace(value))
}

func (s *Schema) sharedProblem(key, value string) string {
	for _, t := range s.Shared {
		if t.Name != key {
			continue
		}
		if !s.matches(t.Kind, value) {
			return fmt.Sprintf("%q is not a %s value (the default is %q)", value, t.Kind, t.Default)
		}
		v := strings.TrimSpace(value)
		if len(t.Options) > 0 {
			for _, o := range t.Options {
				if o == v {
					return ""
				}
			}
			return fmt.Sprintf("%q is not one of %s", value, strings.Join(t.Options, ", "))
		}
		if t.Min != nil && t.Max != nil {
			n := 0.0
			if v != "normal" {
				parsed, err := strconv.ParseFloat(strings.TrimRight(v, "pxem"), 64)
				if err != nil {
					return fmt.Sprintf("%q is not a number", value)
				}
				n = parsed
			}
			if n < *t.Min || n > *t.Max {
				return fmt.Sprintf("%q is outside %g to %g", value, *t.Min, *t.Max)
			}
		}
		return ""
	}
	return "there is no shared token by that name"
}

// lowContrast lists the text colours that read below the schema's minimum on their ground, in each
// mode, with Forge's defaults where the theme sets none. Only hex colours are measured.
func (s *Schema) lowContrast(modes map[string]map[string]string) []string {
	var out []string
	for _, mode := range []string{"dark", "light"} {
		value := func(name string) string {
			if v, ok := modes[mode][name]; ok {
				return v
			}
			for _, c := range s.Colours {
				if c.Name == name {
					if mode == "dark" {
						return c.Dark
					}
					return c.Light
				}
			}
			return ""
		}
		for _, p := range s.Contrast.Pairs {
			_, textOwn := modes[mode][p.Text]
			_, groundOwn := modes[mode][p.Ground]
			if !textOwn && !groundOwn {
				continue // Forge's own pairs pass its tests
			}
			ratio, ok := Contrast(value(p.Text), value(p.Ground))
			if ok && ratio < s.Contrast.Min {
				out = append(out, fmt.Sprintf("%s: %s on %s reads %.2f:1, under %.1f:1", mode, p.Text, p.Ground, ratio, s.Contrast.Min))
			}
		}
	}
	return out
}

// Contrast is the WCAG 2 contrast of two hex colours (#rgb, #rrggbb, #rrggbbaa; alpha left out).
func Contrast(a, b string) (float64, bool) {
	la, ok1 := luminance(a)
	lb, ok2 := luminance(b)
	if !ok1 || !ok2 {
		return 0, false
	}
	hi, lo := math.Max(la, lb), math.Min(la, lb)
	return (hi + 0.05) / (lo + 0.05), true
}

func luminance(colour string) (float64, bool) {
	hex := strings.TrimPrefix(strings.TrimSpace(colour), "#")
	if len(hex) == 3 {
		hex = string([]byte{hex[0], hex[0], hex[1], hex[1], hex[2], hex[2]})
	}
	if len(hex) != 6 && len(hex) != 8 {
		return 0, false
	}
	var rgb [3]float64
	for i := range rgb {
		n, err := strconv.ParseUint(hex[2*i:2*i+2], 16, 8)
		if err != nil {
			return 0, false
		}
		c := float64(n) / 255
		if c <= 0.04045 {
			rgb[i] = c / 12.92
		} else {
			rgb[i] = math.Pow((c+0.055)/1.055, 2.4)
		}
	}
	return 0.2126*rgb[0] + 0.7152*rgb[1] + 0.0722*rgb[2], true
}

// Dir is the themes folder: beside the settings file.
func Dir(prefsPath string) string {
	return filepath.Join(filepath.Dir(prefsPath), "themes")
}

// File is a theme file in the themes folder, as the page reads it.
type File struct {
	Name     string   `json:"name"`
	Text     string   `json:"text,omitempty"`
	Modified int64    `json:"modified"`
	Problems []string `json:"problems,omitempty"`
}

// MaxFiles is how many theme files the folder offers.
const MaxFiles = 100

// List reads the themes folder: each *.json file in it (no deeper), with its text when it passes the
// check, else what is wrong with it. A missing folder is an empty list.
func (s *Schema) List(dir string) ([]File, error) {
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return []File{}, nil
	}
	if err != nil {
		return nil, err
	}
	files := []File{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".json") || len(files) >= MaxFiles {
			continue
		}
		info, err := e.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		f := File{Name: e.Name(), Modified: info.ModTime().Unix()}
		if info.Size() > MaxFile {
			f.Problems = []string{fmt.Sprintf("the file is over %d KB", MaxFile>>10)}
		} else if data, err := os.ReadFile(filepath.Join(dir, e.Name())); err != nil {
			f.Problems = []string{"it cannot be read: " + err.Error()}
		} else if r := s.Check(data); !r.OK() {
			f.Problems = r.Problems
		} else {
			f.Text = string(data)
		}
		files = append(files, f)
	}
	sort.Slice(files, func(i, j int) bool { return files[i].Name < files[j].Name })
	return files, nil
}
