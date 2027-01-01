package extensions

// Files by kind (permissions.files): an extension that is an app opens the files it is for wherever the
// picked project keeps them, as a drawing program opens the .svg files of a repository. files.* takes them
// under the folder "." (Everywhere): only files of the kinds the manifest names are listed, read, served and
// written there, and a listing leaves out what git ignores. The schema says which kinds there are. One that a
// program runs, builds from or takes as instructions is not among them, or only to read, and an .svg written
// this way brings no code: what draws pictures cannot leave a script in a repository. Those that a program is built
// from (sources) are only read, as text and not by an address, and one that git ignores is not read at all.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	// Everywhere is the folder files.* knows the whole project by.
	Everywhere = "."
	// projectEvery is the least time between two looks at a watched project. A look at a large one takes
	// longer, so the next waits projectRest times as long as the last ones took, and from projectLong on
	// projectLeast times (rest, restAfter).
	projectEvery = 1500 * time.Millisecond
	projectRest  = 25
	projectLong  = 10 * time.Second
	projectLeast = 10
)

// lookFor is the most time that a listing looks through a project's folders. Past it, it is what git has in its index,
// which it knows without a look at them.
var lookFor = 10 * time.Second

// FileKinds are the kinds of files an extension opens wherever the project keeps them, by their ending with
// no dot, such as svg, or tokens for the token files: Read to read them, Write to read and change them.
type FileKinds struct {
	Read  []string `json:"read,omitempty"`
	Write []string `json:"write,omitempty"`
}

// tokensKind are the files that say a design's tokens. They go by their names (tokenFiles, as git takes them): any other
// .json, .js or .ts can hold a key.
const tokensKind = "tokens"

var tokenFiles = []string{
	"*.tokens", "*.tokens.json", "tokens.json", "theme.json", "*.resolver.json",
	"tailwind.config.js", "tailwind.config.cjs", "tailwind.config.mjs", "tailwind.config.ts", "tailwind.config.cts", "tailwind.config.mts",
}

// sources are the kinds that a program is built from.
var sources = []string{"css", "scss", "sass", "less", tokensKind}

func isSource(name string) bool { return slices.Contains(sources, fileKind(name)) }

func fileKind(name string) string {
	base := strings.ToLower(path.Base(name))
	for _, one := range tokenFiles {
		if ok, _ := path.Match(one, base); ok {
			return tokensKind
		}
	}
	return strings.TrimPrefix(path.Ext(base), ".")
}

// specs are the patterns that git finds the files of a kind by, in any folder.
func specs(kind string) []string {
	if kind != tokensKind {
		return []string{":(icase)*." + kind}
	}
	all := make([]string, len(tokenFiles))
	for i, one := range tokenFiles {
		all[i] = ":(icase,glob)**/" + one
	}
	return all
}

func (k *FileKinds) all() []string {
	if k == nil {
		return nil
	}
	all := slices.Concat(k.Read, k.Write)
	slices.Sort(all)
	return slices.Compact(all)
}

func (k *FileKinds) reads(name string) bool { return slices.Contains(k.all(), fileKind(name)) }

func (k *FileKinds) writes(name string) bool {
	return k != nil && slices.Contains(k.Write, fileKind(name))
}

// refuse is why a method does not take a file, or nil when it does.
func (k *FileKinds) refuse(method, name string) *CallError {
	kinds, does, ok := k.all(), "opens", k.reads(name)
	if method != "files.read" {
		kinds, does, ok = k.Write, "changes", k.writes(name)
	}
	if ok {
		return nil
	}
	what := "no files"
	if len(kinds) > 0 {
		what = "only ." + strings.Join(kinds, ", .") + " files"
		what = strings.Replace(what, "."+tokensKind, "token", 1)
	}
	return callError(KindPermission, "across the project the extension %s %s, not %s", does, what, clipText(name, 200)).
		at("/permissions/files", "add the kind to permissions.files, or list the file's folder in permissions.folders")
}

// kindRoot answers the kinds an extension may open across the project, and the project's real root.
func kindRoot(e Extension, project string) (*FileKinds, string, *CallError) {
	if e.Manifest == nil || e.Manifest.Permissions.Files == nil {
		return nil, "", callError(KindPermission, `the folder "." is the whole project, and the extension names no kinds of files in permissions.files`).
			at("/permissions/files", `name the kinds it opens, such as {"read": ["png"], "write": ["svg"]}`)
	}
	if project == "" {
		return nil, "", callError(KindUnavailable, "no project is picked, or its folder is not there")
	}
	root, err := Inside(project, ".")
	if err != nil {
		return nil, "", callError(KindUnavailable, "the picked project's folder could not be opened: %v", err)
	}
	return e.Manifest.Permissions.Files, root, nil
}

// kindFiles carries out files.* on the files of the extension's kinds, wherever they are in the project.
func (m *Manager) kindFiles(e Extension, method string, c Call, p fileParams) (any, *CallError) {
	kinds, root, cerr := kindRoot(e, c.Project)
	if cerr != nil {
		return nil, cerr
	}
	if method == "files.list" {
		if p.Path != "" && (!localPath(p.Path) || DotPart(p.Path)) {
			return nil, callError(KindInvalid, "path is relative to the project, with '/' between parts and no '..'")
		}
		wanted := kinds.all()
		if len(p.Kinds) > 0 {
			for _, kind := range p.Kinds {
				if !slices.Contains(wanted, kind) {
					return nil, callError(KindPermission, "the extension names no .%s files in permissions.files", clipText(kind, 40)).
						at("/permissions/files", "add the kind to permissions.files")
				}
			}
			wanted = p.Kinds
		}
		found := listKinds(c.Ctx, root, hrefOf(c), p.Path, p.After, wanted)
		answer := map[string]any{"folder": Everywhere, "path": p.Path, "entries": found.entries, "truncated": found.more || found.late}
		if found.late {
			answer["late"] = true
		}
		return answer, nil
	}
	if cerr := kinds.refuse(method, p.Path); cerr != nil {
		return nil, cerr
	}
	if method == "files.read" && isSource(p.Path) {
		return m.readSource(c.Ctx, root, p.Path)
	}
	if method == "files.read" {
		return readFile(root, hrefOf(c), p.Path)
	}
	// One file at a time: a folder may hold files of other kinds.
	target, _, cerr := writable(root, method, p.Path)
	if cerr != nil {
		return nil, cerr
	}
	switch method {
	case "files.write":
		if cerr := bringsCode(target, p.Path, written64(p)); cerr != nil {
			return nil, cerr
		}
		return m.writeProjectFile(root, p, nil)
	case "files.move":
		// Another kind would let a file in that this one does not look into.
		if fileKind(p.Path) != fileKind(p.To) {
			return nil, callError(KindInvalid, "files.move leaves a file of the project its kind: %s stays .%s", clipText(p.Path, 200), fileKind(p.Path))
		}
		return moveProjectFile(root, p)
	case "files.remove":
		return m.removeProjectFile(e, root, p)
	case "files.restore":
		if !trashName.MatchString(p.Trash) {
			return m.restoreProjectFile(e, root, p)
		}
		from := filepath.Join(m.dataDir(e), trashFolder, p.Trash, "file")
		if info, err := os.Lstat(from); err == nil && !info.Mode().IsRegular() {
			return nil, callError(KindPermission, "files.restore puts back one file at a time across the project")
		}
		data, _ := os.ReadFile(from)
		if cerr := bringsCode(target, p.Path, data); cerr != nil {
			return nil, cerr
		}
		return m.restoreProjectFile(e, root, p)
	}
	return nil, callError(KindUnavailable, "there is no method %s", method)
}

// keyed is what a file of keys says, that has the name of a token file: what somebody signs in with is called a token, too.
var keyed = regexp.MustCompile(`(?i)\b((access|refresh|id|bearer|auth)_?token|client_?secret|private_?key|api_?key|password)["']?\s*:\s*["']|-----BEGIN `)

// readSource reads a file that a program is built from: one that git knows or would take in, with no address to load it by.
func (m *Manager) readSource(ctx context.Context, root, name string) (any, *CallError) {
	answer, cerr := readFile(root, "", name)
	if cerr != nil {
		return nil, cerr.at("", "")
	}
	if !m.takenIn(ctx, root, path.Clean(name)) {
		return nil, callError(KindPermission, "git ignores %s: an extension reads the files that the project keeps", clipText(name, 200))
	}
	file, _ := answer.(map[string]any)
	if text, _ := file["text"].(string); fileKind(name) == tokensKind && keyed.MatchString(text) {
		return nil, callError(KindPermission, "%s holds keys and not a design's tokens", clipText(name, 200))
	}
	delete(file, "href")
	return file, nil
}

// sourceList is what a look for the sources of a project found. An extension reads many of them, one after the other: one look
// holds for a moment, and in a project where it takes long, for longer.
type sourceList struct {
	sync.Mutex
	root  string
	began time.Time
	until time.Time
	names []string // in order
}

const sourcesFor = 3 * time.Second

// takenIn says whether git knows a file of the project or would take it in, and where there is no git, whether it is in no folder
// that builds fill.
func (m *Manager) takenIn(ctx context.Context, root, name string) bool {
	asked, l := time.Now(), &m.sources
	l.Lock()
	defer l.Unlock()
	_, has := slices.BinarySearch(l.names, name)
	if l.root == root && (has && asked.Before(l.until) || l.began.After(asked)) {
		return has
	}
	l.root, l.began = root, time.Now()
	l.names, _ = kindNames(ctx, root, sources)
	l.until = time.Now().Add(max(sourcesFor, 10*time.Since(l.began)))
	_, has = slices.BinarySearch(l.names, name)
	return has
}

// written64 is what a files.write writes; writeProjectFile says what is wrong with a call that gives neither.
func written64(p fileParams) []byte {
	if p.Text != nil {
		return []byte(*p.Text)
	}
	if p.Data != nil {
		data, _ := base64.StdEncoding.DecodeString(*p.Data)
		return data
	}
	return nil
}

// putKind checks the bytes files.put is to write across the project, and answers them to be written.
func (m *Manager) putKind(e Extension, project, name string, body io.Reader, most int64) (root string, from io.Reader, cerr *CallError) {
	kinds, root, cerr := kindRoot(e, project)
	if cerr != nil {
		return "", nil, cerr
	}
	if cerr := kinds.refuse("files.put", name); cerr != nil {
		return "", nil, cerr
	}
	if fileKind(name) != "svg" {
		return root, body, nil
	}
	target, _, cerr := writable(root, "files.put", name)
	if cerr != nil {
		return "", nil, cerr
	}
	data, err := io.ReadAll(io.LimitReader(body, min(most, svgMax)+1))
	if err != nil {
		return "", nil, callError(KindUnavailable, "it could not be read: %v", err)
	}
	if int64(len(data)) > min(most, svgMax) {
		return "", nil, callError(KindTooLarge, "%s is over %d MB", clipText(name, 200), min(most, svgMax)>>20)
	}
	return root, bytes.NewReader(data), bringsCode(target, name, data)
}

// ---- listing

// heavy are folders that builds and packages fill, left out where there is no git to say what is ignored.
var heavy = map[string]bool{
	"node_modules": true, "bower_components": true, "vendor": true, "dist": true, "build": true, "out": true,
	"target": true, "coverage": true, "__pycache__": true, "venv": true,
}

// kindFound is what a look for a project's files of some kinds found: ListMax of them at most.
type kindFound struct {
	entries []FileEntry
	more    bool // there are more than those
	late    bool // it took longer than lookFor: files that git does not have yet can be missing
}

// states says of each file when it was changed and how large it is. A file seen before that a late look did not find is
// gone only when it is not there any more.
func (f kindFound) states(root string, seen map[string]string) map[string]string {
	now := make(map[string]string, len(f.entries))
	add := func(name string, modified, size int64) {
		now[name] = strconv.FormatInt(modified, 10) + "/" + strconv.FormatInt(size, 10)
	}
	for _, e := range f.entries {
		add(e.Path, e.Modified, e.Size)
	}
	for name := range seen {
		if _, ok := now[name]; ok || !f.late {
			continue
		}
		if info, err := os.Stat(filepath.Join(root, filepath.FromSlash(name))); err == nil {
			add(name, info.ModTime().UnixMilli(), info.Size())
		}
	}
	return now
}

// listKinds lists a project's files of some kinds, whatever folder they are in, or those below sub, and those that
// come after one: the files git knows or would take in; where the project is no repository, all but those in dot
// folders and heavy ones.
func listKinds(ctx context.Context, root, href, sub, after string, kinds []string) kindFound {
	names, late := kindNames(ctx, root, kinds)
	found := entriesOf(root, names, func(name string) bool {
		return name > after && (sub == "" || strings.HasPrefix(name, path.Clean(sub)+"/"))
	})
	for i, e := range found.entries {
		if !isSource(e.Path) {
			found.entries[i].Href = href + addressed(e.Path)
		}
	}
	found.late = late
	return found
}

// FilesOf answers the paths of a project's files, in order, as listKinds finds them: for the app's own lists.
func FilesOf(ctx context.Context, root string) []string {
	names, _ := kindNames(ctx, root, nil)
	return names
}

// kindNames answers the paths of a project's files of some kinds, or of all where none is named, in order, and whether that
// took longer than lookFor.
func kindNames(ctx context.Context, root string, kinds []string) (names []string, late bool) {
	if ctx == nil {
		ctx = context.Background()
	}
	in, cancel := context.WithTimeout(ctx, lookFor)
	defer cancel()
	names, err := gitFiles(in, root, kinds, "--cached", "--others", "--exclude-standard")
	if err != nil {
		if in.Err() != nil {
			again, cancel := context.WithTimeout(ctx, 10*time.Second)
			defer cancel()
			names, _ = gitFiles(again, root, kinds, "--cached")
		} else {
			names = walkFiles(in, root, kinds)
		}
	}
	late = in.Err() != nil
	slices.Sort(names)
	return slices.Compact(names), late // git names a file in conflict once for each side
}

// entriesOf looks at those of the files that are wanted, ListMax of them at most.
func entriesOf(root string, names []string, wanted func(name string) bool) kindFound {
	found, at := kindFound{entries: []FileEntry{}}, looker{root: root}
	for _, name := range names {
		if DotPart(name) || !localPath(name) || !wanted(name) {
			continue
		}
		// One that was deleted, or a link out of the project or to a dot file.
		info, err := at.stat(filepath.FromSlash(name))
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		if len(found.entries) >= ListMax {
			found.more = true
			break
		}
		found.entries = append(found.entries, FileEntry{Path: name, Size: info.Size(), Modified: info.ModTime().UnixMilli()})
	}
	return found
}

func gitFiles(ctx context.Context, root string, kinds []string, which ...string) ([]string, error) {
	args := append(append([]string{"ls-files", "-z"}, which...), "--")
	for _, kind := range kinds {
		args = append(args, specs(kind)...)
	}
	out, err := gitOutput(ctx, root, args...)
	if err != nil {
		return nil, err
	}
	return strings.FieldsFunc(out, func(r rune) bool { return r == 0 }), nil
}

func walkFiles(ctx context.Context, root string, kinds []string) []string {
	var names []string
	_ = filepath.WalkDir(root, func(at string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if at == root {
			return err
		}
		if err != nil || d.IsDir() && (strings.HasPrefix(d.Name(), ".") || heavy[d.Name()]) {
			return skip(d)
		}
		if !d.IsDir() && (kinds == nil || slices.Contains(kinds, fileKind(d.Name()))) {
			names = append(names, filepath.ToSlash(mustRel(root, at)))
		}
		return nil
	})
	return names
}

// skip leaves out a folder, or a file that could not be looked at.
func skip(d fs.DirEntry) error {
	if d != nil && d.IsDir() {
		return filepath.SkipDir
	}
	return nil
}

// ---- code in a picture

const svgMax = 32 << 20

// bringsCode refuses an .svg that brings a script, a handler or an address that is code to the project. Code
// the file at target has already may stay: a drawing with a script of its own can be edited.
func bringsCode(target, name string, data []byte) *CallError {
	if fileKind(name) != "svg" {
		return nil
	}
	brings, err := codeIn(data)
	if err != nil {
		return callError(KindInvalid, "%s does not read as SVG: %v", clipText(name, 200), err)
	}
	if len(brings) == 0 {
		return nil
	}
	was := map[string]bool{}
	if old, err := os.ReadFile(target); err == nil {
		if code, err := codeIn(old); err == nil {
			for _, one := range code {
				was[one] = true
			}
		}
	}
	for _, one := range brings {
		if !was[one] {
			return callError(KindPermission, "%s would bring code to the project (%s): an extension writes pictures that hold none", clipText(name, 200), clipText(one, 80))
		}
	}
	return nil
}

var (
	// active are elements that run something, or show a page that does.
	active = map[string]bool{"script": true, "handler": true, "listener": true, "iframe": true, "object": true, "embed": true}
	// sleeping is code in what XML takes as a comment or as plain text and HTML, where a drawing is often
	// pasted, may not.
	sleeping = regexp.MustCompile(`(?i)<\s*(script|handler|listener|iframe|object|embed)\b|[\s"'/]on[a-z]+\s*=|javascript:`)
	// plainEntity is an entity that stands for plain text, as drawing programs declare for their addresses.
	plainEntity = regexp.MustCompile(`<!ENTITY\s+([A-Za-z_][\w.-]*)\s+(?:"([^"<&%]*)"|'([^'<&%]*)')\s*>`)
)

// codeIn lists what in an SVG a browser would run, each as it is written. The text is read as XML, as a
// browser does, so that how something is spelled hides nothing. A file that is no XML is an error: a browser
// does not show it either.
func codeIn(data []byte) ([]string, error) {
	if !utf8.Valid(data) {
		return nil, errors.New("it is not UTF-8")
	}
	var found []string
	in := xml.NewDecoder(bytes.NewReader(bytes.TrimPrefix(data, []byte("\ufeff"))))
	in.CharsetReader = func(string, io.Reader) (io.Reader, error) {
		return nil, errors.New("it names another encoding than UTF-8")
	}
	in.Entity = map[string]string{}
	raw := bytes.Contains(data, []byte("<![CDATA["))
	inside := -1 // where the element that runs something begins in found, while its text is read
	depth, at := 0, 0
	root := false
	for {
		token, err := in.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		switch t := token.(type) {
		case xml.StartElement:
			depth++
			name := strings.ToLower(t.Name.Local)
			if !root && name != "svg" {
				return nil, errors.New("its first element is not <svg>")
			}
			root = true
			if active[name] && inside < 0 {
				found = append(found, "<"+name+">")
				inside, at = len(found)-1, depth
			}
			for _, a := range t.Attr {
				if runsAttr(a) {
					found = append(found, strings.ToLower(a.Name.Local)+"="+a.Value)
				}
				if inside >= 0 {
					found[inside] += " " + a.Name.Local + "=" + a.Value
				}
			}
		case xml.EndElement:
			if inside >= 0 && depth == at {
				inside = -1
			}
			depth--
		case xml.CharData:
			if inside >= 0 {
				found[inside] += string(t)
			} else if raw && sleeping.Match(t) {
				found = append(found, string(t))
			}
		case xml.Comment:
			if sleeping.Match(t) {
				found = append(found, "<!--"+string(t)+"-->")
			}
		case xml.Directive:
			// Entities can stand for elements, and a document's type can give each of its elements a handler.
			text := string(t)
			for _, one := range plainEntity.FindAllStringSubmatch(text, -1) {
				in.Entity[one[1]] = one[2] + one[3]
			}
			if _, inner, ok := strings.Cut(plainEntity.ReplaceAllString(text, ""), "["); ok && strings.TrimSpace(strings.TrimRight(inner, "] \t\r\n")) != "" {
				found = append(found, "<!"+text+">")
			}
		case xml.ProcInst:
			if !strings.EqualFold(t.Target, "xml") {
				found = append(found, "<?"+t.Target+" "+string(t.Inst)+"?>")
			}
		}
	}
	if !root {
		return nil, errors.New("it is empty")
	}
	return found, nil
}

// runsAttr says whether an attribute is code: a handler, an animation of one, or an address that a browser would
// run.
func runsAttr(a xml.Attr) bool {
	name := strings.ToLower(a.Name.Local)
	if len(name) > 2 && strings.HasPrefix(name, "on") || name == "attributename" && strings.HasPrefix(strings.ToLower(strings.TrimSpace(a.Value)), "on") {
		return true
	}
	// Browsers read past blanks and control characters in an address.
	value := strings.ToLower(strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsControl(r) {
			return -1
		}
		return r
	}, a.Value))
	return strings.Contains(value, "javascript:") || strings.Contains(value, "vbscript:") || strings.HasPrefix(value, "data:text/html")
}
