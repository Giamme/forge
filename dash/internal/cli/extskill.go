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

// skillsHere asks the forge that this terminal has about skills; false when the extension brings none, or there is no forge.
func skillsHere(e extensions.Extension) (app.ForgeSkills, bool) {
	if e.Manifest == nil || len(e.Manifest.Skills) == 0 {
		return app.ForgeSkills{}, false
	}
	home, _ := os.UserHomeDir()
	return app.SkillsOf(forgefind.Find(forgefind.Env{Hint: forgeHint(), Path: os.Getenv("PATH"), Home: home, GOOS: runtime.GOOS,
		AppData: os.Getenv("APPDATA")}))
}

// skillGone is what became of the skill of an extension that was just removed.
type skillGone struct {
	Removed []string `json:"removed"`
	// Kept are the copies that somebody changed: they are the person's now.
	Kept  []string `json:"kept,omitempty"`
	Error string   `json:"error,omitempty"`
}

// removeSkill takes the skill of an extension that is gone out of the person's folders.
func removeSkill(e extensions.Extension) *skillGone {
	skills, ok := skillsHere(e)
	if !ok {
		return nil
	}
	gone, kept, err := skills.Remove(context.Background(), e.ID)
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
	skills, ok := skillsHere(e)
	if !ok {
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
