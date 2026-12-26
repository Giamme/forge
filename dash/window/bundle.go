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
// makes a bundle of its own, Forge.app, and goes on from it (bundle_darwin.go). The program in it is a copy of the one file, made
// anew when an update brought another. (With a link in its place a start from a terminal works, and one from the Dock does not:
// the system then starts what the link leads to, which is in no bundle.)
//
// The bundle stands among the person's programs once they want it there (programs.go), and in the app's state folder until then.
// There is one of them at a time: two would be two programs to the system, with an icon each in the Dock.
//
// It can be started by itself: by its icon, and by the system, which opens after a login what was open before. Then nobody hands
// it the app's link, and it asks for it (openByBundle).
const (
	bundleName = title + ".app"
	bundleID   = "io.github.giamme.forge"
	iconFile   = title + ".icns"
)

// bundledVariable says to a program that it went on from its bundle a moment ago, so that it does so once.
const bundledVariable = "FORGE_DASH_WINDOW_BUNDLED"

// applicationsVariable names the folder that the bundle goes into, for who keeps their programs in another.
const applicationsVariable = "FORGE_DASH_APPLICATIONS"

// bundleOf is the bundle that program runs from, if it runs from one of ours.
func bundleOf(program string) (string, bool) {
	app, rest, ok := strings.Cut(filepath.ToSlash(program), "/"+bundleName+"/")
	if !ok || rest != "Contents/MacOS/"+title {
		return "", false
	}
	return filepath.FromSlash(app + "/" + bundleName), true
}

// belongs is what a bundle keeps of the app that it opens: its state folder, where the rest is.
type belongs struct {
	State string `json:"state"`
}

// stateOf is the state folder of the app that the bundle opens; "" when it is none of ours.
func stateOf(app string) string {
	var b belongs
	data, err := os.ReadFile(filepath.Join(app, "Contents", "Resources", startFile))
	if err != nil || json.Unmarshal(data, &b) != nil {
		return ""
	}
	return b.State
}

// applicationFolders are the folders for the bundle: the one that Finder calls Applications, where everybody looks, and that of
// the person, for who may not write to the first, or has another Forge in it.
func applicationFolders(getenv func(string) string) []string {
	if named := getenv(applicationsVariable); filepath.IsAbs(named) {
		return []string{named}
	}
	return []string{"/Applications", filepath.Join(getenv("HOME"), "Applications")}
}

// inTrash is in the path of what the person threw away: ~/.Trash, or .Trashes on another disk. The system still knows a program
// there.
const inTrash = "/.Trash"

// iconBundle is the bundle among the person's programs, "" when it is not there: in one of folders, or in the one that the person
// put it into, by what the system knows of our bundles. It is asked only then, as it takes its time.
func iconBundle(stateDir string, folders []string, known func() []string) string {
	ours := func(app string) bool {
		return samePlace(stateOf(app), stateDir) && !samePlace(filepath.Dir(app), stateDir) && !strings.Contains(filepath.ToSlash(app), inTrash)
	}
	for _, folder := range folders {
		if app := filepath.Join(folder, bundleName); ours(app) {
			return app
		}
	}
	for _, app := range known() {
		if ours(app) {
			return app
		}
	}
	return ""
}

// bundleFor is the bundle that a window of this app runs from.
func bundleFor(stateDir string) string {
	if app := iconBundle(stateDir, applicationFolders(os.Getenv), knownBundles); app != "" {
		return app
	}
	return filepath.Join(stateDir, bundleName)
}

// putBundle has the bundle stand in the first of folders that takes it, and answers where it is.
func putBundle(stateDir string, folders []string, s starter) (string, error) {
	// The one of the state folder goes there itself: its icon may be kept in the Dock, which follows it. It does so until an
	// update brings another bundle, and then looks at the place from before again: a link leads on from there.
	own := filepath.Join(stateDir, bundleName)
	if _, err := writeBundle(own, stateDir, s); err != nil {
		return "", err
	}
	var why error
	for _, folder := range folders {
		app := filepath.Join(folder, bundleName)
		if leadsNowhere(app) {
			_ = os.RemoveAll(app)
		}
		if _, err := os.Lstat(app); err == nil {
			why = fmt.Errorf("there is another %s in %s", title, folder)
			continue
		}
		if why = os.MkdirAll(folder, 0o700); why != nil {
			continue
		}
		if why = os.Rename(own, app); why != nil {
			if _, err := writeBundle(app, stateDir, s); err != nil {
				continue
			}
			_ = os.RemoveAll(own) // the folder is on another disk
		}
		_ = os.Symlink(app, own)
		return app, nil
	}
	return "", why
}

// leadsNowhere says whether app is a bundle of ours whose app is gone, with all that it remembered.
func leadsNowhere(app string) bool {
	state := stateOf(app)
	if state == "" {
		return false
	}
	_, err := os.Stat(state)
	return errors.Is(err, os.ErrNotExist)
}

// takeBundle takes the bundle out of the person's programs. It goes back to the state folder, as a window may be open from it.
func takeBundle(app, stateDir string) error {
	own := filepath.Join(stateDir, bundleName)
	if _, err := os.Readlink(own); err == nil {
		_ = os.Remove(own) // the link that putBundle left there
	}
	if os.Rename(app, own) == nil {
		return nil
	}
	return os.RemoveAll(app)
}

// writeBundle makes the bundle app for the starter's window, or brings the one there up to date, and answers what to run in it.
func writeBundle(app, stateDir string, s starter) (string, error) {
	program, err := os.ReadFile(s.Window)
	if err != nil {
		return "", err
	}
	opens, err := json.Marshal(belongs{stateDir})
	if err != nil {
		return "", err
	}
	info := infoPlist(s.Version)
	named, notSigned := signed(program, bundleID, info)
	run := filepath.Join("Contents", "MacOS", title)
	files := map[string][]byte{
		filepath.Join("Contents", "Info.plist"):           info,
		filepath.Join("Contents", "Resources", iconFile):  icns(icon),
		filepath.Join("Contents", "Resources", startFile): append(opens, '\n'),
	}
	// What is there already stays: the system reads a bundle anew when it changes. It may be one without our signature (below).
	for _, files[run] = range [][]byte{program, named} {
		if holds(app, files) {
			return filepath.Join(app, run), nil
		}
	}
	if notSigned != nil {
		files[run] = program
	}

	// A new bundle takes the place of the old one whole, as an update of any program does. A window may be open from the old one,
	// and a program and a list that are not of the same bundle do not start.
	beside, err := os.MkdirTemp(filepath.Dir(app), ".forge-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(beside)
	fresh := filepath.Join(beside, bundleName)
	if err := writeAll(fresh, files, run); err != nil {
		return "", err
	}
	// A program whose signature the system does not take ends before its first line, and nobody would hear why there is no
	// window. Then the one that the linker signed does it, without notifications.
	if notSigned == nil && !starts(filepath.Join(fresh, run)) {
		if err := writeAll(fresh, map[string][]byte{run: program}, run); err != nil {
			return "", err
		}
	}
	old := filepath.Join(beside, "before.app")
	if err := os.Rename(app, old); err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if err := os.Rename(fresh, app); err != nil {
		_ = os.Rename(old, app)
		return "", err
	}
	return filepath.Join(app, run), nil
}

// holds says whether the bundle app has these files as they are.
func holds(app string, files map[string][]byte) bool {
	for name, data := range files {
		if now, err := os.ReadFile(filepath.Join(app, name)); err != nil || !bytes.Equal(now, data) {
			return false
		}
	}
	return true
}

// writeAll writes these files of the bundle app; run is its program.
func writeAll(app string, files map[string][]byte, run string) error {
	for name, data := range files {
		path, mode := filepath.Join(app, name), os.FileMode(0o644)
		if name == run {
			mode = 0o755
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return err
		}
		if err := writeFile(path, data, mode); err != nil {
			return err
		}
	}
	return nil
}

// asks is what the system tells the person when something in a terminal of Forge's wants one of these. It asks in the name of
// the program that everything in it comes from, and refuses at once where that one has no words for it.
var asks = [][2]string{
	{"NSAppleEventsUsageDescription", "A program in one of Forge’s terminals wants to control another app."},
	{"NSCameraUsageDescription", "A program in one of Forge’s terminals wants to use the camera."},
	{"NSDesktopFolderUsageDescription", "Forge works with the projects that you keep on your desktop."},
	{"NSDocumentsFolderUsageDescription", "Forge works with the projects that you keep in your documents."},
	{"NSDownloadsFolderUsageDescription", "Forge works with the projects that you keep in your downloads."},
	{"NSLocalNetworkUsageDescription", "A program in one of Forge’s terminals wants to find devices on your network."},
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
	// Folders can be let go of on the icon, and opened with Forge from the Finder, which stays what opens them (Alternate).
	b.WriteString(`	<key>CFBundleDocumentTypes</key>
	<array>
		<dict>
			<key>CFBundleTypeName</key>
			<string>Folder</string>
			<key>CFBundleTypeRole</key>
			<string>Viewer</string>
			<key>LSHandlerRank</key>
			<string>Alternate</string>
			<key>LSItemContentTypes</key>
			<array>
				<string>public.folder</string>
			</array>
		</dict>
	</array>
	<key>NSHighResolutionCapable</key>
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
