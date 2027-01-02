package extensions

import (
	"encoding/json"
	"slices"
)

// reaches lists what of an extension's card (its Asks) leads out of its own pages, each as a line: the programs, hosts, folders,
// files, secrets, runs and parts of the browser that it may use, and what it does by itself. A title is no part of it, and neither
// is the place where PATH has a program.
func reaches(card json.RawMessage) ([]string, error) {
	var c struct {
		Permissions  Permissions       `json:"permissions"`
		Secrets      map[string]Secret `json:"secrets"`
		On           []Trigger         `json:"on"`
		Capabilities []string          `json:"capabilities"`
		Local        []Local           `json:"local"`
	}
	if err := json.Unmarshal(card, &c); err != nil {
		return nil, err
	}
	var lines []string
	add := func(words ...any) {
		line, _ := json.Marshal(words)
		lines = append(lines, string(line))
	}
	each := func(kind string, list []string) {
		for _, one := range list {
			add(kind, one)
		}
	}
	may := c.Permissions
	if may.Runs != "" {
		add("runs", RunsRead)
		add("runs", may.Runs)
	}
	if may.Projects != "" {
		add("projects", may.Projects)
	}
	if may.Notify {
		add("notify")
	}
	if may.Terminal {
		add("terminal")
	}
	if may.Files != nil {
		each("read", may.Files.all())
		each("write", may.Files.Write)
	}
	each("control", may.Controls)
	each("program", may.Programs)
	each("host", may.Hosts)
	each("folder", may.Folders)
	each("capability", c.Capabilities)
	for name, secret := range c.Secrets {
		hosts := secret.Hosts
		secret.Title, secret.Hosts = "", nil
		add("secret", name, secret)
		for _, host := range hosts {
			add("secret", name, secret, host)
		}
	}
	for _, trigger := range c.On {
		trigger.Title = ""
		add("on", trigger)
	}
	for _, program := range c.Local {
		for _, call := range program.Calls {
			call.Title, call.Stream = "", false
			add("local", program.ID, program.Port, call)
		}
	}
	return lines, nil
}

// reachesNoFurther says whether a built-in extension keeps to what was allowed. Its code comes with the app, and nearly every
// version of the app changes a word of a tool, an argument of a command or a key: with each of them it would be off, and gone from
// the bar, after an update of forge.
func reachesNoFurther(asks, allowed json.RawMessage) bool {
	now, unread := reaches(asks)
	then, damaged := reaches(allowed)
	return unread == nil && damaged == nil && !slices.ContainsFunc(now, func(line string) bool { return !slices.Contains(then, line) })
}
