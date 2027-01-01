package app

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"github.com/Giamme/forge/dash/internal/forgefind"
)

// ownReleases is another place that somebody has the app's releases in (scripts/forge-dash-install.py), for the update that fetches
// the next one.
func ownReleases(env func(string) string) []string {
	if place := env("FORGE_DASH_RELEASES"); place != "" {
		return []string{"FORGE_DASH_RELEASES=" + place}
	}
	return nil
}

// told is what forge's commands hear of this app: where its program is, for a run asks it which extensions are on and its
// agents use their tools (scripts/forge_extensions.py), and forge looks for an app in the places it puts one itself.
func told(program string, env func(string) string) []string {
	out := ownReleases(env)
	if program != "" {
		out = append(out, "FORGE_DASH_BIN="+program)
	}
	return out
}

// updateCheckOff says whether the person wants no daily look for a newer forge, by what forge itself goes by
// (scripts/forge-version.py): FORGE_UPDATE_CHECK, a CI machine, and the answer to `forge setup`.
func updateCheckOff(env func(string) string, setupFile func() (string, error)) bool {
	off := func(value string) bool {
		switch strings.ToLower(strings.TrimSpace(value)) {
		case "off", "0", "false", "no":
			return true
		}
		return false
	}
	if off(env("FORGE_UPDATE_CHECK")) {
		return true
	}
	if ci := env("CI"); strings.TrimSpace(ci) != "" && !off(ci) {
		return true
	}
	path, err := setupFile()
	if err != nil {
		return false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return false
	}
	var setup struct {
		Prefs struct {
			UpdateCheck string `json:"update_check"`
		} `json:"prefs"`
	}
	return json.Unmarshal(data, &setup) == nil && setup.Prefs.UpdateCheck == "off"
}

// asItStands is the forge that was found, with the version that it has now. An update changes it while the app runs, and forge's
// data server starts again by that.
func asItStands(found forgefind.Result) forgefind.Result {
	if found.State != forgefind.Found {
		return found
	}
	if version, err := forgefind.ReadVersion(found.Root); err == nil {
		found.Version = version
	}
	return found
}

// atWork names what the app has forge do now besides its runs. An update of forge waits for it.
func atWork(plans, chats int) []string {
	var names []string
	add := func(n int, one, more string) {
		switch {
		case n == 1:
			names = append(names, one)
		case n > 1:
			names = append(names, fmt.Sprintf(more, n))
		}
	}
	add(plans, "a plan in the making", "%d plans in the making")
	add(chats, "an answer in a chat", "%d answers in chats")
	return names
}
