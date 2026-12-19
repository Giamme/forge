package main

import (
	"bufio"
	"errors"
	"io"
	"net/url"
	"strconv"
	"strings"
)

// maxLink is the longest link the window reads: the launcher's is about a hundred characters.
const maxLink = 4096

var errLink = errors.New("the app's link is not one forge-dash makes: http://127.0.0.1:<port>/?token=<token>")

// readLink reads the app's link from r, the launcher's pipe: one line. The link carries the token that
// opens the app, and a command line can be read by every user of the machine, so it comes this way.
func readLink(r io.Reader) (*url.URL, error) {
	line, err := bufio.NewReader(io.LimitReader(r, maxLink+1)).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, err
	}
	if len(line) > maxLink {
		return nil, errLink
	}
	return parseLink(strings.TrimRight(line, "\r\n"))
}

// parseLink checks that raw is a link as `forge dash open` makes it (launcher.Link): the app on this
// machine's loopback address, its token in the query, and perhaps a run to open after the #.
func parseLink(raw string) (*url.URL, error) {
	if raw == "" || strings.ContainsAny(raw, " \t\r\n") {
		return nil, errLink
	}
	link, err := url.Parse(raw)
	if err != nil || link.Scheme != "http" || link.User != nil || link.Hostname() != "127.0.0.1" ||
		link.Path != "/" || link.Query().Get("token") == "" {
		return nil, errLink
	}
	port, err := strconv.Atoi(link.Port())
	if err != nil || port < 1 || port > 65535 {
		return nil, errLink
	}
	return link, nil
}

// origin is the app's address with no path, query or token: what a page of the app has as
// location.origin.
func origin(link *url.URL) string {
	return "http://" + link.Host
}
