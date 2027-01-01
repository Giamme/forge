#!/usr/bin/env bash
# Records that nothing in a run reads back (dataset events, forge's lists of its runs and worktrees) are a Python
# start each, so a runner writes them beside its work and waits for them on its way out: the shell that
# called forge_beside_here, whose EXIT trap calls forge_beside_wait. Anywhere else they are written there and then.
FORGE_BESIDE_LEVEL="" FORGE_BESIDE_PIDS=""
forge_beside_here() { FORGE_BESIDE_LEVEL="$BASH_SUBSHELL" FORGE_BESIDE_PIDS=""; }
forge_beside() { # forge_beside <command> [args...]: its output is dropped, and it never fails
  if [ "$FORGE_BESIDE_LEVEL" != "$BASH_SUBSHELL" ]; then "$@" </dev/null >/dev/null 2>&1 || true; return 0; fi
  "$@" </dev/null >/dev/null 2>&1 &
  FORGE_BESIDE_PIDS="$FORGE_BESIDE_PIDS $!"
}
forge_beside_wait() {
  local pid
  [ "$FORGE_BESIDE_LEVEL" = "$BASH_SUBSHELL" ] || return 0
  for pid in $FORGE_BESIDE_PIDS; do wait "$pid" 2>/dev/null; done
  FORGE_BESIDE_PIDS=""
  return 0
}

# Each runner owns its metric state in a process/subshell, including failure exits.
forge_metric_begin() {
  FORGE_METRIC_ROOT="$1"; FORGE_METRIC_ROLE="$2"
  FORGE_METRIC="$(python3 "$SKILL_DIR/scripts/forge-runtime.py" begin "$1" "$2")" || return 3
  # Dispatches started from here name this execution as their parent in the run dataset.
  export FORGE_DATASET_PARENT="${FORGE_METRIC##*/}"
  forge_beside_here
  # The hook, when the caller defines it, records status, before anything that takes time. A review
  # snapshot the runner names in FORGE_REVIEW_SNAPSHOT is removed on every way out (#139).
  trap 'metric_rc=$?; forge_reads_no_more; ! declare -F forge_metric_on_exit >/dev/null || forge_metric_on_exit "$metric_rc"; forge_beside_wait; [ -z "${FORGE_REVIEW_SNAPSHOT:-}" ] || ! declare -F forge_drop_snapshot >/dev/null || forge_drop_snapshot "$FORGE_REVIEW_SNAPSHOT"; python3 "$SKILL_DIR/scripts/forge-runtime.py" finish "$FORGE_METRIC" "$FORGE_METRIC_ROOT" "$FORGE_METRIC_ROLE" pipeline "$metric_rc"; forge_said; exit "$metric_rc"' EXIT
}
forge_metric_phase() {
  python3 "$SKILL_DIR/scripts/forge-runtime.py" phase "$FORGE_METRIC" "$1"
}

# --- run dataset (scripts/forge_dataset) --------------------------------------------
# Facts that are gone before any EXIT trap could read them: an aborted merge, a combine
# that rolled back, a branch that moved. Fail-open and silent, like every capture.
forge_dataset_off() {
  case "${FORGE_DATASET:-on}" in off|OFF|Off|0|no|false) return 0 ;; esac
  return 1
}
forge_dataset_event() { # forge_dataset_event <name> --dir <dir> [--task id] [--set k=v]... [--file label=path]...
  forge_dataset_off && return 0
  # A file is read now: the next step may replace it.
  case " $* " in *" --file "*) python3 "$SKILL_DIR/scripts/forge-dataset.py" event "$@" >/dev/null 2>&1 || true; return 0 ;; esac
  forge_beside python3 "$SKILL_DIR/scripts/forge-dataset.py" event "$@"
}
# A worktree forge added or removed (#125): forge-ui's Worktrees screen lists every one, removed ones too.
# <kind> is task, integration, candidate or attribute (scripts/forge_worktrees.py); <branch> is - when detached.
# Always into forge's location list (forge_locations.py, off only with FORGE_RUN_REGISTRY=off), so forge knows
# where its worktrees are whatever the dataset says; the dataset event is off with FORGE_DATASET=off.
forge_worktree_event() { # forge_worktree_event created|removed <run dir> <repo> <path> <branch|-> <kind> [task]
  forge_beside python3 -X utf8 -I "$SKILL_DIR/scripts/forge_locations.py" worktree "$1" "$2" "$3" "$4" "$5" "$6" ${7:+"$7"}
  forge_dataset_event "worktree_$1" --dir "$2" ${7:+--task "$7"} --set repo_path="$3" --set path="$4" \
    --set branch="$5" --set kind="$6"
}
# The outcomes that came due for a run's repository (#120): what older integrations' lines became,
# read from git alone. Beside `run` and at the end of `integrate`; bounded (FORGE_OUTCOMES_TIMEOUT seconds,
# default 20, plus a kill 10 s later), never changes the caller's exit code, logs its errors to the
# dataset's errors.log, and is off with FORGE_OUTCOMES=off or with the dataset.
forge_outcomes_harvest() { # forge_outcomes_harvest <plan dir>
  forge_dataset_off && return 0
  case "${FORGE_OUTCOMES:-on}" in off|OFF|Off|0|no|false) return 0 ;; esac
  local repo limit pid watcher name more=()
  repo="$(cat "$1/repo" 2>/dev/null)"
  [ -n "$repo" ] && [ -d "$repo" ] || return 0
  limit="${FORGE_OUTCOMES_TIMEOUT:-20}"
  case "$limit" in ''|*[!0-9]*) limit=20 ;; esac
  [ "$limit" -gt 0 ] || return 0
  if [ -s "$1/repos.tsv" ]; then      # a run in several repositories
    for name in $(repos_each "$1"); do more+=(--repo "$(cat "$(repos_home "$1" "$name")/repo" 2>/dev/null)"); done
  fi
  python3 "$SKILL_DIR/scripts/forge-dataset.py" outcomes --repo "$repo" --deadline "$limit" --quiet \
    ${more[@]+"${more[@]}"} </dev/null >/dev/null 2>&1 &
  pid=$!
  ( sleep $(( limit + 10 )); forge_kill "$pid" KILL ) >/dev/null 2>&1 &
  watcher=$!
  wait "$pid" 2>/dev/null
  forge_kill_children "$watcher"
  kill "$watcher" 2>/dev/null; wait "$watcher" 2>/dev/null
  return 0
}
forge_dataset_invocation() { # forge_dataset_invocation <command> <rc> <started> [argv...]
  forge_dataset_off && return 0
  local command="$1" rc="$2" started="$3"; shift 3
  # Options before the command name: everything after it is the subcommand's own argv.
  set -- python3 "$SKILL_DIR/scripts/forge-dataset.py" invocation --dir "${1:-}" --rc "$rc" \
    --started "$started" --pid "$$" "$command" -- "$@"
  # The plan of an `auto --approved`: the run that follows at once outlives the write.
  if [ "${FORGE_NOTICE_LATER:-0}" = 1 ] && [ "$rc" = 0 ]; then "$@" </dev/null >/dev/null 2>&1 &
  else "$@" >/dev/null 2>&1 || true; fi
}

# --- update notice (scripts/forge-version.py) ----------------------------------------
# One line on stderr when a newer forge release exists, checked at most once a day. Silent
# offline, in CI and with FORGE_UPDATE_CHECK=off; it never changes a run's exit code.
# FORGE_NOTICE_LATER=1: the plan of an `auto --approved`; the run that follows at once says it.
forge_update_notice() {
  [ "${FORGE_NOTICE_LATER:-0}" != 1 ] || return 0
  local out version_pid skills_pid
  out="$(mktemp -d "${TMPDIR:-/tmp}/forge-notice.XXXXXX")" || return 0
  python3 "$SKILL_DIR/scripts/forge-version.py" notice --source "$SKILL_DIR" </dev/null > "$out/version" 2>/dev/null &
  version_pid=$!
  # For skills installed from the marketplace (#236): one line naming those with a newer version.
  python3 "$SKILL_DIR/scripts/forge-skills.py" notice </dev/null > "$out/skills" 2>/dev/null &
  skills_pid=$!
  # The same for Ripwire (#170), in front of the other two because on a terminal it asks before updating; without
  # one it prints the command.
  python3 "$SKILL_DIR/scripts/forge-ripwire.py" --notice </dev/null >&2 2>/dev/null || true
  wait "$version_pid" 2>/dev/null || true
  wait "$skills_pid" 2>/dev/null || true
  cat "$out/version" "$out/skills" >&2 2>/dev/null || true
  rm -rf "${out:?}"
  return 0
}
