#!/bin/bash
# Opens the app's own window, runs Model's steps in Chrome while it looks at the screen every few seconds, and opens the
# window again: how long does each take?
set -u
out=$RUNNER_TEMP/probe
mkdir -p "$out"
now() { python3 -c 'import time; print(time.time())'; }
since() { python3 -c 'import sys, time; print(round(time.time() - float(sys.argv[1]), 1))' "$1"; }
say() { printf '\n=== %s  %s\n' "$(date +%H:%M:%S)" "$*"; }
glance() { local s; s=$(now); screencapture -x "$out/look.png"; echo "a look at the screen: $(since "$s") s"; }
state() {
  say "$1"
  glance
  top -l 2 -s 1 -o cpu -n 8 -stats pid,command,cpu,time,mem | tail -9
  sysctl -n vm.swapusage vm.loadavg
  ioreg -r -d 1 -w 0 -c IOAccelerator | grep -oE '"(IOClass|Device Utilization %|Renderer Utilization %|In use system memory|recoveryCount|Alloc system memory)" ?= ?[^,}]*' | sort | uniq
}
window() {
  say "the window, $1"
  local s; s=$(now)
  dash/window/smoke.sh "$out/window-$1" 2>&1 | tail -12 | cut -c1-600
  echo "the window, $1: $(since "$s") s"
}

picture() { # NAME FILE: a picture as text, small
  sips -s format jpeg -s formatOptions 55 -Z 1100 "$2" --out "$out/small.jpg" >/dev/null 2>&1 && base64 -i "$out/small.jpg" | tr -d '\n' | fold -w 4000 | sed "s/^/IMG $1 /"
  echo
}

sysctl -n hw.ncpu hw.memsize; sw_vers | tail -2
clang -framework Cocoa -framework WebKit -Wno-everything -o "$out/look" probe/look.m && echo "look.m is built"
cat > "$out/card.mjs" <<'E'
import { createRequire } from 'node:module'
const { chromium } = createRequire(`${process.cwd()}/dash/web/package.json`)('playwright-core')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
console.log('Chrome', browser.version(), 'draws with', await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }))
await browser.close()
E
node "$out/card.mjs"

state "at first"
window first

say "Model's steps"
( while :; do echo "    $(date +%H:%M:%S) $(glance); $(top -l 1 -o cpu -n 4 -stats command,cpu,mem | tail -4 | tr -s ' ' | tr '\n' ';')"; sleep 4; done ) &
watch=$!
sed "s#@ROOT@#$GITHUB_WORKSPACE#g" probe/run-model.mjs > "$out/run-model.mjs"
AGAIN=1 node "$out/run-model.mjs" 2>&1 | cut -c1-300 | while IFS= read -r line; do echo "$(date +%H:%M:%S) $line"; done
kill "$watch"

state "after them"
window after
for i in 1 2 3; do glance; sleep 2; done
state "at the end"
picture window-first "$out/window-first/window.png"
picture window-after "$out/window-after/window.png"
say "Model in the Mac's own web view"
node probe/look.mjs "$out/pictures" "$out/look" 2>&1
state "after that"
say "what the system wrote down"
ls -t ~/Library/Logs/DiagnosticReports /Library/Logs/DiagnosticReports 2>/dev/null | head -20
log show --last 8m --style compact --predicate '(process == "WindowServer" OR process == "kernel") AND (messageType == error OR messageType == fault)' 2>/dev/null | cut -c1-260 | sort -k5 | awk '{k=$0; sub(/^[^ ]+ [^ ]+ /, "", k); if (!(k in seen)) {seen[k]=1; print}}' | tail -60
exit 0
