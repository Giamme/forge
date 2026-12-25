package harness

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// The states of an update check.
const (
	UpdateReady = "ready"   // the channel offers a newer version
	Current     = "current" // the newest it offers is the one installed
	NoFeed      = "unknown" // the channel says nothing the app can read, or the versions do not compare
	Offline     = "offline" // the channel could not be reached: it is asked again later
	CheckFailed = "error"   // the channel answered something else
)

// Newest is a harness's newest version, as the channel it was installed with offers it.
type Newest struct {
	Version string `json:"version,omitempty"`
	State   string `json:"state"`
	Detail  string `json:"detail,omitempty"`
	Checked int64  `json:"checked"`          // epoch milliseconds
	Source  string `json:"source,omitempty"` // what was read
}

// Checker asks each channel for its newest version: the npm registry, Homebrew's index, a GitHub
// repository's latest release. It sends a package's name and nothing else.
type Checker struct {
	Client    *http.Client
	UserAgent string
	NPM       string // https://registry.npmjs.org
	Brew      string // https://formulae.brew.sh/api
	GitHub    string // https://api.github.com
	Now       func() time.Time
}

// NewChecker is a Checker of the real channels.
func NewChecker(userAgent string) *Checker {
	return &Checker{
		Client: &http.Client{Timeout: 20 * time.Second}, UserAgent: userAgent,
		NPM: "https://registry.npmjs.org", Brew: "https://formulae.brew.sh/api", GitHub: "https://api.github.com",
		Now: time.Now,
	}
}

// errNotListed: the channel does not know the package (a 404).
var errNotListed = errors.New("not listed")

// Newest asks a harness's channel for its newest version. A harness that is not installed is never
// asked about.
func (c *Checker) Newest(ctx context.Context, f Found, entry *Entry, goos string) Newest {
	now := c.Now().UnixMilli()
	if f.State == Missing {
		return Newest{State: NoFeed, Detail: "not installed", Checked: now}
	}
	read, source, about := c.reader(f, entry, goos)
	if read == nil {
		return Newest{State: NoFeed, Detail: about, Checked: now}
	}
	version, err := read(ctx)
	out := Newest{Version: version, Checked: now, Source: source}
	switch {
	case errors.Is(err, errNotListed):
		out.State, out.Detail = NoFeed, about+" does not list it"
	case offline(err):
		out.State, out.Detail = Offline, about+" could not be reached"
	case err != nil:
		out.State, out.Detail = CheckFailed, about+": "+firstLine(err.Error())
	default:
		switch compare(version, f.Version) {
		case 1:
			out.State = UpdateReady
		case 0, -1:
			out.State = Current
		default:
			out.State, out.Detail = NoFeed, fmt.Sprintf("%s offers %s, which does not compare with %q", about, version, f.Version)
		}
	}
	return out
}

// reader is the request that reads a harness's newest version from the channel it was installed
// with, what it reads, and the channel's name; nil when that channel has nothing to read.
func (c *Checker) reader(f Found, entry *Entry, goos string) (func(context.Context) (string, error), string, string) {
	switch f.Channel.ID {
	case "npm":
		name := f.Channel.Package
		if f.Channel.MovedTo != "" {
			name = f.Channel.MovedTo // the update installs the package that replaced it
		}
		return c.npm(name), c.NPM + "/" + name, "the npm registry"
	case "brew":
		if f.Channel.Brew == nil {
			return nil, "", "Homebrew"
		}
		if tap, _, ok := cutLast(f.Channel.Brew.Name, "/"); ok {
			return nil, "", "Homebrew's index lists only Homebrew's own formulae, not those of the tap " + tap + ": brew upgrade checks it"
		}
		return c.brew(*f.Channel.Brew), c.brewURL(*f.Channel.Brew), "Homebrew's index"
	case "other":
		return nil, "", "it was installed " + f.Channel.Name + ", so the app cannot tell where its updates come from"
	}
	ch, ok := entry.Channel(f.Channel.ID, goos)
	if !ok {
		return nil, "", "its channel is not in the catalogue"
	}
	switch ch.Check.Kind {
	case "npm":
		return c.npm(ch.Check.Package), c.NPM + "/" + ch.Check.Package, "the npm registry"
	case "github":
		return c.github(ch.Check.Repo), c.GitHub + "/repos/" + ch.Check.Repo + "/releases/latest", "its page of releases on GitHub"
	}
	if ch.Update != nil && len(ch.Update.Self) > 0 {
		return nil, "", entry.ID + " " + strings.Join(ch.Update.Self, " ") + " checks for itself"
	}
	return nil, "", ch.Name + " publishes no version the app can read"
}

func (c *Checker) npm(name string) func(context.Context) (string, error) {
	return func(ctx context.Context) (string, error) {
		var answer struct {
			Version string `json:"version"`
		}
		if err := c.get(ctx, c.NPM+"/"+strings.Replace(name, "/", "%2F", 1)+"/latest", &answer); err != nil {
			return "", err
		}
		return answer.Version, nil
	}
}

func (c *Checker) brewURL(b Brew) string {
	return c.Brew + "/" + b.Kind + "/" + url.PathEscape(b.Name) + ".json"
}

// cutLast is strings.Cut at the last sep.
func cutLast(s, sep string) (before, after string, found bool) {
	if i := strings.LastIndex(s, sep); i >= 0 {
		return s[:i], s[i+len(sep):], true
	}
	return s, "", false
}

func (c *Checker) brew(b Brew) func(context.Context) (string, error) {
	return func(ctx context.Context) (string, error) {
		var answer struct {
			Version  string `json:"version"` // a cask's
			Versions struct {
				Stable string `json:"stable"`
			} `json:"versions"` // a formula's
		}
		if err := c.get(ctx, c.brewURL(b), &answer); err != nil {
			return "", err
		}
		version := answer.Versions.Stable
		if b.Kind == "cask" {
			version, _, _ = strings.Cut(answer.Version, ",") // casks may add a build after a comma
		}
		return version, nil
	}
}

func (c *Checker) github(repo string) func(context.Context) (string, error) {
	return func(ctx context.Context) (string, error) {
		var answer struct {
			Tag string `json:"tag_name"`
		}
		if err := c.get(ctx, c.GitHub+"/repos/"+repo+"/releases/latest", &answer); err != nil {
			return "", err
		}
		return parseVersion(answer.Tag), nil // "rust-v0.178.0", "v1.19.6"
	}
}

func (c *Checker) get(ctx context.Context, link string, into any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if strings.HasPrefix(link, c.GitHub) {
		req.Header.Set("Accept", "application/vnd.github+json")
	}
	if c.UserAgent != "" {
		req.Header.Set("User-Agent", c.UserAgent)
	}
	resp, err := c.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound:
		return errNotListed
	case resp.StatusCode != http.StatusOK:
		return fmt.Errorf("it answered %s", resp.Status)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(into); err != nil {
		return fmt.Errorf("its answer is not the JSON expected: %w", err)
	}
	return nil
}

// offline: the request did not reach the channel (no network, no name, refused, timed out).
func offline(err error) bool {
	if err == nil {
		return false
	}
	var netErr net.Error
	var dnsErr *net.DNSError
	var opErr *net.OpError
	return errors.As(err, &dnsErr) || errors.As(err, &opErr) || (errors.As(err, &netErr) && netErr.Timeout()) ||
		errors.Is(err, context.DeadlineExceeded)
}

// compare orders two versions: 1 when a is newer, -1 when b is, 0 when equal, 2 when either is not a
// version. A pre-release (1.2.0-beta.1) comes before its release.
func compare(a, b string) int {
	pa, okA := parseParts(a)
	pb, okB := parseParts(b)
	if !okA || !okB {
		return 2
	}
	for i := 0; i < 3; i++ {
		if pa.n[i] != pb.n[i] {
			if pa.n[i] > pb.n[i] {
				return 1
			}
			return -1
		}
	}
	switch {
	case pa.pre == pb.pre:
		return 0
	case pa.pre == "":
		return 1
	case pb.pre == "":
		return -1
	}
	return comparePre(strings.Split(pa.pre, "."), strings.Split(pb.pre, "."))
}

// comparePre orders pre-releases as semver does: field by field, numbers as numbers and below words,
// and a shorter list first when the rest is equal (beta.2 before beta.10, beta before beta.1).
func comparePre(a, b []string) int {
	for i := 0; i < len(a) && i < len(b); i++ {
		na, errA := strconv.Atoi(a[i])
		nb, errB := strconv.Atoi(b[i])
		switch {
		case errA == nil && errB == nil && na != nb:
			if na > nb {
				return 1
			}
			return -1
		case errA == nil && errB != nil:
			return -1
		case errA != nil && errB == nil:
			return 1
		case errA != nil && a[i] != b[i]:
			if a[i] > b[i] {
				return 1
			}
			return -1
		}
	}
	switch {
	case len(a) > len(b):
		return 1
	case len(a) < len(b):
		return -1
	}
	return 0
}

type parts struct {
	n   [3]int
	pre string
}

func parseParts(version string) (parts, bool) {
	version = strings.TrimPrefix(strings.TrimSpace(version), "v")
	core, pre, _ := strings.Cut(version, "-")
	core, _, _ = strings.Cut(core, "+")
	fields := strings.Split(core, ".")
	if version == "" || len(fields) < 2 || len(fields) > 3 {
		return parts{}, false
	}
	var p parts
	for i, field := range fields {
		n, err := strconv.Atoi(field)
		if err != nil || n < 0 {
			return parts{}, false
		}
		p.n[i] = n
	}
	p.pre = pre
	return p, true
}
