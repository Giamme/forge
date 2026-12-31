package extensions

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

const drawing = `{"forge_dash_extension": 1, "id": "drawing", "name": "Drawing",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"folders": ["design"], "files": {"read": ["png", "md"], "write": ["svg"]}}}`

const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>`

// tracked makes the lab's project a repository, with what is in it known to git.
func tracked(t *testing.T, root string) {
	t.Helper()
	for _, args := range [][]string{{"init", "-q"}, {"add", "-A"}} {
		cmd := exec.Command("git", args...)
		cmd.Dir = root
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v %s", args, err, out)
		}
	}
}

func pathsOf(t *testing.T, a Answer) string {
	t.Helper()
	var paths []string
	for _, f := range resultOf[struct {
		Entries []FileEntry `json:"entries"`
	}](t, a).Entries {
		paths = append(paths, f.Path)
	}
	return strings.Join(paths, ",")
}

func TestFilesOfAKindAreOpenedWhereverTheyAre(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("drawing", drawing, "index.html")
	put(t, filepath.Join(l.project, "icons", "a.svg"), square)
	put(t, filepath.Join(l.project, "web", "Logo.SVG"), square)
	put(t, filepath.Join(l.project, "shot.png"), "png")
	put(t, filepath.Join(l.project, "app.js"), "run()")
	put(t, filepath.Join(l.project, ".github", "badge.svg"), square)
	put(t, filepath.Join(l.project, "dist", "a.svg"), square)
	put(t, filepath.Join(l.project, ".gitignore"), "dist/\n")
	outside := filepath.Join(t.TempDir(), "outside.svg")
	put(t, outside, square)
	if runtime.GOOS != "windows" {
		_ = os.Symlink(outside, filepath.Join(l.project, "icons", "link.svg"))
	}
	list := func(params string) string {
		t.Helper()
		a, err := l.call(e.Key, "files.list", params)
		if err != nil {
			t.Fatal(err)
		}
		return pathsOf(t, a)
	}

	// Where there is no git to ask, folders that builds fill are left out by their names.
	if got := list(`{"folder": "."}`); got != "icons/a.svg,shot.png,web/Logo.SVG" {
		t.Fatalf("listed %s", got)
	}
	tracked(t, l.project)
	put(t, filepath.Join(l.project, "new.svg"), square)
	put(t, filepath.Join(l.project, "dist", "b.svg"), square)
	if got := list(`{"folder": ".", "kinds": ["svg"]}`); got != "icons/a.svg,new.svg,web/Logo.SVG" {
		t.Fatalf("the drawings are %s", got)
	}
	if _, err := l.call(e.Key, "files.list", `{"folder": ".", "kinds": ["svg", "go"]}`); err == nil || err.Kind != KindPermission {
		t.Fatalf("another kind: %v", err)
	}
	if got := list(`{"folder": "."}`); got != "icons/a.svg,new.svg,shot.png,web/Logo.SVG" {
		t.Fatalf("listed in a repository: %s", got)
	}
	if got := list(`{"folder": ".", "path": "icons"}`); got != "icons/a.svg" {
		t.Fatalf("listed below a folder: %s", got)
	}

	// A file: its address, and what a page loads from there.
	a, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "icons/a.svg"}`)
	if err != nil || resultOf[map[string]any](t, a)["href"] != "~project/icons/a.svg" {
		t.Fatalf("read: %+v %v", a, err)
	}
	if f, err := l.m.ProjectFile(e, "", "icons/a.svg"); err != nil {
		t.Fatalf("served: %v", err)
	} else {
		f.Close()
	}
	for _, bad := range []string{"app.js", ".github/badge.svg", "../outside.svg", "icons/link.svg"} {
		if f, err := l.m.ProjectFile(e, "", bad); err == nil {
			f.Close()
			t.Fatalf("%s is served", bad)
		}
	}
	for path, kind := range map[string]string{"app.js": KindPermission, ".github/badge.svg": KindPermission, "../outside.svg": KindInvalid, "icons/none.svg": KindUnavailable} {
		_, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "`+path+`"}`)
		if err == nil || err.Kind != kind {
			t.Fatalf("reading %s: %v, want %s", path, err, kind)
		}
	}
	if runtime.GOOS != "windows" {
		if _, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "icons/link.svg"}`); err == nil || err.Kind != KindPermission {
			t.Fatalf("reading through a link out of the project: %v", err)
		}
	}
}

func TestFilesOfAKindAreChangedOneByOne(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("drawing", drawing, "index.html")
	put(t, filepath.Join(l.project, "icons", "a.svg"), square)
	put(t, filepath.Join(l.project, "icons", "a.js"), "run()")
	put(t, filepath.Join(l.project, "shot.png"), "png")
	text := strings.ReplaceAll(square, `"`, `\"`)

	if _, err := l.call(e.Key, "files.write", `{"folder": ".", "path": "art/new/b.svg", "text": "`+text+`"}`); err != nil {
		t.Fatal(err)
	}
	if _, err := l.call(e.Key, "files.move", `{"folder": ".", "path": "art/new/b.svg", "to": "art/c.svg"}`); err != nil {
		t.Fatal(err)
	}
	a, err := l.call(e.Key, "files.remove", `{"folder": ".", "path": "art/c.svg"}`)
	if err != nil {
		t.Fatal(err)
	}
	trash := resultOf[map[string]any](t, a)["trash"].(string)
	if _, err := os.Stat(filepath.Join(l.project, "art")); err == nil {
		t.Fatal("the empty folder is still there")
	}
	if _, err := l.call(e.Key, "files.restore", `{"folder": ".", "path": "art/c.svg", "trash": "`+trash+`"}`); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(l.project, "art", "c.svg")); err != nil || string(data) != square {
		t.Fatalf("put back: %s %v", data, err)
	}

	for what, params := range map[string]string{
		"files.write one it only reads":  `{"folder": ".", "path": "shot.png", "text": "x"}`,
		"files.write one it is not for":  `{"folder": ".", "path": "icons/a.js", "text": "x"}`,
		"files.remove a folder":          `{"folder": ".", "path": "icons"}`,
		"files.move to another kind":     `{"folder": ".", "path": "icons/a.svg", "to": "icons/a.html"}`,
		"files.write in a dot folder":    `{"folder": ".", "path": ".github/a.svg", "text": "` + text + `"}`,
		"files.write out of the project": `{"folder": ".", "path": "../a.svg", "text": "` + text + `"}`,
	} {
		method, _, _ := strings.Cut(what, " ")
		if _, err := l.call(e.Key, method, params); err == nil || err.Kind != KindPermission && err.Kind != KindInvalid {
			t.Errorf("%s: %v", what, err)
		}
	}
	// A listed folder still takes what permissions.folders allows there.
	if _, err := l.call(e.Key, "files.write", `{"folder": "design", "path": "page.html", "text": "<p>"}`); err != nil {
		t.Fatal(err)
	}
	// The bytes sent as they are go the same way.
	if _, err := l.m.PutFile(e.Key, l.project, Everywhere, "art/d.svg", strings.NewReader(square), false, false); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.PutFile(e.Key, l.project, Everywhere, "art/d.png", strings.NewReader("png"), false, false); err == nil {
		t.Fatal("files.put writes a kind that it only reads")
	}
	if _, err := l.m.PutFile(e.Key, l.project, Everywhere, "art/e.svg", strings.NewReader(`<svg onload="x()"/>`), false, false); err == nil {
		t.Fatal("files.put brings a script")
	}
}

func TestASoundIsWrittenWithItsCaptions(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("speaking", `{"forge_dash_extension": 1, "id": "speaking", "name": "Speaking", "capabilities": ["sound"],
	  "panels": [{"id": "main", "title": "Speaking", "page": "index.html", "role": "main"}],
	  "app": {"icon": "layers", "open": "main", "opens": ["md", "srt"]},
	  "permissions": {"files": {"read": ["md"], "write": ["wav", "vtt", "srt"]}}}`, "index.html")
	for _, name := range []string{"audio/intro.vtt", "audio/intro.srt"} {
		if _, err := l.call(e.Key, "files.write", `{"folder": ".", "path": "`+name+`", "text": "WEBVTT\n"}`); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if _, ok := FileTypes[filepath.Ext(name)]; !ok {
			t.Errorf("%s is no file type that a page is given", name)
		}
	}
}

// A name may hold what means something in an address: a page loads the file by the href it is given all the same.
func TestAFileOfAnyNameHasAnAddress(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("drawing", drawing, "index.html")
	names := []string{"logo 50%.svg", "a#b.svg", "%2e%2e.svg", "caffè è più.svg"}
	if runtime.GOOS != "windows" {
		names = append(names, "what?.svg", "new\nline.svg")
	}
	for _, name := range names {
		put(t, filepath.Join(l.project, "design", "set #1", name), square)
	}
	for folder, at := range map[string]string{".": "design/set #1/", "design": "set #1/"} {
		a, err := l.call(e.Key, "files.list", `{"folder": "`+folder+`", "path": "`+strings.TrimSuffix(at, "/")+`"}`)
		if err != nil {
			t.Fatal(err)
		}
		listed := resultOf[struct {
			Entries []FileEntry `json:"entries"`
		}](t, a).Entries
		if len(listed) != len(names) {
			t.Fatalf("listed in %s: %+v", folder, listed)
		}
		for _, file := range listed {
			if name := strings.TrimPrefix(file.Path, at); !slices.Contains(names, name) {
				t.Errorf("listed %q", file.Path)
			}
			address, err := url.Parse(file.Href + "?v=1")
			if err != nil || address.Path != "~project/design/set #1/"+strings.TrimPrefix(file.Path, at) || address.RawQuery != "v=1" || address.Fragment != "" {
				t.Errorf("%q loads from %q (%v)", file.Path, file.Href, err)
				continue
			}
			if f, err := l.m.ProjectFile(e, "", strings.TrimPrefix(address.Path, "~project/")); err != nil {
				t.Errorf("%q is not served: %v", file.Path, err)
			} else {
				f.Close()
			}
			told, _ := json.Marshal(map[string]string{"folder": folder, "path": file.Path})
			if a, err := l.call(e.Key, "files.read", string(told)); err != nil || resultOf[map[string]any](t, a)["href"] != file.Href {
				t.Errorf("read %q: %+v %v, want the address %q", file.Path, a, err, file.Href)
			}
		}
	}
}

func TestAnExtensionWithNoKindsHasNoWholeProject(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("filing", filing, "index.html")
	put(t, filepath.Join(l.project, "a.svg"), square)
	for _, method := range []string{"files.list", "files.read", "files.watch"} {
		if _, err := l.call(e.Key, method, `{"folder": ".", "path": "a.svg"}`); err == nil || err.Kind != KindPermission {
			t.Errorf("%s: %v", method, err)
		}
	}
	if f, err := l.m.ProjectFile(e, "", "a.svg"); err == nil {
		f.Close()
		t.Fatal("a.svg is served")
	}
}

func TestAPictureBringsNoCode(t *testing.T) {
	wrap := func(inner string) string {
		return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">` + inner + `</svg>`
	}
	for name, one := range map[string]string{
		"a script":                    wrap(`<script>alert(1)</script>`),
		"a script of another prefix":  `<x:svg xmlns:x="http://www.w3.org/2000/svg"><x:script>alert(1)</x:script></x:svg>`,
		"a handler":                   `<svg onload="alert(1)"/>`,
		"a handler of any case":       wrap(`<rect OnClick="alert(1)"/>`),
		"an address":                  wrap(`<a xlink:href="javascript:alert(1)"/>`),
		"an address with blanks":      wrap(`<a href=" java&#10;script&#x3a;alert(1)"/>`),
		"an address of an animation":  wrap(`<a><animate attributeName="href" values="#;javascript:alert(1)"/></a>`),
		"an animated handler":         wrap(`<rect><set attributeName="onclick" to="alert(1)"/></rect>`),
		"a page":                      wrap(`<foreignObject><iframe srcdoc="x"/></foreignObject>`),
		"a page in an address":        wrap(`<a href="data:text/html,x"/>`),
		"an entity of elements":       `<!DOCTYPE svg [<!ENTITY x "<script>alert(1)</script>">]><svg/>`,
		"an entity from elsewhere":    `<!DOCTYPE svg [<!ENTITY x SYSTEM "a.xml">]><svg/>`,
		"an address in an entity":     `<!DOCTYPE svg [<!ENTITY x "javascript:alert(1)">]><svg><a href="&x;"/></svg>`,
		"a handler of the type":       `<!DOCTYPE svg [<!ATTLIST svg onload CDATA "alert(1)">]><svg/>`,
		"a style sheet's instruction": `<?xml-stylesheet type="text/xsl" href="a.xsl"?><svg/>`,
		"code in a comment":           wrap(`<!--><script>alert(1)</script>-->`),
		"code in plain text":          wrap(`<desc><![CDATA[><img src=x onerror=alert(1)>]]></desc>`),
	} {
		code, err := codeIn([]byte(one))
		if err != nil || len(code) == 0 {
			t.Errorf("%s: %q %v", name, code, err)
		}
	}
	for name, one := range map[string]string{
		"a drawing":           square,
		"a style":             wrap(`<style>.a{fill:red}</style><rect class="a" id="once"/>`),
		"a picture in it":     wrap(`<image href="data:image/png;base64,AAAA"/>`),
		"an animation":        wrap(`<rect><animate attributeName="opacity" values="0;1" begin="click" dur="1s"/></rect>`),
		"words":               wrap(`<text>&lt;script&gt; on = off</text>`),
		"a comment":           wrap(`<!-- the base, once <g> closes -->`),
		"addresses' entities": `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [ <!ENTITY ns_svg "http://www.w3.org/2000/svg"> ]><svg xmlns="&ns_svg;"/>`,
	} {
		if code, err := codeIn([]byte(one)); err != nil || len(code) > 0 {
			t.Errorf("%s: %q %v", name, code, err)
		}
	}
	for name, one := range map[string]string{
		"a page": "<html><svg/></html>", "nothing": "", "half a file": "<svg><g></svg>", "another encoding": "<svg>\xff</svg>",
		"a named encoding": `<?xml version="1.0" encoding="utf-7"?><svg/>`,
	} {
		if _, err := codeIn([]byte(one)); err == nil {
			t.Errorf("%s reads as SVG", name)
		}
	}

	// A file's own code stays through an edit; more of it does not come in.
	at := filepath.Join(t.TempDir(), "a.svg")
	put(t, at, wrap(`<script>grow()</script><rect onclick="grow()"/>`))
	if err := bringsCode(at, "a.svg", []byte(wrap(`<script>grow()</script><rect onclick="grow()" fill="red"/>`))); err != nil {
		t.Fatalf("an edit beside its own code: %v", err)
	}
	if err := bringsCode(at, "a.svg", []byte(wrap(`<script>grow();steal()</script>`))); err == nil || err.Kind != KindPermission {
		t.Fatalf("an edit of its code: %v", err)
	}
}

func TestAWatchedProjectTellsOfItsKinds(t *testing.T) {
	changes := make(chan FilesChange, 16)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) { changes <- c }
	e := l.on("drawing", drawing, "index.html")
	put(t, filepath.Join(l.project, "icons", "a.svg"), square)
	if _, err := l.call(e.Key, "files.watch", `{"folder": "."}`); err != nil {
		t.Fatal(err)
	}
	put(t, filepath.Join(l.project, "app.js"), "run()")
	put(t, filepath.Join(l.project, "web", "b.svg"), square)
	select {
	case c := <-changes:
		if c.Folder != "." || strings.Join(c.Paths, ",") != "web/b.svg" {
			t.Fatalf("told %+v", c)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("nothing was told")
	}
}

// A look at a large project takes long, and it rests for longer after that. Who comes back to the app's window, or has an
// extension write there, does not wait for its end.
func TestAWatchedProjectThatRestsIsLookedAtWhenSomethingMayHaveChanged(t *testing.T) {
	changes := make(chan FilesChange, 16)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) { changes <- c }
	e := l.on("drawing", drawing, "index.html")
	answer, cerr := l.call(e.Key, "files.watch", `{"folder": "."}`)
	if cerr != nil {
		t.Fatal(cerr)
	}
	topic := answer.Result.(map[string]any)["topic"].(string)
	rest := func() {
		l.m.mu.Lock()
		defer l.m.mu.Unlock()
		for _, w := range l.m.watches {
			w.next = time.Now().Add(time.Hour)
		}
	}
	told := func(within time.Duration) string {
		select {
		case c := <-changes:
			return strings.Join(c.Paths, ",")
		case <-time.After(within):
			return ""
		}
	}
	rest()
	put(t, filepath.Join(l.project, "icons", "a.svg"), square)
	l.m.Heard("runs")
	if paths := told(3 * WatchEvery); paths != "" {
		t.Fatalf("told of %s while it rested", paths)
	}
	l.m.Heard(topic)
	if paths := told(10 * time.Second); paths != "icons/a.svg" {
		t.Fatalf("a page listens again, and was told of %q", paths)
	}
	rest()
	if _, cerr := l.call(e.Key, "files.write", `{"folder": ".", "path": "icons/b.svg", "text": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"}`); cerr != nil {
		t.Fatal(cerr)
	}
	if paths := told(10 * time.Second); paths != "icons/b.svg" {
		t.Fatalf("an extension wrote there, and the pages were told of %q", paths)
	}
}

// On a project's page several extensions show what it has of theirs. One look at it is for all of them, and each is told of
// its own kinds.
func TestAProjectThatSeveralWatchIsLookedAtOnceForAll(t *testing.T) {
	changes := make(chan FilesChange, 16)
	l := newLab(t, nil)
	l.m.opts.FilesChanged = func(c FilesChange) { changes <- c }
	draws, speaks := l.on("drawing", drawing, "index.html"), l.on("speaking", strings.NewReplacer("drawing", "speaking", `"svg"`, `"wav"`).Replace(drawing), "index.html")
	for _, e := range []Extension{draws, speaks} {
		if _, cerr := l.call(e.Key, "files.watch", `{"folder": "."}`); cerr != nil {
			t.Fatal(cerr)
		}
	}
	l.m.mu.Lock()
	l.m.watches[watchKey(speaks.Key, l.project, ".")].next = time.Now().Add(time.Hour) // the other one is due before
	l.m.mu.Unlock()
	put(t, filepath.Join(l.project, "icons", "a.svg"), square)
	put(t, filepath.Join(l.project, "sounds", "a.wav"), "RIFF")
	told := map[string]string{}
	for len(told) < 2 {
		select {
		case c := <-changes:
			told[c.Key] = strings.Join(c.Paths, ",")
		case <-time.After(10 * time.Second):
			t.Fatalf("only this was told: %v", told)
		}
	}
	if told[draws.Key] != "icons/a.svg" || told[speaks.Key] != "sounds/a.wav" {
		t.Fatalf("told %v", told)
	}
}

func TestALookThatTakesLongerRestsLonger(t *testing.T) {
	for took, rest := range map[time.Duration]time.Duration{
		5 * time.Millisecond:   projectEvery,
		200 * time.Millisecond: 5 * time.Second,
		time.Second:            10 * time.Second,
		5 * time.Second:        50 * time.Second,
	} {
		if got := restAfter(took); got != rest {
			t.Errorf("after a look of %v it rests %v, not %v", took, got, rest)
		}
	}
}

func TestOneSlowLookDoesNotMakeAProjectRestLonger(t *testing.T) {
	quick, slow := 50*time.Millisecond, 4*time.Second // a small project, and the same while the computer is busy
	w := &folderWatch{}
	for i, look := range []struct{ took, rest time.Duration }{
		{slow, projectLong}, {quick, projectEvery}, {slow, projectEvery}, {slow, projectEvery}, {slow, 40 * time.Second}, {quick, projectEvery},
	} {
		if got := w.rest(look.took); got != look.rest {
			t.Errorf("after look %d, of %v, it rests %v, not %v", i+1, look.took, got, look.rest)
		}
	}
}

func TestAListingGoesOnWithNoGit(t *testing.T) {
	root := t.TempDir()
	put(t, filepath.Join(root, "a.svg"), square)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if names, err := gitFiles(ctx, root, []string{"svg"}, "--cached"); err == nil {
		t.Fatalf("git answered %v", names)
	}
	if found := listKinds(context.Background(), root, "~project/", "", "", []string{"svg"}); len(found.entries) != 1 || found.late {
		t.Fatalf("listed %+v", found)
	}
}

// In a project that takes too long to look through, what git has is listed, and the page is told that there may be more.
// Of a watched one, nothing is said to be gone that is there.
func TestAListingThatTakesTooLongIsNoEmptyOne(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("drawing", drawing, "index.html")
	put(t, filepath.Join(l.project, "icons", "known.svg"), square)
	tracked(t, l.project)
	put(t, filepath.Join(l.project, "icons", "new.svg"), square)
	list := func(want string, late bool) {
		t.Helper()
		answer, cerr := l.call(e.Key, "files.list", `{"folder": "."}`)
		if cerr != nil {
			t.Fatal(cerr)
		}
		got := resultOf[struct {
			Truncated bool `json:"truncated"`
			Late      bool `json:"late"`
		}](t, answer)
		if paths := pathsOf(t, answer); paths != want || got.Truncated != late || got.Late != late {
			t.Fatalf("listed %s: %+v", paths, got)
		}
	}
	list("icons/known.svg,icons/new.svg", false)
	w := &folderWatch{root: l.project, kinds: []string{"svg"}}
	w.look(t.Context())

	before := lookFor
	lookFor = 0 // over from the start, also where the clock moves in steps (Windows)
	t.Cleanup(func() { lookFor = before })
	list("icons/known.svg", true)
	if paths := w.look(t.Context()); len(paths) > 0 {
		t.Fatalf("told of %v, where nothing changed", paths)
	}
	if err := os.Remove(filepath.Join(l.project, "icons", "new.svg")); err != nil {
		t.Fatal(err)
	}
	if paths := w.look(t.Context()); strings.Join(paths, ",") != "icons/new.svg" {
		t.Fatalf("told of %v, not of the one that went", paths)
	}
}

const reading = `{"forge_dash_extension": 1, "id": "reading", "name": "Reading",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"files": {"read": ["svg", "css", "scss", "tokens"]}}}`

// What a program is built from is read by the names that the manifest's kinds stand for, and nothing beside it: a file of keys
// has another name, or git ignores it.
func TestStylesheetsAndTokenFilesAreOnlyRead(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("reading", reading, "index.html")
	kept := []string{"DTCG/Colors.Tokens.json", "brand.tokens", "packages/ui/tailwind.config.ts", "src/app.css", "src/parts/_vars.scss", "tailwind.config.js", "theme.json", "tokens.json", "x.resolver.json"}
	for _, name := range kept {
		put(t, filepath.Join(l.project, filepath.FromSlash(name)), "--ink: #111")
	}
	never := map[string]string{
		".env": KindPermission, ".env.tokens": KindPermission, "package.json": KindPermission, "service-account.json": KindPermission, "my-tokens.json": KindPermission, "app.js": KindPermission,
		"tailwind.config.js.map": KindPermission, "tailwind.config.local.js": KindPermission, "a.less": KindPermission, ".storybook/theme.json": KindPermission, "dist/app.css": KindPermission, "dist/tokens.json": KindPermission,
	}
	for name := range never {
		put(t, filepath.Join(l.project, filepath.FromSlash(name)), "--ink: #111")
	}
	put(t, filepath.Join(l.project, ".gitignore"), "dist/\n")
	outside := filepath.Join(t.TempDir(), "outside.css")
	put(t, outside, "a {}")
	if runtime.GOOS != "windows" {
		if err := os.Symlink(outside, filepath.Join(l.project, "src", "link.css")); err != nil {
			t.Fatal(err)
		}
		never["src/link.css"] = KindPermission
	}
	check := func(where string) {
		t.Helper()
		a, err := l.call(e.Key, "files.list", `{"folder": "."}`)
		if err != nil {
			t.Fatal(err)
		}
		if got := pathsOf(t, a); got != strings.Join(kept, ",") {
			t.Errorf("%s: listed %s", where, got)
		}
		if strings.Contains(string(resultJSON(t, a)), "href") {
			t.Errorf("%s: a page is told an address of what it only reads: %s", where, resultJSON(t, a))
		}
		for _, name := range kept {
			a, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "`+name+`"}`)
			if err != nil || resultOf[map[string]any](t, a)["text"] != "--ink: #111" || resultOf[map[string]any](t, a)["href"] != nil {
				t.Errorf("%s: reading %s: %+v %v", where, name, a, err)
			}
			if f, err := l.m.ProjectFile(e, "", name); err == nil {
				f.Close()
				t.Errorf("%s: %s is served to a frame", where, name)
			}
		}
		for name, kind := range never {
			if _, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "`+name+`"}`); err == nil || err.Kind != kind {
				t.Errorf("%s: reading %s: %v, want %s", where, name, err, kind)
			}
		}
	}
	check("with no git")
	tracked(t, l.project)
	check("in a repository")

	// One that came a moment ago is read, too.
	put(t, filepath.Join(l.project, "src", "new.css"), "a {}")
	if _, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "src/new.css"}`); err != nil {
		t.Errorf("a new file: %v", err)
	}
	put(t, filepath.Join(l.project, "large.css"), strings.Repeat("a", FileMax+1))
	if _, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "large.css"}`); err == nil || err.Kind != KindTooLarge {
		t.Errorf("a large file: %v", err)
	}
	for _, method := range []string{"files.write", "files.remove"} {
		if _, err := l.call(e.Key, method, `{"folder": ".", "path": "src/app.css", "text": "a {}"}`); err == nil || err.Kind != KindPermission {
			t.Errorf("%s: %v", method, err)
		}
	}
}

// What somebody signs in with is called a token as well.
func TestATokenFileThatHoldsKeysIsNotRead(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("reading", reading, "index.html")
	for text, refused := range map[string]bool{
		`{"access_token": "ya29.x", "scope": "drive"}`:                                          true,
		`{"installed": {"client_secret": "x"}}`:                                                 true,
		`{"key": "-----BEGIN PRIVATE KEY-----"}`:                                                true,
		`module.exports = { apiKey: 'x' }`:                                                      true,
		`{"color": {"password": {"$value": "#111111"}, "access-token": {"$value": "#222222"}}}`: false,
	} {
		put(t, filepath.Join(l.project, "tokens.json"), text)
		_, err := l.call(e.Key, "files.read", `{"folder": ".", "path": "tokens.json"}`)
		if refused != (err != nil && err.Kind == KindPermission) {
			t.Errorf("%s: %v", text, err)
		}
	}
}

func TestAListingGoesOnWhereItEnded(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("reading", reading, "index.html")
	for i := range ListMax + 3 {
		put(t, filepath.Join(l.project, fmt.Sprintf("a%05d.css", i)), "")
	}
	type listing struct {
		Entries   []FileEntry `json:"entries"`
		Truncated bool        `json:"truncated"`
	}
	list := func(after string) listing {
		t.Helper()
		a, err := l.call(e.Key, "files.list", `{"folder": ".", "kinds": ["css"], "after": "`+after+`"}`)
		if err != nil {
			t.Fatal(err)
		}
		return resultOf[listing](t, a)
	}
	first := list("")
	if len(first.Entries) != ListMax || !first.Truncated {
		t.Fatalf("listed %d, truncated %v", len(first.Entries), first.Truncated)
	}
	if rest := list(first.Entries[ListMax-1].Path); len(rest.Entries) != 3 || rest.Truncated || rest.Entries[0].Path != fmt.Sprintf("a%05d.css", ListMax) {
		t.Fatalf("the rest is %+v", rest)
	}
}

func resultJSON(t *testing.T, a Answer) []byte {
	t.Helper()
	data, err := json.Marshal(a.Result)
	if err != nil {
		t.Fatal(err)
	}
	return data
}
