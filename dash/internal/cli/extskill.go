package cli

// What the ext commands say and do of the skill that an extension brings for the person's agents. The app offers it on the
// extension's card and page; a terminal takes it out with the extension, and says when it is left behind or of before.

import (
	"context"
	"fmt"
	"os"
	"runtime"
	"strings"

	"github.com/Giamme/forge/dash/internal/app"
	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/forgefind"
)

// skillsHere asks the forge that this terminal has about skills; false when there is none.
func skillsHere() (app.ForgeSkills, bool) {
	home, _ := os.UserHomeDir()
	return app.SkillsOf(forgefind.Find(forgefind.Env{Hint: forgeHint(), Path: os.Getenv("PATH"), Home: home, GOOS: runtime.GOOS,
		AppData: os.Getenv("APPDATA")}))
}

func bringsSkill(e extensions.Extension) bool { return e.Manifest != nil && len(e.Manifest.Skills) > 0 }

// skillGone is what became of the skill of an extension that was just removed.
type skillGone struct {
	Removed []string `json:"removed"`
	// Kept are the copies that somebody changed: they are the person's now.
	Kept  []string `json:"kept,omitempty"`
	Error string   `json:"error,omitempty"`
}

// removeSkill takes the skill of an extension that is gone out of the person's folders, also one that it had brought before and
// then no more. nil when there is nothing to say of it.
func removeSkill(e extensions.Extension) *skillGone {
	skills, ok := skillsHere()
	if !ok {
		return nil
	}
	gone, kept, err := skills.Remove(context.Background(), e.ID)
	if !bringsSkill(e) && len(gone)+len(kept) == 0 {
		return nil
	}
	out := &skillGone{Removed: gone, Kept: kept}
	if err != nil {
		out.Error = err.Error()
	}
	return out
}

func (g *skillGone) say(c *extCmd, id string) {
	if g == nil {
		return
	}
	if len(g.Removed) > 0 {
		fmt.Fprintf(c.stdout, "Its skill went with it: %s.\n", strings.Join(g.Removed, ", "))
	}
	if len(g.Kept) > 0 {
		fmt.Fprintf(c.stdout, "Its skill in %s was changed since it was installed, so it stays: forge skills remove --extension %s --force deletes it.\n", strings.Join(g.Kept, ", "), id)
	}
	if g.Error != "" {
		fmt.Fprintf(c.stderr, "forge dash: whether your agents have its skill could not be seen (%s): forge skills remove --extension %s takes it out\n", g.Error, id)
	}
}

// skillStands says of an extension that stays what its owner has to know of the skill: that the agents have the one of before an
// update, or, once it is off, one for tools that are not there. "" when there is nothing to say.
func skillStands(ctx context.Context, e extensions.Extension) string {
	skills, ok := skillsHere()
	if !ok || !bringsSkill(e) {
		return ""
	}
	m, err := local()
	if err != nil {
		return ""
	}
	brought, err := m.Skills(e.Key, e.Project)
	if err != nil {
		return ""
	}
	plan, err := skills.Plan(ctx, brought)
	switch {
	case err != nil || len(plan.Copies) == 0:
		return ""
	case !e.On() && e.State == extensions.StateOff:
		in := ""
		if brought.Repo != "" {
			in = " --in-repo " + brought.Repo
		}
		return fmt.Sprintf("Your agents still have its skill, for tools that are not there now: forge skills remove --extension %s%s takes it out.", e.ID, in)
	case len(plan.Stale()) > 0:
		return "It brings another skill than before. Your agents keep the one they have until you take the new one, on its page in the app's Extensions."
	}
	return ""
}

// saySkill prints what the person has to know of the extension's skill, if anything.
func (c *extCmd) saySkill(e extensions.Extension) {
	if said := skillStands(context.Background(), e); said != "" {
		fmt.Fprintln(c.stdout, said)
	}
}

// saySkillNow says it of the extension as it is now, after an update.
func (c *extCmd) saySkillNow(key string) {
	list, err := installed("")
	if err != nil {
		return
	}
	if e, err := find(list, key); err == nil {
		c.saySkill(e)
	}
}
