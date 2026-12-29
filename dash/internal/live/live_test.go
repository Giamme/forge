package live

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/dataserver"
)

func decode(t *testing.T, text string) any {
	t.Helper()
	var value any
	if err := json.Unmarshal([]byte(text), &value); err != nil {
		t.Fatal(err)
	}
	return value
}

// apply is a small JSON Patch applier for the tests: the page's own is lib/patch.ts.
func apply(t *testing.T, doc any, ops []Op) any {
	t.Helper()
	for _, op := range ops {
		if op.Path == "" {
			doc = op.Value
			continue
		}
		tokens := strings.Split(op.Path[1:], "/")
		for i := range tokens {
			tokens[i] = strings.ReplaceAll(strings.ReplaceAll(tokens[i], "~1", "/"), "~0", "~")
		}
		parent := doc
		for _, token := range tokens[:len(tokens)-1] {
			switch node := parent.(type) {
			case map[string]any:
				parent = node[token]
			case []any:
				i, _ := strconv.Atoi(token)
				parent = node[i]
			}
		}
		last := tokens[len(tokens)-1]
		switch node := parent.(type) {
		case map[string]any:
			if op.Op == "remove" {
				delete(node, last)
			} else {
				node[last] = op.Value
			}
		case []any:
			i, _ := strconv.Atoi(last)
			node[i] = op.Value
		default:
			t.Fatalf("cannot apply %+v", op)
		}
	}
	return doc
}

func TestDiffIsTheSmallestPatchItKnows(t *testing.T) {
	a := `{"runs":[{"key":"a","counts":{"RUNNING":1},"goal":"x"},{"key":"b","counts":{},"goal":"y"}],"n":1}`
	cases := []struct {
		name, b string
		want    []Op
	}{
		{"nothing changed", a, nil},
		{"a status in a list", `{"runs":[{"key":"a","counts":{"MERGED":1},"goal":"x"},{"key":"b","counts":{},"goal":"y"}],"n":1}`,
			[]Op{{Op: "add", Path: "/runs/0/counts/MERGED", Value: 1.0}, {Op: "remove", Path: "/runs/0/counts/RUNNING"}}},
		{"a value", `{"runs":[{"key":"a","counts":{"RUNNING":1},"goal":"x"},{"key":"b","counts":{},"goal":"z"}],"n":1}`,
			[]Op{{Op: "replace", Path: "/runs/1/goal", Value: "z"}}},
		{"a list that grew", `{"runs":[{"key":"a","counts":{"RUNNING":1},"goal":"x"}],"n":1}`,
			[]Op{{Op: "replace", Path: "/runs", Value: decode(t, `[{"key":"a","counts":{"RUNNING":1},"goal":"x"}]`)}}},
		{"a type", `{"runs":[{"key":"a","counts":{"RUNNING":1},"goal":"x"},{"key":"b","counts":{},"goal":"y"}],"n":null}`,
			[]Op{{Op: "replace", Path: "/n", Value: nil}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := Diff(decode(t, a), decode(t, c.b))
			if !reflect.DeepEqual(got, c.want) {
				t.Fatalf("Diff = %#v, want %#v", got, c.want)
			}
			if after := apply(t, decode(t, a), got); !reflect.DeepEqual(after, decode(t, c.b)) {
				t.Fatalf("the patch gives %v", after)
			}
		})
	}
}

func TestDiffEscapesKeysAndReplacesTheWholeOfAnotherKind(t *testing.T) {
	ops := Diff(decode(t, `{"a/b":1,"c~d":2}`), decode(t, `{"a/b":2,"c~d":3}`))
	if ops[0].Path != "/a~1b" || ops[1].Path != "/c~0d" {
		t.Fatalf("%+v", ops)
	}
	if ops := Diff(decode(t, `[1]`), decode(t, `{"a":1}`)); len(ops) != 1 || ops[0].Path != "" || ops[0].Op != "replace" {
		t.Fatalf("%+v", ops)
	}
}

func TestOpsMarshalAsJSONPatch(t *testing.T) {
	raw, _ := json.Marshal([]Op{{Op: "remove", Path: "/a"}, {Op: "replace", Path: "/b", Value: nil}, {Op: "add", Path: "/c", Value: 2}})
	if string(raw) != `[{"op":"remove","path":"/a"},{"op":"replace","path":"/b","value":null},{"op":"add","path":"/c","value":2}]` {
		t.Fatal(string(raw))
	}
}

// ---- the poller

type published struct {
	topic            string
	retained, change Message
}

type fakeHub struct {
	subs      map[string]int
	hidden    bool
	published []published
	forgotten []string
}

func (h *fakeHub) Subscribed() map[string]int { return h.subs }
func (h *fakeHub) AllHidden() bool            { return h.hidden }
func (h *fakeHub) Forget(topic string)        { h.forgotten = append(h.forgotten, topic) }
func (h *fakeHub) PublishStream(topic string, retained, change any) {
	h.published = append(h.published, published{topic, retained.(Message), change.(Message)})
}

func (h *fakeHub) last(t *testing.T) published {
	t.Helper()
	if len(h.published) == 0 {
		t.Fatal("nothing published")
	}
	return h.published[len(h.published)-1]
}

type fakeData struct {
	answers  map[string]string
	requests []string
	err      error
}

func (d *fakeData) fetch(_ context.Context, path string) ([]byte, error) {
	d.requests = append(d.requests, path)
	if d.err != nil {
		return nil, d.err
	}
	answer, ok := d.answers[path]
	if !ok {
		return nil, &StatusError{Path: path, Code: http.StatusNotFound}
	}
	return []byte(answer), nil
}

func newPoller(hub *fakeHub, data *fakeData) (*Poller, *time.Time) {
	clock := time.Date(2026, 12, 16, 20, 0, 0, 0, time.UTC)
	p := &Poller{Hub: hub, Fetch: data.fetch, Fast: 2 * time.Second, Slow: 5 * time.Second, Hidden: 15 * time.Second,
		Now: func() time.Time { return clock }}
	return p, &clock
}

const (
	idleList    = `{"runs":[{"key":"k1","updated":100,"counts":{"MERGED":2},"verification_status":"PASS"}]}`
	workingList = `{"runs":[{"key":"k1","updated":101,"counts":{"RUNNING":1},"verification_status":null}]}`
)

func TestNoPageNoRequest(t *testing.T) {
	hub, data := &fakeHub{subs: map[string]int{"status": 1}}, &fakeData{}
	p, _ := newPoller(hub, data)
	if wait := p.Tick(context.Background()); wait != time.Minute || len(data.requests) != 0 {
		t.Fatalf("wait %v, requests %v", wait, data.requests)
	}
}

func TestTheRunListArrivesWholeThenAsChanges(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 2}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()

	if wait := p.Tick(ctx); wait != 5*time.Second {
		t.Fatalf("idle wait %v", wait)
	}
	first := hub.last(t)
	if first.change.Seq != 1 || string(first.change.Full) != idleList || first.change.At != clock.UnixMilli() {
		t.Fatalf("%+v", first)
	}

	*clock = clock.Add(time.Second)
	p.Tick(ctx)
	if len(data.requests) != 1 {
		t.Fatalf("read again before it was due: %v", data.requests)
	}

	*clock = clock.Add(4 * time.Second)
	p.Tick(ctx) // due, nothing changed: the pages hear when it was read
	if beat := hub.last(t); beat.change.Seq != 1 || beat.change.Ops != nil || beat.change.Full != nil || beat.change.At != clock.UnixMilli() {
		t.Fatalf("%+v", beat.change)
	}

	data.answers["/api/runs"] = workingList
	*clock = clock.Add(5 * time.Second)
	if wait := p.Tick(ctx); wait != 2*time.Second {
		t.Fatalf("a run works: wait %v", wait)
	}
	change := hub.last(t)
	if change.change.Seq != 2 || len(change.change.Ops) != 4 || change.retained.Seq != 2 || string(change.retained.Full) != workingList {
		t.Fatalf("%+v", change)
	}
}

func TestTheNotificationsSeeEachRunListThatChanged(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	var seen []string
	p.OnList = func(body []byte) { seen = append(seen, string(body)) }
	ctx := context.Background()
	p.Tick(ctx)
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx) // the same list
	data.answers["/api/runs"] = workingList
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if len(seen) != 2 || seen[0] != idleList || seen[1] != workingList {
		t.Fatalf("%q", seen)
	}
}

func TestAnIdleRunIsReadAgainOnlyWhenTheListSaysItChanged(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1, "run:k1": 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList, "/api/runs/k1": `{"key":"k1","counts":{"MERGED":2},"tasks":[]}`}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	p.Tick(ctx)
	if !reflect.DeepEqual(data.requests, []string{"/api/runs", "/api/runs/k1"}) {
		t.Fatal(data.requests)
	}
	for i := 0; i < 3; i++ {
		*clock = clock.Add(5 * time.Second)
		p.Tick(ctx)
	}
	if strings.Count(strings.Join(data.requests, " "), "/api/runs/k1") != 1 {
		t.Fatalf("an unchanged idle run was read again: %v", data.requests)
	}
	data.answers["/api/runs"] = strings.Replace(idleList, `"updated":100`, `"updated":102`, 1)
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if data.requests[len(data.requests)-1] != "/api/runs/k1" {
		t.Fatalf("a changed run was not read: %v", data.requests)
	}
}

func TestAForgeCommandAtWorkIsFollowedAndItsSuddenEndIsSeen(t *testing.T) {
	run := func(counts, work string) string {
		return `{"key":"k1","updated":100,"counts":{` + counts + `}` + work + `}`
	}
	list := func(counts, work string) string { return `{"runs":[` + run(counts, work) + `]}` }
	reviewed, paused := `,"at_work":{"command":"review","at":90}`, `,"at_work":{"command":"run","at":90}`
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1, "run:k1": 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": list(`"MERGED":2`, reviewed), "/api/runs/k1": run(`"MERGED":2`, reviewed)}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	if wait := p.Tick(ctx); wait != 2*time.Second {
		t.Fatalf("a run under review is read every %v", wait)
	}
	// It waits out a usage limit: nothing changes for hours.
	data.answers["/api/runs"], data.answers["/api/runs/k1"] = list(`"INFRA":1`, paused), run(`"INFRA":1`, paused)
	*clock = clock.Add(2 * time.Second)
	if wait := p.Tick(ctx); wait != 5*time.Second {
		t.Fatalf("a run that waits out a pause is read every %v", wait)
	}
	before := strings.Count(strings.Join(data.requests, " "), "/api/runs/k1")
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if n := strings.Count(strings.Join(data.requests, " "), "/api/runs/k1"); n != before {
		t.Fatalf("an unchanged run was read again: %v", data.requests)
	}
	// Its process was killed: no file changed, and nothing works on it any more.
	data.answers["/api/runs"] = list(`"INFRA":1`, "")
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if data.requests[len(data.requests)-1] != "/api/runs/k1" {
		t.Fatalf("a run whose process was killed was not read again: %v", data.requests)
	}
}

func TestAfterACommandEverythingIsReadAtOnceAndOften(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	if wait := p.Tick(ctx); wait != 5*time.Second {
		t.Fatal(wait)
	}
	*clock = clock.Add(time.Second)
	p.Again()
	if wait := p.Tick(ctx); wait != quick || len(data.requests) != 2 {
		t.Fatalf("after a command: the next read in %v, %d requests", wait, len(data.requests))
	}
	*clock = clock.Add(brisk)
	if wait := p.Tick(ctx); wait != 2*time.Second {
		t.Fatalf("%v after a command: the next read in %v", brisk, wait)
	}
	for i := 0; i < 8; i++ {
		*clock = clock.Add(2 * time.Second)
		p.Tick(ctx)
	}
	if wait := p.Tick(ctx); wait <= 2*time.Second {
		t.Fatalf("20 seconds later it still reads every %v", wait)
	}
}

// Whoever starts something and goes to another window is told how it went as soon as whoever stays: a command that is
// over in a second would else be seen only 15 seconds later, or not at all.
func TestAfterACommandAHiddenPageIsReadAsOften(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}, hidden: true}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	if wait := p.Tick(ctx); wait != 15*time.Second {
		t.Fatalf("hidden: wait %v", wait)
	}
	*clock = clock.Add(time.Second)
	p.Again()
	if wait := p.Tick(ctx); wait != quick || len(data.requests) != 2 {
		t.Fatalf("after a command: the next read in %v, %d requests", wait, len(data.requests))
	}
	*clock = clock.Add(brisk)
	if wait := p.Tick(ctx); wait != 2*time.Second {
		t.Fatalf("%v after a command: the next read in %v", brisk, wait)
	}
	*clock = clock.Add(lively)
	if wait := p.Tick(ctx); wait != 15*time.Second {
		t.Fatalf("%v later: wait %v", lively, wait)
	}
}

func TestHiddenPagesSlowItDownAndAGoneRunIsSaid(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{"run:gone": 1}, hidden: true}
	data := &fakeData{answers: map[string]string{}}
	p, _ := newPoller(hub, data)
	p.Tick(context.Background())
	if got := hub.last(t).change; got.Error != "not found" {
		t.Fatalf("%+v", got)
	}
	hub.subs = map[string]int{"run:k1": 1}
	data.answers["/api/runs/k1"] = `{"counts":{"RUNNING":1}}`
	if wait := p.Tick(context.Background()); wait != 15*time.Second {
		t.Fatalf("every page hidden: wait %v", wait)
	}
	if !reflect.DeepEqual(hub.forgotten, []string{"run:gone"}) {
		t.Fatalf("forgot %v", hub.forgotten)
	}
}

func TestFailuresBackOffAndNamesAreChecked(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1, "run:../etc": 1, "terminal:1": 1}}
	data := &fakeData{err: errors.New("connection refused")}
	p, clock := newPoller(hub, data)
	p.Tick(context.Background())
	if !reflect.DeepEqual(data.requests, []string{"/api/runs"}) || len(hub.published) != 0 {
		t.Fatalf("requests %v, published %v", data.requests, hub.published)
	}
	*clock = clock.Add(9 * time.Second)
	p.Tick(context.Background())
	if len(data.requests) != 1 {
		t.Fatal("no backoff after a failure")
	}
	*clock = clock.Add(2 * time.Second)
	p.Tick(context.Background())
	if len(data.requests) != 2 {
		t.Fatal("not read again after the backoff")
	}
}

func TestADataServerThatComesBackIsReadAtOnce(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}, err: ErrDown}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	for i := 0; i < 5; i++ { // down for minutes: the wait after a failure is a minute by now
		p.Tick(ctx)
		*clock = clock.Add(time.Minute)
	}
	p.Tick(ctx)
	*clock = clock.Add(time.Second)
	data.err = nil
	asked := len(data.requests)
	p.Wake() // a page that subscribes meanwhile changes nothing
	p.Tick(ctx)
	if len(data.requests) != asked {
		t.Fatal("no wait after a failure")
	}
	p.Back()
	if p.Tick(ctx); len(data.requests) != asked+1 || string(hub.last(t).change.Full) != idleList {
		t.Fatalf("%d requests, published %v", len(data.requests)-asked, hub.published)
	}
}

func TestAWindowShownAgainDoesNotWaitOutTheIntervalOfAHiddenOne(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}, hidden: true}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	if wait := p.Tick(ctx); wait != 15*time.Second {
		t.Fatalf("hidden: wait %v", wait)
	}
	*clock = clock.Add(6 * time.Second)
	if p.Tick(ctx); len(data.requests) != 1 {
		t.Fatal("read again while hidden")
	}
	hub.hidden = false
	if p.Tick(ctx); len(data.requests) != 2 {
		t.Fatal("a window shown again waits")
	}
}

func TestASlowDataServerGetsARest(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": workingList}}
	p, clock := newPoller(hub, data)
	p.Fetch = func(ctx context.Context, path string) ([]byte, error) {
		*clock = clock.Add(4 * time.Second)
		return data.fetch(ctx, path)
	}
	if wait := p.Tick(context.Background()); wait != 12*time.Second {
		t.Fatalf("after a read of 4 s: wait %v", wait)
	}
}

func TestTheSameAnswerIsNotDecodedAgain(t *testing.T) {
	hub := &fakeHub{subs: map[string]int{RunsTopic: 1}}
	data := &fakeData{answers: map[string]string{"/api/runs": idleList}}
	p, clock := newPoller(hub, data)
	ctx := context.Background()
	p.Tick(ctx)
	decoded := p.topics[RunsTopic].value.(map[string]any)
	decoded["mark"] = true // gone from it if it were decoded again
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if beat := hub.last(t); beat.change.Seq != 1 || beat.change.Ops != nil || beat.change.At != clock.UnixMilli() || string(beat.retained.Full) != idleList {
		t.Fatalf("%+v", beat)
	}
	if p.topics[RunsTopic].value.(map[string]any)["mark"] != true {
		t.Fatal("decoded again")
	}
	// The same list in other bytes: decoded, and nothing to tell but when it was read.
	data.answers["/api/runs"] = strings.Replace(idleList, `{"runs"`, `{ "runs"`, 1)
	delete(decoded, "mark")
	*clock = clock.Add(5 * time.Second)
	p.Tick(ctx)
	if beat := hub.last(t); beat.change.Seq != 1 || beat.change.Ops != nil {
		t.Fatalf("%+v", beat.change)
	}
}

func TestHTTPFetchReadsTheDataServer(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get(dataserver.TokenHeader) != "data-token" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/api/runs" {
			_, _ = w.Write([]byte(`{"runs":[]}`))
			return
		}
		http.NotFound(w, r)
	}))
	defer server.Close()
	address, _ := url.Parse(server.URL)
	port, _ := strconv.Atoi(address.Port())
	up := true
	fetch := HTTPFetch(func() (int, bool) { return port, up }, "data-token")
	if body, err := fetch(context.Background(), "/api/runs"); err != nil || string(body) != `{"runs":[]}` {
		t.Fatalf("%s %v", body, err)
	}
	var status *StatusError
	if _, err := fetch(context.Background(), "/api/runs/x"); !errors.As(err, &status) || status.Code != 404 {
		t.Fatalf("%v", err)
	}
	up = false
	if _, err := fetch(context.Background(), "/api/runs"); err == nil {
		t.Fatal("read from a data server that is down")
	}
}
