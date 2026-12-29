package harness

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// channels is a stand-in for the npm registry, Homebrew's index and GitHub's API, answering what each
// path holds, and keeping what was asked.
type channels struct {
	mu      sync.Mutex
	answers map[string]string // escaped path → body; "404", "500" and "garbage" answer as they say
	asked   []string
	agents  []string
	server  *httptest.Server
}

func newChannels(t *testing.T, answers map[string]string) *channels {
	c := &channels{answers: answers}
	c.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c.mu.Lock()
		c.asked = append(c.asked, r.URL.EscapedPath()+r.URL.RawQuery)
		c.agents = append(c.agents, r.UserAgent())
		body, ok := c.answers[r.URL.EscapedPath()]
		c.mu.Unlock()
		switch {
		case !ok || body == "404":
			http.NotFound(w, r)
		case body == "500":
			http.Error(w, "down", http.StatusInternalServerError)
		default:
			_, _ = w.Write([]byte(body))
		}
	}))
	t.Cleanup(c.server.Close)
	return c
}

func (c *channels) checker() *Checker {
	return &Checker{Client: c.server.Client(), UserAgent: "forge-dash/test", NPM: c.server.URL + "/npm",
		Brew: c.server.URL + "/brew", GitHub: c.server.URL + "/github", Now: func() time.Time { return time.UnixMilli(1_700_000_000_000) }}
}

// say changes what a path answers.
func (c *channels) say(path, body string) {
	c.mu.Lock()
	c.answers[path] = body
	c.mu.Unlock()
}

func (c *channels) requests() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string{}, c.asked...)
}

// recorded is an answer kept in testdata (see its README).
func recorded(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestTheRecordedAnswersAreRead(t *testing.T) {
	cat := catalogue(t)
	ch := newChannels(t, map[string]string{
		"/npm/@openai%2Fcodex/latest":                recorded(t, "npm-codex-latest.json"),
		"/npm/@anthropic-ai%2Fclaude-code/latest":    recorded(t, "npm-claude-code-latest.json"),
		"/github/repos/openai/codex/releases/latest": recorded(t, "github-codex-release-latest.json"),
		"/brew/cask/codex.json":                      recorded(t, "brew-cask-codex.json"),
		"/brew/formula/opencode.json":                recorded(t, "brew-formula-opencode.json"),
	})
	checker := ch.checker()
	for _, tc := range []struct {
		found Found
		goos  string
		want  string
	}{
		{Found{ID: "codex", State: Ready, Version: "0.170.0", Channel: Install{ID: "npm", Package: "@openai/codex"}}, "linux", "0.178.0"},
		{Found{ID: "claude", State: Ready, Version: "2.1.349", Channel: Install{ID: "installer"}}, "darwin", "2.1.351"},
		{Found{ID: "codex", State: Ready, Version: "0.170.0", Channel: Install{ID: "installer"}}, "linux", "0.178.0"},
		{Found{ID: "codex", State: Ready, Version: "0.170.0", Channel: Install{ID: "brew", Brew: &Brew{Kind: "cask", Name: "codex"}}}, "darwin", "0.178.0"},
		{Found{ID: "opencode", State: Ready, Version: "1.19.0", Channel: Install{ID: "brew", Brew: &Brew{Kind: "formula", Name: "opencode"}}}, "linux", "1.19.6"},
	} {
		entry, _ := cat.Entry(tc.found.ID)
		got := checker.Newest(context.Background(), tc.found, entry, tc.goos)
		if got.Version != tc.want || got.State != UpdateReady {
			t.Errorf("%s by %s: %+v, want %s ready", tc.found.ID, tc.found.Channel.ID, got, tc.want)
		}
	}
}

func TestEachChannelIsAskedForItsNewestVersion(t *testing.T) {
	cat := catalogue(t)
	ch := newChannels(t, map[string]string{
		"/npm/@openai%2Fcodex/latest":                      `{"name":"@openai/codex","version":"0.180.0"}`,
		"/npm/@twigpine%2Fopenclaude/latest":               `{"version":"0.39.0"}`,
		"/npm/@anthropic-ai%2Fclaude-code/latest":          `{"version":"2.1.351"}`,
		"/npm/opencode-ai/latest":                          `{"version":"1.19.6"}`,
		"/brew/cask/codex.json":                            `{"token":"codex","version":"0.180.0,9f2c1"}`,
		"/brew/formula/opencode.json":                      `{"name":"opencode","versions":{"stable":"2.5.2"}}`,
		"/github/repos/openai/codex/releases/latest":       `{"tag_name":"rust-v0.180.0"}`,
		"/github/repos/anomalyco/opencode/releases/latest": `{"tag_name":"v2.5.1"}`,
	})
	checker := ch.checker()
	cases := []struct {
		name  string
		found Found
		goos  string
		want  Newest
	}{
		{"npm", Found{ID: "codex", State: Ready, Version: "0.178.0", Channel: Install{ID: "npm", Package: "@openai/codex"}}, "linux",
			Newest{Version: "0.180.0", State: UpdateReady, Source: ch.server.URL + "/npm/@openai/codex"}},
		{"npm, a package that moved: the one that replaced it", Found{ID: "openclaude", State: Ready, Version: "0.30.1",
			Channel: Install{ID: "npm", Package: "@gitlawb/openclaude", MovedTo: "@twigpine/openclaude"}}, "linux",
			Newest{Version: "0.39.0", State: UpdateReady, Source: ch.server.URL + "/npm/@twigpine/openclaude"}},
		{"npm, already the newest", Found{ID: "opencode", State: Ready, Version: "1.19.6", Channel: Install{ID: "npm", Package: "opencode-ai"}}, "darwin",
			Newest{Version: "1.19.6", State: Current, Source: ch.server.URL + "/npm/opencode-ai"}},
		{"a Homebrew cask, its build dropped", Found{ID: "codex", State: Ready, Version: "0.178.0",
			Channel: Install{ID: "brew", Brew: &Brew{Kind: "cask", Name: "codex"}}}, "darwin",
			Newest{Version: "0.180.0", State: UpdateReady, Source: ch.server.URL + "/brew/cask/codex.json"}},
		{"a Homebrew formula", Found{ID: "opencode", State: Ready, Version: "2.5.2",
			Channel: Install{ID: "brew", Brew: &Brew{Kind: "formula", Name: "opencode"}}}, "linux",
			Newest{Version: "2.5.2", State: Current, Source: ch.server.URL + "/brew/formula/opencode.json"}},
		{"an installer that publishes GitHub releases", Found{ID: "codex", State: Ready, Version: "0.178.0",
			Channel: Install{ID: "installer"}}, "linux",
			Newest{Version: "0.180.0", State: UpdateReady, Source: ch.server.URL + "/github/repos/openai/codex/releases/latest"}},
		{"an installer whose versions npm lists", Found{ID: "claude", State: Ready, Version: "2.1.349",
			Channel: Install{ID: "installer"}}, "darwin",
			Newest{Version: "2.1.351", State: UpdateReady, Source: ch.server.URL + "/npm/@anthropic-ai/claude-code"}},
		{"a pre-release installed, its release out", Found{ID: "opencode", State: Ready, Version: "2.5.1-beta.2",
			Channel: Install{ID: "installer"}}, "linux",
			Newest{Version: "2.5.1", State: UpdateReady, Source: ch.server.URL + "/github/repos/anomalyco/opencode/releases/latest"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			entry, _ := cat.Entry(tc.found.ID)
			got := checker.Newest(context.Background(), tc.found, entry, tc.goos)
			tc.want.Checked = 1_700_000_000_000
			if got != tc.want {
				t.Errorf("Newest = %+v, want %+v", got, tc.want)
			}
		})
	}
	for _, agent := range ch.agents {
		if agent != "forge-dash/test" {
			t.Errorf("a request said it came from %q", agent)
		}
	}
	for _, asked := range ch.requests() {
		if strings.Contains(asked, "?") || strings.Contains(asked, "&") {
			t.Errorf("a request carried more than a package's name: %s", asked)
		}
	}
}

func TestAChannelWithNothingToReadIsNeverAsked(t *testing.T) {
	cat := catalogue(t)
	ch := newChannels(t, nil)
	checker := ch.checker()
	cases := []struct {
		name   string
		found  Found
		goos   string
		detail string
	}{
		{"not installed", Found{ID: "codex", State: Missing}, "linux", "not installed"},
		{"installed another way", Found{ID: "codex", State: Ready, Version: "0.178.0", Channel: Install{ID: "other", Name: "bun"}}, "linux",
			"it was installed bun, so the app cannot tell where its updates come from"},
		{"an installer that checks for itself", Found{ID: "grok", State: Ready, Version: "1.0.77", Channel: Install{ID: "installer"}}, "linux",
			"grok update checks for itself"},
		{"an installer that publishes no version", Found{ID: "antigravity", State: Ready, Version: "1.2.0", Channel: Install{ID: "installer"}}, "darwin",
			"Antigravity's installer publishes no version the app can read"},
		{"a tap's formula", Found{ID: "opencode", State: Ready, Version: "2.5.1",
			Channel: Install{ID: "brew", Brew: &Brew{Kind: "formula", Name: "anomalyco/tap/opencode-v2"}}}, "darwin",
			"Homebrew's index lists only Homebrew's own formulae, not those of the tap anomalyco/tap: brew upgrade checks it"},
		{"a channel not on this system", Found{ID: "claude", State: Ready, Version: "2.1.349", Channel: Install{ID: "winget"}}, "linux",
			"its channel is not in the catalogue"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			entry, _ := cat.Entry(tc.found.ID)
			got := checker.Newest(context.Background(), tc.found, entry, tc.goos)
			if got.State != NoFeed || got.Detail != tc.detail || got.Version != "" {
				t.Errorf("Newest = %+v, want unknown: %q", got, tc.detail)
			}
		})
	}
	if asked := ch.requests(); len(asked) != 0 {
		t.Errorf("asked %v", asked)
	}
}

func TestAChannelThatFailsSaysHow(t *testing.T) {
	cat := catalogue(t)
	entry, _ := cat.Entry("codex")
	ch := newChannels(t, map[string]string{
		"/npm/@openai%2Fcodex/latest": "500",
		"/npm/codex-fork/latest":      "garbage",
		"/npm/weird/latest":           `{"version":"nightly"}`,
	})
	checker := ch.checker()
	npm := func(pkg, version string) Found {
		return Found{ID: "codex", State: Ready, Version: version, Channel: Install{ID: "npm", Package: pkg}}
	}
	cases := []struct {
		name   string
		found  Found
		state  string
		detail string
	}{
		{"an error", npm("@openai/codex", "0.178.0"), CheckFailed, "the npm registry: it answered 500 Internal Server Error"},
		{"not listed", npm("@someone/codex", "0.178.0"), NoFeed, "the npm registry does not list it"},
		{"not JSON", npm("codex-fork", "0.178.0"), CheckFailed, "the npm registry: its answer is not the JSON expected"},
		{"versions that do not compare", npm("weird", "0.178.0"), NoFeed, `the npm registry offers nightly, which does not compare with "0.178.0"`},
		{"an installed version unknown", npm("weird", ""), NoFeed, `the npm registry offers nightly, which does not compare with ""`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := checker.Newest(context.Background(), tc.found, entry, "linux")
			if got.State != tc.state || !strings.HasPrefix(got.Detail, tc.detail) {
				t.Errorf("Newest = %+v, want %s: %q", got, tc.state, tc.detail)
			}
		})
	}

	ch.server.Close() // nothing answers there now
	got := checker.Newest(context.Background(), npm("@openai/codex", "0.178.0"), entry, "linux")
	if got.State != Offline || got.Detail != "the npm registry could not be reached" {
		t.Errorf("offline: %+v", got)
	}
}

func TestVersionsCompareAsReleases(t *testing.T) {
	for _, tc := range []struct {
		a, b string
		want int
	}{
		{"0.180.0", "0.178.0", 1},
		{"0.178.0", "0.180.0", -1},
		{"2.1.349", "2.1.349", 0},
		{"v1.19.6", "1.19.6", 0},
		{"1.10.0", "1.9.9", 1},
		{"2.0", "2.0.0", 0},
		{"2.5.1", "2.5.1-beta.2", 1},
		{"2.5.1-beta.2", "2.5.1-beta.10", -1},
		{"2.5.1-rc.1", "2.5.1-beta.9", 1},
		{"2.5.1-beta", "2.5.1-beta.1", -1},
		{"2.5.1-1", "2.5.1-alpha", -1},
		{"1.2.3+build.7", "1.2.3", 0},
		{"nightly", "1.0.0", 2},
		{"1.0.0", "", 2},
		{"1", "1.0.0", 2},
		{"1.2.3.4", "1.2.3", 2},
	} {
		if got := compare(tc.a, tc.b); got != tc.want {
			t.Errorf("compare(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
}

func TestTheRealCheckerAsksTheRealChannels(t *testing.T) {
	c := NewChecker("forge-dash/1.0")
	if c.NPM != "https://registry.npmjs.org" || c.Brew != "https://formulae.brew.sh/api" || c.GitHub != "https://api.github.com" {
		t.Errorf("NewChecker: %+v", c)
	}
	if c.Client.Timeout == 0 {
		t.Error("a check with no time limit")
	}
}
