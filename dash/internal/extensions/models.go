package extensions

import (
	"fmt"
	"net/url"
	"path"
	"slices"
	"strings"
)

// Models (Contract 11 of the extensions plan): small models an extension runs on the user's computer,
// in its own frame. A model is data, never a program the app starts: its files are fetched by the app
// after a click, over https from a public address, checked against the hash the manifest names, kept
// once however many extensions use them (modelstore.go), and served to the extension's own frames with
// ranges, under ~models/<model>/. One small enough ships in the extension's folder instead.

// Model is one model an extension declares.
type Model struct {
	ID      string      `json:"id"`
	Title   string      `json:"title"`
	About   string      `json:"about,omitempty"`
	License string      `json:"license"`
	Home    string      `json:"home,omitempty"`
	Needs   []string    `json:"needs,omitempty"`
	Memory  int         `json:"memory,omitempty"` // MB, for the card
	Files   []ModelFile `json:"files"`
}

// ModelFile is one of a model's files: fetched when it has a URL, else shipped in the folder.
type ModelFile struct {
	Path   string `json:"path"`
	URL    string `json:"url,omitempty"`
	SHA256 string `json:"sha256,omitempty"`
	Size   int64  `json:"size,omitempty"`
}

// Limits of what a model may hold.
const (
	MaxModelFile = 8 << 30  // a file
	MaxModels    = 16 << 30 // everything an extension declares
)

// ComputerMemory is how many GB of memory this computer has, a part of one counted as whole, or 0 where that is not
// known. An extension reads from it which way to run a model: a page cannot ask how much memory a graphics card has.
func ComputerMemory() int {
	bytes, _ := memory()
	return int((bytes + 1<<30 - 1) >> 30)
}

// Fetched says whether the app fetches the file, rather than finding it in the folder.
func (f ModelFile) Fetched() bool { return f.URL != "" }

// Bytes is how much of the model the app fetches.
func (m Model) Bytes() int64 {
	var n int64
	for _, f := range m.Files {
		if f.Fetched() {
			n += f.Size
		}
	}
	return n
}

// Hosts are the hosts its files come from, for the card.
func (m Model) Hosts() []string {
	var out []string
	for _, f := range m.Files {
		if u, err := url.Parse(f.URL); err == nil && u.Host != "" && !slices.Contains(out, u.Hostname()) {
			out = append(out, u.Hostname())
		}
	}
	slices.Sort(out)
	return out
}

// ModelNamed is the manifest's model with that id.
func (m *Manifest) ModelNamed(id string) (Model, bool) {
	if m == nil {
		return Model{}, false
	}
	for _, model := range m.Models {
		if model.ID == id {
			return model, true
		}
	}
	return Model{}, false
}

// notWeights are files that are not a model's data. The pickled formats run code when they are opened;
// the rest are pages, scripts, programs and archives. Code ships in the extension's folder, where its
// card and its review see it.
var notWeights = map[string]string{
	".pkl": "a pickle", ".pickle": "a pickle", ".pt": "a pickle", ".pth": "a pickle", ".ckpt": "a pickle", ".joblib": "a pickle",
	".js": "a script", ".mjs": "a script", ".cjs": "a script", ".ts": "a script", ".py": "a script", ".sh": "a script",
	".bat": "a script", ".cmd": "a script", ".ps1": "a script",
	".html": "a page", ".htm": "a page", ".xhtml": "a page", ".xml": "a page", ".svg": "a page", ".css": "a page",
	".exe": "a program", ".dll": "a program", ".so": "a program", ".dylib": "a program", ".node": "a program", ".jar": "a program", ".app": "a program",
	".zip": "an archive", ".tar": "an archive", ".gz": "an archive", ".tgz": "an archive", ".xz": "an archive", ".7z": "an archive", ".rar": "an archive",
}

// modelProblems are the check's findings about models.
func modelProblems(m *Manifest, ask asker, add adder) {
	seen := map[string]bool{}
	var all int64
	for i, model := range m.Models {
		at := pointer("/models", i)
		if seen[model.ID] {
			add(at+"/id", fmt.Sprintf("another model has the id %q", model.ID), "give each model its own id")
		}
		seen[model.ID] = true
		if len(m.Panels) == 0 && m.Background == "" {
			add(at, "no page of this extension can run it", "a model runs in a panel or the background page")
		}
		paths := map[string]bool{}
		for j, f := range model.Files {
			at := pointer(at+"/files", j)
			if paths[f.Path] {
				add(at+"/path", fmt.Sprintf("another file of this model is %q", f.Path), "list each file once")
			}
			paths[f.Path] = true
			if kind, ok := notWeights[strings.ToLower(path.Ext(f.Path))]; ok {
				fix := "list the weights as .onnx, .safetensors, .gguf or .bin, with their .json files"
				if kind != "a pickle" {
					fix = "code ships in the extension's folder; a model's files are its weights and their settings"
				}
				add(at+"/path", fmt.Sprintf("%s is %s, not a model's data", f.Path, kind), fix)
			}
			if !f.Fetched() {
				if f.SHA256 != "" {
					add(at+"/sha256", "a file that ships in the folder has no hash of its own", "remove it: the folder's own hash covers the file")
				}
				if problem := ask(question{name: f.Path}); problem != "" {
					add(at+"/path", problem, "ship the file in the folder, or give its url, sha256 and size")
				}
				continue
			}
			all += f.Size
			if f.SHA256 == "" {
				add(at+"/sha256", "a file the app fetches needs its hash", "give the file's SHA-256: shasum -a 256 <file>")
			}
			if f.Size == 0 {
				add(at+"/size", "a file the app fetches needs its size", "give its size in bytes")
			}
			u, err := url.Parse(f.URL)
			if err != nil || u.Host == "" || u.User != nil || u.Port() != "" && u.Port() != "443" {
				add(at+"/url", "the address is not one the app fetches from", "write https://host/path, with no user name and no port")
			}
		}
	}
	if all > MaxModels {
		add("/models", fmt.Sprintf("the models come to %s", SizeText(all)), fmt.Sprintf("%s at most for one extension", SizeText(MaxModels)))
	}
}

// SizeText writes bytes for people: 1.7 GB, 26 MB, 12 KB.
func SizeText(n int64) string {
	switch {
	case n >= 1e9:
		return strings.Replace(fmt.Sprintf("%.1f GB", float64(n)/1e9), ".0 GB", " GB", 1)
	case n >= 1e6:
		return fmt.Sprintf("%.0f MB", float64(n)/1e6)
	case n >= 1e3:
		return fmt.Sprintf("%.0f KB", float64(n)/1e3)
	}
	return fmt.Sprintf("%d bytes", n)
}
