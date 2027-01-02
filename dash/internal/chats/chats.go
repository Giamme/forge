// Package chats is the app's side of the planning chat (Start a run): a talk with a model the user picks
// about what a run should do, before forge plans it. forge keeps each chat (`forge run chat`, in forge's
// data folder): the app lists them, sends the user's messages and has the model draft the run's goal from
// the talk, which New run then plans as any goal.
//
// Each answer is one read-only dispatch in the repository, written by a process of its own (`say
// --detach`), so closing the app while the model answers loses nothing. A chat's key is the first 12 hex
// digits of the SHA-1 of its folder's real path, as a run's.
//
// An extension's chat is one of these with a Setup: an agent of the extension's own answers it, with the
// extension's tools (round 2 of the extensions plan, Contract 8).
package chats

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// Topic says a chat was made, changed or removed by the app: the page reads the list again, and the chat.
const Topic = "chats"

// Changed is what the topic carries.
type Changed struct {
	At  int64  `json:"at"` // epoch milliseconds
	Key string `json:"key"`
}

// MaxText is the most characters one message may hold (forge_chat.MAX_TEXT).
const MaxText = 32000

// MaxRepos is the most repositories that one run works in (forge_repos.MOST).
const MaxRepos = 12

// Fresh is how long one answer of `forge run chat list` serves.
const Fresh = time.Second

// Wait is how long one forge chat command may take: each returns once its process started.
const Wait = 60 * time.Second

var (
	spec = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._@/+:-]{0,199}$`)
	said = regexp.MustCompile(`^forge run chat [a-z_]+: `) // how forge starts a refusal
)

var (
	// ErrUnknown: no chat has this key.
	ErrUnknown = errors.New("this chat is not there: it was removed, or forge's data folder moved")
	// ErrUnavailable: the app found no forge to run.
	ErrUnavailable = errors.New("forge was not found, so the app cannot chat")
)

// Invalid is a request the app refuses before forge runs: 400.
type Invalid struct{ Detail string }

func (e *Invalid) Error() string { return e.Detail }

// Refused is forge's refusal (exit 3): the model is still answering, the repository says never-send, or
// there is nothing to draft a goal from. Chat is the chat as forge printed it.
type Refused struct {
	Detail string
	Chat   json.RawMessage
}

func (e *Refused) Error() string { return e.Detail }

// Failed is forge failing otherwise: what it said on its standard error.
type Failed struct{ Detail string }

func (e *Failed) Error() string { return e.Detail }

// Forge runs `forge ARGS...` with stdin, and answers its standard output, the end of its standard error
// and its exit code. An error means it could not run, or gave no answer in time.
type Forge func(ctx context.Context, timeout time.Duration, stdin string, args ...string) (stdout, stderr string, code int, err error)

// Options configure a Manager.
type Options struct {
	Forge   Forge // nil: forge was not found
	Publish func(topic string, data any)
	// Answered is told of each answer that came, or did not, in a chat of Start a run, and Gone of each chat that was
	// removed.
	Answered func(Answer)
	Gone     func(key string)
	Now      func() time.Time
}

// Manager lists the chats and acts on them through forge.
type Manager struct {
	opts    Options
	mu      sync.Mutex
	at      time.Time            // when list was read
	list    []json.RawMessage    // forge's list, each with its key
	told    int                  // how often the list was forgotten, for a change
	dirs    map[string]string    // key -> folder, from the latest list
	busy    map[string]bool      // keys with a command on its way
	waiting map[string]time.Time // keys whose model is at work -> when forge was last asked about it
	gate    chan struct{}        // one list read at a time
}

// New makes a Manager.
func New(opts Options) *Manager {
	if opts.Publish == nil {
		opts.Publish = func(string, any) {}
	}
	if opts.Answered == nil {
		opts.Answered = func(Answer) {}
	}
	if opts.Gone == nil {
		opts.Gone = func(string) {}
	}
	if opts.Now == nil {
		opts.Now = time.Now
	}
	return &Manager{opts: opts, dirs: map[string]string{}, busy: map[string]bool{}, waiting: map[string]time.Time{}, gate: make(chan struct{}, 1)}
}

// Key is a chat's key: the first 12 hex digits of the SHA-1 of its folder's real path.
func Key(dir string) string {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		real = dir
	}
	if abs, err := filepath.Abs(real); err == nil {
		real = abs
	}
	sum := sha1.Sum([]byte(real))
	return hex.EncodeToString(sum[:])[:12]
}

// List is every chat forge keeps, newest first, without their messages. All who ask at once share one reading.
func (m *Manager) List(ctx context.Context) ([]json.RawMessage, error) {
	if m.opts.Forge == nil {
		return nil, ErrUnavailable
	}
	select {
	case m.gate <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-m.gate }()
	m.mu.Lock()
	if m.list != nil && m.opts.Now().Sub(m.at) < Fresh {
		list := m.list
		m.mu.Unlock()
		return list, nil
	}
	told := m.told
	m.mu.Unlock()
	out, err := m.run(ctx, "", "list")
	if err != nil {
		return nil, err
	}
	var body struct {
		Chats []map[string]any `json:"chats"`
	}
	if err := json.Unmarshal(out, &body); err != nil {
		return nil, &Failed{Detail: "forge run chat list: its answer is not a list of chats"}
	}
	list := make([]json.RawMessage, 0, len(body.Chats))
	dirs := map[string]string{}
	var working []string // also those that the app asked before it was closed
	for _, chat := range body.Chats {
		dir, _ := chat["chat_dir"].(string)
		if dir == "" {
			continue
		}
		key := Key(dir)
		chat["key"] = key
		dirs[key] = dir
		if state, _ := chat["state"].(string); state != "" && state != "idle" {
			working = append(working, key)
		}
		data, err := json.Marshal(chat)
		if err == nil {
			list = append(list, data)
		}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.told != told {
		maps.Copy(m.dirs, dirs) // a chat changed meanwhile: whoever asks next reads the list again
		return list, nil
	}
	m.list, m.dirs, m.at = list, dirs, m.opts.Now()
	for _, key := range working {
		if _, known := m.waiting[key]; !known {
			m.waiting[key] = m.at
		}
	}
	return list, nil
}

// dir is the folder of the chat with this key.
func (m *Manager) dir(ctx context.Context, key string) (string, error) {
	m.mu.Lock()
	dir, ok := m.dirs[key]
	m.mu.Unlock()
	if ok {
		return dir, nil
	}
	m.drop()
	if _, err := m.List(ctx); err != nil {
		return "", err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if dir, ok := m.dirs[key]; ok {
		return dir, nil
	}
	return "", ErrUnknown
}

// Dir is the folder of the chat with this key, empty when there is none any more: for the run that is planned from its goal.
func (m *Manager) Dir(ctx context.Context, key string) (string, error) {
	dir, err := m.dir(ctx, key)
	if errors.Is(err, ErrUnknown) {
		return "", nil
	}
	return dir, err
}

// drop forgets the list, and the one that is being read: the next List reads it again.
func (m *Manager) drop() {
	m.mu.Lock()
	m.list = nil
	m.told++
	m.mu.Unlock()
}

// Show is one chat, with the last events of the answer on its way.
func (m *Manager) Show(ctx context.Context, key string, events int) (json.RawMessage, error) {
	dir, err := m.dir(ctx, key)
	if err != nil {
		return nil, err
	}
	out, err := m.run(ctx, "", "show", dir, "--events", strconv.Itoa(events))
	if err != nil {
		return nil, err
	}
	return withKey(out, key), nil
}

// New makes a chat about repos with model and, when the message has words, sends it as the first one. The model is
// started in the first of them and reads them all: more than one is a talk about a run that changes several.
func (m *Manager) New(ctx context.Context, repos []string, model string, first Message) (json.RawMessage, error) {
	if len(repos) == 0 {
		repos = []string{""}
	}
	if err := checkRepos(repos); err != nil {
		return nil, err
	}
	if err := checkModel(model, true); err != nil {
		return nil, err
	}
	if first.Text != "" {
		if err := first.check(); err != nil {
			return nil, err
		}
	}
	args := append(append([]string{"new"}, Message{Repos: repos}.flags()...), "--model", model)
	if first.Text == "" && first.Setup != nil {
		files, err := Message{Setup: first.Setup}.files()
		if err != nil {
			return nil, err
		}
		defer files.remove()
		args = append(args, files.args...)
	}
	out, err := m.run(ctx, "", args...)
	if err != nil {
		return nil, err
	}
	var made struct {
		Dir string `json:"chat_dir"`
	}
	if json.Unmarshal(out, &made) != nil || made.Dir == "" {
		return nil, &Failed{Detail: "forge run chat new: its answer names no chat"}
	}
	key := Key(made.Dir)
	m.drop()
	m.mu.Lock()
	m.dirs[key] = made.Dir
	m.mu.Unlock()
	if first.Text == "" {
		m.changed(key)
		return withKey(out, key), nil
	}
	return m.Say(ctx, key, first)
}

// Say sends the user's message; the model answers in the background.
func (m *Manager) Say(ctx context.Context, key string, message Message) (json.RawMessage, error) {
	if err := message.check(); err != nil {
		return nil, err
	}
	message.Setup, message.Knows = message.Setup.in(key), message.Knows.in(key)
	files, err := message.files()
	if err != nil {
		return nil, err
	}
	defer files.remove() // forge has copied what it keeps once say answers
	flags := append([]string{"--text-file", "-", "--detach"}, files.args...)
	return m.act(ctx, key, message.Text, "say", append(flags, message.flags()...)...)
}

// Goal has the model draft the run's goal from the talk, in the background. Of on, only the model and the repositories
// count.
func (m *Manager) Goal(ctx context.Context, key string, on Message) (json.RawMessage, error) {
	if err := checkOn(on); err != nil {
		return nil, err
	}
	return m.act(ctx, key, "", "goal", append([]string{"--detach"}, Message{Model: on.Model, Repos: on.Repos}.flags()...)...)
}

// Retry has the model do the last thing again, after it failed or was stopped: answer the user's last
// message, or draft the goal. Of again, only the model, the repositories, who answers with what, and the time it may take count.
func (m *Manager) Retry(ctx context.Context, key string, again Message) (json.RawMessage, error) {
	if err := checkOn(again); err != nil {
		return nil, err
	}
	files, err := Message{Setup: again.Setup.in(key), Knows: again.Knows.in(key)}.files()
	if err != nil {
		return nil, err
	}
	defer files.remove()
	again.Reads = nil // the message that is answered again has its own
	flags := append([]string{"--detach"}, files.args...)
	return m.act(ctx, key, "", "retry", append(flags, again.flags()...)...)
}

// Hand says who answers from now on: who setup names, or forge itself when it is nil. Nothing is sent.
func (m *Manager) Hand(ctx context.Context, key string, setup *Setup) (json.RawMessage, error) {
	files, err := Message{Setup: setup.in(key)}.files()
	if err != nil {
		return nil, err
	}
	defer files.remove()
	return m.act(ctx, key, "", "hand", files.args...)
}

// Stop stops the answer on its way.
func (m *Manager) Stop(ctx context.Context, key string) (json.RawMessage, error) {
	return m.act(ctx, key, "", "stop")
}

// Remove removes the chat, stopping its answer first.
func (m *Manager) Remove(ctx context.Context, key string) error {
	_, err := m.act(ctx, key, "", "rm")
	if err == nil {
		m.mu.Lock()
		delete(m.dirs, key)
		delete(m.waiting, key)
		m.mu.Unlock()
		m.opts.Gone(key)
	}
	return err
}

// act runs `forge run chat VERB DIR FLAGS...` for the chat with this key, one at a time per chat.
func (m *Manager) act(ctx context.Context, key, stdin, verb string, flags ...string) (json.RawMessage, error) {
	dir, err := m.dir(ctx, key)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	if m.busy[key] {
		m.mu.Unlock()
		return nil, &Refused{Detail: "the app is already sending something to this chat: wait for it"}
	}
	m.busy[key] = true
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		delete(m.busy, key)
		m.mu.Unlock()
	}()
	out, err := m.run(ctx, stdin, append([]string{verb, dir}, flags...)...)
	m.changed(key)
	if err != nil {
		return nil, err
	}
	if verb == "say" || verb == "goal" || verb == "retry" {
		m.await(key, m.opts.Now())
	}
	return withKey(out, key), nil
}

// run runs `forge run chat ARGS...` and answers its JSON. Each takes a moment, and comes to its end when the page that
// asked no longer waits: a message is not half sent then, and a list serves whoever asks next.
func (m *Manager) run(ctx context.Context, stdin string, args ...string) (json.RawMessage, error) {
	if m.opts.Forge == nil {
		return nil, ErrUnavailable
	}
	out, errs, code, err := m.opts.Forge(context.WithoutCancel(ctx), Wait, stdin, append([]string{"run", "chat"}, args...)...)
	said := lastLine(errs)
	switch {
	case err != nil:
		return nil, &Failed{Detail: firstOf(said, fmt.Sprintf("forge run chat %s: %v", args[0], err))}
	case code == 3:
		var body struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal([]byte(out), &body)
		return nil, &Refused{Detail: firstOf(body.Error, said, "forge refused"), Chat: rawOrNil(out)}
	case code == 2 && strings.Contains(said, "is not a chat"):
		return nil, ErrUnknown
	case code != 0:
		return nil, &Failed{Detail: firstOf(said, fmt.Sprintf("forge run chat %s ended with exit %d", args[0], code))}
	case !json.Valid([]byte(out)):
		return nil, &Failed{Detail: fmt.Sprintf("forge run chat %s: its answer is not JSON", args[0])}
	}
	return json.RawMessage(out), nil
}

func (m *Manager) changed(key string) {
	m.drop()
	m.opts.Publish(Topic, Changed{At: m.opts.Now().UnixMilli(), Key: key})
}

// checkOn checks what a talk goes on with where nothing is said in it: the model and the repositories.
func checkOn(m Message) error {
	if err := checkModel(m.Model, false); err != nil {
		return err
	}
	return checkRepos(m.Repos)
}

func checkRepos(repos []string) error {
	if len(repos) > MaxRepos {
		return &Invalid{Detail: fmt.Sprintf("a run works in at most %d repositories", MaxRepos)}
	}
	for _, repo := range repos {
		switch {
		case strings.TrimSpace(repo) == "":
			return &Invalid{Detail: "repo must not be empty: the folder of the repository to talk about"}
		case !filepath.IsAbs(repo) || strings.ContainsRune(repo, 0) || utf8.RuneCountInString(repo) > 4096:
			return &Invalid{Detail: "repo must be an absolute path"}
		}
	}
	return nil
}

func checkModel(model string, required bool) error {
	switch {
	case model == "" && !required:
		return nil
	case model == "":
		return &Invalid{Detail: "model must not be empty: the model to talk with (alias[:effort[:harness]])"}
	case !spec.MatchString(model):
		return &Invalid{Detail: "model is not a model spec (alias[:effort[:harness]])"}
	}
	return nil
}

func checkText(text string) error {
	switch {
	case strings.ContainsRune(text, 0):
		return &Invalid{Detail: "the message must not contain a NUL"}
	case strings.TrimSpace(text) == "":
		return &Invalid{Detail: "the message is empty"}
	case utf8.RuneCountInString(text) > MaxText:
		return &Invalid{Detail: fmt.Sprintf("a message is at most %d characters", MaxText)}
	}
	return nil
}

func withKey(out json.RawMessage, key string) json.RawMessage {
	var body map[string]any
	if json.Unmarshal(out, &body) != nil {
		return out
	}
	body["key"] = key
	data, err := json.Marshal(body)
	if err != nil {
		return out
	}
	return data
}

func rawOrNil(out string) json.RawMessage {
	if json.Valid([]byte(out)) {
		return json.RawMessage(out)
	}
	return nil
}

func lastLine(text string) string {
	lines := strings.Split(strings.TrimSpace(text), "\n")
	return said.ReplaceAllString(strings.TrimSpace(lines[len(lines)-1]), "")
}

func firstOf(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}
