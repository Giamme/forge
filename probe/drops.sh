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

# drag_on X Y WHAT…: something from another program's window, let go of at X, Y of ours
drag_on() {
  local x=$1 y=$2; shift 2
  "$out/source" 10 60 "$@" > "$out/source.said" & source=$!
  sleep 1.2; "$hand" drag 70 100 "$x" "$y" 700; sleep 1.2
  kill $source; wait $source 2>/dev/null; echo "$(cat "$out/source.said"); in front: $(front)"
}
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


use new
mkdir -p "$state"; echo '{"width":640,"height":600,"place":{"x":384,"y":60,"screen":{"x":0,"y":0,"width":1024,"height":768}}}' > "$state/window-size.json"
open_; echo "opened at $(where)"
api POST /app/terminals '{"command":["/bin/bash","--norc","-i"],"dir":"/tmp","title":"drop"}'
keys j "using command down" 3
corner; to_x=$((wx + ww / 3)) to_y=$((wy + wh - 90))

right() { # NAME: whether the shell has the paths
  python3 - "$out/paths" "$@" <<'PY'
import sys, unicodedata
try: got = open(sys.argv[1]).read()
except OSError as e: got = str(e)
want = ''.join(f'<{one}>\n' for one in sys.argv[3:])
same = unicodedata.normalize('NFC', got) == unicodedata.normalize('NFC', want)
print(sys.argv[2], 'right' if same else 'WRONG: ' + got.replace('\n', ' '))
sys.exit(0 if same else 1)
PY
}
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

echo "in Finder at: $place"; read -r fx fy rest <<< "$place"
for n in 1 2 3 4 5; do
  rm -f "$out/paths"; "$hand" press $to_x $to_y; sleep 0.3; type_ "printf '<%s>\\n' "
  osascript -e 'tell application "Finder" to activate'; sleep 0.6
  "$hand" drag "$fx" "$fy" $to_x $to_y 900; sleep 1.5
  echo "in front: $(front)"; type_ "> $out/paths"; enter
  right "$n from Finder:" "$one" "$two" "$out/My files/picture.png" || shot "finder-$n"
  rm -f "$out/paths"; corner; "$hand" press $to_x $to_y
  type_ "printf '<%s>\\n' "
  said=$(drag_on $to_x $to_y "$one" "$two"); echo "$said"
  type_ "> $out/paths"; enter
  right "$n from the small program:" "$one" "$two" || { shot "small-$n"; sleep 1; right "$n a second later:" "$one" "$two"; keys c "using control down"; }
done
grep -v "^$" "$state/window.log" | sed 's/token=[A-Za-z0-9_-]*/token=…/g' | tail -5
"$app" stop > /dev/null 2>&1
exit 0
