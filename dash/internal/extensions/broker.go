package extensions

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"
)

// The broker (Contract 2 of the extensions plan): every call a frame makes that needs a permission, or
// that the app's server carries out, comes here through the page (POST /app/extensions/call). The page
// knows which extension a frame belongs to; the broker checks that the extension is on, that the method
// is in the table, and that its permission was granted, before it does anything. A refusal is kept
// among the extension's problems (Extension.Runtime), which the Extensions panel lists and an AI reads.

//go:embed api.json
var apiJSON []byte

// MethodDef is one method of the bridge, as api.json (written from the page's table) gives it.
type MethodDef struct {
	Name       string   `json:"name"`
	Permission string   `json:"permission"`
	Answers    string   `json:"answers"` // page or broker
	Click      bool     `json:"click,omitempty"`
	Events     []string `json:"events,omitempty"`
	Long       bool     `json:"long,omitempty"` // the page gives it no time limit of its own
	Later      string   `json:"later,omitempty"`
	About      string   `json:"about"`
}

// EventDef is one event a frame may hear, and the permission it needs.
type EventDef struct {
	Name       string `json:"name"`
	Permission string `json:"permission"`
	About      string `json:"about"`
}

// API is api.json.
type API struct {
	Version int         `json:"version"`
	Methods []MethodDef `json:"methods"`
	Events  []EventDef  `json:"events"`
	Limits  struct {
		Calls   int `json:"calls"`
		Message int `json:"message"`
		Storage int `json:"storage"`
		State   int `json:"state"`
	} `json:"limits"`
}

// Bridge is the method table.
var Bridge = func() API {
	var api API
	if err := json.Unmarshal(apiJSON, &api); err != nil || api.Version != 1 || len(api.Methods) == 0 {
		panic("extensions: api.json does not read")
	}
	return api
}()

// Method is the method named name.
func Method(name string) (MethodDef, bool) {
	for _, m := range Bridge.Methods {
		if m.Name == name {
			return m, true
		}
	}
	return MethodDef{}, false
}

// The errors a call can end with (data.kind on the bridge).
const (
	KindInvalid     = "invalid"
	KindUnavailable = "unavailable"
	KindPermission  = "permission"
	KindTooLarge    = "too_large"
	KindBusy        = "busy"
	KindTimeout     = "timeout"
	KindCancelled   = "cancelled"

	// KindChanged is a write that named the version it was made for, of something that says something else by now.
	KindChanged = "changed"

	// KindScript is a script error of a page, and KindStopped what kept a page's script from running at all; they are
	// kept in the Problems list: no call ends with one.
	KindScript  = "script"
	KindStopped = "stopped"
)

// CallError is a call the broker refused or could not carry out.
type CallError struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
	// Off: the extension is not on, any more: the page that called goes a moment later, and hears nothing of this.
	Off bool `json:"off,omitempty"`
	// Gone: the folder of the project it was made in is not there: the page's list of projects is older than that.
	Gone bool `json:"gone,omitempty"`
	// field and fix make a refusal a problem its author can act on: where in the manifest, if there,
	// and what to do. They stay in the Problems list, not in the frame's answer.
	field, fix string
	// missing: the folder the call names is one the extension may use, but the project has none yet.
	missing bool
}

// at says where the manifest decides the refusal, and how to fix it.
func (e *CallError) at(field, fix string) *CallError {
	e.field, e.fix = field, fix
	return e
}

func (e *CallError) Error() string { return e.Kind + ": " + e.Message }

func callError(kind, format string, args ...any) *CallError {
	return &CallError{Kind: kind, Message: fmt.Sprintf(format, args...)}
}

// Call is one call, as the page hands it on.
type Call struct {
	// Ctx ends with the request: a cancelled call stops what it started.
	Ctx     context.Context `json:"-"`
	Key     string          `json:"key"`     // the extension's key (Extension.Key)
	Project string          `json:"project"` // the picked project's root, for scope project
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
	// Confirmed: the user confirmed this change in the app's own dialog. Only the page sets it, after
	// the dialog; a frame's params cannot.
	Confirmed bool `json:"confirmed,omitempty"`
	// Tool: the background page makes this call to answer a live tool, so Project is the project the AI
	// works in, which need not be the picked one. The page sets it, for a tool's call it is waiting on.
	Tool bool `json:"tool,omitempty"`
	// ReadOnly: the app is in read-only mode, which changes nothing (the server sets it).
	ReadOnly bool `json:"-"`
}

// Answer is what the broker gives back: a result, or Page when the page carries the method out.
type Answer struct {
	Page   bool `json:"page,omitempty"`
	Result any  `json:"result,omitempty"`
}

// Notifier puts a notification in the bell, once per extension and key; it says whether it was told
// now (false: that key was told before).
type Notifier func(e Extension, n Notice) (bool, error)

// Notice is an extension's notification. Panel is the page of its own that the note leads to, "" for none;
// Context what that page is told as it opens; Project the root of the project it is about.
type Notice struct {
	Key, Title, Meta string
	Panel            string
	Context          json.RawMessage
	Project          string
}

// maxNoticeContext is how much of a notice's context the app keeps, in bytes: the notes stay in a file.
const maxNoticeContext = 4 << 10

// The runtime problems kept per extension, the newest first.
const maxRuntime = 50

// Granted says whether the extension, which is on, was granted permission.
func Granted(e Extension, permission string) bool {
	if e.Manifest == nil {
		return false
	}
	p := e.Manifest.Permissions
	switch permission {
	case "":
		return true
	case "runs":
		return p.Runs != ""
	case "control":
		return p.Runs == RunsControl && len(p.Controls) > 0
	case "projects":
		return p.Projects != ""
	case "notify":
		return p.Notify
	case "terminal":
		return p.Terminal
	case "programs":
		return len(p.Programs) > 0
	case "hosts":
		return len(p.Hosts) > 0
	case "folders":
		return len(p.Folders) > 0 || p.Files != nil || e.Manifest.Can(CapOwnFiles)
	case "local":
		return len(e.Manifest.Local) > 0
	case "secrets":
		return len(e.Manifest.Secrets) > 0
	}
	return false
}

// The manifest's field that grants each permission, and how.
var grants = map[string][2]string{
	"runs":     {"/permissions/runs", `add "runs": "read" to permissions`},
	"control":  {"/permissions/controls", `set "runs": "control" in permissions, and list the commands in permissions.controls`},
	"projects": {"/permissions/projects", `add "projects": "read" to permissions`},
	"notify":   {"/permissions/notify", `add "notify": true to permissions`},
	"terminal": {"/permissions/terminal", `add "terminal": true to permissions`},
	"programs": {"/permissions/programs", "list the programs its actions run in permissions.programs"},
	"hosts":    {"/permissions/hosts", "list the hosts it reaches in permissions.hosts"},
	"local":    {"/local", "name the program in the manifest's local, with its port, its probe and its calls"},
	"secrets":  {"/secrets", "declare the secret in the manifest's secrets, with its header and where it goes"},
	"folders":  {"/permissions/folders", "list the project's folders it reads in permissions.folders, or the kinds of files it opens in permissions.files; for files of its own, declare the capability own-files"},
}

// Live is the extension with key while it is on.
func (m *Manager) Live(key string) (Extension, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.liveLocked(key)
}

// liveLocked is Live, with mu held.
func (m *Manager) liveLocked(key string) (Extension, bool) {
	for _, e := range m.live {
		if e.Key == key {
			return e, true
		}
	}
	return Extension{}, false
}

// Call checks a call and carries it out when the broker answers it.
func (m *Manager) Call(c Call) (Answer, *CallError) {
	e, ok := m.Live(c.Key)
	if !ok {
		return Answer{}, &CallError{Kind: KindUnavailable, Message: "the extension is not on", Off: true}
	}
	def, ok := Method(c.Method)
	if !ok {
		return Answer{}, m.refuse(e, c.Method, callError(KindUnavailable, "there is no method %q", clipText(c.Method, 64)),
			Problem{File: ".", Fix: "call one of the methods of api.json (forge dash ext schema)"})
	}
	if !Granted(e, def.Permission) {
		g := grants[def.Permission]
		return Answer{}, m.refuse(e, c.Method, callError(KindPermission, "%s needs the permission %s, which the extension does not ask for", def.Name, def.Permission),
			Problem{File: ManifestName, Field: g[0], Fix: g[1]})
	}
	if def.Later != "" {
		return Answer{}, callError(KindUnavailable, "%s comes with a later version of the app", def.Name)
	}
	if def.Answers == "page" {
		return Answer{Page: true}, nil
	}
	if Granted(e, "folders") {
		m.sawProject(e.Key, c.Project, !c.Tool)
	}
	switch def.Name {
	case "act":
		return m.act(e, c)
	case "net.fetch":
		return m.fetch(e, c)
	case "runs.control":
		return m.control(e, c)
	}
	result, err := m.broker(e, def, c)
	if err != nil {
		if err.Kind != KindInvalid && err.Kind != KindTooLarge {
			return Answer{}, err
		}
		return Answer{}, m.refuse(e, c.Method, err, Problem{File: "."})
	}
	return Answer{Result: result}, nil
}

// act runs a read at once, and leaves a change to the page, which asks the user through the command
// runner (kind extension.act): the runner prepares it again with PrepareAct.
func (m *Manager) act(e Extension, c Call) (Answer, *CallError) {
	act, err := m.PrepareAct(e.Key, c.Project, c.Params)
	if err != nil {
		if err.Kind == KindInvalid || err.Kind == KindPermission || err.Kind == KindTooLarge {
			return Answer{}, m.refuse(e, c.Method, err, Problem{File: ManifestName, Field: "/actions", Fix: "call act with an action's name and its fields, as the manifest declares them"})
		}
		return Answer{}, err
	}
	if act.Changes {
		return Answer{Page: true}, nil
	}
	result, err := m.read(c.Ctx, act)
	if err != nil {
		return Answer{}, err
	}
	return Answer{Result: result}, nil
}

// Report keeps a problem the page found with a call (too many at once, too large, no click): the
// same list the broker's refusals go to.
func (m *Manager) Report(key, method, kind, problem string) bool {
	e, ok := m.Live(key)
	if !ok {
		return false
	}
	fix := map[string]string{
		KindBusy:       "wait for answers before sending more: 8 calls at once at most",
		KindTooLarge:   "send less: a message is 1 MB at most",
		KindInvalid:    "send what api.json says the method takes",
		KindPermission: "call it from a click or a key in the frame, as api.json marks the method (click)",
		KindScript:     "fix the page's script there: the error stopped what it was doing",
		KindStopped:    "mend it there: until then nothing of the page runs",
	}[kind]
	m.refuse(e, method, callError(kind, "%s", clipText(problem, 300)), Problem{File: ".", Fix: fix})
	return true
}

// refuse keeps a refusal among the extension's runtime problems; the same refusal again only counts. It is one of the
// files as they are now: once they change, it is not told any more.
func (m *Manager) refuse(e Extension, method string, err *CallError, p Problem) *CallError {
	if err.field != "" {
		p.File, p.Field = ManifestName, err.field
	}
	if err.fix != "" {
		p.Fix = err.fix
	}
	if p.Fix == "" {
		p.Fix = defaultFix(method, err.Kind)
	}
	if p.File == "" {
		p.File = "."
	}
	p.Method = clipText(method, 64)
	p.Problem = err.Message
	p.Count = 1
	p.At, p.hash = m.opts.Now().UnixMilli(), e.Hash
	m.mu.Lock()
	kept := []Problem{p}
	for _, q := range m.runtimeOf(e.Key, e.Hash) {
		if q.Method == p.Method && q.Problem == p.Problem {
			kept[0].Count += q.Count
			continue
		}
		kept = append(kept, q)
	}
	if len(kept) > maxRuntime {
		kept = kept[:maxRuntime]
	}
	m.runtime[e.Key] = kept
	m.mu.Unlock()
	m.publish()
	return err
}

// runtimeOf is the extension's runtime problems, with its files as hash has them. Called with mu held.
func (m *Manager) runtimeOf(key, hash string) []Problem {
	var list []Problem
	for _, p := range m.runtime[key] {
		if p.hash == hash {
			list = append(list, p)
		}
	}
	return list
}

// broker carries out a method the broker answers.
func (m *Manager) broker(e Extension, def MethodDef, c Call) (any, *CallError) {
	switch def.Name {
	case "store.get", "store.set", "store.remove", "store.keys":
		return m.store(e, def.Name, c)
	case "files.list", "files.read", "files.write", "files.move", "files.remove", "files.restore":
		return m.files(e, def.Name, c)
	case "files.watch":
		return m.watch(e, c)
	case "settings.get":
		return map[string]any{"settings": m.settingsOf(e)}, nil
	case "secrets.status":
		set := m.SecretsSet(e)
		if set == nil {
			set = []string{}
		}
		return map[string]any{"set": set}, nil
	case "ui.notify":
		notice, cerr := noticeOf(e, c)
		if cerr != nil {
			return nil, cerr
		}
		if m.opts.Notify == nil {
			return nil, callError(KindUnavailable, "the app has no notifications here")
		}
		told, err := m.opts.Notify(e, notice)
		if err != nil {
			return nil, callError(KindUnavailable, "%v", err)
		}
		return map[string]bool{"told": told}, nil
	case "runs.events":
		var p struct {
			After *int64 `json:"after"`
			Limit int    `json:"limit"`
		}
		if err := params(c.Params, &p); err != nil {
			return nil, err
		}
		after := int64(0)
		if p.After != nil {
			after = *p.After
		}
		if after < 0 || p.Limit < 0 || p.Limit > 200 {
			return nil, callError(KindInvalid, "runs.events takes {after, limit}: the number of the last event seen (0 for the start) and up to 200")
		}
		if m.opts.Events == nil {
			return nil, callError(KindUnavailable, "the app has no run events here")
		}
		answer, err := m.opts.Events(after, p.Limit)
		if err != nil {
			return nil, callError(KindUnavailable, "%v", err)
		}
		return answer, nil
	}
	return nil, callError(KindUnavailable, "%s comes with a later version of the app", def.Name)
}

// noticeOf reads a ui.notify call.
func noticeOf(e Extension, c Call) (Notice, *CallError) {
	var p struct {
		Key     string          `json:"key"`
		Title   string          `json:"title"`
		Meta    string          `json:"meta"`
		Panel   string          `json:"panel"`
		Context json.RawMessage `json:"context"`
	}
	if err := params(c.Params, &p); err != nil {
		return Notice{}, err
	}
	title := steady(p.Title)
	if !storeKey(p.Key) || strings.TrimSpace(title) == "" {
		return Notice{}, callError(KindInvalid, "ui.notify takes {key, title, meta, panel, context}: a key of 1 to 256 characters and a title")
	}
	n := Notice{Key: p.Key, Title: clipText(title, 200), Meta: clipText(steady(p.Meta), 200)}
	if string(p.Context) == "null" {
		p.Context = nil
	}
	switch {
	case p.Panel == "" && p.Context != nil:
		return Notice{}, callError(KindInvalid, "a context is for the page the note opens: name it with panel")
	case p.Panel == "":
		return n, nil
	case !slices.ContainsFunc(e.Manifest.Panels, func(own Panel) bool { return own.ID == p.Panel }):
		return Notice{}, callError(KindInvalid, "no panel %s: name one of the extension's own", p.Panel)
	case len(p.Context) > maxNoticeContext:
		return Notice{}, callError(KindTooLarge, "a note keeps a context of %d KB at most: name what it is about, and read it as the page opens", maxNoticeContext>>10)
	}
	n.Panel, n.Context, n.Project = p.Panel, p.Context, c.Project
	return n, nil
}

func params(raw json.RawMessage, into any) *CallError {
	if len(raw) == 0 || string(raw) == "null" {
		raw = []byte("{}")
	}
	if err := json.Unmarshal(raw, into); err != nil {
		return callError(KindInvalid, "the parameters do not read: %v", err)
	}
	return nil
}

// ---- the store

// dataDir is the folder of the extension's own data: its store, its settings, its secrets and its files.
func (m *Manager) dataDir(e Extension) string {
	return filepath.Join(m.opts.Data, dataName(e))
}

// dataName is the name of that folder: the extension's id. A repository's own extension has one for each clone, as
// its consent is for that clone alone: another repository may bring one with the same id, and what the user typed
// into this one is not for whoever wrote that.
func dataName(e Extension) string {
	if e.Source != SourceProject {
		return e.ID
	}
	return e.ID + "." + keyMark(e.Key)
}

// keyMark is an extension's key in 16 characters that a folder and a host may have.
func keyMark(key string) string {
	sum := sha256.Sum256([]byte(key))
	return hex.EncodeToString(sum[:8])
}

func storeKey(key string) bool {
	return key != "" && utf8.ValidString(key) && utf8.RuneCountInString(key) <= 256
}

// storeFile is the file of a scope: store.json for global, projects/<hash>.json for the project's.
func (m *Manager) storeFile(e Extension, scope, project string) (string, *CallError) {
	switch scope {
	case "", "global":
		return filepath.Join(m.dataDir(e), "store.json"), nil
	case "project":
		if project == "" {
			return "", callError(KindInvalid, "no project is picked, so there is no project store")
		}
		sum := sha256.Sum256([]byte(project))
		return filepath.Join(m.dataDir(e), "projects", hex.EncodeToString(sum[:8])+".json"), nil
	}
	return "", callError(KindInvalid, "scope is global or project")
}

// versionOf names what a stored value or a file says: two that say the same have the same one, and what is not there
// has none. Pages that change the same thing at the same moment know by it that another one was faster.
func versionOf(data []byte) string {
	if data == nil {
		return ""
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:10])
}

func (m *Manager) store(e Extension, method string, c Call) (any, *CallError) {
	var p struct {
		Key     string          `json:"key"`
		Value   json.RawMessage `json:"value"`
		Scope   string          `json:"scope"`
		Prefix  string          `json:"prefix"`
		Version *string         `json:"version"`
	}
	if err := params(c.Params, &p); err != nil {
		return nil, err
	}
	if method != "store.keys" && !storeKey(p.Key) {
		return nil, callError(KindInvalid, "%s takes a key of 1 to 256 characters", method)
	}
	at, err := m.storeFile(e, p.Scope, c.Project)
	if err != nil {
		return nil, err
	}
	m.storeMu.Lock()
	defer m.storeMu.Unlock()
	file := dataFile(at)
	values := map[string]json.RawMessage{}
	kept, rerr := file.Read()
	if rerr == nil && kept != nil && json.Unmarshal(kept, &values) != nil {
		values = map[string]json.RawMessage{} // it starts again, and what is broken stays beside it
		_, rerr = file.Aside(m.opts.Now())
	}
	if rerr != nil {
		return nil, callError(KindUnavailable, "the store cannot be used: %v", rerr)
	}
	switch method {
	case "store.get":
		value, ok := values[p.Key]
		if !ok {
			return map[string]any{"found": false, "version": ""}, nil
		}
		return map[string]any{"found": true, "value": value, "version": versionOf(value)}, nil
	case "store.keys":
		keys := []string{}
		for k := range values {
			if strings.HasPrefix(k, p.Prefix) {
				keys = append(keys, k)
			}
		}
		sort.Strings(keys)
		return map[string]any{"keys": keys}, nil
	case "store.remove":
		if _, ok := values[p.Key]; !ok {
			return map[string]any{"removed": false}, nil
		}
		delete(values, p.Key)
	case "store.set":
		if len(p.Value) == 0 || !json.Valid(p.Value) {
			return nil, callError(KindInvalid, "store.set takes {key, value}: any JSON value")
		}
		if len(p.Value) > Bridge.Limits.Message {
			return nil, callError(KindTooLarge, "a value is 1 MB at most")
		}
		if p.Version != nil && *p.Version != versionOf(values[p.Key]) {
			return nil, callError(KindChanged, "another page wrote %s meanwhile: read it again", clipText(p.Key, 100))
		}
		// As the file will have it, so that its version is the one of what is read later.
		stored, err := json.Marshal(p.Value)
		if err != nil {
			return nil, callError(KindInvalid, "%v", err)
		}
		values[p.Key] = stored
	}
	data, merr := json.Marshal(values)
	if merr != nil {
		return nil, callError(KindInvalid, "%v", merr)
	}
	if used := m.storeSize(e) - int64(len(kept)) + int64(len(data)); used > int64(Bridge.Limits.Storage) {
		return nil, callError(KindTooLarge, "the extension's storage is 5 MB at most: remove something first")
	}
	if err := file.Replace(data); err != nil {
		return nil, callError(KindUnavailable, "%v", err)
	}
	if method == "store.remove" {
		return map[string]any{"removed": true}, nil
	}
	return map[string]any{"version": versionOf(values[p.Key])}, nil
}

// storeSize is what the extension's store takes, for every project together. The rest of its data folder is not of
// the store: its trash, its agents' skills and its own files have limits of their own. A broken store that was moved
// aside is the user's to mend, not the extension's to remove.
func (m *Manager) storeSize(e Extension) int64 {
	var size int64
	add := func(_ string, entry fs.DirEntry, err error) error {
		if err == nil && entry.Type().IsRegular() && !strings.Contains(entry.Name(), ".broken-") {
			if info, err := entry.Info(); err == nil {
				size += info.Size()
			}
		}
		return nil
	}
	for _, kept := range []string{"projects", "store.json"} {
		_ = filepath.WalkDir(filepath.Join(m.dataDir(e), kept), add)
	}
	return size
}

// ---- settings

// SettingsFile is the file of the user's settings for an extension, in its data folder.
const SettingsFile = "settings.json"

// settingsOf is the extension's settings in effect: the user's where they set one of the right type,
// else the manifest's default.
func (m *Manager) settingsOf(e Extension) map[string]any {
	out := map[string]any{}
	if e.Manifest == nil || len(e.Manifest.Settings) == 0 {
		return out
	}
	set := map[string]any{}
	if data, err := dataFile(filepath.Join(m.dataDir(e), SettingsFile)).Read(); err == nil && data != nil {
		_ = json.Unmarshal(data, &set)
	}
	for name, s := range e.Manifest.Settings {
		value, ok := set[name]
		if !ok || !settingFits(s, value) {
			value = s.Default
		}
		if value != nil {
			out[name] = value
		}
	}
	return out
}

// ErrSetting is SetSettings' error for a value its setting does not take.
var ErrSetting = errors.New("a value does not fit its setting")

// SetSettings keeps the user's settings for an allowed extension (on or off), from the form the app
// draws from its manifest: every value must fit its setting, and names it does not have are refused.
// A value left out goes back to its default.
func (m *Manager) SetSettings(key, project string, values map[string]any) (Extension, error) {
	m.mu.Lock()
	e, ok := m.find(key, project)
	m.mu.Unlock()
	if !ok {
		return Extension{}, ErrNotFound
	}
	if e.State != StateOn && e.State != StateOff {
		return e, ErrNoConsent
	}
	if e.Manifest == nil {
		return e, ErrProblems
	}
	for _, name := range sortedKeys(values) {
		s, ok := e.Manifest.Settings[name]
		if !ok {
			return e, fmt.Errorf("%w: it has no setting %q", ErrSetting, name)
		}
		if !settingFits(s, values[name]) {
			return e, fmt.Errorf("%w: %q takes %s", ErrSetting, s.Title, settingWords(s))
		}
	}
	data, err := json.MarshalIndent(values, "", "  ")
	if err != nil {
		return e, err
	}
	if err := dataFile(filepath.Join(m.dataDir(e), SettingsFile)).Replace(append(data, '\n')); err != nil {
		return e, err
	}
	m.mu.Lock()
	e, _ = m.find(key, project)
	m.mu.Unlock()
	m.publish()
	return e, nil
}

func settingWords(s Setting) string {
	switch s.Type {
	case "choice":
		return "one of " + strings.Join(s.Options, ", ")
	case "number":
		switch {
		case s.Min != nil && s.Max != nil:
			return fmt.Sprintf("a number from %g to %g", *s.Min, *s.Max)
		case s.Min != nil:
			return fmt.Sprintf("a number of at least %g", *s.Min)
		case s.Max != nil:
			return fmt.Sprintf("a number of at most %g", *s.Max)
		}
		return "a number"
	case "switch":
		return "true or false"
	}
	return "text of 2,000 characters at most"
}

func settingFits(s Setting, value any) bool {
	switch s.Type {
	case "text":
		v, ok := value.(string)
		return ok && utf8.RuneCountInString(v) <= 2000
	case "choice":
		v, ok := value.(string)
		for _, o := range s.Options {
			if ok && v == o {
				return true
			}
		}
		return false
	case "number":
		v, ok := value.(float64)
		return ok && (s.Min == nil || v >= *s.Min) && (s.Max == nil || v <= *s.Max)
	case "switch":
		_, ok := value.(bool)
		return ok
	}
	return false
}

func clipText(text string, most int) string {
	if !utf8.ValidString(text) {
		text = strings.ToValidUTF8(text, "?")
	}
	if utf8.RuneCountInString(text) <= most {
		return text
	}
	r := []rune(text)
	return string(r[:most-1]) + "…"
}

// defaultFix is what to do about a refusal that names no fix of its own, by its kind.
func defaultFix(method, kind string) string {
	about := ""
	if def, ok := Method(method); ok && def.About != "" {
		about = ": " + def.About
	}
	switch kind {
	case KindInvalid:
		return "send what " + method + " takes" + about
	case KindTooLarge:
		return "send less: a message is 1 MB at most, a stored value 1 MB, the store 5 MB"
	case KindBusy:
		return "wait for answers before sending more: 8 calls at once at most"
	case KindPermission:
		return "ask for the permission in the manifest, or do not call " + method
	case KindUnavailable:
		return "handle the refusal in the page: " + method + " cannot be answered here now"
	case KindTimeout:
		return "expect a slow answer: show that it is on its way, and let the user try again"
	}
	return "see " + method + " in api.json (forge dash ext schema)"
}
