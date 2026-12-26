package main

import (
	"os"
	"os/exec"
	"strings"
	"testing"
)

// In a program of its own: GTK takes a display once, and says of it afterwards that all is well.
func TestTheWindowSaysThatADisplayDoesNotAnswer(t *testing.T) {
	if !loads([]string{"libgtk-4.so.1"}) || !loads([]string{"libwebkitgtk-6.0.so.4"}) {
		t.Skip("no GTK 4 and WebKitGTK 6.0 on this computer")
	}
	for display, want := range map[string]error{"": errDisplay, ":7391": errRefused} {
		cmd := exec.Command(os.Args[0])
		cmd.Env = append(os.Environ(), fakeVariable+"=looks at its display", "WAYLAND_DISPLAY=", "DISPLAY="+display)
		if said, err := cmd.Output(); err != nil || strings.TrimSpace(string(said)) != want.Error() {
			t.Errorf("DISPLAY=%q: %q, %v", display, said, err)
		}
	}
}
