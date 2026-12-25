"""trace.py FROM TO: a throwaway copy of the window's sources that writes down when each step was reached."""
import pathlib, shutil, sys
source, to = map(pathlib.Path, sys.argv[1:3])
shutil.copytree(source, to)
(to / 'trace.go').write_text('''package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// heard notes what the page answers, and asks hands the page a script that lies in a file.
func heard(message string) {
	if strings.HasPrefix(message, "trial:") {
		trace(message)
	}
}

func (d *desktop) asks() {
	<-d.up
	home, _ := os.UserHomeDir()
	at := filepath.Join(home, "forge-ask.js")
	for ; ; time.Sleep(50 * time.Millisecond) {
		if script, err := os.ReadFile(at); err == nil {
			os.Remove(at)
			d.tell(string(script))
		}
	}
}

func trace(what string) {
	home, _ := os.UserHomeDir()
	f, err := os.OpenFile(filepath.Join(home, "forge-trace.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err == nil {
		fmt.Fprintf(f, "%d [%d] %s\\n", time.Now().UnixMilli(), os.Getpid(), what)
		f.Close()
	}
}
''')


def put(name, *pairs):
    text = (to / name).read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (name, text.count(old), old)
        text = text.replace(old, new)
    (to / name).write_text(text)


put('main.go', ('func main() {\n', 'func main() {\n\ttrace("the program runs")\n'))
put('bundle_darwin.go', ('	if changedSince(', '	trace("knows its app")\n	if changedSince('),
    ('		goOnAsNew(app, o.stateDir, s, stderr)\n	}\n', '		goOnAsNew(app, o.stateDir, s, stderr)\n		trace("compared itself with the app")\n	}\n'))
put('first_darwin.go', ('	application.InvokeSync(func() {\n', '	trace("there is a window")\n	application.InvokeSync(func() {\n'),
    ('	d.win.Show()\n', '	trace("shows it")\n	d.win.Show()\n	trace("has shown it")\n'))
put('start.go', ('	link, err := d.starter.open(d.stderr)\n	if err == nil {\n', '	trace("asks for the app")\n	link, err := d.starter.open(d.stderr)\n	trace("has the app")\n	if err == nil {\n'),
    ('	case d.current() == before: // else a second open has brought it\n', '	case d.current() == before: // else a second open has brought it\n		trace("loads the app\'s page")\n'))
put('window.go', ('	letIn := alone(o.stateDir)\n', '	trace("show")\n	letIn := alone(o.stateDir)\n'),
    ('	d.size.Ground = d.size.Ground.opening(systemDark())\n', '	trace("asks whether it is dark")\n	d.size.Ground = d.size.Ground.opening(systemDark())\n	trace("knows whether it is dark")\n'),
    ('	letIn()\n	keepPlain()\n', '	trace("listens")\n	letIn()\n	keepPlain()\n	trace("kept it plain")\n'),
    ('	if link == nil {\n		go d.startAgain()\n	}\n', '	trace("has the notes")\n	if link == nil {\n		go d.startAgain()\n	}\n'),
    ('	if d.goos == "darwin" {\n		d.app.Menu.Set(d.menuBar())\n', '	trace("has an application")\n	if d.goos == "darwin" {\n		d.app.Menu.Set(d.menuBar())\n		trace("has a menu")\n'),
    ('	over := sync.OnceFunc(d.over)\n', '	trace("is the only one")\n	over := sync.OnceFunc(d.over)\n'),
    ('	at := d.address()\n	win := d.app', '	trace("makes the window")\n	at := d.address()\n	win := d.app'),
    ('	d.wire()\n	go d.showFirst()\n}\n', '	d.wire()\n	trace("made the window")\n	go d.showFirst()\n}\n'),
    ('		opening := d.current() == nil // it is the window\'s own page\n', '		trace("a page is loaded")\n		opening := d.current() == nil // it is the window\'s own page\n'),
    ('	d.was.Store(true)\n', '	d.was.Store(true)\n	trace("the app\'s page is ready")\n'))
put('opening.go', ('	d.since.Store(time.Now().UnixMilli())\n', '	trace("its first page is asked for")\n	d.since.Store(time.Now().UnixMilli())\n'))
put('window.go', ('RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { d.hear(message, from) },', 'RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { heard(message); d.hear(message, from) },'),
    ('	paintGround(d.size.Ground)\n', '	go d.asks()\n	paintGround(d.size.Ground)\n'))
