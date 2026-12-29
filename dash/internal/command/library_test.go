package command

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// onDisk is a text with the fake library's paths as this system writes absolute ones: /work/x, and
// C:/work/x on Windows, where a path with no drive is not absolute.
func onDisk(text string) string {
	if runtime.GOOS == "windows" {
		return strings.ReplaceAll(text, "/work/", "C:/work/")
	}
	return text
}

// fakeLibrary is forge's data as the library commands see it: three projects and some worktrees.
type fakeLibrary struct{}

func (fakeLibrary) Project(_ context.Context, id string) (Project, error) {
	switch id {
	case "1a2b3c4d":
		return Project{ID: id, Root: onDisk("/work/repos/payments api"), Checkouts: []string{onDisk("/work/repos/payments api"), onDisk("/work/wt/pay-hotfix")}}, nil
	case "deadbeef": // its root is gone; a linked worktree is still there
		return Project{ID: id, Root: onDisk("/work/repos/gone"), RootGone: true, Checkouts: []string{onDisk("/work/wt/gone-2")}}, nil
	case "00000000": // nothing of it is on disk
		return Project{ID: id, Root: onDisk("/work/repos/old"), RootGone: true}, nil
	}
	return Project{}, ErrNoProject
}

func (fakeLibrary) Worktrees(context.Context) ([]Worktree, error) {
	return []Worktree{
		{Path: onDisk("/work/repos/payments api/.forge-worktrees/52e6/tests"), Status: "in_use"},
		{Path: onDisk("/work/repos/payments api/.forge-worktrees/9d42/exporter"), Status: "finished"},
		{Path: onDisk("/work/repos/payments api/.forge-worktrees/9d42/docs"), Status: "finished"},
		{Path: onDisk("/work/repos/payments api/.forge-worktrees/77b0/retry"), Status: "failed"},
		{Path: onDisk("/work/repos/payments api/.forge-worktrees/3c1a/ledger"), Status: "dirty"},
		{Path: onDisk("/work/leftover"), Status: "unknown", Leftover: true},
		{Path: onDisk("/work/unknown"), Status: "unknown"},
	}, nil
}

func newLibraryRunner(t *testing.T, mode string) *harness {
	return newHarness(t, mode, func(o *Options) { o.Library = fakeLibrary{} })
}

func TestEachLibraryRequestBuildsItsForgeCommand(t *testing.T) {
	h := newLibraryRunner(t, "echo")
	const root = `'/work/repos/payments api'`
	cases := []struct {
		request string
		line    string
	}{
		{`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab","0123456789ab","ba9876543210"],"commit":"abc1234"}`,
			`forge findings fix ` + root + ` 0123456789ab ba9876543210 --commit abc1234 --actor ui --json`},
		{`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab"],"reason":"fixed by\nhand"}`,
			`forge findings fix ` + root + ` 0123456789ab --reason 'fixed by hand' --actor ui --json`},
		{`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab"],"commit":"` + strings.Repeat("3f9a0c1b", 8) + `"}`,
			`forge findings fix ` + root + ` 0123456789ab --commit ` + strings.Repeat("3f9a0c1b", 8) + ` --actor ui --json`},
		{`{"kind":"findings.dismiss","project":"1a2b3c4d","fps":["0123456789ab"],"reason":"-not ours"}`,
			`forge findings dismiss ` + root + ` 0123456789ab '--reason=-not ours' --actor ui --json`},
		{`{"kind":"findings.reopen","project":"deadbeef","fps":["0123456789ab"]}`,
			`forge findings reopen /work/wt/gone-2 0123456789ab --actor ui --json`},
		{`{"kind":"findings.to-file","project":"1a2b3c4d","fps":["0123456789ab"],"title":"Refund twice"}`,
			`forge findings to-file ` + root + ` 0123456789ab --title 'Refund twice' --actor ui --json`},
		{`{"kind":"findings.file","project":"1a2b3c4d","fps":["ba9876543210","0123456789ab"],"dry_run":true}`,
			`forge issues ` + root + ` --all-runs --include-plausible --only ba9876543210,0123456789ab --max-issues 2 --json`},
		{`{"kind":"findings.file","project":"1a2b3c4d","fps":["0123456789ab"],"title":" -Refund twice ","dry_run":true}`,
			`forge issues ` + root + ` --all-runs --include-plausible --only 0123456789ab --max-issues 1 '--title=-Refund twice' --json`},
		{`{"kind":"triage.start","project":"1a2b3c4d","spec":"sol:high","max_findings":50}`,
			`forge findings triage ` + root + ` --spec sol:high --max-findings 50 --detach --actor ui --json`},
		{`{"kind":"triage.apply","project":"1a2b3c4d","triage":"3","proposal":"p2","hash":"0a1b2c3d4e5f"}`,
			`forge findings apply ` + root + ` 3 p2 --approve 0a1b2c3d4e5f --prepare --actor ui --json`},
		{`{"kind":"triage.reject","project":"1a2b3c4d","triage":"3","proposal":"p2","reason":"keep both"}`,
			`forge findings reject ` + root + ` 3 p2 --reason 'keep both' --actor ui --json`},
		{`{"kind":"triage.reject","project":"1a2b3c4d","triage":"3","proposal":"p2","reason":"  "}`,
			`forge findings reject ` + root + ` 3 p2 --actor ui --json`},
		{`{"kind":"memory.add","project":"1a2b3c4d","checkout":"/work/wt/pay-hotfix","category":"trap","text":"Money is cents","paths":["src/a.py","src/a.py","docs/b.md"]}`,
			`forge memory add /work/wt/pay-hotfix --category trap --text 'Money is cents' --path src/a.py --path docs/b.md --actor ui --json`},
		{`{"kind":"memory.edit","project":"deadbeef","key":"verify:tests","text":"pytest -q"}`,
			`forge memory edit /work/wt/gone-2 verify:tests --text 'pytest -q' --actor ui --json`},
		{`{"kind":"memory.forget","project":"1a2b3c4d","keys":["trap:a","finding:b"],"dry_run":true}`,
			`forge memory forget ` + root + ` trap:a finding:b --dry-run --json --actor ui` + "\n" +
				`forge memory forget /work/wt/pay-hotfix trap:a finding:b --dry-run --json --actor ui`},
		{`{"kind":"skills.install","name":"changelogger","harnesses":["claude","codex","claude"],"dry_run":true}`,
			`forge skills install changelogger --harness claude --harness codex --dry-run --json --as-saved`},
		{`{"kind":"skills.update","names":["pdf","tdd"],"force":true}`, `forge skills update pdf tdd --force --json --as-saved`},
		{`{"kind":"skills.update"}`, `forge skills update --json --as-saved`},
		{`{"kind":"skills.remove","name":"pdf"}`, `forge skills remove pdf --yes --json --as-saved`},
		{`{"kind":"skills.scan"}`, `forge skills scan --json --as-saved`},
		{`{"kind":"agents.create","name":"backend","level":"user","description":" Back end ","skills":["tdd","pdf#1a2b3c4d"],"roles":["dwarf"],"instructions":"Tests first."}`,
			`forge agents create backend --level user '--description=Back end' --skill=tdd '--skill=pdf#1a2b3c4d' --mode isolated --fallback refuse --role dwarf --instructions-file - --json --no-project`},
		{`{"kind":"agents.edit","project":"1a2b3c4d","name":"payments","level":"repo","mode":"additive","fallback":"additive"}`,
			`forge agents create payments --level repo --force --mode additive --fallback additive --instructions-file - --json --repo ` + root},
		{`{"kind":"agents.remove","name":"backend","level":"user"}`, `forge agents remove backend --level user --json --no-project`},
		{`{"kind":"agents.check","project":"1a2b3c4d","names":["payments"]}`, `forge agents check payments --json --repo ` + root},
		{`{"kind":"worktrees.rm","paths":["/work/repos/payments api/.forge-worktrees/9d42/exporter","/work/leftover"],"branches":true,"dry_run":true}`,
			`forge worktrees rm '/work/repos/payments api/.forge-worktrees/9d42/exporter' /work/leftover --branches --dry-run --json --actor ui`},
		{`{"kind":"disk.compact","all":true,"dry_run":true}`, `forge runs compact --all --logs --dry-run --json`},
		{`{"kind":"disk.compact","project":"00000000","dry_run":true}`, `forge runs compact --repo /work/repos/old --logs --dry-run --json`},
		{`{"kind":"config.set","project":"1a2b3c4d","key":"repo.verify","value":"pytest -q\nruff check ."}`,
			`forge config set repo.verify 'pytest -q` + "\n" + `ruff check .' --repo ` + root + ` --json`},
		{`{"kind":"config.set","key":"decide.gate.drift","value":"shadow"}`, `forge config set decide.gate.drift shadow --json`},
		{`{"kind":"config.set","key":"summaries.model","value":"haiku:medium"}`, `forge config set summaries.model haiku:medium --json`},
		{`{"kind":"config.unset","project":"1a2b3c4d","key":"repo.setup"}`, `forge config unset repo.setup --repo ` + root + ` --json`},
		{`{"kind":"screens.on","project":"1a2b3c4d"}`, `forge screens on --repo ` + root + ` --json`},
		{`{"kind":"screens.on","project":"1a2b3c4d","start":" cd web && npm run dev "}`, `forge screens on --repo ` + root + ` --start 'cd web && npm run dev' --json`},
		{`{"kind":"screens.on","project":"1a2b3c4d","start":"-x"}`, `forge screens on --repo ` + root + ` --start=-x --json`},
		{`{"kind":"screens.auto","project":"deadbeef"}`, `forge screens auto --repo /work/wt/gone-2 --json`},
		{`{"kind":"screens.off","project":"1a2b3c4d"}`, `forge screens off --repo ` + root + ` --json`},
		{`{"kind":"app.icon"}`, `forge dash icon`},
		{`{"kind":"app.icon","remove":true}`, `forge dash icon --remove`},
	}
	for _, c := range cases {
		state := h.prepare(onDisk(c.request))
		if want := onDisk(c.line); state.Line != want {
			t.Errorf("%s\n got  %s\n want %s", c.request, state.Line, want)
		}
		if state.State != Prepared || state.ID == "" || state.Timeout <= 0 {
			t.Errorf("%s: state %+v", c.request, state)
		}
	}
	agent := h.prepare(`{"kind":"agents.create","name":"backend","level":"user","instructions":"Write the test first.\nSay which command proved it."}`)
	if agent.Input != "Write the test first.\nSay which command proved it." || !strings.HasPrefix(agent.Copy, "printf '%s' ") {
		t.Errorf("an agent's instructions go on its input: %+v", agent)
	}
	forget := h.prepare(`{"kind":"memory.forget","project":"1a2b3c4d","keys":["trap:a"],"dry_run":true}`)
	if len(forget.Steps) != 2 || !forget.DryRun {
		t.Errorf("a forget runs once per checkout, as a dry run first: %+v", forget)
	}
}

// The pictures of a look at a project's pages go into a folder of the app's own. The last look stays there while the
// next one is only shown, and goes as that one starts: names are used again, and nothing old may stand among them.
func TestALookAtAProjectsPagesFillsAFolderOfItsOwn(t *testing.T) {
	looks := t.TempDir()
	h := newHarness(t, "echo", func(o *Options) { o.Library, o.Looks = fakeLibrary{}, looks })
	own, other := filepath.Join(looks, "1a2b3c4d"), filepath.Join(looks, "deadbeef")
	for _, dir := range []string{own, other} {
		if err := errors.Join(os.MkdirAll(dir, 0o700), os.WriteFile(filepath.Join(dir, "index-1280.png"), []byte("old"), 0o600)); err != nil {
			t.Fatal(err)
		}
	}
	state := h.prepare(`{"kind":"screens.try","project":"1a2b3c4d","start":"npm run dev"}`)
	if want := onDisk(`forge screens try --repo '/work/repos/payments api' --start 'npm run dev' --out `) + Quote(own) + ` --json`; state.Line != want {
		t.Errorf("got  %s\nwant %s", state.Line, want)
	}
	if _, err := os.Stat(filepath.Join(own, "index-1280.png")); err != nil {
		t.Error("the last look went before the next one was confirmed:", err)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	if done := h.finished(state.ID); done.State != Done {
		t.Fatalf("it ended %+v", done)
	}
	if left, err := os.ReadDir(own); err != nil || len(left) != 0 {
		t.Errorf("the folder was not emptied: %v, %v", left, err)
	}
	if _, err := os.Stat(filepath.Join(other, "index-1280.png")); err != nil {
		t.Error("another project's look went with it:", err)
	}
	var none *Unavailable
	if _, err := newLibraryRunner(t, "echo").runner.Prepare(context.Background(), []byte(`{"kind":"screens.try","project":"1a2b3c4d"}`)); !errors.As(err, &none) {
		t.Errorf("with no folder it is refused: %v", err)
	}
}

func TestALibraryRequestOfTheWrongShapeIsRefused(t *testing.T) {
	h := newLibraryRunner(t, "echo")
	cases := map[string]string{
		`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab"]}`:                                     "commit or a reason",
		`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab"],"commit":"XYZ"}`:                      "commit must be",
		`{"kind":"findings.dismiss","project":"1a2b3c4d","fps":["0123456789ab"]}`:                                 "reason is required",
		`{"kind":"findings.reopen","project":"1a2b3c4d","fps":[]}`:                                                "fps must be",
		`{"kind":"findings.reopen","project":"1a2b3c4d","fps":["0123"]}`:                                          "12-hex fingerprint",
		`{"kind":"findings.reopen","project":"1A2B3C4D","fps":["0123456789ab"]}`:                                  "not a project's id",
		`{"kind":"findings.reopen","fps":["0123456789ab"]}`:                                                       "project is required",
		`{"kind":"findings.reopen","project":"1a2b3c4d","fps":["0123456789ab"],"run":"p1"}`:                       `unknown field "run"`,
		`{"kind":"findings.to-file","project":"1a2b3c4d","fps":["0123456789ab"],"title":"a\u0007b"}`:              "title must be",
		`{"kind":"findings.file","project":"1a2b3c4d","fps":["0123456789ab"],"title":" ","dry_run":true}`:         "title must be",
		`{"kind":"findings.file","project":"1a2b3c4d","fps":[` + manyFPs(26) + `],"dry_run":true}`:                "at most 25 findings",
		`{"kind":"findings.reopen","project":"00000000","fps":["0123456789ab"]}`:                                  "no folder of this project",
		`{"kind":"triage.start","project":"1a2b3c4d","spec":"sol high"}`:                                          "spec must be",
		`{"kind":"triage.start","project":"1a2b3c4d","spec":"sol","max_findings":0}`:                              "max_findings must be",
		`{"kind":"triage.apply","project":"1a2b3c4d","triage":"x","proposal":"p1","hash":"0a1b2c3d"}`:             "triage's number",
		`{"kind":"triage.apply","project":"1a2b3c4d","triage":"1","proposal":"1","hash":"0a1b2c3d"}`:              "proposal's id",
		`{"kind":"triage.apply","project":"1a2b3c4d","triage":"1","proposal":"p1","hash":"zz"}`:                   "proposal's hash",
		`{"kind":"memory.add","project":"1a2b3c4d","category":"idea","text":"x"}`:                                 "category must be",
		`{"kind":"memory.add","project":"1a2b3c4d","category":"trap","text":"two\nlines"}`:                        "text must be one line",
		`{"kind":"memory.add","project":"1a2b3c4d","category":"trap","text":"x","paths":["../up"]}`:               "relative path",
		`{"kind":"memory.add","project":"1a2b3c4d","category":"trap","text":"x","paths":["/abs"]}`:                "relative path",
		`{"kind":"memory.add","project":"1a2b3c4d","checkout":"/elsewhere","category":"trap","text":"x"}`:         "not a checkout",
		`{"kind":"memory.edit","project":"1a2b3c4d","key":"nokey","text":"x"}`:                                    "category:key",
		`{"kind":"memory.forget","project":"1a2b3c4d","keys":[],"dry_run":true}`:                                  "keys must be",
		`{"kind":"memory.forget","project":"00000000","keys":["trap:a"],"dry_run":true}`:                          "no checkout",
		`{"kind":"skills.install","name":"Bad Name","dry_run":true}`:                                              "marketplace skill's name",
		`{"kind":"skills.install","name":"pdf","harnesses":["vim"],"dry_run":true}`:                               "not one of",
		`{"kind":"skills.update","names":["-x"]}`:                                                                 "marketplace skill's name",
		`{"kind":"skills.scan","force":true}`:                                                                     `unknown field "force"`,
		`{"kind":"agents.create","name":"Backend","level":"user"}`:                                                "name must be",
		`{"kind":"agents.create","name":"backend","level":"global"}`:                                              "level must be",
		`{"kind":"agents.create","name":"backend","level":"repo"}`:                                                "needs the project",
		`{"kind":"agents.create","name":"backend","level":"user","mode":"both"}`:                                  "mode must be",
		`{"kind":"agents.create","name":"backend","level":"user","roles":["boss"]}`:                               "neither dwarf nor qa",
		`{"kind":"agents.create","name":"backend","level":"user","description":"a\nb"}`:                           "description must be",
		`{"kind":"agents.create","name":"backend","level":"user","skills":["-x"]}`:                                "skill's name",
		`{"kind":"worktrees.rm","paths":[],"dry_run":true}`:                                                       "paths must be",
		`{"kind":"worktrees.rm","paths":["/work/nowhere"],"dry_run":true}`:                                        "Worktrees panel lists",
		`{"kind":"worktrees.rm","paths":["/work/repos/payments api/.forge-worktrees/52e6/tests"],"dry_run":true}`: "cannot be removed",
		`{"kind":"worktrees.rm","paths":["/work/unknown"],"dry_run":true}`:                                        "cannot be removed",
		`{"kind":"worktrees.rm","paths":["relative"],"dry_run":true}`:                                             "absolute path",
		`{"kind":"worktrees.rm","paths":["/work/leftover"],"force":true}`:                                         `unknown field "force"`,
		`{"kind":"disk.compact","dry_run":true}`:                                                                  "a project or all",
		`{"kind":"disk.compact","project":"1a2b3c4d","all":true,"dry_run":true}`:                                  "a project or all",
		`{"kind":"disk.compact","project":"99999999","dry_run":true}`:                                             "does not list this project",
		`{"kind":"screens.on","project":"1a2b3c4d","start":" "}`:                                                  "start is empty",
		`{"kind":"screens.on","project":"1a2b3c4d","start":"npm run dev\nrm x"}`:                                  "in one line",
		`{"kind":"screens.on","project":"1a2b3c4d","start":"` + strings.Repeat("x", 1001) + `"}`:                  "at most 1000",
		`{"kind":"screens.off","project":"1a2b3c4d","start":"npm run dev"}`:                                       `unknown field "start"`,
		`{"kind":"screens.auto","project":"00000000"}`:                                                            "no folder of this project",
		`{"kind":"config.set","key":"jev.enabled","value":"on"}`:                                                  "jev.enabled is gone",
		`{"kind":"config.set","key":"repo.secret","value":"x"}`:                                                   "key must be one of",
		`{"kind":"config.set","key":"repo.verify","value":"pytest"}`:                                              "name its project",
		`{"kind":"config.set","key":"retro","value":"on","project":"1a2b3c4d"}`:                                   "leave project out",
		`{"kind":"config.set","key":"repo.verify","value":"--rm","project":"1a2b3c4d"}`:                           "not an acceptable value",
		`{"kind":"config.set","key":"repo.verify","value":"  ","project":"1a2b3c4d"}`:                             "must not be empty",
		`{"kind":"config.set","key":"summaries.model","value":"a b\n"}`:                                           "one line",
		`{"kind":"config.set","key":"retro"}`:                                                                     "value is required",
		`{"kind":"config.unset","key":"decide.gate.drift"}`:                                                       "set its mode to off",

		`{"kind":"findings.fix","project":"1a2b3c4d","fps":["0123456789ab"],"commit":"` + strings.Repeat("a", 65) + `"}`: "commit must be",
	}
	for request, want := range cases {
		_, err := h.runner.Prepare(context.Background(), []byte(onDisk(request)))
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v, want an error saying %q", request, err, want)
		}
	}
	none := newHarness(t, "echo")
	if _, err := none.runner.Prepare(context.Background(), []byte(onDisk(`{"kind":"worktrees.rm","paths":["/work/leftover"],"dry_run":true}`))); !errors.Is(err, ErrNoData) {
		t.Errorf("with no forge data, a worktree is not removed: %v", err)
	}
	if _, err := none.runner.Prepare(context.Background(), []byte(`{"kind":"findings.reopen","project":"1a2b3c4d","fps":["0123456789ab"]}`)); !errors.Is(err, ErrNoData) {
		t.Errorf("with no forge data, a project is not known: %v", err)
	}
}

// manyFPs are n fingerprints, as a JSON list holds them.
func manyFPs(n int) string {
	fps := make([]string, n)
	for i := range fps {
		fps[i] = fmt.Sprintf(`"%012x"`, i)
	}
	return strings.Join(fps, ",")
}

func TestARemovalOrAnInstallRunsOnlyAfterItsDryRun(t *testing.T) {
	cases := []struct{ dry, other, real string }{
		{`{"kind":"worktrees.rm","paths":["/work/leftover","/work/repos/payments api/.forge-worktrees/77b0/retry"],"dry_run":true}`,
			`{"kind":"worktrees.rm","paths":["/work/leftover","/work/repos/payments api/.forge-worktrees/77b0/retry"],"branches":true}`,
			`{"kind":"worktrees.rm","paths":["/work/repos/payments api/.forge-worktrees/77b0/retry","/work/leftover"]}`},
		{`{"kind":"findings.file","project":"1a2b3c4d","fps":["0123456789ab"],"title":"Refund twice","dry_run":true}`,
			`{"kind":"findings.file","project":"1a2b3c4d","fps":["0123456789ab"],"title":"Another"}`,
			`{"kind":"findings.file","project":"1a2b3c4d","fps":["0123456789ab"],"title":"Refund twice"}`},
		{`{"kind":"memory.forget","project":"1a2b3c4d","keys":["trap:a","trap:b"],"dry_run":true}`,
			`{"kind":"memory.forget","project":"1a2b3c4d","keys":["trap:a"]}`,
			`{"kind":"memory.forget","project":"1a2b3c4d","keys":["trap:b","trap:a"]}`},
		{`{"kind":"skills.install","name":"changelogger","harnesses":["claude"],"dry_run":true}`,
			`{"kind":"skills.install","name":"changelogger","harnesses":["claude"],"force":true}`,
			`{"kind":"skills.install","name":"changelogger","harnesses":["claude"]}`},
		{`{"kind":"disk.compact","project":"1a2b3c4d","dry_run":true}`,
			`{"kind":"disk.compact","all":true}`,
			`{"kind":"disk.compact","project":"1a2b3c4d"}`},
	}
	for _, c := range cases {
		c.dry, c.other, c.real = onDisk(c.dry), onDisk(c.other), onDisk(c.real)
		h := newLibraryRunner(t, "echo")
		if _, err := h.runner.Prepare(context.Background(), []byte(c.real)); !errors.Is(err, ErrDryRunFirst) {
			t.Fatalf("%s with no dry run: %v", c.real, err)
		}
		dry := h.prepare(c.dry)
		if !dry.DryRun {
			t.Errorf("%s is not marked a dry run", c.dry)
		}
		if _, err := h.runner.Start(dry.ID); err != nil {
			t.Fatal(err)
		}
		if state := h.finished(dry.ID); state.State != Done {
			t.Fatalf("the dry run %s: %+v", c.dry, state)
		}
		if _, err := h.runner.Prepare(context.Background(), []byte(c.other)); !errors.Is(err, ErrDryRunFirst) {
			t.Errorf("%s, with other choices than its dry run: %v", c.other, err)
		}
		real := h.prepare(c.real)
		if real.DryRun || strings.Contains(real.Line, "--dry-run") {
			t.Errorf("%s: %s", c.real, real.Line)
		}
		if _, err := h.runner.Start(real.ID); err != nil {
			t.Fatal(err)
		}
		h.finished(real.ID)
		if _, err := h.runner.Prepare(context.Background(), []byte(c.real)); !errors.Is(err, ErrDryRunFirst) {
			t.Errorf("%s again needs its own dry run: %v", c.real, err)
		}
	}
}

func TestAMemoryCommandRunsInEachCheckout(t *testing.T) {
	h := newLibraryRunner(t, "echo")
	state := h.prepare(`{"kind":"memory.add","project":"1a2b3c4d","category":"verify","text":"run pytest -q"}`)
	if len(state.Steps) != 2 {
		t.Fatalf("steps %v", state.Steps)
	}
	if _, err := h.runner.Start(state.ID); err != nil {
		t.Fatal(err)
	}
	done := h.finished(state.ID)
	if done.State != Done {
		t.Fatalf("%+v", done)
	}
	out := text(done)
	for _, checkout := range []string{onDisk("/work/repos/payments api"), onDisk("/work/wt/pay-hotfix")} {
		if !strings.Contains(out, `["memory","add","`+checkout+`","--category","verify","--text","run pytest -q","--actor","ui","--json"]`) {
			t.Errorf("forge was not asked to add the learning in %s: %s", checkout, out)
		}
	}
}

func TestOneLibraryCommandOfAKindAtATime(t *testing.T) {
	h := newLibraryRunner(t, "sleep")
	first := h.prepare(`{"kind":"skills.update"}`)
	second := h.prepare(`{"kind":"skills.remove","name":"pdf"}`)
	if _, err := h.runner.Start(first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := h.runner.Start(second.ID); !errors.Is(err, ErrBusy) {
		t.Errorf("a second skills command while one runs: %v", err)
	}
	check := h.prepare(`{"kind":"agents.check"}`)
	if _, err := h.runner.Start(check.ID); err != nil {
		t.Errorf("an agents check does not wait for a skills command: %v", err)
	}
}
