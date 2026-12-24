package app

// The extensions' triggers (Contract 5, X31): a run event fires the triggers of the extensions that
// are on for its project, with no page open. A read runs at once and is logged; a change waits in the
// bell for the user, unless the user let that trigger run it without asking (a switch only the panel
// turns on). Read-only mode runs no change and offers none.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/notify"
)

// triggerQueue is how many batches of run events wait for the triggers; past it a batch is dropped
// (and said in the log): events come a few at a time, at most every poll.
const triggerQueue = 64

// triggers runs what the run events' triggers ask for, one batch after the other.
type triggers struct {
	m        *extensions.Manager
	commands func() *command.Runner // nil until the runner is made
	log      func() *command.Log
	notes    func() *notify.Center
	readOnly func() bool
	recent   func() // sends the command log's newest entries
	logger   *log.Logger
	queue    chan []notify.Event
}

func newTriggers(t triggers) *triggers {
	t.queue = make(chan []notify.Event, triggerQueue)
	return &t
}

// events takes the run events the notifications just numbered (notify's PublishEvents change). It
// never blocks: notify calls it with its lock held.
func (t *triggers) events(change any) {
	batch, ok := change.(notify.Events)
	if !ok || len(batch.Events) == 0 {
		return
	}
	select {
	case t.queue <- batch.Events:
	default:
		t.logger.Printf("extensions: %d run events came while the triggers were busy; their triggers did not fire", len(batch.Events))
	}
}

// run fires the triggers of each batch until ctx ends.
func (t *triggers) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case events := <-t.queue:
			for _, ev := range events {
				t.fire(ctx, extensions.RunEvent{Seq: ev.Seq, Name: ev.Name, At: ev.At, Data: ev.Data}, time.Now())
			}
		}
	}
}

// fire runs one event's triggers.
func (t *triggers) fire(ctx context.Context, ev extensions.RunEvent, now time.Time) {
	for _, f := range t.m.Fire(ev, now) {
		record := extensions.FiredRecord{At: now.UnixMilli(), Event: ev.Name, Seq: ev.Seq, Trigger: f.Index, Title: f.Title,
			Line: command.Line(f.Act.Shown)}
		switch {
		case !f.Act.Changes:
			t.read(ctx, f, &record)
		case t.readOnly():
			record.Outcome = extensions.FiredReadOnly
			record.Detail = "the app is read-only: it neither runs nor offers a change"
		case f.Auto:
			t.change(ctx, f, &record)
		default:
			t.offer(f, &record)
		}
		t.m.Record(f.Key, record)
	}
}

// read runs a trigger's read at once and logs it as the app's other commands are.
func (t *triggers) read(ctx context.Context, f extensions.Firing, record *extensions.FiredRecord) {
	started := time.Now()
	result, err := t.m.RunRead(ctx, f)
	entry := command.Entry{At: started.UnixMilli(), ID: triggerID(), Kind: command.ExtensionKind, Line: record.Line,
		Millis: time.Since(started).Milliseconds(), Extension: f.ID, Trigger: f.Label()}
	switch {
	case err != nil:
		record.Outcome, record.Detail = extensions.FiredFailed, err.Message
		entry.State = command.Failed
	case result.Code != 0:
		record.Outcome, record.Detail = extensions.FiredFailed, fmt.Sprintf("exit %d", result.Code)
		entry.State, entry.Exit = command.Failed, &result.Code
	default:
		record.Outcome = extensions.FiredRan
		entry.State, entry.Exit = command.Done, &result.Code
	}
	if l := t.log(); l != nil {
		l.Add(entry)
		t.recent()
	}
}

// change runs a change the user let this trigger run without asking: the command runner prepares it as
// the dialog's would be, and starts it at once. The command log keeps it with its event.
func (t *triggers) change(ctx context.Context, f extensions.Firing, record *extensions.FiredRecord) {
	runner := t.commands()
	if runner == nil {
		record.Outcome, record.Detail = extensions.FiredRefused, "the app's commands are not ready yet"
		return
	}
	body, _ := json.Marshal(t.request(f))
	state, err := runner.Prepare(ctx, body)
	if err == nil {
		state, err = runner.Start(state.ID)
	}
	if err != nil {
		record.Outcome, record.Detail = extensions.FiredRefused, err.Error()
		return
	}
	record.Outcome, record.Detail = extensions.FiredRan, "without asking, as you chose; the command log has its result"
}

// offer puts a change in the bell, once per trigger and event: its note opens the confirm dialog.
func (t *triggers) offer(f extensions.Firing, record *extensions.FiredRecord) {
	center := t.notes()
	if center == nil {
		record.Outcome, record.Detail = extensions.FiredRefused, "the notifications are not open yet"
		return
	}
	req := t.request(f)
	center.ExtensionOffer(f.ID, f.Name, fmt.Sprintf("trigger:%d:%d:%s", f.Index, f.Event.Seq, f.Project), f.Title, notify.Offer{
		Key: f.Key, Project: f.Project, Action: f.Act.Name, Fields: req.Fields, Line: record.Line, Trigger: f.Label(),
	})
	record.Outcome = extensions.FiredOffered
}

type actRequest struct {
	Kind      string         `json:"kind"`
	Extension string         `json:"extension"`
	Project   string         `json:"project"`
	Action    string         `json:"action"`
	Fields    map[string]any `json:"fields"`
	Trigger   string         `json:"trigger"`
}

// request is the command runner's request for a firing's action (kind extension.act).
func (t *triggers) request(f extensions.Firing) actRequest {
	var params struct {
		Fields map[string]any `json:"fields"`
	}
	_ = json.Unmarshal(f.Params, &params)
	if params.Fields == nil {
		params.Fields = map[string]any{}
	}
	return actRequest{Kind: command.ExtensionKind, Extension: f.Key, Project: f.Project, Action: f.Act.Name,
		Fields: params.Fields, Trigger: f.Label()}
}

// triggerID is a logged read's id, as the runner's commands have one.
func triggerID() string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return hex.EncodeToString(b[:])
}
