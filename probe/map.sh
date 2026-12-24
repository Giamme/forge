#!/bin/bash
# map.sh: a run's 3D map and the cloud of all runs in the app's own window on a Mac, and in Safari, which has the same engine
# and can be asked what its graphics say.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe lab=$HOME/lab
mkdir -p "$out/bin" "$lab"
sw_vers | tail -2; go version; system_profiler SPDisplaysDataType | sed "s/^/  /" | head -20
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c"
swiftc -suppress-warnings -o "$out/windows" "$here/windows.swift"
(cd dash && go build -o "$out/bin/gh" ./web/e2e/fakegh && go build -o "$out/bin/claude" ./web/e2e/fakeharness && cp "$out/bin/claude" "$out/bin/codex")
export FORGE_DASH_FORGE=$root FORGE_RUN_REGISTRY=on FORGE_DASH_CHROME=$out/no-chrome PATH=$out/bin:$PATH
export XDG_CONFIG_HOME=$lab/config XDG_STATE_HOME=$lab/state XDG_DATA_HOME=$lab/data XDG_CACHE_HOME=$lab/cache
python3 "$here/rich.py" "$lab" 2>&1 | tail -3
app=$root/dash/bin/forge-dash state=$XDG_STATE_HOME/forge/dash
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
say() { echo; echo "=== $(date +%H:%M:%S) $*"; }
osa() { limit 20 osascript -e "$1" 2>&1 | sed 's/^/    /'; }
events() { osa "tell application \"System Events\" to $1"; }
key() { events "keystroke \"$1\" using {$2}"; sleep "${3:-1.2}"; }
code() { events "key code $1"; sleep "${2:-0.6}"; }
type() { events "keystroke \"$1\""; sleep 0.6; }
window() { pgrep -f 'Forge.app/Contents/MacOS/Forge' | tr '\n' ' '; }
ask() { python3 "$here/api.py" "$state" "$@"; }
at() { python3 -I -c "print(int($1))"; }
wait_for() { for _ in $(seq "$1"); do eval "$2" && return 0; sleep 0.5; done; echo "  waited in vain for: $2"; return 1; }
shot() { # shot NAME: the app's window
  limit 15 screencapture -x -R"$x,$y,$w,$h" "$out/$1.png"
  sips -s format jpeg -s formatOptions 80 "$out/$1.png" --out "$out/$1.jpg" > /dev/null 2>&1
  echo "  picture $1"
  base64 -i "$out/$1.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$1:/"; echo
}


say "the window"
"$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
wait_for 60 '[ -n "$(window)" ]'; sleep 7
pid=$(window | awk '{print $1}'); read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"
events "tell (first process whose unix id is $pid) to set frontmost to true"; sleep 1
ask allow built-in:ci; sleep 1
menu() { osa "tell application \"System Events\" to tell process \"Forge\" to click menu item \"$2\" of menu \"$1\" of menu bar 1"; sleep "${3:-1}"; }
grey() { osa "tell application \"System Events\" to tell process \"Forge\" to get enabled of menu items of menu \"$1\" of menu bar 1"; }
goto() { key k 'command down' 1; type "$1"; sleep 1.4; code 36 "${2:-3}"; }

say "a run's map"
goto 'add auth' 4; "$out/press" press "$(at "$x + 126")" "$(at "$y + 145")"; sleep 5; shot map-5; sleep 13; shot map-20; sleep 23; shot map-45
"$out/press" press "$(at "$x + 218")" "$(at "$y + 181")"; sleep 3; shot map-flat

say "the cloud of all runs"
goto 'All runs' 4; "$out/press" press "$(at "$x + 128")" "$(at "$y + 52")"; sleep 5; shot cloud-5; sleep 15; shot cloud-20
key w 'command down' 2

say "the same in Safari"
"$app" open --no-browser 2>/dev/null | grep -o 'http://127[^ ]*token=[^ ]*' | head -1 > "$out/link"
sudo safaridriver --enable
limit 240 node "$here/gl.mjs" "$out/link" "$out" "$(ask run 'add auth')"
for one in "$out"/safari-*.png; do
  name=$(basename "$one" .png); sips -Z 1180 -s format jpeg -s formatOptions 80 "$one" --out "$out/$name.jpg" > /dev/null 2>&1
  base64 -i "$out/$name.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$name:/"; echo
done
"$app" stop > /dev/null 2>&1

say "what the window said"
sed 's/token=[A-Za-z0-9_-]*/token=…/' "$state/window.log" | sort | uniq -c | sort -rn | head -30
echo "over"
