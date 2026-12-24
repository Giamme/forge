package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// A Mac names a program by the bundle that it runs from: in the menu bar, in the Dock, in the row that Cmd Tab shows and in
// whatever the system says of it. The window comes as one file, so there it was "forge-dash-window". On a Mac it therefore
// makes a bundle of its own in the app's state folder, Forge.app, and goes on from it (bundle_darwin.go). The program in it is a
// copy of the one file, made anew when an update brought another. (With a link in its place a start from a terminal works, and
// one from the Dock does not: the system then starts what the link leads to, which is in no bundle.)
//
// A bundle can be started by itself too: by its icon, when the person keeps it in the Dock, and by the system, which opens after
// a login what was open before. Then nobody hands it the app's link, and it asks for it (openFromDock).
const (
	bundleName = title + ".app"
	bundleID   = "io.github.giamme.forge"
	iconFile   = title + ".icns"
	startFile  = "start.json" // the starter of the last `forge dash open`
)

// bundledVariable says to a program that it went on from its bundle a moment ago, so that it does so once.
const bundledVariable = "FORGE_DASH_WINDOW_BUNDLED"

// bundleOf is the bundle that program runs from, if it runs from one of ours.
func bundleOf(program string) (string, bool) {
	app, rest, ok := strings.Cut(filepath.ToSlash(program), "/"+bundleName+"/")
	if !ok || rest != "Contents/MacOS/"+title {
		return "", false
	}
	return filepath.FromSlash(app + "/" + bundleName), true
}

// writeBundle makes the bundle in folder for the starter's window, or brings the one there up to date, and answers what to run
// in it.
func writeBundle(folder string, s starter) (string, error) {
	contents := filepath.Join(folder, bundleName, "Contents")
	for _, dir := range []string{"MacOS", "Resources"} {
		if err := os.MkdirAll(filepath.Join(contents, dir), 0o700); err != nil {
			return "", err
		}
	}
	kept, err := json.Marshal(s)
	if err != nil {
		return "", err
	}
	program, err := os.ReadFile(s.Window)
	if err != nil {
		return "", err
	}
	run := filepath.Join(contents, "MacOS", title)
	for _, file := range []struct {
		path string
		data []byte
		mode os.FileMode
	}{
		{filepath.Join(contents, "Info.plist"), infoPlist(s.Version), 0o600},
		{filepath.Join(contents, "Resources", iconFile), icns(icon), 0o600},
		{filepath.Join(contents, "Resources", startFile), append(kept, '\n'), 0o600},
		{run, program, 0o700},
	} {
		// What is there already stays: the system reads a bundle anew when it changes. A new file takes the place of the old one
		// whole, as another window may be running from it.
		if now, err := os.ReadFile(file.path); err == nil && bytes.Equal(now, file.data) {
			continue
		}
		if err := writeFile(file.path, file.data, file.mode); err != nil {
			return "", err
		}
	}
	return run, nil
}

// readStarter is what the bundle app keeps of the last `forge dash open`.
func readStarter(app string) (starter, error) {
	s := starter{bare: true}
	data, err := os.ReadFile(filepath.Join(app, "Contents", "Resources", startFile))
	if err != nil {
		return s, err
	}
	if err := json.Unmarshal(data, &s); err != nil {
		return s, err
	}
	if s.Program == "" {
		return s, errors.New(startFile + " names no program")
	}
	return s, nil
}

// asks is what the system tells the person when something in a terminal of Forge's wants one of these. It asks in the name of
// the program that everything in it comes from, and refuses at once where that one has no words for it.
var asks = [][2]string{
	{"NSAppleEventsUsageDescription", "A program in one of Forge’s terminals wants to control another app."},
	{"NSCameraUsageDescription", "A program in one of Forge’s terminals wants to use the camera."},
	{"NSDesktopFolderUsageDescription", "Forge works with the projects that you keep on your desktop."},
	{"NSDocumentsFolderUsageDescription", "Forge works with the projects that you keep in your documents."},
	{"NSDownloadsFolderUsageDescription", "Forge works with the projects that you keep in your downloads."},
	{"NSMicrophoneUsageDescription", "A program in one of Forge’s terminals wants to use the microphone."},
	{"NSNetworkVolumesUsageDescription", "Forge works with the projects that you keep on a network volume."},
	{"NSRemovableVolumesUsageDescription", "Forge works with the projects that you keep on a removable volume."},
}

// infoPlist is what the bundle says of itself. The app's page comes from an address of this computer, and the pages of
// extensions from names under localhost (dash/internal/server/names.go): the system refuses a bundle such names unless it says
// so here. It asks nothing of a program without a bundle.
func infoPlist(version string) []byte {
	if version == "" {
		version = "0"
	}
	var b bytes.Buffer
	b.WriteString(xml.Header)
	b.WriteString(`<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
`)
	for _, pair := range append([][2]string{
		{"CFBundleDevelopmentRegion", "en"},
		{"CFBundleDisplayName", title},
		{"CFBundleExecutable", title},
		{"CFBundleIconFile", iconFile},
		{"CFBundleIdentifier", bundleID},
		{"CFBundleInfoDictionaryVersion", "6.0"},
		{"CFBundleName", title},
		{"CFBundlePackageType", "APPL"},
		{"CFBundleShortVersionString", version},
		{"CFBundleVersion", version},
		{"LSApplicationCategoryType", "public.app-category.developer-tools"},
		{"NSHumanReadableCopyright", "Copyright © 2026 Giamme. MIT License."},
		{"NSPrincipalClass", "NSApplication"},
	}, asks...) {
		fmt.Fprintf(&b, "\t<key>%s</key>\n\t<string>", pair[0])
		_ = xml.EscapeText(&b, []byte(pair[1]))
		b.WriteString("</string>\n")
	}
	b.WriteString(`	<key>NSHighResolutionCapable</key>
	<true/>
	<key>NSAppTransportSecurity</key>
	<dict>
		<key>NSAllowsLocalNetworking</key>
		<true/>
		<key>NSExceptionDomains</key>
		<dict>
			<key>localhost</key>
			<dict>
				<key>NSExceptionAllowsInsecureHTTPLoads</key>
				<true/>
				<key>NSIncludesSubdomains</key>
				<true/>
			</dict>
		</dict>
	</dict>
</dict>
</plist>
`)
	return b.Bytes()
}

// icns puts a picture of 512 pixels into the file that a Mac takes an icon from. The system makes the smaller sizes of it.
func icns(png []byte) []byte {
	const head = 8 // a name of four letters and the length, the head's own counted in
	out := make([]byte, 0, 2*head+len(png))
	out = append(out, "icns"...)
	out = binary.BigEndian.AppendUint32(out, uint32(2*head+len(png)))
	out = append(out, "ic09"...) // a PNG of 512 by 512
	out = binary.BigEndian.AppendUint32(out, uint32(head+len(png)))
	return append(out, png...)
}
