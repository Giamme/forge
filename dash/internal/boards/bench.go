package boards

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// bench has Design's own pages work on a board with no app: it serves them, the kit and the board's files to the browser that
// this program starts, on a port of this computer and under a key that nobody else knows, for as long as the work takes.
// Nothing is written through it.
type bench struct {
	name    string // the board, as Design calls it
	folders map[string]folderAt
	base    string // the address that all of it stands under, with the key and a / at its end
	server  *http.Server
	told    chan []byte // what the page says, once
}

// folderAt is a folder of the project as Design knows it: where it is, and of the folder of all boards the only one that the
// page may see, "" for any.
type folderAt struct{ root, only string }

// benchMost is the most that a page may say.
const benchMost = 64 << 20

// pageRules are what a page of the bench may do: load what the bench serves, and nothing else.
const pageRules = "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; form-action 'none'; base-uri 'self'"

// newBench serves the board in dir, a real path. The project's folders are those around it, wherever it is.
func newBench(dir string, b *Board) (*bench, error) {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return nil, err
	}
	s := &bench{name: filepath.Base(real), folders: map[string]folderAt{}, told: make(chan []byte, 1)}
	if b.Kind == KindSystem {
		// The boards beside it are asked what of it they use.
		s.name = SystemFolder
		s.folders[SystemFolder] = folderAt{root: real}
		s.folders[DefaultFolder] = folderAt{root: filepath.Join(filepath.Dir(real), "boards")}
	} else {
		s.folders[DefaultFolder] = folderAt{root: filepath.Dir(real), only: s.name}
		s.folders[SystemFolder] = folderAt{root: systemOf(dir)}
	}
	key := make([]byte, 16)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	at, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	s.base = fmt.Sprintf("http://%s/%s/", at.Addr(), hex.EncodeToString(key))
	s.server = &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
	go func() { _ = s.server.Serve(at) }()
	return s, nil
}

func (s *bench) close() { _ = s.server.Close() }

// address is a page of the bench, with what is asked of it.
func (s *bench) address(page string, asked url.Values) string {
	return s.base + page + "?" + asked.Encode()
}

// page is a page of the board, by its path in the board's folder.
func (s *bench) page(file string, asked url.Values) string {
	at := s.name + "/" + file
	if rest, ok := strings.CutPrefix(file, systemPath); ok {
		at = SystemFolder + "/" + rest
	} else if s.name != SystemFolder {
		at = DefaultFolder + "/" + at
	}
	return s.address("~project/"+(&url.URL{Path: at}).EscapedPath(), asked)
}

func (s *bench) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	base, _ := url.Parse(s.base)
	name, ok := strings.CutPrefix(r.URL.Path, base.Path)
	if r.Host != base.Host || len(r.URL.Path) < len(base.Path) || subtle.ConstantTimeCompare([]byte(r.URL.Path[:len(base.Path)]), []byte(base.Path)) != 1 || !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if r.Method == http.MethodPost && name == "~told" {
		s.hear(w, r)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "nothing is written here", http.StatusMethodNotAllowed)
		return
	}
	if does, ok := strings.CutPrefix(name, "~files/"); ok {
		s.files(w, does, r.URL.Query())
		return
	}
	if file, ok := strings.CutPrefix(name, "~project/"); ok {
		s.project(w, r, file)
		return
	}
	if file, ok := strings.CutPrefix(name, "~kit/"); ok {
		serveOwn(w, r, extensions.Kit, file)
		return
	}
	serveOwn(w, r, designFiles, name)
}

// designFiles are the files of the Design extension, as the app has them.
var designFiles = func() fs.FS {
	sub, err := fs.Sub(extensions.BuiltInFS(), "design")
	if err != nil {
		panic(err)
	}
	return sub
}()

// hear takes what the page has to say: the first time counts.
func (s *bench) hear(w http.ResponseWriter, r *http.Request) {
	said, err := io.ReadAll(http.MaxBytesReader(w, r.Body, benchMost))
	if err != nil {
		http.Error(w, err.Error(), http.StatusRequestEntityTooLarge)
		return
	}
	select {
	case s.told <- said:
	default:
	}
	w.WriteHeader(http.StatusNoContent)
}

// files answers files.list and files.read for the folders of the project.
func (s *bench) files(w http.ResponseWriter, does string, q url.Values) {
	folder, name := q.Get("folder"), q.Get("path")
	var answer any
	at, cerr := s.folderOf(folder, name)
	href := "~project/" + folder + "/"
	switch {
	case cerr != nil:
	case does == "list":
		answer, cerr = extensions.ListFolder(at.root, href, folder, name, q.Get("deep") != "")
	case does == "read":
		answer, cerr = extensions.ReadFile(at.root, href, name)
	default:
		cerr = &extensions.CallError{Kind: extensions.KindUnavailable, Message: "nothing but list and read is there"}
	}
	w.Header().Set("Content-Type", "application/json")
	if cerr != nil {
		w.WriteHeader(http.StatusNotFound)
		answer = cerr
	}
	_ = json.NewEncoder(w).Encode(answer)
}

// folderOf is a folder that the page may see, for one of its files.
func (s *bench) folderOf(folder, name string) (folderAt, *extensions.CallError) {
	at, ok := s.folders[folder]
	if !ok || (at.only != "" && name != at.only && !strings.HasPrefix(name, at.only+"/")) {
		return at, &extensions.CallError{Kind: extensions.KindPermission, Message: folder + "/" + name + " is not of this board"}
	}
	root, err := filepath.EvalSymlinks(at.root)
	if err != nil {
		return at, &extensions.CallError{Kind: extensions.KindUnavailable, Message: "the project has no folder " + folder}
	}
	at.root = root
	return at, nil
}

// project gives a file of the board. A page of it gets a script that has its root wear a look (wear.js), where that is asked.
func (s *bench) project(w http.ResponseWriter, r *http.Request, file string) {
	for folder := range s.folders {
		name, ok := strings.CutPrefix(file, folder+"/")
		if !ok {
			continue
		}
		at, cerr := s.folderOf(folder, name)
		kind := extensions.FileTypes[strings.ToLower(path.Ext(name))]
		if cerr != nil || kind == "" || !fs.ValidPath(name) || extensions.DotPart(name) {
			break
		}
		real, err := extensions.Inside(at.root, filepath.FromSlash(name))
		if err != nil {
			break
		}
		w.Header().Set("Content-Type", kind)
		w.Header().Set("Content-Security-Policy", pageRules)
		if asked := r.URL.Query(); asked.Has("wear") && strings.HasPrefix(kind, "text/html") {
			page, err := os.ReadFile(real)
			if err != nil {
				break
			}
			_, _ = w.Write(withScript(page, s.address("wear.js", asked)))
			return
		}
		http.ServeFile(w, r, real)
		return
	}
	http.NotFound(w, r)
}

func serveOwn(w http.ResponseWriter, r *http.Request, from fs.FS, name string) {
	kind := extensions.FileTypes[strings.ToLower(path.Ext(name))]
	data, err := fs.ReadFile(from, name)
	if err != nil || kind == "" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", kind)
	w.Header().Set("Content-Security-Policy", pageRules)
	http.ServeContent(w, r, "", time.Time{}, strings.NewReader(string(data)))
}

// headStart is where a page says its head, or else where what it says begins.
var headStart = regexp.MustCompile(`(?i)<head(?:\s[^>]*)?>`)

func withScript(page []byte, address string) []byte {
	script := []byte(`<script type="module" src="` + strings.ReplaceAll(address, "&", "&amp;") + `"></script>`)
	if at := headStart.FindIndex(page); at != nil {
		return append(append(append([]byte{}, page[:at[1]]...), script...), page[at[1]:]...)
	}
	return append(append([]byte{}, page...), script...)
}

// errNoAnswer is a page that never said that it was done.
var errNoAnswer = errors.New("it took too long to look at the board")

// hearing waits for what the page says while visit has it open, and ends that.
func (s *bench) hearing(ctx context.Context, visit func(done <-chan struct{}) error) ([]byte, error) {
	done := make(chan struct{})
	ended := make(chan error, 1)
	go func() { ended <- visit(done) }()
	select {
	case said := <-s.told:
		close(done)
		<-ended
		return said, nil
	case err := <-ended:
		close(done)
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, errNoAnswer
		}
		if err == nil {
			err = errNoAnswer
		}
		return nil, err
	}
}
