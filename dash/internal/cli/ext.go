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
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/Giamme/forge/dash/internal/extensions"
	"github.com/Giamme/forge/dash/internal/launcher"
	"github.com/Giamme/forge/dash/internal/paths"
)

// ExitProblems is an ext command's exit code when an extension has problems (check, add, enable).
const ExitProblems = 5

// devEvery is how often `ext dev` looks at the folder.
var devEvery = 500 * time.Millisecond

// ext is `forge dash ext <verb>`: write, check, try and install the app's extensions (Contract 4 of the
// extensions plan). Every verb takes --json. Verbs that change the installed set go through the running
// app when there is one, since it keeps the consent file; with no app they change the files themselves.
// None of them allows an extension: that is the card in the app, which a person accepts.
func ext(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return usageError(stderr, "ext needs new, check, dev, add, list, rm, enable, disable, dir or schema")
	}
	verb := args[0]
	takes := map[string]bool{}
	booleans := map[string]bool{"json": true}
	switch verb {
	case "new":
		takes["in"] = true
	case "list", "enable", "disable":
		takes["project"] = true
	case "add":
		booleans["replace"] = true
	case "check":
		booleans["live"] = true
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
		_, _ = stdout.Write(extensions.SchemaText())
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
		return c.create(positional[0], in)
	case "check":
		if len(positional) == 0 {
			return usageError(stderr, "ext check needs a folder")
		}
		return c.check(ctx, positional, flags["live"] == "true")
	case "add":
		if !want(1, "one folder") {
			return launcher.ExitUsage
		}
		return c.add(positional[0], flags["replace"] == "true")
	case "list":
		if !want(0, "no argument") {
			return launcher.ExitUsage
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
	}
	return usageError(stderr, "unknown ext command: %s", verb)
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

func (c *extCmd) create(name, in string) int {
	dir, files, err := extensions.New(in, name)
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
	// Live, with --live: what its panels met in the running app (script errors, refusals), and why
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
	if r.OK {
		fmt.Fprintf(out, "%s: an extension the app takes (%s, %q)\n", path, r.ID, r.Name)
	} else {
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
		return nil, "the app is not running: start it with forge dash, then check again with --live"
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

// repoName looks like owner/repo[@ref], which add takes once installing from a repository is there.
var repoName = regexp.MustCompile(`^[A-Za-z0-9-]+/[A-Za-z0-9._-]+(@[^\s]+)?$`)

func (c *extCmd) add(from string, replace bool) int {
	if _, err := os.Stat(from); errors.Is(err, fs.ErrNotExist) {
		if repoName.MatchString(from) {
			return c.fail(launcher.ExitUsage, "there is no folder %s; installing from a repository is not there yet: clone it and add its folder", from)
		}
		return c.fail(launcher.ExitUsage, "there is no folder %s", from)
	}
	list, err := installed("")
	if err != nil {
		return c.fail(launcher.ExitState, "%v", err)
	}
	done, problems, err := extensions.Install(from, list.Dir, replace)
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
	if len(done.Skipped) > 0 {
		fmt.Fprintf(c.stdout, "Left out (dot files and links): %s.\n", strings.Join(done.Skipped, ", "))
	}
	fmt.Fprintln(c.stdout, "The app shows its card under Extensions; it runs only once the card is accepted.")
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
		case len(e.Problems) > 0:
			line += fmt.Sprintf(" (%d problem(s): forge dash ext check %s)", len(e.Problems), e.Dir)
		case e.State == extensions.StateConsent || e.State == extensions.StateChanged:
			line += " (its card waits in the app's Extensions)"
		}
		fmt.Fprintln(c.stdout, line)
		fmt.Fprintf(c.stdout, "  %-9s %-20s %s, %s\n", "", "", e.Key, e.Source)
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
		fmt.Fprintf(c.stdout, "%s is %s.\n", e.Name, e.State)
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
	if c.json {
		c.emit(map[string]any{"removed": e.Key, "dir": e.Dir})
	} else {
		fmt.Fprintf(c.stdout, "Removed %s: %s is gone, and so is its consent.\n", e.Name, e.Dir)
	}
	return launcher.ExitOK
}

// dev loads the folder in the running app until stopped (Ctrl C), and at every save checks it again and
// has the app reload its frames. It still needs its card, once per folder.
func (c *extCmd) dev(ctx context.Context, folder string) int {
	app := running()
	if app == nil {
		return c.fail(launcher.ExitNotRunning, "the app is not running: start it with forge dash open, then run this again")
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
			continue
		}
		last = now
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
