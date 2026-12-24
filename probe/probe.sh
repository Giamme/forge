#!/bin/bash
# Whether macOS lets the app's window notify in Forge's name, now that the program in its own bundle names the bundle in its signature.
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2; csrutil status
# GitHub's Macs have the notification centre switched off, which draws the notifications and asks for the permission.
launchctl load -w /System/Library/LaunchAgents/com.apple.notificationcenterui.plist
sleep 1; launchctl list | grep -i "notif\|usernoted"
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
build() { (cd dash/window && GOARCH=$1 CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w -macsdk=26.6.0' -o "$out/window-$1" .); }
build arm64 & build amd64 & wait
echo "--- what makes room for a signature"; otool -L /usr/bin/codesign_allocate | sed -n 2p
log=$out/heard.log; : > "$log"
node "$here/serve.mjs" 8821 "$log" "$out/todo" & server=$!
sleep 0.5
shot() { screencapture -x "$out/$1.png"; base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:mac-$1:/"; echo; echo "P:mac-$1:end"; }
centre() {
  osascript 2>&1 <<'SCRIPT' | cut -c1-400 | head -${1:-40}
tell application "System Events"
  if not (exists process "NotificationCenter") then return "no notification centre"
  tell process "NotificationCenter"
    set told to "windows: " & (count of windows) & linefeed
    repeat with one in windows
      repeat with part in (get entire contents of one)
        try
          set told to told & (role of part) & " | " & (subrole of part) & " | " & (name of part) & " | " & (description of part) & " | " & (item 1 of (get position of part)) & " " & (item 2 of (get position of part)) & " " & (item 1 of (get size of part)) & " " & (item 2 of (get size of part)) & " | "
          repeat with act in actions of part
            set told to told & (name of act) & "/" & (description of act) & ", "
          end repeat
        end try
        set told to told & linefeed
      end repeat
    end repeat
    return told
  end tell
end tell
SCRIPT
}
do_() { printf '%s' "$1" > "$out/todo"; }
notice() { centre 60 | grep -m1 "AXNotificationCenter" | awk -F' [|] ' '{print $5}'; }
open_() { # ARCH STATE: opens the window from a terminal, as `forge dash open` does
  echo "http://127.0.0.1:8821/?token=x" | FORGE_DASH_PROGRAM="$out/none" "$out/window-$1" --state "$out/$2" 2> "$out/$2.err" &
  for _ in $(seq 40); do grep -q loaded "$log" && break; sleep 0.5; done
  sleep 2
}

if [ "$(uname -m)" = arm64 ] && arch -x86_64 /usr/bin/true 2>/dev/null; then
echo "=== an Intel program, through Rosetta"
open_ amd64 intel
tail -2 "$log" | cut -c1-200; cat "$out/intel.err"
codesign -dv "$out/intel/Forge.app" 2>&1 | grep -v Executable; codesign --verify --strict --verbose=2 "$out/intel/Forge.app"
pkill -f "$out/intel/Forge.app/Contents/MacOS/Forge"; sleep 1; : > "$log"
fi

echo "=== this Mac's own"
open_ "$(uname -m | sed s/x86_64/amd64/)" state
pid=$(pgrep -f "$out/state/Forge.app/Contents/MacOS/Forge" | head -1)
echo "the window's program: $(ps -o command= -p "$pid" | cut -c1-160)"
codesign -dvv "$out/state/Forge.app" 2>&1 | grep -v Executable; codesign --verify --strict --verbose=2 "$out/state/Forge.app"
cat "$log"; cat "$out/state.err"
do_ "say({ ask: true })"; sleep 3
shot 1-ask
echo "--- the centre"; centre
read -r x y w h <<< "$(notice)"
echo "the question stands at ${x:-nowhere} ${y:-} ${w:-} ${h:-}"
if [ -n "${x:-}" ]; then
  "$out/press" move $((x + w / 2)) $((y + h / 2)); sleep 1; shot 2-over
  echo "--- under the pointer"; centre
  "$out/press" click $((x + w - 45)) $((y + h - 18)); sleep 1; shot 3-options
  echo "--- pressed"; centre
fi
tail -3 "$log"
do_ "show('a', 'Planning needs an answer', 'payments · the first of three questions')"; sleep 3
shot 4-note
echo "--- the centre"; centre
tail -4 "$log"; echo '--- err'; cat "$out/state.err"
kill "$pid"; sleep 1; : > "$log"
echo "=== the same bundle, signed by codesign, with its resources sealed"
cp -R "$out/state" "$out/sealed"
codesign --force --sign - "$out/sealed/Forge.app" && codesign -dv "$out/sealed/Forge.app" 2>&1 | grep -v Executable; codesign --verify --strict --verbose=2 "$out/sealed/Forge.app"
cat "$out/sealed/Forge.app/Contents/_CodeSignature/CodeResources"
kill $server
exit 0
