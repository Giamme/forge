package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/paths"
)

// The extensions (internal/extensions) over HTTP:
//
//	GET  /app/extensions[?project=DIR]  {dir, project, extensions, read_only}: every extension found,
//	                                    with the picked project's own when DIR (its absolute root) is given
//	POST /app/extensions/allow          {key, project, digest}: the user accepted the card whose digest
//	                                    was shown; the extension is on
//	POST /app/extensions/enable         {key, project}: turns an allowed extension on again
//	POST /app/extensions/disable        {key, project}: turns it off
//	POST /app/extensions/remove         {key}: deletes an extension of the extensions folder and its
//	                                    consent (the page asks first; so does `forge dash ext rm`)
//	POST /app/extensions/update         {key, check}: looks for a newer commit of the ref an extension was
//	                                    installed from (forge dash ext add owner/repo) and, unless check,
//	                                    puts it in; one asking for more is off until its card is accepted
//	GET  /app/extensions/skills?key=K[&project=DIR] the skills the extension brings for the person's agents: their
//	                                    text, the folders they would go into and for which harnesses, what holds
//	                                    each now, and the copies that are there. The commands skills.install,
//	                                    skills.update and skills.remove change them (internal/command/library.go)
//	GET  /app/extensions/index[?refresh=1] the index of known extensions (Giamme/forge-skills), each marked
//	                                    when installed; kept an hour, and kept to answer when it cannot be read
//	POST /app/extensions/install        {id}: installs the index's extension id at the commit it pins, or
//	                                    {from, path, replace}: what the user named, a repository (path: the
//	                                    extension's folder in it) or a folder of this computer. It is off until
//	                                    the user accepts its card, as any other. 422 with {found} names the
//	                                    extensions a repository has when it is not where it was looked for
//	POST /app/extensions/settings       {key, project, values}: the user's settings for an allowed
//	                                    extension, each fitting its setting in the manifest
//	POST /app/extensions/secret         {key, project, name, value}: keeps a secret the user typed in the
//	                                    app's dialog ("" forgets it); it is never sent back
//	POST /app/extensions/trigger        {key, project, index, on}: the user's "Run without asking" switch
//	                                    of the trigger at index (manifest on) in that project; only for
//	                                    a trigger whose action changes something, and never from the CLI
//	POST /app/extensions/dev            {dir, drop}: loads the folder DIR (absolute) as an extension
//	                                    being written, or stops loading it with drop (`forge dash ext dev`)
//	POST /app/extensions/call           {key, project, method, params, confirmed}: the broker, for a call a frame
//	                                    made (the page knows whose frame): {page: true} when the page
//	                                    carries it out, {result} when the broker did, or {error: {kind,
//	                                    message}} with 200, as the bridge's own error
//	GET  /app/extensions/call           the same on a websocket of its own, for a call that can take long (a
//	                                    program, a host): a browser keeps six connections to a server for all
//	                                    its windows together, and calls would leave none for the app's own
//	                                    requests until they are answered
//	POST /app/extensions/report         {key, method, kind, problem}: a call the page refused (busy,
//	                                    too_large), kept with the broker's refusals
//
// Each answers the extension as it is now; changes go out on the "extensions" topic. Read-only mode
// refuses every change.
func (s *Server) listExtensions(w http.ResponseWriter, r *http.Request) {
	project, ok := extensionProject(w, r.URL.Query().Get("project"))
	if !ok {
		return
	}
	list := s.opts.Extensions.List(project)
	writeJSON(w, http.StatusOK, map[string]any{"dir": list.Dir, "project": list.Project, "extensions": list.Extensions,
		"names": list.Names, "heads": list.Heads, "read_only": s.readOnly()})
}

// extensionProject is a project's root as the page or a terminal sends it, checked: absolute, clean, and a folder.
func extensionProject(w http.ResponseWriter, named string) (string, bool) {
	project, problem := projectOf(named)
	if problem != "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad project", "detail": problem})
		return "", false
	}
	return project, true
}

// projectOf is the root of the project that a call names, "" when it names none. problem is what is wrong with it, "" when
// nothing is.
func projectOf(named string) (project, problem string) {
	if named == "" {
		return "", ""
	}
	project, ok := paths.Project(named)
	if !ok {
		return "", "the project is its root folder's absolute path"
	}
	if info, err := os.Stat(project); err != nil || !info.IsDir() {
		return "", named + " is not a folder"
	}
	return project, ""
}

func (s *Server) changeExtension(verb string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.refuseReadOnly(w) {
			return
		}
		var sent struct {
			Key     string `json:"key"`
			Project string `json:"project"`
			Digest  string `json:"digest"`
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project" + map[bool]string{true: ", digest"}[verb == "allow"] + "}"})
			return
		}
		project, ok := extensionProject(w, sent.Project)
		if !ok {
			return
		}
		var e extensions.Extension
		switch verb {
		case "allow":
			e, err = s.opts.Extensions.Allow(sent.Key, project, sent.Digest)
		case "enable":
			e, err = s.opts.Extensions.SetOn(sent.Key, project, true)
		default:
			e, err = s.opts.Extensions.SetOn(sent.Key, project, false)
		}
		if err != nil {
			status := http.StatusInternalServerError
			switch {
			case errors.Is(err, extensions.ErrNotFound):
				status = http.StatusNotFound
			case errors.Is(err, extensions.ErrProblems), errors.Is(err, extensions.ErrStale), errors.Is(err, extensions.ErrNoConsent), errors.Is(err, extensions.ErrReplaced):
				status = http.StatusConflict
			}
			writeJSON(w, status, map[string]any{"error": "the extension was not changed", "detail": err.Error(), "extension": e})
			return
		}
		writeJSON(w, http.StatusOK, e)
	}
}

func (s *Server) removeExtension(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key string `json:"key"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key}"})
		return
	}
	if err := s.opts.Extensions.Remove(sent.Key); err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, extensions.ErrNotFound):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrNotRemoved):
			status = http.StatusConflict
		}
		writeJSON(w, status, map[string]string{"error": "the extension was not removed", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"removed": true})
}

func (s *Server) extensionSettings(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key     string         `json:"key"`
		Project string         `json:"project"`
		Values  map[string]any `json:"values"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" || sent.Values == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project, values}"})
		return
	}
	project, ok := extensionProject(w, sent.Project)
	if !ok {
		return
	}
	e, err := s.opts.Extensions.SetSettings(sent.Key, project, sent.Values)
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, extensions.ErrNotFound):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrSetting):
			status = http.StatusBadRequest
		case errors.Is(err, extensions.ErrNoConsent), errors.Is(err, extensions.ErrProblems):
			status = http.StatusConflict
		}
		writeJSON(w, status, map[string]string{"error": "the settings were not saved", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) extensionTrigger(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key     string `json:"key"`
		Project string `json:"project"`
		Index   *int   `json:"index"`
		On      *bool  `json:"on"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<16))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" || sent.Index == nil || sent.On == nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project, index, on}"})
		return
	}
	project, ok := extensionProject(w, sent.Project)
	if !ok {
		return
	}
	e, err := s.opts.Extensions.SetAuto(sent.Key, project, *sent.Index, *sent.On)
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, extensions.ErrNotFound):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrNotOn):
			status = http.StatusConflict
		}
		writeJSON(w, status, map[string]string{"error": "the switch was not changed", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) devExtension(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Dir  string `json:"dir"`
		Drop bool   `json:"drop"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || !filepath.IsAbs(sent.Dir) || filepath.Clean(sent.Dir) != sent.Dir {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {dir, drop}: dir is the folder's absolute path"})
		return
	}
	if sent.Drop {
		s.opts.Extensions.DropDev(sent.Dir)
		writeJSON(w, http.StatusOK, map[string]bool{"dropped": true})
		return
	}
	e, err := s.opts.Extensions.AddDev(sent.Dir)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad folder", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) refuseReadOnly(w http.ResponseWriter) bool {
	if !s.readOnly() {
		return false
	}
	writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only",
		"detail": "the app is read-only: turn read-only off in Settings to change extensions"})
	return true
}

// MaxFields is the most the fields of a call may hold, all together: the bridge's message limit.
const MaxFields = 1 << 20

// The most a call may carry: that, and room for the rest.
const maxCall = MaxFields + 64<<10

func (s *Server) callExtension(w http.ResponseWriter, r *http.Request) {
	sent, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxCall))
	if err != nil {
		writeJSON(w, http.StatusOK, callTooLarge)
		return
	}
	status, answer := s.brokerAnswer(r.Context(), sent)
	writeJSON(w, status, answer)
}

var callTooLarge = map[string]any{"error": extensions.CallError{Kind: extensions.KindTooLarge, Message: "a message is 1 MB at most"}}

// callExtensionLong is callExtension for a call that can take long, on a websocket of its own. The page
// sends the call, hears {status, body}, what the request would have answered, and closes it to end the
// call before.
func (s *Server) callExtensionLong(w http.ResponseWriter, r *http.Request) {
	conn, err := accept(w, r)
	if err != nil {
		return // Accept has answered the request
	}
	defer func() { _ = conn.CloseNow() }()
	conn.SetReadLimit(maxCall + 1)
	// Not the request's context: a hijacked connection outlives it. The call ends with its websocket.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	first, late := context.WithTimeout(ctx, 30*time.Second)
	kind, sent, err := conn.Read(first)
	late()
	if err != nil || kind != websocket.MessageText {
		return
	}
	// The page says nothing more: from here on, its end of the line closing ends the call.
	ctx = conn.CloseRead(ctx)
	status, answer := http.StatusOK, any(callTooLarge)
	if len(sent) <= maxCall {
		status, answer = s.brokerAnswer(ctx, sent)
	}
	data, err := json.Marshal(map[string]any{"status": status, "body": answer})
	if err == nil && s.send(ctx, conn, websocket.MessageText, data) {
		_ = conn.Close(websocket.StatusNormalClosure, "")
	}
}

// brokerAnswer is what the page hears of a call it sent: the broker's answer, or why there is none.
func (s *Server) brokerAnswer(ctx context.Context, sent []byte) (status int, answer any) {
	var call extensions.Call
	if json.Unmarshal(sent, &call) != nil || call.Key == "" || call.Method == "" {
		return http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project, method, params}"}
	}
	// A project whose folder went is news for the page, as any other refusal: a mark on the runs of a
	// project that was moved, say.
	if info, err := os.Stat(call.Project); call.Project != "" && filepath.IsAbs(call.Project) && (err != nil || !info.IsDir()) {
		return http.StatusOK, map[string]any{"error": extensions.CallError{Kind: extensions.KindUnavailable, Message: "the project's folder is not there: " + call.Project, Gone: true}}
	}
	project, problem := projectOf(call.Project)
	if problem != "" {
		return http.StatusBadRequest, map[string]string{"error": "bad project", "detail": problem}
	}
	call.Project = project
	call.Ctx = ctx
	call.ReadOnly = s.readOnly()
	result, cerr := s.opts.Extensions.Call(call)
	if cerr != nil {
		return http.StatusOK, map[string]any{"error": cerr}
	}
	return http.StatusOK, result
}

func (s *Server) reportExtension(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Key     string `json:"key"`
		Method  string `json:"method"`
		Kind    string `json:"kind"`
		Problem string `json:"problem"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 16<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" || sent.Problem == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, method, kind, problem}"})
		return
	}
	switch sent.Kind {
	case extensions.KindBusy, extensions.KindTooLarge, extensions.KindInvalid, extensions.KindPermission, extensions.KindScript, extensions.KindStopped:
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "kind is busy, too_large, invalid, permission, script or stopped"})
		return
	}
	if !s.opts.Extensions.Report(sent.Key, sent.Method, sent.Kind, sent.Problem) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found", "detail": "no extension that is on has that key"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"kept": true})
}

func (s *Server) extensionSecret(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key     string `json:"key"`
		Project string `json:"project"`
		Name    string `json:"name"`
		Value   string `json:"value"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" || sent.Name == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, project, name, value}"})
		return
	}
	project, ok := extensionProject(w, sent.Project)
	if !ok {
		return
	}
	e, err := s.opts.Extensions.SetSecret(sent.Key, project, sent.Name, sent.Value)
	if err != nil {
		status := http.StatusInternalServerError
		switch {
		case errors.Is(err, extensions.ErrNotFound):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrSecret):
			status = http.StatusBadRequest
		case errors.Is(err, extensions.ErrProblems):
			status = http.StatusConflict
		}
		writeJSON(w, status, map[string]string{"error": "the secret was not kept", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"key": e.Key, "secrets_set": e.SecretsSet})
}

// ActsTopic carries the end of each action of an extension that changed something (command.ActEnd): the
// app's pages hand it to that extension's frames.
const ActsTopic = "extension-acts"

// ProbeTopic carries probes: {last, key, seconds}. Each open page loads every panel of the extension
// with key in hidden frames for that long, so their script errors and refusals reach its Problems list
// (forge dash ext check --live).
const ProbeTopic = "extensions-probe"

// ProbeSeconds is how long a probe keeps the panels loaded.
const ProbeSeconds = 6

// probeExtension asks the open pages to load an extension's panels: {key}. It answers how many pages
// were asked; with none, nothing loads them.
func (s *Server) probeExtension(w http.ResponseWriter, r *http.Request) {
	var sent struct {
		Key string `json:"key"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key}"})
		return
	}
	if e, ok := s.opts.Extensions.Live(sent.Key); !ok || len(e.Manifest.Panels) == 0 {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "not on", "detail": "the extension is not on, or has no panel: accept its card first"})
		return
	}
	pages := 0
	if s.opts.Hub != nil {
		pages = s.opts.Hub.Subscribed()[ProbeTopic]
		last := s.probes.Add(1)
		s.opts.Hub.PublishStream(ProbeTopic, map[string]int64{"last": last},
			map[string]any{"last": last, "key": sent.Key, "seconds": ProbeSeconds})
	}
	writeJSON(w, http.StatusOK, map[string]int{"pages": pages, "seconds": ProbeSeconds})
}

// newExtension starts an extension in the app (New extension): {name, template}, template one of
// extensions.Templates, a panel when left out. It writes the starter and the forge-extension skill into a
// new folder among the drafts, loads it, and answers the extension, which still needs its card.
func (s *Server) newExtension(w http.ResponseWriter, r *http.Request) {
	if s.readOnly() {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "read-only", "detail": "the app is read-only: it starts no extension"})
		return
	}
	var sent struct {
		Name     string `json:"name"`
		Template string `json:"template"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || strings.TrimSpace(sent.Name) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {name, template}"})
		return
	}
	e, err := s.opts.Extensions.NewDraft(sent.Name, sent.Template)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "not started", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, e)
}

func (s *Server) updateExtension(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		Key   string `json:"key"`
		Check bool   `json:"check"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || sent.Key == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {key, check}"})
		return
	}
	result, problems, err := s.opts.Extensions.Update(r.Context(), sent.Key, "", sent.Check)
	if err != nil {
		status := http.StatusBadGateway
		switch {
		case errors.Is(err, extensions.ErrNotFound):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrNoOrigin):
			status = http.StatusConflict
		case errors.Is(err, extensions.ErrHasProblems), errors.Is(err, extensions.ErrNewer):
			status = http.StatusUnprocessableEntity
		}
		writeJSON(w, status, map[string]any{"error": "the extension was not updated", "detail": extensions.Why(err, problems), "problems": problems})
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) extensionSkills(w http.ResponseWriter, r *http.Request) {
	project, ok := extensionProject(w, r.URL.Query().Get("project"))
	if !ok {
		return
	}
	// Neither 502 nor 503, by which the page takes forge's data server to be away for now, and waits.
	if s.opts.Skills == nil {
		writeJSON(w, http.StatusNotImplemented, map[string]string{"error": "unavailable", "detail": "forge was not found, and it is what installs skills"})
		return
	}
	answer, err := s.opts.Skills(r.Context(), r.URL.Query().Get("key"), project)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, extensions.ErrNotFound) {
			status = http.StatusNotFound
		}
		writeJSON(w, status, map[string]string{"error": "the skill could not be looked at", "detail": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, answer)
}

func (s *Server) extensionIndex(w http.ResponseWriter, r *http.Request) {
	x, err := s.opts.Extensions.Index(r.Context(), r.URL.Query().Get("refresh") == "1")
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "the index of extensions could not be read", "detail": err.Error(), "url": x.URL})
		return
	}
	writeJSON(w, http.StatusOK, x)
}

func (s *Server) installExtension(w http.ResponseWriter, r *http.Request) {
	if s.refuseReadOnly(w) {
		return
	}
	var sent struct {
		ID      string `json:"id"`
		From    string `json:"from"`
		Path    string `json:"path"`
		Replace bool   `json:"replace"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil || json.Unmarshal(body, &sent) != nil || (sent.ID == "") == (sent.From == "") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "bad request", "detail": "send {id}, or {from, path, replace}"})
		return
	}
	var e extensions.Extension
	var problems []extensions.Problem
	if sent.ID != "" {
		e, problems, err = s.opts.Extensions.InstallFromIndex(r.Context(), sent.ID)
	} else {
		e, problems, err = s.opts.Extensions.InstallFrom(r.Context(), sent.From, sent.Path, sent.Replace)
	}
	if err != nil {
		answer := map[string]any{"error": "the extension was not installed", "detail": extensions.Why(err, problems), "problems": problems}
		status := http.StatusBadGateway
		var elsewhere *extensions.ElsewhereError
		switch {
		case errors.Is(err, extensions.ErrNotInIndex):
			status = http.StatusNotFound
		case errors.Is(err, extensions.ErrInstalled):
			status = http.StatusConflict
		case errors.Is(err, extensions.ErrHasProblems), errors.Is(err, extensions.ErrNewer):
			status = http.StatusUnprocessableEntity
		case errors.As(err, &elsewhere):
			status, answer["found"] = http.StatusUnprocessableEntity, elsewhere.Found
		case errors.Is(err, extensions.ErrNoPlace):
			status = http.StatusBadRequest
		}
		writeJSON(w, status, answer)
		return
	}
	writeJSON(w, http.StatusOK, e)
}
