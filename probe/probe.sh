#!/bin/bash
# What a page in the app's own window hears on a Mac under the title bar, and where the system's buttons stand, for four
# kinds of title bar (FORGE_PROBE, read by this branch's window only).
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
swiftc -suppress-warnings -o "$out/windows" "$here/windows.swift" || exit 1
(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w' -o "$out/forge-dash-window" .) || exit 1
otool -l "$out/forge-dash-window" | grep -A5 LC_BUILD_VERSION
port=8811
for kind in hidden28 hidden0 compact0 unified0; do
  echo; echo "=== $kind  $(date +%H:%M:%S)"
  port=$((port + 1)); log=$out/$kind.log; : > "$log"
  node "$here/serve.mjs" $port "$log" & server=$!
  sleep 0.5
  echo "http://127.0.0.1:$port/?token=x" | FORGE_PROBE=$kind "$out/forge-dash-window" --state "$out/$kind" 2> "$out/$kind.err" & 
  for _ in $(seq 40); do grep -q loaded "$log" && break; sleep 0.5; done
  sleep 2
  pid=$(pgrep -f "forge-dash-window --state $out/$kind" | head -1)
  place=$("$out/windows" "$pid" | head -1); read -r x y w h <<< "$place"
  echo "the window: $place; $(head -1 "$log")"
  [ -n "${x:-}" ] || { cat "$out/$kind.err"; kill $server; continue; }
  osascript -e "tell application \"System Events\" to get {role description, position, size} of every button of window 1 of (first process whose unix id is $pid)" 2>&1 | sed 's/^/  the system says: /'
  screencapture -x "$out/$kind.png"; sips -s format bmp "$out/$kind.png" --out "$out/$kind.bmp" > /dev/null 2>&1
  scale=$(sips -g pixelWidth "$out/$kind.png" | awk '/pixelWidth/ {print $2}'); points=$(osascript -e 'tell application "Finder" to get item 3 of (get bounds of window of desktop)' 2>/dev/null || echo 1024)
  echo "  the screen: $scale dots, $points points"
  python3 -I "$here/lights.py" "$out/$kind.bmp" "$x" "$y" "$(python3 -I -c "print($scale/$points)")"
  tell() { local before; before=$(wc -l < "$log"); echo "  $1"; shift; "$out/press" "$@"; sleep 1; tail -n +$((before + 1)) "$log" | grep -v '^pointer' | sed 's/^/      /'; }
  mid=$(python3 -I -c "print($x + 400)")
  for dy in 4 10 16 22 27 32 40 50; do tell "a press on the key, $dy points down" press "$mid" "$(python3 -I -c "print($y + $dy)")"; done
  free=$(python3 -I -c "print($x + 620)")
  for dy in 10 36; do
    tell "a drag in the header's free place, $dy points down, 60 to the right and 40 down" drag "$free" "$(python3 -I -c "print($y + $dy)")" "$(python3 -I -c "print($free + 60)")" "$(python3 -I -c "print($y + $dy + 40)")"
    now=$("$out/windows" "$pid" | head -1); echo "      the window: $now"; read -r x y w h <<< "$now"; free=$(python3 -I -c "print($x + 620)")
  done
  tell "a double click there, 10 points down" double "$free" "$(python3 -I -c "print($y + 10)")"; echo "      the window: $("$out/windows" "$pid" | head -1)"
  tell "and once more" double "$(python3 -I -c "print($x + 620)")" "$(python3 -I -c "print($("$out/windows" "$pid" | head -1 | cut -d' ' -f2) + 10)")"; echo "      the window: $("$out/windows" "$pid" | head -1)"
  kill "$pid" $server; sleep 1
done
exit 0
