#!/bin/bash
# Looks at Model in the Mac's own web view (look.m): as it is on this branch, and on the one that has the app's new look.
set -u
out=$RUNNER_TEMP/probe
here=$PWD
mkdir -p "$out"
say() { printf '\n=== %s  %s\n' "$(date +%H:%M:%S)" "$*"; }

sysctl -n hw.ncpu hw.memsize; sw_vers | tail -2; system_profiler SPDisplaysDataType | tail -20
clang -fobjc-arc -framework Cocoa -framework WebKit -Wno-everything -o "$out/look" probe/look.m && echo "look.m is built"
say "Model in the Mac's own web view"
node probe/look.mjs "$out/pictures" "$out/look" 2>&1
say "the same with the app's new look"
git fetch -q --depth 1 origin app-feel && git worktree add -q "$out/feel" FETCH_HEAD
cd "$out/feel" || exit 0
cp -R "$here/dash/web/node_modules" dash/web/node_modules
(cd dash/web && npm run build) > "$out/feel.log" 2>&1 || { tail -20 "$out/feel.log"; (cd dash/web && npm ci && npm run build) 2>&1 | tail -5; }
(cd dash && go build -trimpath -o bin/forge-dash .) 2>&1 | tail -5
say "it is built"
FEW=1 node "$here/probe/look.mjs" "$out/feel-pictures" "$out/look" 2>&1 | sed 's/^IMG /IMG feel-/'
exit 0
