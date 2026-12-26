"""trace.py FROM TO: a throwaway copy of the window's sources whose page can take the program out of the Dock and put it back."""
import pathlib, shutil, sys
source, to = map(pathlib.Path, sys.argv[1:3])
shutil.copytree(source, to)
name = to / 'window.go'
text = name.read_text()
old = 'RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) { d.hear(message, from) },'
new = '''RawMessageHandler: func(_ application.Window, message string, from *application.OriginInfo) {
			switch message {
			case "trial:out":
				d.onMain(func() { d.inDock(false) })
			case "trial:in":
				d.onMain(func() { d.inDock(true) })
			case "trial:again":
				d.showMenu()
			case "trial:anew":
				d.onMain(func() { badge(d.win, 0) })
				d.showMenu()
			}
			d.hear(message, from)
		},'''
assert text.count(old) == 1, 'the handler is written another way now'
name.write_text(text.replace(old, new))
