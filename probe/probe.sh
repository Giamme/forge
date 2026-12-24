#!/bin/bash
# probe.sh: uses the app in its own window on a Mac as a person would, and takes a picture of each step. The pictures go into the
# job's log (P:name:base64), as artifacts cannot be fetched from where they are looked at. The second round.
set -u
root=$PWD here=$PWD/probe out=$RUNNER_TEMP/probe lab=$HOME/lab
mkdir -p "$out/bin" "$lab"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c"
swiftc -suppress-warnings -o "$out/windows" "$here/windows.swift"
(cd dash && go build -o "$out/bin/gh" ./web/e2e/fakegh && go build -o "$out/bin/claude" ./web/e2e/fakeharness && cp "$out/bin/claude" "$out/bin/codex")

export FORGE_DASH_FORGE=$root FORGE_RUN_REGISTRY=on FORGE_DASH_CHROME=$out/no-chrome PATH=$out/bin:$PATH
export XDG_CONFIG_HOME=$lab/config XDG_STATE_HOME=$lab/state XDG_DATA_HOME=$lab/data XDG_CACHE_HOME=$lab/cache
python3 "$here/rich.py" "$lab" 2>&1 | tail -3
app=$root/dash/bin/forge-dash state=$XDG_STATE_HOME/forge/dash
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
ask() { python3 "$here/api.py" "$state" "$@"; }
place() { read -r x y w h <<< "$("$out/windows" "$pid" | head -1)"; echo "  the window: $x $y $w $h"; }
at() { python3 -I -c "print(int($1))"; }
shot() { # shot NAME [x,y,w,h]
  if [ -n "${2:-}" ]; then limit 15 screencapture -x -R"$2" "$out/$1.png"; else limit 15 screencapture -x "$out/$1.png"; fi
  sips -s format jpeg -s formatOptions 72 "$out/$1.png" --out "$out/$1.jpg" > /dev/null 2>&1
  echo "  picture $1: $(sips -g pixelWidth -g pixelHeight "$out/$1.jpg" 2>/dev/null | awk '/pixel/ {printf "%s ", $2}')"
  base64 -i "$out/$1.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$1:/"; echo
}
hide_token() { sed 's/token=[A-Za-z0-9_-]*/token=…/'; }
wait_for() { for _ in $(seq "$1"); do eval "$2" && return 0; sleep 0.5; done; echo "  waited in vain for: $2"; return 1; }
gone() { wait_for 40 '[ -z "$(window)" ]'; }

say "open, as from a terminal"
"$app" open 2>&1 | hide_token
sleep 5; who; ls -la "$mac/Contents/MacOS"; place
cmp "$mac/Contents/MacOS/Forge" "$root/dash/bin/forge-dash-window" && echo "  the bundle has the program itself"
forge 'get {name, displayed name, bundle identifier, frontmost}'
forge 'set frontmost to true'
shot open
dock 'get value of attribute "AXStatusLabel" of UI element "Forge" of list 1'
dock 'get {position, size} of UI element "Forge" of list 1'

say "the menus"
for menu in Forge File Edit View Go Window; do
  forge "click menu bar item \"$menu\" of menu bar 1"
  sleep 0.6; shot "menu-$menu" 0,0,560,460
  code 53
done

say "a tip names the key of a Mac"
"$out/press" move "$(at "$x + $w - 54")" "$(at "$y + 19")"; sleep 1.5; shot tip "$(at "$x + $w - 420"),$(at "$y"),420,120"
"$out/press" move "$(at "$x + 18")" "$(at "$y + 77")"; sleep 1.5; shot tip-new "$(at "$x"),$(at "$y"),420,220"
"$out/press" move "$(at "$x + $w / 2")" "$(at "$y + $h - 8")"

say "one press is one press"
key j 'command down' 1.5; forge 'get name of every menu item of menu 1 of menu bar item "View" of menu bar 1'
key j 'command down' 1.5; forge 'get name of every menu item of menu 1 of menu bar item "View" of menu bar 1'
key t 'command down' 3; ask terminals
key t 'command down' 3; ask terminals
type 'sleep 1000'; code 36 1.5; ask terminals; shot two-terminals

say "Cmd W ends the terminal in front, then the drawer, then the window"
key w 'command down' 1.5; ask terminals; shot close-asks
code 53 1; ask terminals
events 'keystroke "c" using {control down}'; sleep 1.5; ask terminals
key w 'command down' 2; ask terminals; shot close-one
key w 'command down' 2; ask terminals; who; shot close-drawer
key w 'command down' 2; who; echo "  windows: $("$out/windows" "$pid" | wc -l)"
limit 20 open "$mac"; sleep 2; who; echo "  windows: $("$out/windows" "$pid" | wc -l)"

say "Quit with the window closed, and a command at work"
key t 'command down' 3; type 'sleep 1000'; code 36 1.5; ask terminals
key w 'command down, shift down' 2; echo "  windows: $("$out/windows" "$pid" | wc -l)"
key q 'command down' 3; who; echo "  windows: $("$out/windows" "$pid" | wc -l)"; shot quit-closed
code 53 1; ask end-all; ask terminals

say "behind another window"
echo 'Notes' > "$out/notes.txt"; open -e "$out/notes.txt"; sleep 5; shot behind; place
osa 'tell application "TextEdit" to close every window saving no'; sleep 0.5; osa 'tell application "TextEdit" to quit'; sleep 1
forge 'set frontmost to true'; sleep 1; shot in-front "$(at "$x"),$(at "$y"),$(at "$w"),160"

say "the search finds what is off, and its page"
key k 'command down' 1; type 'Design'; sleep 1.5; shot search-off; code 36 4; shot design-off
ask allow built-in:design; sleep 2
key k 'command down' 1; type 'Design'; sleep 1.5; shot search-on; code 36 9; shot design

say "dark, as the system is"
events 'tell appearance preferences to set dark mode to true'; sleep 4; shot dark
key 1 'command down' 3; shot dark-home
events 'tell appearance preferences to set dark mode to false'; sleep 3

say "Quit, and a start from the Dock without a terminal"
key q 'command down' 4; who; "$app" status 2>&1 | hide_token
limit 20 open "$mac"; echo "  open: $?"
wait_for 90 '[ -n "$(server)" ]'; sleep 6; who; "$app" status 2>&1 | hide_token; shot from-dock
forge 'get {name, displayed name, bundle identifier, frontmost}'

say "an update, then a start from the Dock"
key q 'command down' 4; gone; who
cp "$root/dash/bin/forge-dash-window" "$out/before"
(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -o ../bin/forge-dash-window .)
cmp "$mac/Contents/MacOS/Forge" "$root/dash/bin/forge-dash-window" | head -1
limit 20 open "$mac"; wait_for 90 '[ -n "$(server)" ]'; sleep 6; who
cmp "$mac/Contents/MacOS/Forge" "$root/dash/bin/forge-dash-window" && echo "  the bundle has the new program"
forge 'get {name, displayed name, bundle identifier, frontmost}'; shot updated
lsof -p "$pid" 2>/dev/null | awk '$4 == "txt" {print "  runs:", $NF, $7}' | grep -i forge
key q 'command down' 4; gone; who

say "a start that does not work"
kept=$mac/Contents/Resources/start.json
cp "$kept" "$out/start.json"
sed "s#$root/dash/bin/forge-dash\"#/nowhere/forge-dash\"#" "$out/start.json" > "$kept"; grep -o '"program":[^,]*' "$kept"
limit 20 open "$mac"; sleep 7; shot alert; code 36 2; who; cp "$out/start.json" "$kept"

say "what the window said"
hide_token < "$state/window.log" | tail -40
say "what the system said of it"
limit 60 log show --style compact --last 12m --predicate 'process == "Forge" AND (messageType == error OR messageType == fault)' 2>/dev/null | cut -c1-260 | sort -k 4 | uniq -c -f 4 | sort -rn | head -30
exit 0
