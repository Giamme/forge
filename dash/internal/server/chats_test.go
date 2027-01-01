package server

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Giamme/forge/dash/internal/chats"
	"github.com/Giamme/forge/dash/internal/extensions"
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
		case "say", "retry", "goal":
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
	// About a run in several repositories, until a message says that it is about one again.
	api := filepath.Join(filepath.Dir(repo), "api")
	apiJSON, _ := json.Marshal(api)
	both := `"repo":` + string(repoJSON) + `,"also":[` + string(apiJSON) + `]`
	for path, body := range map[string]string{"": `{` + both + `,"model":"sol"}`, "/say": `{` + both + `,"text":"And the api."}`,
		"/goal": `{"repo":` + string(repoJSON) + `,"also":[]}`, "/retry": `{` + both + `}`} {
		if path != "" {
			path = "/" + key + path
		}
		if status, answer := call("POST", "/app/chats"+path, body); status != 200 {
			t.Fatalf("%s: %d %v", path, status, answer)
		}
	}
	if status, answer := call("POST", "/app/chats/"+key+"/say", `{"also":[`+string(apiJSON)+`],"text":"hi"}`); status != 400 || answer["error"] != "invalid" {
		t.Fatalf("further repositories without the first: %d %v", status, answer)
	}
	if status, answer := call("GET", "/app/chats/"+key+"?events=5", ""); status != 200 || answer["key"] != key {
		t.Fatalf("show: %d %v", status, answer)
	}
	if status, _ := call("GET", "/app/chats/000000000000", ""); status != 404 {
		t.Fatalf("an unknown chat: %d", status)
	}
	if status, answer := call("POST", "/app/chats/"+key+"/retry", `{"model":"opus:high"}`); status != 200 || answer["state"] != "replying" {
		t.Fatalf("retry: %d %v", status, answer)
	}
	locked = true
	for _, verb := range []string{"say", "retry"} {
		if status, answer := call("POST", "/app/chats/"+key+"/"+verb, `{"text":"more"}`); status != 403 || answer["error"] != "read-only" {
			t.Fatalf("%s while read-only: %d %v", verb, status, answer)
		}
	}
	if status, _ := call("POST", "/app/chats/"+key+"/stop", "{}"); status != 200 {
		t.Fatalf("stop while read-only: %d", status)
	}
	for _, want := range []string{"new --repo " + repo + " --model sol <", "say " + dir + " --text-file - --detach <Add limits.", "show " + dir + " --events 5 <", "retry " + dir + " --detach --model opus:high <", "stop " + dir + " <",
		"new --repo " + repo + " --repo " + api + " --model sol <", "say " + dir + " --text-file - --detach --repo " + repo + " --repo " + api + " <And the api.",
		"goal " + dir + " --detach --repo " + repo + " <", "retry " + dir + " --detach --repo " + repo + " --repo " + api + " <"} {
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

func TestAnExtensionsChatIsAnsweredByItsOwnAgent(t *testing.T) {
	project, home := t.TempDir(), t.TempDir()
	manager, _ := extensions.Open(extensions.Options{
		Dir: filepath.Join(home, "extensions"), Consent: filepath.Join(home, "extensions.json"),
		BuiltIn: fstest.MapFS{
			"design/" + extensions.ManifestName: {Data: []byte(`{"forge_dash_extension": 1, "id": "design", "name": "Design", "background": "index.html",
				"panels": [{"id": "main", "title": "Main", "page": "index.html"}],
				"tools": {
					"add": {"handler": "page", "title": "Add a frame", "description": "Adds a frame.", "changes": "document", "input": {"type": "object", "properties": {"name": {"type": "string"}}}},
					"wipe": {"handler": "page", "description": "Removes everything.", "changes": "document"},
					"look": {"handler": "page", "description": "Looks."}},
				"planning": ["look"],
				"agents": {"designer": {"title": "Designer", "file": "agents/designer.md", "skills": ["skills/canvas"]}},
				"chats": [{"id": "designer", "title": "Design with AI", "agent": "designer", "tools": ["add"]}]}`)},
			"design/index.html":             {Data: []byte("<!doctype html>")},
			"design/agents/designer.md":     {Data: []byte("---\nname: designer\n---\nYou draw.")},
			"design/skills/canvas/SKILL.md": {Data: []byte("---\nname: canvas\ndescription: The canvas\n---\nDraw.")},
		},
	})
	design := manager.List("").Extensions[0]
	dir := filepath.Join(home, "chats", "shop-1")
	if err := os.MkdirAll(filepath.Join(dir, "turns", "1"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "turns", "1", "picture-1.png"), []byte("a picture"), 0o600); err != nil {
		t.Fatal(err)
	}
	chatDir, _ := json.Marshal(dir)
	var said []string
	var handed [][]string
	var setup chats.Setup
	var knows chats.Knows
	var items []chats.Item
	var picture string
	chatsOf := chats.New(chats.Options{Forge: func(_ context.Context, _ time.Duration, _ string, args ...string) (string, string, int, error) {
		if args[2] == "list" {
			return `{"chats":[{"chat_dir":` + string(chatDir) + `}]}`, "", 0, nil
		}
		if args[2] == "hand" {
			handed = append(handed, args)
			if len(args) > 5 {
				data, _ := os.ReadFile(args[5])
				setup = chats.Setup{}
				_ = json.Unmarshal(data, &setup)
			}
		}
		if args[2] == "say" {
			said = args
			for i, arg := range args[:len(args)-1] {
				data, _ := os.ReadFile(args[i+1])
				switch arg {
				case "--setup":
					_ = json.Unmarshal(data, &setup)
				case "--knows":
					_ = json.Unmarshal(data, &knows)
				case "--context-file":
					_ = json.Unmarshal(data, &items)
				case "--image":
					picture = string(data)
				}
			}
		}
		return `{"chat_dir":` + string(chatDir) + `,"state":"replying","messages":[]}`, "", 0, nil
	}})
	f := newFixture(t, nil, func(o *Options) {
		o.Chats, o.Extensions = chatsOf, manager
		o.Program, o.ProgramEnv = "/opt/forge dash/forge-dash", map[string]string{"XDG_STATE_HOME": "/state"}
	})
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	body, _ := json.Marshal(map[string]any{
		"repo": project, "model": "sol", "text": "Make it blue.",
		"context":   []map[string]string{{"title": "Frame: Login", "text": "id=f1", "icon": "frame"}},
		"pictures":  []map[string]string{{"data": base64.StdEncoding.EncodeToString([]byte("pixels"))}},
		"extension": map[string]string{"key": design.Key, "chat": "designer"},
	})
	post := func() (int, string) {
		response := f.do(t, "POST", "/app/chats", headers, string(body))
		data, _ := io.ReadAll(response.Body)
		return response.StatusCode, string(data)
	}
	if status, answer := post(); status != 400 || !strings.Contains(answer, "no extension that is on has this chat") || said != nil {
		t.Fatalf("the chat of an extension that is off: %d %s (ran %q)", status, answer, said)
	}
	if _, err := manager.Allow(design.Key, "", design.Digest); err != nil {
		t.Fatal(err)
	}
	if status, answer := post(); status != 200 {
		t.Fatalf("the chat: %d %s", status, answer)
	}
	if setup.Agent == nil || setup.Agent.Name != "Designer" || setup.Agent.Instructions != "You draw." || setup.Agent.Mode != "isolated" ||
		len(setup.Agent.Skills) != 1 || setup.Agent.Skills[0].Name != "design-canvas" || !strings.Contains(setup.Brief, "the AI of Design") {
		t.Errorf("who answers: %+v, %+v", setup, setup.Agent)
	}
	if setup.Commands != chats.CommandsRead {
		t.Errorf("the extension's agent may run %q", setup.Commands)
	}
	if setup.About["extension"] != "design" || setup.About["chat"] != "designer" || setup.About["title"] != "Design with AI" || setup.About["name"] != "Design" {
		t.Errorf("what the chat is about: %v", setup.About)
	}
	if len(setup.Servers) != 1 {
		t.Fatalf("servers: %+v", setup.Servers)
	}
	server := setup.Servers[0]
	command := []string{"/opt/forge dash/forge-dash", "mcp", "--extension", "design", "--tools", "add", "--project", project, "--by", "Designer", "--talk", chats.Key(dir)}
	call := []string{"/opt/forge dash/forge-dash", "ext", "call", "{tool}", "--fields", "-", "--project", project, "--by", "Designer", "--talk", chats.Key(dir)}
	if !slices.Equal(server.Command, command) || !slices.Equal(server.Call, call) || server.Env["XDG_STATE_HOME"] != "/state" {
		t.Errorf("the server: %+v", server)
	}
	if len(server.Tools) != 1 || server.Tools[0].Name != "design__add" || server.Tools[0].Input["type"] != "object" {
		t.Errorf("its tools: %+v", server.Tools)
	}
	if len(items) != 1 || items[0].Title != "Frame: Login" || picture != "pixels" {
		t.Errorf("the message carries %+v and %q", items, picture)
	}
	if i := slices.Index(said, "--timeout"); i < 0 || said[i+1] != "3600" {
		t.Errorf("the answer's time: %q", said)
	}

	// A message that forge answers itself says nothing of who answers, and what forge knows of the extensions, with the tools
	// that read for it.
	own, _ := json.Marshal(map[string]any{"repo": project, "text": "Hello", "declined": []string{"design"}})
	if status := f.do(t, "POST", "/app/chats/"+chats.Key(dir)+"/say", headers, string(own)).StatusCode; status != 200 || slices.Contains(said, "--setup") {
		t.Errorf("forge's own message: %d, %q", status, said)
	}
	command = []string{"/opt/forge dash/forge-dash", "mcp", "--tools", "design__look", "--project", project, "--by", "Forge", "--talk", chats.Key(dir)}
	if !strings.Contains(knows.Text, "- Design (`design`)") || !strings.Contains(knows.Text, `"Not now" to Design`) || len(knows.Servers) != 1 || !slices.Equal(knows.Servers[0].Command, command) || len(knows.Servers[0].Tools) != 1 {
		t.Errorf("forge knows %+v", knows)
	}

	response := f.do(t, "GET", "/app/chats/"+chats.Key(dir)+"/picture?name="+url.QueryEscape("turns/1/picture-1.png"), headers, "")
	data, _ := io.ReadAll(response.Body)
	if response.StatusCode != 200 || string(data) != "a picture" || response.Header.Get("Content-Type") != "image/png" {
		t.Errorf("a picture: %d %q %s", response.StatusCode, data, response.Header.Get("Content-Type"))
	}
	if response := f.do(t, "GET", "/app/chats/"+chats.Key(dir)+"/picture?name="+url.QueryEscape("../../extensions.json"), headers, ""); response.StatusCode != 404 {
		t.Errorf("a file that is no picture: %d", response.StatusCode)
	}

	// A chat is handed to the extension with nothing said, and back to forge.
	hand := func(body string) int {
		return f.do(t, "POST", "/app/chats/"+chats.Key(dir)+"/hand", headers, body).StatusCode
	}
	setup = chats.Setup{}
	to, _ := json.Marshal(map[string]any{"repo": project, "extension": map[string]string{"key": design.Key, "chat": "designer"}})
	if hand(string(to)) != 200 || setup.Agent == nil || setup.Agent.Name != "Designer" || setup.Servers[0].Command[len(setup.Servers[0].Command)-1] != chats.Key(dir) {
		t.Errorf("handed to the extension: %q, %+v", handed, setup)
	}
	if hand("{}") != 200 || len(handed) != 2 || !slices.Equal(handed[1], []string{"run", "chat", "hand", dir}) {
		t.Errorf("handed back: %q", handed)
	}
	if status := hand(`{"repo":"/","extension":{"key":"built-in:nothing","chat":"designer"}}`); status != 400 || len(handed) != 2 {
		t.Errorf("handed to an extension that is not there: %d", status)
	}
}
