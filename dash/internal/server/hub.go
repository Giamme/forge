package server

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/coder/websocket"
)

// Hub is the one websocket the page keeps open. Everything live goes through it on topics: "status"
// (the app, forge and the data server) now; run data, command output and terminals in later slices.
//
// The protocol is JSON text messages:
//
//	server → page  {"type":"hello","data":{...}}                once, on connect
//	page → server  {"type":"subscribe","topics":["status"]}     the last event of each topic comes back at once
//	page → server  {"type":"unsubscribe","topics":["status"]}
//	page → server  {"type":"visibility","hidden":true}          the page's tab was hidden (false: shown)
//	page → server  {"type":"say","topic":"windows/frames","data":{...}}   to the app's other pages
//	server → page  {"type":"event","topic":"status","data":{...}}
//	server → page  {"type":"said","topic":"windows/frames","data":{...}}
//
// What a page says goes to every other page subscribed to its topic, which begins with "windows/", and is not
// kept: the app's windows talk to each other that way, in whichever browser they are (web/src/lib/windows.ts).
//
// RunnerTopic is the one topic whose event differs per page: {"on":true} goes to the page that runs the
// extensions' background pages, {"on":false} to the others. Of the pages subscribed to it, the one
// connected first is the runner; when it leaves, the next oldest takes over and is told.
//
// A stream topic (PublishStream) keeps a snapshot for pages that subscribe later and sends the pages
// already subscribed only the change: the live run data (internal/live) is sent that way.
//
// The server pings every PingEvery and drops a page that does not answer, or that reads too slowly to
// keep up; the page reconnects and subscribes again (web/src/lib/socket.ts). It connects to /app/ws?page=MARK, with a
// mark of its own that it keeps for as long as it lives: by that the server knows it from one that took its place (Gone).
type Hub struct {
	Hello     func() any
	PingEvery time.Duration
	// PageAway is how long a page may have no connection before it is taken for gone.
	PageAway time.Duration
	// OnSubscribe, when set, is told each topic a page subscribed to, outside the hub's lock.
	OnSubscribe func(topic string)
	// OnVisibility, when set, is told that a page's tab was shown or hidden, outside the hub's lock.
	OnVisibility func()

	mu       sync.Mutex
	clients  map[*client]struct{}
	retained map[string]json.RawMessage
	closed   bool
	wg       sync.WaitGroup
	joined   int64   // clients connected so far: each client's seq
	runner   *client // the page that runs the background pages (RunnerTopic)
}

// RunnerTopic tells each page whether it runs the extensions' background pages: {"on": bool}.
const RunnerTopic = "background-runner"

type envelope struct {
	Type   string          `json:"type"`
	Topic  string          `json:"topic,omitempty"`
	Topics []string        `json:"topics,omitempty"`
	Data   json.RawMessage `json:"data,omitempty"`
	Hidden *bool           `json:"hidden,omitempty"`
}

type client struct {
	conn   *websocket.Conn
	send   chan []byte
	topics map[string]bool // guarded by the hub's mu
	hidden bool            // the page's tab is hidden; guarded by the hub's mu
	cancel context.CancelFunc
	seq    int64  // the order it connected in
	page   string // its mark, or "" for one that names none
}

// NewHub returns an empty hub.
func NewHub() *Hub {
	return &Hub{PingEvery: 20 * time.Second, PageAway: 10 * time.Second, clients: map[*client]struct{}{}, retained: map[string]json.RawMessage{}}
}

const sendQueue = 256

// Publish sends data to every page subscribed to topic, and keeps it as the topic's last event.
func (h *Hub) Publish(topic string, data any) {
	raw, err := json.Marshal(data)
	if err != nil {
		return
	}
	message, _ := json.Marshal(envelope{Type: "event", Topic: topic, Data: raw})
	h.mu.Lock()
	defer h.mu.Unlock()
	h.retained[topic] = raw
	for c := range h.clients {
		if c.topics[topic] {
			h.enqueue(c, message)
		}
	}
}

// PublishStream keeps retained as the topic's event for pages that subscribe from now on, and sends
// change to the pages subscribed already. Both are taken in one step, so a page sees the snapshot or
// the change that follows the snapshot it has, never a change it cannot apply.
func (h *Hub) PublishStream(topic string, retained, change any) {
	snapshot, err := json.Marshal(retained)
	if err != nil {
		return
	}
	delta, err := json.Marshal(change)
	if err != nil {
		return
	}
	message, _ := json.Marshal(envelope{Type: "event", Topic: topic, Data: delta})
	h.mu.Lock()
	defer h.mu.Unlock()
	h.retained[topic] = snapshot
	for c := range h.clients {
		if c.topics[topic] {
			h.enqueue(c, message)
		}
	}
}

// SendRunner sends data on topic to the page that runs the background pages, when it is subscribed to
// topic, and to no other page; nothing is kept for pages to come. It says whether a page got it, and that page's mark.
func (h *Hub) SendRunner(topic string, data any) (page string, sent bool) {
	raw, err := json.Marshal(data)
	if err != nil {
		return "", false
	}
	message, _ := json.Marshal(envelope{Type: "event", Topic: topic, Data: raw})
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.runner
	if c == nil || !c.topics[topic] {
		return "", false
	}
	if _, still := h.clients[c]; !still {
		return "", false
	}
	h.enqueue(c, message)
	return c.page, true
}

// Gone is closed once the page of this mark is gone for good: its window was closed, or the system ended it, as it does
// when memory runs short. A page that only lost its connection is back well before PageAway, still at what it was at.
func (h *Hub) Gone(ctx context.Context, page string) <-chan struct{} {
	gone := make(chan struct{})
	if page == "" {
		return gone // nobody can tell
	}
	go func() {
		const looks = 10
		tick := time.NewTicker(h.PageAway / looks)
		defer tick.Stop()
		for missed := 0; missed < looks; {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
			}
			if missed++; h.connected(page) {
				missed = 0
			}
		}
		close(gone)
	}()
	return gone
}

func (h *Hub) connected(page string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.page == page {
			return true
		}
	}
	return false
}

// Forget drops a topic's retained event: the next page to subscribe waits for a fresh one.
func (h *Hub) Forget(topic string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.retained, topic)
}

// Subscribed is how many pages are subscribed to each topic that has any.
func (h *Hub) Subscribed() map[string]int {
	h.mu.Lock()
	defer h.mu.Unlock()
	counts := map[string]int{}
	for c := range h.clients {
		for topic := range c.topics {
			counts[topic]++
		}
	}
	return counts
}

// AllHidden says whether every connected page has its tab hidden (false with no page).
func (h *Hub) AllHidden() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.clients) == 0 {
		return false
	}
	for c := range h.clients {
		if !c.hidden {
			return false
		}
	}
	return true
}

// enqueue never blocks: a page that cannot keep up is dropped, and gets the last event of each topic
// when it reconnects. Called with mu held.
func (h *Hub) enqueue(c *client, message []byte) {
	select {
	case c.send <- message:
	default:
		c.cancel()
	}
}

// Clients is the number of connected pages.
func (h *Hub) Clients() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients)
}

// ServeHTTP upgrades the request and serves the page until it goes. The server's checks (token,
// origin) have already passed; Accept checks the origin against the host once more.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := accept(w, r)
	if err != nil {
		return // Accept has answered the request
	}
	conn.SetReadLimit(1 << 20)
	ctx, cancel := context.WithCancel(context.Background())
	c := &client{conn: conn, send: make(chan []byte, sendQueue), topics: map[string]bool{}, cancel: cancel, page: r.URL.Query().Get("page")}
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		cancel()
		_ = conn.Close(websocket.StatusGoingAway, "the app is stopping")
		return
	}
	h.joined++
	c.seq = h.joined
	h.clients[c] = struct{}{}
	h.wg.Add(1)
	if h.Hello != nil {
		raw, _ := json.Marshal(h.Hello())
		hello, _ := json.Marshal(envelope{Type: "hello", Data: raw})
		h.enqueue(c, hello)
	}
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(h.clients, c)
		h.elect()
		onVisibility := h.OnVisibility
		h.mu.Unlock()
		cancel()
		if onVisibility != nil {
			onVisibility() // the pages left may all be hidden now, or there may be none
		}
		h.wg.Done()
	}()
	go h.write(ctx, c)
	h.read(ctx, c)
	_ = conn.Close(websocket.StatusNormalClosure, "")
}

func (h *Hub) read(ctx context.Context, c *client) {
	for {
		kind, data, err := c.conn.Read(ctx)
		if err != nil {
			c.cancel()
			return
		}
		if kind != websocket.MessageText {
			continue
		}
		var message envelope
		if json.Unmarshal(data, &message) != nil {
			continue
		}
		var subscribed []string
		visibility := false
		h.mu.Lock()
		switch message.Type {
		case "subscribe":
			for _, topic := range message.Topics {
				if topic == "" || len(topic) > maxTopic || c.topics[topic] || len(c.topics) >= maxTopics {
					continue
				}
				c.topics[topic] = true
				subscribed = append(subscribed, topic)
				if topic == RunnerTopic {
					if !h.elect() {
						h.tellRunner(c, c == h.runner)
					}
					continue
				}
				if raw, ok := h.retained[topic]; ok {
					event, _ := json.Marshal(envelope{Type: "event", Topic: topic, Data: raw})
					h.enqueue(c, event)
				}
			}
		case "unsubscribe":
			for _, topic := range message.Topics {
				delete(c.topics, topic)
				if topic == RunnerTopic {
					h.elect()
				}
			}
		case "say":
			if strings.HasPrefix(message.Topic, windowsPrefix) && len(message.Topic) <= maxTopic && len(message.Data) > 0 {
				h.pass(c, message.Topic, message.Data)
			}
		case "visibility":
			if message.Hidden != nil && c.hidden != *message.Hidden {
				c.hidden = *message.Hidden
				visibility = true
			}
		}
		onSubscribe, onVisibility := h.OnSubscribe, h.OnVisibility
		h.mu.Unlock()
		if onSubscribe != nil {
			for _, topic := range subscribed {
				onSubscribe(topic)
			}
		}
		if visibility && onVisibility != nil {
			onVisibility()
		}
	}
}

// A page names its topics; these bound what one page can make the hub keep.
const (
	maxTopic  = 200
	maxTopics = 256
)

// windowsPrefix begins the topics on which the app's pages talk to each other: none that the server sends on.
const windowsPrefix = "windows/"

// pass hands what one page says to the others that listen. A page whose queue fills up misses it: what a window says to
// another is never worth its connection. Called with mu held.
func (h *Hub) pass(from *client, topic string, data json.RawMessage) {
	message, err := json.Marshal(envelope{Type: "said", Topic: topic, Data: data})
	if err != nil {
		return
	}
	for c := range h.clients {
		if c != from && c.topics[topic] && len(c.send) < sendQueue/2 {
			h.enqueue(c, message)
		}
	}
}

func (h *Hub) write(ctx context.Context, c *client) {
	ping := time.NewTicker(h.PingEvery)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			_ = c.conn.CloseNow()
			return
		case message := <-c.send:
			writeCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.conn.Write(writeCtx, websocket.MessageText, message)
			cancel()
			if err != nil {
				c.cancel()
				_ = c.conn.CloseNow()
				return
			}
		case <-ping.C:
			pingCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.conn.Ping(pingCtx)
			cancel()
			if err != nil {
				c.cancel()
				_ = c.conn.CloseNow()
				return
			}
		}
	}
}

// Close tells every page the app is stopping and waits (briefly) for them to go.
func (h *Hub) Close() {
	h.mu.Lock()
	h.closed = true
	clients := make([]*client, 0, len(h.clients))
	for c := range h.clients {
		clients = append(clients, c)
	}
	h.mu.Unlock()
	for _, c := range clients {
		go func(c *client) {
			_ = c.conn.Close(websocket.StatusGoingAway, "the app is stopping")
			c.cancel()
		}(c)
	}
	done := make(chan struct{})
	go func() {
		h.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
	}
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	body, err := json.Marshal(value)
	if err != nil {
		status, body = http.StatusInternalServerError, []byte(`{"error":"internal error"}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// sentence is an error as a person reads it in a notice: with a capital and a full stop.
func sentence(err error) string {
	text := err.Error()
	first, size := utf8.DecodeRuneInString(text)
	text = string(unicode.ToUpper(first)) + text[size:]
	if !strings.HasSuffix(text, ".") {
		text += "."
	}
	return text
}

// elect names the runner of the background pages: the oldest page subscribed to RunnerTopic. When it
// changes, the page that stops (if it is still there) and the page that starts are told; elect says
// whether it changed. Called with mu held.
func (h *Hub) elect() bool {
	var next *client
	for c := range h.clients {
		if c.topics[RunnerTopic] && (next == nil || c.seq < next.seq) {
			next = c
		}
	}
	if next == h.runner {
		return false
	}
	if old := h.runner; old != nil {
		if _, still := h.clients[old]; still && old.topics[RunnerTopic] {
			h.tellRunner(old, false)
		}
	}
	h.runner = next
	if next != nil {
		h.tellRunner(next, true)
	}
	return true
}

// tellRunner sends c its role. Called with mu held.
func (h *Hub) tellRunner(c *client, on bool) {
	data := json.RawMessage(`{"on":false}`)
	if on {
		data = json.RawMessage(`{"on":true}`)
	}
	message, _ := json.Marshal(envelope{Type: "event", Topic: RunnerTopic, Data: data})
	h.enqueue(c, message)
}
