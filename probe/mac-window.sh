#!/bin/bash
# Looks at Model in the Mac's own web view (look.m), and says how often the graphics card started itself anew meanwhile.
set -u
out=$RUNNER_TEMP/probe
mkdir -p "$out"
say() { printf '\n=== %s  %s\n' "$(date +%H:%M:%S)" "$*"; }
restarts() { echo "the card started anew: $(ls /Library/Logs/DiagnosticReports 2>/dev/null | grep -c gpuRestart) times, $1"; }

sysctl -n hw.ncpu hw.memsize; sw_vers | tail -2
clang -fobjc-arc -framework Cocoa -framework WebKit -Wno-everything -o "$out/look" probe/look.m && echo "look.m is built"
restarts "before anything"
say "Model in the Mac's own web view"
node probe/look.mjs "$out/pictures" "$out/look" 2>&1
restarts "after that"
say "Chrome, which only opens a page"
cat > "$out/card.mjs" <<'E'
import { createRequire } from 'node:module'
const { chromium } = createRequire(`${process.cwd()}/dash/web/package.json`)('playwright-core')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
await page.setContent('<p>It says nothing</p>')
if (process.argv[2]) console.log('it draws with', await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl && gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }))
await browser.close()
E
node "$out/card.mjs"; sleep 8; restarts "after a page"
node "$out/card.mjs" gl; sleep 8; restarts "after one that asked for its card's name"
say "what the last of them says"
f=$(ls -t /Library/Logs/DiagnosticReports/*gpuRestart 2>/dev/null | head -1); [ -n "$f" ] && sudo head -c 2500 "$f"
echo
ls -t ~/Library/Logs/DiagnosticReports/*.ips 2>/dev/null | head -3 | while read -r f; do echo "== $f"; head -c 3000 "$f"; echo; done
exit 0
