#!/usr/bin/env bash
# Source in runners (forge-solo.sh, forge-parallel.sh plan and run). Compatible with macOS Bash 3.2.
#
# A live view of the run is opt-in per run: the orchestrator asks the user and passes the answer as
# --ui. The flag is never persisted, and launching never decides whether the run goes on. The view is
# the dashboard app where that is installed, else forge-ui.
#
# Registering a run (forge_ui_register) is not part of that choice: it happens on every
# run, so forge-ui can later show all of a repo's runs, including those never opened in it.
FORGE_UI_WANTED=0

# forge_ui_flag ARG — returns 0 and records the choice for --ui / --no-ui, 1 for anything else.
forge_ui_flag() {
  case "${1:-}" in
    --ui)    FORGE_UI_WANTED=1 ;;
    --no-ui) FORGE_UI_WANTED=0 ;;
    *)       return 1 ;;
  esac
}

# forge_ui_launch DIR — show DIR live when --ui was given: in the dashboard app where that is installed,
# else (or with FORGE_UI=forge-ui) in the shared forge-ui server.
# Always returns 0: a UI that cannot start must not change the run's exit code. The
# launcher's stdin is /dev/null so it can never wait for a terminal.
forge_ui_launch() {
  [ "${FORGE_UI_WANTED:-0}" = 1 ] || return 0
  if [ "${FORGE_UI:-}" = off ]; then
    printf 'forge: FORGE_UI=off; no live view is opened\n' >&2
    return 0
  fi
  [ "${FORGE_UI:-}" = forge-ui ] || ! forge_app_shows "$1" || return 0
  python3 "$SKILL_DIR/scripts/forge-ui.py" open "$1" </dev/null \
    || printf 'forge: forge-ui did not start; the run goes on (later: %s/forge ui open %s)\n' "$SKILL_DIR" "$1" >&2
  return 0
}

# forge_app_shows DIR — show DIR in the dashboard app. Returns 1 where the app is not installed, and
# where it could not show the run, with a line on why. The app stays open after the run, so it is
# started without the run's lock, and what is started in it later does not end with the run.
forge_app_shows() {
  local said code=0
  said="$( (forge_unlock; unset FORGE_ENDS_WITH; exec bash "$SKILL_DIR/forge" dash show "$1" 2>&1 </dev/null) )" || code=$?
  case "$code" in
    0) printf '%s\n' "$said"; return 0 ;;
    127) ;;     # not installed
    2) printf 'forge: the app is older than this forge; `forge dash open` offers the one that matches\n' >&2 ;;
    *) printf 'forge: the app did not show the run (%s)\n' "${said%%$'\n'*}" >&2 ;;
  esac
  return 1
}

# forge_ui_register DIR — note DIR in forge's run registry ($XDG_CONFIG_HOME/forge/runs),
# under the repo named in DIR/repo. Called on every run, whatever --ui and FORGE_UI say,
# because forge-ui's view of a repo's runs reads that registry. Always returns 0 and prints
# nothing: the registry can be unwritable or the repo file odd, and neither may change a
# run's output or exit code. -I keeps a PYTHON* variable or a stray module in the current
# directory from changing what runs. FORGE_RUN_REGISTRY=off turns it off.
forge_ui_register() {
  if declare -F forge_beside >/dev/null; then forge_beside python3 -X utf8 -I "$SKILL_DIR/scripts/forge_registry.py" register "$1"
  else python3 -X utf8 -I "$SKILL_DIR/scripts/forge_registry.py" register "$1" </dev/null >/dev/null 2>&1 || true; fi
  return 0
}

# forge_note_origin DIR [OTHER] — write DIR/origin.json, which chat starts this run: the session of the agent
# that runs this in its shell, or none, when a person does (scripts/forge_origin.py). OTHER is the run whose work or goal
# DIR goes on with: what started that one started DIR too, unless an agent's session is at work here. Written once, when
# DIR is new: call it before anything else says that it is a run. Best effort like forge_ui_register: it always returns 0
# and prints nothing. Callers skip it in a --dry-run.
forge_note_origin() {
  python3 -X utf8 -I "$SKILL_DIR/scripts/forge_origin.py" note "$@" </dev/null >/dev/null 2>&1 || true
  return 0
}

# forge_storage_check RUN_DIR REPO — at run start (#139): warn on stderr when this repository's forge
# files (run dirs and worktrees) passed storage.warn-gb when they were last measured, and start the
# background compaction of its idle runs (storage.compact auto), never RUN_DIR itself. Never blocks
# or fails the run; callers skip it in a --dry-run. FORGE_STORAGE_COMPACT=off and
# FORGE_STORAGE_WARN_GB=off turn either part off.
forge_storage_check() {
  python3 -X utf8 -I "$SKILL_DIR/scripts/forge-runs-compact.py" --start-check --repo "$2" --exclude "$1" </dev/null >/dev/null || true
  return 0
}

# forge_repo_identity CHECKOUT DIR — write DIR/repo.identity, the repository CHECKOUT belongs to:
# {"root", "worktree", "branch"}. root is the main working tree, the same for the main checkout
# and every linked worktree; worktree is CHECKOUT's physical path when it differs from root, else
# null; branch is its branch, null when HEAD is detached. It names the repository after a
# worktree is removed, which the path in `repo` cannot. Written once, at creation: an existing
# file stays.
# Best effort like forge_ui_register: a failure leaves no file, and this always returns 0 and
# prints nothing. Callers skip it in a --dry-run.
forge_repo_identity() {
  local checkout="${1:-}" dir="${2:-}" root phys rootphys worktree="" branch tmp
  [ -n "$dir" ] && [ ! -e "$dir/repo.identity" ] || return 0
  root="$(git -C "$checkout" worktree list --porcelain 2>/dev/null | awk '/^worktree /{ sub(/^worktree /, ""); print; exit }')"
  [ -n "$root" ] || return 0
  phys="$(cd "$checkout" 2>/dev/null && pwd -P)" || return 0
  rootphys="$(cd "$root" 2>/dev/null && pwd -P)" || return 0
  [ "$phys" = "$rootphys" ] || worktree="$phys"
  branch="$(git -C "$checkout" symbolic-ref --short -q HEAD 2>/dev/null)"
  tmp="$dir/repo.identity.$$.tmp"
  # The values go in as arguments, never into the code. The redirect and mv sit in the group,
  # so a refused write is silent too.
  { python3 -X utf8 -I -c 'import json, sys; r, w, b = sys.argv[1:4]; print(json.dumps({"root": r, "worktree": w or None, "branch": b or None}, separators=(",", ":")))' "$root" "$worktree" "$branch" > "$tmp" \
      && mv "$tmp" "$dir/repo.identity"; } 2>/dev/null || rm -f "$tmp" 2>/dev/null
  return 0
}
