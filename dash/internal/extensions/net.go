package extensions

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

// The network and the secrets (Contract 3 of the extensions plan). net.fetch reaches only the hosts the
// manifest lists, over https on the default port; the broker resolves each host itself and refuses
// loopback, private and link-local addresses, always, so an extension never reaches the app's own server
// or a service of the user's network. A redirect is followed only to a listed host. A request that
// changes something (any method but GET and HEAD) is asked for first, in a dialog the app owns, and
// read-only mode refuses it.
//
// A secret is typed by the user into a dialog the app owns and kept with mode 0600 in the extension's
// data folder. The broker puts it in the header the manifest names, only on requests to the hosts the
// manifest lists for it, and takes it out of what comes back: it never reaches a frame.

const (
	// MaxFetchBody is the most an answer's body may hold, as much as an action may print.
	MaxFetchBody = MaxActOutput
	// MaxFetchSend is the most a request's body may hold.
	MaxFetchSend = 512 << 10
	// FetchTimeout is how long a request may take, answer included.
	FetchTimeout = 30 * time.Second
	// MaxRedirects is how many redirects a request follows.
	MaxRedirects = 5
	// MaxSecret is the longest secret the app keeps.
	MaxSecret = 16 << 10
	// SecretsFile is the file of an extension's secrets, in its data folder.
	SecretsFile = "secrets.json"
)

// FetchResult is what net.fetch answers.
type FetchResult struct {
	Status  int               `json:"status"`
	URL     string            `json:"url"` // the address that answered, after redirects
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
	Base64  bool              `json:"base64,omitempty"` // the body is not text, and is written in base64
}

type fetchParams struct {
	URL     string            `json:"url"`
	Method  string            `json:"method"`
	Headers map[string]string `json:"headers"`
	Body    *string           `json:"body"`
	Secret  string            `json:"secret"`
}

// Fetch is a request the broker checked, ready to send.
type Fetch struct {
	Method  string
	URL     *url.URL
	Headers http.Header
	Body    []byte
	Secret  string // the secret's name, "" for none
	Changes bool
}

var fetchMethods = []string{"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"}

// forbiddenHeaders are headers a frame may not set: the transport's own, those that would carry the
// user's identity in a way the manifest does not declare, and those that have some servers take a request
// for another method or path than the app checked.
var forbiddenHeaders = set("host", "content-length", "transfer-encoding", "connection", "keep-alive", "upgrade",
	"te", "trailer", "cookie", "cookie2", "expect", "forwarded", "via",
	"x-http-method", "x-http-method-override", "x-method-override", "x-original-method", "x-original-url", "x-rewrite-url")

// ForbiddenHeader says whether a frame, or a secret, may not set the header name.
func ForbiddenHeader(name string) bool {
	name = strings.ToLower(name)
	return forbiddenHeaders[name] || slices.ContainsFunc([]string{"proxy-", "sec-", "x-forwarded-"}, func(start string) bool { return strings.HasPrefix(name, start) })
}

// netConfig is how the broker reaches the network; the tests change it.
type netConfig struct {
	resolve func(ctx context.Context, host string) ([]netip.Addr, error)
	allowed func(netip.Addr) bool
	proxy   func(*http.Request) (*url.URL, error)
	roots   *x509.CertPool
	port    string // the port it connects to: 443
}

func defaultNet() netConfig {
	return netConfig{
		resolve: func(ctx context.Context, host string) ([]netip.Addr, error) {
			return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
		},
		allowed: PublicAddress,
		proxy:   http.ProxyFromEnvironment,
		port:    "443",
	}
}

var (
	sharedAddress = netip.MustParsePrefix("100.64.0.0/10") // carrier-grade NAT
	thisNetwork   = netip.MustParsePrefix("0.0.0.0/8")
	nat64         = netip.MustParsePrefix("64:ff9b::/96")
)

// PublicAddress says whether an address is one an extension may reach: not loopback, private,
// link-local, multicast, unspecified or shared (carrier-grade NAT), written as IPv4 or IPv6.
func PublicAddress(a netip.Addr) bool {
	a = a.Unmap()
	if nat64.Contains(a) {
		b := a.As16()
		return PublicAddress(netip.AddrFrom4([4]byte{b[12], b[13], b[14], b[15]}))
	}
	return a.IsValid() && !a.IsLoopback() && !a.IsPrivate() && !a.IsLinkLocalUnicast() && !a.IsLinkLocalMulticast() &&
		!a.IsInterfaceLocalMulticast() && !a.IsMulticast() && !a.IsUnspecified() &&
		!sharedAddress.Contains(a) && !thisNetwork.Contains(a) && a != netip.MustParseAddr("255.255.255.255")
}

// PrepareFetch checks a net.fetch call against the manifest and the address rules it can tell without
// the network.
func (m *Manager) PrepareFetch(e Extension, raw json.RawMessage) (Fetch, *CallError) {
	var p fetchParams
	if err := params(raw, &p); err != nil {
		return Fetch{}, err
	}
	f := Fetch{Method: strings.ToUpper(p.Method), Headers: http.Header{}, Secret: p.Secret}
	if f.Method == "" {
		f.Method = "GET"
	}
	if !slices.Contains(fetchMethods, f.Method) {
		return Fetch{}, callError(KindInvalid, "method is one of %s", strings.Join(fetchMethods, ", "))
	}
	f.Changes = f.Method != "GET" && f.Method != "HEAD"
	u, err := m.listedURL(e, p.URL)
	if err != nil {
		return Fetch{}, err
	}
	f.URL = u
	filled := map[string]string{}
	if p.Secret != "" {
		s, ok := e.Manifest.Secrets[p.Secret]
		if !ok {
			return Fetch{}, NoSecret(p.Secret)
		}
		if s.Local != "" {
			return Fetch{}, callError(KindPermission, "the secret %s goes only to the local program %s", p.Secret, s.Local).at(pointer("/secrets", p.Secret), "leave it out: the app sends it with each call to that program")
		}
		if !slices.Contains(s.Hosts, u.Hostname()) {
			return Fetch{}, callError(KindPermission, "the secret %s goes only to %s", p.Secret, strings.Join(s.Hosts, ", ")).at(pointer("/secrets", p.Secret)+"/hosts", "send it to one of its hosts, or list this host in its hosts")
		}
		filled[strings.ToLower(s.Header)] = p.Secret
	}
	if f.Headers, err = headersOf(p.Headers, filled); err != nil {
		return Fetch{}, err
	}
	if p.Body != nil {
		if !f.Changes {
			return Fetch{}, callError(KindInvalid, "a %s request has no body", f.Method).at("", "send the body with POST, PUT or PATCH, or leave it out")
		}
		if len(*p.Body) > MaxFetchSend {
			return Fetch{}, callError(KindTooLarge, "a request's body is %d KB at most", MaxFetchSend>>10)
		}
		f.Body = []byte(*p.Body)
	}
	return f, nil
}

// headersOf checks the headers a call brings. filled are those a secret fills, in small letters, with the
// secret's name.
func headersOf(given, filled map[string]string) (http.Header, *CallError) {
	if len(given) > 32 {
		return nil, callError(KindInvalid, "32 headers at most")
	}
	headers := http.Header{}
	for name, value := range given {
		secret := filled[strings.ToLower(name)]
		switch {
		case !headerName(name):
			return nil, callError(KindInvalid, "%q is not a header name", clipText(name, 64))
		case ForbiddenHeader(name):
			return nil, callError(KindPermission, "the app sets the header %s itself, or never", name).at("", "leave the header out")
		case secret != "":
			return nil, callError(KindInvalid, "the secret %s fills the header %s", secret, name).at("", "leave that header out: the app fills it with the secret")
		case len(value) > 8<<10 || strings.ContainsAny(value, "\r\n\x00"):
			return nil, callError(KindInvalid, "the header %s holds one line of 8 KB at most", name)
		}
		headers.Set(name, value)
	}
	return headers, nil
}

func headerName(name string) bool {
	if name == "" || len(name) > 64 {
		return false
	}
	for _, r := range name {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_') {
			return false
		}
	}
	return true
}

// listedURL reads an address the extension may reach: https, a host of permissions.hosts, the
// default port, no user name.
func (m *Manager) listedURL(e Extension, raw string) (*url.URL, *CallError) {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 8<<10 || !u.IsAbs() || u.Host == "" {
		return nil, callError(KindInvalid, "url is an address: https://host/path")
	}
	if u.Scheme != "https" {
		return nil, callError(KindPermission, "an extension reaches the network over https only").at("", "use an https address")
	}
	if u.User != nil {
		return nil, callError(KindInvalid, "url has no user name or password: a secret goes in a header")
	}
	if port := u.Port(); port != "" && port != "443" {
		return nil, callError(KindPermission, "an extension reaches the default port only, not %s", port).at("", "use the host's https address on port 443")
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if !slices.Contains(e.Manifest.Permissions.Hosts, host) {
		return nil, HostOff(host)
	}
	u.Host = host
	u.Fragment = ""
	return u, nil
}

// fetch carries out a net.fetch call: a read at once, a change once the user confirmed it in the
// app's dialog (the page sends the call again with confirmed).
func (m *Manager) fetch(e Extension, c Call) (Answer, *CallError) {
	f, err := m.PrepareFetch(e, c.Params)
	if err != nil {
		if err.Kind == KindInvalid || err.Kind == KindPermission || err.Kind == KindTooLarge {
			return Answer{}, m.refuse(e, c.Method, err, Problem{File: ManifestName, Field: "/permissions/hosts",
				Fix: "reach a listed host over https, with the headers and secrets the manifest declares"})
		}
		return Answer{}, err
	}
	if f.Changes {
		if c.ReadOnly {
			return Answer{}, callError(KindUnavailable, "the app is in read-only mode, which changes nothing")
		}
		if !c.Confirmed {
			return Answer{Page: true}, nil
		}
	}
	if !m.slot(e.Key) {
		return Answer{}, callError(KindBusy, "%d requests and actions of an extension run at once at most: wait for one to end", MaxReads)
	}
	defer m.unslot(e.Key)
	result, err := m.send(c.Ctx, e, f)
	if err != nil {
		return Answer{}, err
	}
	return Answer{Result: result}, nil
}

// send sends a checked request and reads its answer.
func (m *Manager) send(ctx context.Context, e Extension, f Fetch) (FetchResult, *CallError) {
	if ctx == nil {
		ctx = context.Background()
	}
	ctx, cancel := context.WithTimeout(ctx, FetchTimeout)
	defer cancel()
	var secret Secret
	value := ""
	if f.Secret != "" {
		secret = e.Manifest.Secrets[f.Secret]
		v, ok := m.SecretValue(e, f.Secret)
		if !ok {
			return FetchResult{}, callError(KindUnavailable, "the secret %s is not set: the user types it in the Extensions panel", f.Secret)
		}
		value = v
	}
	transport := m.net.transport()
	transport.ResponseHeaderTimeout = FetchTimeout
	defer transport.CloseIdleConnections()
	client := &http.Client{
		Transport: transport,
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if len(via) >= MaxRedirects {
				return fmt.Errorf("more than %d redirects", MaxRedirects)
			}
			u, err := m.listedURL(e, r.URL.String())
			if err != nil {
				return refusal(fmt.Sprintf("a redirect to %s, which the extension does not list: %s", clipText(r.URL.Host, 253), err.Message))
			}
			r.URL = u
			if secret.Header != "" && !slices.Contains(secret.Hosts, u.Hostname()) {
				r.Header.Del(secret.Header)
			}
			return nil
		},
	}
	var body io.Reader
	if f.Body != nil {
		body = strings.NewReader(string(f.Body))
	}
	req, err := http.NewRequestWithContext(ctx, f.Method, f.URL.String(), body)
	if err != nil {
		return FetchResult{}, callError(KindInvalid, "%v", err)
	}
	req.Header = f.Headers.Clone()
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", "forge-dash extension "+e.ID)
	}
	if secret.Header != "" {
		req.Header.Set(secret.Header, secret.Prefix+value)
	}
	resp, err := client.Do(req)
	if err != nil {
		switch {
		case errors.Is(ctx.Err(), context.DeadlineExceeded):
			return FetchResult{}, callError(KindTimeout, "no answer within %s", FetchTimeout)
		case ctx.Err() != nil:
			return FetchResult{}, callError(KindCancelled, "the request was cancelled")
		}
		var refused refusal
		if errors.As(err, &refused) {
			return FetchResult{}, callError(KindPermission, "%v", refused)
		}
		return FetchResult{}, callError(KindUnavailable, "the request failed: %v", redact(urlErrorText(err), value))
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, MaxFetchBody+1))
	if err != nil {
		if ctx.Err() != nil {
			return FetchResult{}, callError(KindTimeout, "the answer did not arrive within %s", FetchTimeout)
		}
		return FetchResult{}, callError(KindUnavailable, "the answer broke off: %v", err)
	}
	if len(data) > MaxFetchBody {
		return FetchResult{}, callError(KindTooLarge, "the answer is over %d MB: ask for less, such as a smaller page", MaxFetchBody>>20)
	}
	out := FetchResult{Status: resp.StatusCode, URL: resp.Request.URL.String(), Headers: map[string]string{}}
	for name, values := range resp.Header {
		lower := strings.ToLower(name)
		if lower == "set-cookie" || lower == "set-cookie2" {
			continue
		}
		out.Headers[lower] = redact(strings.Join(values, ", "), value)
	}
	if utf8.Valid(data) {
		out.Body = redact(string(data), value)
	} else {
		out.Body, out.Base64 = base64.StdEncoding.EncodeToString(data), true
		if value != "" && strings.Contains(string(data), value) {
			out.Body, out.Base64 = "", false
			out.Headers["x-forge-dash"] = "the body held the secret and was dropped"
		}
	}
	return out, nil
}

// lookThrough is the most time a host's lookup may take when a proxy would connect to it.
const lookThrough = 2 * time.Second

// transport reaches public addresses only: it resolves each host itself, refuses one that leads to a
// local address, and connects to the address it checked, not to a second lookup's answer. Through a
// proxy the proxy connects; the broker still looks at where the host leads. In many a company only the
// proxy can look up a host outside: one that this computer does not know is then the proxy's to find, and
// what it finds has to prove with its certificate that it is that host.
func (n netConfig) transport() *http.Transport {
	proxies := sync.Map{}
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	return &http.Transport{
		Proxy: func(r *http.Request) (*url.URL, error) {
			u, err := n.proxy(r)
			if u != nil {
				port := u.Port()
				if port == "" {
					port = map[string]string{"http": "80", "https": "443", "socks5": "1080", "socks5h": "1080"}[u.Scheme]
				}
				proxies.Store(net.JoinHostPort(u.Hostname(), port), true)
				ctx, done := context.WithTimeout(r.Context(), lookThrough)
				defer done()
				var unknown *net.DNSError
				if _, err := n.check(ctx, r.URL.Hostname()); err != nil && !errors.As(err, &unknown) {
					return nil, err
				}
			}
			return u, err
		},
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			if _, through := proxies.Load(address); through {
				return dialer.DialContext(ctx, network, address)
			}
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			addrs, err := n.check(ctx, host)
			if err != nil {
				return nil, err
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(addrs[0].String(), n.port))
		},
		TLSClientConfig:        &tls.Config{RootCAs: n.roots, MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout:    10 * time.Second,
		MaxResponseHeaderBytes: 64 << 10,
		ForceAttemptHTTP2:      true,
	}
}

// refusal is a request the address rules stop: a host that leads to a local address, or a redirect
// off the list.
type refusal string

func (r refusal) Error() string { return string(r) }

// check resolves a host and refuses it when any of its addresses is not public.
func (n netConfig) check(ctx context.Context, host string) ([]netip.Addr, error) {
	addrs, err := n.resolve(ctx, host)
	if err != nil {
		return nil, err
	}
	if len(addrs) == 0 {
		return nil, fmt.Errorf("%s has no address", host)
	}
	for _, a := range addrs {
		if !n.allowed(a) {
			return nil, refusal(fmt.Sprintf("%s leads to %s, a loopback, private or local address, which an extension never reaches", host, a))
		}
	}
	return addrs, nil
}

// urlError is what went wrong with a request, without the request in front of it.
func urlError(err error) error {
	var u *url.Error
	if errors.As(err, &u) {
		return u.Err
	}
	return err
}

func urlErrorText(err error) string { return urlError(err).Error() }

// redact takes a secret's value out of text.
func redact(text, secret string) string {
	if secret == "" {
		return text
	}
	return strings.ReplaceAll(text, secret, "[secret]")
}

// slot takes one of the extension's places for a read or a request; unslot gives it back.
func (m *Manager) slot(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.reading[key] >= MaxReads {
		return false
	}
	m.reading[key]++
	return true
}

func (m *Manager) unslot(key string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.reading[key]--; m.reading[key] <= 0 {
		delete(m.reading, key)
	}
}

// ---- secrets

func (m *Manager) secretsFile(e Extension) string { return filepath.Join(m.dataDir(e), SecretsFile) }

// readSecrets are the secrets the user set for the extension. A file that is not valid holds none, and is
// not kept beside the next as the others are: what is in it is secret.
func (m *Manager) readSecrets(e Extension) (map[string]string, error) {
	data, err := dataFile(m.secretsFile(e)).Read()
	values := map[string]string{}
	if err != nil || data == nil || json.Unmarshal(data, &values) != nil || values == nil {
		return map[string]string{}, err
	}
	return values, nil
}

// SecretValue is a secret the user set, for the broker alone.
func (m *Manager) SecretValue(e Extension, name string) (string, bool) {
	if _, declared := e.Manifest.Secrets[name]; !declared {
		return "", false
	}
	m.secretMu.Lock()
	defer m.secretMu.Unlock()
	values, _ := m.readSecrets(e)
	return values[name], values[name] != ""
}

// SecretsSet are the names of the extension's secrets the user set.
func (m *Manager) SecretsSet(e Extension) []string {
	if e.Manifest == nil || len(e.Manifest.Secrets) == 0 {
		return nil
	}
	m.secretMu.Lock()
	defer m.secretMu.Unlock()
	var out []string
	values, _ := m.readSecrets(e)
	for name, value := range values {
		if _, declared := e.Manifest.Secrets[name]; declared && value != "" {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

// ErrSecret is a secret the app does not keep: not declared, or too long.
var ErrSecret = errors.New("the secret was not kept")

// SetSecret keeps the secret the user typed for an extension, or forgets it when value is "".
func (m *Manager) SetSecret(key, project, name, value string) (Extension, error) {
	m.mu.Lock()
	e, ok := m.find(key, project)
	m.mu.Unlock()
	if !ok {
		return e, ErrNotFound
	}
	if e.Manifest == nil {
		return e, ErrProblems
	}
	if _, declared := e.Manifest.Secrets[name]; !declared {
		return e, fmt.Errorf("%w: the extension declares no secret %q", ErrSecret, name)
	}
	if len(value) > MaxSecret || strings.ContainsAny(value, "\r\n\x00") {
		return e, fmt.Errorf("%w: a secret is one line of %d KB at most", ErrSecret, MaxSecret>>10)
	}
	m.secretMu.Lock()
	values, err := m.readSecrets(e)
	if err == nil {
		if value == "" {
			delete(values, name)
		} else {
			values[name] = value
		}
		data, _ := json.MarshalIndent(values, "", "  ")
		err = dataFile(m.secretsFile(e)).Replace(append(data, '\n'))
	}
	m.secretMu.Unlock()
	if err != nil {
		return e, err
	}
	if program := e.Manifest.Secrets[name].Local; program != "" {
		m.local.askAgain(e.Key, program)
	}
	m.mu.Lock()
	e, _ = m.find(key, project)
	m.mu.Unlock()
	m.publish()
	return e, nil
}

// HostOff is the refusal of a request to a host the manifest does not list; the check says the same of
// a page that fetches one.
func HostOff(host string) *CallError {
	return callError(KindPermission, "%s is not one of the hosts the extension lists", clipText(host, 253)).
		at("/permissions/hosts", "list the host in permissions.hosts, or reach one it lists")
}

// NoSecret is the refusal of a request with a secret the manifest does not declare.
func NoSecret(name string) *CallError {
	return callError(KindInvalid, "there is no secret %q in the manifest", clipText(name, 64)).
		at("/secrets", "declare the secret in the manifest's secrets, with its header and hosts")
}
