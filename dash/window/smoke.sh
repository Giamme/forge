#!/usr/bin/env bash
# The CI's try of the app's own window (dash.yml), on Linux, macOS and Windows: builds the window beside
# dash/bin/forge-dash, opens the app through `forge dash open` with the window's smoke run on
# (FORGE_DASH_WINDOW_SMOKE: it checks the page's title bar, maximises, restores and minimises through
# the page's buttons, on macOS also its name, its menu bar and its place in the Dock, writes what it
# found and closes), takes a screenshot while it is up, and fails unless every check passed. Everything it makes goes in OUT: the report, the window's log, the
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

(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags "$tags" -ldflags "$ldflags" -o "$root/dash/bin/forge-dash-window$exe" .) || exit 1

export XDG_STATE_HOME=$out/state XDG_CONFIG_HOME=$out/config XDG_DATA_HOME=$out/data XDG_CACHE_HOME=$out/cache
export FORGE_DASH_FORGE=$root FORGE_DASH_WINDOW_SMOKE=$out/smoke.json
# the workbench, which the menu bar is for, and not the steps of a first launch
mkdir -p "$XDG_CONFIG_HOME/forge/dash" && echo '{"setup.done":true}' > "$XDG_CONFIG_HOME/forge/dash/prefs.json"
# no Chrome to fall back to: a window that does not open fails here rather than open Chrome
export FORGE_DASH_CHROME=$out/no-chrome FORGE_DASH_BROWSER=
app=$root/dash/bin/forge-dash$exe
log=$XDG_STATE_HOME/forge/dash/window.log

"$app" open 2>&1 | sed 's/token=[A-Za-z0-9_-]*/token=…/'
for _ in $(seq 120); do
  [ -s "$out/smoke.json" ] && break
  sleep 0.5
done
sleep 1 # the window comes back to the front for its last seconds
case "$os" in
  linux) import -window root "$out/window.png" ;;
  darwin) screencapture -x "$out/window.png" ;;
  windows) powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
\$b = [System.Windows.Forms.SystemInformation]::VirtualScreen; \$i = New-Object System.Drawing.Bitmap \$b.Width, \$b.Height; \
[System.Drawing.Graphics]::FromImage(\$i).CopyFromScreen(\$b.Left, \$b.Top, 0, 0, \$i.Size); \$i.Save('$out/window.png')" ;;
esac || echo "no screenshot"
"$app" stop >/dev/null 2>&1

echo "--- the window's log"
cat "$log" 2>/dev/null
echo "--- the smoke run's report"
cat "$out/smoke.json" 2>/dev/null || { echo "none: the window did not open"; exit 1; }
echo
node -e '
const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))
const checks = ["page", "maximise", "restore"].concat(r.os === "darwin" ? [] : ["minimise"])
const failed = checks.filter((c) => r[c] !== true)
if (!/^#[0-9a-f]{6}$/.test(r.ground)) failed.push("ground")
if (r.os === "darwin") {
  const mac = r.mac || {}
  // The page leaves its first 80 by 30 pixels to the buttons of a Mac (--corner), and what stands beside them wants some air.
  if (!(mac.corner && mac.corner.right > 20 && mac.corner.right <= 72 && mac.corner.bottom <= 28)) failed.push("corner " + JSON.stringify(mac.corner))
  if (mac.name !== "Forge") failed.push("name " + JSON.stringify(mac.name))
  if (String(mac.menus) !== "Forge,File,Edit,View,Go,Window,Help") failed.push("menus " + JSON.stringify(mac.menus))
  failed.push(...["picked", "closed", "back"].filter((c) => mac[c] !== true))
}
if (r.error || failed.length) { console.error("failed:", failed.join(", "), r.error || ""); process.exit(1) }
console.log("the window opened, its title bar works and it has the colour of the page:", checks.join(", "), r.ground)
' "$out/smoke.json"
