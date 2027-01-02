package main

import (
	"bytes"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestTheCardDrawsWhereOnlyItsBuffersAreNotWanted(t *testing.T) {
	byCard := map[string]string{noBuffers: "0", byMemory: "1"}
	for _, one := range []struct {
		what  string
		given map[string]string
		want  map[string]string
	}{
		{"nobody asked for anything", nil, nil},
		{"Wails has seen an Nvidia card", map[string]string{noBuffers: "1"}, byCard},
		{"the person has it in their settings for other programs", map[string]string{noBuffers: "yes"}, byCard},
		{"the person leaves it to WebKit", map[string]string{noBuffers: "0"}, nil},
		{"the person wants the processor", map[string]string{noBuffers: "1", noCard: "1"}, nil},
		{"and does not", map[string]string{noBuffers: "1", noCard: "0"}, byCard},
		{"the person has said how the picture goes", map[string]string{noBuffers: "1", byMemory: "0"}, map[string]string{noBuffers: "0", byMemory: "0"}},
	} {
		if got := drawnByCard(func(name string) string { return one.given[name] }); !maps.Equal(got, one.want) {
			t.Errorf("%s: %v, and not %v", one.what, got, one.want)
		}
	}
}

func TestACardThatFailedIsLeftOutUntilItsDriverIsAnother(t *testing.T) {
	dir := t.TempDir()
	try := func() bool {
		t.Helper()
		t.Setenv(noBuffers, "1")
		t.Setenv(byMemory, "")
		t.Setenv(noCard, "")
		said := &bytes.Buffer{}
		took := useCard(dir, said)
		if want := map[bool]string{true: "0", false: "1"}[took]; os.Getenv(noBuffers) != want {
			t.Errorf("took the card: %v, and %s is %q", took, noBuffers, os.Getenv(noBuffers))
		}
		if want := map[bool]string{true: "the graphics card draws the page", false: "the processor draws the page"}[took]; !strings.Contains(said.String(), want) {
			t.Errorf("took the card: %v, and it says %q", took, said)
		}
		return took
	}
	if !try() {
		t.Error("the card is not taken the first time")
	}
	for failed, want := range map[string]bool{cardSetup(): false, "Nvidia's driver 470.1 and WebKit 2.44.0": true} {
		if err := writeJSON(filepath.Join(dir, cardFile), cardNote{Failed: failed}); err != nil {
			t.Fatal(err)
		}
		if try() != want {
			t.Errorf("it failed with %s: is the card taken? %v", failed, !want)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, cardFile), []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if !try() {
		t.Error("a note that cannot be read keeps the card out")
	}
}

// The page's process can end for other reasons than the card: where nobody brought that in, where the app's page was there, and the
// first time.
func TestOnlyACardThatNeverDrewThePageIsLeftOut(t *testing.T) {
	for what, d := range map[string]*desktop{"WebKit chose by itself": {}, "the page was there": {byCard: true}, "it is the first time": {byCard: true}} {
		d.stderr = &bytes.Buffer{}
		d.o.stateDir = t.TempDir()
		d.was.Store(what == "the page was there")
		if d.cardFails() {
			t.Errorf("%s: the card is left out", what)
		}
		if _, err := os.Stat(filepath.Join(d.o.stateDir, cardFile)); err == nil {
			t.Errorf("%s: it is noted", what)
		}
	}
}

func TestWhatTheWindowStartsHasTheEnvironmentItWasGiven(t *testing.T) {
	t.Setenv(byMemory, "1") // as useCard does
	t.Setenv("FORGE_DASH_PORT", "9000")
	if env := givenEnv(); slices.Contains(env, byMemory+"=1") || !slices.Contains(env, "FORGE_DASH_PORT=9000") {
		t.Errorf("the app would start in %q", env)
	}
	if got := withSetting([]string{"A=1", noBuffers + "=0", "B=2"}, noBuffers, "1"); !slices.Equal(got, []string{"A=1", "B=2", noBuffers + "=1"}) {
		t.Errorf("one of two is the first: %q", got)
	}
}

func init() {
	fakes["starts over"] = func() {
		if os.Getenv(noBuffers) == "1" { // it has
			link, err := readLink(os.Stdin)
			fmt.Println(os.Getpid(), os.Args[1:], link, err)
			return
		}
		os.Setenv(byMemory, "1")
		link, _ := readLink(strings.NewReader("http://127.0.0.1:8766/?token=abc#/home"))
		fmt.Println(os.Getpid(), (&desktop{link: link}).startOver())
	}
}

// Who waits for the window has its process and its arguments, and the link came on an input that has been read.
func TestStartingOverIsTheSameProcessWithTheSameLink(t *testing.T) {
	again := exec.Command(os.Args[0], "--state", "here")
	again.Env = append(os.Environ(), fakeVariable+"=starts over", noBuffers+"=0")
	said, err := again.Output()
	if want := fmt.Sprintln(again.Process.Pid, []string{"--state", "here"}, "http://127.0.0.1:8766/?token=abc#/home", nil); err != nil || string(said) != want {
		t.Errorf("it said %q and not %q: %v", said, want, err)
	}
}
