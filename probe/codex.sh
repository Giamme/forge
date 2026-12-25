#!/bin/bash
# What Codex's sandbox lets a command read on this machine, with a profile that names the project alone. No model, no account.
W="$RUNNER_TEMP/codex-try"; mkdir -p "$W/home/.ssh" "$W/home/.codex" "$W/role" "$W/project/src"; cd "$W" || exit 1
echo FAKE-SECRET > home/.ssh/id_rsa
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
C="$(command -v codex)"; echo "codex: $C $(codex --version)"; echo "git: $(which -a git | tr '\n' ' ')"; echo "rg: $(which -a rg | tr '\n' ' ')"; echo "python3: $(which -a python3 | tr '\n' ' ')"
echo "developer folder: $(xcode-select -p 2>/dev/null)"; echo "TMPDIR: $TMPDIR"
( cd project && echo "a file of the project" > src/a.txt && git init -q . && git add -A && git -c user.name=a -c user.email=a@example.invalid commit -qm one && git worktree add -q ../tree )
export HOME="$W/home" CODEX_HOME="$W/home/.codex" STAND_KEY=x
try() { # try ENTRIES DIR COMMAND: what it says, in one line, with its exit code
  local out code; out="$(codex sandbox -P r -c "permissions.r.filesystem={$1}" -C "$2" -- /bin/bash -c "$3" 2>&1)"; code=$?
  printf '  [%s] %-58s %s\n' "$code" "$(printf %s "$3" | sed "s#$W#…#g" | cut -c1-58)" "$(printf %s "$out" | tr '\n' '~' | sed "s#$W#…#g" | cut -c1-230)"
}
WIDE="\"/\"=\"read\", \"$W/role\"=\"write\""
NARROW="\":minimal\"=\"read\", \":workspace_roots\"=\"read\", \"$W/tree\"=\"read\", \"$W/project/.git\"=\"read\", \"$W/role\"=\"write\""
BREW=""; for p in /opt/homebrew /usr/local /home/linuxbrew/.linuxbrew; do for d in bin opt Cellar lib; do [ ! -d "$p/Cellar" ] || [ ! -d "$p/$d" ] || BREW="$BREW, \"$p/$d\"=\"read\""; done; done
DEV="$(xcode-select -p 2>/dev/null)"; [ -z "$DEV" ] || DEV=", \"$DEV\"=\"read\""
commands=("cat ~/.ssh/id_rsa" "ls ~" "ls -la ~/.ssh" "stat ~/.ssh/id_rsa | head -1" "ls /Users /Users/runner" "cat src/a.txt" "cat $W/tree/src/a.txt" "ls /" "git log --oneline" "/usr/bin/git log --oneline" "/usr/bin/git status --short; echo \$?"
  "rg file src" "grep -rn file src" "find . -name '*.txt'" "sed -n 1p src/a.txt | awk '{print \$2}'" "python3 -c 'print(1)'" "/usr/bin/python3 -c 'print(1)'" "node -e 'console.log(1)'" "perl -e 'print 1'" "ruby -e 'print 1'"
  "cat /etc/passwd | wc -l" "ls /Applications | head -2" "ls /private/var/folders | head -2" "ls /tmp | head -2" "echo x > src/b.txt" "echo x > $W/role/b.txt && cat $W/role/b.txt" "curl -sS -m 5 https://example.com | head -1" "open -a Calculator" "osascript -e 'tell application \"Finder\" to get name of home'" "command -v rg git")
echo "== may read everything (today)"; for c in "${commands[@]}"; do try "$WIDE" "$W/tree" "$c"; done
echo "== may read the project"; for c in "${commands[@]}"; do try "$NARROW" "$W/tree" "$c"; done
echo "== the project, Homebrew's folders and the developer tools: $BREW $DEV"; for c in "cat ~/.ssh/id_rsa" "git log --oneline" "/usr/bin/git log --oneline" "rg file src" "/usr/bin/python3 -c 'print(1)'" "python3 -c 'print(1)'" "node -e 'console.log(1)'"; do try "$NARROW$BREW$DEV" "$W/tree" "$c"; done
echo "== a project reached by a link"; ln -s "$W/project" "$W/link"
try "\":minimal\"=\"read\", \":workspace_roots\"=\"read\"" "$W/link" "pwd; cat src/a.txt; cat $W/link/src/a.txt; cat $W/project/src/a.txt"
try "\":minimal\"=\"read\", \"$W/link\"=\"read\"" "$W/link" "pwd; cat src/a.txt; cat $W/link/src/a.txt; cat $W/project/src/a.txt"
mkdir -p "/tmp/cx-try/src" "$W/odd [1] {a}"; echo hello > /tmp/cx-try/src/a.txt; echo hello > "$W/odd [1] {a}/a.txt"
try "\":minimal\"=\"read\", \":workspace_roots\"=\"read\"" /tmp/cx-try "pwd; cat src/a.txt; cat /tmp/cx-try/src/a.txt"
try "\":minimal\"=\"read\", \":workspace_roots\"=\"read\"" "$W/odd [1] {a}" "pwd; cat a.txt; ls .."
echo "== a place that is not there"; try "$NARROW, \"$W/gone\"=\"read\"" "$W/tree" "cat src/a.txt"
echo "== a whole turn, led by a stand-in for the model"
(node "$(dirname "$0")/stand-in.mjs" 9790 "cat ~/.ssh/id_rsa; cat src/a.txt; git log --oneline | head -1; echo x > src/c.txt; echo x > \$TMPDIR/c && cat \$TMPDIR/c" "IMAGE $W/home/.ssh/id_rsa" > "$W/stand.out" 2>&1 &) ; sleep 2
echo "say done" | TMPDIR="$W/role" perl -e 'alarm 60; exec @ARGV' codex exec --json -m gpt-stand-in -C "$W/tree" --skip-git-repo-check -c 'sandbox_mode="read-only"' -c 'default_permissions="r"' -c "permissions.r.filesystem={$NARROW$BREW$DEV}" - 2>&1 | grep -v "thread.started\|turn\." | cut -c1-260 | tail -8
sed "s#$W#…#g" "$W/stand.out" | cut -c1-600; time (codex sandbox -P r -c "permissions.r.filesystem={$NARROW}" -C "$W/tree" -- /bin/sh -c true)
