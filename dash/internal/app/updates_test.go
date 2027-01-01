package app

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"github.com/Giamme/forge/dash/internal/forgefind"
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

func TestAnUpdateIsSettledOnceItIsHereOrSkipped(t *testing.T) {
	report := harness.Report{Newest: map[string]harness.Newest{
		"codex":         {Version: "0.180.0", State: harness.Current},
		"claude":        {Version: "2.2.0", State: harness.UpdateReady},
		"opencode":      {Version: "1.20.0", State: harness.UpdateReady},
		"grok":          {State: harness.Offline},
		harness.ForgeID: {Version: "0.25", State: harness.UpdateReady}, // for as long as the app does not go with it, too
	}}
	skipped := map[string]string{"harness.skip.claude": "2.2.0", "harness.skip.opencode": "1.19.0", "harness.skip.grok": "0.4.0"}
	settled := func() []string {
		got := settledUpdates(report, func(key string) string { return skipped[key] })
		slices.Sort(got)
		return got
	}
	if got, want := settled(), []string{"claude", "codex"}; !slices.Equal(got, want) {
		t.Errorf("settled %v, want %v", got, want)
	}
	skipped["harness.skip.forge"] = "0.25"
	if got, want := settled(), []string{"claude", "codex", "forge"}; !slices.Equal(got, want) {
		t.Errorf("with Forge's skipped: %v, want %v", got, want)
	}
}

func TestTheStatusSaysTheForgeOfNow(t *testing.T) {
	root := t.TempDir()
	stands := func(version string) {
		if err := os.WriteFile(filepath.Join(root, "VERSION"), []byte(version+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	stands("0.25")
	found := forgefind.Result{State: forgefind.Found, Root: root, Version: "0.24", Source: forgefind.FromLauncher}
	want := found
	want.Version = "0.25"
	if got := asItStands(found); !reflect.DeepEqual(got, want) {
		t.Errorf("after an update: %+v, want %+v", got, want)
	}
	old := forgefind.Result{State: forgefind.TooOld, Root: root, Version: "0.23"} // the app does without it until it starts again
	if got := asItStands(old); !reflect.DeepEqual(got, old) {
		t.Errorf("one that the app cannot use: %+v, want %+v", got, old)
	}
	if err := os.Remove(filepath.Join(root, "VERSION")); err != nil {
		t.Fatal(err)
	}
	if got := asItStands(found); !reflect.DeepEqual(got, found) {
		t.Errorf("while npm has it in its hands: %+v, want %+v", got, found)
	}
}

func TestTheUpdateFetchesTheAppFromWhereSomebodyHasIt(t *testing.T) {
	env := map[string]string{}
	get := func(name string) string { return env[name] }
	if got := ownReleases(get); got != nil {
		t.Errorf("with none named: %q", got)
	}
	env["FORGE_DASH_RELEASES"] = "/srv/forge"
	if got, want := told("/opt/forge-dash", get), []string{"FORGE_DASH_RELEASES=/srv/forge", "FORGE_DASH_BIN=/opt/forge-dash"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("forge's commands are told %q, want %q", got, want)
	}
	if got, want := ownReleases(get), []string{"FORGE_DASH_RELEASES=/srv/forge"}; !reflect.DeepEqual(got, want) {
		t.Errorf("%q, want %q", got, want)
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
