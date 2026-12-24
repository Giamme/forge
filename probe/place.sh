#!/bin/bash
# What only a Mac can say of the app's own window: where it opens, what becomes of what is typed, and of files and links that
# are dropped on it. "old" is the window before the change, "new" the one after it.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/hand" "$here/hand.c" || exit 1
clang -fobjc-arc -framework AppKit -Wno-everything -o "$out/source" "$here/source.m" || exit 1
hand=$out/hand
"$out/source" screens
shot() { screencapture -x "$out/$1.png"; base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:mac-$1:/"; echo; echo "P:mac-$1:end"; }
osa() { osascript "$@" 2>&1 | tr '\n' ' ' | cut -c1-500; echo; }
where() { osa -e 'tell application "System Events" to tell process "Forge" to get {position, size} of window 1'; }
front() { osa -e 'tell application "System Events" to name of first process whose frontmost is true'; }
keys() { osascript -e "tell application \"System Events\" to keystroke \"$1\" ${2:-}"; sleep "${3:-0.5}"; }
# type_ TEXT: typed on the keyboard, one key after the other
type_() {
  osascript - "$1" <<'S' > /dev/null
on run {said}
  tell application "System Events" to keystroke said
end run
S
  sleep 0.6
}
enter() { osascript -e 'tell application "System Events" to key code 36'; sleep 1; }
until_well() { for _ in $(seq 80); do "$@" && return; sleep 0.25; done; return 1; }

mkdir -p "$out/My files"
one="$out/My files/It's a (test) & \$more.txt"; two="$out/My files/perché.md"
echo one > "$one"; echo two > "$two"
sips -s format png /System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/GenericFolderIcon.icns --out "$out/My files/picture.png" > /dev/null 2>&1

echo "=== what a page hears of a drag"
log=$out/heard.log; : > "$log"
printf '#!/bin/sh\n[ "$1" = --version ] && echo "forge-dash 0.25"\n' > "$out/fake"; chmod +x "$out/fake"
node "$here/serve.mjs" 8821 "$log" "$out/todo" & server=$!
sleep 0.5
echo "http://127.0.0.1:8821/?token=x" | FORGE_DASH_PROGRAM="$out/fake" FORGE_DASH_VERSION=0.25 "$RUNNER_TEMP/window-new" --state "$out/plain" 2> "$out/err" &
until_well grep -q loaded "$log"; sleep 2; where
# drag_on X Y WHAT…: something from another program's window, let go of at X, Y of ours
drag_on() {
  local x=$1 y=$2; shift 2
  "$out/source" 10 60 "$@" > "$out/source.said" & source=$!
  sleep 1.2; "$hand" drag 70 100 "$x" "$y" 700; sleep 1.2
  kill $source; wait $source 2>/dev/null; echo "$(cat "$out/source.said"); in front: $(front)"
}
at=$(osascript -e 'tell application "System Events" to tell process "Forge" to get position of window 1' | tr -d ,)
read -r wx wy <<< "$at"
drag_on $((wx + 300)) $((wy + 160)) "$one" "$two"; cat "$log"; : > "$log"
drag_on $((wx + 300)) $((wy + 160)) "http://127.0.0.1:9/a/link"; cat "$log"; : > "$log"
pkill -f "$out/plain/Forge.app/Contents/MacOS/Forge"; kill $server; sleep 1

app=$root/dash/bin/forge-dash
use() { # the app with this window, in a state of its own
  kind=$1
  export XDG_STATE_HOME=$out/$kind/state XDG_CONFIG_HOME=$out/$kind/config XDG_DATA_HOME=$out/$kind/data XDG_CACHE_HOME=$out/$kind/cache
  export FORGE_DASH_FORGE=$root FORGE_DASH_CHROME=$out/no-chrome FORGE_DASH_BROWSER=
  mkdir -p "$XDG_CONFIG_HOME/forge/dash"; echo '{"setup.done":true}' > "$XDG_CONFIG_HOME/forge/dash/prefs.json"
  cp "$RUNNER_TEMP/window-$kind" "$root/dash/bin/forge-dash-window"
  state=$XDG_STATE_HOME/forge/dash
}
shows() { [ "$(osascript -e 'tell application "System Events" to tell process "Forge" to count windows' 2>/dev/null)" = 1 ]; }
ended() { ! pgrep -qf "$state/Forge.app/Contents/MacOS/"; }
open_() { "$app" open > /dev/null 2>&1; until_well shows; sleep 4; }
quit_() { keys q "using command down"; until_well ended || { echo "it did not end"; pkill -f "$state/Forge.app/Contents/MacOS/"; sleep 1; }; }
kept() { sed 's/,"ground.*}/}/' "$state/window-size.json" 2>/dev/null; echo; }
api() { # METHOD PATH BODY
  python3 - "$state/server.json" "$@" <<'PY'
import json, sys, urllib.request
s = json.load(open(sys.argv[1]))
r = urllib.request.Request(f"http://127.0.0.1:{s['port']}{sys.argv[3]}", method=sys.argv[2], data=sys.argv[4].encode() or None,
                           headers={'X-Forge-Dash-Token': s['token'], 'Content-Type': 'application/json'})
print(urllib.request.urlopen(r).status)
PY
}
corner() { read -r wx wy ww wh <<< "$(osascript -e 'tell application "System Events" to tell process "Forge" to get {position, size} of window 1' | tr -d ,)"; }
zoom() { osa -e 'tell application "System Events" to tell process "Forge" to perform action "AXZoomWindow" of (first button of window 1 whose subrole is "AXFullScreenButton")'; sleep 1.5; }

echo "=== where it opens"
use new
open_; echo "the first time: $(where)"; shot 1-first
osa -e 'tell application "System Events" to tell process "Forge" to set size of window 1 to {760, 560}'; sleep 0.5
corner; "$hand" drag $((wx + 230)) $((wy + 18)) $((wx + 230 + 90)) $((wy + 18 + 45)); sleep 1; echo "made smaller, and dragged by 90,45: $(where)"
quit_; kept
open_; echo "opened again: $(where)"
osa -e 'tell application "System Events" to tell process "Forge" to click (first button of window 1 whose subrole is "AXCloseButton")'; sleep 1
open "$state/Forge.app"; until_well shows; sleep 1; echo "closed, and opened from the Dock: $(where)"
zoom; echo "zoomed: $(where)"
quit_; kept
open_; echo "opened again: $(where)"; shot 2-zoomed
zoom; echo "back from there: $(where)"
quit_; kept
echo '{"width":760,"height":560,"place":{"x":2300,"y":200,"screen":{"x":1920,"y":0,"width":2560,"height":1440}}}' > "$state/window-size.json"
open_; echo "it was on a screen that is gone: $(where)"
osa -e 'tell application "System Events" to tell process "Forge" to set position of window 1 to {-500, 400}'; sleep 1; echo "mostly beside the screen: $(where)"
quit_; kept
open_; echo "opened again: $(where)"
quit_

box() { corner; "$hand" press $((wx + 300)) $((wy + 62)); sleep 0.4; } # the message box of Home
in_box() { box; printf none | pbcopy; keys a "using command down"; keys c "using command down"; echo "  in the box: $(pbpaste)"; }
clear_() { box; keys a "using command down"; osascript -e 'tell application "System Events" to key code 51'; sleep 0.4; }
fill() { clear_; type_ "words that are not saved"; }
# typed: what becomes of words with quotes and two dashes, in the message box of Home
typed() {
  box; type_ "run it with --flag \"two words\" and it's done "; sleep 0.5; in_box
}
drops() {
  fill; echo "a link beside the fields: $(drag_on $((wx + 200)) $((wy + 330)) "http://127.0.0.1:9/a/link")"; sleep 2; shot "$kind-link"; in_box
  fill; echo "a file beside the fields: $(drag_on $((wx + 200)) $((wy + 330)) "$two")"; sleep 2; shot "$kind-file"; in_box
  fill; echo "a link on the box: $(drag_on $((wx + 300)) $((wy + 62)) "http://127.0.0.1:9/a/link")"; in_box
  clear_
  grep -v "^$" "$state/window.log" | sed 's/token=[A-Za-z0-9_-]*/token=…/g' | tail -5
}
for kind_ in old new; do
  echo "=== typed and dropped, $kind_"
  use $kind_
  echo '{"width":900,"height":660}' > "$state/window-size.json" 2>/dev/null || { mkdir -p "$state"; echo '{"width":900,"height":660}' > "$state/window-size.json"; }
  open_; where; typed; drops
  [ $kind_ = old ] && { quit_; "$app" stop > /dev/null; sleep 1; }
done

echo "=== a file on a terminal"
clear_; echo "a picture on the message box: $(drag_on $((wx + 300)) $((wy + 62)) "$out/My files/picture.png")"; sleep 1; shot 3-picture
api POST /app/terminals '{"command":["/bin/bash","--norc","-i"],"dir":"/tmp","title":"drop"}'
keys j "using command down" 3
type_ "echo --flag \"two words\" it\\'s"; enter
type_ "printf '<%s>\\n' "; shot 4-typed
# From Finder, with its own window in front.
osascript > /dev/null 2>&1 <<SCRIPT
tell application "Finder"
  activate
  open (POSIX file "$out/My files" as alias)
  delay 1
  set bounds of Finder window 1 to {0, 40, 380, 380}
  set current view of Finder window 1 to icon view
  select items of (POSIX file "$out/My files" as alias)
end tell
SCRIPT
sleep 1.5
osa -e 'tell application "System Events" to tell process "Forge" to set size of window 1 to {640, 600}' -e 'tell application "System Events" to tell process "Forge" to set position of window 1 to {384, 60}'
corner
place=$(osascript 2>&1 <<'SCRIPT'
tell application "System Events" to tell process "Finder"
  repeat with part in (get entire contents of window 1)
    try
      set said to (role of part) & " " & (name of part) & " " & (value of part)
      if said contains "perch" then
        set {x, y} to position of part
        set {w, h} to size of part
        if w > 4 and h > 4 then return ((x + w / 2) as integer as text) & " " & ((y + h / 2) as integer as text) & " " & said
      end if
    end try
  end repeat
end tell
return "nowhere"
SCRIPT
)
echo "in Finder at: $place; Forge at $wx $wy $ww $wh"
read -r fx fy rest <<< "$place"
to_x=$((wx + ww / 3)) to_y=$((wy + wh - 90))
if [ "$fx" != nowhere ]; then
  "$hand" drag "$fx" "$fy" $to_x $to_y 3000 & sleep 2.8; shot 5-over; wait $!; sleep 1.5
  echo "in front after it: $(front)"; shot 6-dropped
  type_ "> $out/paths"; enter
  echo "what the shell made of it:"; cat "$out/paths"; shot 7-ran
fi
echo "--- from the small program"
rm -f "$out/paths"; corner; "$hand" press $to_x $to_y
type_ "printf '<%s>\\n' "
drag_on $to_x $to_y "$one" "$two"
type_ "> $out/paths"; enter
echo "what the shell made of it:"; cat "$out/paths"
grep -v "^$" "$state/window.log" | sed 's/token=[A-Za-z0-9_-]*/token=…/g' | tail -5
"$app" stop > /dev/null 2>&1
exit 0
