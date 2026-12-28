#!/bin/bash
# How long a look at a plain page takes here, and where the time goes
python=python; [ "${RUNNER_OS:-}" = Windows ] || python=python3
"$python" -c "import socket, time; began = time.time(); print(socket.getfqdn('127.0.0.1'), '%.1f s for the name of 127.0.0.1' % (time.time() - began))"
mkdir -p "$RUNNER_TEMP/page" "$RUNNER_TEMP/traces" && cd "$RUNNER_TEMP/page" || exit 1
printf '<!doctype html><title>x</title><div id="ui" style="pointer-events:none"><button>Start night</button></div>' > index.html
git init -q . && git add -A && git -c user.name=t -c user.email=t@t commit -qm start
for round in 1 2; do
  began=$SECONDS; "$python" "$GITHUB_WORKSPACE/scripts/forge-screens.py" try; echo "exit $? after $((SECONDS - began)) s"
done
export PYTHONPATH="$GITHUB_WORKSPACE/probe" PROBE_TRACE="$RUNNER_TEMP/traces"
"$python" "$GITHUB_WORKSPACE/scripts/forge-screens.py" try > /dev/null
unset PYTHONPATH PROBE_TRACE
"$python" "$GITHUB_WORKSPACE/probe/where.py" "$RUNNER_TEMP/traces"
