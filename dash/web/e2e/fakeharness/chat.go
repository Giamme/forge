package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

// flags are those that Forge looks for in claude's help before it starts a chat with it.
const flags = "-p --add-dir --allowedTools --disallowed-tools --effort --include-partial-messages --input-format --mcp-config --model " +
	"--output-format --permission-mode --replay-user-messages --resume --settings --strict-mcp-config --verbose"

// A turn of a chat (claude -p): the stand-in answers what chat.json beside it holds, a list of steps. Each says something,
// or calls a tool of the server that --mcp-config names, which it starts and asks as any harness does. "$request" in what
// a tool is given is the id in "Request 1a2b." of the message it got. It prints what claude does with --output-format
// stream-json.
type step struct {
	Say   string          `json:"say"`
	Tool  string          `json:"tool"`
	Input json.RawMessage `json:"input"`
}

var request = regexp.MustCompile(`Request (\w+)\.`)

func chat(folder string, args []string) error {
	prompt, err := io.ReadAll(os.Stdin)
	if err != nil {
		return err
	}
	text, err := os.ReadFile(filepath.Join(folder, "chat.json"))
	if err != nil {
		return err
	}
	if asked := request.FindAllSubmatch(prompt, -1); asked != nil {
		text = []byte(strings.ReplaceAll(string(text), "$request", string(asked[len(asked)-1][1])))
	}
	var steps []step
	if err := json.Unmarshal(text, &steps); err != nil {
		return fmt.Errorf("chat.json: %w", err)
	}
	const session = "11111111-2222-4333-8444-555555555555"
	tell := func(event map[string]any) {
		event["session_id"] = session
		line, _ := json.Marshal(event)
		fmt.Println(string(line))
	}
	says := func(role string, content any) {
		tell(map[string]any{"type": role, "message": map[string]any{"role": role, "content": []any{content}}})
	}
	tell(map[string]any{"type": "system", "subtype": "init", "tools": []string{}})
	server, name, err := serverOf(args)
	if err != nil {
		return err
	}
	last := ""
	for i, step := range steps {
		if step.Say != "" {
			last = step.Say
			says("assistant", map[string]any{"type": "text", "text": step.Say})
			continue
		}
		id := fmt.Sprintf("toolu_%d", i)
		says("assistant", map[string]any{"type": "tool_use", "id": id, "name": "mcp__" + name + "__" + step.Tool, "input": step.Input})
		if server == nil {
			return errors.New("no --mcp-config names a server for " + step.Tool)
		}
		answer, err := server.ask("tools/call", map[string]any{"name": step.Tool, "arguments": step.Input})
		if err != nil {
			return err
		}
		says("user", map[string]any{"type": "tool_result", "tool_use_id": id, "content": answer["content"], "is_error": answer["isError"] == true})
	}
	tell(map[string]any{"type": "result", "subtype": "success", "is_error": false, "result": last, "usage": map[string]any{"input_tokens": 1, "output_tokens": 1}})
	return nil
}

// A tools server, over its standard input and output.
type server struct {
	in   io.Writer
	out  *bufio.Scanner
	sent int
}

// serverOf starts the server of the file that --mcp-config names; nil when there is none.
func serverOf(args []string) (*server, string, error) {
	file := ""
	for i, arg := range args {
		if arg == "--mcp-config" && i+1 < len(args) {
			file = args[i+1]
		}
	}
	if file == "" {
		return nil, "", nil
	}
	text, err := os.ReadFile(file)
	if err != nil {
		return nil, "", err
	}
	var config struct {
		Servers map[string]struct {
			Command string            `json:"command"`
			Args    []string          `json:"args"`
			Env     map[string]string `json:"env"`
		} `json:"mcpServers"`
	}
	if err := json.Unmarshal(text, &config); err != nil {
		return nil, "", err
	}
	for name, one := range config.Servers {
		cmd := exec.Command(one.Command, one.Args...)
		cmd.Env = os.Environ()
		for key, value := range one.Env {
			cmd.Env = append(cmd.Env, key+"="+value)
		}
		cmd.Stderr = os.Stderr
		in, err := cmd.StdinPipe()
		if err != nil {
			return nil, "", err
		}
		out, err := cmd.StdoutPipe()
		if err != nil {
			return nil, "", err
		}
		if err := cmd.Start(); err != nil {
			return nil, "", err
		}
		lines := bufio.NewScanner(out)
		lines.Buffer(make([]byte, 1<<20), 64<<20) // a picture is one line
		started := &server{in: in, out: lines}
		if _, err := started.ask("initialize", map[string]any{"protocolVersion": "2025-06-18", "capabilities": map[string]any{}, "clientInfo": map[string]any{"name": "claude-code", "version": "1.0.0"}}); err != nil {
			return nil, "", err
		}
		return started, name, started.send(map[string]any{"method": "notifications/initialized"})
	}
	return nil, "", nil
}

func (s *server) send(message map[string]any) error {
	message["jsonrpc"] = "2.0"
	line, err := json.Marshal(message)
	if err != nil {
		return err
	}
	_, err = s.in.Write(append(line, '\n'))
	return err
}

// ask sends a request and waits for its answer. What the server tells besides is passed over.
func (s *server) ask(method string, params map[string]any) (map[string]any, error) {
	s.sent++
	if err := s.send(map[string]any{"id": s.sent, "method": method, "params": params}); err != nil {
		return nil, err
	}
	for s.out.Scan() {
		var got struct {
			ID     any            `json:"id"`
			Result map[string]any `json:"result"`
			Error  *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(s.out.Bytes(), &got) != nil || got.ID != float64(s.sent) {
			continue
		}
		if got.Error != nil {
			return nil, fmt.Errorf("%s: %s", method, got.Error.Message)
		}
		return got.Result, nil
	}
	return nil, fmt.Errorf("the tools server ended before it answered %s", method)
}
