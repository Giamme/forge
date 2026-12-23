package boards

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// Result is a board's check: problems keep Design from showing it as it was meant; warnings are
// things that are likely mistakes.
type Result struct {
	Board    *Board               `json:"-"`
	Problems []extensions.Problem `json:"problems"`
	Warnings []extensions.Problem `json:"warnings"`
}

// OK says whether the board has no problems.
func (r Result) OK() bool { return len(r.Problems) == 0 }

type checker struct {
	dir      string
	board    *Board
	result   *Result
	frames   map[string]Frame // the first frame that shows a page, by the page's file
	resource map[string]bool  // the board's files already looked at, as CSS
}

func (c *checker) problem(file, field string, line int, problem, fix string) {
	c.result.Problems = append(c.result.Problems, extensions.Problem{File: file, Field: field, Line: line, Problem: problem, Fix: fix})
}

func (c *checker) warning(file, field string, line int, problem, fix string) {
	c.result.Warnings = append(c.result.Warnings, extensions.Problem{File: file, Field: field, Line: line, Problem: problem, Fix: fix})
}

// Check reads the board in dir and says what is wrong with it: board.json and comments.json against
// their schemas, pages and tokens that are there, ids that match, and what each page and component
// loads and links to. Design shows them with no network and only the board's own files, so a page
// that loads anything else is a problem here rather than a blank spot there.
func Check(dir string) Result {
	r := Result{Problems: []extensions.Problem{}, Warnings: []extensions.Problem{}}
	c := &checker{dir: dir, result: &r, frames: map[string]Frame{}, resource: map[string]bool{}}
	c.board = c.readBoard()
	if c.board != nil {
		r.Board = c.board
		c.checkFrames()
		c.checkComponents()
		c.checkComments()
		c.unlisted()
	}
	order := func(list []extensions.Problem) {
		sort.SliceStable(list, func(i, j int) bool {
			a, b := list[i], list[j]
			if a.File != b.File {
				return rank(a.File) < rank(b.File) || rank(a.File) == rank(b.File) && a.File < b.File
			}
			if a.Line != b.Line {
				return a.Line < b.Line
			}
			return a.Field < b.Field
		})
	}
	order(r.Problems)
	order(r.Warnings)
	return r
}

func rank(file string) int {
	switch file {
	case BoardName:
		return 0
	case CommentsName:
		return 1
	}
	return 2
}

func (c *checker) readBoard() *Board {
	data, err := readLimited(filepath.Join(c.dir, BoardName))
	if errors.Is(err, fs.ErrNotExist) {
		c.problem(BoardName, "", 0, "there is no "+BoardName+" in the folder", "forge dash board new NAME writes a starter board")
		return nil
	}
	if err != nil {
		c.problem(BoardName, "", 0, err.Error(), "")
		return nil
	}
	v, err := extensions.NewValidator(BoardSchema, BoardName, "forge dash board schema")
	if err != nil {
		c.problem(BoardName, "", 0, err.Error(), "")
		return nil
	}
	if object, ok := decodeObject(data); ok {
		if n, ok := object["forge_design_board"].(json.Number); ok && n.String() != fmt.Sprint(Version) {
			c.problem(BoardName, "/forge_design_board", 0, fmt.Sprintf("this app takes version %d of the board format, not %s", Version, n), "update the app")
			return nil
		}
	}
	value, problems := v.Validate(data)
	c.result.Problems = append(c.result.Problems, problems...)
	if value == nil {
		return nil
	}
	var b Board
	if err := json.Unmarshal(data, &b); err != nil {
		if len(problems) == 0 {
			c.problem(BoardName, "", 0, "it does not read as a board: "+err.Error(), "")
		}
		return nil
	}
	return &b
}

func decodeObject(data []byte) (map[string]any, bool) {
	d := json.NewDecoder(strings.NewReader(string(data)))
	d.UseNumber()
	var object map[string]any
	if d.Decode(&object) != nil {
		return nil, false
	}
	return object, true
}

func field(i int, name string) string {
	if name == "" {
		return fmt.Sprintf("/frames/%d", i)
	}
	return fmt.Sprintf("/frames/%d/%s", i, name)
}

// boardFile says what is wrong with a file of the board named by its '/' path: missing, a folder, a
// link out of the board, too big, a dot file.
func (c *checker) boardFile(name string) string {
	if !fs.ValidPath(name) || extensions.DotPart(name) {
		return "is not a path inside the board's folder"
	}
	real, err := extensions.Inside(c.dir, filepath.FromSlash(name))
	if errors.Is(err, fs.ErrNotExist) {
		return "is not in the board's folder"
	}
	if err != nil {
		return "leads out of the board's folder through a link"
	}
	info, err := os.Stat(real)
	if err != nil {
		return "is not in the board's folder"
	}
	if info.IsDir() {
		return "is a folder, not a file"
	}
	if info.Size() > MaxFile {
		return "is over 2 MB"
	}
	return ""
}

func (c *checker) checkFrames() {
	b := c.board
	type size struct {
		file          string
		width, height int
	}
	sizes := map[size]string{}
	ids := map[string]int{}
	for i, f := range b.Frames {
		if j, seen := ids[f.ID]; seen {
			c.problem(BoardName, field(i, "id"), 0, fmt.Sprintf("frame %d has the id %q too", j, f.ID), "give each frame its own id")
			continue
		}
		ids[f.ID] = i
		// A page may stand on the board at several sizes; twice at one is a slip.
		shown := size{f.File, f.Width, f.Height}
		if other, twice := sizes[shown]; twice {
			c.warning(BoardName, field(i, "file"), 0, fmt.Sprintf("the frame %q shows %s at %d x %d too", other, f.File, f.Width, f.Height),
				"give it another size, or a page of its own")
			continue
		}
		sizes[shown] = f.ID
		if _, seen := c.frames[f.File]; seen {
			continue
		}
		if why := c.boardFile(f.File); why != "" {
			c.problem(BoardName, field(i, "file"), 0, fmt.Sprintf("%s %s", f.File, why), "write the frame's page there, or fix the path")
			continue
		}
		c.frames[f.File] = f
	}
	if b.Start != "" {
		if _, ok := ids[b.Start]; !ok {
			c.problem(BoardName, "/start", 0, fmt.Sprintf("no frame has the id %q", b.Start), "name one of the frames' ids")
		}
	}
	if b.Tokens != "" {
		if why := c.boardFile(b.Tokens); why != "" {
			c.problem(BoardName, "/tokens", 0, fmt.Sprintf("%s %s", b.Tokens, why), "write the tokens there, or fix the path")
		} else {
			c.checkCSSFile(b.Tokens)
		}
	}
	// Frames that cover each other on the canvas.
	for i := 0; i < len(b.Frames); i++ {
		for j := i + 1; j < len(b.Frames); j++ {
			if overlap(b.Frames[i], b.Frames[j]) {
				c.warning(BoardName, field(j, ""), 0, fmt.Sprintf("the frames %q and %q cover each other on the canvas", b.Frames[i].ID, b.Frames[j].ID),
					"move one: set its x and y clear of the other")
			}
		}
	}
	files := make([]string, 0, len(c.frames))
	for file := range c.frames {
		files = append(files, file)
	}
	sort.Strings(files)
	for _, file := range files {
		c.checkPage(file)
	}
}

// componentsDir holds the board's components, a page each.
const componentsDir = "components"

var componentName = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9._-]*$`)

// checkComponents looks at the components that no frame shows: their copies stand in the frames.
func (c *checker) checkComponents() {
	list, err := os.ReadDir(filepath.Join(c.dir, componentsDir))
	if err != nil {
		return
	}
	for _, entry := range list {
		file := componentsDir + "/" + entry.Name()
		if _, shown := c.frames[file]; shown || entry.IsDir() || strings.HasPrefix(entry.Name(), ".") || path.Ext(file) != ".html" {
			continue
		}
		if why := c.boardFile(file); why != "" {
			c.problem(file, "", 0, "the component "+why, "write its page there, or delete it")
			continue
		}
		c.checkPage(file)
	}
}

// checkCopy checks an element that says it is a copy of a component (data-component).
func (c *checker) checkCopy(file, name string, line int) {
	if !componentName.MatchString(name) || c.boardFile(componentsDir+"/"+name+".html") != "" {
		c.warning(file, "", line, fmt.Sprintf("it has a copy of the component %q, which is not in %s", clip(name), componentsDir),
			"write the component's page there, or take the copy's data-component away")
	}
}

// componentsSheet dresses the components, and their copies on every page that links it.
const componentsSheet = "components.css"

var (
	// What a copy most likely says of a variant of its component: a quiet button, a small one.
	copyVariant = regexp.MustCompile(`^data-(?:kind|variant|size|tone|look)$`)
	// An attribute that a selector asks for, with how and which value it says.
	cssAsked = regexp.MustCompile(`\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*[is]?\s*)?\]`)
)

// checkVariant checks what a copy says of a variant of its component: a rule of components.css answers it, or one that
// the page has itself, or it says what the component does. own is what the page has in its <style>.
func (c *checker) checkVariant(file, name, attr, value, own string, line int) {
	if !copyVariant.MatchString(attr) || !componentName.MatchString(name) || c.boardFile(componentsDir+"/"+name+".html") != "" {
		return
	}
	read := func(file string) string {
		data, _ := os.ReadFile(filepath.Join(c.dir, filepath.FromSlash(file)))
		return string(data)
	}
	var known []string
	for _, m := range cssAsked.FindAllStringSubmatch(blank(read(componentsSheet)+own, cssComment), -1) {
		if m[1] != attr {
			continue
		}
		says := m[3] + m[4] + m[5]
		if m[2] != "=" || says == value {
			return
		}
		if !slices.Contains(known, says) {
			known = append(known, says)
		}
	}
	for _, a := range htmlAttr.FindAllStringSubmatch(read(componentsDir+"/"+name+".html"), -1) {
		if a[1] == attr && strings.Trim(a[2], `"'`) == value {
			return
		}
	}
	fix := fmt.Sprintf("add a rule for it there, [%s=%q], or take the attribute away", attr, clip(value))
	if len(known) > 0 {
		fix = fmt.Sprintf("say one that it has (%s), or add a rule for this one", clip(strings.Join(known, ", ")))
	}
	c.warning(file, "", line, fmt.Sprintf("a copy of the component %q says %s=%q, which no rule of %s answers", clip(name), attr, clip(value), componentsSheet), fix)
}

func overlap(a, b Frame) bool {
	return a.X < b.X+float64(b.Width) && b.X < a.X+float64(a.Width) && a.Y < b.Y+float64(b.Height) && b.Y < a.Y+float64(a.Height)
}

var (
	htmlComment = regexp.MustCompile(`(?s)<!--.*?-->`)
	htmlTag     = regexp.MustCompile(`(?s)<([A-Za-z][A-Za-z0-9-]*)(\s[^>]*)?>`)
	htmlAttr    = regexp.MustCompile(`([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)`)
	styleBlock  = regexp.MustCompile(`(?is)<style[^>]*>(.*?)</style>`)
	cssURL      = regexp.MustCompile(`(?i)url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)`)
	cssImport   = regexp.MustCompile(`(?i)@import\s+(?:"([^"]*)"|'([^']*)')`)
	cssComment  = regexp.MustCompile(`(?s)/\*.*?\*/`)
)

// loads are the attributes that make a page load something.
var loads = map[string]bool{"src": true, "href": true, "poster": true, "data": true, "srcset": true, "action": true, "formaction": true}

func lineAt(text string, offset int) int {
	return 1 + strings.Count(text[:offset], "\n")
}

// blank keeps a text's length and lines but drops what matched, so offsets still give lines.
func blank(text string, re *regexp.Regexp) string {
	return re.ReplaceAllStringFunc(text, func(m string) string {
		return strings.Map(func(r rune) rune {
			if r == '\n' {
				return r
			}
			return ' '
		}, m)
	})
}

// checkPage checks a page of the board: a frame's, or a component's.
func (c *checker) checkPage(file string) {
	data, err := os.ReadFile(filepath.Join(c.dir, filepath.FromSlash(file)))
	if err != nil {
		c.problem(file, "", 0, err.Error(), "")
		return
	}
	text := blank(string(data), htmlComment)
	own := ""
	for _, block := range styleBlock.FindAllStringSubmatch(text, -1) {
		own += "\n" + block[1]
	}
	linksTokens := false
	for _, tag := range htmlTag.FindAllStringSubmatchIndex(text, -1) {
		name := strings.ToLower(text[tag[2]:tag[3]])
		if tag[4] < 0 {
			continue
		}
		attrs := text[tag[4]:tag[5]]
		copied := ""
		for _, a := range htmlAttr.FindAllStringSubmatch(attrs, -1) {
			if strings.EqualFold(a[1], "data-component") {
				copied = strings.Trim(a[2], `"'`)
			}
		}
		for _, a := range htmlAttr.FindAllStringSubmatchIndex(attrs, -1) {
			attr := strings.ToLower(attrs[a[2]:a[3]])
			value := strings.Trim(attrs[a[4]:a[5]], `"'`)
			line := lineAt(text, tag[4]+a[0])
			switch {
			case attr == "style":
				c.checkCSS(file, value, line)
			case attr == "data-component":
				c.checkCopy(file, value, line)
			case copied != "" && strings.HasPrefix(attr, "data-"):
				c.checkVariant(file, copied, attr, value, own, line)
			case !loads[attr]:
				continue
			case (name == "a" || name == "area") && attr == "href":
				c.checkLink(file, value, line)
			case attr == "srcset":
				for _, part := range strings.Split(value, ",") {
					if url, _, _ := strings.Cut(strings.TrimSpace(part), " "); url != "" {
						c.checkLoad(file, url, line)
					}
				}
			default:
				target := c.checkLoad(file, value, line)
				if name == "link" && target != "" && c.board.Tokens != "" && target == path.Clean(c.board.Tokens) {
					linksTokens = true
				}
				if name == "link" && target != "" && strings.HasSuffix(target, ".css") && c.boardFile(target) == "" {
					c.checkCSSFile(target)
				}
			}
		}
	}
	for _, block := range styleBlock.FindAllStringSubmatchIndex(text, -1) {
		c.checkCSS(file, text[block[2]:block[3]], lineAt(text, block[2]))
		c.checkApart(file, text[block[2]:block[3]], lineAt(text, block[2]))
	}
	if c.board.Tokens != "" && !linksTokens {
		rel := strings.Repeat("../", strings.Count(file, "/")) + c.board.Tokens
		c.warning(file, "", 0, fmt.Sprintf("it does not link the board's tokens (%s): its colours and sizes may drift from the other pages'", c.board.Tokens),
			fmt.Sprintf(`add <link rel="stylesheet" href="%s"> to its head`, rel))
	}
}

// checkCSSFile looks at a CSS file of the board once.
func (c *checker) checkCSSFile(name string) {
	if c.resource[name] {
		return
	}
	c.resource[name] = true
	data, err := os.ReadFile(filepath.Join(c.dir, filepath.FromSlash(name)))
	if err != nil {
		return
	}
	c.checkCSS(name, string(data), 1)
}

var (
	cssHead = regexp.MustCompile(`([^{};]+)\{`)
	// What a rule may say of a page itself, and the steps of a movement.
	cssGround = regexp.MustCompile(`^(?:(?:html|body|:root)(?:[.:\[][^\s>+~]*)?|from|to|[\d.]+%)$`)
)

// checkApart checks the <style> of a component's page: a rule there dresses the component on that page alone, and
// none of its copies.
func (c *checker) checkApart(file, css string, first int) {
	if path.Dir(file) != componentsDir {
		return
	}
	css = blank(css, cssComment)
	for _, m := range cssHead.FindAllStringSubmatchIndex(css, -1) {
		head := strings.TrimSpace(css[m[2]:m[3]])
		if strings.HasPrefix(head, "@") {
			continue
		}
		for _, part := range strings.Split(head, ",") {
			if cssGround.MatchString(strings.TrimSpace(part)) {
				continue
			}
			at := m[2] + strings.Index(css[m[2]:m[3]], head)
			c.warning(file, "", first+strings.Count(css[:at], "\n"), fmt.Sprintf("it dresses the component in a <style> of its own (%s), which its copies do not read", clip(head)),
				"say it in components.css, which every page with a copy links")
			return
		}
	}
}

func (c *checker) checkCSS(file, css string, first int) {
	css = blank(css, cssComment)
	for _, re := range []*regexp.Regexp{cssURL, cssImport} {
		for _, m := range re.FindAllStringSubmatchIndex(css, -1) {
			value := ""
			for g := 1; g < len(m)/2; g++ {
				if m[2*g] >= 0 && m[2*g+1] > m[2*g] {
					value = css[m[2*g]:m[2*g+1]]
				}
			}
			if value == "" {
				continue
			}
			line := first + strings.Count(css[:m[0]], "\n")
			target := c.checkLoad(file, value, line)
			if re == cssImport && target != "" && c.boardFile(target) == "" {
				c.checkCSSFile(target)
			}
		}
	}
}

// remote says whether a reference goes to the network.
func remote(ref string) bool {
	lower := strings.ToLower(strings.TrimSpace(ref))
	return strings.HasPrefix(lower, "//") || strings.HasPrefix(lower, "http:") || strings.HasPrefix(lower, "https:") ||
		strings.HasPrefix(lower, "ws:") || strings.HasPrefix(lower, "wss:")
}

// local is a reference's file, relative to the board's folder, without its query and fragment; "" for
// one that names no file (data:, a fragment).
func local(from, ref string) (string, string) {
	ref = strings.TrimSpace(ref)
	lower := strings.ToLower(ref)
	if ref == "" || strings.HasPrefix(ref, "#") || strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "blob:") ||
		strings.HasPrefix(lower, "about:") || strings.HasPrefix(lower, "javascript:") || strings.HasPrefix(lower, "mailto:") || strings.HasPrefix(lower, "tel:") {
		return "", ""
	}
	if i := strings.IndexAny(ref, "?#"); i >= 0 {
		ref = ref[:i]
	}
	if ref == "" {
		return "", ""
	}
	if strings.HasPrefix(ref, "/") || strings.Contains(ref, ":") || strings.Contains(ref, `\`) {
		return "", "it names a place the board cannot show: use a path relative to the file"
	}
	joined := path.Join(path.Dir(from), ref)
	if joined == ".." || strings.HasPrefix(joined, "../") {
		return "", "it leads out of the board's folder"
	}
	return joined, ""
}

// checkLoad checks something a file loads (a style, a script, a picture, a font) and returns its file
// in the board when it is one.
func (c *checker) checkLoad(file, ref string, line int) string {
	if remote(ref) {
		c.problem(file, "", line, fmt.Sprintf("it loads %s from the network, which a board never reaches", clip(ref)),
			"copy the file into the board's folder and load it by a relative path")
		return ""
	}
	target, why := local(file, ref)
	if why != "" {
		c.problem(file, "", line, fmt.Sprintf("%s: %s", clip(ref), why), "load a file of the board by a path relative to this file")
		return ""
	}
	if target == "" {
		return ""
	}
	if problem := c.boardFile(target); problem != "" {
		c.problem(file, "", line, fmt.Sprintf("it loads %s, which %s", clip(ref), problem), "put the file in the board's folder, or fix the path")
		return ""
	}
	return target
}

// checkLink checks a link of a page: the prototype follows it to another frame of the board.
func (c *checker) checkLink(file, ref string, line int) {
	if remote(ref) {
		c.warning(file, "", line, fmt.Sprintf("the link to %s leaves the board: the prototype cannot follow it", clip(ref)), "link to a frame of the board")
		return
	}
	target, why := local(file, ref)
	if why != "" {
		c.problem(file, "", line, fmt.Sprintf("the link %s: %s", clip(ref), why), "link to a frame's file by a path relative to this file")
		return
	}
	if target == "" {
		return
	}
	if _, ok := c.frames[target]; !ok {
		c.problem(file, "", line, fmt.Sprintf("the link %s goes to no frame of the board", clip(ref)), "link to a frame listed in board.json, or add the frame")
	}
}

func clip(s string) string {
	if len(s) > 120 {
		return s[:117] + "…"
	}
	return s
}

func (c *checker) checkComments() {
	data, err := readLimited(filepath.Join(c.dir, CommentsName))
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	if err != nil {
		c.problem(CommentsName, "", 0, err.Error(), "")
		return
	}
	v, err := extensions.NewValidator(CommentsSchema, CommentsName, "forge dash board schema")
	if err != nil {
		c.problem(CommentsName, "", 0, err.Error(), "")
		return
	}
	value, problems := v.Validate(data)
	c.result.Problems = append(c.result.Problems, problems...)
	if value == nil || len(problems) > 0 {
		return
	}
	var list Comments
	if err := json.Unmarshal(data, &list); err != nil {
		return
	}
	ids := map[string]bool{}
	for i, note := range list.Comments {
		at := fmt.Sprintf("/comments/%d", i)
		if ids[note.ID] {
			c.problem(CommentsName, at+"/id", 0, fmt.Sprintf("another comment has the id %q", note.ID), "give each comment its own id")
		}
		ids[note.ID] = true
		f, ok := c.board.Frame(note.Frame)
		if !ok {
			c.problem(CommentsName, at+"/frame", 0, fmt.Sprintf("no frame has the id %q", note.Frame), "pin it on a frame of board.json, or delete it")
			continue
		}
		if note.X > float64(f.Width) || note.Y > float64(f.Height) {
			c.warning(CommentsName, at, 0, fmt.Sprintf("it is pinned at %g, %g, off the frame %q (%d x %d)", note.X, note.Y, f.ID, f.Width, f.Height),
				"pin it inside the frame")
		}
	}
}

// unlisted warns of pages in the frames folder that no frame shows.
func (c *checker) unlisted() {
	root := filepath.Join(c.dir, "frames")
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if strings.HasPrefix(d.Name(), ".") && p != root {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".html") {
			return nil
		}
		rel, err := filepath.Rel(c.dir, p)
		if err != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if _, ok := c.frames[rel]; !ok && !c.listed(rel) {
			c.warning(rel, "", 0, "no frame of board.json shows it", "add a frame for it to board.json, or delete it")
		}
		return nil
	})
}

// listed says whether a frame names file, also one whose file has problems.
func (c *checker) listed(file string) bool {
	for _, f := range c.board.Frames {
		if f.File == file {
			return true
		}
	}
	return false
}
