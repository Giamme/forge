package server

import (
	"context"
	"encoding/json"
	"io"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/chats"
)

func TestTheChatsRoutesAndReadOnly(t *testing.T) {
	const dir = "/data/forge/chats/shop-1"
	var ran []string
	manager := chats.New(chats.Options{Forge: func(_ context.Context, _ time.Duration, stdin string, args ...string) (string, string, int, error) {
		ran = append(ran, strings.Join(args[2:], " ")+" <"+stdin)
		switch args[2] {
		case "list":
			return `{"chats":[{"chat_dir":"` + dir + `"}]}`, "", 0, nil
		case "new", "show", "stop":
			return `{"chat_dir":"` + dir + `","state":"idle","messages":[]}`, "", 0, nil
		case "say":
			return `{"chat_dir":"` + dir + `","state":"replying","messages":[]}`, "", 0, nil
		}
		return "", "", 2, nil
	}})
	locked := false
	f := newFixture(t, nil, func(o *Options) { o.Chats = manager; o.Locked = func() bool { return locked } })
	call := func(method, path, body string) (int, map[string]any) {
		t.Helper()
		headers := map[string]string{TokenHeader: token}
		if body != "" {
			headers["Content-Type"] = "application/json"
		}
		response := f.do(t, method, path, headers, body)
		data, _ := io.ReadAll(response.Body)
		var answer map[string]any
		if err := json.Unmarshal(data, &answer); err != nil {
			t.Fatalf("%s %s: %s", method, path, data)
		}
		return response.StatusCode, answer
	}
	key := chats.Key(dir)
	// An absolute path on every system ("/src/shop" is not one on Windows).
	repo, _ := filepath.Abs(filepath.Join("testdata", "shop"))
	repoJSON, _ := json.Marshal(repo)

	if status, answer := call("POST", "/app/chats", `{"repo":`+string(repoJSON)+`,"model":"sol","text":"Add limits."}`); status != 200 || answer["state"] != "replying" || answer["key"] != key {
		t.Fatalf("new: %d %v", status, answer)
	}
	if status, answer := call("POST", "/app/chats", `{"repo":"shop","model":"sol"}`); status != 400 || answer["error"] != "invalid" {
		t.Fatalf("a relative repo: %d %v", status, answer)
	}
	if status, answer := call("GET", "/app/chats/"+key+"?events=5", ""); status != 200 || answer["key"] != key {
		t.Fatalf("show: %d %v", status, answer)
	}
	if status, _ := call("GET", "/app/chats/000000000000", ""); status != 404 {
		t.Fatalf("an unknown chat: %d", status)
	}
	locked = true
	if status, answer := call("POST", "/app/chats/"+key+"/say", `{"text":"more"}`); status != 403 || answer["error"] != "read-only" {
		t.Fatalf("say while read-only: %d %v", status, answer)
	}
	if status, _ := call("POST", "/app/chats/"+key+"/stop", "{}"); status != 200 {
		t.Fatalf("stop while read-only: %d", status)
	}
	for _, want := range []string{"new --repo " + repo + " --model sol <", "say " + dir + " --text-file - --detach <Add limits.", "show " + dir + " --events 5 <", "stop " + dir + " <"} {
		found := false
		for _, line := range ran {
			found = found || line == want
		}
		if !found {
			t.Errorf("forge did not run %q: %q", want, ran)
		}
	}
	for _, line := range ran {
		if strings.HasPrefix(line, "say "+dir+" --text-file - --detach <more") {
			t.Errorf("a message went out while read-only")
		}
	}
}
