package dataserver

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/opened"
	"github.com/Giamme/forge/dash/internal/proc"
)

// The test binary doubles as a fake forge-ui: started with DASHTEST_FAKE_DATA=1 and the supervisor's
// argv, it answers /api/health with the build of the code under its root, the way forge-ui does. Files
// in the root steer it: `mode` (crash, silent, sick, busy, hangs, ending) and `starts` (one line per start, with
// its pid).
func TestMain(m *testing.M) {
	if os.Getenv("DASHTEST_FAKE_DATA") == "1" {
		os.Exit(fakeData())
	}
	os.Exit(m.Run())
}

func fakeData() int {
	args := os.Args[1:]
	ui := ""
	for i, arg := range args {
		if arg == "-c" && i+2 < len(args) {
			ui = args[i+2]
		}
	}
	root := filepath.Dir(ui)
	mode, _ := os.ReadFile(filepath.Join(root, "mode"))
	starts, _ := os.OpenFile(filepath.Join(root, "starts"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	fmt.Fprintf(starts, "%d %s\n", os.Getpid(), strings.Join(args[3:], " "))
	starts.Close()
	if os.Getenv("FORGE_SECRET_THING") != "" || os.Getenv("FORGE_DATASET") != "kept" {
		fmt.Fprintln(os.Stderr, "the environment was not filtered")
		return 7
	}
	switch strings.TrimSpace(string(mode)) {
	case "crash":
		fmt.Fprintln(os.Stderr, "Traceback: something broke")
		return 1
	case "silent":
		time.Sleep(time.Minute)
		return 0
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 2
	}
	build, _ := BuildID(root)
	var asked atomic.Int64
	free := sync.OnceValue(func() time.Time { return time.Now().Add(1200 * time.Millisecond) })
	http.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		n := asked.Add(1)
		switch strings.TrimSpace(string(mode)) {
		case "sick":
			w.WriteHeader(500)
			return
		case "busy": // from its second answer on, for a while
			if n > 1 {
				time.Sleep(time.Until(free()))
				os.WriteFile(filepath.Join(root, "free"), nil, 0o644)
			}
		case "hangs":
			if n > 1 {
				time.Sleep(time.Minute)
			}
		case "ending": // nobody listens on its port any more, and it is gone a moment later
			if n > 1 {
				fmt.Fprintln(os.Stderr, "MemoryError: no room left")
				listener.Close()
			}
		}
		json.NewEncoder(w).Encode(map[string]any{"app": "forge-ui", "version": "0.24", "build": build, "pid": os.Getpid(), "controls": true})
	})
	fmt.Printf("forge-ui on http://127.0.0.1:%d/ (0 runs)\n", listener.Addr().(*net.TCPAddr).Port)
	http.Serve(listener, nil)
	if strings.TrimSpace(string(mode)) == "ending" {
		time.Sleep(700 * time.Millisecond)
		return 3
	}
	return 0
}

type recorder struct {
	mu     sync.Mutex
	states []Status
}

func (r *recorder) add(s Status) {
	r.mu.Lock()
	r.states = append(r.states, s)
	r.mu.Unlock()
}

func fakeRoot(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	dir := filepath.Join(root, "ui", "forge_ui")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(dir, "__init__.py"), []byte("v1"), 0o644)
	os.WriteFile(filepath.Join(dir, "server.py"), []byte("server"), 0o644)
	return root
}

func supervise(t *testing.T, root string) (*Supervisor, *recorder, context.CancelFunc, chan struct{}) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	rec := &recorder{}
	s := New(Config{
		Python: []string{self}, Root: root, Registry: filepath.Join(root, "runs"),
		Env:         append(os.Environ(), "DASHTEST_FAKE_DATA=1", "FORGE_SECRET_THING=x", "FORGE_DATASET=kept"),
		HealthEvery: 50 * time.Millisecond, BuildEvery: 100 * time.Millisecond, StartWait: 5 * time.Second,
		MinBackoff: 100 * time.Millisecond, MaxBackoff: 200 * time.Millisecond, FailLimit: 2,
	}, rec.add)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		s.Run(ctx)
		close(done)
	}()
	t.Cleanup(func() {
		cancel()
		<-done
	})
	return s, rec, cancel, done
}

func waitFor(t *testing.T, what string, check func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !check() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func startCount(root string) int {
	data, _ := os.ReadFile(filepath.Join(root, "starts"))
	return strings.Count(string(data), "\n")
}

func TestStartHealthAndStop(t *testing.T) {
	root := fakeRoot(t)
	s, _, cancel, done := supervise(t, root)
	s.Started(context.Background())
	status := s.Status()
	port, up := s.Target()
	if !up || port != status.Port || status.PID == 0 || status.Version != "0.24" {
		t.Fatalf("%+v", status)
	}
	if build, _ := BuildID(root); status.Build != build {
		t.Fatalf("build %s, want %s", status.Build, build)
	}
	starts, _ := os.ReadFile(filepath.Join(root, "starts"))
	for _, flag := range []string{"--port 0", "--quiet", "--registry-dir " + filepath.Join(root, "runs"), "--idle-exit 120"} {
		if !strings.Contains(string(starts), flag) {
			t.Fatalf("started with %q, missing %q", starts, flag)
		}
	}
	cancel()
	<-done
	if s.Status().State != Stopped {
		t.Fatalf("after stop: %+v", s.Status())
	}
	if proc.Alive(status.PID) && !proc.WaitGone(status.PID, 2*time.Second) {
		t.Fatal("stopping the app left the data server running")
	}
}

func TestACrashShowsDownAndItComesBack(t *testing.T) {
	root := fakeRoot(t)
	s, rec, _, _ := supervise(t, root)
	waitFor(t, "up", func() bool { return s.Status().State == Up })
	first := s.Status().PID
	if runtime.GOOS == "windows" {
		exec.Command("taskkill", "/F", "/PID", fmt.Sprint(first)).Run()
	} else {
		proc.Terminate(first)
	}
	waitFor(t, "a restart", func() bool { st := s.Status(); return st.State == Up && st.PID != first })
	if s.Status().Restarts < 1 {
		t.Fatalf("restarts %d", s.Status().Restarts)
	}
	rec.mu.Lock()
	defer rec.mu.Unlock()
	sawDown := false
	for _, st := range rec.states {
		if st.State == Down && strings.Contains(st.Error, "exited") {
			sawDown = true
		}
	}
	if !sawDown {
		t.Fatalf("no down state was reported: %+v", rec.states)
	}
}

func TestACrashLoopBacksOffAndSaysWhy(t *testing.T) {
	root := fakeRoot(t)
	os.WriteFile(filepath.Join(root, "mode"), []byte("crash"), 0o644)
	s, _, _, _ := supervise(t, root)
	waitFor(t, "down", func() bool { return s.Status().State == Down })
	if st := s.Status(); !strings.Contains(st.Error, "Traceback: something broke") || st.RetryIn < 1 {
		t.Fatalf("%+v", st)
	}
	waitFor(t, "a few starts", func() bool { return startCount(root) >= 3 })
	os.Remove(filepath.Join(root, "mode"))
	waitFor(t, "recovery", func() bool { return s.Status().State == Up })
}

func TestAServerThatStopsAnsweringIsRestarted(t *testing.T) {
	root := fakeRoot(t)
	os.WriteFile(filepath.Join(root, "mode"), []byte("sick"), 0o644)
	s, _, _, _ := supervise(t, root)
	waitFor(t, "two starts", func() bool { return startCount(root) >= 2 })
	if st := s.Status(); st.State == Up {
		t.Fatalf("a server whose health fails counts as up: %+v", st)
	}
}

// A computer with every processor at work can keep the server from answering for a while. Restarted then, it would
// have all it read to read again.
func TestABusyServerIsWaitedForAndOneThatHangsIsNot(t *testing.T) {
	self, _ := os.Executable()
	run := func(mode string, limit int) (string, *Supervisor) {
		root := fakeRoot(t)
		os.WriteFile(filepath.Join(root, "mode"), []byte(mode), 0o644)
		s := New(Config{Python: []string{self}, Root: root, Registry: root, Env: append(os.Environ(), "DASHTEST_FAKE_DATA=1", "FORGE_DATASET=kept"),
			HealthEvery: 50 * time.Millisecond, HealthWait: 500 * time.Millisecond, FailLimit: limit, MinBackoff: 100 * time.Millisecond}, nil)
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan struct{})
		go func() { s.Run(ctx); close(done) }()
		t.Cleanup(func() { cancel(); <-done })
		return root, s
	}
	busy, s := run("busy", 6)
	hangs, _ := run("hangs", 2)
	waitFor(t, "the busy one to answer again", func() bool {
		_, err := os.Stat(filepath.Join(busy, "free"))
		return err == nil
	})
	if startCount(busy) != 1 || s.Status().State != Up || s.Status().Restarts != 0 {
		t.Errorf("a server that was busy for 1.2 s was started %d times: %+v", startCount(busy), s.Status())
	}
	waitFor(t, "a second start of the one that hangs", func() bool { return startCount(hangs) >= 2 })
}

// Its port closes before its end is seen, and later still on a busy computer. What it said last must not be lost for that.
func TestAServerThatIsEndingSaysHowItEnded(t *testing.T) {
	root := fakeRoot(t)
	os.WriteFile(filepath.Join(root, "mode"), []byte("ending"), 0o644)
	s, rec, _, _ := supervise(t, root)
	waitFor(t, "a second start", func() bool { return startCount(root) >= 2 && s.Status().Restarts > 0 })
	rec.mu.Lock()
	defer rec.mu.Unlock()
	for _, st := range rec.states {
		if st.State == Down {
			if !strings.Contains(st.Error, "exit status 3") || !strings.Contains(st.Error, "MemoryError: no room left") {
				t.Fatalf("it says %q", st.Error)
			}
			return
		}
	}
	t.Fatalf("no down state was reported: %+v", rec.states)
}

func TestWhoeverWaitsForAStartMayGiveUp(t *testing.T) {
	root := fakeRoot(t)
	if err := os.WriteFile(filepath.Join(root, "mode"), []byte("silent"), 0o644); err != nil {
		t.Fatal(err)
	}
	s, _, _, _ := supervise(t, root)
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	s.Started(ctx)
	if state := s.Status().State; state != Starting {
		t.Errorf("it waited until it was %s", state)
	}
}

func TestAStartThatNeverListensTimesOut(t *testing.T) {
	root := fakeRoot(t)
	os.WriteFile(filepath.Join(root, "mode"), []byte("silent"), 0o644)
	self, _ := os.Executable()
	s := New(Config{Python: []string{self}, Root: root, Registry: root, Env: append(os.Environ(), "DASHTEST_FAKE_DATA=1", "FORGE_DATASET=kept"),
		StartWait: 300 * time.Millisecond, MinBackoff: time.Hour}, nil)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { s.Run(ctx); close(done) }()
	waitFor(t, "down", func() bool { return s.Status().State == Down })
	if !strings.Contains(s.Status().Error, "did not start") {
		t.Fatalf("%+v", s.Status())
	}
	cancel()
	<-done
}

func TestForgeUpdatedUnderItRestartsOnTheNewCode(t *testing.T) {
	root := fakeRoot(t)
	s, _, _, _ := supervise(t, root)
	waitFor(t, "up", func() bool { return s.Status().State == Up })
	before := s.Status()
	os.WriteFile(filepath.Join(root, "ui", "forge_ui", "server.py"), []byte("server v2"), 0o644)
	newBuild, _ := BuildID(root)
	waitFor(t, "the new build", func() bool { st := s.Status(); return st.State == Up && st.Build == newBuild })
	if s.Status().PID == before.PID {
		t.Fatal("the same process reports a new build")
	}
}

// npm puts another folder in the place of forge's, which on Windows no program may stand in.
func TestForgesFolderIsReplacedWhileItsServerRuns(t *testing.T) {
	root, next := fakeRoot(t), fakeRoot(t)
	os.WriteFile(filepath.Join(next, "ui", "forge_ui", "server.py"), []byte("the next one"), 0o644)
	s, _, _, _ := supervise(t, root)
	waitFor(t, "up", func() bool { return s.Status().State == Up })
	first := s.Status()
	if err := os.Rename(root, root+"-before"); err != nil {
		t.Fatalf("forge's folder does not make room: %v", err)
	}
	if err := os.Rename(next, root); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the next forge's server", func() bool { st := s.Status(); return st.State == Up && st.PID != first.PID && st.Build != first.Build })
}

func TestFailedSupervisorsStayFailed(t *testing.T) {
	var got []Status
	s := Fail(NoPython, "no Python 3.9 or later was found", func(st Status) { got = append(got, st) })
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	s.Run(ctx)
	if st := s.Status(); st.State != NoPython || st.Error == "" {
		t.Fatalf("%+v", st)
	}
	if _, up := s.Target(); up {
		t.Fatal("a failed supervisor has no target")
	}
}

func TestChildEnvKeepsOnlyForgesCLISettings(t *testing.T) {
	got := ForgeEnv([]string{"PATH=/bin", "FORGE_DASH_TOKEN=secret", "FORGE_UI_READONLY=1", "FORGE_REGISTRY=/r.tsv",
		"FORGE_DATA_HOME=/d", "FORGE_DATASET=off", "XDG_CONFIG_HOME=/c", "forge_lower=1"})
	want := "PATH=/bin FORGE_REGISTRY=/r.tsv FORGE_DATA_HOME=/d FORGE_DATASET=off XDG_CONFIG_HOME=/c"
	if strings.Join(got, " ") != want {
		t.Fatalf("got %q", got)
	}
}

// TestBuildIDMatchesForgeUIs compares with forge_ui.build_id() itself, when Python and the forge
// checkout around this module are there.
func TestBuildIDMatchesForgeUIs(t *testing.T) {
	root, err := filepath.Abs(filepath.Join("..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "ui", "forge_ui", "__init__.py")); err != nil {
		t.Skip("not inside a forge checkout")
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("python3 is not installed")
	}
	out, err := exec.Command(python, "-I", "-c", "import sys; sys.path.insert(0, sys.argv[1]); import forge_ui; print(forge_ui.build_id())",
		filepath.Join(root, "ui")).Output()
	if err != nil {
		t.Fatal(err)
	}
	got, err := BuildID(root)
	if err != nil {
		t.Fatal(err)
	}
	if want := strings.TrimSpace(string(out)); got != want {
		t.Fatalf("BuildID %s, forge_ui.build_id() %s", got, want)
	}
}

// TestTheRealForgeUIListsRegisteredRuns starts forge-ui from the forge checkout around this module on
// made-up runs (ui/tools/demo_runs.py), registered the way the runners register them, and reads them back
// through the port the supervisor reports.
func TestTheRealForgeUIListsRegisteredRuns(t *testing.T) {
	root, err := filepath.Abs(filepath.Join("..", "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "ui", "tools", "demo_runs.py")); err != nil {
		t.Skip("not inside a forge checkout")
	}
	if runtime.GOOS == "windows" {
		t.Skip("forge-ui is not checked on native Windows yet")
	}
	found, err := forgefind.FindPython(runtime.GOOS)
	if err != nil {
		t.Skip("no usable Python on this machine: ", err)
	}
	python := found.Command[0]
	tmp := t.TempDir()
	config := filepath.Join(tmp, "config")
	env := append(os.Environ(), "XDG_CONFIG_HOME="+config, "FORGE_RUN_REGISTRY=on")
	out, err := exec.Command(python, "-I", filepath.Join(root, "ui", "tools", "demo_runs.py"), filepath.Join(tmp, "data"), "--runs", "3").Output()
	if err != nil {
		t.Fatalf("demo runs: %v", err)
	}
	dirs := strings.Split(strings.TrimSpace(strings.ReplaceAll(string(out), "\r\n", "\n")), "\n")
	for _, dir := range dirs {
		register := exec.Command(python, "-I", filepath.Join(root, "scripts", "forge_registry.py"), "register", dir)
		register.Env = env
		if err := register.Run(); err != nil {
			t.Fatal(err)
		}
	}
	folders := filepath.Join(config, "forge", "dash", "projects.json")
	s := New(Config{Python: []string{python}, Root: root, Registry: filepath.Join(config, "forge", "runs"), Folders: folders, Env: env,
		HealthEvery: 200 * time.Millisecond, StartWait: 20 * time.Second}, nil)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { s.Run(ctx); close(done) }()
	defer func() { cancel(); <-done }()
	waitFor(t, "forge-ui", func() bool { st := s.Status(); return st.State == Up || st.State == Down })
	st := s.Status()
	if st.State != Up {
		t.Fatalf("forge-ui did not come up: %+v", st)
	}
	if build, _ := BuildID(root); st.Build != build {
		t.Fatalf("forge-ui reports build %s, the checkout is %s", st.Build, build)
	}
	// Without the app's token forge-ui answers nothing but its health: another user of the machine can
	// reach a loopback port. And it takes no write from anyone: the app changes runs through forge.
	address := fmt.Sprintf("http://127.0.0.1:%d", st.Port)
	if refused, err := http.Get(address + "/api/runs"); err != nil || refused.StatusCode != http.StatusForbidden {
		t.Fatalf("a read without the token: %v %v", refused.StatusCode, err)
	}
	write, _ := http.NewRequest(http.MethodPost, address+"/api/runs/0123456789ab/control/drain", strings.NewReader("{}"))
	write.Header.Set(TokenHeader, s.Token())
	write.Header.Set("Content-Type", "application/json")
	if refused, err := http.DefaultClient.Do(write); err != nil || refused.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("a write with the token: %v %v", refused.StatusCode, err)
	}
	read, _ := http.NewRequest(http.MethodGet, address+"/api/runs", nil)
	read.Header.Set(TokenHeader, s.Token())
	resp, err := http.DefaultClient.Do(read)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var body struct {
		Runs []map[string]any `json:"runs"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if len(body.Runs) != len(dirs) {
		t.Fatalf("forge-ui lists %d runs, %d were registered", len(body.Runs), len(dirs))
	}
	// A folder that was opened as a project is one of the projects, from the next look on and without a run.
	folder := filepath.Join(tmp, "first look")
	if err := os.Mkdir(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := opened.New(folders).Add(folder); err != nil {
		t.Fatal(err)
	}
	read, _ = http.NewRequest(http.MethodGet, address+"/api/projects", nil)
	read.Header.Set(TokenHeader, s.Token())
	listed, err := http.DefaultClient.Do(read)
	if err != nil {
		t.Fatal(err)
	}
	defer listed.Body.Close()
	var projects struct {
		Projects []struct {
			Root   string `json:"root"`
			Runs   int    `json:"runs"`
			Opened int64  `json:"opened"`
		} `json:"projects"`
	}
	if err := json.NewDecoder(listed.Body).Decode(&projects); err != nil {
		t.Fatal(err)
	}
	if len(projects.Projects) == 0 || projects.Projects[0].Root != folder || projects.Projects[0].Runs != 0 || projects.Projects[0].Opened == 0 {
		t.Fatalf("the projects are %+v", projects.Projects)
	}
}
