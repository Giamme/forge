#!/bin/bash
# probe.sh: uses the app in its own window on a Mac as a person would, and takes a picture of each step. The pictures go into the
# job's log (P:name:base64), as artifacts cannot be fetched from where they are looked at.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe
mkdir -p "$out/bin"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c"
swiftc -suppress-warnings -o "$out/windows" "$here/windows.swift"
(cd dash && go build -o "$out/bin/gh" ./web/e2e/fakegh && go build -o "$out/bin/claude" ./web/e2e/fakeharness && cp "$out/bin/claude" "$out/bin/codex")

export FORGE_DASH_FORGE=$root FORGE_RUN_REGISTRY=on FORGE_DASH_CHROME=$out/no-chrome PATH=$out/bin:$PATH
python3 ui/tools/demo_runs.py "$out/runs" --runs 8 > "$out/runs.txt"
mkdir -p ~/.config/forge/runs ~/.config/forge/dash
cp "$out/runs.txt" ~/.config/forge/runs/probe.txt
echo '{"harnesses.checks":"off","setup.done":true}' > ~/.config/forge/dash/prefs.json
app=$root/dash/bin/forge-dash state=$HOME/.local/state/forge/dash
mac=$state/Forge.app

limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
say() { echo; echo "=== $(date +%H:%M:%S) $*"; }
osa() { limit 20 osascript -e "$1" 2>&1 | sed 's/^/    /'; }
events() { osa "tell application \"System Events\" to $1"; }
forge() { events "tell (first process whose unix id is ${pid:-0}) to $1"; }
dock() { events "tell process \"Dock\" to $1"; }
key() { events "keystroke \"$1\" using {$2}"; sleep "${3:-1.2}"; }
code() { events "key code $1"; sleep "${2:-0.6}"; }
type() { events "keystroke \"$1\""; sleep 0.6; }
window() { pgrep -f 'Forge.app/Contents/MacOS/Forge' | tr '\n' ' '; }
server() { pgrep -f 'forge-dash serve' | tr '\n' ' '; }
who() { pid=$(window | awk '{print $1}'); echo "  window: ${pid:-none} (all: $(window)), server: $(server)"; }
shot() { # shot NAME [x,y,w,h]
  if [ -n "${2:-}" ]; then limit 15 screencapture -x -R"$2" "$out/$1.png"; else limit 15 screencapture -x "$out/$1.png"; fi
  sips -s format jpeg -s formatOptions 72 "$out/$1.png" --out "$out/$1.jpg" > /dev/null 2>&1
  echo "  picture $1: $(sips -g pixelWidth -g pixelHeight "$out/$1.jpg" 2>/dev/null | awk '/pixel/ {printf "%s ", $2}')"
  base64 -i "$out/$1.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$1:/"; echo
}
hide_token() { sed 's/token=[A-Za-z0-9_-]*/token=…/'; }
wait_for() { for _ in $(seq "$1"); do eval "$2" && return 0; sleep 0.5; done; echo "  waited in vain for: $2"; return 1; }

say "open, as from a terminal"
time "$app" open 2>&1 | hide_token
sleep 4; who
ls -la "$mac/Contents/MacOS"
ps -o pid=,comm= -p "$pid"
lsappinfo list | grep -A14 -i 'forge' | head -30
forge 'get {name, displayed name, bundle identifier, frontmost}'
forge 'get name of every menu bar item of menu bar 1'
shot open
forge 'set frontmost to true'
osa 'tell application "Finder" to get bounds of window of desktop'

say "the menus"
for menu in Forge File Edit View Go Window Help; do
  forge "get name of every menu item of menu 1 of menu bar item \"$menu\" of menu bar 1"
  forge "get enabled of every menu item of menu 1 of menu bar item \"$menu\" of menu bar 1"
  forge "click menu bar item \"$menu\" of menu bar 1"
  sleep 0.6; shot "menu-$menu" 0,0,800,520
  code 53
done

say "the keys"
key , 'command down' 1.5; shot settings
key n 'command down' 1.5; shot new-run
key 1 'command down' 1.5
key t 'command down' 3; type 'sleep 1000'; code 36 1.5; shot terminal
key q 'command down' 2; shot quit-asks; who
code 53 1
key w 'command down' 1.5; shot close-terminal; code 53 1

say "an extension's page, which has an address of its own"
key k 'command down' 1; type 'Design'; sleep 1; shot palette; code 36 7; shot design

say "the window closed"
key w 'command down, shift down' 2; who
dock 'get value of attribute "AXStatusLabel" of UI element "Forge" of list 1'
dock 'get {position, size} of list 1'
shot closed
dock 'perform action "AXShowMenu" of UI element "Forge" of list 1'; sleep 1; shot dock-menu; code 53
forge 'get enabled of every menu item of menu 1 of menu bar item "File" of menu bar 1'
say "back by its icon"
dock 'click UI element "Forge" of list 1'; sleep 2; who; forge 'get frontmost'; shot back
say "closed, and back by the system's open"
key w 'command down, shift down' 2; limit 20 open "$mac"; echo "  open: $?"; sleep 2; who; shot back-open 0,0,800,520
say "closed, and back by an item of the menu"
key w 'command down, shift down' 2
forge 'click menu item "Settings…" of menu 1 of menu bar item "Forge" of menu bar 1'; sleep 2; shot back-settings

say "the box about it"
forge 'click menu item "About Forge" of menu 1 of menu bar item "Forge" of menu bar 1'; sleep 1.5; shot about
key w 'command down' 1; forge 'get name of every window'; who

say "full screen, and closed there"
key f 'command down, control down' 4; shot full-screen
forge 'get name of every menu item of menu 1 of menu bar item "View" of menu bar 1'
key w 'command down, shift down' 4; who; shot full-screen-closed
limit 20 open "$mac"; sleep 3; who; shot full-screen-back

say "the app stops, and starts again by the key in its window"
"$app" stop --force 2>&1 | hide_token; sleep 7; shot stopped
read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"
"$out/press" press "$(python3 -I -c "print($x + $w / 2 - 169)")" "$(python3 -I -c "print($y + $h / 2 + 28)")"; sleep 5; who; shot started-again

say "Quit, with nothing at work"
key q 'command down' 4; who; "$app" status 2>&1 | hide_token; shot quit

say "a start from the Dock, without a terminal"
limit 20 open "$mac"; echo "  open: $?"
wait_for 90 '[ -n "$(server)" ]'; sleep 6; who; "$app" status 2>&1 | hide_token; shot from-dock
forge 'get {name, displayed name, bundle identifier, frontmost}'
key q 'command down' 4; who

say "a start that does not work"
kept=$mac/Contents/Resources/start.json
cp "$kept" "$out/start.json"; sed 's/^/  /' "$kept"
sed "s#$root/dash/bin/forge-dash#/nowhere/forge-dash#" "$out/start.json" > "$kept"
limit 20 open "$mac"; sleep 6; shot alert; code 36 1; who

say "with a copy of the program in place of the link"
cp "$out/start.json" "$kept"
rm "$mac/Contents/MacOS/Forge"; cp "$root/dash/bin/forge-dash-window" "$mac/Contents/MacOS/Forge"
limit 20 open "$mac"; wait_for 90 '[ -n "$(server)" ]'; sleep 5; who; forge 'get {name, displayed name, bundle identifier}'; shot copied
key q 'command down' 4; who

say "what the window said"
hide_token < "$state/window.log" | tail -40
say "what the system said of it"
limit 60 log show --style compact --last 12m --predicate 'process == "Forge" AND (messageType == error OR messageType == fault)' 2>/dev/null | cut -c1-260 | sort -k 4 | uniq -c -f 4 | sort -rn | head -40
exit 0
