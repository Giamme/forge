#!/usr/bin/env bash
# forge-solo.sh — the single-task forge run: one dwarf implements in the working
# tree, one QA reviews the diff it actually produced.
#
# This exists for the same reason forge-dispatch.sh does. The pipeline is a dozen
# steps — memory injection, prompt assembly, dispatch, diff capture, review prompt,
# a second dispatch, two ledger writes — and it used to live in SKILL.md as shell
# for the orchestrating model to retype on every invocation, from whichever of five
# harnesses was driving. Several of those steps are silently wrong rather than
# loudly broken when mistyped: drop ':(exclude).forge' from the capture and forge's
# own memory goes in front of the reviewer as if the dwarf had written it.
# Decomposed runs never had this problem because forge-parallel.sh owns the
# plumbing. Solo runs should not either.
#
# What stays with the orchestrator is the judgment: it hands over the request, it reads
# what this prints at the end, and it reports. Only the plumbing moved.
#
# Usage:
#   forge-solo.sh [<run-dir>] --repo <dir> --dwarf <spec> [--qa <spec>] [--request <file>|-]
#                 [--approach <file>] [--yolo-dwarf] [--yolo-qa]
#                 [--native-review] [--no-memory] [--timeout <s>] [--dry-run] [--ui]
#                 [--fail-first] [--qa-threshold P0|P1|P2|P3|none] [--qa-test-minutes N]
#                 [--request F|-]  the request as it was given, from a file or stdin: kept as
#                                  <run-dir>/request.md, and written to <run-dir>/prompt.md with
#                                  the acceptance criterion of a one-task plan. Without <run-dir>
#                                  forge makes one of its own and prints it
#                 [--review-fixes | --no-review-fixes]   the reviewer repairs small confirmed
#                                  findings in its copy, and forge takes the repair into the
#                                  working tree; kept in <run-dir>/review_fixes (default off)
#                 [--fast ROLES]   dwarf, qa or none (planner, review and all are refused);
#                                  kept in <run-dir>/fast. none removes it; omitting it keeps it
#                 [--profile NAME | --no-profile]   a named profile (forge config profile list) picks
#                                  the dwarf and qa, the QA threshold, the timeout, the review
#                                  fixes and the fast roles that no flag gives. The models come
#                                  from its medium pool for a small request and from its high pool
#                                  for a larger one (else its any pool). It is frozen in
#                                  <run-dir>/profile.json, which later runs of the dir keep.
#                                  With neither flag, that copy, else the default profile, applies
#
# Reads  <run-dir>/prompt.md   the implementation instruction (required without --request)
#        <run-dir>/goal.txt    one line, what the user asked for (optional)
# Writes <run-dir>/dwarf.{input,last,log,resolved}
#        <run-dir>/changes.diff the change that was reviewed; of a run that ended before its review, what the
#                               dwarf had changed until then
#        <run-dir>/qa.{input,last,log,resolved}
#        <run-dir>/verdict      PASS | FAIL | UNKNOWN, when qa emitted one (after the severity gate)
#        <run-dir>/qa.gate, known_issues.md   the gate's decision and the tolerated findings
#        <run-dir>/qa_threshold  with --qa-threshold: the blocking level (default P2)
#        <run-dir>/review.fixes, review.fixes.diff   with --review-fixes: what the reviewer repaired
#        <run-dir>/profile.json  with a profile: the frozen copy of it
#        <run-dir>/failfirst.json  with --fail-first: do the change's tests fail without it?
#        <run-dir>/status       RUNNING, then this invocation's outcome
#        <run-dir>/dwarf.spec, qa.spec and attempts.tsv
#        <run-dir>/pipeline.lock, pipeline.holder   held while it runs, and by which process
#        <run-dir>/solo.out     why it stopped, when an error of its own ended it
#
# Exit codes: 0 ok | 2 usage | 3 precondition | 4 a dispatch failed
#             5 the dwarf produced no changes | 7 a dispatch timed out
#             8 a dispatch hit an infrastructure failure (quota, auth, rate limit, network,
#               empty output): nothing about the work was judged, fix the cause and re-run
#             129 | 130 | 143 a signal stopped it (HUP, INT, TERM), and what it had started with it
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Windows: re-run inside MSYS2 when started from Git Bash (no-op elsewhere).
. "$SKILL_DIR/scripts/forge-win.sh"
source "$SKILL_DIR/scripts/forge-lib-env.sh"
forge_ensure_python3 "$@"
DISPATCH="$SKILL_DIR/scripts/forge-dispatch.sh"
MEMORY="$SKILL_DIR/scripts/forge-memory.sh"
source "$SKILL_DIR/scripts/forge-artifact.sh"
source "$SKILL_DIR/scripts/forge-metrics.sh"
source "$SKILL_DIR/scripts/forge-ui-options.sh"
source "$SKILL_DIR/scripts/forge-lib-task.sh"
JEV_OPTS=0
[ -f "$SKILL_DIR/scripts/forge-jev-options.sh" ] \
  && source "$SKILL_DIR/scripts/forge-jev-options.sh" 2>/dev/null && JEV_OPTS=1
START="" END=""      # the trees before and after the dwarf

solo_out=""          # where a run that has begun writes down why it stopped
die()  { printf 'forge: %s\n' "$1" >&2; [ -z "$solo_out" ] || printf 'forge: %s\n' "$1" > "$solo_out"; exit "${2:-2}"; }
note() { printf 'forge: %s\n' "$*" >&2; }

# forge_metric_begin's EXIT trap calls this, before runtime finish reads status.
# Only this script defines it. It must not change the exit code.
forge_metric_on_exit() {
  local rc="${1:-}" status="" word="" cls="" n=0 pick=""
  trap '' HUP INT TERM      # a second signal must not cut the record short
  forge_reads_no_more
  [ -n "${RUN:-}" ] || return 0
  if [ -f "$RUN/verdict" ]; then
    word=$(awk 'NF { print $1; exit }' "$RUN/verdict" 2>/dev/null || true)
    case "$word" in
      PASS|FAIL|UNKNOWN|NOCHANGES|INVALIDATED) status=$word ;;
    esac
  fi
  if [ -z "$status" ]; then
    case "$rc" in
      7) status=TIMEOUT ;;
      8) status=INFRA ;;
      129|130|143) status=INTERRUPTED ;;
      *) status=ERROR ;;
    esac
  fi
  printf '%s\n' "$status" > "$RUN/status" 2>/dev/null || true
  # The run start cleared both infra files, so any file here is this invocation's.
  # QA only runs once the dwarf has passed, which makes qa.infra the later stage; no
  # timestamps are compared (macOS mtimes can tie at whole-second resolution).
  if [ "$status" = INFRA ]; then
    for pick in "$RUN/qa.infra" "$RUN/dwarf.infra"; do
      [ -f "$pick" ] || continue
      cls=$(awk '/^class=/ { sub(/^class=/, ""); print; exit }' "$pick" 2>/dev/null || true)
      break
    done
  fi
  n=0
  if [ -f "$RUN/attempts.tsv" ]; then
    n=$(grep -c . "$RUN/attempts.tsv" 2>/dev/null) || n=0
  fi
  n=$(( ${n:-0} + 1 ))
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$n" "$status" "$cls" "${DWARF:-}" >> "$RUN/attempts.tsv" 2>/dev/null || true
  # The dwarf works in the user's own files, and what it changed stays there whatever ended the run. A run
  # that ended before its change was captured says what there is of it.
  if [ -n "$START" ] && [ -z "$END" ]; then
    if git -C "$REPO" diff --binary "$START" "$(forge_tree "$REPO" 2>/dev/null)" -- . ':(exclude).forge' \
        > "$RUN/.changes.diff.tmp" 2>/dev/null; then mv -f "$RUN/.changes.diff.tmp" "$RUN/changes.diff"
    else rm -f "$RUN/.changes.diff.tmp"; fi
  fi
  # In a subshell: whoever stopped the run may have closed what this writes to.
  [ "$status" != INTERRUPTED ] || ( solo_stopped ) || true
  return 0
}
# What a stopped run leaves behind, in a line.
solo_stopped() {
  if [ -z "$START" ]; then note "stopped before the dwarf began; nothing was changed"
  elif [ -s "$RUN/changes.diff" ]; then note "stopped; what the dwarf changed so far stays in $REPO, not reviewed ($RUN/changes.diff)"
  else note "stopped; the dwarf had changed nothing yet"; fi
}

# A signal ends what this run has started, and then the run. What takes long is a job (forge-lib-task.sh says
# why); a signal between two jobs ends the script where it is.
solo_job="" solo_busy=0 solo_signal=""
solo_signalled() { # solo_signalled <exit code>
  trap '' HUP INT TERM      # one is enough: Ctrl-C twice must not cut the stop short
  forge_reads_no_more
  solo_signal="$1"
  [ "$solo_busy" = 1 ] || exit "$1"
  [ -z "$solo_job" ] || forge_stop_tree "$solo_job" "$RUN"
}
solo_step() { # solo_step <command...>: runs it as a job; its exit code
  solo_busy=1
  # A subshell: a plain job, and all it starts, would ignore Ctrl-C from then on. A closed terminal: see run_wait. A script takes
  # the subshell's place: told to stop with all the others, a shell in between ends at once, and the run then before its dispatch.
  ( trap '' HUP; declare -F "$1" >/dev/null || exec "$@"; "$@" ) <&0 &
  solo_job=$!
  [ -z "$solo_signal" ] || forge_stop_tree "$solo_job" "$RUN"
  run_wait "$solo_job"
  solo_busy=0 solo_job=""
  [ -z "$solo_signal" ] || exit "$solo_signal"
  return "$run_rc"
}

if [ "${1:-}" = --help ] || [ "${1:-}" = -h ]; then
  awk '/^# Usage:/ { on = 1 } on && !/^#/ { exit } on { sub(/^# ?/, ""); print }' "$0"
  exit 0
fi
RUN=""
case "${1:-}" in ''|-*) ;; *) RUN="$1"; shift ;; esac
# --request is taken out here: forge-solo-lock.py writes it, and starts this script again without it.
REQUEST=""; ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --request) REQUEST="${2:?--request needs a file, or - for stdin}"; shift 2 ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
set -- ${ARGS[@]+"${ARGS[@]}"}
[ -n "$RUN$REQUEST" ] || die "usage: forge-solo.sh <run-dir> --repo <dir> --dwarf <spec> [--qa <spec>]; the run directory may be left out with --request <file>|-"
# stdin holds the request: nothing before forge-solo-lock.py may read from it.
[ "$REQUEST" != - ] || exec 3<&0 </dev/null

# Starts this script again under the run's lock, which that process holds to the end.
solo_lock() { # solo_lock <run dir>, or solo_lock --new for a run directory of forge's own
  local again=(python3 "$SKILL_DIR/scripts/forge-solo-lock.py" ${REQUEST:+--request "$REQUEST"})
  if [ "$1" = --new ]; then again+=(--new "$REPO" "$0"); else again+=("$1" "$0" "$1"); fi
  again+=(${ARGS[@]+"${ARGS[@]}"})
  if [ "$REQUEST" = - ]; then exec "${again[@]}" <&3 3<&-; fi
  exec "${again[@]}"
}

# --- profiles (#48): the same reading, freezing and exporting as forge-parallel.sh's plan ---
forge_profile_py() { PYTHONPATH="$SKILL_DIR/scripts${PYTHONPATH:+:$PYTHONPATH}" python3 -m forge_decide.profiles "$@"; }

OUTPUT=summary
REPO="$PWD"; DWARF=""; QA="opus"; APPROACH=""; YD=""; YQ=""; NATIVE=""; TIMEOUT=""; DRY=0; FAIL_FIRST=0; QA_THR=; QA_TEST_MINS=
FAST_GIVEN=0; FAST_PARSED=""; QA_GIVEN=0; REPO_GIVEN=0; PF_NAME=""; PF_NONE=0; REVIEW_FIXES=""
while [ $# -gt 0 ]; do
  case "$1" in
    --output) OUTPUT="${2:?}"; shift 2 ;;
    --repo)
      # The second one used to win, and the work went into that repository alone.
      [ "$REPO_GIVEN" = 0 ] || [ "$REPO" = "${2:?--repo needs a value}" ] \
        || die "one implementer works in one repository. A goal for several is one run with a task for each: forge run plan --repo '$REPO' --repo '$2' --goal-file FILE"
      REPO="${2:?--repo needs a value}"; REPO_GIVEN=1; shift 2 ;;
    --dwarf)      DWARF="${2:?--dwarf needs a spec}"; shift 2 ;;
    --qa)         QA="${2:?--qa needs a spec}"; QA_GIVEN=1; shift 2 ;;
    --profile)    PF_NAME="${2:?--profile needs a profile name}"; shift 2 ;;
    --no-profile) PF_NONE=1; shift ;;
    --approach)   APPROACH="${2:?--approach needs a file}"; shift 2 ;;
    --yolo-dwarf) YD="--yolo"; shift ;;
    --yolo-qa)    YQ="--yolo"; shift ;;
    --native-review) NATIVE="--native-review"; shift ;;
    --no-ripwire) export FORGE_RIPWIRE=off; shift ;;
    --no-memory)  export FORGE_MEMORY=off; shift ;;
    --timeout)    TIMEOUT="${2:?--timeout needs seconds}"; shift 2 ;;
    --dry-run)    DRY=1; shift ;;
    --fail-first) FAIL_FIRST=1; shift ;;
    --review-fixes)    REVIEW_FIXES=on; shift ;;
    --no-review-fixes) REVIEW_FIXES=off; shift ;;
    --fast)
      [ -n "${2:-}" ] || die "--fast needs a comma list of roles (dwarf, qa, planner, review), all or none"
      forge_fast_parse "$2" solo
      FAST_GIVEN=1
      shift 2 ;;
    --qa-threshold)
      QA_THR="$(printf '%s' "${2:?--qa-threshold needs P0, P1, P2, P3 or none}" | tr 'a-z' 'A-Z')"
      case "$QA_THR" in P0|P1|P2|P3) ;; NONE) QA_THR=none ;; *) die "--qa-threshold must be P0, P1, P2, P3 or none, got '$2'" 2 ;; esac
      shift 2 ;;
    --qa-test-minutes)
      case "${2:-}" in ''|*[!0-9]*) die "--qa-test-minutes needs a non-negative integer, got '${2:-}'" 2 ;; esac
      QA_TEST_MINS="$2"
      shift 2 ;;
    --ui|--no-ui) forge_ui_flag "$1"; shift ;;
    *)
      # `case` is not a loop, so `continue` here belongs to the enclosing while.
      if [ "$JEV_OPTS" = 1 ]; then
        forge_jev_flag "$@"; jev_rc=$?
        case "$jev_rc" in
          0) shift "$JEV_SHIFT"; continue ;;
          2) exit 2 ;;
        esac
      fi
      forge_removed_flag "$1"
      # Solo took these only to route Fractal's child tasks.
      case "$1" in --dwarf-low|--dwarf-medium|--dwarf-high|--retry)
        die "$1 was removed with Fractal in forge $FORGE_FRACTAL_REMOVED_IN: a solo run has one implementer, --dwarf" ;;
      esac
      die "unknown option '$1'" ;;
  esac
done
# A solo run has one run dir and no plan, so the selection is frozen there: an
# explicit retry of the same run dir must not change its mind about Jev.
[ "$JEV_OPTS" = 1 ] && forge_jev_export

case "$OUTPUT" in summary|full) ;; *) die "--output must be summary or full" ;; esac

# A profile (#48) stands in for the flags that were not given. Read and checked here, before the
# model is asked for and before anything is written: an unknown or invalid profile stops the run.
[ -z "$PF_NAME" ] || [ "$PF_NONE" = 0 ] || die "--profile and --no-profile are mutually exclusive"
pf_args=()
[ -z "$PF_NAME" ] || pf_args+=(--profile "$PF_NAME")
[ "$PF_NONE" = 0 ] || pf_args+=(--no-profile)
[ -z "$DWARF" ] || pf_args+=(--given dwarf "--dwarf=$DWARF")
[ "$QA_GIVEN" != 1 ] || pf_args+=(--given qa)
[ -z "$QA_THR" ] || pf_args+=(--given qa_threshold)
[ -z "$TIMEOUT" ] || pf_args+=(--given timeout)
[ "$FAST_GIVEN" != 1 ] || pf_args+=(--given fast)
[ -z "$REVIEW_FIXES" ] || pf_args+=(--given review_fixes)
PF_LINE=""
# A run directory forge has still to make is `-` here. Under the lock this is read again, by then for the
# size of the request that --request gave.
pf_out="$(forge_profile_py solo "${RUN:--}" --repo "$REPO" ${pf_args[@]+"${pf_args[@]}"})" || exit $?
while IFS="$(printf '\t')" read -r pf_key pf_val; do
  pf_val="${pf_val%$'\r'}"   # Python on Windows ends each line but the last with \r\n
  case "$pf_key" in
    dwarf) DWARF="$pf_val" ;;
    qa) QA="$pf_val" ;;
    qa_threshold) QA_THR="$pf_val" ;;
    timeout) TIMEOUT="$pf_val" ;;
    fast) forge_fast_parse "$pf_val" solo; FAST_GIVEN=1 ;;
    review_fixes) REVIEW_FIXES="$pf_val" ;;
    line) PF_LINE="$pf_val" ;;
    # The gates and budget of the copy this run uses, for it and everything it starts.
    decide) [ -z "$pf_val" ] || export FORGE_DECIDE_PROFILE_JSON="$pf_val" ;;
  esac
done <<EOF
$pf_out
EOF

# Forge never picks the model: every dispatch spends the user's quota, and choosing
# for them is not the tool's call.
[ -n "$DWARF" ] || die "--dwarf is required"
[ -d "$REPO" ] || die "--repo '$REPO' is not a directory"
forge_need_repo "$REPO" " — there is no way to capture a diff to review"
if [ "$DRY" != 1 ]; then
  [ -z "$RUN" ] || forge_need_writing "$RUN"
  forge_need_writing_for "$REPO"
fi
if [ -z "$RUN" ]; then
  [ -z "$PF_LINE" ] || echo "$PF_LINE"
  solo_lock --new
fi
mkdir -p "$RUN" || die "cannot create run dir '$RUN'"
[ -n "$REQUEST" ] || [ -s "$RUN/prompt.md" ] || die "no prompt.md in '$RUN' — write the implementation instruction there first, or give the request with --request"

# The run dir must live outside the working tree: anything forge writes inside the
# repo turns up in the dwarf's own diff and reaches QA as if the dwarf wrote it.
case "$(cd "$RUN" && pwd)/" in
  "$(cd "$REPO" && pwd)"/*) die "run dir '$RUN' is inside the repo; put it somewhere else or it lands in the diff" ;;
esac

RUN="$(cd "$RUN" && pwd)"
# A run directory an earlier forge ran under Fractal is read, never run again (#154).
[ "$DRY" = 1 ] || forge_refuse_fractal_run "$RUN" forge-solo.sh
# The frozen copy, atomically. Only the process that holds the run's lock writes it (a refused
# second start, or a dry run, must not change what an active run froze): the first pass above
# only read and checked, and the re-exec under the lock chooses again from the same arguments.
if [ "$DRY" != 1 ] && [ "$(forge_posix_path "${FORGE_SOLO_LOCK:-}")" = "$RUN" ]; then
  forge_profile_py solo "$RUN" --repo "$REPO" --no-validate --write ${pf_args[@]+"${pf_args[@]}"} >/dev/null || exit $?
fi
[ -z "$PF_LINE" ] || [ -n "${FORGE_SOLO_LOCK:-}" ] || echo "$PF_LINE"
# Freeze the selection now that the run dir is real and absolute. A retry of this
# same run dir restores it rather than re-reading whatever flags are passed then.
[ "$JEV_OPTS" = 1 ] && { forge_jev_restore "$RUN" || true; forge_jev_record "$RUN"; }
REPO="$(cd "$REPO" && pwd)"
forge_repo_memory_off "$REPO" && export FORGE_MEMORY=off   # forge setup: memory off here
# Before any decision-model step: the privacy floor and the run budget read these.
[ "$JEV_OPTS" = 1 ] && forge_decide_env "$REPO" "$RUN"
# A dry run needs no lock of its own, but its --request must not replace an active run's prompt.
if { [ "$DRY" != 1 ] && [ "$(forge_posix_path "${FORGE_SOLO_LOCK:-}")" != "$RUN" ]; } || [ -n "$REQUEST" ]; then
  solo_lock "$RUN"
fi
# After the lock re-exec, so the process that dispatches is the one that writes it.
forge_fast_store "$RUN"
RUN_ID="$(basename "$RUN")"
export FORGE_CAPABILITY_CACHE="$RUN/capabilities"
TFLAG=""; [ -n "$TIMEOUT" ] && TFLAG="--timeout $TIMEOUT"
GOAL="$(head -1 "$RUN/goal.txt" 2>/dev/null || true)"

ft_dwarf="$(forge_fast_tier "$RUN" dwarf)"
ft_qa="$(forge_fast_tier "$RUN" qa)"

# The dispatches see a review snapshot, not the repo, so the run dir names it for the dataset.
[ "$DRY" = 1 ] || forge_host_path "$REPO" > "$RUN/repo"
[ "$DRY" = 1 ] || forge_repo_identity "$REPO" "$RUN"
[ "$DRY" = 1 ] || forge_note_origin "$RUN"
# Every real run, --ui or not: forge-ui's view of this repo's runs reads the registry.
[ "$DRY" = 1 ] || forge_ui_register "$RUN"
[ "$DRY" = 1 ] || forge_storage_check "$RUN" "$REPO"
# Recorded before any dispatch: forge-ui opens this dir immediately, and a re-run
# that dies early must not keep showing the previous invocation's verdict.
if [ "$DRY" != 1 ]; then
  trap 'solo_signalled 129' HUP
  trap 'solo_signalled 130' INT
  trap 'solo_signalled 143' TERM
  forge_metric_begin "$RUN" solo
  solo_out="$RUN/solo.out"
  printf '%s\n' RUNNING > "$RUN/status"
  printf '%s\n' "$DWARF" > "$RUN/dwarf.spec"
  printf '%s\n' "$QA" > "$RUN/qa.spec"
  rm -f "$RUN/verdict" "$RUN/dwarf.infra" "$RUN/qa.infra" "$solo_out"
fi

# --- dwarf --------------------------------------------------------------------
# --new-program where the request asked for a whole program when this run began (forge-contract.py): the reviewer, and a
# second start of the same run, find what was built since.
NEW="$(cat "$RUN/new_program" 2>/dev/null \
  || python3 "$SKILL_DIR/scripts/forge-contract.py" new-program --repo "$REPO" --request "$RUN/prompt.md")"
[ "$DRY" = 1 ] || printf '%s\n' "$NEW" > "$RUN/new_program"
/bin/bash "$MEMORY" inject "$REPO" dwarf --run-dir "$RUN" > "$RUN/dwarf.memory"
python3 "$SKILL_DIR/scripts/forge-prompt.py" --requirements "$RUN/prompt.md" --approach "$APPROACH" --memory "$RUN/dwarf.memory" > "$RUN/context.md" || exit 3
# The words of a one-task plan (forge-parallel.sh): what to do, then forge's rules, which also say how to test
# and what to do where the request leaves something open.
{
  cat "$RUN/context.md"
  echo "Implement this task in the repository."
  { [ -z "$APPROACH" ] || [ ! -s "$APPROACH" ]; } || echo "Follow the intended approach unless it is wrong; explain deviations."
  echo; python3 "$SKILL_DIR/scripts/forge-contract.py" dwarf --whole-repo $NEW
  echo; /bin/bash "$MEMORY" note dwarf
} > "$RUN/dwarf.input"

if [ "$DRY" = 1 ]; then
  echo "--- dry run ---"
  [ "$FORGE_UI_WANTED" != 1 ] || note "--ui ignored: a dry run starts no UI"
  /bin/bash "$DISPATCH" dwarf "$DWARF" --repo "$REPO" --run-dir "$RUN" \
    --ripwire-query-file "$RUN/prompt.md" --prompt-file "$RUN/dwarf.input" $YD $TFLAG $ft_dwarf --dry-run
  echo
  echo "qa would be: $QA $NATIVE $YQ"
  echo "dwarf prompt: $RUN/dwarf.input ($(wc -l < "$RUN/dwarf.input" | tr -d ' ') lines)"
  exit 0
fi

forge_metric_phase preflight
solo_doctor() { # solo_doctor <doctor arguments...>: ends the run when that model cannot be started
  local rc=0
  /bin/bash "$DISPATCH" doctor "$@" 2> "$solo_out" || rc=$?
  cat "$solo_out" >&2
  [ "$rc" = 0 ] || exit "$rc"
  rm -f "$solo_out"
}
solo_doctor --spec "$DWARF" --role dwarf $YD $TFLAG $ft_dwarf
solo_doctor --spec "$QA" --role qa $YQ $NATIVE $TFLAG $ft_qa
/bin/bash "$SKILL_DIR/scripts/forge-install-ripwire.sh" || true
# After the lock re-exec, so it runs once per run.
forge_ui_launch "$RUN"
forge_metric_phase snapshot
rm -f "$RUN/changes.diff" "$RUN/reviewed.tree" "$RUN/review.fixes" "$RUN/review.fixes.diff" \
  "$RUN/retry_findings.md" "$RUN/changes.since.diff" "$RUN/changes.since.stat"      # an earlier invocation's
START="$(forge_tree "$REPO")" || die "cannot record starting snapshot" 3
echo "$START" > "$RUN/start.tree"
git -C "$REPO" diff --binary HEAD "$START" -- . ':(exclude).forge' > "$RUN/existing.diff"
forge_metric_phase dispatch
note "dwarf $DWARF in $REPO"
guard_before_dwarf "$REPO" "$RUN"
solo_step /bin/bash "$DISPATCH" dwarf "$DWARF" --repo "$REPO" --run-dir "$RUN" \
  --ripwire-query-file "$RUN/prompt.md" --prompt-file "$RUN/dwarf.input" $YD $TFLAG $ft_dwarf --output "$OUTPUT"
rc=$?
dur_dwarf="$(sed -n 's/^duration_s=//p' "$RUN/dwarf.resolved" 2>/dev/null | tail -1)"
/bin/bash "$MEMORY" record "$REPO" --last "$RUN/dwarf.last" --role dwarf \
  --run-id "$RUN_ID" --model "$DWARF" --run-dir "$RUN" \
  --duration "${dur_dwarf:--}" >/dev/null 2>&1
[ "$rc" = 7 ] && die "the dwarf exceeded its timeout — see $RUN/dwarf.log" 7
[ "$rc" = 8 ] && die "the dwarf hit an infrastructure failure ($(sed -n 's/^class=//p' "$RUN/dwarf.infra" 2>/dev/null | head -1)) — nothing was reviewed; fix the cause and run again (see $RUN/dwarf.infra)" 8
[ "$rc" -ne 0 ] && die "the dwarf dispatch failed — see $RUN/dwarf.log" 4
guard_after_dwarf "$REPO" "$RUN" solo

forge_metric_phase snapshot
# --- the real diff ------------------------------------------------------------
# Diff complete filesystem snapshots; the private index preserves user staging.
END="$(forge_tree "$REPO")" || die "cannot capture implementation" 3
echo "$END" > "$RUN/reviewed.tree"
git -C "$REPO" diff --binary "$START" "$END" -- . ':(exclude).forge' > "$RUN/changes.diff" || die "cannot create diff" 3

# What the reviewer repaired in its own copy, taken into the working tree like the rest of the change: uncommitted,
# and the user's staging as it was. A repair forge refuses leaves the tree alone, and the findings the reviewer had
# marked [FIXED] are open again for the gate, as in a decomposed run (task_take_fixes).
fixed_note=""
repair_read=read      # the first review's: one past the limit is taken too, and read by a second review
solo_take_fixes() {
  local rc state="" tree files lines unread reviewed="$END"
  END=""      # until the repair is captured: a run that ends before that writes down what the files hold (forge_metric_on_exit)
  forge_take_fixes "$REVIEW" "$REPO" "$START" "$reviewed" "$RUN" . "" "$repair_read"; rc=$?
  [ "$rc" != 2 ] || die "could not take the reviewer's fixes from its copy (git or python3 failed) — the dwarf's changes are still in the tree; see $RUN/review.fixes.diff" 3
  [ ! -s "$RUN/review.fixes" ] || read -r state tree files lines unread < "$RUN/review.fixes"
  [ "$state" = taken ] || END="$reviewed"
  case "$state" in
    '') ;;
    taken)
      echo "$tree" > "$RUN/reviewed.tree"
      git -C "$REPO" diff --binary "$START" "$tree" -- . ':(exclude).forge' > "$RUN/changes.diff" \
        && forge_fingerprint "$REPO" > "$RUN/source.fingerprint" || die "cannot create diff" 3
      END="$tree"
      forge_dataset_event review_fixes --dir "$RUN" --set state=taken --set files="$files" --set lines="$lines" \
        ${unread:+--set unread=yes} --file fixes="$RUN/review.fixes.diff"
      fixed_note="the reviewer repaired what it found: $lines line(s) in $files file(s), now in the tree too ($RUN/review.fixes.diff)" ;;
    left)
      forge_dataset_event review_fixes --dir "$RUN" --set state=left --set lines="$tree" --file fixes="$RUN/review.fixes.diff"
      note "files changed in the reviewer's copy ($tree line(s)), but it reported no fix, so they were left there (see $RUN/review.fixes.diff)" ;;
    *)
      state="$(sed -n 's/^refused //p' "$RUN/review.fixes")"
      python3 "$SKILL_DIR/scripts/forge-contract.py" unfix --qa-last "$RUN/qa.last" --why "$state" > "$RUN/.qa.last.tmp" \
        && mv "$RUN/.qa.last.tmp" "$RUN/qa.last" || { rm -f "$RUN/.qa.last.tmp"; die "could not reopen the findings whose fixes were refused ($state)" 3; }
      forge_dataset_event review_fixes --dir "$RUN" --set state=refused --set reason="$state" --file fixes="$RUN/review.fixes.diff"
      fixed_note="not taken from the reviewer: $state ($RUN/review.fixes.diff)" ;;
  esac
  forge_log_fixes "$RUN" "$(( $(grep -c . "$RUN/attempts.tsv" 2>/dev/null || true) + 1 ))"      # this attempt's row comes at the end
}

if [ ! -s "$RUN/changes.diff" ]; then
  # An exit-0 harness with an empty final message and no changes never really ran.
  grep -qx 'class=empty' "$RUN/dwarf.infra" 2>/dev/null && die "the dwarf returned nothing (empty output, no changes) — an infrastructure failure, not a refusal; fix the cause and run again (see $RUN/dwarf.infra)" 8
  # Nor did one its CLI cancelled before it changed anything.
  grep -qx 'class=cancelled' "$RUN/dwarf.infra" 2>/dev/null && die "the dwarf was cancelled by its CLI before it changed anything — an infrastructure failure, not a refusal: $(sed -n 's/^detail=//p' "$RUN/dwarf.infra"); fix the cause and run again (see $RUN/dwarf.infra)" 8
  note "the dwarf produced no changes at all — see $RUN/dwarf.last for what it said"
  role_message "The implementer's report" "$RUN/dwarf.last"
  echo NOCHANGES > "$RUN/verdict"
  exit 5
fi

# Whether the reviewer repairs what it confirms: this invocation's --review-fixes, kept in the run dir. codex's own
# reviewer cannot.
case "$REVIEW_FIXES" in on) : > "$RUN/review_fixes" ;; off) rm -f "$RUN/review_fixes" ;; esac
FIXES=()
[ ! -f "$RUN/review_fixes" ] || [ -n "$NATIVE" ] || FIXES=(--fixes)
# The blocking threshold: this invocation's flag (kept in the run dir), else the file, else P2.
[ -z "$QA_THR" ] || printf '%s\n' "$QA_THR" > "$RUN/qa_threshold"
THR="$(head -1 "$RUN/qa_threshold" 2>/dev/null | tr -d ' \r' | tr 'a-z' 'A-Z')"
case "$THR" in P0|P1|P2|P3) ;; NONE) THR=P3 ;; *) THR="$FORGE_QA_THRESHOLD_DEFAULT" ;; esac

# One review of what the working tree holds: the reviewer's copy, its prompt, what it repaired, and forge's gate on its
# verdict. Ends the run where nothing was judged. The arguments are the prompt's (forge-prompt.py) for a second one.
solo_review() { # solo_review [<forge-prompt.py arguments>...]
  local since=("$@") which=qa still="the dwarf's changes are still"
  [ $# = 0 ] || { which="the review of the reviewer's own repair"; still="the dwarf's changes and that repair are still"; }
  REVIEW="$RUN/review-$(date +%s)-$$"
  FORGE_REVIEW_SNAPSHOT="$REVIEW"          # forge_metric_begin's EXIT trap removes it, whatever the outcome (#139)
  forge_review_snapshot "$REPO" "$START" "$END" "$REVIEW" || die "cannot create review snapshot" 3
  forge_review_deps "$REPO" "$REVIEW" "$RUN/review.deps"
  forge_review_submodules "$REPO" "$REVIEW" "$RUN/review.deps"
  SOURCE_FP="$(forge_fingerprint "$REPO")" || exit 3
  [ "$(forge_tree "$REPO")" = "$END" ] || { echo INVALIDATED > "$RUN/verdict"; die "source changed while preparing QA" 5; }
  printf '%s\n' "$SOURCE_FP" > "$RUN/source.fingerprint"
  # The review snapshot is a commit; the reviewer's untracked leftovers there do not count (#95).
  # The source keeps them: in a solo run the implementer's new files are untracked. A copy that may
  # hold repairs is judged by its tree (forge_take_fixes): nothing compares a fingerprint of it.
  rm -f "$RUN/review.fingerprint"
  if [ "${#FIXES[@]}" = 0 ]; then
    REVIEW_FP="$(forge_fingerprint "$REVIEW" --tracked)" || exit 3
    printf '%s\n' "$REVIEW_FP" > "$RUN/review.fingerprint"
  fi
  forge_metric_phase preparation
  # --- qa -----------------------------------------------------------------------
  rm -f "$RUN/qa.gate" "$RUN/known_issues.md"
  rm -f "$RUN/failfirst.json" "$RUN/failfirst.txt"
  if [ "$FAIL_FIRST" = 1 ]; then
    # Opt-in and advisory: the reviewer reads the evidence; nothing here changes a verdict.
    solo_step forge_fail_first "$REVIEW" "$RUN" "$REPO"
    note "fail-first evidence for the reviewer: $RUN/failfirst.json"
  fi
  # What the change looks like, and what stands out on the page. Codex's own reviewer takes no pictures.
  local qa_images=()
  : > "$RUN/screens.txt"
  if [ -z "$NATIVE" ] && { forge_pages_in "$REPO" || forge_screens_asked "$RUN/prompt.md"; }; then
    solo_step python3 "$SKILL_DIR/scripts/forge-screenshots.py" solo "$REPO" "$START" "$END" "$RUN" \
      > "$RUN/screens.txt" || : > "$RUN/screens.txt"
  fi
  [ ! -s "$RUN/screens.txt" ] || forge_review_images "$RUN/screens"
  /bin/bash "$MEMORY" inject "$REPO" qa --run-dir "$RUN" > "$RUN/qa.memory"
  {
    # A request forge wrote (request.md) is all in prompt.md: its first line, goal.txt, adds nothing.
    python3 "$SKILL_DIR/scripts/forge-prompt.py" --requirements "$RUN/prompt.md" --approach "$APPROACH" --goal "$([ -s "$RUN/request.md" ] || echo "$RUN/goal.txt")" ${since[@]+"${since[@]}"} --memory "$RUN/dwarf.memory" --memory "$RUN/qa.memory"
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part head --kind solo $NEW
    echo
    cat "$RUN/review.deps"
    forge_review_ran "$RUN" "$REPO" "$START" "$END" > "$RUN/ran.txt"
    if [ -s "$RUN/ran.txt" ]; then cat "$RUN/ran.txt"
    elif [ ! -s "$RUN/failfirst.txt" ]; then
      echo "Forge ran no tests of its own on this attempt, so nothing here stands in for yours."
    fi
    echo
    if [ -s "$RUN/failfirst.txt" ]; then cat "$RUN/failfirst.txt"; echo; fi
    if [ -s "$RUN/screens.txt" ]; then cat "$RUN/screens.txt"; echo; fi
    [ -z "$QA_TEST_MINS" ] || printf '%s\n' "$QA_TEST_MINS" > "$RUN/qa_test_minutes"
    _SOLO_TM="$(head -1 "$RUN/qa_test_minutes" 2>/dev/null | tr -d ' \r')"
    _SOLO_TM_FLAG=()
    case "$_SOLO_TM" in ''|*[!0-9]*) ;; *) _SOLO_TM_FLAG=(--test-minutes "$_SOLO_TM") ;; esac
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part tail --kind solo --threshold "$THR" ${_SOLO_TM_FLAG[@]+"${_SOLO_TM_FLAG[@]}"} \
      ${FIXES[@]+"${FIXES[@]}"} --brief "$RUN/prompt.md" --whole-repo
    echo
    # --irreversible-delete: a deleted file shows as a header, not every line it had (one deleted
    # data directory once made a 7.1M-character prompt that the reviewer's CLI refused).
    echo '```diff'; git -C "$REPO" diff --binary --irreversible-delete "$START" "$END" -- . ':(exclude).forge'; echo '```'
    echo; /bin/bash "$MEMORY" note qa
    echo "Place any learning notes before the final FORGE_VERDICT: PASS or FORGE_VERDICT: FAIL line."
    [ "${#FIXES[@]}" = 0 ] || forge_review_said "$RUN"
    forge_quick_review "$QA"
  } > "$RUN/qa.input"

  forge_metric_phase dispatch
  note "qa $QA on $(wc -l < "$RUN/changes.diff" | tr -d ' ') diff lines"
  solo_step /bin/bash "$DISPATCH" qa "$QA" --repo "$REVIEW" --review-base "$(cat "$RUN/review.base")" --run-dir "$RUN" \
    --ripwire-query-file "$RUN/prompt.md" --prompt-file "$RUN/qa.input" $YQ $NATIVE $TFLAG $ft_qa --output "$OUTPUT" \
    ${qa_images[@]+"${qa_images[@]}"} ${FIXES[@]+"${FIXES[@]}"}
  rc=$?
  forge_metric_phase verification
  verdict="$(forge_verdict "$RUN/qa.last" 2>/dev/null)"      # a review that never came left no such file
  [ -n "$NATIVE" ] && verdict=UNKNOWN
  # With --review-fixes a changed copy is the reviewer's repair, which solo_take_fixes judges below.
  if [ "$(forge_fingerprint "$REPO")" != "$SOURCE_FP" ] \
     || { [ "${#FIXES[@]}" = 0 ] && [ "$(forge_fingerprint "$REVIEW" --tracked)" != "$REVIEW_FP" ]; }; then
    echo INVALIDATED > "$RUN/verdict"
    die "source or review artifact changed during QA; review invalidated" 5
  fi
  if [ "$rc" = 0 ] && [ "${#FIXES[@]}" -gt 0 ]; then
    case "$verdict" in PASS|FAIL) solo_take_fixes ;; esac
  fi
  dur_qa="$(sed -n 's/^duration_s=//p' "$RUN/qa.resolved" 2>/dev/null | tail -1)"
  /bin/bash "$MEMORY" record "$REPO" --last "$RUN/qa.last" --role qa \
    --run-id "$RUN_ID" --model "$QA" --verdict "${verdict:-UNKNOWN}" --run-dir "$RUN" \
    --duration "${dur_qa:--}" >/dev/null 2>&1
  [ "$rc" = 7 ] && die "$which exceeded its timeout — $still in the tree; see $RUN/qa.log" 7
  [ "$rc" = 8 ] && die "$which hit an infrastructure failure ($(sed -n 's/^class=//p' "$RUN/qa.infra" 2>/dev/null | head -1)) — $still in the tree and unreviewed; fix the cause and review again (see $RUN/qa.infra)" 8
  [ "$rc" -ne 0 ] && die "$which failed — $still in the tree; see $RUN/qa.log" 4

  # --native-review is codex's own reviewer, which refuses a custom prompt alongside
  # its scope flags — so it never sees the verdict instruction and cannot emit one.
  # Otherwise forge enforces the severity rule itself, as a decomposed task's gate does; a gate
  # that cannot run (no output) keeps the reviewer's verdict.
  gate_note=""
  tests_note="$(forge_tests_note "$RUN/qa.last")"
  [ -z "$tests_note" ] || note "the reviewer's tests did not complete: $tests_note"
  if [ -z "$NATIVE" ]; then
    gate_line="$(python3 "$SKILL_DIR/scripts/forge-contract.py" gate --verdict "${verdict:-UNKNOWN}" \
        --qa-last "$RUN/qa.last" --threshold "$THR" --known-issues "$RUN/known_issues.md" 2>/dev/null)" || gate_line=""
    if [ -n "$gate_line" ]; then
      printf '%s\t%s\n' "$THR" "$gate_line" > "$RUN/qa.gate"
      case "$(printf '%s' "$gate_line" | awk -F'\t' '{print $1}')" in
        accept) verdict=PASS; gate_note=" (accepted with known issues: $RUN/known_issues.md)" ;;
        fail)
          verdict=FAIL
          if [ "$(printf '%s' "$gate_line" | awk -F'\t' '{print $6}')" = tests ]; then
            gate_note=" (the reviewer said PASS, but reported failing tests — forge made it FAIL)"
          else
            gate_note=" (the reviewer said PASS, but listed a CONFIRMED finding at or above the $THR threshold — forge made it FAIL)"
          fi ;;
      esac
    fi
  fi
}

solo_review
# A repair past FORGE_FIX_MAX_LINES does not pass on the word of the reviewer that made it: a second review reads it, in a
# session of its own, as a task's is read (read_repair in forge-lib-task.sh). One more is all: that one may repair up to
# the limit.
first_note="" first_qa=""
if [ "$verdict" = PASS ] && made_on="$(forge_repair_unread "$RUN")"; then
  forge_drop_snapshot "$REVIEW"
  cp "$RUN/review.fixes.diff" "$RUN/changes.since.diff"
  git -C "$REPO" diff --stat "$made_on" "$END" -- . ':(exclude).forge' > "$RUN/changes.since.stat"
  {
    echo 'forge: the reviewer that wrote this fixed the findings marked [FIXED] itself.'
    forge_repair_unread_line "$RUN"
    echo
    cat "$RUN/qa.last"
  } > "$RUN/retry_findings.md"
  note "the reviewer repaired more than goes in unread ($(forge_fix_max_lines) lines), so a second review reads it"
  first_note="${fixed_note% (*} ($RUN/changes.since.diff)" first_qa="${dur_qa:-?} + " fixed_note="" repair_read=""
  solo_review --role qa --retry "$RUN/retry_findings.md" --retry-source repair \
    --retry-diff "$RUN/changes.since.diff" --retry-stat "$RUN/changes.since.stat"
fi
if forge_repair_unread "$RUN" > /dev/null; then
  fixed_note="${first_note:-$fixed_note}; no other reviewer has read that yet" first_note=""
fi
echo "${verdict:-UNKNOWN}" > "$RUN/verdict"

echo
role_message "The implementer's report" "$RUN/dwarf.last"
[ -z "$first_qa" ] || role_message "The first review, whose repair the second one read" "$RUN/retry_findings.md"
role_message "The review" "$RUN/qa.last"
echo "dwarf:  $DWARF   ${dur_dwarf:-?}s"
echo "qa:     $QA   $first_qa${dur_qa:-?}s   verdict: ${verdict:-UNKNOWN}$gate_note"
[ -z "$first_note" ] || echo "fixes:  $first_note, and a second review has read that"
[ -z "$fixed_note" ] || echo "fixes:  $fixed_note"
echo "diff:   $RUN/changes.diff"
echo
if grep -q '^self-commit' "$RUN/guard.txt" 2>/dev/null; then
  echo "The dwarf COMMITTED in $REPO although it was told not to. The review above covers its"
  echo "changes either way. To turn its commit(s) back into uncommitted changes:"
  echo "  git -C $REPO reset --soft $(cat "$RUN/dwarf.head.before" 2>/dev/null)"
  echo "Forge itself committed, pushed and reset nothing."
else
  echo "The changes are UNCOMMITTED in $REPO. Nothing was committed, pushed or reset."
fi
[ ! -s "$RUN/guard.txt" ] || { echo; echo "implementer guard notes:"; sed 's/^/  /' "$RUN/guard.txt"; }
forge_update_notice
