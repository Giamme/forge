package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
	"github.com/Giamme/forge/dash/internal/proc"
)

// ExitProblems is an ext command's exit code when an extension has problems (check, add, enable).
const ExitProblems = 5

// devEvery is how often `ext dev` looks at the folder.
var devEvery = 500 * time.Millisecond

// extVerbs are the ext commands, as an unknown one is answered with them, and extAlso the words that other tools which
// install things have for some.
const extVerbs = "new, check, dev, add, update, index, list, rm, enable, disable, models, tools, call, dir or schema"

var extAlso = map[string]string{"install": "add", "upgrade": "update", "ls": "list", "remove": "rm", "uninstall": "rm", "delete": "rm"}

// ext is `forge dash ext <verb>`: write, check, try and install the app's extensions (Contract 4 of the
// extensions plan). Every verb takes --json. Verbs that change the installed set go through the running
// app when there is one, since it keeps the consent file; with no app they change the files themselves.
// None of them allows an extension: that is the card in the app, which a person accepts.
func ext(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageError(stderr, "ext needs %s", extVerbs)
	}
	verb := args[0]
	if known := extAlso[verb]; known != "" {
		verb = known
	}
	takes := map[string]bool{}
	booleans := map[string]bool{"json": true}
	switch verb {
	case "new":
		takes["in"], takes["template"] = true, true
	case "list":
		takes["project"] = true
		booleans["for-planning"], booleans["for-tasks"] = true, true
	case "enable", "disable":
		takes["project"] = true
	case "add":
		booleans["replace"] = true
		takes["path"] = true
	case "update":
		takes["ref"] = true
		booleans["check"] = true
	case "index":
		booleans["refresh"] = true
	case "schema":
		booleans["types"] = true
	case "check":
		booleans["live"] = true
	case "tools":
		takes["project"] = true
	case "call":
		takes["project"] = true
		takes["fields"], takes["by"], takes["talk"] = true, true, true
	}
	flags, positional, err := options(args[1:], takes, booleans)
	if err != nil {
		return usageError(stderr, "%v", err)
	}
	c := &extCmd{stdout: stdout, stderr: stderr, json: flags["json"] == "true"}
	want := func(n int, what string) bool {
		if len(positional) == n {
			return true
		}
		usageError(stderr, "ext %s takes %s", verb, what)
		return false
	}
	switch verb {
	case "schema":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		text := extensions.SchemaText()
		if flags["types"] == "true" {
			text = extensions.KitTypes()
		}
		_, _ = stdout.Write(text)
		return launcher.ExitOK
	case "dir":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		return c.dir()
	case "new":
		if !want(1, "one name") {
			return launcher.ExitUsage
		}
		in := flags["in"]
		if in == "" {
			in = "."
		}
		if t := flags["template"]; t != "" && !slices.Contains(extensions.Templates, t) {
			return usageError(stderr, "ext new --template takes %s", strings.Join(extensions.Templates, " or "))
		}
		return c.create(positional[0], in, flags["template"])
	case "check":
		if len(positional) == 0 {
			return usageError(stderr, "ext check needs a folder")
		}
		return c.check(ctx, positional, flags["live"] == "true")
	case "add":
		if !want(1, "one folder, or a repository: owner/repo[@ref]") {
			return launcher.ExitUsage
		}
		// Ctrl C ends the fetch, git and all, and what it had fetched goes away.
		ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
		defer stop()
		return c.add(ctx, positional[0], flags["path"], flags["replace"] == "true")
	case "index":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		return c.index(ctx, flags["refresh"] == "true")
	case "update":
		if len(positional) > 1 {
			return usageError(stderr, "ext update takes one extension, or none for every one installed from a repository")
		}
		name := ""
		if len(positional) == 1 {
			name = positional[0]
		}
		if flags["ref"] != "" && name == "" {
			return usageError(stderr, "ext update --ref needs the extension it is for")
		}
		ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
		defer stop()
		return c.update(ctx, name, flags["ref"], flags["check"] == "true")
	case "list":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		if flags["for-planning"] == "true" {
			return c.forPlanning(flags["project"])
		}
		if flags["for-tasks"] == "true" {
			return c.forTasks(flags["project"])
		}
		return c.list(flags["project"])
	case "enable", "disable":
		if !want(1, "one extension: its id or key") {
			return launcher.ExitUsage
		}
		return c.setOn(positional[0], flags["project"], verb == "enable")
	case "rm":
		if !want(1, "one extension: its id or key") {
			return launcher.ExitUsage
		}
		return c.remove(positional[0])
	case "dev":
		if !want(1, "one folder") {
			return launcher.ExitUsage
		}
		return c.dev(ctx, positional[0])
	case "models":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		return c.models()
	case "tools":
		if !want(0, "no argument") {
			return launcher.ExitUsage
		}
		return c.tools(ctx, flags["project"])
	case "call":
		if len(positional) == 0 {
			return usageError(stderr, "ext call needs a tool: its name as ext tools lists it")
		}
		return c.call(ctx, positional[0], positional[1:], toolCall{fields: flags["fields"], project: flags["project"], by: flags["by"], talk: flags["talk"]}, os.Stdin)
	}
	return usageError(stderr, "unknown ext command: %s. There are %s", verb, strings.Replace(extVerbs, " or ", " and ", 1))
}

type extCmd struct {
	stdout, stderr io.Writer
	json           bool
}

// fail says what went wrong: on stderr, and as {"error": …} on stdout with --json.
func (c *extCmd) fail(code int, format string, args ...any) int {
	text := fmt.Sprintf(format, args...)
	if c.json {
		c.emit(map[string]string{"error": text})
	}
	fmt.Fprintf(c.stderr, "forge dash: %s\n", text)
	return code
}

func (c *extCmd) emit(v any) {
	body, _ := json.MarshalIndent(v, "", "  ")
	fmt.Fprintln(c.stdout, string(body))
}

// running is the app's server record when the app is running and answers as itself.
func running() *launcher.State {
	dir, err := paths.StateDir()
	if err != nil {
		return nil
	}
	state := launcher.ReadState(dir)
	if launcher.Confirm(state) == nil {
		return nil
	}
	return state
}

// noApp says why the app cannot be asked: from the sandbox of an agent it is out of reach, whether it runs or not. start is how to
// go on where it does not.
func noApp(start string) string {
	if sandbox := proc.AgentSandbox(); sandbox != "" {
		return "the app cannot be reached from " + sandbox + ": run this outside of the sandbox"
	}
	return "the app is not running: start it with " + start
}

// local opens the extensions as the app would, for when it is not running.
func local() (*extensions.Manager, error) {
	config, err := paths.ConfigDir()
	if err != nil {
		return nil, fmt.Errorf("cannot find the settings folder: %w", err)
	}
	prefs := filepath.Join(config, "prefs.json")
	opts := extensions.Options{Dir: extensions.Dir(prefs), Consent: extensions.ConsentPath(prefs), BuiltIn: extensions.BuiltInFS(),
		Drafts: extensions.DraftsDir(prefs)}
	if state, err := paths.StateDir(); err == nil {
		opts.Data = filepath.Join(state, "extensions")
	}
	if data, err := paths.DataDir(); err == nil {
		opts.Models = filepath.Join(data, "models")
	}
	m, _ := extensions.Open(opts)
	return m, nil
}

// installed is the list of extensions: the running app's, else read from the files.
func installed(project string) (extensions.List, error) {
	if app := running(); app != nil {
		var list extensions.List
		path := "/app/extensions"
		if project != "" {
			path += "?project=" + url.QueryEscape(project)
		}
		status, err := launcher.Request(app, http.MethodGet, path, nil, &list)
		if err != nil {
			return list, fmt.Errorf("the app did not answer: %w", err)
		}
		if status != http.StatusOK {
			return list, fmt.Errorf("the app answered %d", status)
		}
		return list, nil
	}
	m, err := local()
	if err != nil {
		return extensions.List{}, err
	}
	return m.List(project), nil
}

func absProject(project string) (string, error) {
	if project == "" {
		return "", nil
	}
	abs, err := filepath.Abs(project)
	if err != nil {
		return "", err
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return "", fmt.Errorf("%s is not a folder", abs)
	}
	return abs, nil
}

func (c *extCmd) dir() int {
	list, err := installed("")
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(map[string]string{"dir": list.Dir})
	} else {
		fmt.Fprintln(c.stdout, list.Dir)
	}
	return launcher.ExitOK
}

func (c *extCmd) create(name, in, template string) int {
	dir, files, err := extensions.New(in, name, template)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(map[string]any{"dir": dir, "id": filepath.Base(dir), "files": files})
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Wrote %s: %s.\n", dir, strings.Join(files, ", "))
	fmt.Fprintf(c.stdout, "Next: forge dash ext dev %s shows it in the running app and reloads it on every save;\n", dir)
	fmt.Fprintf(c.stdout, "forge dash ext check %s checks it, and forge dash ext add %s installs it.\n", dir, dir)
	return launcher.ExitOK
}

// checked is one folder's check, as check --json gives it.
type checked struct {
	OK       bool                 `json:"ok"`
	ID       string               `json:"id,omitempty"`
	Name     string               `json:"name,omitempty"`
	Dir      string               `json:"dir"`
	Problems []extensions.Problem `json:"problems"`
	Warnings []extensions.Problem `json:"warnings"`
	// Live, with --live: what its pages met in the running app (script errors, refusals), and why
	// nothing could be seen when that is so.
	Live     []extensions.Problem `json:"live,omitempty"`
	LiveNote string               `json:"live_note,omitempty"`
}

// checkFolder checks the extension in path: its folder, or its forge-extension.json.
func checkFolder(path string) checked {
	abs, err := filepath.Abs(path)
	if err == nil && filepath.Base(abs) == extensions.ManifestName {
		if info, serr := os.Stat(abs); serr == nil && !info.IsDir() {
			abs = filepath.Dir(abs)
		}
	}
	r := checked{Dir: abs, Problems: []extensions.Problem{}, Warnings: []extensions.Problem{}}
	if err != nil {
		r.Problems = append(r.Problems, extensions.Problem{File: path, Problem: err.Error()})
		return r
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		r.Problems = append(r.Problems, extensions.Problem{File: path, Problem: "it is not a folder", Fix: "name the extension's folder"})
		return r
	}
	manifest, problems := extensions.Check(os.DirFS(abs), abs)
	r.Problems = problems
	if manifest != nil {
		r.ID, r.Name = manifest.ID, manifest.Name
		r.Warnings = extensions.Warnings(os.DirFS(abs), manifest)
	}
	r.OK = len(r.Problems) == 0
	return r
}

func (c *extCmd) check(ctx context.Context, paths []string, live bool) int {
	code := launcher.ExitOK
	results := map[string]checked{}
	for _, path := range paths {
		r := checkFolder(path)
		if live && r.OK {
			r.Live, r.LiveNote = liveProblems(ctx, r.Dir)
			r.OK = len(r.Live) == 0
		}
		if !r.OK {
			code = ExitProblems
		} else if r.LiveNote != "" && code == launcher.ExitOK {
			// Asked to look in the app and could not: not a pass.
			code = launcher.ExitState
		}
		results[path] = r
		if !c.json {
			c.report(c.stdout, path, r)
		}
	}
	if c.json {
		c.emit(results)
	}
	return code
}

func (c *extCmd) report(out io.Writer, path string, r checked) {
	switch {
	case r.OK:
		fmt.Fprintf(out, "%s: an extension the app takes (%s, %q)\n", path, r.ID, r.Name)
	case len(r.Problems) == 0:
		fmt.Fprintf(out, "%s: the app takes it (%s, %q), and %d thing(s) went wrong in its pages\n", path, r.ID, r.Name, len(r.Live))
	default:
		fmt.Fprintf(out, "%s: %d problem(s), the app would not run it\n", path, len(r.Problems))
	}
	for _, p := range r.Problems {
		fmt.Fprintf(out, "  problem: %s\n", p)
	}
	for _, w := range r.Warnings {
		fmt.Fprintf(out, "  warning: %s\n", w)
	}
	for _, p := range r.Live {
		fmt.Fprintf(out, "  in the app: %s\n", p)
	}
	if r.LiveNote != "" {
		fmt.Fprintf(out, "  in the app: %s\n", r.LiveNote)
	}
}

// liveProblems loads the panels of the extension in dir in the running app (a probe: each open page
// loads them hidden for a few seconds), and answers what they met there: script errors and refusals,
// as the Extensions panel lists them. The note says why nothing could be seen.
func liveProblems(ctx context.Context, dir string) ([]extensions.Problem, string) {
	app := running()
	if app == nil {
		return nil, noApp("forge dash, then check again with --live")
	}
	list, err := installed("")
	if err != nil {
		return nil, err.Error()
	}
	var found *extensions.Extension
	for i, e := range list.Extensions {
		if e.Dir != "" && sameFolder(e.Dir, dir) {
			found = &list.Extensions[i]
			break
		}
	}
	if found == nil {
		return nil, "the app has no extension from this folder: forge dash ext dev " + dir + " shows it there"
	}
	if found.State != extensions.StateOn {
		return nil, fmt.Sprintf("it is %s in the app: accept its card in the Extensions panel, then check again", found.State)
	}
	started := time.Now().UnixMilli()
	var probed struct {
		Pages   int `json:"pages"`
		Seconds int `json:"seconds"`
	}
	status, err := launcher.Request(app, http.MethodPost, "/app/extensions/probe", map[string]string{"key": found.Key}, &probed)
	if err != nil || status != http.StatusOK {
		return nil, fmt.Sprintf("the app did not load its panels (%d %v)", status, err)
	}
	if probed.Pages == 0 {
		return nil, "no page of the app is open, so nothing loaded its panels: open the app, then check again"
	}
	select {
	case <-ctx.Done():
		return nil, "stopped"
	case <-time.After(time.Duration(probed.Seconds)*time.Second + 500*time.Millisecond):
	}
	list, err = installed("")
	if err != nil {
		return nil, err.Error()
	}
	var met []extensions.Problem
	for _, e := range list.Extensions {
		if e.Key != found.Key {
			continue
		}
		for _, p := range e.Runtime {
			if p.At >= started {
				met = append(met, p)
			}
		}
	}
	return met, ""
}

func sameFolder(a, b string) bool {
	ia, errA := os.Stat(a)
	ib, errB := os.Stat(b)
	if errA != nil || errB != nil {
		return filepath.Clean(a) == filepath.Clean(b)
	}
	return os.SameFile(ia, ib)
}

func (c *extCmd) add(ctx context.Context, from, inside string, replace bool) int {
	var origin *extensions.Origin
	if _, err := os.Stat(from); errors.Is(err, fs.ErrNotExist) && !strings.ContainsAny(from, "/\\") && inside == "" && !replace {
		return c.addFromIndex(ctx, from)
	}
	if _, err := os.Stat(from); errors.Is(err, fs.ErrNotExist) {
		o, err := extensions.ParseRepo(from)
		if errors.Is(err, extensions.ErrNotARepository) {
			return c.fail(launcher.ExitUsage, "there is no folder %s, and it is %v", from, err)
		}
		if err != nil {
			return c.fail(launcher.ExitUsage, "%v", err)
		}
		if err := extensions.CheckPath(inside); err != nil {
			return c.fail(launcher.ExitUsage, "--path: %v", err)
		}
		if inside != "" {
			o.Path = inside
		}
		origin = &o
	} else if inside != "" {
		return c.fail(launcher.ExitUsage, "--path is for a repository; give the folder itself")
	}
	list, err := installed("")
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	var done extensions.Installed
	var problems []extensions.Problem
	if origin != nil {
		done, problems, err = extensions.AddFromRepo(ctx, *origin, list.Dir, replace, time.Now())
	} else {
		done, problems, err = extensions.Install(from, list.Dir, replace)
	}
	if errors.Is(err, extensions.ErrHasProblems) {
		r := checked{Dir: from, Problems: problems, Warnings: []extensions.Problem{}}
		if c.json {
			c.emit(map[string]any{"error": "the extension has problems, so it was not added", "problems": problems})
		} else {
			c.report(c.stderr, from, r)
		}
		return ExitProblems
	}
	if errors.Is(err, extensions.ErrInstalled) {
		return c.fail(launcher.ExitState, "%v; --replace puts this one in its place", err)
	}
	var elsewhere *extensions.ElsewhereError
	if errors.As(err, &elsewhere) {
		return c.elsewhere(from, elsewhere)
	}
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(done)
		return launcher.ExitOK
	}
	verb := "Added"
	if done.Replaced {
		verb = "Replaced"
	}
	fmt.Fprintf(c.stdout, "%s %s (%s) in %s: %d files.\n", verb, done.Name, done.ID, done.Dir, done.Files)
	if done.Origin != nil {
		fmt.Fprintf(c.stdout, "From %s at commit %s; forge dash ext update %s looks for a newer one.\n", done.Origin.Repo, extensions.Short(done.Origin.Commit), done.ID)
	}
	if len(done.Skipped) > 0 {
		fmt.Fprintf(c.stdout, "Left out (dot files and links): %s.\n", strings.Join(done.Skipped, ", "))
	}
	fmt.Fprintln(c.stdout, stands(done.Key))
	return launcher.ExitOK
}

// elsewhere names the extensions a repository has, each with the line that adds it.
func (c *extCmd) elsewhere(from string, e *extensions.ElsewhereError) int {
	if c.json {
		c.emit(map[string]any{"error": e.Error(), "found": e.Found})
		return launcher.ExitState
	}
	code := c.fail(launcher.ExitState, "%v", e)
	for _, f := range e.Found {
		line := "forge dash ext add " + from
		if f.Path != "" {
			line += " --path " + f.Path
		}
		fmt.Fprintf(c.stderr, "  %-60s  %s\n", line, f.Name)
	}
	return code
}

// stands says how the extension key stands now that its files are other ones: whether it runs.
func stands(key string) string {
	list, _ := installed("")
	e, _ := find(list, key)
	switch e.State {
	case extensions.StateOn:
		return "It asks for nothing new, so it stays on."
	case extensions.StateOff:
		return "It is turned off, as it was."
	case extensions.StateChanged:
		return "It asks for something you have not allowed: it is off until you accept the difference on its card, in the app's Extensions."
	case extensions.StateProblems:
		return "It cannot run: forge dash ext list says why."
	case extensions.StateReplaced:
		return "It stands back while a copy of it is being written (forge dash ext dev)."
	}
	return "The app shows its card under Extensions; it runs only once the card is accepted."
}

func (c *extCmd) addFromIndex(ctx context.Context, id string) int {
	m, err := local()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	e, problems, err := m.InstallFromIndex(ctx, id)
	switch {
	case errors.Is(err, extensions.ErrHasProblems):
		if c.json {
			c.emit(map[string]any{"error": "the extension has problems, so it was not added", "problems": problems})
		} else {
			c.report(c.stderr, id, checked{Dir: id, Problems: problems, Warnings: []extensions.Problem{}})
		}
		return ExitProblems
	case errors.Is(err, extensions.ErrNotInIndex):
		return c.fail(launcher.ExitUsage, "there is no folder %s, and the index has no extension %s: forge dash ext index lists it", id, id)
	case errors.Is(err, extensions.ErrInstalled):
		return c.fail(launcher.ExitState, "%v; forge dash ext update %s brings it to the index's commit", err, id)
	case err != nil:
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(e)
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "Added %s (%s) from the index: %s at commit %s, in %s.\n", e.Name, e.ID, e.Origin.Repo, extensions.Short(e.Origin.Commit), e.Dir)
	fmt.Fprintln(c.stdout, "The app shows its card under Extensions; it runs only once the card is accepted.")
	return launcher.ExitOK
}

// indexFacts are what one needs to know before an install beside what the extension is for: what its models weigh and
// under which license, the programs it talks to, and its tools for AIs.
func indexFacts(e extensions.IndexEntry) []string {
	var out []string
	for _, m := range e.Models {
		line := fmt.Sprintf("Model: %s, %s", m.Title, m.License)
		if m.Size > 0 {
			line += fmt.Sprintf(", %s from %s once you ask for it", extensions.SizeText(m.Size), strings.Join(m.Hosts, ", "))
		} else {
			line += ", in its folder"
		}
		if slices.Contains(m.Needs, "gpu") {
			line += "; needs a graphics card"
		}
		out = append(out, line)
	}
	for _, p := range e.Local {
		line := fmt.Sprintf("Talks to %s on this computer, port %d, while you run it", p.Title, p.Port)
		if p.Optional {
			line += "; works without it, too"
		}
		out = append(out, line)
	}
	switch {
	case e.Tools == 1:
		out = append(out, "1 tool for your AI")
	case e.Tools > 1:
		out = append(out, fmt.Sprintf("%d tools for your AI", e.Tools))
	}
	return out
}

// unused is what the store of models keeps for no extension any more.
type unused struct {
	Files int64 `json:"files"`
	Bytes int64 `json:"bytes"`
}

// models lists the models of the extensions that are on: what of each is here, and what it weighs. It gets none and
// deletes none: a person does, in the app, where it says what comes and from where.
func (c *extCmd) models() int {
	var now struct {
		Models []extensions.ModelState `json:"models"`
		Unused unused                  `json:"unused"`
	}
	if app := running(); app != nil {
		status, err := launcher.Request(app, http.MethodGet, "/app/extensions/models", nil, &now)
		if err != nil {
			return c.fail(launcher.ExitState, "the app did not answer: %v", err)
		}
		if status != http.StatusOK {
			return c.fail(launcher.ExitState, "the app answered %d", status)
		}
	} else {
		m, err := local()
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		files, bytes := m.UnusedModels()
		now.Models, now.Unused = m.Models(), unused{Files: int64(files), Bytes: bytes}
	}
	if c.json {
		c.emit(now)
		return launcher.ExitOK
	}
	if len(now.Models) == 0 {
		fmt.Fprintln(c.stdout, "No extension that is on brings a model.")
	}
	for _, m := range now.Models {
		fmt.Fprintf(c.stdout, "%-20s %s, of %s\n%-20s %s\n%-20s %s\n", m.ID, m.Title, m.Extension, "", modelStands(m), "", modelFacts(m))
	}
	if now.Unused.Files > 0 {
		fmt.Fprintf(c.stdout, "%s belong to no extension any more: Settings, Storage in the app deletes them.\n", extensions.SizeText(now.Unused.Bytes))
	}
	return launcher.ExitOK
}

// modelStands says how much of a model is here.
func modelStands(m extensions.ModelState) string {
	some := fmt.Sprintf("%s of %s", extensions.SizeText(m.Have), extensions.SizeText(m.Size))
	switch m.State {
	case extensions.ModelReady:
		if m.Size == 0 {
			return "here, in the extension's folder"
		}
		return "here, " + extensions.SizeText(m.Size)
	case extensions.ModelWaiting:
		return "waits for another one to be here, " + some
	case extensions.ModelGetting:
		if m.Rate > 0 {
			some += fmt.Sprintf(", %s a second", extensions.SizeText(m.Rate))
		}
		return "comes now, " + some
	case extensions.ModelPaused:
		return "paused, " + some
	case extensions.ModelFailed:
		return "did not come: " + m.Problem
	}
	return fmt.Sprintf("not here: %s from %s, once you press Get it in the app", extensions.SizeText(m.Size), strings.Join(m.Hosts, ", "))
}

// modelFacts are what one should know before it is here.
func modelFacts(m extensions.ModelState) string {
	line := m.License
	if slices.Contains(m.Needs, "gpu") {
		line += ", needs a graphics card"
	}
	if m.Memory > 0 {
		line += fmt.Sprintf(", takes %s of memory", extensions.SizeText(int64(m.Memory)*1e6))
	}
	return line
}

// index lists the index of known extensions.
func (c *extCmd) index(ctx context.Context, refresh bool) int {
	m, err := local()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	x, err := m.Index(ctx, refresh)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		c.emit(x)
		return launcher.ExitOK
	}
	if x.Note != "" {
		fmt.Fprintf(c.stdout, "The index could not be read just now, so this is the copy of %s: %s\n", x.At.Local().Format("2 Jan 15:04"), x.Note)
	}
	for _, e := range x.Extensions {
		mark := ""
		switch {
		case e.Current:
			mark = " (installed)"
		case e.Elsewhere:
			mark = " (installed from elsewhere)"
		case e.Newer && e.Installed != "":
			mark = " (installed; its update needs a newer forge)"
		case e.Newer:
			mark = " (needs a newer forge)"
		case e.Installed != "":
			mark = " (installed, with an update: forge dash ext update " + e.ID + ")"
		}
		fmt.Fprintf(c.stdout, "%-20s %s%s\n", e.ID, e.Name, mark)
		fmt.Fprintf(c.stdout, "%-20s %s at %s\n", "", e.Place(), extensions.Short(e.Commit))
		if e.About != "" {
			fmt.Fprintf(c.stdout, "%-20s %s\n", "", e.About)
		}
		for _, line := range indexFacts(e) {
			fmt.Fprintf(c.stdout, "%-20s %s\n", "", line)
		}
	}
	if len(x.Extensions) == 0 {
		fmt.Fprintln(c.stdout, "The index lists no extension yet.")
	}
	return launcher.ExitOK
}

// update brings extensions installed from a repository to their ref's newest commit: the one named,
// or every one. With check it only says which have a newer commit.
func (c *extCmd) update(ctx context.Context, name, ref string, look bool) int {
	list, err := installed("")
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	var todo []extensions.Extension
	if name != "" {
		e, err := find(list, name)
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		if e.Source != extensions.SourceUser || e.Origin == nil {
			return c.fail(launcher.ExitState, "%s was not installed from a repository, so there is nothing to update it from", e.Name)
		}
		todo = append(todo, e)
	} else {
		for _, e := range list.Extensions {
			if e.Source == extensions.SourceUser && e.Origin != nil {
				todo = append(todo, e)
			}
		}
	}
	m, err := local()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	results := []extensions.UpdateResult{}
	failed := false
	for _, e := range todo {
		r, problems, err := m.Update(ctx, e.Key, ref, look)
		switch {
		case errors.Is(err, extensions.ErrHasProblems):
			failed = true
			fmt.Fprintf(c.stderr, "forge dash: %s at %s has problems, so it was not updated:\n", e.Name, extensions.Short(r.To))
			for _, p := range problems {
				fmt.Fprintf(c.stderr, "  %s\n", p)
			}
		case err != nil:
			failed = true
			fmt.Fprintf(c.stderr, "forge dash: %s: %v\n", e.Name, err)
		case c.json:
		case r.From == r.To:
			fmt.Fprintf(c.stdout, "%s is up to date (%s at %s).\n", e.Name, r.Repo, extensions.Short(r.To))
		case look:
			fmt.Fprintf(c.stdout, "%s has a newer commit: %s, after %s. forge dash ext update %s puts it in.\n", e.Name, extensions.Short(r.To), extensions.Short(r.From), e.ID)
		default:
			fmt.Fprintf(c.stdout, "Updated %s to %s (was %s). %s\n", e.Name, extensions.Short(r.To), extensions.Short(r.From), stands(e.Key))
			c.saySkillNow(e.Key)
		}
		if err == nil {
			results = append(results, r)
		}
	}
	if c.json {
		c.emit(map[string]any{"updates": results})
	} else if len(todo) == 0 {
		fmt.Fprintln(c.stdout, "No extension here was installed from a repository.")
	}
	if failed {
		return launcher.ExitState
	}
	return launcher.ExitOK
}

func (c *extCmd) list(project string) int {
	project, err := absProject(project)
	if err != nil {
		return c.fail(launcher.ExitUsage, "%v", err)
	}
	list, err := installed(project)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if c.json {
		if list.Extensions == nil {
			list.Extensions = []extensions.Extension{}
		}
		c.emit(list)
		return launcher.ExitOK
	}
	fmt.Fprintf(c.stdout, "The extensions folder: %s\n", list.Dir)
	if len(list.Extensions) == 0 {
		fmt.Fprintln(c.stdout, "No extensions yet: forge dash ext new NAME writes a starter.")
		return launcher.ExitOK
	}
	for _, e := range list.Extensions {
		line := fmt.Sprintf("  %-9s %-20s %s", e.State, e.ID, e.Name)
		if e.ID == "" {
			line = fmt.Sprintf("  %-9s %-20s %s", e.State, "-", e.Key)
		}
		switch {
		case len(e.Problems) > 0 && e.Dir == "": // a built-in one: there is no folder to check
			line += " (" + e.Problems[0].Problem + ")"
		case len(e.Problems) > 0:
			line += fmt.Sprintf(" (%d problem(s): forge dash ext check %s)", len(e.Problems), e.Dir)
		case e.State == extensions.StateConsent || e.State == extensions.StateChanged:
			line += " (its card waits in the app's Extensions)"
		case e.State == extensions.StateReplaced:
			line += " (stands back for the copy being written)"
		}
		fmt.Fprintln(c.stdout, line)
		fmt.Fprintf(c.stdout, "  %-9s %-20s %s, %s\n", "", "", e.Key, e.Source)
		if e.Origin != nil {
			fmt.Fprintf(c.stdout, "  %-9s %-20s from %s at %s\n", "", "", e.Origin.Repo, extensions.Short(e.Origin.Commit))
		}
	}
	return launcher.ExitOK
}

// forPlanning says what each extension is for, to an agent that plans work and to forge's planner. It reads the files, so it
// answers the same whether the app is running or not.
func (c *extCmd) forPlanning(project string) int {
	project, err := projectOf(project)
	if err != nil {
		return c.fail(launcher.ExitUsage, "%v", err)
	}
	m, err := local()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	list := m.Useful(project)
	if c.json {
		if list == nil {
			list = []extensions.Useful{}
		}
		// told is what the app tells forge in a chat of its own (tests/try_suggestions.py tries it with a real model).
		c.emit(map[string]any{"extensions": list, "told": extensions.ChatKnows(list, nil)})
		return launcher.ExitOK
	}
	if len(list) == 0 {
		fmt.Fprintln(c.stdout, "No extension helps with planning here.")
		return launcher.ExitOK
	}
	fmt.Fprint(c.stdout, extensions.UsefulText(list, true))
	return launcher.ExitOK
}

// forTasks says what a task of a run gets of each extension that is on, to forge's core as it plans (scripts/forge_extensions.py).
func (c *extCmd) forTasks(project string) int {
	project, err := projectOf(project)
	if err != nil {
		return c.fail(launcher.ExitUsage, "%v", err)
	}
	m, err := local()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	list := m.ForTasks(project)
	if c.json {
		c.emit(map[string]any{"extensions": list})
		return launcher.ExitOK
	}
	if len(list) == 0 {
		fmt.Fprintln(c.stdout, "No extension is on that a task of a run can use.")
	}
	for _, e := range list {
		skill := "no skill"
		if e.Skill != nil {
			skill = "the skill " + e.Skill.Name
		}
		fmt.Fprintf(c.stdout, "%s: %s and %d tools\n", e.ID, skill, len(e.Tools))
	}
	return launcher.ExitOK
}

// find names one extension by its key or its id.
func find(list extensions.List, name string) (extensions.Extension, error) {
	var found []extensions.Extension
	for _, e := range list.Extensions {
		if e.Key == name {
			return e, nil
		}
		if e.ID == name {
			found = append(found, e)
		}
	}
	switch len(found) {
	case 0:
		return extensions.Extension{}, fmt.Errorf("there is no extension %q: forge dash ext list shows them", name)
	case 1:
		return found[0], nil
	}
	keys := make([]string, len(found))
	for i, e := range found {
		keys[i] = e.Key
	}
	return extensions.Extension{}, fmt.Errorf("more than one extension has the id %q: name one by its key (%s)", name, strings.Join(keys, ", "))
}

// appError is the app's answer when it refused: its detail.
type appError struct {
	Error  string `json:"error"`
	Detail string `json:"detail"`
}

func (c *extCmd) setOn(name, project string, on bool) int {
	project, err := absProject(project)
	if err != nil {
		return c.fail(launcher.ExitUsage, "%v", err)
	}
	list, err := installed(project)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	e, err := find(list, name)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if app := running(); app != nil {
		verb := map[bool]string{true: "enable", false: "disable"}[on]
		var answer json.RawMessage
		status, err := launcher.Request(app, http.MethodPost, "/app/extensions/"+verb, map[string]string{"key": e.Key, "project": project}, &answer)
		if err != nil {
			return c.fail(launcher.ExitState, "the app did not answer: %v", err)
		}
		if status != http.StatusOK {
			var refused appError
			_ = json.Unmarshal(answer, &refused)
			return c.fail(c.setOnCode(refused.Detail), "%s was not changed: %s", e.Name, refused.Detail)
		}
		_ = json.Unmarshal(answer, &e)
	} else {
		m, err := local()
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		e, err = m.SetOn(e.Key, project, on)
		if err != nil {
			return c.fail(c.setOnCode(err.Error()), "%s was not changed: %v", name, err)
		}
	}
	if c.json {
		c.emit(e)
	} else {
		switch e.State {
		case extensions.StateConsent:
			fmt.Fprintf(c.stdout, "%s waits for its card in the app's Extensions: nothing of it runs.\n", e.Name)
		case extensions.StateChanged:
			fmt.Fprintf(c.stdout, "%s asks for something new: nothing of it runs until you accept the difference on its card, in the app's Extensions.\n", e.Name)
		case extensions.StateProblems:
			fmt.Fprintf(c.stdout, "%s has problems, so nothing of it runs: forge dash ext list says which.\n", e.Name)
		case extensions.StateReplaced:
			fmt.Fprintf(c.stdout, "%s stands back while a copy of it is being written: nothing of it runs.\n", e.Name)
		default:
			fmt.Fprintf(c.stdout, "%s is %s.\n", e.Name, e.State)
			c.saySkill(e)
		}
	}
	return launcher.ExitOK
}

func (c *extCmd) setOnCode(detail string) int {
	if detail == extensions.ErrProblems.Error() {
		return ExitProblems
	}
	return launcher.ExitState
}

func (c *extCmd) remove(name string) int {
	list, err := installed("")
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	e, err := find(list, name)
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	if app := running(); app != nil {
		var refused appError
		status, err := launcher.Request(app, http.MethodPost, "/app/extensions/remove", map[string]string{"key": e.Key}, &refused)
		if err != nil {
			return c.fail(launcher.ExitState, "the app did not answer: %v", err)
		}
		if status != http.StatusOK {
			return c.fail(launcher.ExitState, "%s was not removed: %s", e.Name, refused.Detail)
		}
	} else {
		m, err := local()
		if err != nil {
			return c.fail(launcher.ExitState, "%v", err)
		}
		if err := m.Remove(e.Key); err != nil {
			return c.fail(launcher.ExitState, "%s was not removed: %v", e.Name, err)
		}
	}
	gone := removeSkill(e)
	if c.json {
		said := map[string]any{"removed": e.Key, "dir": e.Dir}
		if gone != nil {
			said["skill"] = gone
		}
		c.emit(said)
	} else {
		fmt.Fprintf(c.stdout, "Removed %s: %s is gone, and so is its consent.\n", e.Name, e.Dir)
		gone.say(c, e.ID)
	}
	return launcher.ExitOK
}

// dev loads the folder in the running app until stopped (Ctrl C), and at every save checks it again and
// has the app reload its frames. It still needs its card, once per folder.
func (c *extCmd) dev(ctx context.Context, folder string) int {
	app := running()
	if app == nil {
		return c.fail(launcher.ExitNotRunning, "%s", noApp("forge dash open, then run this again"))
	}
	abs, err := filepath.Abs(folder)
	if err != nil {
		return c.fail(launcher.ExitUsage, "%v", err)
	}
	if info, err := os.Stat(abs); err != nil || !info.IsDir() {
		return c.fail(launcher.ExitUsage, "%s is not a folder", abs)
	}
	load := func() (extensions.Extension, error) {
		var answer json.RawMessage
		status, err := launcher.Request(app, http.MethodPost, "/app/extensions/dev", map[string]any{"dir": abs}, &answer)
		if err != nil {
			return extensions.Extension{}, fmt.Errorf("the app did not answer: %w", err)
		}
		var e extensions.Extension
		if status != http.StatusOK {
			var refused appError
			_ = json.Unmarshal(answer, &refused)
			return e, errors.New(refused.Detail)
		}
		return e, json.Unmarshal(answer, &e)
	}
	say := func(e extensions.Extension, r checked) {
		if c.json {
			body, _ := json.Marshal(map[string]any{"at": time.Now().UTC().Format(time.RFC3339), "key": e.Key, "state": e.State, "check": r})
			fmt.Fprintln(c.stdout, string(body))
			return
		}
		fmt.Fprintf(c.stdout, "%s %s: ", time.Now().Format("15:04:05"), abs)
		switch {
		case !r.OK:
			fmt.Fprintf(c.stdout, "%d problem(s); the app shows them and runs nothing until they are fixed\n", len(r.Problems))
		case e.State == extensions.StateConsent || e.State == extensions.StateChanged:
			fmt.Fprintln(c.stdout, "loaded; accept its card in the app's Extensions to run it")
		default:
			fmt.Fprintf(c.stdout, "loaded (%s); its panels reload\n", e.State)
		}
		for _, p := range r.Problems {
			fmt.Fprintf(c.stdout, "  problem: %s\n", p)
		}
		for _, w := range r.Warnings {
			fmt.Fprintf(c.stdout, "  warning: %s\n", w)
		}
	}
	// The folder as it is before the first load: a save during the first load and check is seen.
	last := signature(abs)
	e, err := load()
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	say(e, checkFolder(abs))
	told := map[string]bool{}
	key, looked := e.Key, time.Now()
	if !c.json {
		fmt.Fprintln(c.stdout, "Watching for saves; Ctrl C stops, and the app lets the folder go.")
	}
	defer func() {
		_, _ = launcher.Request(app, http.MethodPost, "/app/extensions/dev", map[string]any{"dir": abs, "drop": true}, nil)
	}()
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()
	tick := time.NewTicker(devEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return launcher.ExitOK
		case <-tick.C:
		}
		now := signature(abs)
		if now == last {
			if time.Since(looked) >= 2*devEvery {
				c.met(key, told)
				looked = time.Now()
			}
			continue
		}
		last = now
		told = map[string]bool{}
		e, err := load()
		if err != nil {
			if launcher.Confirm(app) == nil {
				return c.fail(launcher.ExitNotRunning, "the app stopped")
			}
			return c.fail(launcher.ExitState, "%v", err)
		}
		say(e, checkFolder(abs))
	}
}

// met prints what went wrong in the app with the extension as it is now, each once: what kept a page from starting, a
// script error, a call that was refused.
func (c *extCmd) met(key string, told map[string]bool) {
	list, err := installed("")
	if err != nil {
		return // the app is busy, or going: the next load says so
	}
	for _, e := range list.Extensions {
		if e.Key != key {
			continue
		}
		for _, p := range slices.Backward(e.Runtime) {
			if told[p.Method+p.Problem] {
				continue
			}
			told[p.Method+p.Problem] = true
			if c.json {
				body, _ := json.Marshal(map[string]any{"at": time.UnixMilli(p.At).UTC().Format(time.RFC3339), "key": key, "problem": p})
				fmt.Fprintln(c.stdout, string(body))
			} else {
				fmt.Fprintf(c.stdout, "  in the app: %s\n", p)
			}
		}
	}
}

// signature is the folder's files' names, sizes and times: it changes when a file is saved.
func signature(dir string) string {
	var b strings.Builder
	_ = filepath.WalkDir(dir, func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if name != dir && strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if info, err := d.Info(); err == nil {
			fmt.Fprintf(&b, "%s\x00%d\x00%d\n", name, info.Size(), info.ModTime().UnixNano())
		}
		return nil
	})
	return b.String()
}
