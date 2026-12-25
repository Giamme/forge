#!/bin/bash
# Codex's sandbox on this machine with a profile that names the project alone: git, and forge's own dispatcher. No model, no account.
HERE="$(cd "$(dirname "$0")" && pwd)"; F="$(dirname "$HERE")"
W="$RUNNER_TEMP/codex-try"; mkdir -p "$W/home/.ssh" "$W/home/.codex" "$W/role" "$W/project/src" "$W/skill"; cd "$W" || exit 1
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
git -C tree log --oneline; /usr/bin/git -C tree log --oneline > /dev/null
DB="$(getconf DARWIN_USER_TEMP_DIR)xcrun_db"; ls -la "$DB" "$(getconf DARWIN_USER_TEMP_DIR)" | grep xcrun | head -3; echo "TMPDIR $TMPDIR"
export HOME="$W/home" CODEX_HOME="$W/home/.codex" STAND_KEY=x NO_PROXY=127.0.0.1 no_proxy=127.0.0.1
try() { # try ENTRIES DIR COMMAND: the end of what it says, with its exit code and the seconds it took
  local out code from; from=$(perl -MTime::HiRes=time -e 'print time'); out="$(codex sandbox -P r -c "permissions.r.filesystem={$1}" -C "$2" -- /bin/bash -c "$3" 2>&1)"; code=$?
  printf '  [%s, %.1f s, %s lines] %-70s %s\n' "$code" "$(perl -MTime::HiRes=time -e "print time - $from")" "$(printf %s "$out" | wc -l | tr -d ' ')" "$(printf %s "$3" | sed "s#$W#…#g" | cut -c1-70)" "$(printf %s "$out" | tail -2 | tr '\n' '~' | sed "s#$W#…#g" | cut -c1-330)"
}
WIDE="\"/\"=\"read\", \"$W/role\"=\"write\""
NARROW="\":minimal\"=\"read\", \":workspace_roots\"=\"read\", \"$W/tree\"=\"read\", \"$W/project/.git\"=\"read\", \"$W/role\"=\"write\""
OWN="GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1"
echo "== may read everything (today)"
for c in "/usr/bin/git log --oneline" "git log --oneline" "/usr/bin/python3 -c 'print(1)'"; do try "$WIDE" "$W/tree" "$c"; done
echo "== may read the project"
for c in "/usr/bin/git log --oneline" "$OWN /usr/bin/git log --oneline" "git log --oneline" "ls -la ~/.gitconfig" "cat ~/.gitconfig" "cat ~/nothing-here" "/bin/bash -lc 'echo \$PATH'"; do try "$NARROW" "$W/tree" "$c"; done
echo "== and the note of xcrun, $DB"
for c in "/usr/bin/git log --oneline" "$OWN /usr/bin/git log --oneline" "/usr/bin/python3 -c 'print(1)'"; do try "$NARROW, \"$DB\"=\"read\"" "$W/tree" "$c"; done
echo "== and the developer folder"; DEV="$(xcode-select -p)"
for c in "$OWN /usr/bin/git log --oneline" "$OWN $DEV/usr/bin/git log --oneline"; do try "$NARROW, \"$DB\"=\"read\", \"$DEV\"=\"read\"" "$W/tree" "$c"; done
try "$NARROW" "$W/tree" "$OWN $DEV/usr/bin/git log --oneline"
BREW=""; for d in bin opt Cellar lib; do BREW="$BREW, \"/opt/homebrew/$d\"=\"read\""; done
echo "== and Homebrew's folders"
for c in "git log --oneline" "$OWN git log --oneline" "$OWN GIT_ATTR_NOSYSTEM=1 git status --short" "$OWN git show --stat | tail -2" "$OWN git blame src/a.txt" "$OWN git grep file" "command -v git rg"; do try "$NARROW$BREW" "$W/tree" "$c"; done
echo "== forge's own dispatcher"
export XDG_STATE_HOME="$W/state" XDG_CONFIG_HOME="$W/config" FORGE_CAPABILITY_CACHE="$W/caps"; mkdir -p "$W/run"; echo "Say done." > "$W/run/ask.txt"
python3 - "$W" "$HERE" "$(command -v node)" <<'P'
import json, sys
W, HERE, NODE = sys.argv[1:]
json.dump({'version': 1, 'task': None, 'role': 'side', 'agent': {'name': 'Writer', 'mode': 'isolated', 'fallback': 'additive', 'instructions': 'You write.', 'skills': [{'name': 'notes', 'id': 'notes#1', 'path': W + '/skill', 'hash': '1'}]},
           'agent_from': 'chat', 'force': [], 'force_missing': [], 'block': [], 'servers': [{'name': 'forge', 'command': [NODE, HERE + '/server.mjs'], 'env': {}, 'call': ['x', '{tool}'], 'tools': [{'name': 'notes__look', 'title': 'Look'}]}], 'commands': 'read', 'continued': False}, open(W + '/run/agent.json', 'w'))
P
(node "$HERE/stand-in.mjs" 9790 "cat ~/.ssh/id_rsa; ls ~" "cat src/a.txt; echo x > src/c.txt; echo x > \$TMPDIR/c && cat \$TMPDIR/c" "time git log --oneline" "command -v git rg; echo \$PATH; env | grep GIT_" "rg file src" "cat $W/skill/SKILL.md" "IMAGE $W/home/outside.png" "MCP mcp__forge notes__look" > "$W/stand.out" 2>&1 &) ; sleep 1
time perl -e 'alarm 170; exec @ARGV' bash "$F/scripts/forge-dispatch.sh" side sol --repo "$W/tree" --run-dir "$W/run" --prompt-file "$W/run/ask.txt" --timeout 160 --agent-spec "$W/run/agent.json" > "$W/run/out.txt" 2>&1; echo "exit $?"
sed "s#$W#…#g" "$W/stand.out" | grep "RUN\|CAME\|PICTURES" | cut -c1-900
echo "-- the command:"; sed "s#$W#…#g" "$W/run/side.cmd" | cut -c1-1800; tail -4 "$W/run/out.txt" | sed "s#$W#…#g" | cut -c1-400
python3 -c "import json; r = json.load(open('$W/run/side.skills')); print(r['commands'], r['notes'])"
