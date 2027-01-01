package extensions

// An extension's chat, made ready for forge (round 2 of the extensions plan, Contract 8): the agent's
// instructions, its skills as folders on disk, and the tools it may call. The chat itself is the app's
// (internal/chats): this says who answers in it.

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
)

// ErrNoChat answers a chat no extension that is on has.
var ErrNoChat = errors.New("no extension that is on has this chat")

// ChatAgent is who answers in one of an extension's chats, and with what.
type ChatAgent struct {
	Extension    Extension
	Chat         Chat
	Agent        Agent
	Instructions string
	Skills       []AgentSkill
	Tools        []ToolInfo
}

// AgentSkill is a skill's folder on disk, and the name the harness shows it by: the extension's id goes
// before it, so it never meets a skill of the user's own.
type AgentSkill struct {
	Name string
	Path string
}

// ChatAgent is the chat of the extension that is on for project, ready to be handed to forge.
func (m *Manager) ChatAgent(key, project, chat string) (ChatAgent, error) {
	e, ok := m.Find(key, project)
	if !ok || !e.On() || e.Manifest == nil {
		return ChatAgent{}, ErrNoChat
	}
	out := ChatAgent{Extension: e}
	for _, c := range e.Manifest.Chats {
		if c.ID == chat {
			out.Chat = c
		}
	}
	agent, ok := e.Manifest.Agents[out.Chat.Agent]
	if out.Chat.ID == "" || !ok {
		return ChatAgent{}, ErrNoChat
	}
	out.Agent = agent
	text, err := readLimited(e.FS(), agent.File, MaxAgentFile)
	if err != nil {
		return ChatAgent{}, fmt.Errorf("the instructions of %s cannot be read: %w", agent.Title, err)
	}
	out.Instructions = instructions(string(text))
	for _, folder := range agent.Skills {
		at, err := m.skillFolder(e, folder)
		if err != nil {
			return ChatAgent{}, fmt.Errorf("the skill %s of %s cannot be read: %w", folder, agent.Title, err)
		}
		name := path.Base(folder)
		if name != e.ID && !strings.HasPrefix(name, e.ID+"-") {
			name = e.ID + "-" + name
		}
		out.Skills = append(out.Skills, AgentSkill{Name: name, Path: at})
	}
	may := map[string]bool{}
	for _, name := range e.Manifest.ChatTools(chat) {
		may[name] = true
	}
	for _, t := range m.Tools(project) {
		if t.Key == e.Key && may[t.Tool] {
			out.Tools = append(out.Tools, t)
		}
	}
	return out, nil
}

// instructions is an agent file without its frontmatter: the manifest says what a chat's agent needs.
func instructions(text string) string {
	text = strings.TrimPrefix(strings.ReplaceAll(text, "\r\n", "\n"), "\uFEFF")
	if rest, ok := strings.CutPrefix(text, "---\n"); ok {
		if _, body, ok := strings.Cut("\n"+rest, "\n---\n"); ok {
			text = body
		}
	}
	return strings.TrimSpace(text)
}

// skillFolder is a skill's folder on disk. A built-in extension's files are in the app's binary, so its
// skills are written beside the extension's data, one folder for each version of its files.
func (m *Manager) skillFolder(e Extension, folder string) (string, error) {
	if e.Dir != "" {
		return filepath.Join(e.Dir, filepath.FromSlash(folder)), nil
	}
	files, err := fs.Sub(e.FS(), folder)
	if err != nil {
		return "", err
	}
	version := strings.TrimPrefix(e.Hash, "sha256:")
	home := filepath.Join(m.dataDir(e), "skills")
	at := filepath.Join(home, version[:min(16, len(version))], filepath.FromSlash(folder))
	if info, err := os.Stat(at); err == nil && info.IsDir() {
		return at, nil
	}
	if err := os.MkdirAll(filepath.Dir(at), 0o755); err != nil {
		return "", err
	}
	// Written whole before it gets its name, so a folder that is there is complete.
	making, err := os.MkdirTemp(home, ".making-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(making)
	if err := copyFS(files, making); err != nil {
		return "", err
	}
	if err := os.Rename(making, at); err != nil {
		if info, there := os.Stat(at); there != nil || !info.IsDir() { // not another call's, written meanwhile
			return "", err
		}
	}
	return at, nil
}

// Name is what the extension is called where people see it: its app's title, or its own name.
func (c ChatAgent) Name() string {
	if a := c.Extension.Manifest.App; a != nil && a.Title != "" {
		return a.Title
	}
	return c.Extension.Name
}

// Brief is what the chat's agent is told of where it is, before its own instructions' work: the app it
// is part of, what it may change and how, and what comes with a message.
func (c ChatAgent) Brief(project string) string {
	name := c.Name()
	about := ""
	if text := strings.TrimSuffix(strings.TrimSpace(c.Extension.About), "."); text != "" {
		about = " (" + text + ")"
	}
	lines := []string{
		fmt.Sprintf("You are %s, the AI of %s, an app inside forge's dashboard%s. You talk with the person who uses it, "+
			"in a chat beside the app's page. Your working directory is the project they have open, %s.", c.Agent.Title, name, about, project),
		"",
	}
	if len(c.Tools) > 0 {
		names := make([]string, len(c.Tools))
		for i, t := range c.Tools {
			names[i] = t.Name
		}
		lines = append(lines, "- You work through the app's own tools: "+strings.Join(names, ", ")+". What a tool changes shows on "+
			"their screen at once, and each call is one step they can undo. Prefer several small steps to one large one, "+
			"and look at the result before you say it is done.")
	}
	lines = append(lines,
		"- You may read the project's files, and run commands that only read, such as a search or git log. Any other command "+
			"is refused, so do not try one, and you cannot change the project's files any other way.",
		"- A message can come with what the person has selected, under <context>, and with pictures: \"this\" and \"here\" in "+
			"their words usually mean those.",
		"- Be brief. Say what you did in a sentence or two, since they see the result, and ask only when you cannot "+
			"sensibly choose yourself. Markdown is fine.")
	return strings.Join(lines, "\n")
}
