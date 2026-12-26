package reach

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"syscall"
	"testing"
	"time"
)

func get(err error) error {
	return &url.Error{Op: "Get", URL: "https://raw.githubusercontent.com/a/b", Err: err}
}

func dial(err error) error {
	return get(&net.OpError{Op: "dial", Net: "tcp", Err: err})
}

func TestWhatDidNotAnswerIsSaidInWords(t *testing.T) {
	const github = "GitHub cannot be reached. This computer seems to be offline, or GitHub is down "
	for name, c := range map[string]struct {
		host string
		err  error
		want string
	}{
		"no such name": {"raw.githubusercontent.com", dial(&net.DNSError{Err: "no such host", Name: "raw.githubusercontent.com", IsNotFound: true}),
			github + "(no such host)"},
		"no way to a name server": {"github.com", dial(&net.DNSError{Err: "dial udp 10.0.0.53:53: connect: network is unreachable", Name: "github.com", Server: "10.0.0.53:53"}),
			github + "(network is unreachable)"},
		"nothing at the address": {"huggingface.co", dial(os.NewSyscallError("connect", syscall.ECONNREFUSED)),
			"Hugging Face cannot be reached. This computer seems to be offline, or Hugging Face is down (" + syscall.ECONNREFUSED.Error() + ")"},
		"a name server that is slow": {"index.example", dial(&net.DNSError{Err: "i/o timeout", Name: "index.example", IsTimeout: true}),
			"index.example cannot be reached. This computer seems to be offline, or index.example is down (no answer in time)"},
		"no answer in time": {"index.example", get(context.DeadlineExceeded),
			"index.example cannot be reached. This computer seems to be offline, or index.example is down (no answer in time)"},
	} {
		if got := Words(c.host, c.err); got.Error() != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
	}
}

func TestAnAnswerStaysAsItWasSaid(t *testing.T) {
	for _, err := range []error{
		errors.New("it answered 503 Service Unavailable"),
		get(errors.New("tls: failed to verify certificate: x509: certificate signed by unknown authority")),
		get(&net.OpError{Op: "proxyconnect", Net: "tcp", Err: os.NewSyscallError("connect", syscall.ECONNREFUSED)}),
	} {
		if got := Words("github.com", err); got != err {
			t.Errorf("%q became %q", err, got)
		}
	}
	if Failed(nil) || Words("github.com", nil) != nil {
		t.Error("no error became one")
	}
}

// What a computer says by itself, with a real client.
func TestARealClientThatGetsNoAnswer(t *testing.T) {
	quiet, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address := quiet.Addr().String()
	client := &http.Client{Timeout: 200 * time.Millisecond}
	ask := func() string {
		response, err := client.Get("http://" + address)
		if err == nil {
			response.Body.Close()
			t.Fatal("something answered")
		}
		return Words("github.com", err).Error()
	}
	if got, want := ask(), Say("github.com", "no answer in time"); got != want {
		t.Errorf("one that never answers: %q, want %q", got, want)
	}
	quiet.Close()
	if got := ask(); !strings.HasPrefix(got, "GitHub cannot be reached. ") {
		t.Errorf("nothing at the address: %q", got)
	}
}
