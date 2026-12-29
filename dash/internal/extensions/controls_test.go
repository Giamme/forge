package extensions

import (
	"slices"
	"strings"
	"testing"

	commands "github.com/Giamme/forge/dash/internal/command"
)

// controller asks to answer a task and to write a handoff note.
const controller = `{"forge_dash_extension": 1, "id": "controller", "name": "Controller",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"runs": "control", "controls": ["control.answer", "handoff.note"]}}`

func TestTheControlsAreForgesControlKindsAndTheHandoffNote(t *testing.T) {
	var want []string
	for _, kind := range commands.Kinds() {
		if strings.HasPrefix(kind, "control.") || kind == "handoff.note" {
			want = append(want, kind)
		}
	}
	if !slices.Equal(ControlKinds, want) {
		t.Fatalf("ControlKinds %v, the runner's %v", ControlKinds, want)
	}
	for _, never := range []string{"runs.rm", "profile.use", "profile.create", "findings.fix", "memory.forget", "skills.remove", "agents.remove", "harness.update", "run.start", "extension.act"} {
		if ControlKind(never) {
			t.Errorf("%s is a control", never)
		}
	}
}

func TestARunControlOnTheListIsLeftToTheConfirmDialog(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("controller", controller, "index.html")
	for _, kind := range []string{"control.answer", "handoff.note"} {
		answer, err := l.call(e.Key, "runs.control", `{"kind": "`+kind+`", "run": "r1"}`)
		if err != nil || !answer.Page {
			t.Errorf("%s: %+v %v", kind, answer, err)
		}
		if id, err := l.m.AllowControl(e.Key, kind); err != nil || id != "controller" {
			t.Errorf("AllowControl %s: %q %v", kind, id, err)
		}
	}
	// Off its list, off the set, or read-only: refused, and the first two listed for its author.
	for _, kind := range []string{"control.stop", "runs.rm"} {
		if _, err := l.call(e.Key, "runs.control", `{"kind": "`+kind+`", "run": "r1"}`); err == nil || err.Kind != KindPermission {
			t.Errorf("%s: %v", kind, err)
		}
		if _, err := l.m.AllowControl(e.Key, kind); err == nil {
			t.Errorf("AllowControl %s", kind)
		}
	}
	readOnly := Call{Key: e.Key, Method: "runs.control", Params: []byte(`{"kind": "control.answer"}`), ReadOnly: true}
	if _, err := l.m.Call(readOnly); err == nil || err.Kind != KindPermission || !strings.Contains(err.Message, "read-only") {
		t.Errorf("read-only: %v", err)
	}
	runtime := l.one(e.Key, "").Runtime
	if len(runtime) != 2 || runtime[0].Field != "/permissions/controls" || !strings.Contains(runtime[0].Problem, "runs.rm") || !strings.Contains(runtime[1].Problem, "control.stop") {
		t.Errorf("runtime %+v", runtime)
	}
}

func TestRunControlsNeedRunsControl(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("plain", plain, "index.html")
	if _, err := l.call(e.Key, "runs.control", `{"kind": "control.answer"}`); err == nil || err.Kind != KindPermission {
		t.Errorf("runs.control without the permission: %v", err)
	}
	if _, err := l.m.AllowControl(e.Key, "control.answer"); err == nil || err.Kind != KindPermission {
		t.Errorf("AllowControl: %v", err)
	}
	if _, err := l.m.AllowControl("user:nobody", "control.answer"); err == nil || err.Kind != KindUnavailable {
		t.Errorf("an extension that is not there: %v", err)
	}
}

func TestTheControlsAreInTheDigest(t *testing.T) {
	l := newLab(t, nil)
	e := l.on("controller", controller, "index.html")
	writeExtension(t, l.m.Folder()+"/controller", strings.Replace(controller, `"handoff.note"`, `"control.stop"`, 1), "index.html")
	again := l.one(e.Key, "")
	if again.Digest == e.Digest || again.State != StateChanged {
		t.Errorf("a new control: digest %s -> %s, state %s", e.Digest, again.Digest, again.State)
	}
}
