package boards

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/Giamme/forge/dash/internal/extensions"
)

// checkAbout checks components.json: against its schema, and that the components, the elements and the slots that it
// speaks of are there. It says more of a component and draws nothing, so what is not there is a warning.
func (c *checker) checkAbout() {
	data, err := readLimited(filepath.Join(c.dir, ComponentsName))
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	if err != nil {
		c.problem(ComponentsName, "", 0, err.Error(), "")
		return
	}
	v, err := extensions.NewValidator(ComponentsSchema, ComponentsName, "forge dash board schema")
	if err != nil {
		c.problem(ComponentsName, "", 0, err.Error(), "")
		return
	}
	value, problems := v.Validate(data)
	c.result.Problems = append(c.result.Problems, problems...)
	var said Components
	if value == nil || json.Unmarshal(data, &said) != nil {
		return
	}
	for _, name := range sorted(said.Components) {
		one := said.Components[name]
		at := "/components/" + name
		file := componentsDir + "/" + name + ".html"
		if why := c.boardFile(file); why != "" {
			c.warning(ComponentsName, at, 0, fmt.Sprintf("the component %q, %s, %s", name, file, why), "write its page there, or take it out of "+ComponentsName)
			continue
		}
		if one.Instead != "" && c.component(one.Instead) == "" {
			c.warning(ComponentsName, at+"/instead", 0, fmt.Sprintf("there is no component %q to take in its place", one.Instead), "name one that is there")
		}
		tags := tagsIn(c.read(file))
		for _, label := range sorted(one.Properties) {
			p := one.Properties[label]
			switch {
			case p.Element != "":
				if !finds(tags, p.Element) {
					c.warning(ComponentsName, at+"/properties/"+label+"/element", 0, fmt.Sprintf("nothing in %s fits %s", file, clip(p.Element)), "name an element that it has")
				}
			case p.Kind == "slot" && !hasSlot(tags, label):
				c.warning(ComponentsName, at+"/properties/"+label, 0, fmt.Sprintf("%s has no slot %q", file, label),
					fmt.Sprintf(`write data-slot="%s" on the element that a copy fills, or name the element here`, Slug(label)))
			}
		}
	}
}

func sorted[V any](of map[string]V) []string {
	names := make([]string, 0, len(of))
	for name := range of {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// tag is an element as its page writes it: its name, and its attributes with what they say.
type tag struct {
	name  string
	attrs map[string]string
}

// anyAttr is an attribute, also one that says nothing, as disabled.
var anyAttr = regexp.MustCompile(`([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?`)

func tagsIn(page string) []tag {
	var tags []tag
	for _, m := range htmlTag.FindAllStringSubmatch(blank(page, htmlComment), -1) {
		one := tag{name: strings.ToLower(m[1]), attrs: map[string]string{}}
		for _, a := range anyAttr.FindAllStringSubmatch(m[2], -1) {
			one.attrs[strings.ToLower(a[1])] = strings.Trim(a[2], `"'`)
		}
		tags = append(tags, one)
	}
	return tags
}

func hasSlot(tags []tag, name string) bool {
	for _, t := range tags {
		if slot, ok := t.attrs["data-slot"]; ok && (slot == name || Slug(slot) == Slug(name)) {
			return true
		}
	}
	return false
}

// What a selector asks of one element, and what stands between two.
var selectorPart = regexp.MustCompile(`^(?:\.([\w-]+)|#([\w-]+)|\[\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*[is]?\s*)?\]|(::?[\w-]+(?:\([^()]*\))?)|([A-Za-z][\w-]*|\*)|(\s*[>+~]\s*|\s+)|(\s*,\s*))`)

// finds says whether a page has elements for all that a selector asks of them, by their names, their classes, their ids and
// their attributes. How they stand to each other it does not look at, and what it cannot read it lets pass.
func finds(tags []tag, selector string) bool {
	some, all := false, true // of the selectors between commas, and of the elements of this one
	left := tags             // those that fit what was asked of this element so far
	keep := func(fits func(t tag) bool) {
		var now []tag
		for _, t := range left {
			if fits(t) {
				now = append(now, t)
			}
		}
		left = now
	}
	next := func() {
		all = all && len(left) > 0
		left = tags
	}
	for rest := strings.TrimSpace(selector); rest != ""; {
		m := selectorPart.FindStringSubmatch(rest)
		if m == nil {
			return true
		}
		rest = rest[len(m[0]):]
		switch {
		case m[1] != "":
			keep(func(t tag) bool { return hasWord(t.attrs["class"], m[1]) })
		case m[2] != "":
			keep(func(t tag) bool { return t.attrs["id"] == m[2] })
		case m[3] != "":
			keep(func(t tag) bool {
				says, ok := t.attrs[strings.ToLower(m[3])]
				return ok && (m[4] != "=" || says == m[5]+m[6]+m[7])
			})
		case m[9] != "" && m[9] != "*":
			keep(func(t tag) bool { return t.name == strings.ToLower(m[9]) })
		case m[10] != "":
			next()
		case m[11] != "":
			next()
			some, all = some || all, true
		}
	}
	next()
	return some || all
}

func hasWord(list, word string) bool {
	for _, one := range strings.Fields(list) {
		if one == word {
			return true
		}
	}
	return false
}
