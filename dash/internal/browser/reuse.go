package browser

import (
	"bytes"
	"cmp"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/Giamme/forge/dash/internal/proc"
)

// LiveWindow is the file the app's window writes in the state folder while it is open (window/live.go):
// its pid, the loopback port it listens on, and the token to show it.
const LiveWindow = "window.json"

type liveWindow struct {
	PID   int    `json:"pid"`
	Port  int    `json:"port"`
	Token string `json:"token"`
}

var windowClient = &http.Client{Timeout: 3 * time.Second, Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}}

// ShowOpen asks the app's window that is already open, if there is one, to come forward on link: true
// when it did, and then no second window is opened. It loads the app only when it does not have it (the
// app may have started again, with a new token); its page goes to the run that link opens. The window
// first proves it holds the token of its file (an HMAC of a fresh nonce), so the link, which opens the
// app, goes to no other program that took its port.
func ShowOpen(stateDir, link string) bool {
	data, err := os.ReadFile(filepath.Join(stateDir, LiveWindow))
	if err != nil {
		return false
	}
	var live liveWindow
	if json.Unmarshal(data, &live) != nil || live.PID <= 0 || live.Port <= 0 || live.Port > 65535 || live.Token == "" ||
		!proc.Alive(live.PID) {
		return false
	}
	base := "http://127.0.0.1:" + strconv.Itoa(live.Port)
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return false
	}
	nonce := hex.EncodeToString(raw)
	var hello struct {
		Proof string `json:"proof"`
	}
	if !windowPost(base+"/hello", live.Token, map[string]string{"nonce": nonce}, &hello) {
		return false
	}
	mac := hmac.New(sha256.New, []byte(live.Token))
	mac.Write([]byte(nonce))
	if !hmac.Equal([]byte(hello.Proof), []byte(hex.EncodeToString(mac.Sum(nil)))) {
		return false
	}
	// What lets the window come to the front: a word of the Linux desktop's for whoever it starts, on
	// Wayland the first and on X11 the second, and leave from the program in front on Windows.
	startup := cmp.Or(os.Getenv("XDG_ACTIVATION_TOKEN"), os.Getenv("DESKTOP_STARTUP_ID"))
	proc.GiveFront(live.PID)
	var shown struct {
		PID int `json:"pid"`
	}
	return windowPost(base+"/show", live.Token, map[string]string{"link": link, "startup": startup}, &shown) && shown.PID == live.PID
}

func windowPost(address, token string, body, answer any) bool {
	data, err := json.Marshal(body)
	if err != nil {
		return false
	}
	request, err := http.NewRequest(http.MethodPost, address, bytes.NewReader(data))
	if err != nil {
		return false
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Forge-Window-Token", token)
	response, err := windowClient.Do(request)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusOK && json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(answer) == nil
}
