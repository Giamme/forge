package app

// The skills that extensions bring for the person's agents. forge knows where each harness loads them and what is there
// (forge skills, scripts/forge_extension_skills.py): the app asks it, for the consent card and the extension's page, and every
// change is a command of the runner (skills.install, skills.update, skills.remove).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/forgefind"
)

// ForgeSkills asks forge about the skills of extensions.
type ForgeSkills struct{ reader forgeReader }

// SkillsOf is the skills of extensions as the forge that was found sees them; false without one.
func SkillsOf(found forgefind.Result) (ForgeSkills, bool) {
	reader, ok := newForgeReader(found)
	return ForgeSkills{reader}, ok
}

// SkillPlan is what of a plan (forge skills install --dry-run --json) the app goes by itself; the page reads all of it.
type SkillPlan struct {
	Targets []struct {
		Folder string `json:"folder"`
		Holder string `json:"holder"` // none, current, stale, changed, hand, market, other or link
	} `json:"targets"`
	Copies []struct {
		Folder  string   `json:"folder"`
		Changed []string `json:"changed"`
	} `json:"copies"`
}

// Stale are the folders whose copy is the extension's own of before, with nothing changed in it since.
func (p SkillPlan) Stale() []string {
	var out []string
	for _, t := range p.Targets {
		if t.Holder == "stale" {
			out = append(out, t.Folder)
		}
	}
	return out
}

// Read is where the skills would go and what is there now, as forge says it. It writes nothing.
func (s ForgeSkills) Read(ctx context.Context, brought extensions.Brought) (json.RawMessage, error) {
	args := []string{"skills", "install", "--extension", brought.Extension.ID}
	for _, folder := range brought.Folders {
		args = append(args, "--from", folder)
	}
	if brought.Repo != "" {
		args = append(args, "--in-repo", brought.Repo)
	}
	return s.reader.readJSON(ctx, append(args, "--dry-run", "--json")...)
}

// Plan is Read, for what the app goes by itself.
func (s ForgeSkills) Plan(ctx context.Context, brought extensions.Brought) (SkillPlan, error) {
	var plan SkillPlan
	answer, err := s.Read(ctx, brought)
	if err == nil {
		err = json.Unmarshal(answer, &plan)
	}
	return plan, err
}

// Remove takes the skills of the extension id out of the person's folders, for `forge dash ext rm`: gone are the folders that
// went, kept those with a copy that somebody changed.
func (s ForgeSkills) Remove(ctx context.Context, id string) (gone, kept []string, err error) {
	out, said, err := s.reader.output(ctx, ReadTimeout, "skills", "remove", "--extension", id, "--yes", "--json")
	var answer struct {
		Removed []string `json:"removed"`
		Skipped []struct {
			Folder string `json:"folder"`
		} `json:"skipped"`
	}
	if json.Unmarshal([]byte(out), &answer) != nil {
		return nil, nil, fmt.Errorf("%s", strings.TrimSpace(said+" "+errText(err)))
	}
	for _, s := range answer.Skipped {
		kept = append(kept, s.Folder)
	}
	return answer.Removed, kept, nil
}

func errText(err error) string {
	if err == nil {
		return "its answer is not JSON"
	}
	return err.Error()
}

// skillsReader answers GET /app/extensions/skills; nil without a forge to ask.
func skillsReader(found forgefind.Result, m *extensions.Manager) func(ctx context.Context, key, project string) (any, error) {
	skills, ok := SkillsOf(found)
	if !ok {
		return nil
	}
	return func(ctx context.Context, key, project string) (any, error) {
		brought, err := m.Skills(key, project)
		if err != nil {
			return nil, err
		}
		return skills.Read(ctx, brought)
	}
}

// skillKeeper brings the skills of the extensions built into the app along with them. They come with forge, and their card says
// that they do: an update of forge that changed a tool would else leave the agents with a skill for the tool of before. A
// skill from anywhere else is new text for the person's agents, so its page shows what is different and waits for them.
type skillKeeper struct {
	m        *extensions.Manager
	skills   ForgeSkills
	runner   *command.Runner
	readOnly func() bool
	tell     func(id, name, key, title, meta string)
	logger   *log.Logger
	every    time.Duration // how often it looks whether its command is over
}

// follow looks once, as the app starts: only then has a built-in extension other files than before.
func (k skillKeeper) follow(ctx context.Context) {
	if k.readOnly() {
		return
	}
	for _, e := range k.m.List("").Extensions {
		if e.Source != extensions.SourceBuiltIn || !e.On() || !e.FilesChanged || len(e.Manifest.Skills) == 0 {
			continue
		}
		if err := k.bring(ctx, e); err != nil && ctx.Err() == nil {
			k.logger.Printf("the skill of %s was not brought up to date: %v", e.Name, err)
		}
	}
}

func (k skillKeeper) bring(ctx context.Context, e extensions.Extension) error {
	brought, err := k.m.Skills(e.Key, "")
	if err != nil {
		return err
	}
	plan, err := k.skills.Plan(ctx, brought)
	stale := plan.Stale()
	if err != nil || len(stale) == 0 {
		return err
	}
	body, _ := json.Marshal(map[string]string{"kind": "skills.update", "extension": e.Key})
	state, err := k.runner.Prepare(ctx, body)
	if err == nil {
		state, err = k.runner.Start(state.ID)
	}
	for err == nil && state.State == command.Running {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(k.every):
		}
		var known bool
		if state, known = k.runner.Get(state.ID); !known {
			return errors.New("its command is gone")
		}
	}
	if err != nil {
		return err
	}
	if state.State != command.Done {
		return fmt.Errorf("%s: %s", state.Line, state.State)
	}
	home, _ := os.UserHomeDir()
	for i, folder := range stale {
		stale[i] = tilde(folder, home)
	}
	k.tell(e.ID, e.Name, "skill:"+e.Hash, "Its skill for your agents came along with the update", strings.Join(stale, ", "))
	return nil
}
