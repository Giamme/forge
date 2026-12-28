#!/bin/bash
# A starter project of Next.js, opened by `forge screens try` on whatever system this is; the pictures go into the log
python=python; [ "${RUNNER_OS:-}" = Windows ] || python=python3
forge="$GITHUB_WORKSPACE/scripts/forge-screens.py"
export CI=1 NO_COLOR=1 npm_config_yes=true npm_config_fund=false npm_config_audit=false NEXT_TELEMETRY_DISABLED=1
temp="$("$python" -c 'import tempfile; print(tempfile.gettempdir().replace(chr(92), "/"))')"
try() {
  cd "$1" || exit 1
  "$python" "$forge" on
  began=$SECONDS
  "$python" "$forge" try --out "$2"; echo "exit $? after $((SECONDS - began)) s in $1"
  cat "$2"/look.log | head -60
  for picture in "$2"/*.png; do
    [ -f "$picture" ] && { echo "PICTURE $(basename "$2")-$(basename "$picture")"; base64 < "$picture" | tr -d '\n\r' | fold -w 3000; echo; echo "PICTURE END"; }
  done
  echo "left in $temp: $(ls "$temp" | grep -c '^forge-\|^look-') folders of forge"; ls "$temp" | grep '^forge-\|^look-'
}
echo "temp: $temp, runner's: $RUNNER_TEMP, node $(node --version), npm $(npm --version)"
mkdir -p "$temp/probe-next" && cd "$temp/probe-next" || exit 1
npx --yes create-next-app@latest shop --yes > create.log 2>&1 || { tail -40 create.log; exit 1; }
cd shop && rm -rf .git && git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -qm start
echo "$(find node_modules -type f | wc -l) files in node_modules, $(du -sm node_modules | cut -f1) MB"
try "$temp/probe-next/shop" "$RUNNER_TEMP/one"
echo "== the packages alone"
"$python" "$GITHUB_WORKSPACE/probe/speed.py" "$temp/probe-next/shop/node_modules"
echo "== where the time of a look goes"
mkdir -p "$RUNNER_TEMP/traces"
PYTHONPATH="$GITHUB_WORKSPACE/probe" PROBE_TRACE="$RUNNER_TEMP/traces" "$python" "$forge" try --out "$RUNNER_TEMP/traced" > /dev/null
"$python" "$GITHUB_WORKSPACE/probe/where.py" "$RUNNER_TEMP/traces"
if [ "$RUNNER_OS" = Windows ] && [ -n "${ACROSS:-}" ]; then     # there the temp folder is on C: and the work on D:, so nothing can be linked
  began=$SECONDS; cp -r "$temp/probe-next/shop" "$RUNNER_TEMP/shop"; echo "copied to $RUNNER_TEMP in $((SECONDS - began)) s"
  try "$RUNNER_TEMP/shop" "$RUNNER_TEMP/two"
  tasklist | grep -i 'node\|chrome\|msedge' | head
else
  ps -A -o pid=,args= | grep -i 'next\|forge' | grep -v grep | cut -c1-200 | head
fi
