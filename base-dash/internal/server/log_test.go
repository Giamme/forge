package server

import (
	"log"
	"strings"
	"sync"
	"testing"
	"time"
)

// lockedLog is a log the server writes from its own goroutines while the test reads it.
type lockedLog struct {
	mu   sync.Mutex
	text strings.Builder
}

func (l *lockedLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.text.Write(p)
}

func (l *lockedLog) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.text.String()
}

// The request log has the method, the path and the status: never the query, which can hold the link's
// token, nor the cookie or the header that carry it.
func TestTheRequestLogHoldsNoToken(t *testing.T) {
	written := &lockedLog{}
	f := newFixture(t, nil, func(o *Options) {
		o.LogRequests = true
		o.Logger = log.New(written, "", 0)
	})
	f.do(t, "GET", "/runs?token="+token+"&view=plan", nil, "")
	f.do(t, "GET", "/app/status", map[string]string{"Cookie": f.cookie()}, "")
	f.do(t, "GET", "/app/status", map[string]string{TokenHeader: token}, "")
	f.do(t, "GET", "/?token=wrong-"+token, nil, "")
	deadline := time.Now().Add(5 * time.Second)
	for strings.Count(written.String(), "\n") < 4 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	text := written.String()
	if strings.Count(text, "\n") < 4 || !strings.Contains(text, "GET /runs 303") || !strings.Contains(text, "GET /app/status 200") {
		t.Fatalf("the log: %q", text)
	}
	if strings.Contains(text, token) || strings.Contains(text, "token=") {
		t.Fatalf("the log holds the token: %q", text)
	}
}
