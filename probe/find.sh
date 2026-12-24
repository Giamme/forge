#!/bin/bash
# find.sh: the search within the page and the side buttons of a mouse in the app's own window on a Mac, with a picture of
# each step.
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


say "the window"
"$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
wait_for 60 '[ -n "$(window)" ]'; sleep 7
pid=$(window | awk '{print $1}'); read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"
events "tell (first process whose unix id is $pid) to set frontmost to true"; sleep 1
for one in design github ci; do ask allow "built-in:$one"; done; sleep 1
menu() { osa "tell application \"System Events\" to tell process \"Forge\" to click menu item \"$2\" of menu \"$1\" of menu bar 1"; sleep "${3:-1}"; }
grey() { osa "tell application \"System Events\" to tell process \"Forge\" to get enabled of menu items of menu \"$1\" of menu bar 1"; }
goto() { key k 'command down' 1; type "$1"; sleep 1.4; code 36 "${2:-3}"; }

say "a project's page: Cmd F, words, on to the next"
goto payments-api 4; shot project
key f 'command down' 1; shot bar
type pay; sleep 1; shot pay
key g 'command down' 0.7; key g 'command down' 0.7; shot pay-next
menu Edit 'Find Next'; shot pay-menu; grey Edit
key a 'command down' 0.4; type 'token model'; sleep 1; shot cut
code 53 1; shot closed

say "the side buttons"
goto catalog-service 4; shot second
"$out/press" side3 "$(at "$x + $w / 2")" "$(at "$y + $h / 2")"; sleep 2; shot back
"$out/press" side4 "$(at "$x + $w / 2")" "$(at "$y + $h / 2")"; sleep 2; shot forward

say "keys, tabs and cards: the Library, dark"
osa 'tell application "System Events" to tell appearance preferences to set dark mode to true'; sleep 2
goto Marketplace 5; key f 'command down' 1; type in; sleep 1; key g 'command down' 0.7; shot library; code 53 0.6

say "an extension's page"
goto GitHub 9; "$out/press" press "$(at "$x + $w / 2")" "$(at "$y + $h - 60")"; sleep 1.5
key f 'command down' 1.4; type re; sleep 1.4; key g 'command down' 1; shot github; key g 'command down' 1; key g 'command down' 1; shot github-next; code 53 0.6
"$out/press" side3 "$(at "$x + $w / 2")" "$(at "$y + $h / 2")"; sleep 2.5; shot github-back

say "Design has a search of its own"
goto Design 9; "$out/press" press "$(at "$x + $w / 2")" "$(at "$y + $h - 90")"; sleep 1; key f 'command down' 2; shot design; code 53 0.6
key q 'command down' 3; wait_for 40 '[ -z "$(window)" ]'; "$app" stop > /dev/null 2>&1

say "what the window said"
sed 's/token=[A-Za-z0-9_-]*/token=…/' "$state/window.log" | sort | uniq -c | sort -rn | head -30
echo "over"
