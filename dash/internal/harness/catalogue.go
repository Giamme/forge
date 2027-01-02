// Package harness is the app's view of the agent harnesses on this machine (G1 to G5, F4): which of
// forge's eleven are installed, where, at which version, how each was installed and whether forge is
// linked into it (find.go); the newest version each one's own channel offers (check.go); the commands
// that install, update and link them, which run through the command runner like every change the app
// makes (plan.go); what uses a harness now (usage.go); and a history of what the app did (history.go).
// The catalogue (catalogue.json) holds what the app knows about each harness, every claim with its
// source.
package harness

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"net/url"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// IDs are forge's eleven harnesses, in forge's order (forge-dispatch.sh doctor).
var IDs = []string{"codex", "claude", "openclaude", "opencode", "antigravity", "grok", "pi", "kimi", "copilot", "qwen", "vibe"}

// Claim is one fact about a harness and the page it was read from.
type Claim struct {
	Text   string `json:"text"`
	Source string `json:"source"`
}

// Offer is what a harness does with forge (the marketplace's side-by-side table) and the page that says
// so: yes, no, additive (an isolated agent runs with the harness's own skills too), attached or as-files
// (how screenshots reach a reviewer).
type Offer struct {
	Value  string `json:"value"`
	Source string `json:"source"`
}

// Offers are the rows of the side-by-side table.
type Offers struct {
	FastTier        Offer `json:"fast_tier"`
	LiveSteering    Offer `json:"live_steering"`
	DwarfSession    Offer `json:"dwarf_session"`
	ReviewerSession Offer `json:"reviewer_session"`
	IsolatedAgents  Offer `json:"isolated_agents"`
	Screenshots     Offer `json:"screenshots"`
	BoundsRuntime   Offer `json:"bounds_runtime"`
}

// Skill is how forge reaches a harness: a link in its skills folder (link), the claude folder it reads
// by itself (reads-claude), or a plugin it copies (plugin). Folder is under the home folder.
type Skill struct {
	How    string `json:"how"`
	Folder string `json:"folder"`
	Text   string `json:"text"`
	Source string `json:"source"`
}

// Link is a page about a harness.
type Link struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

// Command is how a channel installs or updates a harness. One of:
//
//	argv     a program and its arguments, run as they are
//	sh       a line for a POSIX shell (an installer piped from curl), run with sh -c
//	self     the harness's own subcommand (codex update): its found binary with these arguments
//	copy     a line the app shows to copy and never runs (it would leave files where it runs)
//	by_hand  no command: the text says how
type Command struct {
	Argv   []string `json:"argv,omitempty"`
	Sh     string   `json:"sh,omitempty"`
	Self   []string `json:"self,omitempty"`
	Copy   string   `json:"copy,omitempty"`
	ByHand string   `json:"by_hand,omitempty"`
}

// Package is an npm package that installs a harness. MovedTo names the package that replaced it: an
// update removes this one and installs that one, as the harness's own instructions say.
type Package struct {
	Name    string `json:"name"`
	MovedTo string `json:"moved_to,omitempty"`
}

// Brew is the Homebrew cask or formula that installs a harness.
type Brew struct {
	Kind string `json:"kind"` // cask or formula
	Name string `json:"name"`
}

// Check is where a channel's newest version is read (check.go): the npm registry, Homebrew's index,
// a GitHub repository's latest release, or nowhere (none: the harness checks for itself).
type Check struct {
	Kind    string `json:"kind"`
	Package string `json:"package,omitempty"` // npm: the package to read, when it is not the one installed
	Repo    string `json:"repo,omitempty"`    // github: owner/name
}

// Channel is one way a harness is installed on some systems.
type Channel struct {
	ID        string    `json:"id"` // installer, npm, brew or winget
	Name      string    `json:"name"`
	Platforms []string  `json:"platforms"`
	Install   *Command  `json:"install,omitempty"` // npm and brew build theirs from Packages and Brew
	Update    *Command  `json:"update,omitempty"`
	Packages  []Package `json:"packages,omitempty"`
	Brew      *Brew     `json:"brew,omitempty"`
	// Detect are pieces of a path that mark a binary this channel installed (an installer's own
	// folder), matched against the binary's real path with / for separators (lower case on Windows).
	Detect []string `json:"detect,omitempty"`
	Check  Check    `json:"check"`
	Source string   `json:"source"`
}

// Entry is a harness as the catalogue describes it.
type Entry struct {
	ID        string `json:"id"`
	Binary    string `json:"binary"`
	Pitch     Claim  `json:"pitch"`
	Maker     Claim  `json:"maker"`
	Licence   Claim  `json:"licence"`
	Efforts   Claim  `json:"efforts"`
	ModelFlag Claim  `json:"model_flag"`
	// Resume is the word a harness takes before the id of a session that it goes on with, where that id can be known: a
	// run's own chat has it (scripts/forge_origin.py). None of the others says it to the commands that it runs.
	Resume   *Claim    `json:"resume,omitempty"`
	Skill    Skill     `json:"skill"`
	Offers   Offers    `json:"offers"`
	Docs     Link      `json:"docs"`
	Channels []Channel `json:"channels"`
}

// Catalogue is catalogue.json.
type Catalogue struct {
	About     string  `json:"about"`
	Checked   string  `json:"checked"`
	Harnesses []Entry `json:"harnesses"`
}

//go:embed catalogue.json
var catalogueJSON []byte

// LoadCatalogue is the catalogue built into the app.
func LoadCatalogue() (*Catalogue, error) {
	return ParseCatalogue(catalogueJSON)
}

// ParseCatalogue reads a catalogue and checks it: every harness of forge's once, in forge's order,
// each claim with an https source, each command of one form, each channel's check one the app knows.
func ParseCatalogue(data []byte) (*Catalogue, error) {
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	var c Catalogue
	if err := decoder.Decode(&c); err != nil {
		return nil, fmt.Errorf("the harness catalogue: %w", err)
	}
	if err := c.validate(); err != nil {
		return nil, fmt.Errorf("the harness catalogue: %w", err)
	}
	return &c, nil
}

// Entry is the catalogue's entry for a harness.
func (c *Catalogue) Entry(id string) (*Entry, bool) {
	for i := range c.Harnesses {
		if c.Harnesses[i].ID == id {
			return &c.Harnesses[i], true
		}
	}
	return nil, false
}

// Channels are a harness's channels on a system, in the catalogue's order: the first is what the
// marketplace offers first.
func (e *Entry) ChannelsFor(goos string) []Channel {
	var out []Channel
	for _, ch := range e.Channels {
		if slices.Contains(ch.Platforms, goos) {
			out = append(out, ch)
		}
	}
	return out
}

// Channel is a harness's channel id on a system.
func (e *Entry) Channel(id, goos string) (Channel, bool) {
	for _, ch := range e.ChannelsFor(goos) {
		if ch.ID == id {
			return ch, true
		}
	}
	return Channel{}, false
}

// HarnessOf names the harness a program is, by its file name: forge's binary for it (codex, agy, ...)
// or opencode's desktop CLI; "" for any other program.
func (c *Catalogue) HarnessOf(path string) string {
	base := filepath.Base(strings.ReplaceAll(path, `\`, "/"))
	switch ext := strings.ToLower(filepath.Ext(base)); ext {
	case ".exe", ".cmd", ".bat", ".ps1":
		base = strings.TrimSuffix(base, filepath.Ext(base))
	}
	base = strings.ToLower(base)
	if base == "opencode-cli" {
		return "opencode"
	}
	for _, h := range c.Harnesses {
		if base == h.Binary {
			return h.ID
		}
	}
	return ""
}

var (
	npmName  = regexp.MustCompile(`^(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$`)
	brewName = regexp.MustCompile(`^([a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9@._+-]*$`)
)

var (
	platforms   = []string{"darwin", "linux", "windows"}
	channelIDs  = []string{"installer", "npm", "brew", "winget"}
	checkKinds  = []string{"npm", "brew", "github", "none"}
	skillHows   = []string{"link", "reads-claude", "plugin"}
	offerValues = map[string][]string{
		"fast_tier": {"yes", "no"}, "live_steering": {"yes", "no"}, "dwarf_session": {"yes", "no"},
		"reviewer_session": {"yes", "no"}, "isolated_agents": {"yes", "no", "additive"},
		"screenshots": {"attached", "as-files", "no"}, "bounds_runtime": {"yes", "no"},
	}
)

func (c *Catalogue) validate() error {
	if c.Checked == "" {
		return fmt.Errorf("checked is empty: say when the facts were last read")
	}
	if len(c.Harnesses) != len(IDs) {
		return fmt.Errorf("it lists %d harnesses, forge has %d", len(c.Harnesses), len(IDs))
	}
	for i, h := range c.Harnesses {
		if h.ID != IDs[i] {
			return fmt.Errorf("harness %d is %q, forge's is %q", i+1, h.ID, IDs[i])
		}
		if h.Binary == "" {
			return fmt.Errorf("%s: no binary", h.ID)
		}
		for name, claim := range map[string]Claim{"pitch": h.Pitch, "maker": h.Maker, "licence": h.Licence,
			"efforts": h.Efforts, "model_flag": h.ModelFlag} {
			if claim.Text == "" {
				return fmt.Errorf("%s: %s is empty", h.ID, name)
			}
			if err := source(claim.Source); err != nil {
				return fmt.Errorf("%s: %s: %w", h.ID, name, err)
			}
		}
		if h.Resume != nil {
			if h.Resume.Text == "" {
				return fmt.Errorf("%s: resume is empty", h.ID)
			}
			if err := source(h.Resume.Source); err != nil {
				return fmt.Errorf("%s: resume: %w", h.ID, err)
			}
		}
		if !slices.Contains(skillHows, h.Skill.How) || h.Skill.Folder == "" || h.Skill.Text == "" {
			return fmt.Errorf("%s: skill needs how (%s), folder and text", h.ID, strings.Join(skillHows, ", "))
		}
		if err := source(h.Skill.Source); err != nil {
			return fmt.Errorf("%s: skill: %w", h.ID, err)
		}
		for name, offer := range h.Offers.byName() {
			if !slices.Contains(offerValues[name], offer.Value) {
				return fmt.Errorf("%s: %s is %q, not one of %s", h.ID, name, offer.Value, strings.Join(offerValues[name], ", "))
			}
			if err := source(offer.Source); err != nil {
				return fmt.Errorf("%s: %s: %w", h.ID, name, err)
			}
		}
		if h.Docs.Title == "" {
			return fmt.Errorf("%s: docs has no title", h.ID)
		}
		if err := source(h.Docs.URL); err != nil {
			return fmt.Errorf("%s: docs: %w", h.ID, err)
		}
		if err := h.validateChannels(); err != nil {
			return err
		}
	}
	return nil
}

func (h *Entry) validateChannels() error {
	if len(h.Channels) == 0 {
		return fmt.Errorf("%s: no channel", h.ID)
	}
	seen := map[string]bool{}
	for _, ch := range h.Channels {
		where := fmt.Sprintf("%s: channel %s", h.ID, ch.ID)
		if !slices.Contains(channelIDs, ch.ID) || ch.Name == "" {
			return fmt.Errorf("%s: id must be one of %s, with a name", where, strings.Join(channelIDs, ", "))
		}
		if len(ch.Platforms) == 0 {
			return fmt.Errorf("%s: no platform", where)
		}
		for _, p := range ch.Platforms {
			if !slices.Contains(platforms, p) {
				return fmt.Errorf("%s: unknown platform %q", where, p)
			}
			if seen[ch.ID+"/"+p] {
				return fmt.Errorf("%s: twice on %s", where, p)
			}
			seen[ch.ID+"/"+p] = true
		}
		if err := source(ch.Source); err != nil {
			return fmt.Errorf("%s: %w", where, err)
		}
		if !slices.Contains(checkKinds, ch.Check.Kind) {
			return fmt.Errorf("%s: check kind must be one of %s", where, strings.Join(checkKinds, ", "))
		}
		if ch.Check.Kind == "github" && strings.Count(ch.Check.Repo, "/") != 1 {
			return fmt.Errorf("%s: a github check needs repo owner/name", where)
		}
		switch ch.ID {
		case "npm":
			if len(ch.Packages) == 0 || ch.Install != nil || ch.Update != nil {
				return fmt.Errorf("%s: npm names packages, and builds its own commands", where)
			}
			for _, p := range ch.Packages {
				if !npmName.MatchString(p.Name) || (p.MovedTo != "" && !npmName.MatchString(p.MovedTo)) {
					return fmt.Errorf("%s: %q is not an npm package name", where, p.Name)
				}
			}
			if ch.Packages[0].MovedTo != "" {
				return fmt.Errorf("%s: the first package is the one installed: it cannot have moved", where)
			}
		case "brew":
			if ch.Brew == nil || (ch.Brew.Kind != "cask" && ch.Brew.Kind != "formula") || !brewName.MatchString(ch.Brew.Name) ||
				ch.Install != nil || ch.Update != nil {
				return fmt.Errorf("%s: brew names a cask or a formula, and builds its own commands", where)
			}
		default:
			if ch.Install == nil || ch.Update == nil {
				return fmt.Errorf("%s: needs install and update", where)
			}
			if err := ch.Install.validate(false); err != nil {
				return fmt.Errorf("%s: install: %w", where, err)
			}
			if err := ch.Update.validate(true); err != nil {
				return fmt.Errorf("%s: update: %w", where, err)
			}
			if len(ch.Detect) == 0 {
				return fmt.Errorf("%s: says nothing to tell its installs from others (detect)", where)
			}
		}
	}
	return nil
}

func (c *Command) validate(update bool) error {
	forms := 0
	for _, set := range []bool{len(c.Argv) > 0, c.Sh != "", len(c.Self) > 0, c.Copy != "", c.ByHand != ""} {
		if set {
			forms++
		}
	}
	switch {
	case forms != 1:
		return fmt.Errorf("give exactly one of argv, sh, self, copy and by_hand")
	case len(c.Self) > 0 && !update:
		return fmt.Errorf("self runs the harness, which is not there before it is installed")
	case c.ByHand != "" && !update:
		return fmt.Errorf("by_hand: an install needs a command, even one to copy")
	}
	return nil
}

func (o Offers) byName() map[string]Offer {
	return map[string]Offer{
		"fast_tier": o.FastTier, "live_steering": o.LiveSteering, "dwarf_session": o.DwarfSession,
		"reviewer_session": o.ReviewerSession, "isolated_agents": o.IsolatedAgents,
		"screenshots": o.Screenshots, "bounds_runtime": o.BoundsRuntime,
	}
}

func source(link string) error {
	parsed, err := url.Parse(link)
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" {
		return fmt.Errorf("source %q is not an https link", link)
	}
	return nil
}
