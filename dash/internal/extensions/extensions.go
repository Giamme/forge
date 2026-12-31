// Package extensions finds the dashboard app's extensions, checks them and keeps the user's consent.
//
// An extension is a folder with forge-extension.json at its root (Contract 1 of the extensions plan;
// the schema is schema.json) and plain web files. The app finds them in four places, in this order:
// folders `forge dash ext dev` loads, the ones built into the app, the extensions folder beside the
// settings (<config>/forge/dash/extensions), and the picked project's .forge/extensions. The first of
// an id wins; a later one with the same id is listed with a problem.
//
// Nothing is on without consent: an extension is off until the user accepts its card, the built-in
// ones and above all a repository's own included, since cloning a repository must never turn code on.
// The consent file, extensions.json beside the settings, keeps per extension where it came from, the
// hash of its files and what it was allowed to do (its permissions, actions, secrets and triggers) when the card
// was accepted. When what it asks for changes, it is off again until the new card is accepted. The built-in ones change with the
// app, and stay on as long as they reach no further than what was allowed (reach.go).
package extensions

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/userfile"
)

// Topic is the hub topic the list goes out on (List without a project).
const Topic = "extensions"

// Source says where an extension was found.
type Source string

const (
	SourceDev     Source = "dev"      // a folder `forge dash ext dev` loads
	SourceBuiltIn Source = "built-in" // built into the app (dash/extensions)
	SourceUser    Source = "user"     // the extensions folder beside the settings
	SourceProject Source = "project"  // the picked project's .forge/extensions
)

// The states of an extension.
const (
	StateOn       = "on"       // allowed and turned on
	StateOff      = "off"      // allowed, turned off by the user
	StateConsent  = "consent"  // never allowed: off until the user accepts its card
	StateChanged  = "changed"  // what it asks for changed since it was allowed: off until the new card is accepted
	StateProblems = "problems" // it does not pass the check, so it cannot run
	StateReplaced = "replaced" // it stands back while the same extension is being written in another folder
)

// The trust marks the consent card shows.
const (
	TrustBuiltIn = "built-in"
	TrustIndex   = "index"
	TrustFolder  = "folder"
)

// Limits of what the app reads.
const (
	MaxExtensions = 64       // per place
	MaxFiles      = 2000     // per extension
	MaxBytes      = 32 << 20 // per extension
)

// ProjectFolder is where a repository keeps its extensions, under its root.
var ProjectFolder = filepath.Join(".forge", "extensions")

var (
	ErrNotFound   = errors.New("there is no such extension")
	ErrProblems   = errors.New("the extension has problems, so it cannot be turned on")
	ErrReplaced   = errors.New("the extension stands back while a copy of it is being written")
	ErrStale      = errors.New("the extension changed what it asks for since its card was shown; read the card again")
	ErrNoConsent  = errors.New("the extension has not been allowed; accept its card first")
	ErrNotRemoved = errors.New("only an extension in the extensions folder can be removed")
	ErrNotOn      = errors.New("the extension is not on, or has no trigger there whose action changes something")
)

// Extension is one extension as the app lists it.
type Extension struct {
	// Key names it in the consent file and to the app's routes: its source and its folder.
	Key     string `json:"key"`
	ID      string `json:"id"`
	Name    string `json:"name"`
	About   string `json:"about,omitempty"`
	Version string `json:"version,omitempty"`
	Source  Source `json:"source"`
	Trust   string `json:"trust"`
	// Dir is its folder on disk ("" for a built-in one); Project the project's root for a project's own.
	Dir     string `json:"dir,omitempty"`
	Project string `json:"project,omitempty"`
	State   string `json:"state"`
	// ReplacedBy is the key of the one being written that runs in its place (StateReplaced).
	ReplacedBy string `json:"replaced_by,omitempty"`
	// Hash is the hash of its files now; FilesChanged says it differs from the hash when it was allowed.
	Hash         string `json:"hash"`
	FilesChanged bool   `json:"files_changed,omitempty"`
	// Draft says it was started in the app (New extension): its folder is among the drafts, and
	// Remove deletes it.
	Draft bool `json:"draft,omitempty"`
	// Origin is the repository and commit an installed extension came from (forge dash ext add
	// owner/repo); nil for one copied from a folder.
	Origin *Origin `json:"origin,omitempty"`
	// Triggers are its manifest's `on`, with their "without asking" switch in the list's project, and
	// Fired what they did lately, newest first.
	Triggers []TriggerInfo `json:"triggers,omitempty"`
	Fired    []FiredRecord `json:"fired,omitempty"`
	// Asks is what it asks to do (its permissions, actions, secrets and triggers) and Digest that text's hash:
	// accepting the card sends the digest back, so a card shown before a change cannot allow the change.
	// Allowed is what the user accepted, when it differs from Asks, for the card to show the difference. A built-in one can
	// be on all the same (reach.go).
	Asks     json.RawMessage `json:"asks,omitempty"`
	Digest   string          `json:"digest,omitempty"`
	Allowed  json.RawMessage `json:"allowed,omitempty"`
	Manifest *Manifest       `json:"manifest,omitempty"`
	Problems []Problem       `json:"problems"`
	// Frame is the address its panels' pages are under while it is on: /ext/<id>/<key>/, where the key
	// is 32 random bytes, new each time the extension comes on, that open its files and nothing else.
	Frame string `json:"frame,omitempty"`
	// Host is the name its pages may have for themselves, http://<host>.localhost with the app's port, while it is on:
	// two extensions never share one (internal/server/names.go).
	Host string `json:"host,omitempty"`
	// Settings are its settings in effect, while it is on; Runtime what went wrong since its files last changed or the
	// app started: the calls the broker refused, and its pages' script errors, newest first.
	Settings map[string]any `json:"settings,omitempty"`
	Runtime  []Problem      `json:"runtime,omitempty"`
	// Programs are the programs it may run, each with the full path PATH gives it now ("" when PATH
	// has none): the consent card shows the path, so the user sees which program is meant, and the
	// path is part of what the user allows.
	Programs map[string]string `json:"programs,omitempty"`
	// Unsure are the programs whose commands the app does not know, so it cannot tell which of the
	// extension's actions change something: it asks first only for those the extension marks.
	Unsure []string `json:"unsure,omitempty"`
	// SecretsSet are the names of its secrets the user typed in (never their values).
	SecretsSet []string `json:"secrets_set,omitempty"`

	fsys fs.FS
}

// On says the extension may run.
func (e Extension) On() bool { return e.State == StateOn }

// FS is the extension's files.
func (e Extension) FS() fs.FS { return e.fsys }

// List is what GET /app/extensions answers and the extensions topic carries.
type List struct {
	// Dir is the extensions folder, where `forge dash ext add` puts one.
	Dir        string      `json:"dir"`
	Project    string      `json:"project,omitempty"`
	Extensions []Extension `json:"extensions"`
	// Names is what the app's page checks before the pages of extensions go by their Host; "" when they may not.
	Names string `json:"names,omitempty"`
	// Heads is the word of the app's own script at the head of each page of an extension (HeadWord).
	Heads string `json:"heads"`
}

// Options configure a Manager.
type Options struct {
	Dir     string // the extensions folder
	Consent string // the consent file, extensions.json
	BuiltIn fs.FS  // the built-in extensions, one folder each; nil for none
	// Publish, when set, is told the list (without a project) whenever it changes.
	Publish func(List)
	// Names, when set, gives the list its Names.
	Names func() string
	// FilesChanged, when set, is told what came, changed or went in a folder an extension watches
	// (files.watch); nil: files.watch is unavailable.
	FilesChanged func(FilesChange)
	// Listeners, when set, is how many of the app's pages listen to each topic: a watched folder that none
	// listens to is not looked at. Hidden, when set, says whether nobody sees any of the pages.
	Listeners func() map[string]int
	Hidden    func() bool
	Now       func() time.Time
	// Data is the folder of the extensions' own data (their stores and settings), one folder per id;
	// "" puts it beside the consent file, in extension-data.
	Data string
	// Notify puts an extension's notification in the bell (ui.notify); nil, there is none.
	Notify Notifier
	// Events answers runs.events: the run events after a number (internal/notify); nil, there are none.
	Events func(after int64, limit int) (any, error)
	// Drafts is the folder of the extensions started in the app (NewDraft), each loaded as a dev
	// folder; "" for none. Skill is the forge-extension skill each new draft gets a copy of.
	Drafts string
	Skill  fs.FS
	// Models is the folder of the models the app fetched for extensions, one file per hash; "" for
	// none, and then no model can be fetched. ModelsChanged is told when one started, came on, ended
	// or went.
	Models        string
	ModelsChanged func([]ModelState)
	// OwnPorts are the ports the app itself listens on now, with those of the servers it started: no
	// extension talks to them. LocalChanged is told how the local programs stand when that changes.
	OwnPorts     func() []int
	LocalChanged func([]LocalState)
}

// Manager finds the extensions and keeps the consent file. Its methods are safe for concurrent use.
type Manager struct {
	opts Options

	mu      sync.Mutex
	consent map[string]record
	file    userfile.File // the consent file
	unread  error         // why it was not read, while it is there: then no consent is given or changed
	dev     []string
	hashes  map[string]hashed
	checks  map[string]*verdict // what each extension's check said, by its Key
	last    []byte              // the last list published
	// keys holds the frame key of each extension that is on (by its Key), and live those extensions by
	// their frame key: the /ext/ routes serve only these.
	keys map[string]string
	live map[string]Extension
	// runtime holds each extension's refused calls (by its Key); storeMu keeps one store write at a time, and filesMu one
	// files.write, so that none comes between another's look at the version and its write.
	runtime map[string][]Problem
	storeMu sync.Mutex
	filesMu sync.Mutex
	// reading counts each extension's reads running now (by its Key), and reads all of them; ended is done
	// once the app stops (Close), and end makes it so.
	reading map[string]int
	reads   sync.WaitGroup
	ended   context.Context
	end     context.CancelFunc
	// oldGH are the programs gh, by their path, that do not know printCodes.
	oldGH map[string]bool
	// net is how net.fetch reaches the network; secretMu guards the secrets files.
	net      netConfig
	secretMu sync.Mutex
	// The triggers: what fired for which event, the firings of the last hour, and what each did.
	firedOnce map[string]time.Time
	firedHour map[string][]time.Time
	fired     map[string][]FiredRecord
	// The project files: the project each extension's frames were last given (by its Key), every
	// project it was given by id (projectID), the folders watched, whether a goroutine looks at them, that one
	// and the looks it began, and the extensions that watch their own files.
	projectOf  map[string]string
	projectsOf map[string]map[string]string
	watches    map[string]*folderWatch
	watching   bool
	looks      sync.WaitGroup
	ownWatched map[string]bool
	ownMost    int64 // OwnMax; less in a test
	sources    sourceList
	// models keeps the files of the extensions' models; nil without a folder for them.
	models *modelStore
	// local is what the app knows of the local programs extensions talk to.
	local *localDesk
	// calls holds the latest calls of each extension's live tools (by its Key), newest first.
	calls map[string][]ToolCallRecord
	heads string // HeadWord
}

type record struct {
	Source  Source          `json:"source"`
	Dir     string          `json:"dir,omitempty"`
	Origin  string          `json:"origin,omitempty"` // index or link, for one installed from there
	Commit  string          `json:"commit,omitempty"`
	Hash    string          `json:"hash"`
	Digest  string          `json:"digest"`
	Allowed json.RawMessage `json:"allowed"`
	On      bool            `json:"on"`
	At      time.Time       `json:"at"`
	// Auto holds the triggers the user lets run without asking: by index and project, the hash of the
	// trigger and its action as they were then (triggers.go).
	Auto map[string]string `json:"auto,omitempty"`
	// Local is what the user chose for its local programs, by their id.
	Local map[string]LocalChoice `json:"local,omitempty"`
}

type consentFile struct {
	Version    int               `json:"version"`
	Extensions map[string]record `json:"extensions"`
}

type hashed struct {
	signature string
	hash      string
	problem   string
}

// MaxConsent caps the consent file.
const MaxConsent = 4 << 20

// Dir is the extensions folder beside the settings file at prefsPath.
func Dir(prefsPath string) string {
	return filepath.Join(filepath.Dir(prefsPath), "extensions")
}

// ConsentPath is the consent file beside the settings file at prefsPath.
func ConsentPath(prefsPath string) string {
	return filepath.Join(filepath.Dir(prefsPath), "extensions.json")
}

// Open reads the consent file. One that is not valid is moved aside (the note says so), one that cannot
// be read is left as it is, and either way every extension starts off, which is the safe side.
func Open(opts Options) (*Manager, string) {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	if opts.Data == "" {
		opts.Data = filepath.Join(filepath.Dir(opts.Consent), "extension-data")
	}
	m := &Manager{opts: opts, consent: map[string]record{}, hashes: map[string]hashed{}, checks: map[string]*verdict{}, keys: map[string]string{},
		live: map[string]Extension{}, runtime: map[string][]Problem{}, reading: map[string]int{}, oldGH: map[string]bool{}, net: defaultNet(), ownMost: OwnMax, heads: newKey(),
		file: userfile.File{Path: opts.Consent, Name: "the extensions' consent file", Most: MaxConsent}}
	m.ended, m.end = context.WithCancel(context.Background())
	if opts.Models != "" {
		m.models = newModelStore(opts.Models, func() netConfig { return m.net }, func() {
			if opts.ModelsChanged != nil {
				opts.ModelsChanged(m.Models())
			}
		})
	}
	m.local = m.newLocalDesk()
	m.loadDrafts()
	note := m.readConsent()
	if note != "" {
		note += "; every extension is off"
	}
	return m, note
}

// readConsent takes what the user accepted from the consent file. Without one, or with one that is moved
// aside, what the manager has stays. Called with mu held.
func (m *Manager) readConsent() (note string) {
	data, err := m.file.Read()
	m.unread = err
	if err != nil {
		return err.Error()
	}
	if data == nil {
		return ""
	}
	var file consentFile
	if json.Unmarshal(data, &file) != nil || file.Version != 1 {
		aside, err := m.file.Aside(m.opts.Now())
		if err != nil {
			m.unread = fmt.Errorf("the extensions' consent file (%s) is not valid and could not be moved aside: %w", m.opts.Consent, err)
			return m.unread.Error()
		}
		return "the extensions' consent file was not valid; it was moved to " + aside
	}
	m.consent = make(map[string]record, len(file.Extensions))
	for key, r := range file.Extensions {
		m.consent[key] = r
	}
	return ""
}

// Close ends the programs that the extensions' calls run now, with what these started, and lets no other start, and
// looks at the watched folders no more: the app stops.
func (m *Manager) Close() {
	m.mu.Lock()
	m.end()
	m.mu.Unlock()
	m.reads.Wait()
	m.looks.Wait()
}

// Folder is the extensions folder.
func (m *Manager) Folder() string { return m.opts.Dir }

// List finds every extension, with the project's own when project (an absolute folder) is given.
func (m *Manager) List(project string) List {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := List{Dir: m.opts.Dir, Project: project, Extensions: m.scan(project), Heads: m.heads}
	if m.opts.Names != nil {
		list.Names = m.opts.Names()
	}
	return list
}

// Find is the extension with key, among those List(project) finds.
func (m *Manager) Find(key, project string) (Extension, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.find(key, project)
}

func (m *Manager) find(key, project string) (Extension, bool) {
	for _, e := range m.scan(project) {
		if e.Key == key {
			return e, true
		}
	}
	return Extension{}, false
}

// Allow records the user's acceptance of the extension's card, whose digest was shown, and turns it on.
func (m *Manager) Allow(key, project, digest string) (Extension, error) {
	m.mu.Lock()
	e, err := m.allow(key, project, digest)
	m.mu.Unlock()
	if err == nil {
		m.publish()
	}
	return e, err
}

func (m *Manager) allow(key, project, digest string) (Extension, error) {
	e, ok := m.find(key, project)
	switch {
	case !ok:
		return Extension{}, ErrNotFound
	case e.State == StateProblems:
		return e, ErrProblems
	case e.State == StateReplaced:
		return e, ErrReplaced
	case digest != e.Digest:
		return e, ErrStale
	}
	r := m.consent[key]
	r.Source, r.Dir, r.Hash, r.Digest, r.Allowed, r.On, r.At = e.Source, e.Dir, e.Hash, e.Digest, e.Asks, true, m.opts.Now().UTC()
	if err := m.save(key, &r); err != nil {
		return e, err
	}
	e, _ = m.find(key, project)
	return e, nil
}

// SetOn turns an allowed extension on or off. Turning on needs the card accepted for what it asks now.
func (m *Manager) SetOn(key, project string, on bool) (Extension, error) {
	m.mu.Lock()
	e, err := m.setOn(key, project, on)
	m.mu.Unlock()
	if err == nil {
		m.publish()
	}
	return e, err
}

func (m *Manager) setOn(key, project string, on bool) (Extension, error) {
	e, ok := m.find(key, project)
	if !ok {
		return Extension{}, ErrNotFound
	}
	r, allowed := m.consent[key]
	if on {
		switch {
		case e.State == StateProblems:
			return e, ErrProblems
		case e.State == StateReplaced:
			return e, ErrReplaced
		case !allowed:
			return e, ErrNoConsent
		case e.State == StateChanged:
			return e, ErrStale
		}
	}
	if !allowed || r.On == on {
		return e, nil
	}
	r.On = on
	if err := m.save(key, &r); err != nil {
		return e, err
	}
	e, _ = m.find(key, project)
	return e, nil
}

// Remove deletes an extension of the extensions folder and forgets its consent. A folder that is a
// link loses only the link.
func (m *Manager) Remove(key string) error {
	m.mu.Lock()
	err := m.remove(key)
	m.mu.Unlock()
	if err == nil {
		m.publish()
	}
	return err
}

func (m *Manager) remove(key string) error {
	e, ok := m.find(key, "")
	if !ok {
		return ErrNotFound
	}
	draft := e.Source == SourceDev && m.IsDraft(e.Dir)
	if !draft && (e.Source != SourceUser || m.opts.Dir == "" || filepath.Dir(e.Dir) != filepath.Clean(m.opts.Dir)) {
		return ErrNotRemoved
	}
	if draft {
		kept := m.dev[:0]
		for _, d := range m.dev {
			if d != e.Dir {
				kept = append(kept, d)
			}
		}
		m.dev = kept
	}
	info, err := os.Lstat(e.Dir)
	if err != nil {
		return err
	}
	if info.Mode()&fs.ModeSymlink != 0 {
		err = os.Remove(e.Dir)
	} else {
		err = os.RemoveAll(e.Dir)
	}
	if err != nil {
		return err
	}
	if e.ID != "" && !draft {
		// Its secrets go with it; its store stays, as a browser keeps a site's storage. A draft's id may
		// be an added extension's too: those secrets stay.
		m.secretMu.Lock()
		_ = os.Remove(m.secretsFile(e))
		m.secretMu.Unlock()
	}
	return m.save(key, nil)
}

// AddDev loads the folder dir as an extension being written, until DropDev. It still needs its card.
func (m *Manager) AddDev(dir string) (Extension, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return Extension{}, err
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return Extension{}, fmt.Errorf("%s is not a folder", abs)
	}
	m.mu.Lock()
	if !slices.Contains(m.dev, abs) {
		m.dev = append(m.dev, abs)
	}
	e, _ := m.find(devKey(abs), "")
	m.mu.Unlock()
	m.publish()
	return e, nil
}

// DropDev stops loading the folder dir.
func (m *Manager) DropDev(dir string) {
	abs, _ := filepath.Abs(dir)
	m.mu.Lock()
	kept := m.dev[:0]
	for _, d := range m.dev {
		if d != abs {
			kept = append(kept, d)
		}
	}
	m.dev = kept
	m.mu.Unlock()
	m.publish()
}

// Watch looks at the folders every interval and publishes the list when it changed, until ctx ends.
func (m *Manager) Watch(ctx context.Context, every time.Duration) {
	m.publish()
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			m.publish()
			for _, project := range m.projects() {
				m.List(project) // keeps the frames of a project's extensions current
			}
		}
	}
}

// publish tells Publish the list when it differs from the last one told.
func (m *Manager) publish() {
	if m.opts.Publish == nil {
		return
	}
	list := m.List("")
	data, err := json.Marshal(list)
	if err != nil {
		return
	}
	m.mu.Lock()
	same := bytes.Equal(data, m.last)
	m.last = data
	m.mu.Unlock()
	if !same {
		m.opts.Publish(list)
		if m.models != nil && m.opts.ModelsChanged != nil {
			m.opts.ModelsChanged(m.Models()) // an extension that came on brings its models
		}
		m.tellLocal() // and its local programs
	}
}

// save replaces the consent record of key (nil forgets it) and writes the file. Called with mu held, after
// a scan, which read the file again if another program changed it.
func (m *Manager) save(key string, r *record) error {
	if m.unread != nil {
		return m.unread
	}
	next := make(map[string]record, len(m.consent)+1)
	for k, v := range m.consent {
		next[k] = v
	}
	if r == nil {
		delete(next, key)
	} else {
		next[key] = *r
	}
	data, err := json.MarshalIndent(consentFile{Version: 1, Extensions: next}, "", "  ")
	if err != nil {
		return err
	}
	if err := m.file.Replace(append(data, '\n')); err != nil {
		return err
	}
	m.consent = next
	return nil
}

// scan finds and checks every extension. Called with mu held.
func (m *Manager) scan(project string) []Extension {
	if m.unread != nil || m.file.Changed() {
		m.readConsent() // forge dash ext wrote it, which it does while the app does not answer
	}
	found := []Extension{}
	for _, dir := range m.dev {
		e := m.load(SourceDev, devKey(dir), os.DirFS(dir), dir, "")
		e.Draft = m.IsDraft(dir)
		found = append(found, e)
	}
	if m.opts.BuiltIn != nil {
		entries, _ := fs.ReadDir(m.opts.BuiltIn, ".")
		for _, entry := range limit(entries) {
			if entry.IsDir() && !strings.HasPrefix(entry.Name(), ".") {
				sub, err := fs.Sub(m.opts.BuiltIn, entry.Name())
				if err == nil {
					found = append(found, m.load(SourceBuiltIn, string(SourceBuiltIn)+":"+entry.Name(), sub, "", ""))
				}
			}
		}
	}
	for _, dir := range folders(m.opts.Dir) {
		found = append(found, m.load(SourceUser, string(SourceUser)+":"+filepath.Base(dir), os.DirFS(dir), dir, ""))
	}
	if project != "" && filepath.IsAbs(project) {
		for _, dir := range folders(filepath.Join(project, ProjectFolder)) {
			found = append(found, m.load(SourceProject, string(SourceProject)+":"+dir, os.DirFS(dir), dir, project))
		}
	}
	first := map[string]Extension{}
	for i := range found {
		e := &found[i]
		if e.ID == "" {
			continue
		}
		if other, taken := first[e.ID]; taken {
			if other.Source == SourceDev && e.Source != SourceDev && e.State != StateProblems {
				// Working on a copy of an installed one is no mistake: the copy being written is the one that runs.
				e.State, e.ReplacedBy = StateReplaced, other.Key
				continue
			}
			e.Problems = append(e.Problems, Problem{File: ManifestName, Field: "/id",
				Problem: fmt.Sprintf("another extension has the id %q (%s)", e.ID, describe(other)), Fix: "give this one another id, or remove one of them"})
			e.State = StateProblems
			continue
		}
		first[e.ID] = *e
	}
	m.track(found, project)
	for i := range found {
		found[i].Triggers = m.triggersOf(found[i], project)
		found[i].Fired = m.firedOf(found[i].Key)
	}
	return found
}

// track gives each extension that is on its frame address and keeps the frames' list current: an
// extension that is off, gone or changed is no longer served, and has another address once it is back. What
// followed from its pages ended with it (their watches, their programs), so none of them may go on as if
// nothing had been, however short the time. Called with mu held.
func (m *Manager) track(found []Extension, project string) {
	seen := map[string]bool{}
	for i := range found {
		e := &found[i]
		seen[e.Key] = true
		key, ok := m.keys[e.Key]
		if !e.On() {
			if ok {
				delete(m.keys, e.Key)
				delete(m.live, key)
				m.local.leave(e.Key)
			}
			continue
		}
		if !ok {
			key = newKey()
			m.keys[e.Key] = key
		}
		e.Frame = "/ext/" + e.ID + "/" + key + "/"
		e.Host = "x-" + e.ID + "-" + keyMark(e.Key) // x-: an id may begin as names in another script do, with xn--
		m.live[key] = *e
	}
	for key, e := range m.live {
		// A scan sees every place but the projects it was not asked about.
		if !seen[e.Key] && (e.Source != SourceProject || e.Project == project) {
			delete(m.keys, e.Key)
			delete(m.live, key)
			m.local.leave(e.Key)
		}
	}
}

// Frame is the extension that is on and whose frame key is key, when its id is id.
func (m *Manager) Frame(id, key string) (Extension, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	e, ok := m.live[key]
	if !ok || e.ID != id {
		return Extension{}, false
	}
	return e, true
}

// HeadWord shows the app's page that the app's own script at the head of a page speaks, and no script of the page: new at
// each start, and in no answer that a page can read.
func (m *Manager) HeadWord() string { return m.heads }

// projects are the projects whose extensions are on now, for Watch to look at again.
func (m *Manager) projects() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	seen := map[string]bool{}
	var out []string
	for _, e := range m.live {
		if e.Project != "" && !seen[e.Project] {
			seen[e.Project] = true
			out = append(out, e.Project)
		}
	}
	return out
}

func newKey() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand does not fail on the systems the app runs on
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

func describe(e Extension) string {
	switch e.Source {
	case SourceBuiltIn:
		return "built into the app"
	case SourceDev:
		return "loaded from " + e.Dir
	}
	return "in " + e.Dir
}

func devKey(dir string) string { return string(SourceDev) + ":" + dir }

// load checks one extension and works out its state. Called with mu held.
func (m *Manager) load(source Source, key string, fsys fs.FS, dir, project string) Extension {
	e := Extension{Key: key, Source: source, Dir: dir, Project: project, Trust: TrustFolder, fsys: fsys}
	if source == SourceBuiltIn {
		e.Trust = TrustBuiltIn
	}
	if source == SourceUser {
		if e.Origin = ReadOrigin(dir); e.Origin != nil && e.Origin.Index != "" {
			e.Trust = TrustIndex
		}
	}
	said := m.checks[key]
	if said == nil || !said.holds(fsys, dir) {
		said = check(fsys, dir)
		m.checks[key] = said
	}
	manifest := said.manifest // the same one until its text changes: nobody writes to it
	e.Problems = slices.Clone(said.problems)
	hash, problem := m.hash(key, fsys, dir)
	e.Hash = hash
	if problem != "" {
		e.Problems = append(e.Problems, Problem{File: ".", Problem: problem, Fix: "keep only the files the extension needs"})
	}
	if manifest != nil {
		e.ID, e.Name, e.About, e.Version = manifest.ID, manifest.Name, manifest.About, manifest.Release
		// The programs' full paths are part of what the user allows: a program PATH finds elsewhere
		// later is another program, and the card is shown again.
		e.Programs = programPaths(manifest.Permissions.Programs)
		asks, _ := json.Marshal(struct {
			Permissions Permissions       `json:"permissions"`
			Actions     map[string]Action `json:"actions"`
			Secrets     map[string]Secret `json:"secrets"`
			On          []Trigger         `json:"on"`
			Paths       map[string]string `json:"paths,omitempty"`
			// Tools are what it offers AIs: new ones ask again. Left out when there are none, so the
			// extensions accepted before tools existed keep their consent.
			Tools map[string]Tool `json:"tools,omitempty"`
			// Places are where its panels show and what they are given (role, scope). Left out when
			// no panel sets either, so the extensions accepted before them keep their consent.
			Places map[string]Place `json:"places,omitempty"`
			// What makes it an app of its own (round 2), each left out when it is not used, for the
			// same reason: what its frames may use, its icon on the bar, who answers in its chats,
			// what it adds to the app's own panels, the models it fetches, and the programs of this
			// computer it talks to.
			Capabilities []string         `json:"capabilities,omitempty"`
			App          *App             `json:"app,omitempty"`
			Agents       map[string]Agent `json:"agents,omitempty"`
			Chats        []Chat           `json:"chats,omitempty"`
			Pieces       []Piece          `json:"pieces,omitempty"`
			Models       []Model          `json:"models,omitempty"`
			Local        []Local          `json:"local,omitempty"`
		}{manifest.Permissions, manifest.Actions, manifest.Secrets, manifest.On, e.Programs, manifest.Tools, placesOf(manifest),
			manifest.Capabilities, manifest.App, manifest.Agents, manifest.Chats, manifest.Pieces, manifest.Models, manifest.Local})
		for _, p := range manifest.Permissions.Programs {
			if manifest.unsure(p) && !refused(p) {
				e.Unsure = append(e.Unsure, p)
			}
		}
		sum := sha256.Sum256(asks)
		e.Asks, e.Digest = asks, hex.EncodeToString(sum[:])
		if len(e.Problems) == 0 {
			e.Manifest = manifest
		}
	}
	if e.Name == "" {
		e.Name = filepath.Base(key[strings.Index(key, ":")+1:])
	}
	r, allowed := m.consent[key]
	if allowed && r.Origin == TrustIndex {
		e.Trust = TrustIndex
	}
	changed := allowed && r.Digest != e.Digest
	switch {
	case len(e.Problems) > 0:
		e.State = StateProblems
	case !allowed:
		e.State = StateConsent
	case changed && (source != SourceBuiltIn || !reachesNoFurther(e.Asks, r.Allowed)):
		e.State = StateChanged
	case !r.On:
		e.State = StateOff
	default:
		e.State = StateOn
	}
	if changed && e.State != StateProblems {
		e.Allowed = r.Allowed
	}
	e.FilesChanged = allowed && r.Hash != e.Hash
	e.Runtime = m.runtimeOf(key, e.Hash)
	if e.State == StateOn || e.State == StateOff {
		e.Settings = m.settingsOf(e)
	}
	if e.Manifest != nil {
		e.SecretsSet = m.SecretsSet(e)
	}
	return e
}

// Place is where a panel shows (its role) and what it is about (its scope), as the consent card has it.
type Place struct {
	Role  string `json:"role,omitempty"`
	Scope string `json:"scope,omitempty"`
}

// placesOf is the place of each panel that names a role or a scope; nil when none does.
func placesOf(m *Manifest) map[string]Place {
	var places map[string]Place
	for _, p := range m.Panels {
		if p.Role == "" && p.Scope == "" {
			continue
		}
		if places == nil {
			places = map[string]Place{}
		}
		places[p.ID] = Place{Role: p.Role, Scope: p.Scope}
	}
	return places
}

// programPaths finds each program on PATH.
func programPaths(programs []string) map[string]string {
	if len(programs) == 0 {
		return nil
	}
	out := make(map[string]string, len(programs))
	for _, p := range programs {
		full, err := exec.LookPath(p)
		if err != nil {
			full = ""
		} else if abs, err := filepath.Abs(full); err == nil {
			full = abs
		}
		out[p] = full
	}
	return out
}

// hash is the hash of the extension's files: names, links and contents, dot files left out. It is
// cached by the files' names, sizes and times. Called with mu held.
func (m *Manager) hash(key string, fsys fs.FS, dir string) (string, string) {
	type entry struct {
		name string
		info fs.FileInfo
	}
	var files []entry
	var total int64
	var signature strings.Builder
	problem := ""
	_ = fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if name != "." && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		if len(files) == MaxFiles {
			problem = fmt.Sprintf("the folder holds more than %d files", MaxFiles)
			return fs.SkipAll
		}
		total += info.Size()
		if total > MaxBytes {
			problem = fmt.Sprintf("the folder holds more than %d MB", MaxBytes>>20)
			return fs.SkipAll
		}
		files = append(files, entry{name, info})
		fmt.Fprintf(&signature, "%s\x00%d\x00%d\x00%v\n", name, info.Size(), info.ModTime().UnixNano(), info.Mode())
		return nil
	})
	if cached, ok := m.hashes[key]; ok && cached.signature == signature.String() {
		return cached.hash, cached.problem
	}
	sort.Slice(files, func(i, j int) bool { return files[i].name < files[j].name })
	h := sha256.New()
	for _, f := range files {
		fmt.Fprintf(h, "%s\x00", f.name)
		if f.info.Mode()&fs.ModeSymlink != 0 && dir != "" {
			target, _ := os.Readlink(filepath.Join(dir, filepath.FromSlash(f.name)))
			fmt.Fprintf(h, "link\x00%s\x00", target)
			continue
		}
		if file, err := openPlain(fsys, f.name); err == nil {
			_, _ = io.Copy(h, io.LimitReader(file, MaxBytes))
			file.Close()
		}
		h.Write([]byte{0})
	}
	sum := "sha256:" + hex.EncodeToString(h.Sum(nil))
	m.hashes[key] = hashed{signature: signature.String(), hash: sum, problem: problem}
	return sum, problem
}

// folders lists the extension folders in dir: its folders (links to folders too), dot folders left out.
func folders(dir string) []string {
	if dir == "" {
		return nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, entry := range limit(entries) {
		if strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			out = append(out, path)
		}
	}
	return out
}

func limit(entries []fs.DirEntry) []fs.DirEntry {
	if len(entries) > MaxExtensions {
		return entries[:MaxExtensions]
	}
	return entries
}

// dataFile is a file an extension's data is kept in.
func dataFile(path string) *userfile.File {
	return &userfile.File{Path: path, Name: "the extension's data", Most: MaxBytes}
}
