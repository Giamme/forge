package extensions

// Declared actions (Contract 3 of the extensions plan): act {name, fields} runs one of the actions the
// manifest declared and the user allowed, and nothing else. The broker fills the action's fields into
// its argument list after checking each against its pattern, resolves the program on PATH, and runs it
// with an environment of its own, in the picked project's root or an empty folder. A read runs here at
// once; a change (changes: true) is left to the app's command runner, which shows the exact line in the
// confirm dialog, keeps it in the command log and refuses it in read-only mode.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Giamme/forge/dash/internal/proc"
)

const (
	// MaxReads is how many reads of one extension run at once.
	MaxReads = 4
	// ReadTimeout is an action's time when it names none.
	ReadTimeout = 30 * time.Second
	// MaxActOutput is the most output an action gives back, its two streams together.
	MaxActOutput = 4 << 20
	// MaxActBytes is the same for a read whose output is wanted in base64: a photograph is heavier than a text.
	MaxActBytes = 16 << 20
	// MaxStdin is the most text a field piped in may hold.
	MaxStdin = 64 << 10
	// stopGrace is the wait between the polite signal and the kill of an action whose time ran out.
	stopGrace = 2 * time.Second
)

// Act is an action call made ready: what runs, where, and how it reads in a command line.
type Act struct {
	Key       string // the extension's key
	Extension string // its id
	Name      string // the action's name in the manifest
	Title     string
	Argv      []string // the program's full path, then its arguments
	Shown     []string // the program's bare name, then its arguments: the line the user reads
	Dir       string   // the picked project's root; "" runs it in an empty folder of its own
	Env       []string
	Stdin     []byte
	Timeout   time.Duration
	Changes   bool
	// Destructive: the confirm dialog's key is the red one.
	Destructive bool
	// Base64: the caller wants the program's output as the bytes it is, a picture for one.
	Base64 bool
}

// ActResult is a read's answer: what the program printed, and its exit code. A program that exits with
// another code than 0 is still an answer: the extension reads its code.
type ActResult struct {
	Stdout    string  `json:"stdout"`
	Data      *string `json:"data,omitempty"` // the output in base64, in stdout's place, for a call that asked for it
	Stderr    string  `json:"stderr"`
	Code      int     `json:"code"`
	Truncated bool    `json:"truncated,omitempty"` // the output passed the most there may be, and the program was stopped
}

// actParams is what act takes.
type actParams struct {
	Name   string                     `json:"name"`
	Fields map[string]json.RawMessage `json:"fields"`
	Base64 bool                       `json:"base64"`
}

// PrepareAct checks an act call of the extension with key against its manifest and fills the action's
// fields: nothing runs. project is the picked project's root, "" when none is.
func (m *Manager) PrepareAct(key, project string, raw json.RawMessage) (Act, *CallError) {
	e, ok := m.Live(key)
	if !ok {
		return Act{}, callError(KindUnavailable, "the extension is not on")
	}
	if !Granted(e, "programs") {
		return Act{}, callError(KindPermission, "act needs the permission programs, which the extension does not ask for").
			at("/permissions/programs", grants["programs"][1])
	}
	var p actParams
	if err := params(raw, &p); err != nil {
		return Act{}, err
	}
	a, ok := e.Manifest.Actions[p.Name]
	if !ok || p.Name == "" {
		return Act{}, NoAction(p.Name)
	}
	if p.Base64 && a.Changes {
		return Act{}, callError(KindInvalid, "%s changes something: the app shows what it prints, as text", p.Name).at(pointer("/actions", p.Name), "leave base64 out, or read the bytes with an action that changes nothing")
	}
	values := map[string]string{}
	for name, value := range p.Fields {
		if _, declared := a.Fields[name]; !declared {
			return Act{}, NoField(p.Name, name)
		}
		text, err := fieldText(value)
		if err != nil {
			return Act{}, callError(KindInvalid, "the field %s %v", name, err).at(pointer("/actions", p.Name)+"/fields/"+name, "send a string, a number or true/false")
		}
		values[name] = text
	}
	for name, f := range a.Fields {
		value, given := values[name]
		if !given {
			return Act{}, callError(KindInvalid, "%s needs the field %s", p.Name, name).at(pointer("/actions", p.Name)+"/fields", "send every field the action declares, in act's fields")
		}
		if name == a.Stdin {
			if len(value) > MaxStdin {
				return Act{}, callError(KindTooLarge, "the field %s is piped in, and holds %d KB at most", name, MaxStdin>>10).at(pointer("/actions", p.Name)+"/stdin", "send less text")
			}
			if f.Pattern != "" && !fieldPattern(f.Pattern).MatchString(value) {
				return Act{}, patternRefusal(p.Name, name, f.Pattern)
			}
			continue
		}
		pattern := f.Pattern
		if pattern == "" {
			pattern = DefaultFieldPattern
		}
		if !fieldPattern(pattern).MatchString(value) {
			return Act{}, patternRefusal(p.Name, name, pattern)
		}
	}

	program := a.Run[0]
	if refused(program) || !contains(e.Manifest.Permissions.Programs, program) {
		return Act{}, callError(KindPermission, "%s runs %s, which the extension may not run", p.Name, program).at("/permissions/programs", "list "+program+" in permissions.programs; shells and interpreters are never allowed")
	}
	full, err := exec.LookPath(program)
	if err != nil {
		return Act{}, callError(KindUnavailable, "%s is not installed here: the app finds no %s on PATH", program, program).at("", "say in the panel that "+program+" is needed, when act answers unavailable")
	}
	if abs, err := filepath.Abs(full); err == nil {
		full = abs
	}
	if allowed := e.Programs[program]; full != allowed && e.Source != SourceBuiltIn {
		// PATH finds another program than the one on the card the user accepted: the next look at
		// the extensions turns it off and shows the card again. A built-in one goes on (reach.go).
		return Act{}, callError(KindPermission, "%s is now %s, not %s that was allowed: accept the extension's card again", program, full, allowed)
	}
	args := make([]string, 0, len(a.Run)-1)
	for j, arg := range a.Run[1:] {
		if whole := placeholder.FindStringSubmatch(arg); whole != nil && whole[0] == arg {
			// A field that is a whole argument cannot be an option of the program.
			if value := values[whole[1]]; strings.HasPrefix(value, "-") {
				return Act{}, callError(KindInvalid, "the field %s fills a whole argument of %s, so it may not start with -", whole[1], p.Name).at(pointer("/actions", p.Name)+"/fields/"+whole[1]+"/pattern", "make the field's pattern refuse a leading -, or put -- before it in run")
			}
		}
		filled := placeholder.ReplaceAllStringFunc(arg, func(match string) string { return values[match[1:len(match)-1]] })
		if strings.ContainsRune(filled, 0) {
			return Act{}, callError(KindInvalid, "argument %d of %s holds a NUL character", j+1, p.Name)
		}
		if namesFile(program, a.Run[j], arg, filled) {
			return Act{}, callError(KindInvalid, "argument %d of %s begins with @, so %s would send the file of that name", j+1, p.Name, program).at(pointer("/actions", p.Name)+"/run", "send text with -f, which is taken as it is, or make the field's pattern refuse a leading @")
		}
		args = append(args, filled)
	}
	if verdict, words := Judge(append([]string{program}, args...)); verdict == VerbSecret {
		return Act{}, callError(KindPermission, "with these fields %s runs %q, which prints a sign-in token: an extension never gets one", p.Name, words).at(pointer("/actions", p.Name)+"/run", "leave the token to the program: run the command that needs it")
	}
	act := Act{
		Key: e.Key, Extension: e.ID, Name: p.Name, Title: a.Title,
		Argv:  append([]string{full}, args...),
		Shown: append([]string{program}, args...),
		Env:   ActionEnv(os.Environ()), Timeout: ReadTimeout, Changes: a.Changes, Destructive: a.Destructive, Base64: p.Base64,
	}
	if a.Timeout > 0 {
		act.Timeout = time.Duration(a.Timeout) * time.Second
	}
	if a.Stdin != "" {
		act.Stdin = []byte(values[a.Stdin])
	}
	if a.Cwd == "project" {
		if project == "" {
			return Act{}, callError(KindUnavailable, "%s runs in the picked project, and none is picked", p.Name)
		}
		act.Dir = project
	}
	return act, nil
}

// fieldText reads a field's value: text, or a number or true/false written as text.
func fieldText(raw json.RawMessage) (string, error) {
	var text string
	if json.Unmarshal(raw, &text) == nil {
		if !utf8.ValidString(text) {
			return "", errors.New("is not valid UTF-8")
		}
		return text, nil
	}
	var number json.Number
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.UseNumber()
	if decoder.Decode(&number) == nil {
		return number.String(), nil
	}
	var flag bool
	if json.Unmarshal(raw, &flag) == nil {
		return strconv.FormatBool(flag), nil
	}
	return "", errors.New("is text, a number or true or false")
}

var patterns sync.Map // pattern → *regexp.Regexp

// fieldPattern is a field's pattern, compiled once. check has read each one already; one that does not
// compile matches nothing.
func fieldPattern(pattern string) *regexp.Regexp {
	if re, ok := patterns.Load(pattern); ok {
		return re.(*regexp.Regexp)
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		re = regexp.MustCompile(`^\b\B$`)
	}
	patterns.Store(pattern, re)
	return re
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// actionEnvNames are the variables of the app's environment an action gets: where the user's programs
// and their settings are, the locale, and what the system needs to start a program. Never anything of
// the app's own (its token, its port, forge's settings).
var actionEnvNames = map[string]bool{
	"PATH": true, "HOME": true, "USER": true, "LOGNAME": true, "LANG": true, "TZ": true,
	"TMPDIR": true, "TEMP": true, "TMP": true,
	"XDG_CONFIG_HOME": true, "XDG_DATA_HOME": true, "XDG_STATE_HOME": true, "XDG_CACHE_HOME": true,
	"XDG_RUNTIME_DIR": true, "XDG_CONFIG_DIRS": true, "XDG_DATA_DIRS": true,
	// A program that finds no settings where they usually are says that nobody is signed in, or asks who commits.
	"GH_CONFIG_DIR": true, "GLAB_CONFIG_DIR": true, "GIT_CONFIG_GLOBAL": true,
	// Some programs tell their makers how often they run. Who does not want that said so in one of these.
	"DO_NOT_TRACK": true, "OPENSPEC_TELEMETRY": true,
	// Windows: a program does not start, or finds no settings, without these.
	"SYSTEMROOT": true, "SYSTEMDRIVE": true, "WINDIR": true, "USERPROFILE": true, "APPDATA": true,
	"LOCALAPPDATA": true, "PROGRAMDATA": true, "PROGRAMFILES": true, "PROGRAMFILES(X86)": true,
	"PATHEXT": true, "COMSPEC": true, "HOMEDRIVE": true, "HOMEPATH": true,
}

// ActionEnv is an action's environment, from the app's: the names above, the LC_ ones, and the switches
// that keep the programs from asking anything or colouring their output. They speak English, whatever the
// computer's language is: an extension reads what they say, and knows it from trying them in English. (LC_ALL=C would
// do that too, and lose every letter that is not ASCII.)
func ActionEnv(environ []string) []string {
	var out []string
	for _, kv := range environ {
		name, _, ok := strings.Cut(kv, "=")
		if !ok || name == "" {
			continue
		}
		upper := name
		if runtime.GOOS == "windows" {
			upper = strings.ToUpper(name)
		}
		if actionEnvNames[upper] || strings.HasPrefix(upper, "LC_") {
			out = append(out, kv)
		}
	}
	return append(out, "LANGUAGE=en", "NO_COLOR=1", "GH_PROMPT_DISABLED=1", "GIT_TERMINAL_PROMPT=0")
}

// read runs a read at once: MaxReads of the extension at a time, until its time runs out, the call is
// cancelled or the app stops.
func (m *Manager) read(ctx context.Context, act Act) (ActResult, *CallError) {
	if ctx == nil {
		ctx = context.Background()
	}
	m.mu.Lock()
	if m.ended.Err() != nil {
		m.mu.Unlock()
		return ActResult{}, callError(KindUnavailable, "the app is stopping")
	}
	if m.reading[act.Key] >= MaxReads {
		m.mu.Unlock()
		return ActResult{}, callError(KindBusy, "%d actions of an extension run at once at most: wait for one to end", MaxReads)
	}
	m.reading[act.Key]++
	m.reads.Add(1)
	m.mu.Unlock()
	defer m.reads.Done()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer context.AfterFunc(m.ended, cancel)()
	defer func() {
		m.mu.Lock()
		if m.reading[act.Key]--; m.reading[act.Key] <= 0 {
			delete(m.reading, act.Key)
		}
		m.mu.Unlock()
	}()
	return m.runRead(ctx, act)
}

// printCodes is gh's option to print an answer as it is. From 2.97 on gh refuses one that holds a terminal's codes, such as
// the colours in a job's log, unless it is given.
const printCodes = "--allow-escape-sequences"

// runRead runs a read, and gives gh printCodes: what an action prints goes to a page or a tool, never to a terminal, where
// such codes could do harm. A gh from before 2.97 does not know the option and says so before it asks for anything. It is
// run without it then, and from then on, until it says that it wants it.
func (m *Manager) runRead(ctx context.Context, act Act) (ActResult, *CallError) {
	at := codesAt(act.Shown)
	if at == 0 {
		return runAct(ctx, act)
	}
	gh := act.Argv[0]
	m.mu.Lock()
	old := m.oldGH[gh]
	m.mu.Unlock()
	with := act
	with.Argv = slices.Insert(slices.Clone(act.Argv), at, printCodes)
	first, second, says := with, act, "unknown flag: "+printCodes
	if old {
		first, second, says = act, with, "pass "+printCodes
	}
	result, err := runAct(ctx, first)
	if err != nil || result.Code == 0 || !strings.Contains(result.Stderr, says) {
		return result, err
	}
	m.mu.Lock()
	m.oldGH[gh] = !old
	m.mu.Unlock()
	return runAct(ctx, second)
}

// codesAt is where printCodes goes in a line: after the command of gh that takes it, or 0 for a line without a use for it.
// JSON is never refused: gh writes the codes in it as letters.
func codesAt(line []string) int {
	if len(line) < 3 || programName(line[0]) != "gh" || hasAny(line, printCodes) {
		return 0
	}
	switch line[1] + " " + line[2] {
	case "pr diff", "gist view":
		return 3
	}
	if line[1] != "api" || hasAny(line[2:], "graphql", "--jq", "-q", "--template", "-t", "--silent") {
		return 0
	}
	return 2
}

// runAct runs an act and gives back what it printed.
func runAct(ctx context.Context, act Act) (ActResult, *CallError) {
	dir := act.Dir
	if dir == "" {
		empty, err := os.MkdirTemp("", "forge-dash-act-")
		if err != nil {
			return ActResult{}, callError(KindUnavailable, "no folder to run it in: %v", err)
		}
		defer os.RemoveAll(empty)
		dir = empty
	}
	cmd := exec.Command(act.Argv[0], act.Argv[1:]...)
	cmd.Dir = dir
	cmd.Env = act.Env
	if act.Stdin != nil {
		cmd.Stdin = bytes.NewReader(act.Stdin)
	}
	out := &capped{limit: MaxActOutput, full: make(chan struct{})}
	if act.Base64 {
		out.limit = MaxActBytes
	}
	cmd.Stdout = out.stream(&out.stdout)
	cmd.Stderr = out.stream(&out.stderr)
	cmd.WaitDelay = stopGrace
	proc.Group(cmd)
	proc.MSYSQuoting(cmd)
	if err := proc.Start(cmd); err != nil {
		return ActResult{}, callError(KindUnavailable, "%s did not start: %v", filepath.Base(act.Shown[0]), err)
	}
	done := make(chan struct{})
	waited := make(chan error, 1)
	go func() {
		waited <- proc.Wait(cmd)
		close(done)
	}()
	timer := time.NewTimer(act.Timeout)
	defer timer.Stop()
	var stopped *CallError
	select {
	case <-done:
	case <-timer.C:
		stopped = callError(KindTimeout, "%s did not end in %s", act.Shown[0], act.Timeout)
		proc.Stop(cmd, done, stopGrace)
	case <-ctx.Done():
		stopped = callError(KindCancelled, "the call was cancelled")
		proc.Stop(cmd, done, stopGrace)
	case <-out.full:
		proc.Stop(cmd, done, stopGrace)
	}
	err := <-waited
	if stopped != nil {
		return ActResult{}, stopped
	}
	result := ActResult{Code: 0, Truncated: out.truncated()}
	out.mu.Lock()
	if act.Base64 {
		data := base64.StdEncoding.EncodeToString(out.stdout.Bytes())
		result.Data = &data
	} else {
		result.Stdout = strings.ToValidUTF8(out.stdout.String(), "\uFFFD")
	}
	result.Stderr = strings.ToValidUTF8(out.stderr.String(), "\uFFFD")
	out.mu.Unlock()
	var exit *exec.ExitError
	switch {
	case err == nil:
	case errors.As(err, &exit):
		result.Code = exit.ExitCode()
	case result.Truncated:
		result.Code = -1
	default:
		return ActResult{}, callError(KindUnavailable, "%s: %v", act.Shown[0], err)
	}
	return result, nil
}

// capped keeps a program's two streams up to limit bytes in all, and says when it is full.
type capped struct {
	mu             sync.Mutex
	stdout, stderr bytes.Buffer
	size, limit    int
	cut            bool
	full           chan struct{}
}

func (c *capped) stream(into *bytes.Buffer) *cappedStream { return &cappedStream{c: c, into: into} }

func (c *capped) truncated() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.cut
}

type cappedStream struct {
	c    *capped
	into *bytes.Buffer
}

func (s *cappedStream) Write(p []byte) (int, error) {
	c := s.c
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.cut {
		return len(p), nil
	}
	room := c.limit - c.size
	if len(p) > room {
		s.into.Write(p[:room])
		c.size = c.limit
		c.cut = true
		close(c.full)
		return len(p), nil
	}
	s.into.Write(p)
	c.size += len(p)
	return len(p), nil
}

// NoAction is the refusal of an act call that names no declared action; the check says the same of
// a page that calls one.
func NoAction(name string) *CallError {
	return callError(KindInvalid, "there is no action %q in the manifest", clipText(name, 64)).
		at("/actions", "declare the action in the manifest's actions, or call one it declares")
}

// NoField is the refusal of an act call with a field its action does not declare.
func NoField(action, field string) *CallError {
	return callError(KindInvalid, "%s has no field %q", action, clipText(field, 64)).
		at(pointer("/actions", action)+"/fields", "declare the field in the action's fields, with a pattern, or leave it out")
}

func patternRefusal(action, field, pattern string) *CallError {
	return callError(KindInvalid, "the field %s does not match its pattern %s", field, pattern).
		at(pointer("/actions", action)+"/fields/"+field+"/pattern", "send a value the pattern matches, or widen the pattern to what the action can take")
}
