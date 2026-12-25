package launcher

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// The test binary doubles as a fake app server: started with FORGE_DASH_FAKE_SERVE=1 and the launcher's
// `serve` arguments, it listens, prints the line the launcher waits for and answers /app/health and
// /app/shutdown like the real one. FORGE_DASH_FAKE_BUILD is the build it reports.
func TestMain(m *testing.M) {
	if os.Getenv("FORGE_DASH_FAKE_SERVE") == "1" {
		fakeServe()
		return
	}
	if mode := os.Getenv("FORGE_DASH_FAKE_WINDOW"); mode != "" {
		os.Exit(fakeWindow(mode))
	}
	os.Exit(m.Run())
}

func fakeServe() {
	token := os.Getenv("FORGE_DASH_TOKEN")
	readOnly := false
	port := 0
	args := os.Args[1:]
	for i, arg := range args {
		switch arg {
		case "--read-only":
			readOnly = true
		case "--port":
			port, _ = strconv.Atoi(args[i+1])
		}
	}
	listener, err := net.Listen("tcp", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		listener, err = net.Listen("tcp", "127.0.0.1:0")
	}
	if err != nil {
		os.Exit(2)
	}
	done := make(chan struct{})
	var once sync.Once
	mux := http.NewServeMux()
	mux.HandleFunc("/app/health", func(w http.ResponseWriter, r *http.Request) {
		for silent() {
			time.Sleep(20 * time.Millisecond)
		}
		if r.Header.Get("X-Forge-Dash-Token") != token {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"app": "forge-dash", "version": "test",
			"build": os.Getenv("FORGE_DASH_FAKE_BUILD"), "pid": os.Getpid(), "read_only": readOnly,
			"terminals": strings.FieldsFunc(os.Getenv("FORGE_DASH_FAKE_TERMINALS"), func(r rune) bool { return r == ',' })})
	})
	mux.HandleFunc("/app/shutdown", func(w http.ResponseWriter, r *http.Request) {
		for silent() {
			time.Sleep(20 * time.Millisecond)
		}
		if r.Header.Get("X-Forge-Dash-Token") != token || r.Method != http.MethodPost {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Write([]byte(`{"stopping":true}`))
		once.Do(func() { close(done) })
	})
	mux.HandleFunc("POST /app/projects/open", func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Path string }
		if json.NewDecoder(r.Body).Decode(&body); filepath.Base(body.Path) == "home" {
			w.WriteHeader(http.StatusBadRequest)
			json.NewEncoder(w).Encode(map[string]string{"error": "invalid", "detail": body.Path + " holds all that is yours"})
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"id": "0a1b2c3d", "root": body.Path, "name": filepath.Base(body.Path)})
	})
	go http.Serve(listener, mux)
	fmt.Printf("forge-dash on http://127.0.0.1:%d/ (test)\n", listener.Addr().(*net.TCPAddr).Port)
	<-done
	time.Sleep(50 * time.Millisecond) // let the answer go out
}

// silent says whether the fake server answers nothing: while the file FORGE_DASH_FAKE_SILENT is there.
func silent() bool {
	_, err := os.Stat(os.Getenv("FORGE_DASH_FAKE_SILENT"))
	return err == nil
}

func testOptions(t *testing.T, build string) (Options, *bytes.Buffer, *bytes.Buffer) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	stdout, stderr := &bytes.Buffer{}, &bytes.Buffer{}
	env := append(os.Environ(), "FORGE_DASH_FAKE_SERVE=1", "FORGE_DASH_FAKE_BUILD="+build)
	o := Options{
		StateDir: filepath.Join(t.TempDir(), "forge", "dash"),
		Self:     self, Build: build, Version: "test", Port: 0, Env: env,
		Stdout: stdout, Stderr: stderr,
	}
	t.Cleanup(func() { stopAll(o) })
	return o, stdout, stderr
}

func stopAll(o Options) {
	if state := ReadState(o.StateDir); state != nil && proc.Alive(state.PID) {
		_ = proc.Terminate(state.PID)
		proc.WaitGone(state.PID, 2*time.Second)
	}
}

func TestStateRoundTripIsPrivateToTheUser(t *testing.T) {
	dir := t.TempDir()
	want := &State{PID: 42, Port: 8766, Build: "abc", Version: "0.24", Token: "secret", ReadOnly: true,
		Forge: "/opt/forge", Started: "2026-12-16T10:00:00Z", Log: "/x/server.log"}
	if err := WriteState(dir, want); err != nil {
		t.Fatal(err)
	}
	got := ReadState(dir)
	if got == nil || *got != *want {
		t.Fatalf("read back %+v, want %+v", got, want)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(dir, stateFile))
		if err != nil {
			t.Fatal(err)
		}
		if mode := info.Mode().Perm(); mode != 0o600 {
			t.Fatalf("server.json is %o, want 600: it holds the token", mode)
		}
	}
	if leftovers, _ := filepath.Glob(filepath.Join(dir, stateFile+".*")); len(leftovers) != 0 {
		t.Fatalf("temporary files left behind: %v", leftovers)
	}
}

func TestStateThatIsMissingOrBrokenReadsAsNoServer(t *testing.T) {
	dir := t.TempDir()
	if ReadState(dir) != nil {
		t.Fatal("a missing server.json must read as no server")
	}
	for _, body := range []string{"", "{", "[]", `{"pid": 0, "port": 8766}`, `{"pid": 12, "port": 0}`, `{"pid": 12, "port": 70000}`, `"x"`} {
		if err := os.WriteFile(filepath.Join(dir, stateFile), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if state := ReadState(dir); state != nil {
			t.Errorf("server.json %q read as %+v", body, state)
		}
	}
	os.Remove(filepath.Join(dir, stateFile))
	if err := os.Mkdir(filepath.Join(dir, stateFile), 0o700); err != nil {
		t.Fatal(err)
	}
	if ReadState(dir) != nil {
		t.Fatal("a directory named server.json must read as no server")
	}
}

func TestLockIsExclusiveAndWaitsForItsHolder(t *testing.T) {
	dir := t.TempDir()
	first, err := AcquireLock(dir, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := AcquireLock(dir, 200*time.Millisecond); err != ErrLockBusy {
		t.Fatalf("a second lock while the first is held: %v, want ErrLockBusy", err)
	}
	released := make(chan struct{})
	go func() {
		time.Sleep(200 * time.Millisecond)
		first.Release()
		close(released)
	}()
	second, err := AcquireLock(dir, 5*time.Second)
	if err != nil {
		t.Fatalf("the lock was released, but a waiting launcher did not get it: %v", err)
	}
	<-released
	second.Release()
}

func TestLockHeldByAnotherProcessIsBusy(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("flock across processes is covered on Unix; LockFileEx is per handle and covered by the test above")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, lockFile)
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("python3 is not installed")
	}
	holder := exec.Command(python, "-c", "import fcntl, sys, time; f = open(sys.argv[1], 'w'); fcntl.flock(f, fcntl.LOCK_EX); print('held', flush=True); time.sleep(30)", path)
	out, err := holder.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := holder.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { holder.Process.Kill(); holder.Wait() }()
	buf := make([]byte, 4)
	if _, err := out.Read(buf); err != nil {
		t.Fatal(err)
	}
	if _, err := AcquireLock(dir, 200*time.Millisecond); err != ErrLockBusy {
		t.Fatalf("lock held by another process: %v, want ErrLockBusy", err)
	}
}

func TestLockRefusesAFIFOWithoutBlocking(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no FIFOs")
	}
	dir := t.TempDir()
	if err := mkfifo(filepath.Join(dir, lockFile)); err != nil {
		t.Skip(err)
	}
	done := make(chan error, 1)
	go func() {
		_, err := AcquireLock(dir, time.Second)
		done <- err
	}()
	select {
	case err := <-done:
		if err == nil {
			t.Fatal("a FIFO at the lock's path was used as the lock")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("AcquireLock blocked on a FIFO")
	}
}

func TestOpenStartsOneServerAndASecondOpenReusesIt(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: exit %d, stderr %s", code, stderr)
	}
	first := ReadState(o.StateDir)
	if first == nil || !proc.Alive(first.PID) {
		t.Fatalf("no live server recorded: %+v", first)
	}
	link := strings.TrimSpace(stdout.String())
	if want := "forge dash: " + Link(first, "", false); link != want {
		t.Fatalf("printed %q, want %q", link, want)
	}
	stdout.Reset()
	if code := Open(o); code != ExitOK {
		t.Fatalf("second open: exit %d, stderr %s", code, stderr)
	}
	second := ReadState(o.StateDir)
	if second.PID != first.PID || second.Token != first.Token {
		t.Fatalf("a second open started another server: %+v then %+v", first, second)
	}
	if got := strings.TrimSpace(stdout.String()); got != link {
		t.Fatalf("the second open printed %q, want the same link %q", got, link)
	}
}

// What an update put aside on Windows, where the app ran, is gone once it starts again.
func TestTheStartClearsWhatAnUpdatePutAside(t *testing.T) {
	folder := t.TempDir()
	for _, name := range []string{"forge-dash.exe", "forge-dash.exe.old-17", "forge-dash-window.exe", "forge-dash-window.exe.old-18", "other.exe.old-19", "install.json"} {
		if err := os.WriteFile(filepath.Join(folder, name), nil, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	clearAside(folder)
	clearAside(filepath.Join(folder, "nowhere"))
	entries, _ := os.ReadDir(folder)
	var left []string
	for _, entry := range entries {
		left = append(left, entry.Name())
	}
	if want := []string{"forge-dash-window.exe", "forge-dash.exe", "install.json", "other.exe.old-19"}; !slices.Equal(left, want) {
		t.Fatalf("left %q, want %q", left, want)
	}
}

// A window without extensions says so before the #, where the page reads it, and opens where one can be turned off;
// a run that is named still opens.
func TestLinkOfAWindowWithoutExtensions(t *testing.T) {
	state := &State{Port: 8766, Token: "tok"}
	for _, c := range []struct {
		page         string
		noExtensions bool
		want         string
	}{
		{"", false, "http://127.0.0.1:8766/?token=tok"},
		{"#/runs/ab12", false, "http://127.0.0.1:8766/?token=tok#/runs/ab12"},
		{"", true, "http://127.0.0.1:8766/?token=tok&extensions=off#/extensions/manage"},
		{"#/runs/ab12", true, "http://127.0.0.1:8766/?token=tok&extensions=off#/runs/ab12"},
	} {
		if got := Link(state, c.page, c.noExtensions); got != c.want {
			t.Errorf("Link(%q, %v) = %s, want %s", c.page, c.noExtensions, got, c.want)
		}
	}
}

func TestConcurrentOpensStartOneServer(t *testing.T) {
	o, _, _ := testOptions(t, "build-1")
	var wg sync.WaitGroup
	codes := make([]int, 4)
	for i := range codes {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			mine := o
			mine.Stdout, mine.Stderr = &bytes.Buffer{}, &bytes.Buffer{}
			codes[i] = Open(mine)
		}(i)
	}
	wg.Wait()
	for i, code := range codes {
		if code != ExitOK {
			t.Fatalf("open %d: exit %d", i, code)
		}
	}
	state := ReadState(o.StateDir)
	if state == nil || Confirm(state) == nil {
		t.Fatalf("no confirmed server after concurrent opens: %+v", state)
	}
}

func TestAServerOfAnotherBuildOrModeIsReplaced(t *testing.T) {
	o, _, stderr := testOptions(t, "build-1")
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: %d %s", code, stderr)
	}
	old := ReadState(o.StateDir)

	o.Build = "build-2"
	o.Env = append(o.Env, "FORGE_DASH_FAKE_BUILD=build-2")
	if code := Open(o); code != ExitOK {
		t.Fatalf("open with a new build: %d %s", code, stderr)
	}
	rebuilt := ReadState(o.StateDir)
	if rebuilt.PID == old.PID || proc.Alive(old.PID) {
		t.Fatalf("the server of the old build was not replaced (old pid %d, new %d)", old.PID, rebuilt.PID)
	}

	o.ReadOnly = true
	if code := Open(o); code != ExitOK {
		t.Fatalf("open read-only: %d %s", code, stderr)
	}
	readOnly := ReadState(o.StateDir)
	if readOnly.PID == rebuilt.PID || !readOnly.ReadOnly {
		t.Fatalf("a read-write server was reused for a read-only open: %+v", readOnly)
	}
	o.Build, o.Keep = "build-3", true
	if code := Open(o); code != ExitOK {
		t.Fatalf("an open that keeps what has something open: %d %s", code, stderr)
	}
	if updated := ReadState(o.StateDir); updated.PID == readOnly.PID {
		t.Error("an old app with nothing open in it stayed")
	}
}

func TestOpenTerminalsAreEndedOnlyWhenSomebodySaysSo(t *testing.T) {
	o, _, stderr := testOptions(t, "build-1")
	o.Env = append(o.Env, "FORGE_DASH_FAKE_TERMINALS=claude,bash")
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: %d %s", code, stderr)
	}
	first := ReadState(o.StateDir)

	// No one at a terminal to ask: refused, and the app and its terminals stay.
	o.ReadOnly = true
	if code := Open(o); code != ExitInUse {
		t.Fatalf("a read-only open over 2 terminals: exit %d, want %d", code, ExitInUse)
	}
	if !strings.Contains(stderr.String(), "2 terminals (claude, bash)") || !strings.Contains(stderr.String(), "--force") {
		t.Errorf("it did not say why: %s", stderr)
	}
	if now := ReadState(o.StateDir); now.PID != first.PID || !proc.Alive(first.PID) {
		t.Fatal("the app was replaced all the same")
	}

	// The icon has nobody to ask either, and always opens something: the app that is there.
	o.Keep = true
	if code := Open(o); code != ExitOK || ReadState(o.StateDir).PID != first.PID {
		t.Fatalf("an open that keeps it: exit %d %s", code, stderr)
	}
	o.Keep = false

	// Asked, and the answer is no: the same; yes: replaced.
	var asked []string
	o.Ask = func(q string) bool { asked = append(asked, q); return false }
	if code := Open(o); code != ExitInUse || len(asked) != 1 || !strings.Contains(asked[0], "it is not read-only") {
		t.Fatalf("answered no: exit %d, asked %q", code, asked)
	}
	o.Ask = func(string) bool { return true }
	if code := Open(o); code != ExitOK {
		t.Fatalf("answered yes: exit %d %s", code, stderr)
	}
	second := ReadState(o.StateDir)
	if second.PID == first.PID || !second.ReadOnly {
		t.Fatalf("answered yes and the app was not replaced: %+v", second)
	}

	// stop: refused without a question, --force ends them.
	o.Ask = nil
	if code := Stop(o); code != ExitInUse || !proc.Alive(second.PID) {
		t.Fatalf("stop over open terminals: exit %d", code)
	}
	o.Force = true
	if code := Stop(o); code != ExitOK || !proc.WaitGone(second.PID, 2*time.Second) {
		t.Fatalf("stop --force: exit %d", code)
	}
}

func TestStatusAndStop(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	if code := Status(o); code != ExitNotRunning {
		t.Fatalf("status with nothing running: exit %d, want %d", code, ExitNotRunning)
	}
	if code := Stop(o); code != ExitOK {
		t.Fatalf("stop with nothing running: exit %d, want 0", code)
	}
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: %d %s", code, stderr)
	}
	state := ReadState(o.StateDir)
	stdout.Reset()
	o.JSON = true
	if code := Status(o); code != ExitOK {
		t.Fatalf("status: exit %d", code)
	}
	var info StatusInfo
	if err := json.Unmarshal(stdout.Bytes(), &info); err != nil || !info.Running || info.PID != state.PID {
		t.Fatalf("status --json printed %q (%v)", stdout, err)
	}
	if strings.Contains(stdout.String(), state.Token) {
		t.Fatal("status printed the token")
	}
	if code := Stop(o); code != ExitOK {
		t.Fatalf("stop: exit %d", code)
	}
	if !proc.WaitGone(state.PID, 2*time.Second) {
		t.Fatal("stop left the server running")
	}
	if ReadState(o.StateDir) != nil {
		t.Fatal("stop left server.json behind")
	}
	if code := Status(o); code != ExitNotRunning {
		t.Fatalf("status after stop: exit %d", code)
	}
}

// An app that hangs, or one on a computer too busy to answer in time, is not gone.
func TestAnAppThatDoesNotAnswerIsNotLeftForAnother(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	file := filepath.Join(t.TempDir(), "silent")
	o.Env = append(o.Env, "FORGE_DASH_FAKE_SILENT="+file)
	o.Patience = 100 * time.Millisecond
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: %d %s", code, stderr)
	}
	first := ReadState(o.StateDir)
	// The app looks at the file again and again, and Windows keeps the name of a removed one for as long as somebody has it open.
	hush := func() {
		t.Helper()
		err := os.WriteFile(file, nil, 0o600)
		for end := time.Now().Add(2 * time.Second); err != nil && time.Now().Before(end); err = os.WriteFile(file, nil, 0o600) {
			time.Sleep(10 * time.Millisecond)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	same := func(when string) {
		t.Helper()
		if now := ReadState(o.StateDir); now == nil || now.PID != first.PID || !proc.Alive(first.PID) {
			t.Fatalf("%s: it was left or ended: %+v", when, now)
		}
	}

	hush()
	for name, run := range map[string]func(Options) int{"open": Open, "stop": Stop} {
		stderr.Reset()
		if code := run(o); code != ExitInUse {
			t.Fatalf("%s: exit %d, want %d", name, code, ExitInUse)
		}
		if said := stderr.String(); !strings.Contains(said, "does not answer") || !strings.Contains(said, "forge dash "+name+" --force") {
			t.Errorf("%s does not say what to do: %s", name, said)
		}
		same(name)
	}
	stdout.Reset()
	if code := Status(o); code != ExitOK || !strings.Contains(stdout.String(), "not answering") {
		t.Errorf("status: exit %d %s", code, stdout)
	}
	o.Ask = func(string) bool { return false }
	if code := Open(o); code != ExitInUse {
		t.Fatalf("answered no: exit %d", code)
	}
	same("answered no")
	o.Ask = nil

	// It was only slow: once it answers, open goes on with it.
	o.Patience = 20 * time.Second
	time.AfterFunc(2500*time.Millisecond, func() { _ = os.Remove(file) })
	if code := Open(o); code != ExitOK {
		t.Fatalf("open of a slow app: exit %d %s", code, stderr)
	}
	same("slow")

	hush()
	o.Patience, o.Force = 100*time.Millisecond, true
	if code := Open(o); code != ExitOK {
		t.Fatalf("open --force: exit %d %s", code, stderr)
	}
	second := ReadState(o.StateDir)
	if second.PID == first.PID || proc.Alive(first.PID) {
		t.Fatalf("open --force did not replace it: %+v", second)
	}
	if code := Stop(o); code != ExitOK || !proc.WaitGone(second.PID, 2*time.Second) || ReadState(o.StateDir) != nil {
		t.Fatalf("stop --force: exit %d", code)
	}
}

func TestASilentPortOfAnotherProgramIsNotTheApp(t *testing.T) {
	// The app went without a word (a power cut), and by now another program has its pid and a silent one
	// its port.
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	o, _, stderr := testOptions(t, "build-1")
	if err := os.MkdirAll(o.StateDir, 0o700); err != nil {
		t.Fatal(err)
	}
	state := &State{PID: os.Getpid(), Program: "/opt/forge-dash", Port: listener.Addr().(*net.TCPAddr).Port, Token: "x", Build: "build-1"}
	if err := WriteState(o.StateDir, state); err != nil {
		t.Fatal(err)
	}
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: exit %d %s", code, stderr)
	}
	if now := ReadState(o.StateDir); now.PID == state.PID || now.Program != o.Self {
		t.Fatalf("recorded %+v", now)
	}
}

func TestARecordWhosePidIsNotTheAppIsNeverSignalled(t *testing.T) {
	o, _, _ := testOptions(t, "build-1")
	if err := os.MkdirAll(o.StateDir, 0o700); err != nil {
		t.Fatal(err)
	}
	// Our own pid is alive but answers nothing on that port: never ours to stop.
	if err := WriteState(o.StateDir, &State{PID: os.Getpid(), Port: 1, Token: "x", Build: "build-1"}); err != nil {
		t.Fatal(err)
	}
	if code := Stop(o); code != ExitOK {
		t.Fatalf("stop: exit %d", code)
	}
	if ReadState(o.StateDir) == nil {
		t.Fatal("stop removed the record of a live pid it could not vouch for")
	}
	if code := Open(o); code != ExitOK {
		t.Fatalf("open over a record of someone else's pid: exit %d", code)
	}
	if state := ReadState(o.StateDir); state.PID == os.Getpid() {
		t.Fatal("open reused a record whose pid is not the app")
	}
}

func TestOpenRefusesWhatIsNeitherARunNorAFolder(t *testing.T) {
	o, _, stderr := testOptions(t, "build-1")
	file := filepath.Join(t.TempDir(), "notes.md")
	if err := os.WriteFile(file, []byte("notes\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	for dir, why := range map[string]string{file: "neither a folder nor a run", filepath.Join(file, "..", "gone"): "gone"} {
		o.Dir = dir
		stderr.Reset()
		if code := Open(o); code != ExitNotARun || !strings.Contains(stderr.String(), why) {
			t.Errorf("open of %s: exit %d, %q", dir, code, stderr)
		}
	}
	if ReadState(o.StateDir) != nil {
		t.Fatal("a refused open started a server")
	}
}

func TestOpenOfAnyOtherFolderIsOnItsProject(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	o.Dir = filepath.Join(t.TempDir(), "shop")
	if err := os.Mkdir(o.Dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if code := Open(o); code != ExitOK || !strings.HasSuffix(strings.TrimSpace(stdout.String()), "#/projects/0a1b2c3d") {
		t.Fatalf("exit %d, printed %q, %s", code, stdout, stderr)
	}

	// The app says which folders are none, and why.
	stdout.Reset()
	o.Dir = filepath.Join(filepath.Dir(o.Dir), "home")
	if err := os.Mkdir(o.Dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if code := Open(o); code != ExitNotARun || stdout.Len() > 0 || !strings.Contains(stderr.String(), "holds all that is yours") {
		t.Fatalf("exit %d, printed %q, %s", code, stdout, stderr)
	}
}

func TestOpenOfARunDirLinksToTheRun(t *testing.T) {
	o, stdout, stderr := testOptions(t, "build-1")
	run := t.TempDir()
	if err := os.WriteFile(filepath.Join(run, "tasks.tsv"), []byte("id\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(run, "repo"), []byte("/home/dev/code/app\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	o.Dir = run
	if code := Open(o); code != ExitOK {
		t.Fatalf("open: exit %d %s", code, stderr)
	}
	real, _ := filepath.EvalSymlinks(run)
	if want := "#/runs/" + RunKey(real); !strings.HasSuffix(strings.TrimSpace(stdout.String()), want) {
		t.Fatalf("printed %q, want a link ending in %s", stdout, want)
	}
}

func TestRunKeyIsForgeUIsKey(t *testing.T) {
	// hashlib.sha1(b'/tmp/forge-auth').hexdigest()[:12]
	if got := RunKey("/tmp/forge-auth"); got != "4ac117d987e9" {
		t.Fatalf("RunKey = %s", got)
	}
}

func TestRunInfo(t *testing.T) {
	solo := t.TempDir()
	os.WriteFile(filepath.Join(solo, "prompt.md"), []byte("x"), 0o644)
	os.WriteFile(filepath.Join(solo, "repo"), []byte("/code/app\nextra\n"), 0o644)
	if repo, _, err := RunInfo(solo); err != nil || repo != "/code/app" {
		t.Fatalf("solo run: %q %v", repo, err)
	}
	empty := t.TempDir()
	os.WriteFile(filepath.Join(empty, "tasks.tsv"), []byte("x"), 0o644)
	os.WriteFile(filepath.Join(empty, "repo"), []byte("\n"), 0o644)
	if _, _, err := RunInfo(empty); err == nil || !strings.Contains(err.Error(), "empty") {
		t.Fatalf("an empty repo file: %v", err)
	}
	if _, _, err := RunInfo(filepath.Join(empty, "missing")); err == nil {
		t.Fatal("a missing dir is not a run")
	}
}

func TestAbsoluteForgeEnv(t *testing.T) {
	cwd, _ := os.Getwd()
	got := absoluteForgeEnv([]string{"FORGE_REGISTRY=reg.tsv", "FORGE_DATA_HOME=~/data", "FORGE_DATASET=off",
		"FORGE_DASH_TOKEN=old", "PATH=/bin"})
	want := []string{"FORGE_REGISTRY=" + filepath.Join(cwd, "reg.tsv"), "FORGE_DATA_HOME=~/data", "FORGE_DATASET=off", "PATH=/bin"}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("got %q, want %q", got, want)
	}
}

// What ends with the app is named, and nobody is asked for nothing.
func TestTheAppSaysWhatEndsWithIt(t *testing.T) {
	for _, c := range []struct {
		terminals, commands []string
		asks, refuses       string
	}{
		{nil, nil, "", ""},
		{[]string{"zsh"}, nil, "has 1 terminal (zsh) open: stopping it ends it and whatever runs in it. Go on?",
			"has 1 terminal (zsh) open, and stopping it ends it. Close it in the app, or run again with --force to end it."},
		{[]string{"a", "b", "c", "d", "e"}, nil, "has 5 terminals (a, b, c, d, 1 more) open: stopping it ends them and whatever runs in them. Go on?",
			"has 5 terminals (a, b, c, d, 1 more) open, and stopping it ends them. Close them in the app, or run again with --force to end them."},
		{nil, []string{"npm install -g @openai/codex"}, "runs 1 command (npm install -g @openai/codex): stopping it ends it. Go on?",
			"runs 1 command (npm install -g @openai/codex), and stopping it ends it. Wait for it to end, or run again with --force to end it."},
		{[]string{"claude"}, []string{"forge update"}, "has 1 terminal (claude) open and runs 1 command (forge update): stopping it ends them and whatever runs in them. Go on?",
			"has 1 terminal (claude) open and runs 1 command (forge update), and stopping it ends them. Close what is open in the app and wait for the rest, or run again with --force to end them."},
	} {
		health := &Health{Terminals: c.terminals, Commands: c.commands}
		var asked string
		o := &Options{Ask: func(question string) bool { asked = question; return false }}
		if ends := o.mayEnd(health, "stopping it"); ends != (c.asks == "") {
			t.Errorf("%q: %v", c.asks, ends)
		}
		if want := "forge dash: the running app " + c.asks; c.asks != "" && asked != want {
			t.Errorf("asked %q\nwant  %q", asked, want)
		}
		var said strings.Builder
		o = &Options{Stderr: &said}
		if ends := o.mayEnd(health, "stopping it"); ends != (c.refuses == "") {
			t.Errorf("%q: %v", c.refuses, ends)
		}
		if want := "forge dash: error: the running app " + c.refuses + "\n"; c.refuses != "" && said.String() != want {
			t.Errorf("said %q\nwant %q", said.String(), want)
		}
	}
}
