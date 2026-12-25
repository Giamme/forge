package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestABundleIsKnownByItsProgram(t *testing.T) {
	for program, want := range map[string]string{
		"/Users/ada/.local/state/forge/dash/Forge.app/Contents/MacOS/Forge": "/Users/ada/.local/state/forge/dash/Forge.app",
		"/Applications/Forge.app/Contents/MacOS/Forge":                      "/Applications/Forge.app",
		"/opt/forge/dash/bin/forge-dash-window":                             "",
		"/x/Forge.app/Contents/MacOS/Other":                                 "",
		"/x/Forge.app/Contents/Resources/Forge":                             "",
		"/x/Other.app/Contents/MacOS/Forge":                                 "",
	} {
		app, ok := bundleOf(filepath.FromSlash(program))
		if app != filepath.FromSlash(want) || ok != (want != "") {
			t.Errorf("%s: %q, %v", program, app, ok)
		}
	}
}

// windowToInstall is a window's program as `forge dash install` leaves it, and a starter that names it.
func windowToInstall(t *testing.T, program string) starter {
	t.Helper()
	at := filepath.Join(t.TempDir(), "forge-dash-window")
	if err := os.WriteFile(at, []byte(program), 0o755); err != nil {
		t.Fatal(err)
	}
	return starter{Program: "/f/forge-dash", Window: at, Version: "0.24"}
}

func TestTheBundleIsWrittenOnceAndKeptUpToDate(t *testing.T) {
	state, folder := t.TempDir(), t.TempDir()
	s := windowToInstall(t, "the window of 0.24")
	app := filepath.Join(folder, bundleName)
	run, err := writeBundle(app, state, s)
	if err != nil {
		t.Fatal(err)
	}
	if of, ok := bundleOf(run); !ok || of != app {
		t.Fatalf("it runs %s", run)
	}
	// The program itself and not a link to it: from the Dock a Mac starts what a link leads to, outside of the bundle.
	if in, err := os.Lstat(run); err != nil || !in.Mode().IsRegular() || runtime.GOOS != "windows" && in.Mode().Perm() != 0o755 {
		t.Errorf("the program in it: %v, %v", in.Mode(), err)
	}
	if data, _ := os.ReadFile(run); string(data) != "the window of 0.24" {
		t.Errorf("the program in it is %q", data)
	}
	if got := stateOf(app); got != state {
		t.Errorf("it opens the app of %q", got)
	}

	// The same again writes nothing: the system reads a bundle anew when it changes.
	plist := filepath.Join(app, "Contents", "Info.plist")
	of := func(path string) os.FileInfo {
		info, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		return info
	}
	before, runBefore := of(app), of(run)
	if _, err := writeBundle(app, state, s); err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(before, of(app)) || !os.SameFile(runBefore, of(run)) {
		t.Error("the same bundle was written twice")
	}

	// An update brings another program of the same length: a new bundle, as a window may be running from the one there.
	s.Version = "0.25"
	if err := os.WriteFile(s.Window, []byte("the window of 0.25"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := writeBundle(app, state, s); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(plist); !bytes.Contains(data, []byte("<string>0.25</string>")) {
		t.Error("the new version is not in it")
	}
	if data, _ := os.ReadFile(run); string(data) != "the window of 0.25" || os.SameFile(runBefore, of(run)) {
		t.Errorf("the program in it is %q, and not the new one in a file of its own", data)
	}

	// A window that is there no longer leaves the bundle as it is.
	s.Window += "-gone"
	if _, err := writeBundle(app, state, s); err == nil {
		t.Error("a bundle was made of a window that is not there")
	}
	if got := within(folder); got != "Forge.app/Contents/Info.plist Forge.app/Contents/MacOS/Forge "+
		"Forge.app/Contents/Resources/Forge.icns Forge.app/Contents/Resources/start.json" {
		t.Errorf("there is: %s", got)
	}
}

// within are the files in folder, and in those inside it.
func within(folder string) string {
	var files []string
	_ = filepath.WalkDir(folder, func(path string, entry os.DirEntry, _ error) error {
		if !entry.IsDir() {
			rel, _ := filepath.Rel(folder, path)
			files = append(files, filepath.ToSlash(rel))
		}
		return nil
	})
	return strings.Join(files, " ")
}

func TestTheBundleGoesAmongThePrograms(t *testing.T) {
	root := t.TempDir()
	state, shared, own := filepath.Join(root, "state"), filepath.Join(root, "Applications"), filepath.Join(root, "ada", "Applications")
	folders := []string{shared, own}
	if err := os.MkdirAll(state, 0o700); err != nil {
		t.Fatal(err)
	}
	asked := 0
	known := func() []string { asked++; return nil }
	s := windowToInstall(t, "the window")

	// A window ran from the one of the state folder. That one goes, so that its icon in the Dock still leads to it.
	if _, err := writeBundle(filepath.Join(state, bundleName), state, s); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(state, bundleName, "mark"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	app, err := putBundle(state, folders, s)
	if err != nil || app != filepath.Join(shared, bundleName) {
		t.Fatalf("it is at %s, %v", app, err)
	}
	if _, err := os.Stat(filepath.Join(app, "mark")); err != nil {
		t.Error("it is a copy")
	}
	if got := iconBundle(state, folders, known); got != app || asked > 0 {
		t.Errorf("it is found at %q, by asking the system %d times", got, asked)
	}

	// An update puts another one in its place. The Dock then looks for the old one where it was at first, and is led on.
	if err := os.WriteFile(s.Window, []byte("another window"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := writeBundle(app, state, s); err != nil {
		t.Fatal(err)
	}
	links := os.Symlink(app, filepath.Join(root, "a link")) == nil // not everybody may make one on Windows
	if first := filepath.Join(state, bundleName); links && !samePlace(first, app) || !links && within(state) != "" {
		t.Errorf("where it was at first there is %s", within(state))
	}

	// Taken out, it goes back.
	if err := takeBundle(app, state); err != nil {
		t.Fatal(err)
	}
	if got := iconBundle(state, folders, known); got != "" || within(shared) != "" {
		t.Errorf("it is still at %q", got)
	}
	if in, err := os.Lstat(filepath.Join(state, bundleName)); err != nil || !in.IsDir() {
		t.Errorf("it did not go back: %v", err)
	}

	// The program of somebody else that has the name stays, and so does the Forge of another person.
	for what, text := range map[string]string{"another program": "", "another person's": `{"state":` + quoted(t, root) + `}`} {
		_ = os.RemoveAll(shared)
		other := filepath.Join(shared, bundleName, "Contents", "Resources", startFile)
		_ = os.MkdirAll(filepath.Dir(other), 0o755)
		if err := os.WriteFile(other, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
		app, err := putBundle(state, folders, s)
		if err != nil || app != filepath.Join(own, bundleName) {
			t.Errorf("beside %s it is at %s, %v", what, app, err)
		}
		if now, _ := os.ReadFile(other); string(now) != text {
			t.Errorf("%s was changed", what)
		}
		if _, err := putBundle(state, folders[:1], s); err == nil {
			t.Errorf("%s made room", what)
		}
		_ = takeBundle(app, state)
	}

	// One that is left of an app which is gone makes room.
	_ = os.WriteFile(filepath.Join(shared, bundleName, "Contents", "Resources", startFile), []byte(`{"state":`+quoted(t, filepath.Join(root, "gone"))+`}`), 0o644)
	if app, err := putBundle(state, folders, s); err != nil || app != filepath.Join(shared, bundleName) {
		t.Errorf("beside one that opens nothing it is at %s, %v", app, err)
	}

	// Where nobody may write, the next folder has it.
	closed := filepath.Join(root, "closed")
	if err := os.WriteFile(closed, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if app, err := putBundle(state, []string{filepath.Join(closed, "Applications"), own}, s); err != nil || app != filepath.Join(own, bundleName) {
		t.Errorf("it is at %s, %v", app, err)
	}
}

func quoted(t *testing.T, text string) string {
	t.Helper()
	data, err := json.Marshal(text)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestTheBundleIsFoundWhereThePersonPutIt(t *testing.T) {
	root := t.TempDir()
	state, tools, trash := filepath.Join(root, "state"), filepath.Join(root, "Tools"), filepath.Join(root, ".Trash")
	for _, folder := range []string{state, tools, trash} {
		if err := os.MkdirAll(folder, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	s := windowToInstall(t, "the window")
	var known []string
	for _, folder := range []string{state, trash, tools} {
		app := filepath.Join(folder, bundleName)
		if _, err := writeBundle(app, state, s); err != nil {
			t.Fatal(err)
		}
		known = append(known, app)
	}
	// Neither the one that a window without an icon runs from, nor the one that was thrown away.
	if got := iconBundle(state, nil, func() []string { return known }); got != filepath.Join(tools, bundleName) {
		t.Errorf("found %q", got)
	}
	if got := iconBundle(state, nil, func() []string { return known[:2] }); got != "" {
		t.Errorf("found %q", got)
	}
}

func TestTheFoldersForTheBundle(t *testing.T) {
	env := map[string]string{"HOME": "/Users/ada"}
	getenv := func(name string) string { return env[name] }
	if got := applicationFolders(getenv); !slices.Equal(got, []string{"/Applications", filepath.Join("/Users/ada", "Applications")}) {
		t.Errorf("%q", got)
	}
	env[applicationsVariable] = t.TempDir()
	if got := applicationFolders(getenv); !slices.Equal(got, []string{env[applicationsVariable]}) {
		t.Errorf("%q", got)
	}
}

func TestThePropertyListReads(t *testing.T) {
	data := infoPlist(`0.24 <&>`)
	decoder := xml.NewDecoder(bytes.NewReader(data))
	decoder.Strict = true
	values, key, depth := map[string]string{}, "", 0
	for {
		token, err := decoder.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatalf("%v in\n%s", err, data)
		}
		switch token := token.(type) {
		case xml.StartElement:
			if token.Name.Local == "dict" {
				depth++
			}
			if name := token.Name.Local; name == "key" || name == "string" {
				var text string
				if err := decoder.DecodeElement(&text, &token); err != nil {
					t.Fatal(err)
				}
				if name == "key" {
					if _, twice := values[text]; twice {
						t.Errorf("%s stands there twice", text)
					}
					key, values[text] = text, ""
				} else {
					values[key] = text
				}
			}
		case xml.EndElement:
			if token.Name.Local == "dict" {
				depth--
			}
		}
	}
	if depth != 0 {
		t.Error("a dict is left open")
	}
	for name, want := range map[string]string{"CFBundleName": "Forge", "CFBundleExecutable": "Forge", "CFBundleIdentifier": bundleID,
		"CFBundleIconFile": "Forge.icns", "CFBundleShortVersionString": "0.24 <&>", "CFBundlePackageType": "APPL",
		"LSItemContentTypes": "public.folder", "LSHandlerRank": "Alternate"} {
		if values[name] != want {
			t.Errorf("%s is %q, want %q", name, values[name], want)
		}
	}
	if _, ok := values["NSAppTransportSecurity"]; !ok {
		t.Error("an extension's page, which comes from a name under localhost, is not allowed")
	}
}

func TestTheIconFileHoldsThePicture(t *testing.T) {
	data := icns(icon)
	if string(data[:4]) != "icns" || int(binary.BigEndian.Uint32(data[4:])) != len(data) {
		t.Errorf("the file begins with %q and says it is %d long, of %d", data[:4], binary.BigEndian.Uint32(data[4:]), len(data))
	}
	if string(data[8:12]) != "ic09" || int(binary.BigEndian.Uint32(data[12:])) != len(data)-8 || !bytes.Equal(data[16:], icon) {
		t.Error("the picture in it is not the icon")
	}
}
