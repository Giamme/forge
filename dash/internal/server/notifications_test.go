package server

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/Giamme/forge/dash/internal/notify"
)

func TestNotificationsAreReadAndClearedForEveryTab(t *testing.T) {
	var f *fixture
	center, _ := notify.Open(notify.Options{Path: filepath.Join(t.TempDir(), "notifications.json"),
		Publish: func(retained, change any) { f.hub.PublishStream(notify.Topic, retained, change) }})
	f = newFixture(t, nil, func(o *Options) { o.Notes = center; o.ReadOnly = true })
	center.Updates([]notify.Update{{Harness: "codex", Version: "0.165.0"}, {Harness: "claude", Version: "2.3.0"}}, nil)

	conn, _, err := dial(t, f, http.Header{"Origin": {"http://127.0.0.1:" + strconv.Itoa(f.port)}, "Cookie": {f.cookie()}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	read(t, conn) // hello
	send(t, conn, envelope{Type: "subscribe", Topics: []string{notify.Topic}})
	var list notify.List
	if got := read(t, conn); got.Topic != notify.Topic || json.Unmarshal(got.Data, &list) != nil || len(list.Notes) != 2 || list.Unread != 2 || list.Fresh != nil {
		t.Fatalf("a page that subscribes gets the list, with nothing to tell at once: %+v", got)
	}

	answer := func(method, path, body string) notify.List {
		t.Helper()
		headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
		response := f.do(t, method, path, headers, body)
		data, _ := io.ReadAll(response.Body)
		var got notify.List
		if response.StatusCode != 200 || json.Unmarshal(data, &got) != nil {
			t.Fatalf("%s %s: %d %s", method, path, response.StatusCode, data)
		}
		return got
	}
	if got := answer("GET", "/app/notifications", ""); len(got.Notes) != 2 || len(got.Kinds) != len(notify.Kinds) {
		t.Fatalf("%+v", got)
	}
	// Read-only mode reads and clears them all the same: they are the app's own.
	if got := answer("POST", "/app/notifications/read", `{"ids": ["`+list.Notes[0].ID+`"]}`); got.Unread != 1 {
		t.Fatalf("%+v", got)
	}
	if got := read(t, conn); got.Topic != notify.Topic || json.Unmarshal(got.Data, &list) != nil || list.Unread != 1 {
		t.Fatalf("the other tabs follow: %+v", got)
	}
	if got := answer("POST", "/app/notifications/read", `{"all": true}`); got.Unread != 0 {
		t.Fatalf("%+v", got)
	}
	if got := answer("POST", "/app/notifications/clear", `{"keep": ["`+list.Notes[1].ID+`"]}`); len(got.Notes) != 1 || got.Notes[0].ID != list.Notes[1].ID {
		t.Fatalf("what still waits stays: %+v", got)
	}
	if got := answer("POST", "/app/notifications/clear", ``); len(got.Notes) != 0 {
		t.Fatalf("%+v", got)
	}
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	if response := f.do(t, "POST", "/app/notifications/read", headers, `[1]`); response.StatusCode != 400 {
		t.Fatalf("%d", response.StatusCode)
	}
}
