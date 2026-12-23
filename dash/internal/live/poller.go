package live

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Giamme/forge/dash/internal/dataserver"
)

// The topics a page can subscribe to for run data.
const (
	RunsTopic = "runs"      // GET /api/runs
	RunPrefix = "run:"      // run:<key>, GET /api/runs/<key>
	maxBody   = 64 << 20    // the largest answer read from the data server
	maxBack   = time.Minute // the longest wait after failed requests
)

var runKey = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// Hub is what the poller needs of the websocket hub (server.Hub).
type Hub interface {
	Subscribed() map[string]int
	AllHidden() bool
	PublishStream(topic string, retained, change any)
	Forget(topic string)
}

// Message is what a page receives on a run data topic. The first one, and the one a page gets when it
// subscribes, has Full; later ones have the Ops that follow from it, Seq one higher, or neither when
// nothing changed (At still says when forge's data was read).
type Message struct {
	Seq   int             `json:"seq"`
	At    int64           `json:"at"` // when the data was read, epoch milliseconds
	Full  json.RawMessage `json:"full,omitempty"`
	Ops   []Op            `json:"ops,omitempty"`
	Error string          `json:"error,omitempty"` // "not found": the run is gone
}

// StatusError is a data server answer other than 200.
type StatusError struct {
	Path string
	Code int
}

func (e *StatusError) Error() string {
	return fmt.Sprintf("%s: %d %s", e.Path, e.Code, http.StatusText(e.Code))
}

// Poller reads forge's data for the topics pages are subscribed to: the run list, and each run a page
// shows. It reads every Fast while something works and every Slow otherwise (forge-ui's own rhythm), every
// Hidden while all pages are hidden, and not at all while no page wants data or the data server is down.
// With nothing working, a run is read again only when the run list says it changed, so the app makes
// about one request per Slow however many panels are open.
type Poller struct {
	Hub    Hub
	Fetch  func(ctx context.Context, path string) ([]byte, error)
	Fast   time.Duration
	Slow   time.Duration
	Hidden time.Duration
	Now    func() time.Time
	// OnList, when set, gets each run list that differs from the one before (the notifications look at
	// it). It must not wait: it is called while the poller holds its lock.
	OnList func(body []byte)

	wake   chan struct{}
	mu     sync.Mutex
	topics map[string]*topic
	// updated is each run's `updated` in the newest run list, so an idle run is read again only when
	// it changed.
	updated map[string]float64
}

type topic struct {
	body     []byte // the answer the pages have, as it came
	value    any    // the same, decoded
	seq      int
	looked   time.Time     // when it was last read, or found not to need it; zero for a new one
	rest     time.Duration // how long it waits at least from then: after a failure, or a read that took long
	failures int
	updated  float64 // the run list's `updated` for the run when it was read
	working  bool
}

// Back is Wake for a data server that came up: what failed while it was down is read at once, not when the
// wait after a failure ends.
func (p *Poller) Back() {
	p.init()
	p.mu.Lock()
	for _, t := range p.topics {
		if t.failures > 0 {
			t.looked, t.rest, t.failures = time.Time{}, 0, 0
		}
	}
	p.mu.Unlock()
	p.Wake()
}

// Wake makes the poller look at once at what is due: a page subscribed, or a tab was shown.
func (p *Poller) Wake() {
	p.init()
	select {
	case p.wake <- struct{}{}:
	default:
	}
}

func (p *Poller) init() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.wake == nil {
		p.wake = make(chan struct{}, 1)
		p.topics = map[string]*topic{}
		p.updated = map[string]float64{}
	}
	if p.Now == nil {
		p.Now = time.Now
	}
}

// Run polls until ctx is done.
func (p *Poller) Run(ctx context.Context) {
	p.init()
	timer := time.NewTimer(0)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		case <-p.wake:
			if !timer.Stop() {
				select {
				case <-timer.C:
				default:
				}
			}
		}
		timer.Reset(p.Tick(ctx))
	}
}

// Tick reads every topic that is due and publishes what changed. It returns how long to wait before
// the next one is due.
func (p *Poller) Tick(ctx context.Context) time.Duration {
	p.init()
	now := p.Now()
	wanted := map[string]bool{}
	for name := range p.Hub.Subscribed() {
		if name == RunsTopic || (strings.HasPrefix(name, RunPrefix) && runKey.MatchString(name[len(RunPrefix):])) {
			wanted[name] = true
		}
	}
	p.mu.Lock()
	for name := range p.topics {
		if !wanted[name] {
			delete(p.topics, name) // nobody looks: a page that comes back gets a fresh read
			p.Hub.Forget(name)
		}
	}
	for name := range wanted {
		if p.topics[name] == nil {
			p.topics[name] = &topic{}
		}
	}
	p.mu.Unlock()

	// The run list first: what it says decides whether an idle run needs reading.
	if wanted[RunsTopic] {
		p.poll(ctx, RunsTopic, now)
	}
	for name := range wanted {
		if name != RunsTopic {
			p.poll(ctx, name, now)
		}
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	wait := time.Minute // nothing to read: a subscription wakes the poller
	for _, t := range p.topics {
		if d := p.due(t).Sub(p.Now()); d < wait {
			wait = d
		}
	}
	if wait < 50*time.Millisecond {
		wait = 50 * time.Millisecond
	}
	return wait
}

func (p *Poller) poll(ctx context.Context, name string, now time.Time) {
	p.mu.Lock()
	t := p.topics[name]
	if t == nil || now.Before(p.due(t)) {
		p.mu.Unlock()
		return
	}
	key := strings.TrimPrefix(name, RunPrefix)
	listed, inList := p.updated[key]
	idle := name != RunsTopic && t.value != nil && !t.working && inList && listed == t.updated && p.listPolled()
	if idle {
		// Nothing works and the run list says this run has not changed: no request.
		t.looked, t.rest = now, 0
		p.mu.Unlock()
		return
	}
	before, value := t.body, t.value
	p.mu.Unlock()

	path := "/api/runs"
	if name != RunsTopic {
		path = "/api/runs/" + key
	}
	asked := p.Now()
	body, err := p.Fetch(ctx, path)
	// Most answers are the one before, to the byte, and one with thousands of runs takes long to decode and to
	// compare.
	same := err == nil && before != nil && bytes.Equal(body, before)
	if err == nil && !same {
		value = nil
		err = json.Unmarshal(body, &value)
	}

	p.mu.Lock()
	defer p.mu.Unlock()
	t = p.topics[name]
	if t == nil {
		return // the last page left while the request ran
	}
	// After a slow read the data server rests three times as long, or it would do nothing but read, and have
	// no time for what the pages ask of it.
	t.looked = p.Now()
	t.rest = min(3*t.looked.Sub(asked), maxBack)
	var status *StatusError
	if errors.As(err, &status) && status.Code == http.StatusNotFound && name != RunsTopic {
		// The run is gone (deleted, or its folder moved): say so, and look again now and then.
		t.body, t.value, t.working, t.failures = nil, nil, false, 0
		message := Message{Seq: t.seq, At: p.Now().UnixMilli(), Error: "not found"}
		p.Hub.PublishStream(name, message, message)
		return
	}
	if err != nil {
		t.failures++
		t.rest = min(p.Slow<<min(t.failures, 6), maxBack)
		return
	}
	t.failures = 0
	at := p.Now().UnixMilli()
	if name == RunsTopic {
		t.working = p.noteList(value)
	} else {
		t.working = working(value)
		t.updated = p.updated[key]
	}
	seq := t.seq
	defer func() {
		if name == RunsTopic && p.OnList != nil && t.seq != seq {
			p.OnList(body)
		}
	}()
	switch {
	case t.value == nil:
		t.seq = 1
		t.body, t.value = body, value
		message := Message{Seq: t.seq, At: at, Full: body}
		p.Hub.PublishStream(name, message, message)
	case same:
		p.Hub.PublishStream(name, Message{Seq: t.seq, At: at, Full: body}, Message{Seq: t.seq, At: at})
	default:
		ops := Diff(t.value, value)
		if len(ops) > 0 {
			t.seq++
			t.value = value
		}
		t.body = body
		p.Hub.PublishStream(name, Message{Seq: t.seq, At: at, Full: body}, Message{Seq: t.seq, At: at, Ops: ops})
	}
}

// listPolled says whether the run list is being read, so its `updated` values are current. Called
// with mu held.
func (p *Poller) listPolled() bool {
	list := p.topics[RunsTopic]
	return list != nil && list.value != nil
}

// due is when a topic is looked at next. The interval is the one of now: a window shown again after a while
// does not wait out that of a hidden one. Called with mu held.
func (p *Poller) due(t *topic) time.Time {
	if t.looked.IsZero() {
		return t.looked
	}
	return t.looked.Add(max(p.interval(t.working), t.rest))
}

func (p *Poller) interval(working bool) time.Duration {
	switch {
	case p.Hub.AllHidden():
		return p.Hidden
	case working:
		return p.Fast
	default:
		return p.Slow
	}
}

// noteList keeps each run's `updated` from a run list, and says whether any run works. Called with
// mu held.
func (p *Poller) noteList(value any) bool {
	list, _ := value.(map[string]any)
	runs, _ := list["runs"].([]any)
	busy := false
	updated := map[string]float64{}
	for _, item := range runs {
		run, _ := item.(map[string]any)
		key, _ := run["key"].(string)
		if key != "" {
			updated[key], _ = run["updated"].(float64)
		}
		if working(run) {
			busy = true
		}
	}
	p.updated = updated
	return busy
}

// working says whether a run answer (a summary or a run) has a task or its verification at work.
func working(value any) bool {
	run, _ := value.(map[string]any)
	counts, _ := run["counts"].(map[string]any)
	if n, _ := counts["RUNNING"].(float64); n > 0 {
		return true
	}
	status, _ := run["verification_status"].(string)
	return status == "RUNNING"
}

// HTTPFetch reads a path from the data server that data reports (its port, and whether it is up), with
// the data server's token.
func HTTPFetch(data func() (int, bool), token string) func(ctx context.Context, path string) ([]byte, error) {
	client := &http.Client{Transport: &http.Transport{Proxy: nil, MaxIdleConns: 4, IdleConnTimeout: 30 * time.Second}}
	return func(ctx context.Context, path string) ([]byte, error) {
		port, up := data()
		if !up {
			return nil, ErrDown
		}
		ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+net.JoinHostPort("127.0.0.1", strconv.Itoa(port))+path, nil)
		if err != nil {
			return nil, err
		}
		if token != "" {
			request.Header.Set(dataserver.TokenHeader, token)
		}
		response, err := client.Do(request)
		if err != nil {
			return nil, err
		}
		defer response.Body.Close()
		body, err := io.ReadAll(io.LimitReader(response.Body, maxBody+1))
		if err != nil {
			return nil, err
		}
		if len(body) > maxBody {
			return nil, fmt.Errorf("%s: the answer is over %d MB", path, maxBody>>20)
		}
		if response.StatusCode != http.StatusOK {
			return nil, &StatusError{Path: path, Code: response.StatusCode}
		}
		return body, nil
	}
}

// ErrDown is what HTTPFetch answers while the data server is not running.
var ErrDown = errors.New("the data server is not running")
