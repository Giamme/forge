package app

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/Giamme/forge/dash/internal/harness"
	"github.com/Giamme/forge/dash/internal/notify"
)

func TestTheBellTellsOfANewerForge(t *testing.T) {
	report := func(app, newest, state string) harness.Report {
		return harness.Report{Self: harness.Self{Version: "0.25", App: app}, Newest: map[string]harness.Newest{harness.ForgeID: {Version: newest, State: state}}}
	}
	cases := []struct {
		name    string
		report  harness.Report
		skipped string
		want    []notify.Update
	}{
		{"a newer one", report("0.25", "0.26", harness.UpdateReady), "", []notify.Update{{Harness: "forge", Name: "Forge", Version: "0.26", Installed: "0.25"}}},
		{"the one that is here", report("0.25", "0.25", harness.Current), "", nil},
		{"one that the person skipped", report("0.25", "0.26", harness.UpdateReady), "0.26", nil},
		{"one that only the app does not have", report("0.24", "0.25", harness.UpdateReady), "",
			[]notify.Update{{Harness: "forge", Name: "The app of forge", Version: "0.25", Installed: "0.24"}}},
	}
	for _, tc := range cases {
		got := readyUpdates(tc.report, func(key string) string {
			if key == "harness.skip.forge" {
				return tc.skipped
			}
			return ""
		})
		if !reflect.DeepEqual(got, tc.want) {
			t.Errorf("%s: told %+v, want %+v", tc.name, got, tc.want)
		}
	}
}

func TestForgesUpdateCheckIsOffWhereForgeSaysSo(t *testing.T) {
	setup := filepath.Join(t.TempDir(), "setup.json")
	cases := []struct {
		name, setup string
		env         map[string]string
		want        bool
	}{
		{"nothing said", "", nil, false},
		{"by the environment", "", map[string]string{"FORGE_UPDATE_CHECK": " Off "}, true},
		{"on, by the environment", "", map[string]string{"FORGE_UPDATE_CHECK": "on"}, false},
		{"on a CI machine", "", map[string]string{"CI": "true"}, true},
		{"where CI is false", "", map[string]string{"CI": "false"}, false},
		{"by forge setup", `{"version": 1, "prefs": {"update_check": "off"}}`, nil, true},
		{"on, by forge setup", `{"version": 1, "prefs": {"update_check": "on"}}`, nil, false},
		{"by a file that is broken", `{"prefs": `, nil, false},
	}
	for _, tc := range cases {
		_ = os.Remove(setup)
		if tc.setup != "" {
			if err := os.WriteFile(setup, []byte(tc.setup), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		got := updateCheckOff(func(name string) string { return tc.env[name] }, func() (string, error) { return setup, nil })
		if got != tc.want {
			t.Errorf("%s: off is %v, want %v", tc.name, got, tc.want)
		}
	}
	if updateCheckOff(func(string) string { return "" }, func() (string, error) { return "", errors.New("no home") }) {
		t.Error("off without a home folder")
	}
}

func TestWhatAnUpdateOfForgeWaitsFor(t *testing.T) {
	for _, tc := range []struct {
		plans, chats int
		want         []string
	}{
		{0, 0, nil},
		{1, 0, []string{"a plan in the making"}},
		{2, 1, []string{"2 plans in the making", "an answer in a chat"}},
		{0, 3, []string{"3 answers in chats"}},
	} {
		if got := atWork(tc.plans, tc.chats); !reflect.DeepEqual(got, tc.want) {
			t.Errorf("%d plans and %d chats: %q, want %q", tc.plans, tc.chats, got, tc.want)
		}
	}
}
