package server

import (
	"context"
	"encoding/json"
	"io"
	"testing"
)

func TestTheModelsRoutesReadAndScan(t *testing.T) {
	var hows []string
	models := func(_ context.Context, how string) (json.RawMessage, error) {
		hows = append(hows, how)
		return json.RawMessage(`{"version":2,"how":"` + how + `"}`), nil
	}
	f := newFixture(t, nil, func(o *Options) { o.Models = models })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for _, c := range []struct{ method, path, body, want string }{
		{"GET", "/app/models", "", ""},
		{"POST", "/app/models/scan", "", "scan"},
		{"POST", "/app/models/scan", `{}`, "scan"},
		{"POST", "/app/models/scan", `{"refresh":true}`, "refresh"},
	} {
		response := f.do(t, c.method, c.path, headers, c.body)
		body, _ := io.ReadAll(response.Body)
		var got struct{ How string }
		if response.StatusCode != 200 || json.Unmarshal(body, &got) != nil || got.How != c.want {
			t.Fatalf("%s %s %q: %d %s", c.method, c.path, c.body, response.StatusCode, body)
		}
	}
	if response := f.do(t, "POST", "/app/models/scan", headers, `[`); response.StatusCode != 400 {
		t.Errorf("a bad body: %d", response.StatusCode)
	}

	locked := newFixture(t, nil, func(o *Options) { o.Models = models; o.ReadOnly = true })
	if response := locked.do(t, "GET", "/app/models", headers, ""); response.StatusCode != 200 {
		t.Errorf("read-only read: %d", response.StatusCode)
	}
	if response := locked.do(t, "POST", "/app/models/scan", headers, `{}`); response.StatusCode != 403 {
		t.Errorf("read-only scan: %d", response.StatusCode)
	}
	if len(hows) != 5 {
		t.Errorf("forge models ran %d times: %q", len(hows), hows)
	}
}
