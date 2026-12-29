package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

// open asks for the link, and answers where it sends the browser.
func (f *fixture) open(t *testing.T, address string) *url.URL {
	t.Helper()
	response := f.do(t, "GET", address, nil, "")
	if response.StatusCode != http.StatusSeeOther {
		t.Fatalf("GET %s: %d, want 303", address, response.StatusCode)
	}
	if set := response.Header.Get("Set-Cookie"); set != "" {
		t.Fatalf("the link set the cookie %q: a browser sends it to every server on 127.0.0.1", set)
	}
	to, err := response.Location()
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(to.String(), token) {
		t.Fatalf("the token is still in the address: %s", to)
	}
	return to
}

func (f *fixture) enter(t *testing.T, word string, headers map[string]string) (int, string) {
	t.Helper()
	said, _ := json.Marshal(map[string]string{"word": word})
	all := map[string]string{"Content-Type": "application/json"}
	for name, value := range headers {
		all[name] = value
	}
	response := f.do(t, "POST", "/app/enter", all, string(said))
	var answer struct {
		Token string `json:"token"`
	}
	_ = json.NewDecoder(response.Body).Decode(&answer)
	return response.StatusCode, answer.Token
}

func TestTheLinkBringsThePageTheToken(t *testing.T) {
	f := newFixture(t, nil)
	to := f.open(t, "/runs?token="+token+"&view=plan")
	word := to.Query().Get("enter")
	if to.Path != "/runs" || to.Query().Get("view") != "plan" || len(word) != 32 || len(to.Query()) != 2 {
		t.Fatalf("sent on to %s", to)
	}
	// Another page of this computer has no use for the word: a server never sees another's address, and if it did, this
	// one takes the word from its own page only, as JSON.
	if status, got := f.enter(t, word, map[string]string{"Origin": "http://127.0.0.1:3000"}); status != http.StatusForbidden || got != "" {
		t.Fatalf("another page: %d %q", status, got)
	}
	if status, got := f.enter(t, word, map[string]string{"Content-Type": "text/plain"}); status != http.StatusUnsupportedMediaType || got != "" {
		t.Fatalf("as text: %d %q", status, got)
	}
	if status, got := f.enter(t, word, map[string]string{"Origin": "http://127.0.0.1:" + strconv.Itoa(f.port)}); status != http.StatusOK || got != token {
		t.Fatalf("the page: %d %q", status, got)
	}
}

func TestAWordThatTheAppNeverGaveIsRefused(t *testing.T) {
	f := newFixture(t, nil)
	for _, word := range []string{"", "0123456789abcdef0123456789abcdef", token} {
		if status, got := f.enter(t, word, nil); status != http.StatusUnauthorized || got != "" {
			t.Errorf("%q: %d %q", word, status, got)
		}
	}
	if response := f.do(t, "POST", "/app/enter", map[string]string{"Content-Type": "application/json"}, "{"); response.StatusCode != http.StatusBadRequest {
		t.Errorf("half an object: %d, want 400", response.StatusCode)
	}
	if response := f.do(t, "GET", "/?token=nope", nil, ""); response.StatusCode != http.StatusUnauthorized || response.Header.Get("Location") != "" {
		t.Errorf("a wrong token in the link: %d, sent on to %q", response.StatusCode, response.Header.Get("Location"))
	}
}

func TestTwoPagesThatOpenAtOnceEachHaveAWord(t *testing.T) {
	f := newFixture(t, nil)
	first, second := f.open(t, "/?token="+token).Query().Get("enter"), f.open(t, "/?token="+token).Query().Get("enter")
	for _, word := range []string{second, first} {
		if status, got := f.enter(t, word, nil); status != http.StatusOK || got != token {
			t.Errorf("%d %q", status, got)
		}
	}
}

func TestAWordIsGoodForAMinuteAndForOnePage(t *testing.T) {
	var words enterWords
	now := time.Now()
	early, late, used := words.give(now), words.give(now), words.give(now)
	if !words.take(early, now.Add(enterFor)) {
		t.Error("it was not taken in time")
	}
	if words.take(late, now.Add(enterFor+time.Second)) {
		t.Error("it was taken after its time")
	}
	// The page asks again when the answer got lost, and the word is over soon after, however often it was asked for.
	if !words.take(used, now) || !words.take(used, now.Add(enterAgain)) {
		t.Error("the page that asked again was refused")
	}
	if words.take(used, now.Add(enterAgain+time.Second)) {
		t.Error("a word that was used was taken long after")
	}
	next := words.give(now.Add(2 * enterFor))
	if _, there := words.out[next]; !there || len(words.out) != 1 {
		t.Errorf("words of before are kept: %v", words.out)
	}
}

// A page can set no header on a websocket, so it names the token as a protocol.
func TestAWebsocketNamesTheTokenAsAProtocol(t *testing.T) {
	f := newFixture(t, nil)
	dial := func(names ...string) (*websocket.Conn, int) {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		port := strconv.Itoa(f.port)
		conn, response, _ := websocket.Dial(ctx, "ws://127.0.0.1:"+port+"/app/ws",
			&websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"http://127.0.0.1:" + port}}, Subprotocols: names})
		return conn, response.StatusCode
	}
	conn, status := dial(socketProtocol, tokenProtocol+token)
	if status != http.StatusSwitchingProtocols {
		t.Fatalf("with the token: %d", status)
	}
	defer func() { _ = conn.CloseNow() }()
	// A browser drops the connection when the server names none of the page's, and the token is not to come back.
	if conn.Subprotocol() != socketProtocol {
		t.Errorf("the server answered with %q", conn.Subprotocol())
	}
	for _, names := range [][]string{nil, {socketProtocol}, {socketProtocol, tokenProtocol}, {socketProtocol, tokenProtocol + "wrong"}, {token}} {
		if conn, status := dial(names...); status != http.StatusUnauthorized {
			t.Errorf("%q: %d, want 401", names, status)
			_ = conn.CloseNow()
		}
	}
}
