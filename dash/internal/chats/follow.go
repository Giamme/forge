package chats

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"time"

	"github.com/Giamme/forge/dash/internal/paths"
)

// A model takes minutes over an answer, and whoever asked is elsewhere by then. The app follows what it asked for to
// its end, and tells of it (Options.Answered).

const (
	// followEvery: how often the chats that wait for an answer are looked at, for the file that forge writes as one comes.
	followEvery = 2 * time.Second
	// askEvery: how often forge is asked about a chat that it wrote nothing to. Something may have ended the answer.
	askEvery = 30 * time.Second
)

// Looked begins the topic a page is subscribed to while the person has a chat in front of them: "chat:" and its key.
const Looked = "chat:"

// Answer is what came of something a chat's model was asked.
type Answer struct {
	Key    string
	Title  string // the chat's
	Repo   string // its folder, or the names of several
	Goal   bool   // it was asked to draft the run's goal
	Failed bool   // nothing came
	Text   string // what the model wrote, in Markdown, or in a sentence why nothing came
	At     time.Time
}

// Follow watches the chats that wait for an answer until ctx is done, and tells of each answer that comes, or does not.
func (m *Manager) Follow(ctx context.Context) {
	tick := time.NewTicker(followEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			m.follow(ctx)
		}
	}
}

// follow looks once at each chat that waits.
func (m *Manager) follow(ctx context.Context) {
	m.mu.Lock()
	waiting, dirs := maps.Clone(m.waiting), maps.Clone(m.dirs)
	m.mu.Unlock()
	for key, asked := range waiting {
		now := m.opts.Now()
		wrote, there := modified(filepath.Join(dirs[key], "chat.json"))
		if now.Sub(asked) < askEvery && !(there && wrote.After(asked.Add(-time.Second))) {
			continue
		}
		m.await(key, now)
		out, err := m.Show(ctx, key, 0)
		if errors.Is(err, ErrUnknown) {
			m.answered(key, now)
			continue
		}
		var chat struct {
			Title string       `json:"title"`
			Repo  string       `json:"repo"`
			Repos []paths.Repo `json:"repos"`
			State string       `json:"state"`
			About *struct {
				Extension string `json:"extension"`
			} `json:"about"`
			Messages []struct {
				Role  string  `json:"role"`
				Kind  string  `json:"kind"`
				Text  string  `json:"text"`
				Asked string  `json:"asked"`
				At    float64 `json:"at"` // epoch seconds
			} `json:"messages"`
		}
		if err != nil || json.Unmarshal(out, &chat) != nil || chat.State != "idle" || !m.answered(key, now) {
			continue
		}
		m.changed(key)
		if chat.About != nil && chat.About.Extension != "" || len(chat.Messages) == 0 {
			continue // an extension tells of its own chats
		}
		last := chat.Messages[len(chat.Messages)-1]
		if last.Role != "assistant" || last.Kind == "stopped" { // the user stopped it
			continue
		}
		m.opts.Answered(Answer{Key: key, Title: chat.Title, Repo: paths.Where(chat.Repo, chat.Repos), Goal: last.Kind == "goal" || last.Asked == "goal",
			Failed: last.Kind == "error", Text: last.Text, At: time.UnixMilli(int64(last.At * 1000))})
	}
}

// Waiting is how many chats wait for an answer now.
func (m *Manager) Waiting() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.waiting)
}

// await keeps that a chat waits for an answer, and when forge was last asked about it.
func (m *Manager) await(key string, asked time.Time) {
	m.mu.Lock()
	m.waiting[key] = asked
	m.mu.Unlock()
}

// answered forgets that a chat waits, unless it was asked something else since forge was asked about it.
func (m *Manager) answered(key string, asked time.Time) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.waiting[key].Equal(asked) {
		return false
	}
	delete(m.waiting, key)
	return true
}

// modified is when a file was last written, if it is there.
func modified(path string) (time.Time, bool) {
	info, err := os.Stat(path)
	if err != nil {
		return time.Time{}, false
	}
	return info.ModTime(), true
}
