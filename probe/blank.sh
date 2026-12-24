#!/bin/bash
# Who draws a page on this Mac's screen: Safari, a plain web view, the app's own window.
set -u
here=$PWD/probe
out=$RUNNER_TEMP/blank
mkdir -p "$out"
sw_vers | tail -2
system_profiler SPDisplaysDataType 2>/dev/null | head -20
arch=$(uname -m | sed s/x86_64/amd64/)
clang -fobjc-arc -framework Cocoa -framework WebKit -Wno-everything -o "$out/web-own" "$here/web.m" || exit 1
clang -fobjc-arc -framework Cocoa -framework WebKit -Wno-everything -Wl,-platform_version,macos,12.0,26.6 -o "$out/web-26" "$here/web.m" || exit 1
clang -fobjc-arc -framework Cocoa -framework WebKit -Wno-everything -Wl,-platform_version,macos,12.0,15.5 -o "$out/web-15" "$here/web.m" || exit 1
for sdk in 26.6.0 27.0.0; do
  (cd dash/window && GOARCH=$arch CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags "-s -w -macsdk=$sdk" -o "$out/window-$sdk" .) || exit 1
done
log=$out/heard.log; : > "$log"
node "$here/serve.mjs" 8821 "$log" "$out/todo" & server=$!
sleep 0.5
page="http://127.0.0.1:8821/?token=x"
shot() { screencapture -x "$out/$1.png"; sips -Z 640 "$out/$1.png" > /dev/null; base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:$1:/"; echo; echo "P:$1:end"; }
send() { base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:$1:/"; echo; echo "P:$1:end"; }
echo "=== Safari"
open -a Safari "$page"; sleep 12; shot safari
osascript -e 'tell application "Safari" to quit' 2>&1; sleep 1
for kind in own 26 15; do
  echo "=== a plain web view, $kind: $(vtool -show-build "$out/web-$kind" | grep -E 'sdk|minos' | tr -s ' \n' ' ')"
  "$out/web-$kind" "$page" "$out/drawn-$kind.png" 11 & plain=$!
  sleep 8; shot "web-$kind"; wait $plain
  sips -Z 640 "$out/drawn-$kind.png" > /dev/null; send "drawn-$kind"
done
for sdk in 26.6.0 27.0.0; do
  echo "=== the app's window, $sdk"
  : > "$log"
  echo "$page" | FORGE_DASH_WINDOW_BUNDLED=1 "$out/window-$sdk" --state "$out/state-$sdk" 2>&1 & own=$!
  sleep 9; shot "window-$sdk"; head -3 "$log" | cut -c1-200
  osascript -e 'tell application "Finder" to activate'; sleep 1; shot "window-$sdk-behind"
  kill $own; sleep 1
done
echo "=== what the system says of it"
log show --last 4m --style compact --predicate '(process CONTAINS "WebKit" OR process CONTAINS "window-2" OR process CONTAINS "web-") AND (messageType == error OR messageType == fault)' 2>/dev/null | cut -c1-330 | sort -k5 -u | head -70
kill $server
exit 0
