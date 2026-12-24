#!/usr/bin/env bash
# The CI's try of the app's own window (dash.yml), on Linux, macOS and Windows: builds the window beside
# dash/bin/forge-dash, opens the app through `forge dash open` with the window's smoke run on
# (FORGE_DASH_WINDOW_SMOKE: it checks the page's title bar, looks for a word in the page, maximises,
# restores and minimises through the page's buttons, on macOS also its name, its menu bar and its
# place in the Dock, writes what it found and closes), takes a screenshot while it is up, and fails
# unless every check passed. On macOS it does so once more from the Dock, on Windows as a button that
# is pinned to the taskbar does, and on Linux by the entry that the window wrote for the desktop, with
# nothing of the app running. Everything it makes goes in OUT: the reports, the window's log, the
# screenshot, and the app's state.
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
# the workbench, which the menu bar is for, and not the steps of a first launch
mkdir -p "$XDG_CONFIG_HOME/forge/dash" && echo '{"setup.done":true}' > "$XDG_CONFIG_HOME/forge/dash/prefs.json"
# no Chrome to fall back to: a window that does not open fails here rather than open Chrome
export FORGE_DASH_CHROME=$out/no-chrome FORGE_DASH_BROWSER=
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

reports=("$out/smoke.json")
if [ "$os" = darwin ]; then
  # The bundle that the window went on from has its icon in the Dock, and starts the app by itself.
  bundle=$XDG_STATE_HOME/forge/dash/Forge.app
  ended() { ! pgrep -qf "$bundle/Contents/MacOS/"; }
  until_well ended
  open --env "FORGE_DASH_WINDOW_SMOKE=$out/dock.json" "$bundle"
  until_well [ -s "$out/dock.json" ]
  "$app" stop >/dev/null 2>&1
  reports+=("$out/dock.json")
else
  # So does the command that a taskbar has for a pinned button, and the one of the entry of a Linux desktop, which GNOME's
  # own library reads and starts here. Both come with none of a terminal's settings. The window before stays for some seconds
  # after its report, and as long as it is there the app would come up in it.
  ended() { [ ! -e "$XDG_STATE_HOME/forge/dash/window.json" ]; }
  until_well ended
  bare=(env -u XDG_STATE_HOME -u XDG_CONFIG_HOME -u XDG_DATA_HOME -u XDG_CACHE_HOME -u FORGE_DASH_FORGE FORGE_DASH_WINDOW_SMOKE="$out/icon.json")
  if [ "$os" = windows ]; then
    "${bare[@]}" node -e 'require("child_process").execSync(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).taskbar.opens, { stdio: "inherit" })' "$out/smoke.json"
  else
    "${bare[@]}" gio launch "$XDG_DATA_HOME/applications/io.github.giamme.forge.desktop"
  fi
  until_well [ -s "$out/icon.json" ]
  "$app" stop >/dev/null 2>&1
  reports+=("$out/icon.json")
fi

# check REPORT: prints what a smoke run found, and does well when that is all it should be
check() {
  echo "--- the smoke run's report, $(basename "$1")"
  cat "$1" 2>/dev/null || { echo "none: the window did not open"; return 1; }
  echo
  node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
const checks = ["page", "popovers", "search", "maximise", "restore"].concat(r.os === "darwin" ? [] : ["minimise"])
const failed = checks.filter((c) => r[c] !== true)
if (!/^#[0-9a-f]{6}$/.test(r.ground)) failed.push("ground")
if (r.os === "darwin") {
  const mac = r.mac || {}
  // The page leaves its first 80 by 30 pixels to the buttons of a Mac (--corner), and what stands beside them wants some air.
  // They reach 72 across and 27 down on macOS 26, and 66 across on the systems before it.
  if (!(mac.corner && mac.corner.right > 20 && mac.corner.right <= 72 && mac.corner.bottom <= 28)) failed.push("corner " + JSON.stringify(mac.corner))
  if (mac.name !== "Forge") failed.push("name " + JSON.stringify(mac.name))
  if (String(mac.menus) !== "Forge,File,Edit,View,Go,Window,Help") failed.push("menus " + JSON.stringify(mac.menus))
  failed.push(...["picked", "closed", "back"].filter((c) => mac[c] !== true))
}
if (r.os === "windows") {
  const { name, icon, opens, id } = r.taskbar || {}
  if (name !== "Forge" || id !== "Giamme.Forge" || !/window\.exe,-3$/.test(icon) || !/ --start$/.test(opens)) failed.push("taskbar " + JSON.stringify(r.taskbar))
}
if (r.error || failed.length) { console.error("failed:", failed.join(", "), r.error || ""); process.exit(1) }
console.log("the window opened, its title bar works and it has the colour of the page:", checks.join(", "), r.ground)
' "$1"
}

echo "--- the window's log"
cat "$log" 2>/dev/null
failed=0
for report in "${reports[@]}"; do check "$report" || failed=1; done
exit $failed
