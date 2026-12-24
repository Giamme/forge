#!/bin/bash
# ask.sh: opens Design in the app's own window on a Mac the way a person does, and lets the page say who shows the box in its corner.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe lab=$HOME/lab
mkdir -p "$out/bin" "$lab"
sw_vers | tail -2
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
shot() { # shot NAME: the app's window
  limit 15 screencapture -x -R"$x,$y,$w,$h" "$out/$1.png"
  sips -s format jpeg -s formatOptions 80 "$out/$1.png" --out "$out/$1.jpg" > /dev/null 2>&1
  echo "  picture $1 at $(date -u +%H:%M:%S)"
  base64 -i "$out/$1.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$1:/"; echo
}
say "open"
"$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
sleep 6; pid=$(window | awk '{print $1}'); read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"
events "tell (first process whose unix id is $pid) to set frontmost to true"; sleep 1
ask allow built-in:design; sleep 2
key k 'command down' 1; type 'Design'; sleep 1.5; code 36 4
for n in 1 2 3 4 5 6; do shot "a$n"; sleep 2.2; done
say "what the page said"
cat "$state/probe.txt"; rm -f "$state/probe.txt"
say "the same with the pointer over it, after another page"
key 1 'command down' 2 2>/dev/null
key k 'command down' 1; type 'Design'; sleep 1.5; code 36 8; shot b1; sleep 6; shot b2
cat "$state/probe.txt"
"$app" stop 2>&1 | tail -1
echo "over"
