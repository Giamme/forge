package boards

import (
	"context"
	"encoding/json"
	"errors"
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
	if got := strings.Join(files, ","); got != ".gitignore,board.json,comments.json,frames/home.html,tokens.css" {
		t.Errorf("files %s", got)
	}
	r := Check(dir)
	if !r.OK() || len(r.Warnings) != 0 {
		t.Fatalf("problems %+v warnings %+v", r.Problems, r.Warnings)
	}
	if r.Board.Name != "Checkout flow, v2!" || r.Board.Start != "home" || len(r.Board.Frames) != 1 {
		t.Errorf("board %+v", r.Board)
	}
	if data, _ := os.ReadFile(filepath.Join(dir, ".gitignore")); !strings.Contains(string(data), ShotsDir) {
		t.Errorf(".gitignore %q", data)
	}
	// Not over a board that is there, nor with a name of no letter.
	if _, _, err := New(in, "checkout flow v2"); err == nil || !strings.Contains(err.Error(), "not empty") {
		t.Errorf("over a board: %v", err)
	}
	if _, _, err := New(in, "!!!"); err == nil {
		t.Error("a name with no letter")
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
    {"id": "tiny", "title": "Tiny", "file": "frames/tiny.html", "x": 7000, "y": 0, "width": 100, "height": 400}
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
		`problem board.json /frames/4/width 0 it is below 200`,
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
	picture := filepath.Join(dir, "picture.png")
	write(t, dir, "picture.png", "\x89PNG\r\n\x1a\nstand-in")
	args := filepath.Join(dir, "args.txt")
	script := "#!/bin/sh\nfor a in \"$@\"; do echo \"$a\" >> '" + args + "'; case \"$a\" in --screenshot=*) cp '" + picture + "' \"${a#--screenshot=}\";; esac; done\n"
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
	args, _ := os.ReadFile(argsFile)
	real, _ := filepath.EvalSymlinks(dir) // macOS's temp folder is behind a link
	for _, want := range []string{"--headless=new", "--window-size=390,844", "--force-device-scale-factor=2", "--host-resolver-rules=MAP * ~NOTFOUND",
		"file://" + filepath.ToSlash(filepath.Join(real, "frames", "home.html"))} {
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
