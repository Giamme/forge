#!/usr/bin/env bash
# What a Mac shows on its screen: Safari, a window with nothing but WebKit in it, and the app's own window in three ways.
set -u
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); out=$1; mkdir -p "$out"; cd "$out"
sw_vers; system_profiler SPDisplaysDataType | head -30; ls /Applications | grep -i safari; defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString
shot() { screencapture -x "$out/$1.png"; echo "shot $1"; }
python3 -m http.server 9100 --bind 127.0.0.1 --directory "$here" > /dev/null 2>&1 &
swiftc -O -o minimal "$here/Minimal.swift" 2>&1 | tail -5
plain=http://127.0.0.1:9100/plain.html
minimal() { local name=$1 address=$2; shift 2; ./minimal "$address" 7 "$out/$name-snapshot.png" "$@" & sleep 6; shot "$name"; wait $!; }

minimal minimal-plain-old-way "$plain"
# With fewer than four cores, as here, WebKit draws in an older way that hardly any Mac of people's takes.
sysctl -n hw.ncpu; defaults write -g WebKit2UseRemoteLayerTreeDrawingArea -bool YES
minimal minimal-plain "$plain"
minimal minimal-plain-clear "$plain" clear
minimal minimal-plain-clear-inset "$plain" clear clearwindow inset

# The app, with a link and no window of its own.
export XDG_STATE_HOME=$out/state XDG_CONFIG_HOME=$out/config XDG_DATA_HOME=$out/data XDG_CACHE_HOME=$out/cache FORGE_DASH_FORGE=$root FORGE_DASH_APPLICATIONS=$out/Applications
mkdir -p "$XDG_CONFIG_HOME/forge/dash" && echo '{"setup.done":true,"app.close-noticed":true}' > "$XDG_CONFIG_HOME/forge/dash/prefs.json"
app=$root/dash/bin/forge-dash
link=$("$app" open --no-browser 2>&1 | grep -ao 'http://[^ ]*' | head -1)
echo "the app is up: ${link%%\?*}"
fresh() { "$app" open --no-browser 2>/dev/null | grep -ao 'http://[^ ]*' | head -1; }
minimal minimal-app "$link"
minimal minimal-app-clear "$(fresh)" clear

open -a Safari "$plain"; sleep 9; shot safari-plain
open -a Safari "$(fresh)"; sleep 9; shot safari-app
pkill -x Safari; sleep 1
"$app" stop > /dev/null 2>&1

# The app's own window: as it is, without the clear ground, and made for macOS 27.
own() {
  local name=$1; "$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
  sleep 3; shot "$name-3"; sleep 7; shot "$name-10"; "$app" stop > /dev/null 2>&1; sleep 4
}
own own
cp "$root/dash/bin/forge-dash-window" kept-window
build() { (cd "$root/dash/window" && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags "-s -w -macsdk=$1" -o ../bin/forge-dash-window .); }
sed -i '' 's/view.Send(ground, false)/_ = view/' "$root/dash/window/first_darwin.go"
build 26.6.0 && own own-not-clear
git -C "$root" checkout -q dash/window/first_darwin.go
build 27.0.0 && own own-made-for-27
cp kept-window "$root/dash/bin/forge-dash-window"

log show --last 6m --style compact --predicate 'process BEGINSWITH "com.apple.WebKit" OR process == "forge-dash-window" OR process == "minimal"' 2>/dev/null | grep -i "error\|fail\|metal\|IOSurface\|denied" | cut -c1-260 | sort | uniq -c | sort -rn | head -40
ls -l "$out"/*.png
