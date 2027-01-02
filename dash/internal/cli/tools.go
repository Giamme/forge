package cli

// `forge dash ext tools` and `forge dash ext call` (X26): the extensions' tools, as an AI in a harness
// session reaches them. Both go through the running app, which checks each call against the manifest
// and the user's consent, runs a read at once, and asks the user before a change: no command here can
// run a change without that.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/server"
)

// The exit codes of ext call beside 0: the tool's program ended with another code (1), the call was
// refused or the user declined (4); ExitNoApp when the app is not running.
const (
	exitToolFailed = 1
	exitRefused    = 4
	exitNoApp      = 1
)

// toolCallWait bounds a call: a change waits for the user's answer, then for its command.
var toolCallWait = 15 * time.Minute

// toolList is GET /app/extensions/tools.
type toolList struct {
	Project  string                `json:"project"`
	ReadOnly bool                  `json:"read_only"`
	Tools    []extensions.ToolInfo `json:"tools"`
}

// toolAnswer is POST /app/extensions/tool's answer (server.ToolAnswer).
type toolAnswer struct {
	Tool     string                `json:"tool"`
	Changes  bool                  `json:"changes"`
	Result   *extensions.ActResult `json:"result,omitempty"`
	Content  []server.ToolContent  `json:"content,omitempty"`
	Declined bool                  `json:"declined,omitempty"`
	Command  string                `json:"command,omitempty"`
	State    string                `json:"state,omitempty"`
	Error    *extensions.CallError `json:"error,omitempty"`
}

// projectOf is the project a call is for: the folder given, else the current folder; either way the
// root of the git checkout it is in, when it is in one.
func projectOf(given string) (string, error) {
	dir := given
	if dir == "" {
		wd, err := os.Getwd()
		if err != nil {
			return "", err
		}
		dir = wd
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	if resolved, err := filepath.EvalSymlinks(abs); err == nil {
		abs = resolved
	}
	for d := abs; ; {
		if _, err := os.Stat(filepath.Join(d, ".git")); err == nil {
			return d, nil
		}
		parent := filepath.Dir(d)
		if parent == d {
			return abs, nil
		}
		d = parent
	}
}

func listToolsOf(ctx context.Context, app *launcher.State, project string) (toolList, error) {
	var list toolList
	status, err := launcher.RequestContext(ctx, app, http.MethodGet, "/app/extensions/tools?project="+url.QueryEscape(project), nil, &list)
	if err != nil {
		return list, fmt.Errorf("the app did not answer: %w", err)
	}
	if status != http.StatusOK {
		return list, fmt.Errorf("the app answered %d", status)
	}
	return list, nil
}

func callToolOf(ctx context.Context, app *launcher.State, name string, fields map[string]any, how toolCall) (toolAnswer, error) {
	var answer toolAnswer
	status, err := launcher.RequestContext(ctx, app, http.MethodPost, "/app/extensions/tool",
		map[string]any{"name": name, "project": how.project, "fields": fields, "by": how.by, "talk": how.talk, "planning": how.planning}, &answer)
	if err != nil {
		return answer, fmt.Errorf("the app did not answer: %w", err)
	}
	if status != http.StatusOK {
		return answer, fmt.Errorf("the app answered %d", status)
	}
	return answer, nil
}

// tools is `ext tools`: the tools of the extensions that are on for the project.
func (c *extCmd) tools(ctx context.Context, project string) int {
	app := running()
	if app == nil {
		return c.fail(exitNoApp, "%s", noApp("forge dash open; tools are reached through it"))
	}
	root, err := projectOf(project)
	if err != nil {
		return c.fail(exitRefused, "%v", err)
	}
	list, err := listToolsOf(ctx, app, root)
	if err != nil {
		return c.fail(exitRefused, "%v", err)
	}
	if c.json {
		c.emit(list)
		return launcher.ExitOK
	}
	if len(list.Tools) == 0 {
		fmt.Fprintf(c.stdout, "No extension that is on offers a tool in %s.\n", list.Project)
		return launcher.ExitOK
	}
	for _, t := range list.Tools {
		kind, line := "reads", t.Line
		switch {
		case t.Document:
			kind = "changes the extension's own document"
		case t.Changes:
			kind = "changes: asks you first"
		}
		if t.Page {
			line, _, _ = strings.Cut(t.Description, "\n")
		}
		if t.Problem != "" {
			line = "does not answer, its page did not start: " + t.Problem
		}
		fmt.Fprintf(c.stdout, "%s  %s (%s)\n    %s\n", t.Name, t.Title, kind, line)
	}
	return launcher.ExitOK
}

// toolCall is how one call is made: its fields as a JSON object (- reads it from the standard input),
// the project it is for, who the user is told is calling, and the chat they are in, when it is one of the app's. planning says
// that forge itself calls, from a shell in a chat that it answers.
type toolCall struct {
	fields, project, by, talk string
	planning                  bool
}

// planningVariable is what scripts/forge_chat.py gives to everything that forge starts while it answers in a chat itself.
const planningVariable = "FORGE_PLANNING_CHAT"

// call is `ext call TOOL [FIELD=VALUE…]`: a value of - is read from the standard input. A value of a live
// tool may be a number, true or false: it is sent as the tool's input schema has it.
func (c *extCmd) call(ctx context.Context, name string, pairs []string, how toolCall, stdin io.Reader) int {
	fields := map[string]any{}
	if how.fields == "-" {
		text, err := piped(stdin)
		if err != nil {
			return c.fail(exitRefused, "%v", err)
		}
		if how.fields = strings.TrimSpace(text); how.fields == "" {
			how.fields = "{}"
		}
	}
	if how.fields != "" {
		if err := json.Unmarshal([]byte(how.fields), &fields); err != nil {
			return usageError(c.stderr, "--fields is a JSON object of the tool's fields: %v", err)
		}
	}
	for _, pair := range pairs {
		field, value, ok := strings.Cut(pair, "=")
		if !ok || field == "" {
			return usageError(c.stderr, "ext call takes the tool's fields as FIELD=VALUE, not %q", pair)
		}
		if value == "-" {
			text, err := piped(stdin)
			if err != nil {
				return c.fail(exitRefused, "%v", err)
			}
			value = text
		}
		fields[field] = value
	}
	app := running()
	if app == nil {
		return c.fail(exitNoApp, "%s", noApp("forge dash open; tools are reached through it"))
	}
	root, err := projectOf(how.project)
	if err != nil {
		return c.fail(exitRefused, "%v", err)
	}
	if how.by == "" {
		how.by = "forge dash ext call"
	}
	ctx, cancel := context.WithTimeout(ctx, toolCallWait)
	defer cancel()
	if len(pairs) > 0 {
		if list, err := listToolsOf(ctx, app, root); err == nil {
			for _, t := range list.Tools {
				if t.Name == name && t.Page {
					typed(fields, t.Input)
				}
			}
		}
	}
	how.project, how.planning = root, os.Getenv(planningVariable) != ""
	answer, err := callToolOf(ctx, app, name, fields, how)
	if err != nil {
		return c.fail(exitRefused, "%v", err)
	}
	if c.json {
		c.emit(answer)
	} else {
		switch {
		case answer.Error != nil:
			fmt.Fprintf(c.stderr, "forge dash: %s: %s\n", answer.Error.Kind, answer.Error.Message)
		case answer.Declined:
			fmt.Fprintln(c.stderr, "forge dash: the user declined; nothing ran")
		case answer.Result != nil:
			_, _ = io.WriteString(c.stdout, answer.Result.Stdout)
			_, _ = io.WriteString(c.stderr, answer.Result.Stderr)
		}
		for _, block := range answer.Content {
			if block.Type == "image" {
				fmt.Fprintf(c.stdout, "[a picture, %s, %d KB: %s]\n", block.Mime, len(block.Data)*3/4>>10, savedPicture(block))
				continue
			}
			fmt.Fprintln(c.stdout, strings.TrimRight(block.Text, "\n"))
		}
	}
	switch {
	case answer.Error != nil, answer.Declined:
		return exitRefused
	case answer.Result == nil && answer.State != "":
		return exitRefused
	case answer.Result == nil:
		return launcher.ExitOK
	case answer.Result.Code != 0:
		return exitToolFailed
	}
	return launcher.ExitOK
}

// piped is what the standard input holds: as much as the app takes in one call. More is refused here, as
// what is cut short would read as a mistake of whoever wrote it.
func piped(stdin io.Reader) (string, error) {
	data, err := io.ReadAll(io.LimitReader(stdin, server.MaxFields+1))
	if err != nil {
		return "", fmt.Errorf("reading the standard input: %w", err)
	}
	if len(data) > server.MaxFields {
		return "", fmt.Errorf("the standard input holds more than %d KB, the most that one call takes: send it in parts, or as a file that the tool reads", server.MaxFields>>10)
	}
	return string(data), nil
}

// savedPicture puts a picture a tool answers with in a file, for whoever called from a shell to look at,
// and says where; when it cannot, --json is where its bytes are.
func savedPicture(block server.ToolContent) string {
	const instead = "--json has its bytes"
	data, err := base64.StdEncoding.DecodeString(block.Data)
	if err != nil {
		return instead
	}
	ending := map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}[block.Mime]
	file, err := os.CreateTemp("", "forge-dash-picture-*"+ending)
	if err != nil {
		return instead
	}
	_, err = file.Write(data)
	if closed := file.Close(); err != nil || closed != nil {
		_ = os.Remove(file.Name())
		return instead
	}
	return file.Name()
}

// typed gives the values a command line writes as text the type a live tool's input schema asks for:
// a number, true or false, or JSON for a list or an object. One that does not read as that stays text,
// and the app says what is wrong with it.
func typed(fields map[string]any, input map[string]any) {
	properties, _ := input["properties"].(map[string]any)
	for name, value := range fields {
		text, ok := value.(string)
		property, _ := properties[name].(map[string]any)
		kind, _ := property["type"].(string)
		if !ok || kind == "" || kind == "string" {
			continue
		}
		var read any
		if json.Unmarshal([]byte(text), &read) == nil {
			fields[name] = read
		}
	}
}
