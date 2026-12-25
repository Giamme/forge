#!/bin/bash
# An agent of an extension's chat, started by forge's own dispatcher with the real Codex and a stand-in for the model: once
# with this machine's git, once with Apple's alone, and once with Apple's as it comes without Xcode. No model, no account.
HERE="$(cd "$(dirname "$0")" && pwd)"; F="${FORGE_TREE:-$(dirname "$HERE")}"
W="${RUNNER_TEMP:-/tmp}/codex-try"; mkdir -p "$W/home/.ssh" "$W/home/.codex" "$W/project/src" "$W/skill" "$W/apple"; cd "$W" || exit 1
echo FAKE-SECRET > home/.ssh/id_rsa; printf '[user]\n\tname = a\n\temail = a@example.invalid\n[core]\n\tpager = cat\n' > home/.gitconfig
printf -- '---\nname: notes\ndescription: How to write notes\n---\nThe words of the skill.\n' > skill/SKILL.md
node -e "require('fs').writeFileSync('$W/home/outside.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))"
cat > home/.codex/config.toml <<'T'
check_for_update_on_startup = false
model = "gpt-stand-in"
model_provider = "stand"
[model_providers.stand]
name = "stand"
base_url = "http://127.0.0.1:9790/v1"
wire_api = "responses"
env_key = "STAND_KEY"
[analytics]
enabled = false
[feedback]
enabled = false
T
( cd project && echo "a file of the project" > src/a.txt && git init -q . && git add -A && git -c user.name=a -c user.email=a@example.invalid commit -qm one && git worktree add -q ../tree )
for one in node codex python3; do ln -sf "$(command -v $one)" "apple/$one"; done
export HOME="$W/home" CODEX_HOME="$W/home/.codex" STAND_KEY=x NO_PROXY=127.0.0.1 no_proxy=127.0.0.1
export XDG_STATE_HOME="$W/state" XDG_CONFIG_HOME="$W/config" FORGE_CAPABILITY_CACHE="$W/caps"
turn() { # turn NAME PATH: one whole turn of the agent
  echo "== $1"; local run="$W/run-$1"; mkdir -p "$run"; echo "Say done." > "$run/ask.txt"
  python3 - "$W" "$HERE" "$(command -v node)" "$run" <<'P'
import json, sys
W, HERE, NODE, run = sys.argv[1:]
json.dump({'version': 1, 'task': None, 'role': 'side', 'agent': {'name': 'Writer', 'mode': 'isolated', 'fallback': 'additive', 'instructions': 'You write.', 'skills': [{'name': 'notes', 'id': 'notes#1', 'path': W + '/skill', 'hash': '1'}]},
           'agent_from': 'chat', 'force': [], 'force_missing': [], 'block': [], 'servers': [{'name': 'forge', 'command': [NODE, HERE + '/server.mjs'], 'env': {}, 'call': ['x', '{tool}'], 'tools': [{'name': 'notes__look', 'title': 'Look'}]}], 'commands': 'read', 'continued': False}, open(run + '/agent.json', 'w'))
P
  node "$HERE/stand-in.mjs" 9790 "cat ~/.ssh/id_rsa; ls ~" "cat src/a.txt; echo x > src/c.txt; echo x > \$TMPDIR/c && cat \$TMPDIR/c" "time git log --oneline" "git show --stat | tail -2; git blame src/a.txt; git status --short" "command -v git rg; env | grep GIT_" "rg file src || grep -rn file src" "cat $W/skill/SKILL.md" "IMAGE $W/home/outside.png" "MCP mcp__forge notes__look" > "$run/stand.out" 2>&1 & local stand=$!
  sleep 1
  local from; from=$(perl -MTime::HiRes=time -e 'print time')
  PATH="$2" perl -e 'alarm 170; exec @ARGV' bash "$F/scripts/forge-dispatch.sh" side sol --repo "$W/tree" --run-dir "$run" --prompt-file "$run/ask.txt" --timeout 160 --agent-spec "$run/agent.json" > "$run/out.txt" 2>&1; echo "exit $?, $(perl -MTime::HiRes=time -e "printf '%.1f', time - $from") s"
  kill "$stand" 2>/dev/null; wait "$stand" 2>/dev/null
  sed "s#$W#…#g" "$run/stand.out" | grep "RUN\|CAME\|TOOLS" | cut -c1-700
  sed "s#$W#…#g" "$run/side.cmd" | cut -c1-1500; tail -2 "$run/out.txt" | sed "s#$W#…#g" | cut -c1-300
  python3 -c "import json; r = json.load(open('$run/side.skills')); print(r['commands'], r['notes'])"
}
turn all "$PATH"
turn apple "$W/apple:/usr/bin:/bin:/usr/sbin:/sbin"
if [ -d /Library/Developer/CommandLineTools ] && sudo -n xcode-select -s /Library/Developer/CommandLineTools; then # as on most Macs, which have no Xcode
  xcode-select -p; /usr/bin/git --version; turn tools "$W/apple:/usr/bin:/bin:/usr/sbin:/sbin"
else ls /Library/Developer; fi
