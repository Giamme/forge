package extensions

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/reach"
)

// IndexURL is the index of known extensions: a section of the skills marketplace's repository,
// Giamme/forge-skills, each entry pinned to a commit by its bump workflow. IndexVariable names
// another (an https address, or an absolute path to a file, for a test or a mirror).
const (
	IndexURL      = "https://raw.githubusercontent.com/Giamme/forge-skills/main/extensions.json"
	IndexVariable = "FORGE_DASH_EXTENSIONS_INDEX"
	indexMax      = 2 << 20
	indexFresh    = time.Hour
	indexCache    = ".index.json" // in the extensions' data folder: a dot name, never an extension's id
)

// IndexEntry is one extension the index knows (Giamme/forge-skills, schema/extensions.schema.json).
type IndexEntry struct {
	ID          string          `json:"id"`
	Name        string          `json:"name,omitempty"`
	About       string          `json:"about,omitempty"`
	Repo        string          `json:"repo"`
	Path        string          `json:"path"`
	Ref         string          `json:"ref,omitempty"`
	Homepage    string          `json:"homepage,omitempty"`
	License     string          `json:"license,omitempty"`
	Tags        []string        `json:"tags,omitempty"`
	Version     string          `json:"version,omitempty"`
	Commit      string          `json:"commit,omitempty"`
	Updated     string          `json:"updated,omitempty"`
	Permissions json.RawMessage `json:"permissions,omitempty"`
	// What its manifest asks for beside the permissions: capabilities, the actions that change something, how many
	// tools it has for AIs, the models it runs and the programs it talks to on the user's computer.
	Capabilities []string       `json:"capabilities,omitempty"`
	Changes      []string       `json:"changes,omitempty"`
	Tools        int            `json:"tools,omitempty"`
	Models       []IndexModel   `json:"models,omitempty"`
	Local        []IndexProgram `json:"local,omitempty"`
	// Contract is the version of the extension contract it is written for, 0 where the index does not say it: that is 1.
	// Newer says that this app does not take that one yet.
	Contract int  `json:"contract,omitempty"`
	Newer    bool `json:"newer,omitempty"`
	// Installed is the key of the extension of the extensions folder with this id. Current says it is
	// the index's own at the commit the index pins now, and Elsewhere that it did not come from the index.
	Installed string `json:"installed,omitempty"`
	Current   bool   `json:"current,omitempty"`
	Elsewhere bool   `json:"elsewhere,omitempty"`
}

// Place is where the extension is: its repository, and its folder there when it is not the whole of it.
func (entry IndexEntry) Place() string {
	if entry.Path == "" || entry.Path == "." {
		return entry.Repo
	}
	return entry.Repo + "/" + entry.Path
}

// IndexModel is a model an extension of the index runs on the user's computer: whose it is, and what the app fetches
// for it once the user asks (Size is 0 for one that ships in the extension's folder).
type IndexModel struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	About   string   `json:"about,omitempty"`
	License string   `json:"license"`
	Size    int64    `json:"size"`
	Hosts   []string `json:"hosts"`
	Home    string   `json:"home,omitempty"`
	Needs   []string `json:"needs,omitempty"`
	Memory  int      `json:"memory,omitempty"` // MB
}

// IndexProgram is a program of the user's computer an extension of the index talks to while it runs.
type IndexProgram struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	About    string `json:"about,omitempty"`
	Port     int    `json:"port"`
	Optional bool   `json:"optional,omitempty"`
}

// Index is the index as the app lists it.
type Index struct {
	URL        string       `json:"url"`
	Extensions []IndexEntry `json:"extensions"`
	At         time.Time    `json:"at"`
	// Note says the index could not be read now and the copy kept from At answers instead.
	Note string `json:"note,omitempty"`
}

var (
	ErrNoIndex    = errors.New("the index of extensions could not be read")
	ErrNotInIndex = errors.New("the index has no such extension, or it is not pinned to a commit yet")
	ErrNewer      = errors.New("it is made for a newer forge than this one: update forge first (forge update)")
	// The index has thirty seconds to come, and its server ten of them to take the call: a network that swallows everything,
	// as a hotel's does before one has signed in, is told of then.
	indexHTTPClient = &http.Client{Timeout: 30 * time.Second, Transport: callWithin(10 * time.Second)}
)

// callWithin is Go's own way to a server, but for how long it waits for one to take the call.
func callWithin(wait time.Duration) *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.DialContext = (&net.Dialer{Timeout: wait}).DialContext
	return t
}

// indexURL is the index this app reads: IndexVariable, else IndexURL.
func indexURL() string {
	if v := strings.TrimSpace(os.Getenv(IndexVariable)); v != "" {
		return v
	}
	return IndexURL
}

// fetchIndex reads the index at address: https, or a file named by its absolute path.
func fetchIndex(ctx context.Context, address string) ([]byte, error) {
	if filepath.IsAbs(address) {
		f, err := os.Open(address)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		return io.ReadAll(io.LimitReader(f, indexMax+1))
	}
	if !strings.HasPrefix(address, "https://") {
		return nil, fmt.Errorf("%s is not an https address", address)
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "forge-dash")
	resp, err := indexHTTPClient.Do(req)
	if err != nil {
		return nil, reach.Words(req.URL.Hostname(), urlError(err))
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %d", address, resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, indexMax+1))
	return data, reach.Words(req.URL.Hostname(), err)
}

// parseIndex reads the index's text, keeping only the entries the app can install: a plain id, a
// GitHub repository, a plain folder and a pinned commit.
func parseIndex(data []byte) ([]IndexEntry, error) {
	if len(data) > indexMax {
		return nil, fmt.Errorf("the index is over %d MB", indexMax>>20)
	}
	var doc struct {
		Version    int          `json:"version"`
		Extensions []IndexEntry `json:"extensions"`
	}
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("the index is not JSON: %w", err)
	}
	if doc.Version != 1 {
		return nil, fmt.Errorf("the index is version %d; this app reads version 1", doc.Version)
	}
	out := []IndexEntry{}
	for _, e := range doc.Extensions {
		path := e.Path
		if path == "." {
			path = ""
		}
		if !idPattern.MatchString(e.ID) || !repoSpec.MatchString(e.Repo) || strings.Contains(e.Repo, "@") || CheckPath(path) != nil || !commitName.MatchString(e.Commit) {
			continue
		}
		e.Installed, e.Current, e.Elsewhere, e.Newer = "", false, false, e.Contract > Version
		out = append(out, e)
	}
	return out, nil
}

// ReadIndex is the index: fetched again when refresh or when the copy kept in cacheDir is over an
// hour old; when it cannot be fetched, the copy kept answers, with a note.
func ReadIndex(ctx context.Context, cacheDir string, refresh bool, now time.Time) (Index, error) {
	address := indexURL()
	cache := ""
	if cacheDir != "" {
		cache = filepath.Join(cacheDir, indexCache)
	}
	var kept struct {
		URL  string          `json:"url"`
		At   time.Time       `json:"at"`
		Data json.RawMessage `json:"data"`
	}
	if cache != "" {
		if data, err := os.ReadFile(cache); err == nil && json.Unmarshal(data, &kept) == nil && kept.URL != address {
			kept.Data = nil
		}
	}
	fromKept := func(note string) (Index, error) {
		entries, err := parseIndex(kept.Data)
		if len(kept.Data) == 0 || err != nil {
			return Index{URL: address}, fmt.Errorf("%w: %s", ErrNoIndex, note)
		}
		return Index{URL: address, Extensions: entries, At: kept.At, Note: note}, nil
	}
	if !refresh && len(kept.Data) > 0 && now.Sub(kept.At) < indexFresh {
		return fromKept("")
	}
	data, err := fetchIndex(ctx, address)
	if err != nil {
		return fromKept(err.Error())
	}
	entries, err := parseIndex(data)
	if err != nil {
		return fromKept(err.Error())
	}
	if cache != "" {
		body, _ := json.Marshal(map[string]any{"url": address, "at": now.UTC(), "data": json.RawMessage(data)})
		if os.MkdirAll(cacheDir, 0o700) == nil {
			tmp := cache + ".tmp"
			if os.WriteFile(tmp, body, 0o600) == nil {
				_ = os.Rename(tmp, cache)
			}
		}
	}
	return Index{URL: address, Extensions: entries, At: now.UTC()}, nil
}

// Find is the index's entry for id.
func (x Index) Find(id string) (IndexEntry, bool) {
	for _, e := range x.Extensions {
		if e.ID == id {
			return e, true
		}
	}
	return IndexEntry{}, false
}

// githubURL is a GitHub repository's address (tests point it at one on disk).
var githubURL = func(repo string) string { return "https://github.com/" + repo + ".git" }

// OriginOf is where an install from the index fetches entry: its repository, pinned to its commit.
func (entry IndexEntry) OriginOf() Origin {
	path := entry.Path
	if path == "." {
		path = ""
	}
	return Origin{Repo: entry.Repo, URL: githubURL(entry.Repo), Path: path, Ref: entry.Commit, Index: entry.ID}
}

// Index is the index, with each entry marked when an extension of the extensions folder has its id.
func (m *Manager) Index(ctx context.Context, refresh bool) (Index, error) {
	x, err := ReadIndex(ctx, m.opts.Data, refresh, m.opts.Now())
	if err != nil {
		return x, err
	}
	m.mu.Lock()
	for i, entry := range x.Extensions {
		if e, ok := m.find(string(SourceUser)+":"+entry.ID, ""); ok {
			x.Extensions[i].Installed = e.Key
			x.Extensions[i].Elsewhere = e.Origin == nil || e.Origin.Index != entry.ID
			x.Extensions[i].Current = !x.Extensions[i].Elsewhere && e.Origin.Commit == entry.Commit
		}
	}
	m.mu.Unlock()
	return x, nil
}

// InstallFromIndex fetches the index's extension id at the commit the index pins and installs it,
// off until the user accepts its card, as any other.
func (m *Manager) InstallFromIndex(ctx context.Context, id string) (Extension, []Problem, error) {
	x, err := ReadIndex(ctx, m.opts.Data, false, m.opts.Now())
	if err != nil {
		return Extension{}, nil, err
	}
	entry, ok := x.Find(id)
	if !ok {
		return Extension{}, nil, ErrNotInIndex
	}
	if entry.Newer {
		return Extension{}, nil, ErrNewer
	}
	done, problems, err := addFromRepo(ctx, entry.OriginOf(), m.opts.Dir, false, m.opts.Now(), entry.ID)
	if err != nil {
		return Extension{}, problems, err
	}
	m.publish()
	e, ok := m.Find(done.Key, "")
	if !ok {
		return Extension{}, nil, ErrNotFound
	}
	return e, nil, nil
}
