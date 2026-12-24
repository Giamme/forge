package server

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/layouts"
)

type layoutsAnswer struct {
	Layouts  []layouts.Layout `json:"layouts"`
	ReadOnly bool             `json:"read_only"`
}

func TestLayoutsAreSavedAndSentToOtherWindows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "layouts.json")
	store, _ := layouts.Open(path)
	f := newFixture(t, nil, func(o *Options) { o.Layouts = store })
	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, "Cookie": {f.cookie()}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	read(t, conn) // hello
	send(t, conn, envelope{Type: "subscribe", Topics: []string{"layouts"}})

	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	response := f.do(t, "PUT", "/app/layouts/u-abc123", headers, `{"name": " Review mine ", "panels": 1, "arrangement": {"grid": {"root": {}}}}`)
	data, _ := io.ReadAll(response.Body)
	var saved layouts.Layout
	if response.StatusCode != 200 || json.Unmarshal(data, &saved) != nil || saved.Name != "Review mine" || saved.Saved == 0 {
		t.Fatalf("PUT: %d %s", response.StatusCode, data)
	}
	var event layoutsAnswer
	if got := read(t, conn); got.Topic != "layouts" || json.Unmarshal(got.Data, &event) != nil || len(event.Layouts) != 1 {
		t.Fatalf("event %+v", got)
	}

	// A restart reads it back.
	again, note := layouts.Open(path)
	if note != "" || len(again.List()) != 1 || string(again.List()[0].Arrangement) != `{"grid":{"root":{}}}` {
		t.Fatalf("after a restart: %q %+v", note, again.List())
	}

	for _, bad := range []struct {
		path, body string
		status     int
	}{
		{"/app/layouts/U-ABC", `{"name": "x", "panels": 1, "arrangement": {}}`, 400},
		{"/app/layouts/u-def456", `{"name": "review MINE", "panels": 1, "arrangement": {}}`, 409},
		{"/app/layouts/u-def456", `{"name": "", "panels": 1, "arrangement": {}}`, 400},
		{"/app/layouts/u-def456", `{"name": "x", "panels": 1, "arrangement": [1]}`, 400},
		{"/app/layouts/u-def456", `{"name": "x", "panels": 0, "arrangement": {}}`, 400},
		{"/app/layouts/u-def456", `not json`, 400},
	} {
		response := f.do(t, "PUT", bad.path, headers, bad.body)
		if body, _ := io.ReadAll(response.Body); response.StatusCode != bad.status || !strings.Contains(string(body), "not saved") {
			t.Fatalf("PUT %s %s: %d %s", bad.path, bad.body, response.StatusCode, body)
		}
	}

	response = f.do(t, "GET", "/app/layouts", map[string]string{TokenHeader: token}, "")
	var listed layoutsAnswer
	if data, _ := io.ReadAll(response.Body); json.Unmarshal(data, &listed) != nil || len(listed.Layouts) != 1 || listed.ReadOnly {
		t.Fatalf("GET: %s", data)
	}

	if response := f.do(t, "DELETE", "/app/layouts/u-zzz999", headers, ""); response.StatusCode != 404 {
		t.Fatalf("DELETE of a layout that is not there: %d", response.StatusCode)
	}
	response = f.do(t, "DELETE", "/app/layouts/u-abc123", headers, "")
	if data, _ := io.ReadAll(response.Body); response.StatusCode != 200 || !strings.Contains(string(data), `"layouts":[]`) {
		t.Fatalf("DELETE: %d %s", response.StatusCode, data)
	}
	if got := read(t, conn); !strings.Contains(string(got.Data), `"layouts":[]`) {
		t.Fatalf("the delete was not sent: %s", got.Data)
	}
}
