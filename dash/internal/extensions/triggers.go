package extensions

// Triggers (Contract 5, #389): an extension declares in its manifest's `on` what to do when a run
// event happens, and the app fires it with no frame open. An action that reads runs at once. One that
// changes something does not run: the bell offers it, and the user's click opens the confirm dialog
// with its exact line, unless the user let that trigger run without asking in that project. Forge's
// runs never wait on a trigger, and nothing here changes a run's outcome.
//
// The limits: an event older than TriggerMaxAge fires nothing (listed as missed); a trigger fires once
// per event; an extension fires TriggerPerHour times an hour at most; read-only mode offers and runs no
// change. The app logs each firing in the command log, with its event.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/paths"
)

const (
	// TriggerMaxAge is how old an event may be and still fire: older, it is missed.
	TriggerMaxAge = 10 * time.Minute
	// TriggerPerHour is how many times an extension's triggers fire in an hour at most.
	TriggerPerHour = 10
	// firedKept is how many firings the app keeps per extension, for its panel.
	firedKept = 20
)

// EventFields are the fields each run event carries (internal/notify), which `when` and {event.<name>}
// may name.
var EventFields = map[string][]string{
	"plan.ready":       {"run", "project", "goal", "tasks"},
	"task.status":      {"run", "project", "task", "status", "before"},
	"task.needs_you":   {"run", "project", "task", "which"},
	"task.failed":      {"run", "project", "task", "status"},
	"run.verification": {"run", "project", "goal"},
	"run.review":       {"run", "project", "verdict"},
	"run.ended":        {"run", "project", "goal", "outcome", "branch", "base"},
}

// eventField is {event.<name>} in a trigger's field.
var eventField = regexp.MustCompile(`\{event\.([a-z][a-z0-9_]*)\}`)

// RunEvent is a run event as internal/notify numbers it.
type RunEvent struct {
	Seq  int64          `json:"seq"`
	Name string         `json:"event"`
	At   int64          `json:"at"` // epoch milliseconds
	Data map[string]any `json:"data"`
}

// Outcomes of a firing, as the Extensions panel lists them.
const (
	FiredRan      = "ran"       // a read ran, or a change the user let run without asking
	FiredOffered  = "offered"   // a change was offered in the bell (the user may have run it from there since)
	FiredMissed   = "missed"    // the event was older than TriggerMaxAge
	FiredLimited  = "limited"   // the extension had fired TriggerPerHour times in the hour
	FiredReadOnly = "read-only" // a change, in read-only mode: neither offered nor run
	FiredRefused  = "refused"   // the action did not prepare: its fields, its program
	FiredFailed   = "failed"    // it ran and failed
)

// FiredRecord is one firing of an extension's trigger, newest first in Extension.Fired.
type FiredRecord struct {
	At      int64  `json:"at"` // when it fired, epoch milliseconds
	Event   string `json:"event"`
	Seq     int64  `json:"seq"`
	Trigger int    `json:"trigger"` // its index in `on`
	Title   string `json:"title"`
	Outcome string `json:"outcome"`
	Line    string `json:"line,omitempty"`
	Detail  string `json:"detail,omitempty"`
}

// TriggerInfo is a trigger as the Extensions panel shows it: what it hears, what it runs, and whether
// the user lets it run without asking in the project the list is for.
type TriggerInfo struct {
	Index   int               `json:"index"`
	Event   string            `json:"event"`
	When    map[string]string `json:"when,omitempty"`
	Title   string            `json:"title"`
	Act     string            `json:"act"`
	Line    string            `json:"line"` // the action's command line, with its {fields}
	Changes bool              `json:"changes"`
	Auto    bool              `json:"auto,omitempty"`
}

// Firing is one trigger an event fired, made ready: Act holds what runs.
type Firing struct {
	Key     string // the extension's key
	ID      string
	Name    string
	Index   int
	Title   string
	Event   RunEvent
	Project string
	Act     Act
	Params  json.RawMessage // {name, fields}, as act and the command runner take them
	Auto    bool            // a change the user lets run without asking
}

// Label names the event that fired, for the command log: "run.ended #12".
func (f Firing) Label() string { return fmt.Sprintf("%s #%d", f.Event.Name, f.Event.Seq) }

// eventText is an event field as a trigger reads it.
func eventText(v any) string {
	switch v := v.(type) {
	case nil:
		return ""
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case int:
		return strconv.Itoa(v)
	case int64:
		return strconv.FormatInt(v, 10)
	case bool:
		return strconv.FormatBool(v)
	}
	data, _ := json.Marshal(v)
	return string(data)
}

// autoKey names a trigger's "without asking" switch in a project.
func autoKey(index int, project string) string {
	if root, ok := paths.Project(project); ok {
		project = root
	}
	return strconv.Itoa(index) + "\x00" + project
}

// triggerLine is what the switch holds: a hash of the trigger and its action, so that a changed line
// turns the switch off.
func triggerLine(m *Manifest, index int) string {
	t := m.On[index]
	data, _ := json.Marshal(map[string]any{"trigger": t, "action": m.Actions[t.Act]})
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// triggersOf is the extension's triggers for the panel, with their switch in project. Called with mu held.
func (m *Manager) triggersOf(e Extension, project string) []TriggerInfo {
	if e.Manifest == nil || len(e.Manifest.On) == 0 {
		return nil
	}
	r := m.consent[e.Key]
	var out []TriggerInfo
	for i, t := range e.Manifest.On {
		a := e.Manifest.Actions[t.Act]
		info := TriggerInfo{Index: i, Event: t.Event, When: t.When, Title: t.Title, Act: t.Act, Line: strings.Join(a.Run, " "), Changes: a.Changes}
		info.Auto = info.Changes && r.Auto[autoKey(i, project)] == triggerLine(e.Manifest, i)
		out = append(out, info)
	}
	return out
}

// SetAuto turns a trigger's "without asking" switch on or off in project, for the trigger as it is
// now: a change of its line turns it off. Only the user sets it, from the Extensions panel.
func (m *Manager) SetAuto(key, project string, index int, on bool) (Extension, error) {
	m.mu.Lock()
	e, err := m.setAuto(key, project, index, on)
	m.mu.Unlock()
	if err == nil {
		m.publish()
	}
	return e, err
}

func (m *Manager) setAuto(key, project string, index int, on bool) (Extension, error) {
	e, ok := m.find(key, project)
	if !ok {
		return Extension{}, ErrNotFound
	}
	if e.State != StateOn || e.Manifest == nil || index < 0 || index >= len(e.Manifest.On) {
		return e, ErrNotOn
	}
	if !e.Manifest.Actions[e.Manifest.On[index].Act].Changes {
		return e, ErrNotOn
	}
	r := m.consent[key]
	auto := map[string]string{}
	for k, v := range r.Auto {
		auto[k] = v
	}
	if on {
		auto[autoKey(index, project)] = triggerLine(e.Manifest, index)
	} else {
		delete(auto, autoKey(index, project))
	}
	r.Auto = auto
	if err := m.save(key, &r); err != nil {
		return e, err
	}
	e, _ = m.find(key, project)
	return e, nil
}

// Fire finds the triggers ev fires, at now: each made ready to run, or recorded as missed, limited or
// refused. The caller runs them (RunFiring) and records what happened (Record).
func (m *Manager) Fire(ev RunEvent, now time.Time) []Firing {
	project, _ := ev.Data["project"].(string)
	m.mu.Lock()
	list := m.scan(project)
	m.mu.Unlock()
	var out []Firing
	for _, e := range list {
		if !e.On() || e.Manifest == nil || !Granted(e, "runs") {
			continue
		}
		for i, t := range e.Manifest.On {
			if t.Event != ev.Name || !matches(t.When, ev.Data) {
				continue
			}
			if !m.once(e.Key, i, ev.Seq, now) {
				continue
			}
			record := FiredRecord{At: now.UnixMilli(), Event: ev.Name, Seq: ev.Seq, Trigger: i, Title: t.Title}
			if now.Sub(time.UnixMilli(ev.At)) > TriggerMaxAge {
				record.Outcome = FiredMissed
				record.Detail = fmt.Sprintf("the event was %s old: a trigger fires for events of the last %d minutes", now.Sub(time.UnixMilli(ev.At)).Round(time.Second), int(TriggerMaxAge/time.Minute))
				m.Record(e.Key, record)
				continue
			}
			if !m.within(e.Key, now) {
				record.Outcome = FiredLimited
				record.Detail = fmt.Sprintf("it had fired %d times in the hour", TriggerPerHour)
				m.Record(e.Key, record)
				continue
			}
			fields := map[string]string{}
			for name, value := range t.Fields {
				fields[name] = eventField.ReplaceAllStringFunc(value, func(ref string) string {
					return eventText(ev.Data[eventField.FindStringSubmatch(ref)[1]])
				})
			}
			params, _ := json.Marshal(map[string]any{"name": t.Act, "fields": fields})
			act, err := m.PrepareAct(e.Key, project, params)
			if err != nil {
				record.Outcome, record.Detail = FiredRefused, err.Message
				m.Record(e.Key, record)
				continue
			}
			m.mu.Lock()
			auto := act.Changes && m.consent[e.Key].Auto[autoKey(i, project)] == triggerLine(e.Manifest, i)
			m.mu.Unlock()
			out = append(out, Firing{Key: e.Key, ID: e.ID, Name: e.Name, Index: i, Title: t.Title, Event: ev, Project: project,
				Act: act, Params: params, Auto: auto})
		}
	}
	return out
}

// RunRead runs a firing whose action reads; ctx ends it early.
func (m *Manager) RunRead(ctx context.Context, f Firing) (ActResult, *CallError) {
	return m.read(ctx, f.Act)
}

// matches says whether the event's data has each value when names.
func matches(when map[string]string, data map[string]any) bool {
	for name, want := range when {
		if eventText(data[name]) != want {
			return false
		}
	}
	return true
}

// once says whether the trigger has not fired for the event yet, and notes that it has now.
func (m *Manager) once(key string, index int, seq int64, now time.Time) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.firedOnce == nil {
		m.firedOnce = map[string]time.Time{}
	}
	for k, at := range m.firedOnce {
		if now.Sub(at) > 2*time.Hour {
			delete(m.firedOnce, k)
		}
	}
	id := fmt.Sprintf("%s\x00%d\x00%d", key, index, seq)
	if _, done := m.firedOnce[id]; done {
		return false
	}
	m.firedOnce[id] = now
	return true
}

// within says whether the extension may fire once more this hour, and counts it.
func (m *Manager) within(key string, now time.Time) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.firedHour == nil {
		m.firedHour = map[string][]time.Time{}
	}
	recent := slices.DeleteFunc(m.firedHour[key], func(at time.Time) bool { return now.Sub(at) >= time.Hour })
	if len(recent) >= TriggerPerHour {
		m.firedHour[key] = recent
		return false
	}
	m.firedHour[key] = append(recent, now)
	return true
}

// Record keeps what a firing did, for the extension's panel.
func (m *Manager) Record(key string, r FiredRecord) {
	m.mu.Lock()
	if m.fired == nil {
		m.fired = map[string][]FiredRecord{}
	}
	list := append([]FiredRecord{r}, m.fired[key]...)
	if len(list) > firedKept {
		list = list[:firedKept]
	}
	m.fired[key] = list
	m.mu.Unlock()
	m.publish()
}

// firedOf is the extension's firings, newest first. Called with mu held.
func (m *Manager) firedOf(key string) []FiredRecord {
	return slices.Clone(m.fired[key])
}

// triggerProblems checks a manifest's triggers against the events and the actions: an event field
// `when` or a field names must be one the event carries, every field of the action is given, and a
// field with no {event.<name>} holds a value the action's pattern takes.
func triggerProblems(m *Manifest, add func(field, problem, fix string)) {
	for i, t := range m.On {
		at := pointer("/on", i)
		carried := EventFields[t.Event]
		for _, name := range sortedKeys(t.When) {
			if !slices.Contains(carried, name) {
				add(pointer(at+"/when", name), fmt.Sprintf("%s carries no field %q", t.Event, name), "name one of "+strings.Join(carried, ", "))
			}
		}
		action, ok := m.Actions[t.Act]
		if !ok {
			continue
		}
		for _, name := range sortedKeys(t.Fields) {
			value := t.Fields[name]
			for _, ref := range eventField.FindAllStringSubmatch(value, -1) {
				if !slices.Contains(carried, ref[1]) {
					add(pointer(at+"/fields", name), fmt.Sprintf("%s carries no field %q", t.Event, ref[1]), "name one of "+strings.Join(carried, ", "))
				}
			}
			f, declared := action.Fields[name]
			if !declared || eventField.MatchString(value) || name == action.Stdin {
				continue
			}
			pattern := f.Pattern
			if pattern == "" {
				pattern = DefaultFieldPattern
			}
			if !fieldPattern(pattern).MatchString(value) {
				add(pointer(at+"/fields", name), fmt.Sprintf("%q does not match the field's pattern %s", value, pattern), "give a value the action takes")
			}
		}
		for _, name := range sortedKeys(action.Fields) {
			if _, given := t.Fields[name]; !given {
				add(at+"/fields", fmt.Sprintf("the action %q needs the field %q", t.Act, name), fmt.Sprintf(`give it, as a value or as {event.<name>}: %s carries %s`, t.Event, strings.Join(carried, ", ")))
			}
		}
	}
}
