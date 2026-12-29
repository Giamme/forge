package server

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"syscall"
)

// The pages of each extension may come under a name of its own, http://<name>.localhost:<port>/ext/…, in place of the
// app's own address: extensions.Extension.Host is that name. A browser that gives every site a process keeps the
// extensions apart then, so one that crashes, or has a loop that never ends, leaves the pages of the others as they are.
//
// Browsers lead a name under localhost to this computer without asking anyone, to [::1] first and to 127.0.0.1 next. So
// the server answers at both (ListenNames), or another program of this computer could answer in its place. Not every
// browser does it, and the app may be looked at from another computer, through a tunnel. So its page first asks at
// http://forge.localhost:<port>/ext/~names for the word that came with the list of extensions, new at each start, and
// uses the names only once it came (web/src/lib/frame-names.ts).
//
// Under a name only the /ext/ routes answer, and the files of an extension only under its own.
const (
	namesHost = "forge" // no extension's: these begin with x-
	namesPath = "/ext/~names"
)

// ListenNames opens the port that the server has on 127.0.0.1 on [::1] too. word is what the page asks for, "" when
// another program has that port there: then no page has a name. listener is nil when this computer has no [::1].
func ListenNames(port int) (listener net.Listener, word string) {
	if portTaken("::1", port) {
		return nil, ""
	}
	listener, err := net.Listen("tcp", net.JoinHostPort("::1", strconv.Itoa(port)))
	if err != nil && !noSuchAddress(err) {
		return nil, ""
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		panic(err) // crypto/rand does not fail on the systems the app runs on
	}
	return listener, hex.EncodeToString(random)
}

// noSuchAddress says whether err means that this computer does not have the address, so that nobody can listen there.
func noSuchAddress(err error) bool {
	const familyOnWindows, addressOnWindows = syscall.Errno(10047), syscall.Errno(10049)
	for _, one := range []error{syscall.EAFNOSUPPORT, syscall.EADDRNOTAVAIL, familyOnWindows, addressOnWindows} {
		if errors.Is(err, one) {
			return true
		}
	}
	return false
}

// frameHost is the name that a request for the /ext/ routes came under, "" for the app's own address, and whether the
// server answers there at all.
func (s *Server) frameHost(host string) (string, bool) {
	if hostAllowed(host) {
		return "", true
	}
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	name, ok := strings.CutSuffix(strings.ToLower(host), ".localhost")
	return name, ok && s.opts.Names != "" && name != "" && !strings.Contains(name, ".")
}

// sayNames answers the app's page, and no other, with the word that shows that a name leads here.
func (s *Server) sayNames(w http.ResponseWriter, r *http.Request) {
	for _, app := range appOrigins(r.Host) {
		if r.Header.Get("Origin") == app {
			w.Header().Set("Access-Control-Allow-Origin", app)
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = io.WriteString(w, s.opts.Names)
			return
		}
	}
	http.NotFound(w, r)
}

// appOrigins are the app's own addresses, at the port of host.
func appOrigins(host string) []string {
	port := portOf(host)
	return []string{"http://" + Host + port, "http://localhost" + port}
}

// portOf is the port in host with its colon, or "".
func portOf(host string) string {
	if _, port, err := net.SplitHostPort(host); err == nil {
		return ":" + port
	}
	return ""
}
