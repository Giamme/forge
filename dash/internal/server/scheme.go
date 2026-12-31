package server

// A frame shows a project's page in the dark or in the light by its address: ~project-dark/ and
// ~project-light/ serve the files of ~project/ as a browser that prefers that scheme takes them. The
// browser itself has no such switch for a sandboxed frame: the page in it follows the system's setting,
// whatever the frame around it says. What a page links by a relative address comes the same way.

// mostSchemed is the most a file may weigh to be read for its scheme.
const mostSchemed = 4 << 20

var schemed = map[string]bool{".html": true, ".css": true, ".svg": true, ".js": true, ".mjs": true}
