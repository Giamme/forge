package extensions

// ListFolder and ReadFile answer files.list and files.read as an extension's page has them from the app, for a program that
// shows such a page by itself (dash/internal/boards/bench.go): the same files, links and limits. root is the folder on the
// disk, and href where the page loads its files from.
func ListFolder(root, href, folder, sub string, deep bool) (any, *CallError) {
	return listFolder(root, href, folder, sub, deep)
}

// ReadFile is a file of such a folder.
func ReadFile(root, href, name string) (any, *CallError) { return readFile(root, href, name) }
