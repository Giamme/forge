#!/bin/bash
# Whether macOS lets the app's window notify in Forge's name: it runs from a bundle that it wrote itself, and nobody signed it.
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w -macsdk=26.6.0' -o "$out/forge-dash-window" .) || exit 1
log=$out/heard.log; : > "$log"
node "$here/serve.mjs" 8821 "$log" "$out/todo" & server=$!
sleep 0.5
shot() { screencapture -x "$out/$1.png"; base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:mac-$1:/"; echo; echo "P:mac-$1:end"; }
centre() { osascript -e 'tell application "System Events" to tell process "NotificationCenter"' -e 'set told to ""' -e 'repeat with one in (get entire contents of window 1)' -e 'try' -e 'set told to told & (role of one) & " | " & (subrole of one) & " | " & (name of one) & " | " & (description of one) & " | " & (position of one as text) & " " & (size of one as text) & linefeed' -e 'end try' -e 'end repeat' -e 'return told' -e 'end tell' 2>&1 | head -40; }
do_() { printf '%s' "$1" > "$out/todo"; }
echo "http://127.0.0.1:8821/?token=x" | FORGE_DASH_PROGRAM="$out/none" "$out/forge-dash-window" --state "$out/state" 2> "$out/window.err" &
for _ in $(seq 40); do grep -q loaded "$log" && break; sleep 0.5; done
sleep 3
pid=$(pgrep -f "Forge.app/Contents/MacOS/Forge" | head -1)
echo "the window's program: $(ps -o command= -p "$pid" | cut -c1-160)"
codesign -dv "$out/state/Forge.app" 2>&1 | head -12
cat "$log"; echo '--- err'; cat "$out/window.err"; echo '---'
do_ "say({ ask: true })"; sleep 5
shot ask
echo "--- the centre"; centre
cat "$log" | tail -4
echo '--- the usernoted log'
log show --last 1m --predicate 'process == "usernoted" OR process == "NotificationCenter"' --style compact 2>/dev/null | grep -i "forge\|giamme" | head -20
do_ "show('a', 'Planning needs an answer', 'payments · the first of three questions')"; sleep 4
shot note
tail -4 "$log"; echo '--- err'; cat "$out/window.err"
kill "$pid" $server
exit 0
