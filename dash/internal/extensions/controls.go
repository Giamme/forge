package extensions

import (
	"slices"
	"strings"
)

// Run controls (Contract 5): an extension with "runs": "control" may ask for the forge commands its
// controls list names. The broker checks the ask; the page opens the app's confirm dialog with the
// app's own command of that kind, and the command runner checks it again (AllowControl) before it
// prepares the line. Nothing runs until the user confirms, and read-only mode refuses them all.

// ControlKinds are the command kinds an extension may list: forge's control.* commands and
// handoff.note. Never runs.rm, nor the profile, findings, triage, memory, skills, agents, worktrees,
// disk or config kinds. A test holds the list to internal/command's kinds.
var ControlKinds = []string{
	"control.accept", "control.agent", "control.agents", "control.answer", "control.decide", "control.done",
	"control.drain", "control.extensions", "control.models", "control.pin", "control.resume", "control.retry", "control.set",
	"control.skills", "control.steer", "control.stop", "control.unpin", "handoff.note",
}

// ControlKind says whether an extension may list kind.
func ControlKind(kind string) bool { return slices.Contains(ControlKinds, kind) }

// AllowControl says whether the extension with key may ask for the command kind now: it is on, its
// card was accepted with "runs": "control", and kind is on its controls list. It answers the
// extension's id, for the dialog and the command log.
func (m *Manager) AllowControl(key, kind string) (string, *CallError) {
	e, ok := m.Live(key)
	if !ok {
		return "", callError(KindUnavailable, "the extension is not on")
	}
	if !Granted(e, "control") {
		return "", callError(KindPermission, `runs.control needs "runs": "control" and a controls list, which the extension does not ask for`)
	}
	if !ControlKind(kind) {
		return "", callError(KindPermission, "%q is not a command an extension may ask for", clipText(kind, 64)).
			at("/permissions/controls", "ask for one of "+strings.Join(ControlKinds, ", "))
	}
	if !slices.Contains(e.Manifest.Permissions.Controls, kind) {
		return "", ControlOff(kind)
	}
	return e.ID, nil
}

// control checks a runs.control call, and leaves it to the page, which asks the user.
func (m *Manager) control(e Extension, c Call) (Answer, *CallError) {
	var p struct {
		Kind string `json:"kind"`
	}
	if err := params(c.Params, &p); err != nil {
		return Answer{}, m.refuse(e, c.Method, err, Problem{File: "."})
	}
	if c.ReadOnly {
		return Answer{}, callError(KindPermission, "the app is read-only: no run control runs")
	}
	if _, err := m.AllowControl(e.Key, p.Kind); err != nil {
		return Answer{}, m.refuse(e, c.Method, err, Problem{File: ManifestName, Field: "/permissions/controls", Fix: "list the command in permissions.controls, with \"runs\": \"control\": one of " + strings.Join(ControlKinds, ", ")})
	}
	return Answer{Page: true}, nil
}

// ControlOff is the refusal of a run control the extension does not list; the check says the same of a
// page that asks for one.
func ControlOff(kind string) *CallError {
	return callError(KindPermission, "%s is not on the extension's controls list", kind).
		at("/permissions/controls", "list "+kind+" in permissions.controls, with \"runs\": \"control\"")
}
