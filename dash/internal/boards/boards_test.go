package boards

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/browser"
	"github.com/Giamme/forge/dash/internal/extensions"
)

func write(t *testing.T, dir, name, text string) {
	t.Helper()
	path := filepath.Join(dir, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestANewBoardIsOneTheCheckTakes(t *testing.T) {
	in := t.TempDir()
	dir, files, err := New(in, "  Checkout flow, v2!  ")
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(dir) != "checkout-flow-v2" {
		t.Errorf("folder %s", dir)
	}
	if got := strings.Join(files, ","); got != "board.json,comments.json,components.css,frames/home.html,tokens.css" {
		t.Errorf("files %s", got)
	}
	r := Check(dir)
	if !r.OK() || len(r.Warnings) != 0 {
		t.Fatalf("problems %+v warnings %+v", r.Problems, r.Warnings)
	}
	if r.Board.Name != "Checkout flow, v2!" || r.Board.Start != "home" || len(r.Board.Frames) != 1 {
		t.Errorf("board %+v", r.Board)
	}
	// Not over a board that is there, nor with a name of no letter.
	if _, _, err := New(in, "checkout flow v2"); err == nil || !strings.Contains(err.Error(), "not empty") {
		t.Errorf("over a board: %v", err)
	}
	for _, name := range []string{"!!!", strings.Repeat("ä", maxName) + "a"} {
		if _, _, err := New(in, name); err == nil {
			t.Errorf("a board called %q", name)
		}
	}
	// Eighty characters are a name, however many bytes they take.
	if _, _, err := New(in, strings.Repeat("ä", maxName-1)+"a"); err != nil {
		t.Error(err)
	}
	// Both schemas read and come out as one JSON text.
	var both map[string]any
	if err := json.Unmarshal(SchemaText(), &both); err != nil || both["board"] == nil || both["comments"] == nil {
		t.Errorf("schema text: %v %v", err, both)
	}
}

const brokenBoard = `{
  "forge_design_board": 1,
  "name": "Broken",
  "tokens": "tokens.css",
  "start": "nowhere",
  "colour": "red",
  "frames": [
    {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 1280, "height": 800},
    {"id": "cart", "title": "Cart", "file": "frames/cart.html", "x": 600, "y": 0, "width": 1280, "height": 800},
    {"id": "home", "title": "Again", "file": "frames/again.html", "x": 3000, "y": 0, "width": 400, "height": 400},
    {"id": "gone", "title": "Gone", "file": "frames/gone.html", "x": 5000, "y": 0, "width": 400, "height": 400},
    {"id": "tiny", "title": "Tiny", "file": "frames/tiny.html", "x": 7000, "y": 0, "width": 10, "height": 400}
  ]
}`

const brokenHome = `<!doctype html>
<html>
<head>
<link rel="stylesheet" href="../tokens.css">
<script src="https://cdn.example.com/lib.js"></script>
<link rel="stylesheet" href="style.css">
<!-- <img src="https://in-a-comment.example.com/x.png"> -->
</head>
<body>
<img src="pictures/missing.png" alt="">
<img src="/abs/logo.png" alt="">
<a href="cart.html#top">Cart</a>
<a href="checkout.html">Checkout</a>
<a href="https://example.com/help">Help</a>
<a href="#main">Skip</a>
<a href="../../secret.html">Out</a>
<div style="background: url('https://images.example.com/bg.png')"></div>
</body>
</html>`

func TestTheCheckFindsWhatTheBoardWouldNotShow(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, BoardName, brokenBoard)
	write(t, dir, "tokens.css", ":root { --accent: #36c; }\n@import 'https://fonts.example.com/font.css';\n")
	write(t, dir, "frames/home.html", brokenHome)
	write(t, dir, "frames/style.css", "body {\n  background: url(\"pictures/paper.png\");\n}\n")
	write(t, dir, "frames/cart.html", `<p>No tokens here.</p><a href="home.html">Back</a>`)
	write(t, dir, "frames/again.html", "<p>again</p>")
	write(t, dir, "frames/extra.html", "<p>not on the board</p>")
	write(t, dir, CommentsName, `{"forge_design_comments": 1, "comments": [
	  {"id": "c1", "frame": "home", "x": 10, "y": 10, "text": "Bigger title", "by": "person"},
	  {"id": "c2", "frame": "nope", "x": 10, "y": 10, "text": "Lost"},
	  {"id": "c1", "frame": "cart", "x": 1500, "y": 10, "text": "Off the frame"}]}`)

	r := Check(dir)
	got := map[string]bool{}
	for _, p := range r.Problems {
		got["problem "+p.File+" "+p.Field+" "+itoa(p.Line)+" "+p.Problem] = true
	}
	for _, w := range r.Warnings {
		got["warning "+w.File+" "+w.Field+" "+itoa(w.Line)+" "+w.Problem] = true
	}
	want := []string{
		`problem board.json /colour 0 it is not a field of board.json`,
		`problem board.json /frames/2/id 0 frame 0 has the id "home" too`,
		`problem board.json /frames/3/file 0 frames/gone.html is not in the board's folder`,
		`problem board.json /frames/4/width 0 it is below 16`,
		`problem board.json /frames/4/file 0 frames/tiny.html is not in the board's folder`,
		`problem board.json /start 0 no frame has the id "nowhere"`,
		`problem tokens.css  2 it loads https://fonts.example.com/font.css from the network`,
		`problem frames/home.html  5 it loads https://cdn.example.com/lib.js from the network`,
		`problem frames/home.html  10 it loads pictures/missing.png, which is not in the board's folder`,
		`problem frames/home.html  11 /abs/logo.png: it names a place the board cannot show`,
		`problem frames/home.html  13 the link checkout.html goes to no frame of the board`,
		`problem frames/home.html  16 the link ../../secret.html: it leads out of the board's folder`,
		`problem frames/home.html  17 it loads https://images.example.com/bg.png from the network`,
		`problem frames/style.css  2 it loads pictures/paper.png, which is not in the board's folder`,
		`problem comments.json /comments/1/frame 0 no frame has the id "nope"`,
		`problem comments.json /comments/2/id 0 another comment has the id "c1"`,
		`warning board.json /frames/1 0 the frames "home" and "cart" cover each other on the canvas`,
		`warning frames/home.html  14 the link to https://example.com/help leaves the board`,
		`warning frames/cart.html  0 it does not link the board's tokens (tokens.css)`,
		`warning frames/extra.html  0 no frame of board.json shows it`,
		`warning comments.json /comments/2 0 it is pinned at 1500, 10, off the frame "cart" (1280 x 800)`,
	}
	for _, w := range want {
		found := false
		for line := range got {
			if strings.HasPrefix(line, w) {
				found = true
			}
		}
		if !found {
			t.Errorf("missing: %s", w)
		}
	}
	if len(got) != len(want) {
		for line := range got {
			t.Logf("got: %s", line)
		}
		t.Errorf("%d findings, want %d", len(got), len(want))
	}
	for _, p := range r.Problems {
		if strings.Contains(p.Problem, "in-a-comment") {
			t.Errorf("read a comment: %s", p.Problem)
		}
	}
	if r.OK() {
		t.Error("a broken board passed")
	}
}

// A page stands on the board at the sizes it is looked at in, and what several pages share is a component:
// a page of its own, whose copies say which one they are.
func TestABoardOfSizesAndComponentsIsChecked(t *testing.T) {
	dir := t.TempDir()
	page := func(body string) string {
		return `<!doctype html><html lang="en"><head><link rel="stylesheet" href="../tokens.css"><link rel="stylesheet" href="../components.css"></head><body>` +
			"\n" + body + "\n</body></html>\n"
	}
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Shop", "tokens": "tokens.css", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 1280, "height": 800},
	  {"id": "home-phone", "title": "Home, phone", "file": "frames/home.html", "x": 1400, "y": 0, "width": 390, "height": 2400},
	  {"id": "home-again", "title": "Home again", "file": "frames/home.html", "x": 1900, "y": 0, "width": 1280, "height": 800},
	  {"id": "card", "title": "The card", "file": "components/card.html", "x": 0, "y": 2600, "width": 320, "height": 120}]}`)
	write(t, dir, "tokens.css", ":root { --accent: #36c; }\n")
	write(t, dir, "components.css", ".card { background: url(paper.png); }\n")
	write(t, dir, "frames/home.html", page(`<div class="card" data-component="card">Tea</div><p data-component="gone">Old</p>`))
	write(t, dir, "components/card.html", page(`<div class="card">A card</div>`))
	write(t, dir, "components/bar.html", page(`<nav><img src="https://example.com/logo.svg" alt=""></nav>`))
	write(t, dir, "components/notes.txt", "not a component")
	write(t, dir, CommentsName, `{"forge_design_comments": 1, "comments": [
	  {"id": "n1", "frame": "home-phone", "x": 10, "y": 2300, "text": "Bigger", "by": "person", "done": true, "answer": "Made it 20 px.",
	   "replies": [{"by": "person", "text": "Still small", "at": "2026-12-22T09:00:00Z"}, {"by": "ai", "text": "24 px now."}]}]}`)
	r := Check(dir)
	var got []string
	for _, p := range r.Problems {
		got = append(got, "problem "+p.String())
	}
	for _, w := range r.Warnings {
		got = append(got, "warning "+w.String())
	}
	want := []string{
		"problem components.css:1: it loads paper.png, which is not in the board's folder",
		"problem components/bar.html:2: it loads https://example.com/logo.svg from the network",
		`warning board.json /frames/2/file: the frame "home" shows frames/home.html at 1280 x 800 too`,
		`warning frames/home.html:2: it has a copy of the component "gone", which is not in components`,
	}
	if len(got) != len(want) {
		t.Errorf("%d findings, want %d", len(got), len(want))
	}
	for i := range min(len(got), len(want)) {
		if !strings.HasPrefix(got[i], want[i]) {
			t.Errorf("got  %s\nwant %s", got[i], want[i])
		}
	}
	notes, err := ReadComments(dir)
	if err != nil || len(notes.Comments) != 1 || len(notes.Comments[0].Replies) != 2 || notes.Comments[0].Replies[1].By != "ai" {
		t.Errorf("notes %+v %v", notes, err)
	}
}

// The copies of a component read components.css: what its page says of it in a <style> of its own never reaches them.
func TestAComponentThatDressesItselfApartIsTold(t *testing.T) {
	dir := t.TempDir()
	page := func(style string) string {
		return `<link rel="stylesheet" href="../tokens.css">` + "\n<style>\n" + style + "\n</style>\n<a class=\"button\">Go</a>\n"
	}
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Shop", "tokens": "tokens.css", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844}]}`)
	write(t, dir, "tokens.css", ":root { --accent: #36c; }\n")
	write(t, dir, "frames/home.html", page(".button { color: red; }"))
	write(t, dir, "components/apart.html", page("/* .old {} */\nbody { padding: 8px }\n@media (min-width: 1px) {\n  .button:hover { color: red; }\n}"))
	write(t, dir, "components/fine.html", page("html, body.wide { padding: 8px }\n@keyframes rise { from { top: 1px } 50.5% { top: 2px } to { top: 0 } }"))
	r := Check(dir)
	want := "components/apart.html:6: it dresses the component in a <style> of its own (.button:hover), which its copies do not read"
	if len(r.Problems) != 0 || len(r.Warnings) != 1 || !strings.HasPrefix(r.Warnings[0].String(), want) {
		t.Errorf("got %v and %v\nwant %s", r.Problems, r.Warnings, want)
	}
}

// A copy names a variant of its component by an attribute, which only a rule makes one.
func TestACopyThatAsksForAVariantThatIsNoneIsTold(t *testing.T) {
	dir := t.TempDir()
	page := func(style, body string) string {
		return `<link rel="stylesheet" href="../tokens.css"><link rel="stylesheet" href="../components.css"><style>` + style + "</style>\n" + body + "\n"
	}
	button := func(more string) string { return `<a class="button" data-component="button" ` + more + ">Go</a>\n" }
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Shop", "tokens": "tokens.css", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844}]}`)
	write(t, dir, "tokens.css", ":root { --accent: #36c; }\n")
	write(t, dir, "components.css", ".button[data-kind=\"quiet\"], .button[data-kind=danger] { color: gray }\n/* .button[data-kind=\"old\"] {} */\n.button[ data-tone ] { color: red }\n")
	write(t, dir, "components/button.html", page("", `<a class="button" data-kind="main">Go</a>`))
	write(t, dir, "frames/home.html", page(`.button[data-kind="ghost"] { color: teal }`,
		button(`data-kind="quiet"`)+button(`data-kind="danger"`)+button(`data-kind="main"`)+button(`data-kind="ghost"`)+button(`data-tone="warm" data-name="Pay" data-test="size"`)+
			button(`data-kind="quite"`)+button(`data-kind="old"`)+button(`data-size="small"`)+`<i data-kind="none">x</i>`))
	r := Check(dir)
	var got []string
	for _, w := range r.Warnings {
		got = append(got, w.String()+" / "+w.Fix)
	}
	want := []string{
		`frames/home.html:7: a copy of the component "button" says data-kind="quite", which no rule of components.css answers`,
		`frames/home.html:8: a copy of the component "button" says data-kind="old"`,
		`frames/home.html:9: a copy of the component "button" says data-size="small"`,
	}
	if len(r.Problems) != 0 || len(got) != len(want) {
		t.Fatalf("got %v and %v", r.Problems, got)
	}
	for i := range want {
		if !strings.HasPrefix(got[i], want[i]) {
			t.Errorf("got  %s\nwant %s", got[i], want[i])
		}
	}
	if fix := "say one that it has (quiet, danger, ghost), or add a rule for this one"; !strings.HasSuffix(got[0], fix) {
		t.Errorf("got  %s\nwant %s", got[0], fix)
	}
	if fix := `add a rule for it there, [data-size="small"], or take the attribute away`; !strings.HasSuffix(got[2], fix) {
		t.Errorf("got  %s\nwant %s", got[2], fix)
	}
}

// A frame may have guides and columns, and a board fonts of its own: files in its folder that a stylesheet loads.
func TestGuidesAndFontsAreAPartOfABoard(t *testing.T) {
	dir := t.TempDir()
	frame := `{"forge_design_board": 1, "name": "Shop", "tokens": "tokens.css", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844, "guides": %s, "grid": %s}]}`
	write(t, dir, BoardName, fmt.Sprintf(frame, `{"x": [24, 366], "y": [96.5]}`, `{"columns": 4, "gap": 16, "margin": 24, "width": 320}`))
	write(t, dir, "tokens.css", "@font-face {\n  font-family: \"Fraunces\";\n  src: url(\"assets/Fraunces.woff2\") format(\"woff2\");\n}\n")
	write(t, dir, "assets/Fraunces.woff2", "wOF2")
	write(t, dir, "frames/home.html", `<!doctype html><html lang="en"><head><link rel="stylesheet" href="../tokens.css"></head><body data-locked>Tea</body></html>`)
	if r := Check(dir); !r.OK() || len(r.Warnings) > 0 {
		t.Errorf("problems %v, warnings %v", r.Problems, r.Warnings)
	}
	write(t, dir, BoardName, fmt.Sprintf(frame, `{"x": ["left"], "z": [1]}`, `{"columns": 0, "rows": 2}`))
	if err := os.Remove(filepath.Join(dir, "assets/Fraunces.woff2")); err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, p := range Check(dir).Problems {
		got = append(got, p.String())
	}
	for _, want := range []string{"/frames/0/guides/x/0", "/frames/0/guides/z", "/frames/0/grid/columns", "/frames/0/grid/rows", "tokens.css:3: it loads assets/Fraunces.woff2, which is not in the board's folder"} {
		if !strings.Contains(strings.Join(got, "\n"), want) {
			t.Errorf("missing %s in\n%s", want, strings.Join(got, "\n"))
		}
	}
}

// A board starts with the same tokens and the same sheet of its components, whether the command line
// or the app makes it.
func TestTheAppsBoardsStartWithTheSameSheets(t *testing.T) {
	for _, name := range []string{"tokens.css", "components.css"} {
		ours, err := starter.ReadFile("template/" + name)
		if err != nil {
			t.Fatal(err)
		}
		theirs, err := os.ReadFile(filepath.Join("..", "extensions", "builtin", "design", "starter", name))
		if err != nil {
			t.Fatal(err)
		}
		if string(ours) != string(theirs) {
			t.Errorf("template/%s is not Design's starter/%s: copy one over the other", name, name)
		}
	}
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestAFrameLinkedOutOfTheBoardIsAProblem(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("links need rights on Windows")
	}
	dir := t.TempDir()
	outside := t.TempDir()
	write(t, outside, "secret.html", "<p>secret</p>")
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Links", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 800, "height": 600}]}`)
	if err := os.MkdirAll(filepath.Join(dir, "frames"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.html"), filepath.Join(dir, "frames", "home.html")); err != nil {
		t.Fatal(err)
	}
	r := Check(dir)
	if len(r.Problems) != 1 || !strings.Contains(r.Problems[0].Problem, "leads out of the board's folder through a link") {
		t.Fatalf("problems %+v", r.Problems)
	}
	if _, err := Shot(context.Background(), browser.Machine{OS: "linux"}, dir, "home", "", 1); err == nil || !strings.Contains(err.Error(), "not in the board's folder") {
		t.Fatalf("shot of a link out: %v", err)
	}
}

func TestAVersionThisAppDoesNotKnowSaysSo(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, BoardName, `{"forge_design_board": 2, "name": "Later", "frames": []}`)
	r := Check(dir)
	if len(r.Problems) != 1 || r.Problems[0].Field != "/forge_design_board" || !strings.Contains(r.Problems[0].Problem, "version 1") {
		t.Fatalf("problems %+v", r.Problems)
	}
	write(t, dir, BoardName, "{\n  \"name\": \"x\",\n  oops\n}")
	r = Check(dir)
	if len(r.Problems) != 1 || r.Problems[0].Line != 3 || !strings.HasPrefix(r.Problems[0].Problem, "it is not JSON") {
		t.Fatalf("problems %+v", r.Problems)
	}
	if r := Check(t.TempDir()); len(r.Problems) != 1 || !strings.Contains(r.Problems[0].Fix, "forge dash board new") {
		t.Fatalf("no board: %+v", r.Problems)
	}
}

// fakeBrowser is a program that stands in for Chrome: it writes its arguments beside it and copies a
// picture to where --screenshot asks.
func fakeBrowser(t *testing.T) (string, string) {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in browser is a shell script")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("no sh")
	}
	dir := t.TempDir()
	write(t, dir, "picture.png", "\x89PNG\r\n\x1a\nstand-in")
	args := filepath.Join(dir, "args.txt")
	script := "#!/bin/sh\nhere=\"${0%/*}\"\nfor a in \"$@\"; do echo \"$a\" >> \"$here/args.txt\"; case \"$a\" in --screenshot=*) cp \"$here/picture.png\" \"${a#--screenshot=}\";; esac; done\n"
	program := filepath.Join(dir, "chrome")
	if err := os.WriteFile(program, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return program, args
}

func machine(chrome string) browser.Machine {
	return browser.Machine{
		OS:   "linux",
		Home: os.TempDir(),
		Getenv: func(name string) string {
			if name == browser.ChromeVariable {
				return chrome
			}
			return ""
		},
		Exists: func(path string) bool {
			_, err := os.Stat(path)
			return err == nil
		},
		LookPath: func(string) (string, error) { return "", exec.ErrNotFound },
		Resolve:  filepath.EvalSymlinks,
	}
}

func TestAShotDrawsTheFrameAtItsSizeWithNoNetwork(t *testing.T) {
	program, argsFile := fakeBrowser(t)
	dir, _, err := New(t.TempDir(), "Phone")
	if err != nil {
		t.Fatal(err)
	}
	write(t, dir, BoardName, `{"forge_design_board": 1, "name": "Phone", "frames": [
	  {"id": "home", "title": "Home", "file": "frames/home.html", "x": 0, "y": 0, "width": 390, "height": 844}]}`)
	picture, err := Shot(context.Background(), machine(program), dir, "home", "", 2)
	if err != nil {
		t.Fatal(err)
	}
	if picture.File != filepath.Join(dir, ShotsDir, "home.png") || picture.Width != 390 || picture.Height != 844 || picture.Scale != 2 || picture.Browser != "chrome" {
		t.Errorf("picture %+v", picture)
	}
	if data, _ := os.ReadFile(picture.File); !strings.HasPrefix(string(data), "\x89PNG") {
		t.Errorf("wrote %q", data)
	}
	// Git leaves the board's pictures out.
	if data, _ := os.ReadFile(filepath.Join(dir, ShotsDir, ".gitignore")); string(data) != "*\n" {
		t.Errorf(".gitignore %q", data)
	}
	args, _ := os.ReadFile(argsFile)
	real, _ := filepath.EvalSymlinks(dir) // macOS's temp folder is behind a link
	for _, want := range []string{"--headless=new", "--window-size=390,844", "--force-device-scale-factor=2", "--host-resolver-rules=MAP * ~NOTFOUND",
		(&url.URL{Scheme: "file", Path: filepath.ToSlash(filepath.Join(real, "frames", "home.html"))}).String()} {
		if !strings.Contains(string(args), want+"\n") {
			t.Errorf("no %s in %s", want, args)
		}
	}
	if strings.Contains(string(args), "no-sandbox") {
		t.Error("the sandbox was turned off")
	}
	// Elsewhere when told; a frame the board does not have says which it has.
	out := filepath.Join(t.TempDir(), "shots", "phone.png")
	if picture, err := Shot(context.Background(), machine(program), dir, "home", out, 1); err != nil || picture.File != out {
		t.Errorf("--out: %+v %v", picture, err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(out), ".gitignore")); err == nil {
		t.Error("a .gitignore in a folder that is not the board's")
	}
	if _, err := Shot(context.Background(), machine(program), dir, "cart", "", 1); err == nil || !strings.Contains(err.Error(), "[home]") {
		t.Errorf("an unknown frame: %v", err)
	}
}

func TestAShotWithNoBrowserSaysSoPlainly(t *testing.T) {
	dir, _, err := New(t.TempDir(), "None")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Shot(context.Background(), machine(""), dir, "home", "", 1); !errors.Is(err, ErrNoBrowser) {
		t.Fatalf("no browser: %v", err)
	}
	if _, err := Shot(context.Background(), machine("/no/such/chrome"), dir, "home", "", 1); !errors.Is(err, browser.ErrNoChrome) ||
		!strings.Contains(err.Error(), browser.ChromeVariable) {
		t.Fatalf("a named browser that is not there: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, ShotsDir)); err == nil {
		t.Error("a shot folder with no picture")
	}
}

// The board's problems are the extensions' Problem, so the app shows both the same way.
var _ = extensions.Problem{}
