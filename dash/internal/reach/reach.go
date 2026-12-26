// Package reach says in words that nothing answered at an address. What Go, git and the system write of it is for people
// who know networks: "dial tcp: lookup raw.githubusercontent.com: no such host".
package reach

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
)

// Failed tells whether a request came to no answer: no network, no such name, nothing at the address, or no answer in time.
func Failed(err error) bool {
	var netErr net.Error
	var dnsErr *net.DNSError
	var opErr *net.OpError
	return errors.As(err, &dnsErr) || errors.As(err, &opErr) || (errors.As(err, &netErr) && netErr.Timeout()) ||
		errors.Is(err, context.DeadlineExceeded)
}

// Words is err for a person: the sentence for host when nothing answered there, else err as it is. A proxy that does not
// answer is not host's doing: that stays in the words of those who set one.
func Words(host string, err error) error {
	var opErr *net.OpError
	if !Failed(err) || errors.As(err, &opErr) && opErr.Op == "proxyconnect" {
		return err
	}
	return errors.New(Say(host, why(err)))
}

// Say is the sentence for a host that gives no answer. why is what the computer calls it.
func Say(host, why string) string {
	name := nameOf(host)
	return fmt.Sprintf("%s cannot be reached. This computer seems to be offline, or %s is down (%s)", name, name, why)
}

// why is the end of what err says, which is the reason: before it stands what was tried, from the outside in.
func why(err error) string {
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || errors.As(err, &netErr) && netErr.Timeout() {
		return "no answer in time"
	}
	said := err.Error()
	if at := strings.LastIndex(said, ": "); at >= 0 {
		said = said[at+2:]
	}
	return strings.TrimSuffix(said, ".")
}

// nameOf is what a person calls the place at host.
func nameOf(host string) string {
	for site, name := range map[string]string{"github.com": "GitHub", "githubusercontent.com": "GitHub", "huggingface.co": "Hugging Face", "hf.co": "Hugging Face"} {
		if host == site || strings.HasSuffix(host, "."+site) {
			return name
		}
	}
	return host
}
