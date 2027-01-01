package extensions

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// The tests' programs are this test binary under another name, found on PATH: forge-test-tool, whose first
// argument says what it does, and gh (fakeGH).
const tool = "forge-test-tool"

func TestMain(m *testing.M) {
	switch name := filepath.Base(os.Args[0]); {
	case strings.HasPrefix(name, tool):
		os.Exit(fakeTool(os.Args[1:]))
	case strings.TrimSuffix(name, ".exe") == "gh":
		os.Exit(fakeGH(os.Args[1:]))
	}
	code := m.Run()
	if toolOnce.dir != "" { // 16 MB that would stay after every run
		_ = os.RemoveAll(toolOnce.dir)
	}
	os.Exit(code)
}

func fakeTool(args []string) int {
	if len(args) == 0 {
		return 2
	}
	switch args[0] {
	case "echo": // its arguments, its input, its folder and its environment, as JSON
		input, _ := io.ReadAll(os.Stdin)
		dir, _ := os.Getwd()
		_ = json.NewEncoder(os.Stdout).Encode(map[string]any{"args": args[1:], "stdin": string(input), "dir": dir, "env": os.Environ()})
		fmt.Fprint(os.Stderr, "said it")
		return 0
	case "bytes": // a program that prints no text
		_, _ = os.Stdout.Write([]byte{0xff, 0xfe, 0, 1})
		return 0
	case "exit":
		fmt.Print("bye")
		var code int
		fmt.Sscan(args[1], &code)
		return code
	case "sleep":
		time.Sleep(20 * time.Second)
		return 0
	case "flood":
		line := strings.Repeat("x", 1023) + "\n"
		for range 18 << 10 { // 18 MB
			if _, err := os.Stdout.WriteString(line); err != nil {
				return 1
			}
		}
		return 0
	}
	return 2
}

// fakeGH is gh as far as the codes of a terminal go, which every log it gives holds. The file old beside it makes it one
// from before 2.97, and each time it runs is a line of the file asked.
func fakeGH(args []string) int {
	self, err := os.Executable()
	if err != nil {
		return 3
	}
	beside := func(name string) string { return filepath.Join(filepath.Dir(self), name) }
	asked, err := os.OpenFile(beside("asked"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return 3
	}
	defer asked.Close()
	fmt.Fprintln(asked, strings.Join(args, " "))
	_, err = os.Stat(beside("old"))
	old, told := err == nil, slices.Contains(args, "--allow-escape-sequences")
	switch {
	case old && told:
		fmt.Fprint(os.Stderr, "unknown flag: --allow-escape-sequences\n\nUsage:  gh api <endpoint> [flags]\n")
		return 1
	case !strings.HasSuffix(args[len(args)-1], "/logs"):
		fmt.Print(`{"name": "b"}`)
	case !old && !told:
		fmt.Fprintln(os.Stderr, "the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway")
		return 1
	default:
		fmt.Print("\x1b[31mred\x1b[39m")
	}
	return 0
}

// itself puts this test binary into dir under a name.
func itself(dir, name string) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	data, err := os.ReadFile(self)
	if err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return os.WriteFile(filepath.Join(dir, name), data, 0o755)
}

var toolOnce struct {
	sync.Once
	dir string
	err error
}

// toolPath puts the fake program in a folder of its own and that folder first on PATH.
func toolPath(t *testing.T) {
	t.Helper()
	toolOnce.Do(func() {
		if toolOnce.dir, toolOnce.err = os.MkdirTemp("", "forge-test-tool-"); toolOnce.err == nil {
			toolOnce.err = itself(toolOnce.dir, tool)
		}
	})
	if toolOnce.err != nil {
		t.Fatal(toolOnce.err)
	}
	t.Setenv("PATH", toolOnce.dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

const acting = `{"forge_dash_extension": 1, "id": "acting", "name": "Acting",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"programs": ["forge-test-tool"]},
  "actions": {
    "echo": {"title": "Echo", "run": ["forge-test-tool", "echo", "{word}", "--n={n}"], "cwd": "project",
      "fields": {"word": {}, "n": {"pattern": "^[0-9]{1,3}$"}}},
    "piped": {"title": "Piped", "run": ["forge-test-tool", "echo"], "stdin": "text", "fields": {"text": {}}},
    "slow": {"title": "Slow", "run": ["forge-test-tool", "sleep"], "timeout": 1},
    "flood": {"title": "Flood", "run": ["forge-test-tool", "flood"]},
    "fail": {"title": "Fail", "run": ["forge-test-tool", "exit", "3"]},
    "picture": {"title": "Picture", "run": ["forge-test-tool", "bytes"]},
    "change": {"title": "Change", "run": ["forge-test-tool", "echo", "{word}"], "changes": true, "destructive": true, "cwd": "project",
      "fields": {"word": {}}}
  }}`

type echoed struct {
	Args  []string `json:"args"`
	Stdin string   `json:"stdin"`
	Dir   string   `json:"dir"`
	Env   []string `json:"env"`
}

func (l *lab) act(key, params string) (ActResult, *CallError) {
	l.t.Helper()
	answer, err := l.call(key, "act", params)
	if err != nil {
		return ActResult{}, err
	}
	result, ok := answer.Result.(ActResult)
	if !ok {
		l.t.Fatalf("not a read's answer: %+v", answer)
	}
	return result, nil
}

func TestAReadRunsItsDeclaredLineAtOnce(t *testing.T) {
	toolPath(t)
	t.Setenv("FORGE_DASH_TOKEN", "the-apps-secret")
	t.Setenv("LC_TIME", "C")
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	if len(e.Problems) > 0 {
		t.Fatalf("problems %v", e.Problems)
	}
	got, err := l.act(e.Key, `{"name": "echo", "fields": {"word": "a b;$(rm -rf ~)", "n": 7}}`)
	if err == nil {
		t.Fatalf("a field off its pattern runs: %+v", got)
	}
	got, err = l.act(e.Key, `{"name": "echo", "fields": {"word": "feature/login", "n": 7}}`)
	if err != nil {
		t.Fatal(err)
	}
	var said echoed
	if json.Unmarshal([]byte(got.Stdout), &said) != nil || got.Code != 0 || got.Stderr != "said it" {
		t.Fatalf("%+v", got)
	}
	if strings.Join(said.Args, " ") != "feature/login --n=7" {
		t.Fatalf("args %q", said.Args)
	}
	if real, _ := filepath.EvalSymlinks(l.project); !sameDir(said.Dir, real) {
		t.Fatalf("it runs in the project's root: %s, not %s", said.Dir, real)
	}
	env := strings.Join(said.Env, "\n")
	for _, want := range []string{"NO_COLOR=1", "GH_PROMPT_DISABLED=1", "GIT_TERMINAL_PROMPT=0", "LC_TIME=C"} {
		if !strings.Contains(env, want) {
			t.Errorf("the environment lacks %s", want)
		}
	}
	if strings.Contains(env, "the-apps-secret") || strings.Contains(env, "FORGE_DASH") {
		t.Fatalf("the app's own settings reach an action:\n%s", env)
	}

	// Piped in, in an empty folder of its own, which goes once it ended.
	got, err = l.act(e.Key, `{"name": "piped", "fields": {"text": "any text, with spaces\nand lines"}}`)
	if err != nil || json.Unmarshal([]byte(got.Stdout), &said) != nil || said.Stdin != "any text, with spaces\nand lines" {
		t.Fatalf("%+v %v", got, err)
	}
	if real, _ := filepath.EvalSymlinks(l.project); sameDir(said.Dir, real) || !strings.Contains(said.Dir, "forge-dash-act-") {
		t.Fatalf("an empty folder: %s", said.Dir)
	}
	if _, err := os.Stat(said.Dir); !os.IsNotExist(err) {
		t.Fatalf("the empty folder stays: %v", err)
	}

	// Another exit code is an answer.
	if got, err := l.act(e.Key, `{"name": "fail"}`); err != nil || got.Code != 3 || got.Stdout != "bye" {
		t.Fatalf("%+v %v", got, err)
	}
}

func TestOutputThatIsNoTextComesInBase64ToWhoAsksForIt(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	got, err := l.act(e.Key, `{"name": "picture", "base64": true}`)
	if err != nil || got.Data == nil || *got.Data != "//4AAQ==" || got.Stdout != "" || got.Code != 0 {
		t.Fatalf("%+v %v", got, err)
	}
	if got, err := l.act(e.Key, `{"name": "flood", "base64": true}`); err != nil || !got.Truncated || got.Data == nil || len(*got.Data) != base64.StdEncoding.EncodedLen(MaxActBytes) {
		t.Fatalf("as much as a photograph has: %v", err)
	}
	// Whoever does not ask gets a text, whatever the program printed.
	if got, err := l.act(e.Key, `{"name": "picture"}`); err != nil || got.Data != nil || got.Stdout != "\uFFFD\x00\x01" {
		t.Fatalf("%+v %v", got, err)
	}
	// What a change prints is shown in the app, line by line.
	if _, err := l.act(e.Key, `{"name": "change", "fields": {"word": "x"}, "base64": true}`); err == nil || err.Kind != KindInvalid || !strings.Contains(err.Message, "as text") {
		t.Fatalf("a change: %v", err)
	}
}

func sameDir(a, b string) bool {
	ra, _ := filepath.EvalSymlinks(a)
	rb, _ := filepath.EvalSymlinks(b)
	return strings.EqualFold(filepath.Clean(ra), filepath.Clean(rb))
}

func TestAnActCallIsCheckedAgainstItsAction(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	for _, c := range []struct{ params, kind, says string }{
		{`{"name": "nope"}`, KindInvalid, `no action "nope"`},
		{`{"name": "echo", "fields": {"word": "a"}}`, KindInvalid, "needs the field n"},
		{`{"name": "echo", "fields": {"word": "a", "n": 1, "extra": "x"}}`, KindInvalid, `no field "extra"`},
		{`{"name": "echo", "fields": {"word": "--upload-pack=evil", "n": 1}}`, KindInvalid, "may not start with -"},
		{`{"name": "echo", "fields": {"word": "a", "n": 1000}}`, KindInvalid, "does not match its pattern"},
		{`{"name": "echo", "fields": {"word": ["a"], "n": 1}}`, KindInvalid, "is text, a number"},
		{`{"name": "piped", "fields": {"text": "` + strings.Repeat("x", MaxStdin+1) + `"}}`, KindTooLarge, "64 KB"},
	} {
		_, err := l.act(e.Key, c.params)
		if err == nil || err.Kind != c.kind || !strings.Contains(err.Message, c.says) {
			t.Errorf("%.80s: %v", c.params, err)
		}
	}
	if len(l.one(e.Key, "").Runtime) == 0 {
		t.Fatal("the refusals are listed among its problems")
	}
	// No project picked: an action that runs in it cannot.
	l.project = ""
	if _, err := l.act(e.Key, `{"name": "echo", "fields": {"word": "a", "n": 1}}`); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("no project: %v", err)
	}
	// Not on PATH any more.
	t.Setenv("PATH", t.TempDir())
	if _, err := l.act(e.Key, `{"name": "fail"}`); err == nil || err.Kind != KindUnavailable || !strings.Contains(err.Message, "not installed") {
		t.Fatalf("not installed: %v", err)
	}
}

func TestAReadEndsWithItsTimeAndItsOutputIsCapped(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	start := time.Now()
	if _, err := l.act(e.Key, `{"name": "slow"}`); err == nil || err.Kind != KindTimeout {
		t.Fatalf("timeout: %v", err)
	}
	if took := time.Since(start); took > 10*time.Second {
		t.Fatalf("it took %s", took)
	}
	got, err := l.act(e.Key, `{"name": "flood"}`)
	if err != nil || !got.Truncated || len(got.Stdout) != MaxActOutput {
		t.Fatalf("%d bytes, %v, %v", len(got.Stdout), got.Truncated, err)
	}
}

const hub = `{"forge_dash_extension": 1, "id": "hub", "name": "Hub",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"programs": ["gh"]},
  "actions": {
    "log": {"title": "Log", "run": ["gh", "api", "repos/a/b/actions/jobs/{job}/logs"], "fields": {"job": {"pattern": "^[0-9]+$"}}},
    "name": {"title": "Name", "run": ["gh", "api", "--jq", ".name", "repos/a/b"]}
  }}`

func TestALogWithColoursComesFromAnOldGHAndFromANewOne(t *testing.T) {
	dir, err := os.MkdirTemp("", "forge-test-gh-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	if err := itself(dir, "gh"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	l := newLab(t, nil)
	e := l.on("hub", hub, "index.html")
	reads := func(call, says string, want ...string) {
		t.Helper()
		if got, err := l.act(e.Key, call); err != nil || got.Code != 0 || got.Stdout != says {
			t.Fatalf("%+v %v", got, err)
		}
		asked, _ := os.ReadFile(filepath.Join(dir, "asked"))
		if lines := strings.Split(strings.TrimSpace(string(asked)), "\n"); !slices.Equal(lines, want) {
			t.Fatalf("gh is asked %q, not %q", lines, want)
		}
		if err := os.Remove(filepath.Join(dir, "asked")); err != nil {
			t.Fatal(err)
		}
	}
	const with, without = "api --allow-escape-sequences repos/a/b/actions/jobs/7/logs", "api repos/a/b/actions/jobs/7/logs"
	log := func(want ...string) {
		t.Helper()
		reads(`{"name": "log", "fields": {"job": 7}}`, "\x1b[31mred\x1b[39m", want...)
	}
	log(with)
	log(with)
	reads(`{"name": "name"}`, `{"name": "b"}`, "api --jq .name repos/a/b") // JSON needs no option

	// A gh that does not know the option is run without it, the next time at once.
	if err := os.WriteFile(filepath.Join(dir, "old"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	log(with, without)
	log(without)

	// And with it again once an update put a newer one in its place.
	if err := os.Remove(filepath.Join(dir, "old")); err != nil {
		t.Fatal(err)
	}
	log(without, with)
	log(with)
}

// One that says so asks first, with a field for the command: what the field makes of it is looked at too.
func TestNoFieldMakesACommandPrintTheToken(t *testing.T) {
	dir := t.TempDir()
	if err := itself(dir, "gh"); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	l := newLab(t, nil)
	e := l.on("asker", `{"forge_dash_extension": 1, "id": "asker", "name": "Asker",
  "panels": [{"id": "main", "title": "Main", "page": "index.html"}],
  "permissions": {"programs": ["gh"]},
  "actions": {
    "auth": {"title": "Sign in or out", "run": ["gh", "auth", "{what}"], "changes": true, "fields": {"what": {}}},
    "status": {"title": "Look", "run": ["gh", "auth", "status", "--{how}"], "changes": true, "fields": {"how": {}}}
  }}`, "index.html")
	for call, want := range map[string]string{
		`{"name": "auth", "fields": {"what": "token"}}`:       "gh auth token",
		`{"name": "status", "fields": {"how": "show-token"}}`: "gh auth status",
		`{"name": "auth", "fields": {"what": "logout"}}`:      "",
		`{"name": "status", "fields": {"how": "active"}}`:     "",
	} {
		_, err := l.m.PrepareAct(e.Key, l.project, json.RawMessage(call))
		if want == "" && err != nil || want != "" && (err == nil || err.Kind != KindPermission || !strings.Contains(err.Message, strconv.Quote(want)+", which prints a sign-in token")) {
			t.Errorf("%s: %v", call, err)
		}
	}
}

func TestTheOptionForATerminalsCodesGoesWhereGHTakesIt(t *testing.T) {
	for line, want := range map[string]string{
		"gh api repos/a/b":                     "gh api OPTION repos/a/b",
		"gh.exe api -H Range:x repos/a/b/logs": "gh.exe api OPTION -H Range:x repos/a/b/logs",
		"gh pr diff 7":                         "gh pr diff OPTION 7",
		"gh gist view abc --raw":               "gh gist view OPTION abc --raw",
		"gh api " + printCodes + " repos/a/b":  "",
		"gh api graphql -f query={viewer}":     "",
		"gh api repos/a/b --jq=.name":          "",
		"gh pr view 7 --json title":            "",
		"gh run view --job 7 --log-failed":     "",
		"gh --version":                         "",
		"glab api projects/1/jobs/7/trace":     "",
		"git diff --stat":                      "",
	} {
		words := strings.Fields(line)
		got := ""
		if at := codesAt(words); at > 0 {
			got = strings.Join(slices.Insert(words, at, "OPTION"), " ")
		}
		if got != want {
			t.Errorf("%s: %q, not %q", line, got, want)
		}
	}
}

func TestFourReadsRunAtOnceAndACancelledOneStops(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", strings.Replace(acting, `"timeout": 1`, `"timeout": 60`, 1), "index.html")
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	errs := make(chan *CallError, MaxReads)
	for range MaxReads {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := l.m.Call(Call{Ctx: ctx, Key: e.Key, Method: "act", Params: json.RawMessage(`{"name": "slow"}`)})
			errs <- err
		}()
	}
	deadline := time.Now().Add(10 * time.Second)
	for {
		l.m.mu.Lock()
		n := l.m.reading[e.Key]
		l.m.mu.Unlock()
		if n == MaxReads {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("%d reads run", n)
		}
		time.Sleep(10 * time.Millisecond)
	}
	if _, err := l.act(e.Key, `{"name": "fail"}`); err == nil || err.Kind != KindBusy {
		t.Fatalf("a fifth: %v", err)
	}
	start := time.Now()
	cancel()
	wg.Wait()
	close(errs)
	for err := range errs {
		if err == nil || err.Kind != KindCancelled {
			t.Fatalf("cancelled: %v", err)
		}
	}
	if took := time.Since(start); took > 10*time.Second {
		t.Fatalf("stopping took %s", took)
	}
	if got, err := l.act(e.Key, `{"name": "fail"}`); err != nil || got.Code != 3 {
		t.Fatalf("free again: %+v %v", got, err)
	}
}

func TestAnAppThatStopsEndsWhatTheCallsRun(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", strings.Replace(acting, `"timeout": 1`, `"timeout": 60`, 1), "index.html")
	ended := make(chan *CallError, 1)
	go func() {
		_, err := l.m.Call(Call{Key: e.Key, Method: "act", Params: json.RawMessage(`{"name": "slow"}`)})
		ended <- err
	}()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		l.m.mu.Lock()
		n := l.m.reading[e.Key]
		l.m.mu.Unlock()
		if n == 1 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the call did not start")
		}
	}
	start := time.Now()
	l.m.Close()
	if took := time.Since(start); took > 10*time.Second {
		t.Fatalf("stopping took %s", took)
	}
	if err := <-ended; err == nil || err.Kind != KindCancelled {
		t.Fatalf("the call that ran: %v", err)
	}
	if _, err := l.act(e.Key, `{"name": "fail"}`); err == nil || err.Kind != KindUnavailable {
		t.Fatalf("a call after that: %v", err)
	}
}

func TestAChangeIsLeftToTheConfirmDialog(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	answer, err := l.call(e.Key, "act", `{"name": "change", "fields": {"word": "x"}}`)
	if err != nil || !answer.Page || answer.Result != nil {
		t.Fatalf("a change goes to the page, which asks: %+v %v", answer, err)
	}
	act, err := l.m.PrepareAct(e.Key, l.project, json.RawMessage(`{"name": "change", "fields": {"word": "x"}}`))
	if err != nil || !act.Changes || !act.Destructive || act.Dir != l.project || act.Extension != "acting" ||
		strings.Join(act.Shown, " ") != "forge-test-tool echo x" || filepath.Base(act.Argv[0]) == act.Argv[0] {
		t.Fatalf("%+v %v", act, err)
	}
	// Off: nothing is prepared.
	if _, err := l.m.SetOn(e.Key, "", false); err != nil {
		t.Fatal(err)
	}
	if _, err := l.m.PrepareAct(e.Key, l.project, json.RawMessage(`{"name": "change", "fields": {"word": "x"}}`)); err == nil {
		t.Fatal("an extension that is off prepares nothing")
	}
}

func TestOnlyTheAppsOwnSettingsAreLeftOut(t *testing.T) {
	env := ActionEnv([]string{"PATH=/bin", "HOME=/h", "FORGE_DASH_TOKEN=x", "GH_TOKEN=y", "LC_ALL=it_IT.UTF-8", "LANGUAGE=it", "XDG_CONFIG_HOME=/c", "GH_CONFIG_DIR=/g", "SSH_AUTH_SOCK=/s", "noequals", "DO_NOT_TRACK=1", "OPENSPEC_TELEMETRY=0"})
	got := strings.Join(env, " ")
	if got != "PATH=/bin HOME=/h LC_ALL=it_IT.UTF-8 XDG_CONFIG_HOME=/c GH_CONFIG_DIR=/g DO_NOT_TRACK=1 OPENSPEC_TELEMETRY=0 LANGUAGE=en NO_COLOR=1 GH_PROMPT_DISABLED=1 GIT_TERMINAL_PROMPT=0" {
		t.Fatalf("%s", got)
	}
}

func TestAProgramPATHFindsElsewhereIsAskedForAgain(t *testing.T) {
	toolPath(t)
	l := newLab(t, nil)
	e := l.on("acting", acting, "index.html")
	if want := filepath.Join(toolOnce.dir, tool); !strings.HasPrefix(e.Programs[tool], want) {
		t.Fatalf("the card shows %q, not %s", e.Programs[tool], want)
	}
	if strings.Join(e.Unsure, ",") != tool {
		t.Fatalf("the app does not know forge-test-tool's commands: unsure %v", e.Unsure)
	}
	if _, err := l.act(e.Key, `{"name": "fail"}`); err != nil {
		t.Fatal(err)
	}

	// Another forge-test-tool comes first on PATH: it is not the program the user allowed.
	other := t.TempDir()
	name := filepath.Base(e.Programs[tool])
	data, err := os.ReadFile(e.Programs[tool])
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(other, name), data, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", other+string(os.PathListSeparator)+os.Getenv("PATH"))
	if _, err := l.act(e.Key, `{"name": "fail"}`); err == nil || err.Kind != KindPermission || !strings.Contains(err.Message, "accept the extension's card again") {
		t.Fatalf("another program ran: %v", err)
	}
	again := l.one(e.Key, l.project)
	inJSON := func(path string) string { data, _ := json.Marshal(path); return strings.Trim(string(data), `"`) }
	if again.State != StateChanged || !strings.Contains(string(again.Allowed), inJSON(toolOnce.dir)) || !strings.Contains(string(again.Asks), inJSON(other)) {
		t.Fatalf("state %s, allowed %s, asks %s", again.State, again.Allowed, again.Asks)
	}
}
