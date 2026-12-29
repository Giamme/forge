package extensions

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"
)

// node is the part of JSON Schema that schema.json uses: the check reads the schema itself, so the
// schema `forge dash ext schema` prints and the rules the app keeps cannot drift apart. A keyword the
// schema uses and this list lacks fails the package's tests (TestSchemaUsesOnlyKnownKeywords).
type node struct {
	Schema               string           `json:"$schema"`
	ID                   string           `json:"$id"`
	Title                string           `json:"title"`
	Description          string           `json:"description"`
	Type                 json.RawMessage  `json:"type"`
	Properties           map[string]*node `json:"properties"`
	Required             []string         `json:"required"`
	AdditionalProperties json.RawMessage  `json:"additionalProperties"`
	PropertyNames        *node            `json:"propertyNames"`
	MaxProperties        *int             `json:"maxProperties"`
	Items                *node            `json:"items"`
	MinItems             *int             `json:"minItems"`
	MaxItems             *int             `json:"maxItems"`
	UniqueItems          bool             `json:"uniqueItems"`
	Pattern              string           `json:"pattern"`
	MinLength            *int             `json:"minLength"`
	MaxLength            *int             `json:"maxLength"`
	Enum                 []any            `json:"enum"`
	Const                json.RawMessage  `json:"const"`
	Minimum              *float64         `json:"minimum"`
	Maximum              *float64         `json:"maximum"`

	types      []string
	additional *node // additionalProperties as a schema
	closed     bool  // additionalProperties: false
	pattern    *regexp.Regexp
	constant   any
}

// knownKeywords are the keywords node reads.
var knownKeywords = map[string]bool{
	"$schema": true, "$id": true, "title": true, "description": true, "type": true, "properties": true,
	"required": true, "additionalProperties": true, "propertyNames": true, "maxProperties": true,
	"items": true, "minItems": true, "maxItems": true, "uniqueItems": true, "pattern": true,
	"minLength": true, "maxLength": true, "enum": true, "const": true, "minimum": true, "maximum": true,
}

func parseSchema(data []byte) (*node, error) {
	var root node
	if err := json.Unmarshal(data, &root); err != nil {
		return nil, fmt.Errorf("the manifest schema does not read: %w", err)
	}
	if err := root.prepare(); err != nil {
		return nil, err
	}
	return &root, nil
}

func (n *node) prepare() error {
	if len(n.Type) > 0 {
		var one string
		if json.Unmarshal(n.Type, &one) == nil {
			n.types = []string{one}
		} else if err := json.Unmarshal(n.Type, &n.types); err != nil {
			return fmt.Errorf("type: %w", err)
		}
	}
	if len(n.AdditionalProperties) > 0 {
		var allowed bool
		if json.Unmarshal(n.AdditionalProperties, &allowed) == nil {
			n.closed = !allowed
		} else {
			n.additional = &node{}
			if err := json.Unmarshal(n.AdditionalProperties, n.additional); err != nil {
				return fmt.Errorf("additionalProperties: %w", err)
			}
		}
	}
	if n.Pattern != "" {
		re, err := regexp.Compile(n.Pattern)
		if err != nil {
			return fmt.Errorf("pattern %q: %w", n.Pattern, err)
		}
		n.pattern = re
	}
	if len(n.Const) > 0 {
		n.constant = decode(n.Const)
	}
	for i, v := range n.Enum {
		raw, _ := json.Marshal(v)
		n.Enum[i] = decode(raw)
	}
	for _, child := range []*node{n.additional, n.PropertyNames, n.Items} {
		if child != nil {
			if err := child.prepare(); err != nil {
				return err
			}
		}
	}
	for _, child := range n.Properties {
		if err := child.prepare(); err != nil {
			return err
		}
	}
	return nil
}

// decode reads JSON with numbers kept as json.Number, so 1 and 1.0 and 1e0 compare as numbers.
// byteOrderMark is what some editors, and PowerShell, put in front of a UTF-8 text: no part of the JSON after it.
var byteOrderMark = []byte("\xef\xbb\xbf")

func decode(raw []byte) any {
	d := json.NewDecoder(bytes.NewReader(bytes.TrimPrefix(raw, byteOrderMark)))
	d.UseNumber()
	var v any
	if d.Decode(&v) != nil {
		return nil
	}
	return v
}

// notJSON says why data is not JSON, with its line: the mistakes a hand makes most in words that say what to do.
func notJSON(file string, data []byte) Problem {
	data = bytes.TrimPrefix(data, byteOrderMark)
	p := Problem{File: file, Problem: "it is not JSON"}
	if len(bytes.TrimSpace(data)) == 0 {
		p.Problem = "it is empty"
		return p
	}
	if bytes.HasPrefix(data, []byte{0xff, 0xfe}) || bytes.HasPrefix(data, []byte{0xfe, 0xff}) {
		p.Problem, p.Fix = "it is written in UTF-16", "save it as UTF-8"
		return p
	}
	var probe any
	err := json.Unmarshal(data, &probe)
	var syntax *json.SyntaxError
	if !errors.As(err, &syntax) {
		if err != nil {
			p.Problem = "it is not JSON: " + err.Error()
		}
		return p
	}
	at := min(int(syntax.Offset), len(data)) // the byte it stumbled over is the one before
	p.Line = 1 + bytes.Count(data[:at], []byte("\n"))
	p.Problem = "it is not JSON: " + syntax.Error()
	if at == 0 {
		return p
	}
	before := bytes.TrimRight(data[:at-1], " \t\r\n")
	switch c := data[at-1]; {
	case (c == '}' || c == ']') && bytes.HasSuffix(before, []byte(",")):
		p.Problem = fmt.Sprintf("it is not JSON: a comma stands before the closing %c", c)
		p.Line, p.Fix = 1+bytes.Count(before, []byte("\n")), "take that comma out"
	case c == '/' || c == '#':
		p.Problem, p.Fix = "it is not JSON: it has a comment, and JSON takes none", "take the comment out"
	case c == '\'' || c == '`':
		p.Problem, p.Fix = fmt.Sprintf("it is not JSON: %c stands where a text begins", c), `write every text and name between " and "`
	case c == '"' && len(before) > 0 && bytes.ContainsAny(before[len(before)-1:], `"}]0123456789el`): // after a text, a list, a number, true, false or null
		p.Problem = "it is not JSON: a comma is missing"
		p.Line, p.Fix = 1+bytes.Count(before, []byte("\n")), "put a comma at the end of the line"
	}
	return p
}

// twice says which names stand more than once in one object of data: JSON takes the last of them without a word, so
// what the app takes would not be what one reads.
func twice(file string, data []byte) []Problem {
	type level struct {
		path  string
		names map[string]bool // of an object; nil in a list
		next  int             // the place in a list
	}
	var problems []Problem
	var open []level
	d := json.NewDecoder(bytes.NewReader(bytes.TrimPrefix(data, byteOrderMark)))
	name, named := "", false // the name read, whose value comes next
	for {
		token, err := d.Token()
		if err != nil {
			return problems
		}
		if text, ok := token.(string); ok && !named && len(open) > 0 && open[len(open)-1].names != nil {
			in := open[len(open)-1]
			if in.names[text] {
				problems = append(problems, Problem{File: file, Field: pointer(in.path, text), Problem: "it stands there more than once, and only the last would count", Fix: "join them into one"})
			}
			in.names[text], name, named = true, text, true
			continue
		}
		path := ""
		if len(open) > 0 {
			in := &open[len(open)-1]
			if path = pointer(in.path, name); in.names == nil {
				path = pointer(in.path, in.next)
			}
			if token != json.Delim('}') && token != json.Delim(']') {
				in.next++
			}
		}
		named = false
		switch token {
		case json.Delim('{'):
			open = append(open, level{path: path, names: map[string]bool{}})
		case json.Delim('['):
			open = append(open, level{path: path})
		case json.Delim('}'), json.Delim(']'):
			open = open[:len(open)-1]
		}
	}
}

// pointer extends a JSON pointer (RFC 6901) by one step.
func pointer(base string, step any) string {
	s := fmt.Sprint(step)
	s = strings.ReplaceAll(s, "~", "~0")
	s = strings.ReplaceAll(s, "/", "~1")
	return base + "/" + s
}

// validate adds to problems what is wrong with v at path.
func (n *node) validate(v any, path string, problems *[]Problem) {
	add := func(problem, fix string) {
		*problems = append(*problems, Problem{File: ManifestName, Field: path, Problem: problem, Fix: fix})
	}
	if len(n.types) > 0 && !hasType(v, n.types) {
		add(fmt.Sprintf("it must be %s, not %s", typeWords(n.types), kindOf(v)), "")
		return
	}
	if n.constant != nil && !equal(v, n.constant) {
		raw, _ := json.Marshal(n.constant)
		add(fmt.Sprintf("it must be %s", raw), fmt.Sprintf("set it to %s", raw))
		return
	}
	if len(n.Enum) > 0 {
		found := false
		for _, e := range n.Enum {
			found = found || equal(v, e)
		}
		if !found {
			words := make([]string, len(n.Enum))
			for i, e := range n.Enum {
				raw, _ := json.Marshal(e)
				words[i] = string(raw)
			}
			add("it must be one of "+strings.Join(words, ", "), "")
			return
		}
	}
	switch value := v.(type) {
	case string:
		length := utf8.RuneCountInString(value)
		if n.MinLength != nil && length < *n.MinLength {
			if *n.MinLength == 1 {
				add("it is empty", "write some text")
			} else {
				add(fmt.Sprintf("it is shorter than %d characters", *n.MinLength), "")
			}
		}
		if n.MaxLength != nil && length > *n.MaxLength {
			add(fmt.Sprintf("it is longer than %d characters", *n.MaxLength), "shorten it")
		}
		if n.pattern != nil && !n.pattern.MatchString(value) {
			add(fmt.Sprintf("%q does not match %s", value, n.Pattern), patternFix(n.Pattern))
		}
	case json.Number:
		f, err := value.Float64()
		if err != nil {
			add("it is not a number", "")
			return
		}
		if n.Minimum != nil && f < *n.Minimum {
			add(fmt.Sprintf("it is below %g", *n.Minimum), "")
		}
		if n.Maximum != nil && f > *n.Maximum {
			add(fmt.Sprintf("it is above %g", *n.Maximum), "")
		}
	case []any:
		if n.MinItems != nil && len(value) < *n.MinItems {
			add(fmt.Sprintf("it needs at least %d entries", *n.MinItems), "")
		}
		if n.MaxItems != nil && len(value) > *n.MaxItems {
			add(fmt.Sprintf("it has %d entries; %d is the most", len(value), *n.MaxItems), "")
		}
		if n.UniqueItems {
			for i := range value {
				for j := 0; j < i; j++ {
					if equal(value[i], value[j]) {
						add(fmt.Sprintf("entries %d and %d are the same", j, i), "remove one of them")
					}
				}
			}
		}
		if n.Items != nil {
			for i, item := range value {
				n.Items.validate(item, pointer(path, i), problems)
			}
		}
	case map[string]any:
		for _, key := range n.Required {
			if _, ok := value[key]; !ok {
				child := n.Properties[key]
				fix := fmt.Sprintf("add %q", key)
				if child != nil && child.Description != "" {
					fix += ": " + strings.TrimSuffix(child.Description, ".")
				}
				*problems = append(*problems, Problem{File: ManifestName, Field: pointer(path, key), Problem: "it is missing", Fix: fix})
			}
		}
		if n.MaxProperties != nil && len(value) > *n.MaxProperties {
			add(fmt.Sprintf("it has %d entries; %d is the most", len(value), *n.MaxProperties), "")
		}
		keys := make([]string, 0, len(value))
		for key := range value {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			at := pointer(path, key)
			if n.PropertyNames != nil && n.PropertyNames.pattern != nil && !n.PropertyNames.pattern.MatchString(key) {
				*problems = append(*problems, Problem{File: ManifestName, Field: at,
					Problem: fmt.Sprintf("the name %q does not match %s", key, n.PropertyNames.Pattern), Fix: patternFix(n.PropertyNames.Pattern)})
				continue
			}
			if child, ok := n.Properties[key]; ok {
				child.validate(value[key], at, problems)
				continue
			}
			if n.additional != nil {
				n.additional.validate(value[key], at, problems)
				continue
			}
			if n.closed {
				fix := "remove it: every field not in the schema is refused (forge dash ext schema)"
				if near := nearest(key, n.Properties); near != "" {
					fix = fmt.Sprintf("did you mean %q? Otherwise remove it (forge dash ext schema lists every field)", near)
				}
				*problems = append(*problems, Problem{File: ManifestName, Field: at, Problem: "it is not a field of " + where(path), Fix: fix})
			}
		}
	}
}

func where(path string) string {
	if path == "" {
		return "the manifest"
	}
	return path
}

func hasType(v any, types []string) bool {
	for _, t := range types {
		switch t {
		case "object":
			if _, ok := v.(map[string]any); ok {
				return true
			}
		case "array":
			if _, ok := v.([]any); ok {
				return true
			}
		case "string":
			if _, ok := v.(string); ok {
				return true
			}
		case "boolean":
			if _, ok := v.(bool); ok {
				return true
			}
		case "null":
			if v == nil {
				return true
			}
		case "number":
			if _, ok := v.(json.Number); ok {
				return true
			}
		case "integer":
			if n, ok := v.(json.Number); ok {
				if f, err := n.Float64(); err == nil && f == math.Trunc(f) {
					return true
				}
			}
		}
	}
	return false
}

func kindOf(v any) string {
	switch v.(type) {
	case map[string]any:
		return "an object"
	case []any:
		return "a list"
	case string:
		return "text"
	case bool:
		return "true or false"
	case json.Number:
		return "a number"
	case nil:
		return "null"
	}
	return "something else"
}

func typeWords(types []string) string {
	words := make([]string, len(types))
	for i, t := range types {
		switch t {
		case "object":
			words[i] = "an object"
		case "array":
			words[i] = "a list"
		case "string":
			words[i] = "text"
		case "boolean":
			words[i] = "true or false"
		case "integer":
			words[i] = "a whole number"
		case "number":
			words[i] = "a number"
		default:
			words[i] = t
		}
	}
	return strings.Join(words, " or ")
}

// equal compares two decoded JSON values; numbers compare by value.
func equal(a, b any) bool {
	if x, ok := a.(json.Number); ok {
		y, ok := b.(json.Number)
		if !ok {
			return false
		}
		fx, ex := x.Float64()
		fy, ey := y.Float64()
		return ex == nil && ey == nil && fx == fy
	}
	ra, _ := json.Marshal(a)
	rb, _ := json.Marshal(b)
	return bytes.Equal(ra, rb)
}

// patternFix says in words what the schema's common patterns want.
func patternFix(pattern string) string {
	switch pattern {
	case `^[a-z][a-z0-9-]{1,31}$`:
		return "use 2 to 32 lower-case letters, digits and '-', starting with a letter"
	case `^[a-z][a-z0-9-]{0,31}$`:
		return "use 1 to 32 lower-case letters, digits and '-', starting with a letter"
	case `^[a-z][a-z0-9_]{0,31}$`:
		return "use 1 to 32 lower-case letters, digits and '_', starting with a letter"
	case `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.html$`:
		return "name an .html file inside the extension's folder, with '/' between folders"
	case `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*\.json$`:
		return "name a .json file inside the extension's folder, with '/' between folders"
	case `^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$`:
		return "name a path relative to the folder, with '/' between folders and no '..'"
	case `^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`:
		return "write a host name only, in lower case, such as api.example.com: no scheme, port or path"
	case `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`:
		return "write the program's bare name, such as gh: no path"
	case `^/[^\s?#]*$`:
		return "write the path alone, such as /api/version: it starts with '/', and has no host, '?' or '#'"
	}
	return ""
}

// nearest is the known field closest to key, when it is close enough to be a misspelling.
func nearest(key string, known map[string]*node) string {
	names := make([]string, 0, len(known))
	for name := range known {
		names = append(names, name)
	}
	sort.Strings(names)
	best, bestDistance := "", 3
	for _, name := range names {
		if d := distance(strings.ToLower(key), name); d < bestDistance {
			best, bestDistance = name, d
		}
	}
	return best
}

func distance(a, b string) int {
	ra, rb := []rune(a), []rune(b)
	prev := make([]int, len(rb)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(ra); i++ {
		cur := make([]int, len(rb)+1)
		cur[0] = i
		for j := 1; j <= len(rb); j++ {
			cost := 1
			if ra[i-1] == rb[j-1] {
				cost = 0
			}
			cur[j] = min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
		}
		prev = cur
	}
	return prev[len(rb)]
}

// Validator checks a JSON file against a schema written in the subset node reads: the design board's
// files use it, so their check and the schema `forge dash board schema` prints cannot drift either.
type Validator struct {
	root           *node
	file, printing string
}

// NewValidator reads schema; its problems name file, and printing, the command that prints the schema.
func NewValidator(schema []byte, file, printing string) (*Validator, error) {
	root, err := parseSchema(schema)
	if err != nil {
		return nil, err
	}
	return &Validator{root: root, file: file, printing: printing}, nil
}

// Validate says what is wrong with data: not JSON (with its line), or each place the schema refuses.
// The value is nil when data is not JSON.
func (v *Validator) Validate(data []byte) (any, []Problem) {
	value := decode(data)
	if value == nil {
		return nil, []Problem{notJSON(v.file, data)}
	}
	problems := twice(v.file, data)
	v.root.validate(value, "", &problems)
	for i := range problems {
		problems[i].File = v.file
		problems[i].Problem = strings.Replace(problems[i].Problem, "of the manifest", "of "+v.file, 1)
		problems[i].Fix = strings.Replace(problems[i].Fix, "forge dash ext schema", v.printing, 1)
	}
	return value, problems
}
