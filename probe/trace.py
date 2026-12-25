"""trace.py FROM TO: a throwaway copy of the window's sources that hands the page a script that lies in a file, and notes its answer."""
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
name = to / 'window.go'
text = name.read_text()
for old, new in (('RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { d.hear(message, from) },', 'RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { heard(message); d.hear(message, from) },'),
                 ('	paintGround(d.size.Ground)\n', '	go d.asks()\n	paintGround(d.size.Ground)\n'),
                 ('application.WindowsOptions{', 'application.WindowsOptions{AdditionalBrowserArgs: []string{"--remote-debugging-port=9333"}, ')):
    assert text.count(old) == 1, old
    text = text.replace(old, new)
name.write_text(text)
