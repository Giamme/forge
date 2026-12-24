#!/bin/bash
# sdk.sh: the app's own window as it is when its program says that it was made with one or another SDK of macOS. For each a
# picture of some steps, what the page can do, and where the three buttons stand.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe lab=$HOME/lab
mkdir -p "$out/bin" "$lab"
sw_vers | tail -2; go version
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
said() { cat "$state/probe.txt" 2>/dev/null; rm -f "$state/probe.txt"; }

for sdk in ${SDKS:-12.0.0 26.2.0 26.6.0 15.5.0}; do
  n=${sdk%%.0*}; n=${n//./}
  say "SDK $sdk"
  (cd dash/window && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags "-s -w -macos=13.0.0 -macsdk=$sdk" -o ../bin/forge-dash-window .) || continue
  otool -l dash/bin/forge-dash-window | grep -A 5 LC_BUILD_VERSION | grep -E 'minos|sdk'
  "$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
  wait_for 60 '[ -n "$(window)" ]'; sleep 7
  pid=$(window | awk '{print $1}'); read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"
  events "tell (first process whose unix id is $pid) to set frontmost to true"; sleep 1
  shot "$n-home"; said
  "$out/press" press "$(at "$x + $w - 21")" "$(at "$y + 19")"; sleep 1.4; shot "$n-menu"; said; code 53
  key f 'command down' 1; type 'run'; sleep 0.8; shot "$n-find"; said; code 53
  ask allow built-in:design; sleep 1.5
  key k 'command down' 1; type 'Design'; sleep 1.5; code 36 7; shot "$n-design"; said
  "$out/press" press "$(at "$x + 283")" "$(at "$y + 340")"; sleep 1.5; type 'Sign in'; code 36 5; shot "$n-board"; said
  "$out/press" move "$(at "$x + 283")" "$(at "$y + $h - 52")"; sleep 1.2; "$out/press" move "$(at "$x + 285")" "$(at "$y + $h - 53")"; sleep 1.5; shot "$n-tip"; said
  key q 'command down' 3; wait_for 40 '[ -z "$(window)" ]'; "$app" stop > /dev/null 2>&1
  rm -f "$out/smoke.json"
  FORGE_DASH_WINDOW_SMOKE=$out/smoke.json "$app" open > /dev/null 2>&1
  wait_for 120 '[ -s "$out/smoke.json" ]'; tr -d '\n' < "$out/smoke.json"; echo
  sleep 3; "$app" stop > /dev/null 2>&1; wait_for 40 '[ -z "$(window)" ]'
done
say "what the window said"
sed 's/token=[A-Za-z0-9_-]*/token=…/' "$state/window.log" | sort | uniq -c | sort -rn | head -30
echo "over"
