package extensions

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The calls to local programs (local.go): how the app tells that one runs, sends what an extension asks of
// it, and hands back what it says, whole or as it comes. What it knows of each program is kept in memory:
// how it answered last, the calls under way and the last ones, for the user to look at.

// The states of a local program, as the app sees it.
const (
	LocalRunning = "running" // it answered the probe as it should
	LocalLocked  = "locked"  // something there wants a key, and the user gave none that it takes
	LocalMissing = "missing" // nothing listens there, or something that is not it
	LocalOff     = "off"     // the user switched it off for this extension
)

const (
	// MaxLocalCalls is how many calls of one extension are under way at a time; more wait their turn.
	MaxLocalCalls = 4
	// MaxLocalSend is the most a call's body may hold.
	MaxLocalSend = 16 << 20
	// MaxLocalAnswer is the most an answer may hold, a stream's parts together.
	MaxLocalAnswer = 64 << 20
	// LocalTimeout is how long a call may take. A stream goes on for as long as something comes that often.
	LocalTimeout = 10 * time.Minute
	// maxLocalKept is how many of its last calls a program shows.
	maxLocalKept = 20
	// maxProbe is the most of a probe's answer the app reads.
	maxProbe = 1 << 20
)

// LocalState is a program an extension that is on may talk to, as the app and the user see it.
type LocalState struct {
	Extension string `json:"extension"` // the extension's key
	ID        string `json:"id"`
	Title     string `json:"title"`
	About     string `json:"about,omitempty"`
	Optional  bool   `json:"optional,omitempty"`
	Port      int    `json:"port"`     // where the app looks for it
	Declared  int    `json:"declared"` // where the manifest says it is
	// State is one of the Local states, or "" while nobody asked yet; Said is what the probe's answer has
	// under its name, such as a version, and Problem why it does not run, in words.
	State   string            `json:"state"`
	Said    string            `json:"said,omitempty"`
	Problem string            `json:"problem,omitempty"`
	Looked  int64             `json:"looked,omitempty"` // when, in ms
	Calls   []LocalCallRecord `json:"calls"`            // the last ones, newest first
}

// LocalCallRecord is one call an extension made. Its query and what it sent stay out of it.
type LocalCallRecord struct {
	At      int64  `json:"at"` // in ms
	Method  string `json:"method"`
	Path    string `json:"path"`
	Status  int    `json:"status,omitempty"`
	Sent    int64  `json:"sent"`
	Got     int64  `json:"got"`
	Ms      int64  `json:"ms"`
	Running bool   `json:"running,omitempty"`
	Problem string `json:"problem,omitempty"`
	Stopped bool   `json:"stopped,omitempty"` // by the page that made it, or by whoever closed that
}

// LocalAsk is one call to a local program, as the page hands it on for a frame.
type LocalAsk struct {
	Key     string            `json:"key"` // the extension's key
	Program string            `json:"program"`
	Method  string            `json:"method"`
	Path    string            `json:"path"`
	Query   string            `json:"query"`
	Headers map[string]string `json:"headers"`
	// Confirmed: the user confirmed this change in the app's own dialog. Only the page sets it.
	Confirmed bool   `json:"confirmed"`
	Body      []byte `json:"-"`
	ReadOnly  bool   `json:"-"` // the app changes nothing now
}

// LocalReply is what a program answered; Body is the whole of it, for a call that is no stream.
type LocalReply struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
	Body    []byte            `json:"-"`
}

// LocalPart is one part of a stream: a line, an event with its name and id, or bytes of anything else.
type LocalPart struct {
	Text  string `json:"text,omitempty"`
	Event string `json:"event,omitempty"`
	ID    string `json:"id,omitempty"`
	Bytes []byte `json:"bytes,omitempty"`
}

// Why a call ended before the program did.
var (
	errLocalTime  = errors.New("time")
	errLocalOff   = errors.New("switched off")
	errLocalLarge = errors.New("too large")
)

// localDesk is what the app knows of the local programs while it runs.
type localDesk struct {
	client *http.Client
	// How long a caller waits for a place, the probe may take, and its answer counts; the tests have
	// shorter ones, and a shorter time for a call.
	wait, probe, fresh, call time.Duration

	mu     sync.Mutex
	seen   map[string]*localSeen    // by the extension's key and the program's id
	places map[string]chan struct{} // by the extension's key: one in it per call under way
	told   time.Time
	due    bool // pages are about to be told
}

// localSeen is one program of an extension.
type localSeen struct {
	asking sync.Mutex // one probe at a time

	// With localDesk.mu held:
	look  localLook
	calls []*LocalCallRecord
	under map[*LocalCallRecord]context.CancelCauseFunc
}

// localLook is what a look at a program found.
type localLook struct {
	state, said, problem string
	base                 string // the address that answered, as numbers: 127.0.0.1:11434
	at                   time.Time
}

func (m *Manager) newLocalDesk() *localDesk {
	dialer := &net.Dialer{Timeout: 2 * time.Second}
	return &localDesk{
		client: &http.Client{
			Transport: &http.Transport{
				// Whatever address a request has, the app connects only to this computer, never through a proxy,
				// and not to a port it refuses.
				DialContext: func(ctx context.Context, _, address string) (net.Conn, error) {
					at, err := netip.ParseAddrPort(address)
					if err != nil || at.Addr() != netip.AddrFrom4([4]byte{127, 0, 0, 1}) && at.Addr() != netip.IPv6Loopback() {
						return nil, refusal(address + " is not this computer")
					}
					if problem := m.localPortProblem(int(at.Port())); problem != "" {
						return nil, refusal(problem)
					}
					return dialer.DialContext(ctx, "tcp", address)
				},
				DisableCompression:     true,
				MaxIdleConnsPerHost:    MaxLocalCalls,
				IdleConnTimeout:        30 * time.Second,
				MaxResponseHeaderBytes: 64 << 10,
			},
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		wait: 20 * time.Second, probe: 5 * time.Second, fresh: 10 * time.Second, call: LocalTimeout,
		seen: map[string]*localSeen{}, places: map[string]chan struct{}{},
	}
}

func localKey(key, id string) string { return key + "\x00" + id }

// of is what is known of a program. Called with mu held.
func (d *localDesk) of(key, id string) *localSeen {
	k := localKey(key, id)
	if d.seen[k] == nil {
		d.seen[k] = &localSeen{under: map[*LocalCallRecord]context.CancelCauseFunc{}}
	}
	return d.seen[k]
}

// forget ends the calls under way to a program, and what it answered last counts no more: the user switched
// it off, or gave it another port.
func (d *localDesk) forget(key, id string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	s := d.of(key, id)
	s.look = localLook{}
	for _, cancel := range s.under {
		cancel(errLocalOff)
	}
}

// askAgain has the program asked anew at the next call.
func (d *localDesk) askAgain(key, id string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.of(key, id).look.at = time.Time{}
}

// leave ends the calls under way of an extension that is no longer on. Its programs are asked anew when it
// comes back.
func (d *localDesk) leave(key string) {
	d.mu.Lock()
	defer d.mu.Unlock()
	for k, s := range d.seen {
		if !strings.HasPrefix(k, key+"\x00") {
			continue
		}
		for _, cancel := range s.under {
			cancel(errLocalOff)
		}
		if len(s.under) == 0 {
			delete(d.seen, k)
		}
	}
}

// tellLocal has the pages told how the programs stand, four times a second at most.
func (m *Manager) tellLocal() {
	d := m.local
	d.mu.Lock()
	defer d.mu.Unlock()
	if m.opts.LocalChanged == nil || d.due {
		return
	}
	d.due = true
	time.AfterFunc(max(0, 250*time.Millisecond-time.Since(d.told)), func() {
		d.mu.Lock()
		d.due, d.told = false, time.Now()
		d.mu.Unlock()
		m.opts.LocalChanged(m.LocalPrograms())
	})
}

// LocalPrograms are the local programs of the extensions that are on.
func (m *Manager) LocalPrograms() []LocalState {
	type one struct {
		key    string
		local  Local
		choice LocalChoice
	}
	var all []one
	m.mu.Lock()
	for _, e := range m.live {
		for _, l := range e.Manifest.Local {
			all = append(all, one{e.Key, l, m.localChoice(e.Key, l.ID)})
		}
	}
	m.mu.Unlock()
	slices.SortStableFunc(all, func(a, b one) int { return strings.Compare(a.key, b.key) })
	out := []LocalState{}
	d := m.local
	d.mu.Lock()
	defer d.mu.Unlock()
	for _, a := range all {
		s := d.of(a.key, a.local.ID)
		state := LocalState{Extension: a.key, ID: a.local.ID, Title: a.local.Title, About: a.local.About, Optional: a.local.Optional,
			Port: a.local.Port, Declared: a.local.Port, State: s.look.state, Said: s.look.said, Problem: s.look.problem, Calls: []LocalCallRecord{}}
		if a.choice.Port != 0 {
			state.Port = a.choice.Port
		}
		if !s.look.at.IsZero() {
			state.Looked = s.look.at.UnixMilli()
		}
		if a.choice.Off {
			state.State, state.Said, state.Problem = LocalOff, "", ""
		}
		for _, r := range s.calls {
			call := *r
			if call.Running {
				call.Ms = m.opts.Now().UnixMilli() - call.At
			}
			state.Calls = append(state.Calls, call)
		}
		out = append(out, state)
	}
	return out
}

// LookLocal asks every program of an extension whether it runs, unless it was asked a moment ago.
func (m *Manager) LookLocal(ctx context.Context, key string) error {
	e, ok := m.Live(key)
	if !ok {
		return ErrNoLocal
	}
	var looks sync.WaitGroup
	for _, l := range e.Manifest.Local {
		looks.Go(func() { m.lookLocal(ctx, e, l, 2*time.Second) })
	}
	looks.Wait()
	return nil
}

// lookLocal says whether a program runs. What it answered less than within ago still counts; that it does not run counts
// for a moment only, as the user may be starting it.
func (m *Manager) lookLocal(ctx context.Context, e Extension, l Local, within time.Duration) localLook {
	port, off := m.localPort(e.Key, l)
	if off {
		return localLook{state: LocalOff}
	}
	if problem := m.localPortProblem(port); problem != "" {
		return localLook{state: LocalMissing, problem: problem}
	}
	d := m.local
	d.mu.Lock()
	s := d.of(e.Key, l.ID)
	d.mu.Unlock()
	s.asking.Lock()
	defer s.asking.Unlock()
	d.mu.Lock()
	last := s.look
	d.mu.Unlock()
	if last.state != LocalRunning {
		within = min(within, time.Second)
	}
	if last.state != "" && time.Since(last.at) < within {
		return last
	}
	look := m.probeLocal(ctx, e, l, port)
	if ctx.Err() != nil {
		return look // the caller went away: nobody learnt anything about the program
	}
	d.mu.Lock()
	s.look = look
	d.mu.Unlock()
	if look.state != last.state || look.said != last.said || look.problem != last.problem {
		m.tellLocal()
	}
	return look
}

// probeLocal asks both of this computer's own addresses at once, and takes the first of them that is the
// program. (Where nothing listens, Windows takes two seconds to say so.)
func (m *Manager) probeLocal(ctx context.Context, e Extension, l Local, port int) localLook {
	ctx, cancel := context.WithTimeout(ctx, m.local.probe)
	defer cancel()
	hosts := []string{"127.0.0.1", "::1"}
	found := make([]chan localLook, len(hosts))
	for i, host := range hosts {
		found[i] = make(chan localLook, 1)
		go func() { found[i] <- m.probeAt(ctx, e, l, net.JoinHostPort(host, strconv.Itoa(port))) }()
	}
	first := <-found[0]
	if first.state != LocalMissing {
		return first
	}
	if second := <-found[1]; second.state != LocalMissing || first.base == "" {
		return second
	}
	return first
}

// probeAt asks for the probe's path at one address: with no key at first, and with the user's when it is
// told that it needs one. The base of an answer is "" where nothing listens.
func (m *Manager) probeAt(ctx context.Context, e Extension, l Local, base string) localLook {
	look := localLook{state: LocalMissing, at: time.Now()}
	_, port, _ := net.SplitHostPort(base)
	keys, _ := m.localKeys(e, l.ID)
	for _, headers := range []map[string]string{nil, keys} {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+base+l.Probe.Path, nil)
		if err != nil {
			look.problem = err.Error()
			return look
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("User-Agent", "forge-dash extension "+e.ID)
		for name, value := range headers {
			req.Header.Set(name, value)
		}
		resp, err := m.local.client.Do(req)
		if err != nil {
			look.problem = fmt.Sprintf("nothing answers on port %s", port)
			return look
		}
		data, err := io.ReadAll(io.LimitReader(resp.Body, maxProbe))
		resp.Body.Close()
		look.base = base
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
			look.state, look.problem = LocalLocked, "it wants a key"
			if len(keys) == 0 {
				return look
			}
			if headers != nil {
				look.problem = "it does not take the key you gave"
			}
			continue
		}
		said, ok := localAnswer(data, l.Probe.Has)
		if err != nil || resp.StatusCode/100 != 2 || !ok {
			look.state, look.problem = LocalMissing, fmt.Sprintf("what answers on port %s is not %s", port, l.Title)
			return look
		}
		look.state, look.problem, look.said = LocalRunning, "", said
		return look
	}
	return look
}

// localRun is a call that a program is answering.
type localRun struct {
	reply   LocalReply
	body    *localBody
	kind    string // the answer's media type
	title   string
	values  []string // of the keys it was sent, to take out of what comes back
	stream  bool
	cause   func() error
	release func(*CallError)
}

// localBody reads an answer: it counts what came, stops past the limit, and says that something came.
type localBody struct {
	io.Reader
	got  int64
	came func()
}

func (b *localBody) Read(p []byte) (int, error) {
	n, err := b.Reader.Read(p)
	if n > 0 {
		b.got += int64(n)
		b.came()
	}
	if b.got > MaxLocalAnswer {
		return n, errLocalLarge
	}
	return n, err
}

// prepareLocal checks a call against the manifest: the program, the call and the headers.
func (m *Manager) prepareLocal(e Extension, a LocalAsk) (Local, LocalCall, http.Header, *CallError) {
	l, ok := e.Manifest.LocalNamed(a.Program)
	if !ok {
		return Local{}, LocalCall{}, nil, NoLocal(a.Program)
	}
	if problem := localPathProblem(a.Path); problem != "" {
		return l, LocalCall{}, nil, callError(KindInvalid, "%s", problem)
	}
	call, ok := l.Call(a.Method, a.Path)
	if !ok {
		at := pointer("/local", slices.IndexFunc(e.Manifest.Local, func(o Local) bool { return o.ID == l.ID })) + "/calls"
		return l, LocalCall{}, nil, callError(KindPermission, "%s %s is not one of the calls to %s that the extension lists", clipText(a.Method, 8), clipText(a.Path, 200), l.Title).
			at(at, "list the call in the manifest, or make one that it lists")
	}
	if _, err := url.ParseQuery(a.Query); err != nil || len(a.Query) > 8<<10 || strings.ContainsFunc(a.Query, func(r rune) bool { return r <= ' ' || r > '~' || r == '#' }) {
		return l, call, nil, callError(KindInvalid, "query is what follows the ? of an address, written as URLSearchParams does")
	}
	filled := map[string]string{}
	for name, s := range e.Manifest.Secrets {
		if s.Local == l.ID {
			filled[strings.ToLower(s.Header)] = name
		}
	}
	headers, err := headersOf(a.Headers, filled)
	if err != nil {
		return l, call, nil, err
	}
	for _, name := range []string{"Origin", "Referer"} {
		if headers.Get(name) != "" {
			return l, call, nil, callError(KindPermission, "the app sets the header %s itself, or never", name).at("", "leave the header out")
		}
	}
	switch {
	case len(a.Body) > MaxLocalSend:
		return l, call, nil, callError(KindTooLarge, "a call's body is %d MB at most", MaxLocalSend>>20)
	case len(a.Body) > 0 && (call.Method == http.MethodGet || call.Method == http.MethodHead):
		return l, call, nil, callError(KindInvalid, "a %s has no body", call.Method).at("", "send the body with POST, PUT or PATCH, or leave it out")
	}
	return l, call, headers, nil
}

// startLocal checks a call, waits for a place, sees that the program is there, and sends it. page says that
// the call changes something and the user was not asked yet.
func (m *Manager) startLocal(ctx context.Context, a LocalAsk, stream bool) (run *localRun, page bool, cerr *CallError) {
	e, ok := m.Live(a.Key)
	if !ok {
		return nil, false, callError(KindUnavailable, "the extension is not on")
	}
	method := map[bool]string{false: "local.fetch", true: "local.stream"}[stream]
	refuse := func(err *CallError) *CallError {
		return m.refuse(e, method, err, Problem{File: ManifestName, Field: "/local", Fix: "make a call that the manifest's local lists, as it lists it"})
	}
	a.Method = strings.ToUpper(a.Method)
	l, call, headers, cerr := m.prepareLocal(e, a)
	if cerr != nil {
		return nil, false, refuse(cerr)
	}
	if stream && !call.Stream {
		return nil, false, refuse(callError(KindInvalid, "%s %s is not marked as a stream", call.Method, call.Path).
			at("/local", `add "stream": true to the call, or make it with local.fetch`))
	}
	if call.Changes {
		if a.ReadOnly {
			return nil, false, callError(KindUnavailable, "the app is in read-only mode, which changes nothing")
		}
		if !a.Confirmed {
			return nil, true, nil
		}
	}
	port, off := m.localPort(e.Key, l)
	if off {
		return nil, false, callError(KindUnavailable, "the user switched %s off for this extension", l.Title)
	}
	if problem := m.localPortProblem(port); problem != "" {
		return nil, false, refuse(callError(KindPermission, "%s", problem).at("/local", "name the port the program itself listens on"))
	}
	return m.sendLocal(ctx, e, l, a, headers, stream)
}

// place waits for one of the extension's places; the answer gives it back.
func (d *localDesk) place(ctx context.Context, key string) (func(), *CallError) {
	d.mu.Lock()
	places := d.places[key]
	if places == nil {
		places = make(chan struct{}, MaxLocalCalls)
		d.places[key] = places
	}
	d.mu.Unlock()
	late := time.NewTimer(d.wait)
	defer late.Stop()
	select {
	case places <- struct{}{}:
		return func() { <-places }, nil
	case <-late.C:
		return nil, callError(KindBusy, "%d calls to local programs of an extension go on at once at most: wait for one to end", MaxLocalCalls)
	case <-ctx.Done():
		return nil, callError(KindCancelled, "the call was cancelled")
	}
}

// sendLocal sends a checked call to the program, once it is there.
func (m *Manager) sendLocal(ctx context.Context, e Extension, l Local, a LocalAsk, headers http.Header, stream bool) (*localRun, bool, *CallError) {
	d := m.local
	leave, cerr := d.place(ctx, e.Key)
	if cerr != nil {
		return nil, false, cerr
	}
	look := m.lookLocal(ctx, e, l, d.fresh)
	if look.state != LocalRunning {
		leave()
		switch {
		case ctx.Err() != nil:
			return nil, false, callError(KindCancelled, "the call was cancelled")
		case look.state == LocalOff:
			return nil, false, callError(KindUnavailable, "the user switched %s off for this extension", l.Title)
		case look.state == LocalLocked:
			return nil, false, callError(KindUnavailable, "%s wants a key: %s", l.Title, look.problem)
		}
		return nil, false, callError(KindUnavailable, "%s is not running: %s", l.Title, look.problem)
	}
	ctx, cancel := context.WithCancelCause(ctx)
	timer := time.AfterFunc(d.call, func() { cancel(errLocalTime) })
	record := &LocalCallRecord{At: m.opts.Now().UnixMilli(), Method: a.Method, Path: clipText(a.Path, 200), Sent: int64(len(a.Body)), Running: true}
	d.mu.Lock()
	s := d.of(e.Key, l.ID)
	s.calls = append([]*LocalCallRecord{record}, s.calls[:min(len(s.calls), maxLocalKept-1)]...)
	s.under[record] = cancel
	d.mu.Unlock()
	m.tellLocal()
	run := &localRun{title: l.Title, stream: stream, cause: func() error { return context.Cause(ctx) }}
	run.release = func(cerr *CallError) {
		timer.Stop()
		cancel(nil)
		leave()
		d.mu.Lock()
		delete(s.under, record)
		record.Running, record.Ms = false, m.opts.Now().UnixMilli()-record.At
		if record.Stopped = cerr != nil && cerr.Kind == KindCancelled; cerr != nil && !record.Stopped {
			record.Problem = cerr.Message
		}
		if run.body != nil {
			record.Got = run.body.got
		}
		d.mu.Unlock()
		m.tellLocal()
	}
	fail := func(err *CallError) (*localRun, bool, *CallError) {
		run.release(err)
		return nil, false, err
	}
	address := url.URL{Scheme: "http", Host: look.base, RawQuery: a.Query}
	req, err := http.NewRequestWithContext(ctx, a.Method, address.Scheme+"://"+address.Host+a.Path, bytes.NewReader(a.Body))
	if err != nil {
		return fail(callError(KindInvalid, "%v", err))
	}
	req.URL.RawQuery = a.Query
	if len(a.Body) == 0 {
		req.Body, req.ContentLength = http.NoBody, 0
	}
	req.Header = headers
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", "forge-dash extension "+e.ID)
	}
	keys, values := m.localKeys(e, l.ID)
	for name, value := range keys {
		req.Header.Set(name, value)
	}
	run.values = values
	resp, err := d.client.Do(req)
	if err != nil {
		if ended := run.ended(err); ended != nil {
			return fail(ended)
		}
		d.askAgain(e.Key, l.ID) // it went away since it was asked
		return fail(callError(KindUnavailable, "%s did not take the call: %v", l.Title, redactAll(urlErrorText(err), values)))
	}
	if resp.StatusCode/100 == 3 && resp.Header.Get("Location") != "" {
		resp.Body.Close()
		return fail(callError(KindPermission, "%s answered with another address, and the app follows none", l.Title))
	}
	d.mu.Lock()
	record.Status = resp.StatusCode
	s.look.at = time.Now() // it is there
	d.mu.Unlock()
	run.kind, _, _ = mime.ParseMediaType(resp.Header.Get("Content-Type"))
	run.body = &localBody{Reader: resp.Body, came: func() {
		if stream {
			timer.Reset(d.call)
		}
	}}
	release := run.release
	run.release = func(cerr *CallError) {
		release(cerr)
		resp.Body.Close()
	}
	run.reply = LocalReply{Status: resp.StatusCode, Headers: map[string]string{}}
	for name, given := range resp.Header {
		if lower := strings.ToLower(name); lower != "set-cookie" && lower != "set-cookie2" {
			run.reply.Headers[lower] = redactAll(strings.Join(given, ", "), values)
		}
	}
	return run, false, nil
}

// ended says why a call ended before its answer did, when it was not the program's doing; nil when it was.
func (r *localRun) ended(err error) *CallError {
	switch cause := r.cause(); {
	case errors.Is(err, errLocalLarge):
		return callError(KindTooLarge, "%s answered with more than %d MB", r.title, MaxLocalAnswer>>20)
	case errors.Is(cause, errLocalTime) && r.stream:
		return callError(KindTimeout, "nothing came from %s for %d minutes", r.title, LocalTimeout/time.Minute)
	case errors.Is(cause, errLocalTime):
		return callError(KindTimeout, "%s did not answer within %d minutes", r.title, LocalTimeout/time.Minute)
	case errors.Is(cause, errLocalOff):
		return callError(KindUnavailable, "the user changed how this extension reaches %s", r.title)
	case cause != nil:
		return callError(KindCancelled, "the call was cancelled")
	}
	var refused refusal
	if errors.As(err, &refused) {
		return callError(KindPermission, "%v", refused)
	}
	return nil
}

// broke is the error of an answer that ended too soon.
func (r *localRun) broke(err error) *CallError {
	if ended := r.ended(err); ended != nil {
		return ended
	}
	return callError(KindUnavailable, "%s's answer broke off: %v", r.title, err)
}

// FetchLocal makes a call and answers with the whole of what the program said. page says that the call
// changes something: the page asks the user, and makes it again, confirmed.
func (m *Manager) FetchLocal(ctx context.Context, a LocalAsk) (reply LocalReply, page bool, cerr *CallError) {
	run, page, cerr := m.startLocal(ctx, a, false)
	if run == nil {
		return LocalReply{}, page, cerr
	}
	data, err := io.ReadAll(run.body)
	if err != nil {
		cerr = run.broke(err)
		run.release(cerr)
		return LocalReply{}, false, cerr
	}
	run.release(nil)
	run.reply.Body = redactBytes(data, run.values)
	return run.reply, false, nil
}

// StreamLocal makes a call and hands on what the program says as it says it: begin with the status and the
// headers, then each part. An error of theirs, for a page that went away, ends the call.
func (m *Manager) StreamLocal(ctx context.Context, a LocalAsk, begin func(LocalReply) error, part func(LocalPart) error) (page bool, cerr *CallError) {
	run, page, cerr := m.startLocal(ctx, a, true)
	if run == nil {
		return page, cerr
	}
	each := func(p LocalPart) error {
		p.Text, p.Bytes = redactAll(p.Text, run.values), redactBytes(p.Bytes, run.values)
		return part(p)
	}
	err := begin(run.reply)
	if err == nil {
		read := bufio.NewReaderSize(run.body, 64<<10)
		switch {
		case run.kind == "text/event-stream":
			err = eventsOf(read, each)
		case strings.HasPrefix(run.kind, "text/"), strings.Contains(run.kind, "json"):
			err = linesOf(read, each)
		default:
			err = piecesOf(run.body, each)
		}
	}
	if err != nil {
		cerr = run.broke(err)
		run.release(cerr)
		return false, cerr
	}
	run.release(nil)
	return false, nil
}

// linesOf hands on an answer line by line, the empty ones left out.
func linesOf(r *bufio.Reader, part func(LocalPart) error) error {
	for {
		line, err := r.ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		if text := strings.TrimRight(line, "\r\n"); text != "" {
			if err := part(LocalPart{Text: text}); err != nil {
				return err
			}
		}
		if err != nil {
			return nil
		}
	}
}

// eventsOf hands on an event stream (text/event-stream) event by event: what its data lines say, with the
// event's name and id where it has them. Comments, which keep a connection open, are left out.
func eventsOf(r *bufio.Reader, part func(LocalPart) error) error {
	var event LocalPart
	var data []string
	for {
		line, err := r.ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		text := strings.TrimRight(line, "\r\n")
		if field, value, _ := strings.Cut(text, ":"); field != "" {
			value = strings.TrimPrefix(value, " ")
			switch field {
			case "event":
				event.Event = value
			case "id":
				event.ID = value
			case "data":
				data = append(data, value)
			}
		}
		// An empty line ends an event, and so does the end of the answer.
		if (text == "" || err != nil) && len(data) > 0 {
			event.Text = strings.Join(data, "\n")
			if err := part(event); err != nil {
				return err
			}
		}
		if text == "" {
			event, data = LocalPart{}, nil
		}
		if err != nil {
			return nil
		}
	}
}

// piecesOf hands on an answer that is neither lines nor events, such as sound, in the pieces it comes in.
func piecesOf(r io.Reader, part func(LocalPart) error) error {
	buffer := make([]byte, 64<<10)
	for {
		n, err := r.Read(buffer)
		if n > 0 {
			if err := part(LocalPart{Bytes: slices.Clone(buffer[:n])}); err != nil {
				return err
			}
		}
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

// redactAll takes the values of secrets out of text.
func redactAll(text string, secrets []string) string {
	for _, secret := range secrets {
		text = redact(text, secret)
	}
	return text
}

func redactBytes(data []byte, secrets []string) []byte {
	for _, secret := range secrets {
		data = bytes.ReplaceAll(data, []byte(secret), []byte("[secret]"))
	}
	return data
}
