"""trace.py FROM TO: a throwaway copy of the window's sources that writes down when each step was reached."""
import pathlib, shutil, sys
source, to = map(pathlib.Path, sys.argv[1:3])
shutil.copytree(source, to)
(to / 'trace.go').write_text('''package main

import (
	"fmt"
	"os"
	"path/filepath"
	"time"
)

func trace(what string) {
	f, err := os.OpenFile(filepath.Join(os.TempDir(), "forge-trace.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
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
put('bundle_darwin.go', ('	s.Version = versionOf(s.Program)\n	goOnAsNew(app, o.stateDir, s, stderr)\n',
    '	trace("knows its app")\n	s.Version = versionOf(s.Program)\n	trace("knows the version")\n	goOnAsNew(app, o.stateDir, s, stderr)\n	trace("is no older than the app")\n'))
put('start.go', ('	link, err := d.starter.open(d.stderr)\n	if err != nil || d.goos', '	trace("asks for the app")\n	link, err := d.starter.open(d.stderr)\n	trace("has the app")\n	if err != nil || d.goos'),
    ('		d.load(link)\n	}\n}\n', '		trace("loads the app\'s page")\n		d.load(link)\n	}\n}\n'))
put('window.go', ('	letIn := alone(o.stateDir)\n', '	trace("show")\n	letIn := alone(o.stateDir)\n'),
    ('	over := sync.OnceFunc(d.over)\n', '	trace("is the only one")\n	over := sync.OnceFunc(d.over)\n'),
    ('	at := d.address()\n	win := d.app', '	trace("makes the window")\n	at := d.address()\n	win := d.app'),
    ('	d.wire()\n}\n', '	d.wire()\n	trace("made the window")\n}\n'),
    ('		opening := d.current() == nil // it is the window\'s own page\n', '		trace("a page is loaded")\n		opening := d.current() == nil // it is the window\'s own page\n'),
    ('	d.was.Store(true)\n', '	d.was.Store(true)\n	trace("the app\'s page is ready")\n'))
put('opening.go', ('	d.since.Store(time.Now().UnixMilli())\n', '	trace("its first page is asked for")\n	d.since.Store(time.Now().UnixMilli())\n'))
