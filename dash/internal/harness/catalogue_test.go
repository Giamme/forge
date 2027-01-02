package harness

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"unicode"
)

func TestTheCatalogueHoldsForgesSixHarnessesEachInstallableEverywhere(t *testing.T) {
	cat := catalogue(t)
	if len(cat.Harnesses) != len(IDs) {
		t.Fatalf("%d harnesses, want %d", len(cat.Harnesses), len(IDs))
	}
	for i, h := range cat.Harnesses {
		if h.ID != IDs[i] {
			t.Errorf("harness %d is %s, want %s", i, h.ID, IDs[i])
		}
		for _, goos := range []string{"darwin", "linux", "windows"} {
			if len(h.ChannelsFor(goos)) == 0 {
				t.Errorf("%s has no way to be installed on %s", h.ID, goos)
			}
		}
	}
	if entry, ok := cat.Entry("antigravity"); !ok || entry.Binary != "agy" {
		t.Errorf("antigravity's binary: %+v", entry)
	}
	if _, ok := cat.Entry("cursor"); ok {
		t.Error("a harness forge does not know is in the catalogue")
	}
}

// mutate is the built-in catalogue with one change, for the checks below.
func mutate(t *testing.T, change func(c map[string]any)) []byte {
	t.Helper()
	var c map[string]any
	if err := json.Unmarshal(catalogueJSON, &c); err != nil {
		t.Fatal(err)
	}
	change(c)
	data, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func harnessAt(c map[string]any, i int) map[string]any {
	return c["harnesses"].([]any)[i].(map[string]any)
}

func channelAt(c map[string]any, harness, channel int) map[string]any {
	return harnessAt(c, harness)["channels"].([]any)[channel].(map[string]any)
}

func TestTheCatalogueRefusesWhatItCannotStandBehind(t *testing.T) {
	cases := []struct {
		name   string
		change func(c map[string]any)
		want   string
	}{
		{"a field the app does not know", func(c map[string]any) { c["rating"] = 5 }, "unknown field"},
		{"no date", func(c map[string]any) { c["checked"] = "" }, "checked is empty"},
		{"another order than forge's", func(c map[string]any) {
			list := c["harnesses"].([]any)
			list[0], list[1] = list[1], list[0]
		}, `harness 1 is "claude", forge's is "codex"`},
		{"a harness missing", func(c map[string]any) {
			c["harnesses"] = c["harnesses"].([]any)[:5]
		}, "it lists 5 harnesses, forge has 11"},
		{"a claim with no source", func(c map[string]any) {
			harnessAt(c, 0)["pitch"].(map[string]any)["source"] = ""
		}, "codex: pitch: source"},
		{"a claim read off a plain http page", func(c map[string]any) {
			harnessAt(c, 1)["licence"].(map[string]any)["source"] = "http://example.com/licence"
		}, "is not an https link"},
		{"an empty claim", func(c map[string]any) {
			harnessAt(c, 2)["maker"].(map[string]any)["text"] = ""
		}, "openclaude: maker is empty"},
		{"words for a session and no page that says them", func(c map[string]any) {
			harnessAt(c, 0)["resume"].(map[string]any)["source"] = ""
		}, "codex: resume: source"},
		{"an offer the side-by-side table cannot show", func(c map[string]any) {
			harnessAt(c, 0)["offers"].(map[string]any)["fast_tier"].(map[string]any)["value"] = "maybe"
		}, `fast_tier is "maybe"`},
		{"an unknown skill rule", func(c map[string]any) {
			harnessAt(c, 3)["skill"].(map[string]any)["how"] = "magic"
		}, "skill needs how"},
		{"npm with a command of its own", func(c map[string]any) {
			channelAt(c, 0, 2)["install"] = map[string]any{"sh": "npm i -g @openai/codex"}
		}, "npm names packages"},
		{"a moved package first", func(c map[string]any) {
			packages := channelAt(c, 2, 0)["packages"].([]any)
			packages[0], packages[1] = packages[1], packages[0]
		}, "the first package is the one installed"},
		{"a package name npm would refuse", func(c map[string]any) {
			channelAt(c, 2, 0)["packages"].([]any)[0].(map[string]any)["name"] = "Open Claude"
		}, "is not an npm package name"},
		{"a command in two forms", func(c map[string]any) {
			channelAt(c, 0, 0)["update"] = map[string]any{"self": []any{"update"}, "sh": "codex update"}
		}, "exactly one of argv, sh, self, copy and by_hand"},
		{"an install that runs the harness itself", func(c map[string]any) {
			channelAt(c, 0, 0)["install"] = map[string]any{"self": []any{"install"}}
		}, "self runs the harness"},
		{"an install by hand", func(c map[string]any) {
			channelAt(c, 4, 0)["install"] = map[string]any{"by_hand": "ask someone"}
		}, "an install needs a command"},
		{"a GitHub check with no repository", func(c map[string]any) {
			channelAt(c, 0, 0)["check"] = map[string]any{"kind": "github"}
		}, "a github check needs repo owner/name"},
		{"a check the app cannot read", func(c map[string]any) {
			channelAt(c, 0, 0)["check"] = map[string]any{"kind": "rss"}
		}, "check kind must be one of"},
		{"one channel twice on a system", func(c map[string]any) {
			h := harnessAt(c, 0)
			h["channels"] = append(h["channels"].([]any), channelAt(c, 0, 2))
		}, "twice on"},
		{"a system the app does not run on", func(c map[string]any) {
			channelAt(c, 1, 2)["platforms"] = []any{"beos"}
		}, `unknown platform "beos"`},
		{"an installer whose installs cannot be told", func(c map[string]any) {
			delete(channelAt(c, 1, 0), "detect")
		}, "says nothing to tell its installs from others"},
		{"a brew channel with no cask or formula", func(c map[string]any) {
			channelAt(c, 0, 3)["brew"] = map[string]any{"kind": "bottle", "name": "codex"}
		}, "brew names a cask or a formula"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ParseCatalogue(mutate(t, tc.change))
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want one that says %q", err, tc.want)
			}
		})
	}
}

var forgePage = regexp.MustCompile(`https://github\.com/Giamme/forge/blob/main/([^"#]+)(?:#([^"]+))?`)

// TestForgesOwnPagesThatTheCatalogueCitesExist keeps the catalogue's sources in forge honest: each
// file is in the checkout, and each anchor is one of its headings as GitHub names them.
func TestForgesOwnPagesThatTheCatalogueCitesExist(t *testing.T) {
	root := repoRoot(t)
	cited := forgePage.FindAllStringSubmatch(string(catalogueJSON), -1)
	if len(cited) == 0 {
		t.Fatal("the catalogue cites none of forge's pages")
	}
	anchors := map[string]map[string]bool{}
	for _, match := range cited {
		page, anchor := match[1], match[2]
		path := filepath.Join(root, filepath.FromSlash(page))
		if _, err := os.Stat(path); err != nil {
			t.Errorf("%s is not in forge: %v", page, err)
			continue
		}
		if anchor == "" {
			continue
		}
		if anchors[page] == nil {
			anchors[page] = headings(t, path)
		}
		if !anchors[page][anchor] {
			t.Errorf("%s has no heading #%s", page, anchor)
		}
	}
}

// headings are a Markdown file's headings as GitHub's anchors.
func headings(t *testing.T, path string) map[string]bool {
	t.Helper()
	file, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	out := map[string]bool{}
	lines := bufio.NewScanner(file)
	fenced := false
	for lines.Scan() {
		line := lines.Text()
		if strings.HasPrefix(line, "```") {
			fenced = !fenced
		}
		if fenced || !strings.HasPrefix(line, "#") {
			continue
		}
		text := strings.TrimSpace(strings.Trim(strings.TrimLeft(line, "#"), " #"))
		out[slug(text)] = true
	}
	return out
}

// slug is GitHub's anchor for a heading: lower case, punctuation dropped, spaces as hyphens.
func slug(heading string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(heading) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_':
			b.WriteRune(r)
		case r == ' ':
			b.WriteRune('-')
		}
	}
	return b.String()
}

func TestASlugIsGitHubsAnchor(t *testing.T) {
	for heading, want := range map[string]string{
		"At a glance":              "at-a-glance",
		"Claude / OpenClaude":      "claude--openclaude",
		"Antigravity (agy)":        "antigravity-agy",
		"Installing `forge`":       "installing-forge",
		"What each harness can do": "what-each-harness-can-do",
	} {
		if got := slug(heading); got != want {
			t.Errorf("slug(%q) = %q, want %q", heading, got, want)
		}
	}
}

func TestAProgramIsToldAsTheHarnessItIs(t *testing.T) {
	cat := catalogue(t)
	for path, want := range map[string]string{
		"/usr/local/bin/codex":                                 "codex",
		"/home/me/.local/bin/agy":                              "antigravity",
		`C:\Users\me\AppData\Roaming\npm\openclaude.cmd`:       "openclaude",
		`C:\Users\me\.local\bin\claude.exe`:                    "claude",
		`C:\Program Files\opencode\resources\opencode-cli.exe`: "opencode",
		"/opt/homebrew/bin/grok":                               "grok",
		"/home/me/.pi/agent/bin/pi":                            "pi",
		`C:\Users\me\AppData\Roaming\npm\kimi.cmd`:             "kimi",
		"/home/me/.local/bin/copilot":                          "copilot",
		"/opt/homebrew/bin/qwen":                               "qwen",
		`C:\Users\me\.local\bin\vibe.exe`:                      "vibe",
		"/bin/bash":                                            "",
		"/usr/bin/codex-helper":                                "",
	} {
		if got := cat.HarnessOf(path); got != want {
			t.Errorf("HarnessOf(%q) = %q, want %q", path, got, want)
		}
	}
}
