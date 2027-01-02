#!/usr/bin/env bash
# The CI's try of the app's own window (dash.yml), on Linux, macOS and Windows: builds the window beside
# dash/bin/forge-dash, opens the app through `forge dash open` with the window's smoke run on
# (FORGE_DASH_WINDOW_SMOKE: it checks the page's title bar, looks for a word in the page, maximises,
# restores and minimises through the page's buttons, on macOS also its name, its menu bar and its
# place in the Dock, writes what it found and closes), takes a screenshot while it is up, and fails
# unless every check passed. Then `forge dash icon` puts the app among the computer's programs, and it
# does so once more by its icon there, with nothing of the app running; on Linux as on a computer with an
# Nvidia card. There it then takes the pointer, as a person does, and drags the window by its header and by
# its edges, then within a page, and a file from one window to another. Everything it makes goes in OUT: the
# reports, the window's log, the screenshot, and the app's state. (On Windows the icon goes into the real
# Start menu, and out again.)
#
#   dash/window/smoke.sh OUT        (from the checkout's root; Linux: under a display)
set -u
out=${1:?usage: smoke.sh OUT}
root=$(pwd)
mkdir -p "$out"
if command -v cygpath >/dev/null; then out=$(cygpath -m "$out"); root=$(cygpath -m "$root"); fi
os=$(go env GOOS)
exe=''
tags='purego production'
ldflags='-s -w'
if [ "$os" = windows ]; then exe=.exe; tags=production; ldflags='-s -w -H windowsgui'; fi
if [ "$os" = darwin ]; then ldflags='-s -w -macsdk=26.6.0'; fi # MAC_SDK in dash/Makefile says why

(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags "$tags" -ldflags "$ldflags" -o "$root/dash/bin/forge-dash-window$exe" .) || exit 1

export XDG_STATE_HOME=$out/state XDG_CONFIG_HOME=$out/config XDG_DATA_HOME=$out/data XDG_CACHE_HOME=$out/cache
export FORGE_DASH_FORGE=$root FORGE_DASH_WINDOW_SMOKE=$out/smoke.json
# the workbench, which the menu bar is for, and not the steps of a first launch, nor what the first close says
mkdir -p "$XDG_CONFIG_HOME/forge/dash" && echo '{"setup.done":true,"app.close-noticed":true}' > "$XDG_CONFIG_HOME/forge/dash/prefs.json"
# no Chrome to fall back to: a window that does not open fails here rather than open Chrome
export FORGE_DASH_CHROME=$out/no-chrome FORGE_DASH_BROWSER=
export FORGE_DASH_APPLICATIONS=$out/Applications # a Mac's programs, for this
app=$root/dash/bin/forge-dash$exe
log=$XDG_STATE_HOME/forge/dash/window.log

# until_well COMMAND…: waits for a minute at most until it does well
until_well() {
  for _ in $(seq 120); do
    "$@" && return
    sleep 0.5
  done
  return 1
}

"$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
until_well [ -s "$out/smoke.json" ]
sleep 1 # the window comes back to the front for its last seconds
case "$os" in
  linux) import -window root "$out/window.png" ;;
  darwin) screencapture -x "$out/window.png" ;;
  windows) powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
\$b = [System.Windows.Forms.SystemInformation]::VirtualScreen; \$i = New-Object System.Drawing.Bitmap \$b.Width, \$b.Height; \
[System.Drawing.Graphics]::FromImage(\$i).CopyFromScreen(\$b.Left, \$b.Top, 0, 0, \$i.Size); \$i.Save('$out/window.png')" ;;
esac || echo "no screenshot"
"$app" stop >/dev/null 2>&1

# The window before stays for some seconds after its report, and as long as it is there the app would come up in it. A Mac would
# only bring it forward, until its program is over.
if [ "$os" = darwin ]; then
  ended() { ! pgrep -qf "$out/.*/Forge.app/Contents/MacOS/"; }
else
  ended() { [ ! -e "$XDG_STATE_HOME/forge/dash/window.json" ]; }
fi
until_well ended

# The icon is pressed as a person does it: what it opens gets none of a terminal's settings. On Linux it has the one that Wails
# makes where it sees an Nvidia card, and the window has to have the card draw all the same (card_linux.go).
icon=$("$app" icon --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).at')
bare=(env -u XDG_STATE_HOME -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_CACHE_HOME -u FORGE_DASH_FORGE FORGE_DASH_WINDOW_SMOKE="$out/icon.json")
case "$os" in
  linux) "${bare[@]}" WEBKIT_DISABLE_DMABUF_RENDERER=1 gio launch "$icon" ;; # GNOME's own library reads the entry and starts it
  darwin) open --env "FORGE_DASH_WINDOW_SMOKE=$out/icon.json" "$icon" ;;
  windows) "${bare[@]}" powershell -NoProfile -Command "Start-Process '$icon'" ;;
esac
until_well [ -s "$out/icon.json" ]
"$app" stop >/dev/null 2>&1
"$app" icon --remove
reports=("$out/smoke.json" "$out/icon.json")

# check REPORT: prints what a smoke run found, and does well when that is all it should be
check() {
  echo "--- the smoke run's report, $(basename "$1")"
  cat "$1" 2>/dev/null || { echo "none: the window did not open"; return 1; }
  echo
  node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
const checks = ["page", "popovers", "search", "size", "maximise", "restore"].concat(r.os === "darwin" ? [] : ["minimise"], r.os === "linux" ? [] : ["trims"])
const failed = checks.filter((c) => r[c] !== true)
if (!/^#[0-9a-f]{6}$/.test(r.ground)) failed.push("ground")
if (r.os === "darwin") {
  const mac = r.mac || {}
  // The page leaves its first 80 by 30 pixels to the buttons of a Mac (--corner), and what stands beside them wants some air.
  // They reach 72 across and 27 down on macOS 26, and 66 across on the systems before it.
  if (!(mac.corner && mac.corner.right > 20 && mac.corner.right <= 72 && mac.corner.bottom <= 28)) failed.push("corner " + JSON.stringify(mac.corner))
  if (mac.name !== "Forge") failed.push("name " + JSON.stringify(mac.name))
  if (String(mac.menus) !== "Forge,File,Edit,View,Go,Window,Help") failed.push("menus " + JSON.stringify(mac.menus))
  failed.push(...["known", "picked", "closed", "back"].filter((c) => mac[c] !== true))
}
if (r.os === "windows") {
  const { name, icon, opens, id } = r.taskbar || {}
  if (name !== "Forge" || id !== "Giamme.Forge" || !/window\.exe,-3$/.test(icon) || !/ --start$/.test(opens)) failed.push("taskbar " + JSON.stringify(r.taskbar))
}
if (r.error || failed.length) { console.error("failed:", failed.join(", "), r.error || ""); process.exit(1) }
console.log("the window opened, its title bar works and it has the colour of the page:", checks.join(", "), r.ground)
' "$1"
}

# find_window looks for the window on the screen: id, and with look also X, Y, WIDTH and HEIGHT.
find_window() {
  id=$(xdotool search --onlyvisible --name '^Forge$' | tail -1)
  [ -n "$id" ] || { echo "no window"; return 1; }
  look
}
look() { eval "$(xdotool getwindowgeometry --shell "$id")"; }

# drag X Y BY_X BY_Y: presses at X, Y, goes on by BY_X, BY_Y and lets go
drag() {
  local x=$1 y=$2 by_x=$3 by_y=$4 step
  xdotool mousemove "$x" "$y" sleep 0.3 mousedown 1 sleep 0.1
  for step in 1 2 3 4 5; do xdotool mousemove $((x + by_x * step / 5)) $((y + by_y * step / 5)) sleep 0.05; done
  # One more small move, for a machine that is slow to take the drag on.
  xdotool sleep 0.4 mousemove_relative 1 1 mousemove $((x + by_x)) $((y + by_y)) sleep 0.4 mouseup 1 sleep 0.4
}

# by_hand: opens the app as a person has it, and pulls at its window with the pointer. Twice at the header, for the desktop
# keeps the end of a drag to itself, and the next one has to begin where it is pressed all the same. The page draws each menu
# itself, so the menu key brings no window of the system's (menukey_linux.go). Then it closes the window by its key, and presses
# the icon twice, as some do: there has to be one window, where it was. At last the process that draws the page is ended, and once
# the page is back the window closes by its key again.
by_hand() {
  local id left seen wrong=0
  # is WHAT TEST…: whether that is so
  is() { "${@:2}" && echo "$1" || { echo "failed: not $1"; wrong=1; }; }
  one_window() { [ "$(xdotool search --onlyvisible --name '^Forge$' | wc -l)" = 1 ]; }
  on_screen() { xdotool search --onlyvisible --name '' 2>/dev/null | wc -l; }
  # closes presses the key that closes the window, which the page draws, and looks whether it does
  closes() {
    xdotool mousemove $((X + WIDTH - 20)) $((Y + 20)) sleep 0.3 click 1 sleep 0.5
    ended
  }
  # pull WHAT X Y BY_X BY_Y WANTED: drags from X, Y by BY_X, BY_Y; WANTED is how far the window then moved, and grew
  pull() {
    local what=$1 wanted=$6 was=("$X" "$Y" "$WIDTH" "$HEIGHT") got
    drag "$2" "$3" "$4" "$5"
    look
    got="$((X - was[0])),$((Y - was[1])) $((WIDTH - was[2])),$((HEIGHT - was[3]))"
    [ "$got" = "$wanted" ] && echo "$what: $got" || { echo "failed: $what: moved and grew by $got, not by $wanted"; wrong=1; }
  }
  until_well ended
  env -u FORGE_DASH_WINDOW_SMOKE "$app" open >/dev/null 2>&1
  sleep 1
  find_window || return 1
  pull "dragged by its header" $((X + 300)) $((Y + 20)) 60 40 "60,40 0,0"
  pull "and again, from another place" $((X + 420)) $((Y + 16)) -90 -70 "-90,-70 0,0"
  pull "by its right edge" $((X + WIDTH - 2)) $((Y + HEIGHT / 2)) -80 0 "0,0 -80,0"
  pull "by its lower left corner" $((X + 1)) $((Y + HEIGHT - 2)) -40 -30 "-40,0 40,-30"
  seen=$(on_screen)
  xdotool key shift+F10 sleep 1
  is "without a menu of the system's at the menu key" [ "$(on_screen)" = "$seen" ]
  xdotool key Escape sleep 0.3
  left="$X,$Y $WIDTH,$HEIGHT"
  is "closed by its key" until_well closes
  "$app" stop >/dev/null 2>&1
  for _ in 1 2; do
    env -u FORGE_DASH_WINDOW_SMOKE "$root/dash/bin/forge-dash-window" --state "$XDG_STATE_HOME/forge/dash" --start >/dev/null 2>&1 &
    sleep 0.1
  done
  until_well one_window
  sleep 3
  is "one window for two presses on the icon" one_window
  find_window || return 1
  is "opened where it was closed, at $left" [ "$X,$Y $WIDTH,$HEIGHT" = "$left" ]
  kill -KILL $(pgrep -P "$(xdotool getwindowpid "$id")" -f WebKitWebProcess)
  is "there again after its page ended, and closed by its key" until_well closes
  "$app" stop >/dev/null 2>&1
  return $wrong
}

# drags: opens a page in the app's place that writes an address into each of its own drags (smoke-drags.mjs), that of a file and
# that of a web page, and drags both to its ground. Only the second may arrive (files_linux.go). Then it drags the file to a
# second window, for which it comes from elsewhere, and does it again: the page there has to get it, and the first one to hear
# that it did. Where that is not said, the picture of the file stays on the screen, and in the way of the next one.
drags() {
  local id from started=() wrong=0
  # page_in FOLDER LEFT: opens the page in a window of its own, which stands at LEFT, and looks at it
  page_in() {
    node "$root/dash/window/smoke-drags.mjs" "$1" & started+=($!)
    until_well [ -s "$1/link" ]
    env -u FORGE_DASH_WINDOW_SMOKE "$root/dash/bin/forge-dash-window" --state "$1" --ready-file "$1/ready" < "$1/link" 2>> "$log" & started+=($!)
    until_well [ -s "$1/ready" ]
    sleep 1
    id=$(xdotool search --all --onlyvisible --pid $! --name '^Forge$' | tail -1)
    xdotool windowsize "$id" 800 700 windowmove "$id" "$2" 100 sleep 0.5
    look
  }
  # brought WHAT FOLDER/FILE LINE…: whether the page wrote those lines
  brought() {
    local what=$1 file=$2 got
    shift 2
    got=$(cat "$out/$file")
    [ "$got" = "$(printf '%s\n' "$@")" ] && echo "$what" || { echo "failed: $what: $file has: ${got:-nothing}"; wrong=1; }
  }
  page_in "$out/drags" 40
  drag $((X + 200)) $((Y + 50)) 0 300
  drag $((X + 200)) $((Y + 150)) 0 200
  brought "within a page the address of a web page arrived, and that of a file did not" drags/dropped https://example.org/
  from=("$X" "$Y")
  : > "$out/drags/ended"
  page_in "$out/drags-2" 1000
  for _ in 1 2; do drag $((from[0] + 200)) $((from[1] + 50)) $((X - from[0])) $((Y - from[1] + 300)); done
  brought "in another window the file arrived, each time" drags-2/dropped "dropped: https://example.org/" "dropped: https://example.org/"
  brought "and the page that it came from heard so" drags/ended copy copy
  kill "${started[@]}"
  return $wrong
}

failed=0
if [ "$os" = linux ]; then
  echo "--- by hand, how far the window moved, and grew"; by_hand || failed=1
  echo "--- what a page's drags bring"; drags || failed=1
  grep -q "the graphics card draws the page" "$log" || { echo "failed: the graphics card was left out, as on a computer with an Nvidia card"; failed=1; }
  ! grep "the graphics card does not draw" "$log" || { echo "failed: and it did not draw the page"; failed=1; }
fi
echo "--- the icon: $icon"
echo "--- the window's log"
cat "$log" 2>/dev/null
for report in "${reports[@]}"; do check "$report" || failed=1; done
exit $failed
