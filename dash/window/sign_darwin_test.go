package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// The system itself is asked about the signature: it runs the program, and names it as the bundle does.
func TestTheSystemTakesTheSignature(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	app := filepath.Join(t.TempDir(), bundleName)
	run, err := writeBundle(app, t.TempDir(), starter{Program: "/usr/local/bin/forge-dash", Window: self, Version: "0.24"})
	if err != nil {
		t.Fatal(err)
	}
	said, err := exec.Command("/usr/bin/codesign", "--display", "--verbose=4", app).CombinedOutput()
	if err != nil {
		t.Fatalf("%v\n%s", err, said)
	}
	for _, want := range []string{"Identifier=" + bundleID + "\n", "flags=0x2(adhoc)", "Info.plist entries=", "Signature=adhoc"} {
		if !strings.Contains(string(said), want) {
			t.Errorf("no %q in\n%s", want, said)
		}
	}
	t.Setenv(fakeVariable, "opens")
	if out, err := exec.Command(run, "--version").Output(); err != nil || string(out) != "forge-dash 0.24 (commit 0dc45de3)\n" {
		t.Errorf("it said %q, %v", out, err)
	}
}
