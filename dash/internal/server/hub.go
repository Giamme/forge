package server

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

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
//	server → page  {"type":"event","topic":"status","data":{...}}
//
// The server pings every PingEvery and drops a page that does not answer, or that reads too slowly to
// keep up; the page reconnects and subscribes again (web/src/lib/socket.ts).
type Hub struct {
	Hello     func() any
	PingEvery time.Duration

	mu       sync.Mutex
	clients  map[*client]struct{}
	retained map[string]json.RawMessage
	closed   bool
	wg       sync.WaitGroup
}

type envelope struct {
	Type   string          `json:"type"`
	Topic  string          `json:"topic,omitempty"`
	Topics []string        `json:"topics,omitempty"`
	Data   json.RawMessage `json:"data,omitempty"`
}

type client struct {
	conn   *websocket.Conn
	send   chan []byte
	topics map[string]bool // guarded by the hub's mu
	cancel context.CancelFunc
}

// NewHub returns an empty hub.
func NewHub() *Hub {
	return &Hub{PingEvery: 20 * time.Second, clients: map[*client]struct{}{}, retained: map[string]json.RawMessage{}}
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
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return // Accept has answered the request
	}
	conn.SetReadLimit(64 << 10)
	ctx, cancel := context.WithCancel(context.Background())
	c := &client{conn: conn, send: make(chan []byte, sendQueue), topics: map[string]bool{}, cancel: cancel}
	h.mu.Lock()
	if h.closed {
		h.mu.Unlock()
		cancel()
		_ = conn.Close(websocket.StatusGoingAway, "the app is stopping")
		return
	}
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
		h.mu.Unlock()
		cancel()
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
		h.mu.Lock()
		switch message.Type {
		case "subscribe":
			for _, topic := range message.Topics {
				if topic == "" || c.topics[topic] {
					continue
				}
				c.topics[topic] = true
				if raw, ok := h.retained[topic]; ok {
					event, _ := json.Marshal(envelope{Type: "event", Topic: topic, Data: raw})
					h.enqueue(c, event)
				}
			}
		case "unsubscribe":
			for _, topic := range message.Topics {
				delete(c.topics, topic)
			}
		}
		h.mu.Unlock()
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
