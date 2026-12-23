#!/bin/bash
# What a page in the app's own window hears on a Mac under the title bar, and where the system's buttons stand, for some
# kinds of title bar (FORGE_PROBE, read by this branch's window only).
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
swiftc -suppress-warnings -o "$out/windows" "$here/windows.swift" || exit 1
(cd dash/window && CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w' -o "$out/forge-dash-window" .) || exit 1
port=8811
num() { python3 -I -c "print($1)"; }
for kind in compact28 compact0 hidden28; do
  echo; echo "=== $kind  $(date +%H:%M:%S)"
  port=$((port + 1)); log=$out/$kind.log; : > "$log"
  node "$here/serve.mjs" $port "$log" & server=$!
  sleep 0.5
  echo "http://127.0.0.1:$port/?token=x" | FORGE_PROBE=$kind "$out/forge-dash-window" --state "$out/$kind" 2> "$out/$kind.err" &
  for _ in $(seq 40); do grep -q loaded "$log" && break; sleep 0.5; done
  sleep 2
  pid=$(pgrep -f "forge-dash-window --state $out/$kind" | head -1)
  place() { "$out/windows" "$pid" | head -1; }
  [ -n "$(place)" ] || { cat "$out/$kind.err"; kill $server; continue; }
  tell() { local before; before=$(wc -l < "$log"); echo "  $1"; shift; "$out/press" "$@"; sleep 0.8; tail -n +$((before + 1)) "$log" | grep -v '^pointer' | sed 's/^/      /'; }
  look() { # its corner, what lies over it, and how round it is
    read -r x y w h <<< "$(place)"
    echo "  $1: the window at $x $y, $w x $h; $(grep -h 'the page is\|loaded' "$log" | tail -1)"
    osascript -e "tell application \"System Events\" to get {role description, position, size} of every button of window 1 of (first process whose unix id is $pid)" 2>&1 | sed 's/^/    the system says: /'
    screencapture -x "$out/shot.png"; sips -s format bmp "$out/shot.png" --out "$out/shot.bmp" > /dev/null 2>&1
    local dots points; dots=$(sips -g pixelWidth "$out/shot.png" | awk '/pixelWidth/ {print $2}'); points=1024
    python3 -I "$here/lights.py" "$out/shot.bmp" "$x" "$y" "$(num "$dots/$points")"
    python3 -I "$here/veil.py" "$out/shot.bmp" "$x" "$y" "$(num "$dots/$points")" "$w"
  }
  look "at first"
  mid=$(num "$x + 400"); free=$(num "$x + 620")
  for dy in 4 12 20 27 36; do tell "a press on the key, $dy points down" press "$mid" "$(num "$y + $dy")"; done
  for dy in 10 36; do
    tell "a press on the key with a hand that moves by 3 points, $dy down" drag "$mid" "$(num "$y + $dy")" "$(num "$mid + 3")" "$(num "$y + $dy + 1")"
    echo "      the window: $(place)"; read -r x y w h <<< "$(place)"; mid=$(num "$x + 400"); free=$(num "$x + 620")
  done
  for dy in 10 36; do for round in 1 2 3; do
    for way in "60 40" "-60 -40"; do
      read -r x y w h <<< "$(place)"; read -r dx down <<< "$way"
      "$out/press" drag "$(num "$x + 620")" "$(num "$y + $dy")" "$(num "$x + 620 + $dx")" "$(num "$y + $dy + $down")"; sleep 0.7
      read -r nx ny w h <<< "$(place)"; echo "  a drag $dy points down by $way moved it by $(num "$nx - $x") $(num "$ny - $y")"
    done
  done; done
  osascript -e "tell application \"System Events\" to set value of attribute \"AXFullScreen\" of window 1 of (first process whose unix id is $pid) to true" 2>&1 | sed 's/^/    /'
  "$out/press" move 500 500; sleep 4
  look "in full screen"
  for dy in 12 20 36; do tell "a press on the key, $dy points down" press "$(num "$x + 400")" "$(num "$y + $dy")"; done
  "$out/press" move 700 0; "$out/press" move 701 0; sleep 2
  look "with the pointer at the top edge"
  "$out/press" move 500 500; sleep 1
  osascript -e "tell application \"System Events\" to set value of attribute \"AXFullScreen\" of window 1 of (first process whose unix id is $pid) to false" 2>&1 | sed 's/^/    /'
  sleep 4
  look "back in its window"
  kill "$pid" $server; sleep 1
done
exit 0
