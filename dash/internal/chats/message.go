package chats

// What a message carries beside its words, and who answers the chat when it is an extension's. forge
// takes both as files (`say --setup --context-file --image`), which are written for the command and
// removed once it answers: forge keeps its own copy in the chat's folder.

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// The most a message may carry (forge_chat's MAX_CONTEXT, MAX_ITEMS, MAX_IMAGES, MAX_IMAGE and MAX_READS).
const (
	MaxContext  = 8000 // characters, in all
	MaxItems    = 8
	MaxPictures = 4
	MaxPicture  = 5 << 20 // bytes of one
	MaxReads    = 12
)

// Message is what the user sends: the words, what they are about, and pictures. Model, when set, is the
// chat's model from this message on, Setup who answers from this message on, Knows what forge is told besides its brief while it
// answers itself, and Repos the repositories
// that the talk is about from this message on, the first of which the model is started in. Reads are the folders
// outside of those that the words point at.
type Message struct {
	Text     string
	Model    string
	Repos    []string
	Context  []Item
	Pictures []Picture
	Reads    []Read
	Setup    *Setup
	Knows    *Knows
	Timeout  time.Duration // how long the answer may take; 0 leaves it to forge
}

// Item is one thing a message is about, as its chip shows it.
type Item struct {
	Title string `json:"title"`
	Text  string `json:"text,omitempty"`
	Icon  string `json:"icon,omitempty"`
}

// Read is a folder that the model may read from a message on, by the name that the message has for it.
type Read struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// Picture is a PNG, JPEG, WebP or GIF; forge checks which.
type Picture struct {
	Data []byte `json:"data"`
}

// Setup is who answers a chat and with what (forge run chat --setup).
type Setup struct {
	Brief    string         `json:"brief,omitempty"`
	Agent    *Agent         `json:"agent,omitempty"`
	Servers  []Server       `json:"servers,omitempty"`
	Commands string         `json:"commands,omitempty"` // CommandsRead, or empty for any
	About    map[string]any `json:"about,omitempty"`    // kept with the chat and shown as it is
}

// Knows is what forge itself is told besides its planning brief, and what it can look things up with (forge run chat --knows).
// It says nothing of who answers.
type Knows struct {
	Text    string   `json:"text"`
	Servers []Server `json:"servers,omitempty"`
}

// CommandsRead holds the agent to commands that change nothing: for one whose instructions and skills
// somebody else wrote. What it changes, it changes through its servers' tools.
const CommandsRead = "read"

// Agent is who answers: its instructions, and skills that load for this chat alone.
type Agent struct {
	Name         string  `json:"name"`
	Instructions string  `json:"instructions,omitempty"`
	Skills       []Skill `json:"skills,omitempty"`
	Mode         string  `json:"mode,omitempty"`
	Fallback     string  `json:"fallback,omitempty"`
}

// Skill is a skill's folder, under the name the harness shows it by.
type Skill struct {
	Path string `json:"path"`
	Name string `json:"name,omitempty"`
}

// Server is a tools server (MCP on its standard input and output) the harness starts for the chat. Call
// is the command line of one call, for a harness that takes no server: {tool} is the tool's name. In both
// {chat} is the chat's key, which the server tells the app at each call.
type Server struct {
	Name    string            `json:"name"`
	Command []string          `json:"command"`
	Call    []string          `json:"call,omitempty"`
	Env     map[string]string `json:"env,omitempty"`
	Tools   []ServerTool      `json:"tools,omitempty"`
}

// ServerTool is one of its tools, for the steps of an answer and for a harness that calls them from its
// shell.
type ServerTool struct {
	Name        string         `json:"name"`
	Title       string         `json:"title,omitempty"`
	Description string         `json:"description,omitempty"`
	Input       map[string]any `json:"input,omitempty"`
}

// in is the setup for the chat with this key: its servers are told which one they are for.
func (s *Setup) in(key string) *Setup {
	if s == nil || len(s.Servers) == 0 {
		return s
	}
	told := *s
	told.Servers = serversIn(s.Servers, key)
	return &told
}

func (k *Knows) in(key string) *Knows {
	if k == nil || len(k.Servers) == 0 {
		return k
	}
	return &Knows{Text: k.Text, Servers: serversIn(k.Servers, key)}
}

func serversIn(servers []Server, key string) []Server {
	told := slices.Clone(servers)
	for i, server := range told {
		told[i].Command, told[i].Call = withChat(server.Command, key), withChat(server.Call, key)
	}
	return told
}

func withChat(line []string, key string) []string {
	out := slices.Clone(line)
	for i, word := range out {
		if word == "{chat}" {
			out[i] = key
		}
	}
	return out
}

func (m Message) check() error {
	if err := checkText(m.Text); err != nil {
		return err
	}
	if err := checkModel(m.Model, false); err != nil {
		return err
	}
	if err := checkRepos(m.Repos); err != nil {
		return err
	}
	if len(m.Context) > MaxItems {
		return &Invalid{Detail: fmt.Sprintf("a message is about at most %d things", MaxItems)}
	}
	size := 0
	for _, item := range m.Context {
		size += utf8.RuneCountInString(item.Text)
		if strings.TrimSpace(item.Title) == "" || utf8.RuneCountInString(item.Title) > 200 {
			return &Invalid{Detail: "what a message is about has a title of at most 200 characters"}
		}
	}
	if size > MaxContext {
		return &Invalid{Detail: fmt.Sprintf("what the message is about is over %d characters", MaxContext)}
	}
	if len(m.Pictures) > MaxPictures {
		return &Invalid{Detail: fmt.Sprintf("a message takes at most %d pictures", MaxPictures)}
	}
	for _, picture := range m.Pictures {
		if len(picture.Data) == 0 || len(picture.Data) > MaxPicture {
			return &Invalid{Detail: fmt.Sprintf("a picture is at most %d MB", MaxPicture>>20)}
		}
	}
	if len(m.Reads) > MaxReads {
		return &Invalid{Detail: fmt.Sprintf("a message points at no more than %d other folders", MaxReads)}
	}
	for _, read := range m.Reads {
		if strings.TrimSpace(read.Name) == "" || strings.ContainsAny(read.Name, "=\x00") || !filepath.IsAbs(read.Path) || strings.ContainsRune(read.Path, 0) {
			return &Invalid{Detail: "a folder that a message points at has a name and an absolute path"}
		}
	}
	return nil
}

func (m Message) flags() []string {
	var out []string
	if m.Model != "" {
		out = append(out, "--model", m.Model)
	}
	for _, repo := range m.Repos {
		out = append(out, "--repo", repo)
	}
	for _, read := range m.Reads {
		out = append(out, "--read", read.Name+"="+read.Path)
	}
	if m.Timeout > 0 {
		out = append(out, "--timeout", strconv.Itoa(int(m.Timeout/time.Second)))
	}
	return out
}

// passed are the files a command reads, and the flags that name them.
type passed struct {
	dir  string
	args []string
}

func (p passed) remove() {
	if p.dir != "" {
		_ = os.RemoveAll(p.dir)
	}
}

// files writes what the message carries for the command to read.
func (m Message) files() (passed, error) {
	if m.Setup == nil && m.Knows == nil && len(m.Context) == 0 && len(m.Pictures) == 0 {
		return passed{}, nil
	}
	dir, err := os.MkdirTemp("", "forge-dash-chat-")
	if err != nil {
		return passed{}, &Failed{Detail: "the message could not be handed to forge: " + err.Error()}
	}
	out := passed{dir: dir}
	write := func(flag, name string, data []byte) {
		if err != nil {
			return
		}
		file := filepath.Join(dir, name)
		if err = os.WriteFile(file, data, 0o600); err == nil {
			out.args = append(out.args, flag, file)
		}
	}
	if m.Setup != nil {
		data, _ := json.Marshal(m.Setup)
		write("--setup", "setup.json", data)
	}
	if m.Knows != nil {
		data, _ := json.Marshal(m.Knows)
		write("--knows", "knows.json", data)
	}
	if len(m.Context) > 0 {
		data, _ := json.Marshal(m.Context)
		write("--context-file", "context.json", data)
	}
	for i, picture := range m.Pictures {
		write("--image", fmt.Sprintf("picture-%d", i+1), picture.Data)
	}
	if err != nil {
		out.remove()
		return passed{}, &Failed{Detail: "the message could not be handed to forge: " + err.Error()}
	}
	return out, nil
}

// pictureName is a picture's path in its chat's folder, as forge names it.
var pictureName = regexp.MustCompile(`^turns/[0-9]{1,6}/picture-[1-9]\.(png|jpg|webp|gif)$`)

// Picture is the file of a picture one of the chat's messages carries, named as the message names it.
func (m *Manager) Picture(ctx context.Context, key, name string) (string, error) {
	if !pictureName.MatchString(name) {
		return "", ErrUnknown
	}
	dir, err := m.dir(ctx, key)
	if err != nil {
		return "", err
	}
	file := filepath.Join(dir, filepath.FromSlash(name))
	info, err := os.Lstat(file)
	if err != nil || !info.Mode().IsRegular() {
		return "", ErrUnknown
	}
	return file, nil
}
