package main

import (
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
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

func TestTheBundleIsWrittenOnceAndKeptUpToDate(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a link needs a right of its own there, and only a Mac has bundles")
	}
	folder := t.TempDir()
	s := starter{Program: "/f/forge-dash", Version: "0.24", Env: map[string]string{"PATH": "/usr/bin"}}
	run, err := writeBundle(folder, "/f/forge-dash-window", s)
	if err != nil {
		t.Fatal(err)
	}
	app, ok := bundleOf(run)
	if !ok || filepath.Dir(app) != folder {
		t.Fatalf("it runs %s", run)
	}
	if to, _ := os.Readlink(run); to != "/f/forge-dash-window" {
		t.Errorf("the program in it leads to %q", to)
	}
	got, err := readStarter(app)
	if err != nil || got.Program != s.Program || got.Env["PATH"] != "/usr/bin" || !got.bare {
		t.Errorf("it kept %+v, %v", got, err)
	}

	// The same again writes nothing: the system reads a bundle anew when it changes.
	plist := filepath.Join(app, "Contents", "Info.plist")
	before, _ := os.Stat(plist)
	if _, err := writeBundle(folder, "/f/forge-dash-window", s); err != nil {
		t.Fatal(err)
	}
	if after, _ := os.Stat(plist); !os.SameFile(before, after) {
		t.Error("the same bundle was written twice")
	}

	s.Version = "0.25"
	if _, err := writeBundle(folder, "/g/forge-dash-window", s); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(plist); !bytes.Contains(data, []byte("<string>0.25</string>")) {
		t.Error("the new version is not in it")
	}
	if to, _ := os.Readlink(run); to != "/g/forge-dash-window" {
		t.Errorf("the program in it leads to %q, and not to the new one", to)
	}
	var files []string
	_ = filepath.WalkDir(folder, func(path string, entry os.DirEntry, _ error) error {
		if !entry.IsDir() {
			rel, _ := filepath.Rel(app, path)
			files = append(files, filepath.ToSlash(rel))
		}
		return nil
	})
	if got := strings.Join(files, " "); got != "Contents/Info.plist Contents/MacOS/Forge Contents/Resources/Forge.icns Contents/Resources/start.json" {
		t.Errorf("in it: %s", got)
	}
}

func TestAStarterWithoutAProgramIsNone(t *testing.T) {
	app := filepath.Join(t.TempDir(), bundleName)
	if err := os.MkdirAll(filepath.Join(app, "Contents", "Resources"), 0o700); err != nil {
		t.Fatal(err)
	}
	for _, kept := range []string{`{}`, `[]`, `{"program": ""}`, `not json`} {
		if err := os.WriteFile(filepath.Join(app, "Contents", "Resources", startFile), []byte(kept), 0o600); err != nil {
			t.Fatal(err)
		}
		if s, err := readStarter(app); err == nil {
			t.Errorf("%s: read as %+v", kept, s)
		}
	}
	if _, err := readStarter(t.TempDir()); err == nil {
		t.Error("a bundle that keeps nothing was read")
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
		"CFBundleIconFile": "Forge.icns", "CFBundleShortVersionString": "0.24 <&>", "CFBundlePackageType": "APPL"} {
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
