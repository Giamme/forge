#!/bin/bash
# plain.sh: whether this Mac puts a WebGL canvas on the screen at all: a page with four, in Safari, in a window with nothing but
# a web view, and in Chrome, each with a picture of the screen.
set -u
here=$PWD/probe out=$RUNNER_TEMP/probe; mkdir -p "$out/site"; cp "$here/plain.html" "$out/site/index.html"
say() { echo; echo "=== $(date +%H:%M:%S) $*"; }
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
shot() {
  limit 15 screencapture -x "$out/$1.png"
  sips -Z 1024 -s format jpeg -s formatOptions 80 "$out/$1.png" --out "$out/$1.jpg" > /dev/null 2>&1
  echo "  picture $1"; base64 -i "$out/$1.jpg" | tr -d '\n' | fold -w 6000 | sed "s/^/P:$1:/"; echo
}
sw_vers; system_profiler SPDisplaysDataType; xcrun --show-sdk-version
swiftc -suppress-warnings -o "$out/view" "$here/view.swift"
python3 -m http.server 8931 --bind 127.0.0.1 --directory "$out/site" > /dev/null 2>&1 & server=$!
sleep 1; url=http://127.0.0.1:8931/
say "a window with a web view alone"; "$out/view" "$url" > /dev/null 2>&1 & view=$!
sleep 9; shot view; kill $view
say "Safari"; open -a Safari "$url"; sleep 12; shot safari; osascript -e 'quit app "Safari"' > /dev/null 2>&1; sleep 1
say "Chrome"; open -a "Google Chrome" --args --no-first-run --no-default-browser-check --user-data-dir="$out/chrome" "$url"; sleep 9; shot chrome
osascript -e 'quit app "Google Chrome"' > /dev/null 2>&1
kill $server
echo over
