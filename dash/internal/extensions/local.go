package extensions

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"strings"
)

// Local programs (Contract 12 of the extensions plan): programs the user already runs on this computer,
// such as Ollama, LM Studio or ComfyUI, that an extension may talk to. Every other local address stays
// closed to an extension (net.go); this is one door in that wall, and a narrow one:
//
//   - The manifest names the program, its port, how to tell it (the probe) and each call the extension may
//     make. The card lists them all, and anything else is refused.
//   - The app makes the calls, never the frame (localcall.go): it connects to 127.0.0.1 or ::1, written as
//     numbers, with no proxy, follows no redirect, and sends neither its token nor a cookie.
//   - It asks the probe first, so a prompt never goes to some other program that listens on that port.
//   - The app's own ports, and ports where a plain request can run code or read data, are refused as the
//     call is made, whatever the manifest or the user's own choice of port says.
//   - A call that changes something is asked for first, in a dialog of the app's, and read-only mode
//     refuses it.

// Local is one program of the user's computer an extension may talk to.
type Local struct {
	ID       string      `json:"id"`
	Title    string      `json:"title"`
	About    string      `json:"about,omitempty"` // what the extension uses it for
	Port     int         `json:"port"`
	Optional bool        `json:"optional,omitempty"` // the extension is useful without it
	Probe    LocalProbe  `json:"probe"`
	Calls    []LocalCall `json:"calls"`
}

// LocalProbe is how to tell the program: a GET of Path answers a JSON object with the name Has in it.
type LocalProbe struct {
	Path string `json:"path"`
	Has  string `json:"has"`
}

// LocalCall is one call an extension may make. A * may end its path, and stands for the rest.
type LocalCall struct {
	Method  string `json:"method"`
	Path    string `json:"path"`
	Title   string `json:"title,omitempty"` // what it does, in words, for the card and the dialog
	Stream  bool   `json:"stream,omitempty"`
	Changes bool   `json:"changes,omitempty"`
}

// LocalChoice is what the user chose for one program of an extension: it stays in the consent file, where
// no extension writes.
type LocalChoice struct {
	Off  bool `json:"off,omitempty"`
	Port int  `json:"port,omitempty"` // 0 for the manifest's
}

var (
	ErrNoLocal   = errors.New("there is no such program in this extension")
	ErrLocalPort = errors.New("the port was not kept")
)

// refusedPorts are ports where a plain request can run code or read data: debuggers, containers,
// databases and notebooks, and forge's own pages. A program an extension talks to is none of these.
var refusedPorts = map[int]string{
	4444: "a browser's remote control", 5858: "Node.js's debugger", 9222: "a browser's debugger", 9229: "Node.js's debugger",
	2375: "Docker", 2376: "Docker", 2379: "etcd", 8500: "Consul", 10250: "Kubernetes", 8888: "Jupyter",
	1433: "SQL Server", 1521: "Oracle", 3306: "MySQL", 5432: "PostgreSQL", 5984: "CouchDB", 6379: "Redis", 7474: "Neo4j",
	8086: "InfluxDB", 8123: "ClickHouse", 9200: "Elasticsearch", 11211: "memcached", 27017: "MongoDB",
	8765: "forge's dashboard", 8766: "the forge app",
}

// LocalPortProblem says why no extension may talk to a port, or "" when one may.
func LocalPortProblem(port int) string {
	if port < 1024 || port > 65535 {
		return fmt.Sprintf("port %d is not one of a program's own: they go from 1024 to 65535", port)
	}
	if who := refusedPorts[port]; who != "" {
		return fmt.Sprintf("port %d is where %s listens: an extension never talks to it", port, who)
	}
	return ""
}

// localPortProblem is LocalPortProblem at the time of a call, when the app knows its own ports too.
func (m *Manager) localPortProblem(port int) string {
	if m.opts.OwnPorts != nil && slices.Contains(m.opts.OwnPorts(), port) {
		return fmt.Sprintf("port %d is the app's own: an extension never talks to it", port)
	}
	return LocalPortProblem(port)
}

// LocalNamed is the manifest's program with that id.
func (m *Manifest) LocalNamed(id string) (Local, bool) {
	if m == nil {
		return Local{}, false
	}
	i := slices.IndexFunc(m.Local, func(l Local) bool { return l.ID == id })
	if i < 0 {
		return Local{}, false
	}
	return m.Local[i], true
}

// NoLocal is the refusal of a call to a program the manifest does not name.
func NoLocal(id string) *CallError {
	return callError(KindInvalid, "there is no program %q in the manifest's local", clipText(id, 64)).
		at("/local", "name the program in the manifest's local, with its port, its probe and its calls")
}

// Call is the declared call a request is: the one with its very path, else the one whose * reaches it with
// the longest start. A path that a program would read as that of a declared change is a change too, however
// it is written.
func (l Local) Call(method, path string) (LocalCall, bool) {
	var found LocalCall
	ok := false
	changes := false
	for _, c := range l.Calls {
		if c.Method != method {
			continue
		}
		if c.Changes && strings.EqualFold(strings.TrimRight(c.Path, "/"), strings.TrimRight(path, "/")) {
			changes = true
		}
		start, open := strings.CutSuffix(c.Path, "*")
		switch {
		case !open && c.Path == path:
			return c, true
		case open && len(path) > len(start) && strings.HasPrefix(path, start) && (!ok || len(c.Path) > len(found.Path)):
			found, ok = c, true
		}
	}
	found.Changes = found.Changes || changes
	return found, ok
}

// localPathProblem says what is wrong with the path of a call, or "": it is written as it goes over the
// wire, from the program's root, with no query, no step up and no letter hidden behind a %.
func localPathProblem(path string) string {
	switch {
	case !strings.HasPrefix(path, "/"):
		return "a path starts with /"
	case len(path) > 2000:
		return "a path is 2,000 characters at most"
	case strings.Contains(path, "?"):
		return "the query goes in query, not in the path"
	case strings.Contains(path, "//"):
		return "a path has no empty part"
	}
	for i := 0; i < len(path); i++ {
		if c := path[i]; c <= ' ' || c > '~' || strings.IndexByte("\"#<>\\^`{|}*", c) >= 0 {
			return fmt.Sprintf("a path has no %q: write it as encodeURIComponent does", string(rune(c)))
		}
		if path[i] != '%' {
			continue
		}
		if i+2 >= len(path) || unhex(path[i+1]) < 0 || unhex(path[i+2]) < 0 {
			return "a % in a path has two hexadecimal digits after it"
		}
		switch c := byte(unhex(path[i+1])<<4 | unhex(path[i+2])); {
		case c < ' ' || c == 0x7f || c == '\\':
			return "a path has no control character and no backslash"
		case c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte("-._~", c) >= 0:
			return "a path writes letters, digits, -, ., _ and ~ as they are"
		}
	}
	whole, err := url.PathUnescape(path)
	if err != nil {
		return "the path does not read"
	}
	for _, part := range strings.Split(whole, "/") {
		// What comes after a ; is a parameter of the part to some servers.
		if name, _, _ := strings.Cut(part, ";"); name == "." || name == ".." {
			return "a path has no . and no .. as a part"
		}
	}
	return ""
}

func unhex(c byte) int {
	switch {
	case c >= '0' && c <= '9':
		return int(c - '0')
	case c >= 'a' && c <= 'f':
		return int(c-'a') + 10
	case c >= 'A' && c <= 'F':
		return int(c-'A') + 10
	}
	return -1
}

// localProblems are the check's findings about local programs.
func localProblems(m *Manifest, add adder) {
	seen := map[string]bool{}
	for i, l := range m.Local {
		at := pointer("/local", i)
		if seen[l.ID] {
			add(at+"/id", fmt.Sprintf("another program has the id %q", l.ID), "give each program its own id")
		}
		seen[l.ID] = true
		if len(m.Panels) == 0 && m.Background == "" {
			add(at, "no page of this extension can talk to it", "a panel or the background page makes the calls")
		}
		if problem := LocalPortProblem(l.Port); problem != "" && l.Port >= 1024 && l.Port <= 65535 {
			add(at+"/port", problem, "name the port the program itself listens on")
		}
		if problem := localPathProblem(l.Probe.Path); problem != "" {
			add(at+"/probe/path", problem, "")
		}
		declared := map[string]bool{}
		for j, c := range l.Calls {
			at := pointer(at+"/calls", j)
			if name := c.Method + " " + c.Path; declared[name] {
				add(at, fmt.Sprintf("%s is declared twice", name), "remove one of them")
			} else {
				declared[name] = true
			}
			if problem := localPathProblem(strings.TrimSuffix(c.Path, "*")); problem != "" {
				add(at+"/path", problem, "")
			}
			switch c.Method {
			case "DELETE", "PUT", "PATCH":
				if !c.Changes {
					add(at+"/changes", fmt.Sprintf("a %s changes something", c.Method), `add "changes": true: the app then asks the user first, each time`)
				}
			}
		}
	}
	for _, name := range sortedKeys(m.Secrets) {
		s := m.Secrets[name]
		at := pointer("/secrets", name)
		switch {
		case s.Local == "" && len(s.Hosts) == 0:
			add(at+"/hosts", "it goes nowhere", `name the hosts it may go to in "hosts", or a program of the manifest's local in "local"`)
		case s.Local != "" && len(s.Hosts) > 0:
			add(at+"/local", "a secret goes to hosts or to a local program, not to both", "declare two secrets")
		case s.Local != "" && !seen[s.Local]:
			add(at+"/local", fmt.Sprintf("there is no program %q in local", s.Local), "name one of the manifest's local programs by its id")
		}
	}
}

// localChoice is what the user chose for a program. Called with mu held.
func (m *Manager) localChoice(key, id string) LocalChoice { return m.consent[key].Local[id] }

// localPort is where the app looks for a program: where the user says, else where the manifest does.
func (m *Manager) localPort(key string, l Local) (port int, off bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	choice := m.localChoice(key, l.ID)
	if choice.Port != 0 {
		return choice.Port, choice.Off
	}
	return l.Port, choice.Off
}

// LocalChange is a change of the user's to one program of an extension; nil leaves a part as it is.
type LocalChange struct {
	Off  *bool
	Port *int // 0 for the manifest's
}

// SetLocal keeps what the user chose for a program: whether the extension may talk to it, and its port. The
// calls under way end.
func (m *Manager) SetLocal(key, id string, change LocalChange) error {
	if err := m.setLocal(key, id, change); err != nil {
		return err
	}
	m.local.forget(key, id)
	m.tellLocal()
	return nil
}

func (m *Manager) setLocal(key, id string, change LocalChange) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	e, ok := m.liveLocked(key)
	l, named := e.Manifest.LocalNamed(id)
	if !ok || !named {
		return ErrNoLocal
	}
	r := m.consent[key]
	choice := r.Local[id]
	if change.Off != nil {
		choice.Off = *change.Off
	}
	if change.Port != nil {
		choice.Port = *change.Port
		if choice.Port == l.Port {
			choice.Port = 0
		}
		if choice.Port != 0 {
			if problem := m.localPortProblem(choice.Port); problem != "" {
				return fmt.Errorf("%w: %s", ErrLocalPort, problem)
			}
		}
	}
	kept := maps.Clone(r.Local)
	if choice == (LocalChoice{}) {
		delete(kept, id)
	} else {
		if kept == nil {
			kept = map[string]LocalChoice{}
		}
		kept[id] = choice
	}
	r.Local = kept
	return m.save(key, &r)
}

// localKeys are the headers the user's secrets for a program fill, and their values, to take out of what
// comes back.
func (m *Manager) localKeys(e Extension, id string) (headers map[string]string, values []string) {
	headers = map[string]string{}
	for _, name := range sortedKeys(e.Manifest.Secrets) {
		s := e.Manifest.Secrets[name]
		if s.Local != id {
			continue
		}
		if value, ok := m.SecretValue(e, name); ok {
			headers[s.Header] = s.Prefix + value
			values = append(values, value)
		}
	}
	return headers, values
}

// localAnswer says whether a probe's answer is that of the program: a JSON object with the name has in it. said is what
// stands under that name when it is a short word, such as a version.
func localAnswer(data []byte, has string) (said string, ok bool) {
	var answer map[string]json.RawMessage
	if json.Unmarshal(data, &answer) != nil {
		return "", false
	}
	under, ok := answer[has]
	var word string
	if json.Unmarshal(under, &word) == nil && len(word) <= 40 {
		said = word
	}
	return said, ok
}
