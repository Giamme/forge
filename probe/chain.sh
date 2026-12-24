#!/bin/bash
# chain.sh: the number a dispatch takes for its harness's, and the processes behind it, as forge-dispatch.sh starts one
cd "$(dirname "$0")/.." || exit 1
. scripts/forge-lib-env.sh
look() { # look GUARD_WORDS...: starts it as a dispatch does and looks three times
  local h w
  ( export MSYS_NO_PATHCONV=1; exec "$@" </dev/null ) >/dev/null 2>&1 &
  h=$!; w="$(forge_winpid "$h")"
  echo "msys number $h; windows number read at once: $w"
  python3 probe/numbers.py chain "$w"
  echo "  read again: $(forge_winpid "$h")"
  sleep 1
  echo "  a second later: $(forge_winpid "$h")"
  python3 probe/numbers.py chain "$w"
  [ "$(forge_winpid "$h")" = "$w" ] || { echo "  and from the newer number:"; python3 probe/numbers.py chain "$(forge_winpid "$h")"; }
  echo "  kill -0 $h: $(kill -0 "$h" 2>/dev/null && echo there || echo gone)"
  wait "$h"; echo "  ended with $?"
}
echo "== python3 is $(command -v python3)"
for i in 1 2; do look python3 scripts/forge-guard.py session -- python3 -c 'import time; time.sleep(3)'; done
mkdir -p "$TEMP/shim"; exe="$(cygpath -u "$(python3 -c 'import sys; print(sys.executable)')")"
printf '#!/usr/bin/env bash\nexec %q "$@"\n' "$exe" > "$TEMP/shim/python3"; chmod +x "$TEMP/shim/python3"
PATH="$TEMP/shim:$PATH"
echo "== python3 is forge's own small script: $(command -v python3)"
for i in 1 2; do look python3 scripts/forge-guard.py session -- python3 -c 'import time; time.sleep(3)'; done
