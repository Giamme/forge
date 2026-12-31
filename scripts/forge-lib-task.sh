#!/usr/bin/env bash
# Per-task helpers for forge-parallel.sh: attempt accounting, infrastructure stops,
# QA-only resume, retry preparation, implementer guards, the severity gate and the
# report blocks printed under the results table.
#
# Sourced by forge-parallel.sh, which provides die/note/field/all_ids/task_status and
# SKILL_DIR. Functions only; nothing runs at source time. forge-solo.sh sources it too, for
# the severity gate, the guards and the two below.

# Which repository a task is in, and where the run keeps what of it.
declare -F repos_several >/dev/null || source "${BASH_SOURCE[0]%/*}/forge-lib-repos.sh"

# --- a job that a signal can end --------------------------------------------------
# bash runs a trap only between commands. A script that runs a dispatch in the foreground ends alone
# when it gets a TERM, and leaves the dispatch, its harness and the tools they started at work (#129).
# So a dispatch is started as a job and waited for, and the trap ends the job with all it started.
# A terminal that closes sends its HUP to all of them at once, and a bash in the middle ends of that before what it waits for:
# nobody would find the dispatch below it then. So the job ignores HUP, and the trap tells it.

# Waits for a background job and, when a trapped signal ends the wait early, waits again
# until the job is gone; its exit code is left in run_rc.
run_wait() { # run_wait <pid>
  run_rc=0
  wait "$1" || run_rc=$?
  while kill -0 "$1" 2>/dev/null; do run_rc=0; wait "$1" || run_rc=$?; done
}

# The same on Windows, by Git Bash's own list. A program that takes another's place there (exec) is a new one to Windows, which
# names a parent that has ended: a dispatch below a retry was not found, and went on. The shells are told, and end what they
# started; what is there after 20 seconds is ended by force.
forge_stop_shells() { # forge_stop_shells <pid>
  local pid pids left="" until=$((SECONDS + 20))
  pids="$(ps -ef 2>/dev/null | awk -v root="$1" '{ pids[NR] = $2; above[$2] = $3 } END {
    below[root] = 1; print root
    do { more = 0
      for (i = 1; i <= NR; i++) if (!(pids[i] in below) && (above[pids[i]] in below)) { below[pids[i]] = 1; print pids[i]; more = 1 }
    } while (more) }')"
  for pid in $pids; do forge_runs_native "$pid" || kill -TERM "$pid" 2>/dev/null; done
  while :; do
    left=""
    for pid in $pids; do ! kill -0 "$pid" 2>/dev/null || left="$left $pid"; done
    [ -n "$left" ] && [ "$SECONDS" -lt "$until" ] || break
    sleep 0.2
  done
  for pid in $left; do forge_kill "$pid" KILL; done
}

# TERM to the job and everything below it (forge-guard.py stop-tree, which reads ps itself), then a
# bounded wait while each dispatch's EXIT trap stops its harness and reaps what it started: about 1 s
# plus its ~6 s reap. What still runs then is killed, and the guard's backstop runs on any harness
# record a dispatch left behind in the task's or the run's directory, as the scheduler's does.
forge_stop_tree() { # forge_stop_tree <job pid> [task or run dir]
  local record
  if forge_is_windows; then forge_stop_shells "$1"
  else python3 "$SKILL_DIR/scripts/forge-guard.py" stop-tree "$1" --wait 20 >/dev/null 2>&1 || kill -TERM "$1" 2>/dev/null; fi
  [ -n "${2:-}" ] || return 0
  for record in "$2/dwarf.harness" "$2/qa.harness"; do
    [ ! -e "$record" ] || python3 "$SKILL_DIR/scripts/forge-guard.py" stop "$record" >/dev/null 2>&1
  done
}

# --- attempt log ----------------------------------------------------------------
# One row per do_task entry: epoch, attempt number, resulting status, infra class, and the
# implementer spec the attempt ran (the escalation policy counts failures per model, and
# the dwarf column is rewritten before the next attempt begins).
# `attempt` itself only counts attempts that were really spent (an infrastructure stop
# refunds it), so this file is the audit trail of what happened, including the refunds.
record_attempt() { # record_attempt <plan> <id>
  local tdir="$1/tasks/$2" cls=""
  [ "$(task_status "$1" "$2")" = BLOCKED ] && return 0   # never started: nothing to audit
  # Implemented, awaiting its group's review (#140): no review judged this attempt yet. The row is
  # written when the group verdict judges it (record_judged_attempt).
  [ "$(task_status "$1" "$2")" = IMPLEMENTED ] && return 0
  [ "$(task_status "$1" "$2")" = INFRA ] && cls="$(sed -n 's/^class=//p' "$tdir/infra.txt" 2>/dev/null | head -1)"
  # A send-back that no reviewer judged keeps the task status FAIL; attempts.tsv names its kind.
  local st; st="$(task_status "$1" "$2")"
  if [ -f "$tdir/bounced" ]; then st=BOUNCED
  elif [ -f "$tdir/message.failed" ]; then st=INCOMPLETE
  elif [ -f "$tdir/cutoff.failed" ]; then st=CUTOFF; fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$(cat "$tdir/attempt" 2>/dev/null || echo 0)" \
    "$st" "$cls" "$(field "$1/tasks.tsv" "$2" dwarf)" >> "$tdir/attempts.tsv"
}

# The row a group verdict writes for a member's attempt (#140), in record_attempt's format, with the
# status the verdict gave it and the attempt the member is on now.
record_judged_attempt() { # record_judged_attempt <plan> <id> <status>
  local tdir="$1/tasks/$2"
  printf '%s\t%s\t%s\t%s\t%s\n' "$(date +%s)" "$(cat "$tdir/attempt" 2>/dev/null || echo 0)" \
    "$3" "" "$(field "$1/tasks.tsv" "$2" dwarf)" >> "$tdir/attempts.tsv"
}

# Whether anybody judged the attempt before this one: its row says how it ended. One that forge itself could not finish (a disk
# that was full, git that failed), that was stopped, or whose review came to no verdict that counts says so there, or has no row.
attempt_judged() { # attempt_judged <tdir> <this attempt's number>
  case "$(awk -F'\t' -v n="$2" '$2 + 0 == n - 1 { st = $3 } END { print st }' "$1/attempts.tsv" 2>/dev/null)" in
    ''|ERROR|TIMEOUT|PENDING|RUNNING|REVIEWING|INTERRUPTED|UNKNOWN|INVALIDATED) return 1 ;;
  esac
}

# What follows every attempt that was judged: the escalation check, then the decision a FAIL may stop
# for. do_task runs it after its own attempt, and a group verdict runs it after judging a member's.
# An IMPLEMENTED or STALE attempt was not judged, so neither step runs for it.
post_attempt() { # post_attempt <plan> <id>
  local crc=0 stop_before
  [ "$(task_status "$1" "$2")" = IMPLEMENTED ] && return 0
  # A STALE attempt (its prompt changed while it ran, #150) was not judged and spends nothing.
  [ "$(task_status "$1" "$2")" = STALE ] && return 0
  # A FAIL whose every blocking finding needs a file this task does not declare is the plan's fault (#149):
  # stop for a decision now, before the escalation check can write a marker for a model that cannot help.
  if outside_stop_check "$1" "$2"; then
    python3 "$SKILL_DIR/scripts/forge-ledger.py" append "$1" "$2" >/dev/null 2>&1 \
      || note "$2: could not add this review to the findings ledger"
    # A write that fails leaves the task FAIL. Continuing would append this review to the
    # ledger again and let the escalation check mark a model that cannot fix the plan.
    stop_for_decision "$1" "$2" plan || return 1
    return 0
  else
    rm -f "$1/tasks/$2/outside.json"
  fi
  # The retry policy's state (escalation.next or escalation.stop), decided now rather than
  # at the next retry so a spent retry budget still reports it and the scheduler sees it.
  stop_before="$(cat "$1/tasks/$2/escalation.stop" 2>/dev/null)"
  python3 "$SKILL_DIR/scripts/forge-route.py" escalation --plan "$1" --task "$2" --check \
    --qa-only-next "$(qa_only_next_flag "$1" "$2")" >/dev/null 2>&1 || crc=$?
  # A FAIL that does not converge, or that the policy could not move to a stronger model, waits
  # for a person (NEEDS_DECISION). attempts.tsv was written above and keeps FAIL.
  decision_after_attempt "$1" "$2" "$stop_before" "$crc"
}

# Whether the last review's every blocking finding needs a file outside the task (#149). 0 only when the
# task is FAIL on a real review, at least one finding blocks at the task's threshold, each of those carries
# {outside=...}, and no path it names is declared by the task itself. Writes tasks/<id>/outside.json: the
# paths, who declares them, and what changed them since (forge_outside.py). Any tool error returns non-zero
# and writes nothing.
outside_stop_check() { # outside_stop_check <plan> <id>
  [ "$(task_status "$1" "$2")" = FAIL ] || return 1
  outside_report "$1" "$2" >/dev/null
}

# The same for a task that has stopped for it already. Prints `overtaken` when the files that the review asks
# for have changed on the integration branch since (overtaken_task).
outside_report() { # outside_report <plan> <id>
  local tdir="$1/tasks/$2" thr
  [ -s "$tdir/qa.last" ] || return 1
  case "$(forge_verdict "$tdir/qa.last" 2>/dev/null)" in PASS|FAIL) ;; *) return 1 ;; esac
  thr="$(qa_threshold_for "$1" "$2")" || return 1
  python3 "$SKILL_DIR/scripts/forge-contract.py" outside --qa-last "$tdir/qa.last" --threshold "$thr" 2>/dev/null |
    python3 "$SKILL_DIR/scripts/forge_outside.py" "$1" "$2" 2>/dev/null
}

# --- infrastructure stops -------------------------------------------------------
# A dispatch that failed because of quota, auth, a rate limit, the network or empty
# output says nothing about the work. The task is marked INFRA and the attempt is not
# spent. A dwarf-stage stop refunds the counter; a QA-stage stop leaves the dwarf's
# committed work intact, so a `resume` marker makes the next entry re-run QA only.
infra_stop() { # infra_stop <tdir> <id> <role> <attempt>
  local tdir="$1" id="$2" role="$3" attempt="$4" cls
  cp "$tdir/$role.infra" "$tdir/infra.txt" 2>/dev/null || : > "$tdir/infra.txt"
  printf 'stage=%s\n' "$role" >> "$tdir/infra.txt"
  cls="$(sed -n 's/^class=//p' "$tdir/infra.txt" | head -1)"
  echo INFRA > "$tdir/status"
  if [ "$role" = dwarf ]; then
    [ "$attempt" -gt 0 ] && echo $((attempt - 1)) > "$tdir/attempt"
    rm -f "$tdir/resume"
  else
    echo qa > "$tdir/resume"
  fi
  note "$id: $role dispatch hit an infrastructure failure (${cls:-unknown}) — no attempt spent; re-run to resume"
}

# True when the worktree is still exactly what was reviewed. Reads and deletes nothing:
# the reviewed commit, the fingerprint and changes.diff are present, and the worktree's
# HEAD and fingerprint equal them.
reviewed_state_matches() { # reviewed_state_matches <tdir> <wt>
  local tdir="$1" wt="$2"
  [ -s "$tdir/reviewed.commit" ] && [ -s "$tdir/source.fingerprint" ] && [ -s "$tdir/changes.diff" ] || return 1
  [ -e "$wt/.git" ] || return 1
  [ "$(git -C "$wt" rev-parse HEAD 2>/dev/null)" = "$(cat "$tdir/reviewed.commit")" ] || return 1
  [ "$(forge_fingerprint "$wt")" = "$(cat "$tdir/source.fingerprint")" ]
}

# True when the run stopped during the review of the task's last attempt (#146): reviewed.commit is
# that attempt's commit ("forge(<id>) attempt N: ..."), N is the attempt counter, and attempts.tsv
# has no row for N, since a row is written only when an attempt ends. Its code was never judged, so
# what it needs is the review, not a new implementer that keeps the code and is then refused as
# "identical to the previous attempt".
unjudged_attempt_commit() { # unjudged_attempt_commit <plan> <tdir>
  local plan="$1" tdir="$2" commit n subject
  [ -s "$tdir/reviewed.commit" ] || return 1
  commit="$(cat "$tdir/reviewed.commit")"
  n="$(tr -d '[:space:]' < "$tdir/attempt" 2>/dev/null)"
  case "$n" in ''|*[!0-9]*|0) return 1 ;; esac
  subject="$(git -C "$(cat "$(repos_task_home "$plan" "$(basename "$tdir")")/repo" 2>/dev/null)" log -1 --format=%s "$commit" 2>/dev/null)" || return 1
  case "$subject" in "forge($(basename "$tdir")) attempt $n: "*) ;; *) return 1 ;; esac
  ! awk -F'\t' -v n="$n" '$2 == n { found = 1 } END { exit !found }' "$tdir/attempts.tsv" 2>/dev/null
}

# A QA-only resume is trusted only while the worktree is still exactly what was
# reviewed. Anything else clears the marker and the full path runs.
resume_valid() { # resume_valid <tdir> <wt>
  [ "$(cat "$1/resume" 2>/dev/null)" = qa ] || return 1
  reviewed_state_matches "$1" "$2"
}

# The next entry's kind, decided before it starts with the test do_task_body applies
# (resume_valid): true when it only re-runs QA. A marker the worktree no longer matches is
# cleared here, so whoever prepares the entry and do_task_body agree that it is a full one.
resume_check() { # resume_check <plan> <id>
  local tdir="$1/tasks/$2" root
  [ -f "$tdir/resume" ] || return 1
  root="$(cat "$(repos_task_home "$1" "$2")/wt_root" 2>/dev/null)"
  [ -n "$root" ] && resume_valid "$tdir" "$root/$2" && return 0
  rm -f "$tdir/resume"
  note "$2: the saved review state no longer matches the worktree — the next attempt runs the full task"
  return 1
}

# --- escalation pin -------------------------------------------------------------
# A human's one-shot choice of the model for a task's next full retry:
# tasks/<id>/escalation.pin holds one dwarf spec (written by `forge control pin`). The
# retry claims it with an atomic rename so a writer replacing it meanwhile never races the
# read, and settles the claim once tasks.tsv and escalations.tsv are written.
# --- Fractal, removed in forge 0.23 (#154): the removal note and old-record compatibility ----
# A plan or solo directory whose fractal-selection.json says enabled ran under Fractal. It stays
# readable from what forge recorded; nothing runs, retries or resumes it.
FORGE_FRACTAL_REMOVED_IN=0.23
forge_plan_was_fractal() { # forge_plan_was_fractal <plan or solo dir>
  [ -e "$1/fractal-selection.json" ] || return 1
  python3 "$SKILL_DIR/scripts/forge_legacy.py" was-fractal "$1"
}

# Refuses (exit 3) to run, retry or resume a directory that ran under Fractal.
forge_refuse_fractal_run() { # forge_refuse_fractal_run <plan or solo dir> <what the command is, e.g. run>
  forge_plan_was_fractal "$1" || return 0
  die "$2: $1 was made with Fractal, which forge $FORGE_FRACTAL_REMOVED_IN removed: it can still be read (forge runs, forge-ui) but not run, retried or resumed. Start a new run for the work that is left." 3
}

# A removed Fractal option exits 2 with one line. Returns 1 for any other argument.
forge_removed_flag() { # forge_removed_flag <argument>
  case "$1" in
    --fractal|--no-fractal|--fractal-*) ;;
    *) return 1 ;;
  esac
  printf 'forge: %s was removed with Fractal in forge %s. Task decomposition is native now: see --decompose-level and docs/decomposed-runs.md\n' "$1" "$FORGE_FRACTAL_REMOVED_IN" >&2
  exit 2
}

# The plan's dwarf tier pools: dwarf-routing.json, or the file a plan made before 0.23 has.
forge_pools_file() { # forge_pools_file <plan>
  if [ ! -e "$1/dwarf-routing.json" ] && [ -e "$1/fractal-routing.json" ]; then
    printf '%s\n' "$1/fractal-routing.json"
  else
    printf '%s\n' "$1/dwarf-routing.json"
  fi
}

# --- fast service tier (--fast, #68) ---------------------------------------------------
# A plan or solo run keeps the roles that should ask for the fast tier in <dir>/fast,
# one role per line, in the order dwarf, qa, planner, review. Specs never change: the
# dispatch and its preflight doctor get `--service-tier fast` only for a listed role.
#
# forge_fast_parse sets FAST_PARSED (dynamic scope: the caller's local, when it has one)
# to `none` or the roles. forge_fast_store writes that when --fast was given this time;
# a re-plan that omits the flag leaves the file alone.
forge_fast_parse() { # forge_fast_parse <roles> <plan|solo>
  local raw="$1" mode="$2" token rest seen="" w more=0
  # Trim the ends only. A space inside a token is part of it: "dwa rf" is not the
  # role dwarf, and deleting every space would turn that typo into a billed role.
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"
  [ -n "$raw" ] || die "--fast needs a comma list of roles (dwarf, qa, planner, review), all or none"
  case "$mode" in
    plan|solo) ;;
    *) die "--fast: internal mode '$mode'" ;;
  esac
  case "$raw" in
    none) FAST_PARSED=none; return 0 ;;
    all)
      # `all` is the four plan roles. A solo run has no planner or review, so it cannot
      # mean the same thing there; the user names dwarf and qa instead.
      if [ "$mode" = solo ]; then
        die "--fast: 'all' includes planner and review, which a solo run does not dispatch (expected dwarf, qa or none)"
      fi
      FAST_PARSED="dwarf
qa
planner
review"
      return 0 ;;
  esac
  rest="$raw"
  while true; do
    token="${rest%%,*}"
    token="${token#"${token%%[![:space:]]*}"}"
    token="${token%"${token##*[![:space:]]}"}"
    # A trailing comma is an empty role (`dwarf,`), so the loop must visit that field too.
    case "$rest" in
      *,*) rest="${rest#*,}"; more=1 ;;
      *) rest=""; more=0 ;;
    esac
    if [ -z "$token" ]; then
      if [ "$mode" = solo ]; then
        die "--fast: '' is not a role of a solo run (expected dwarf, qa or none)"
      fi
      die "--fast: '' is not a role (expected dwarf, qa, planner, review, all or none)"
    fi
    if [ "$token" = all ] || [ "$token" = none ]; then
      die "--fast: '$token' must be the whole value, not combined with other roles"
    fi
    case "$mode" in
      solo) case "$token" in dwarf|qa) ;; *) die "--fast: '$token' is not a role of a solo run (expected dwarf, qa or none)" ;; esac ;;
      *) case "$token" in dwarf|qa|planner|review) ;; *) die "--fast: '$token' is not a role (expected dwarf, qa, planner, review, all or none)" ;; esac ;;
    esac
    case " $seen " in
      *" $token "*) ;;
      *) seen="$seen $token" ;;
    esac
    [ "$more" = 1 ] || break
  done
  # Canonical order, whatever order the user typed. A solo run never stores planner or review.
  FAST_PARSED=""
  for w in dwarf qa planner review; do
    [ "$mode" = solo ] && case "$w" in planner|review) continue ;; esac
    case " $seen " in
      *" $w "*)
        if [ -n "$FAST_PARSED" ]; then FAST_PARSED="$FAST_PARSED
$w"
        else FAST_PARSED="$w"; fi ;;
    esac
  done
}

forge_fast_store() { # forge_fast_store <dir> — honour FAST_GIVEN / FAST_PARSED from the caller
  [ "${FAST_GIVEN:-0}" = 1 ] || return 0
  if [ "$FAST_PARSED" = none ]; then
    rm -f "$1/fast"
  else
    printf '%s\n' "$FAST_PARSED" > "$1/fast" || die "could not write $1/fast"
  fi
}

# Prints `--service-tier fast` when <role> is listed in <dir>/fast, and nothing otherwise.
forge_fast_tier() { # forge_fast_tier <dir> <role>
  local line found=0
  [ -f "$1/fast" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    if [ "$line" = "$2" ]; then found=1; break; fi
  done < "$1/fast"
  [ "$found" = 1 ] || return 0
  printf '%s %s\n' --service-tier fast
}

# The pin's spec: the first line, trimmed, a single token (it lands in a TSV column).
# Prints nothing when the file is not a regular file or holds no usable spec.
pin_spec() { # pin_spec <file>
  local spec
  [ -f "$1" ] && [ ! -L "$1" ] || return 0
  spec="$(head -n 1 "$1" 2>/dev/null | tr -d '\r')"
  spec="${spec#"${spec%%[![:space:]]*}"}"; spec="${spec%"${spec##*[![:space:]]}"}"
  case "$spec" in ''|-|UNASSIGNED|*[[:space:][:cntrl:]]*) return 0 ;; esac
  printf '%s\n' "$spec"
}

# claim_pin <tdir> -> prints the spec and returns 0 when a pin was claimed; the file is
# then escalation.pin.applying until settle_pin. A pin with no usable spec is dropped.
# The claim is a bare rename(2), not mv: mv moves a file INTO a destination that is a
# directory or a symlink to one (BSD mv has no -T), which could carry the pin out of the
# plan. rename replaces a stale file or symlink named .applying and fails on a directory,
# and then the pin stays where it is for a later retry.
claim_pin() {
  local tdir="$1" spec
  [ -f "$tdir/escalation.pin" ] && [ ! -L "$tdir/escalation.pin" ] || return 1
  if ! python3 -c 'import os, sys; os.rename(sys.argv[1], sys.argv[2])' \
      "$tdir/escalation.pin" "$tdir/escalation.pin.applying" 2>/dev/null; then
    [ -e "$tdir/escalation.pin" ] && \
      note "$(basename "$tdir"): could not claim the escalation pin (escalation.pin.applying is in the way) — leaving it in place"
    return 1
  fi
  spec="$(pin_spec "$tdir/escalation.pin.applying")"
  if [ -z "$spec" ]; then
    rm -f "$tdir/escalation.pin.applying"
    note "$(basename "$tdir"): the escalation pin holds no usable spec — dropped"
    return 1
  fi
  printf '%s\n' "$spec"
}

# settle_pin <tdir> done|restore. Done deletes the claim. Restore gives the pin back unless
# a new one appeared meanwhile (hard link: it fails if the target exists, so a pin written
# during the application is never overwritten); that newer pin is the one for the next retry.
# python3, like claim_pin's rename: forge already requires it, and `ln` is one tool more.
settle_pin() {
  local tdir="$1"
  [ "$2" = restore ] && python3 -c 'import os, sys; os.link(sys.argv[1], sys.argv[2])' \
    "$tdir/escalation.pin.applying" "$tdir/escalation.pin" 2>/dev/null
  rm -f "$tdir/escalation.pin.applying"
  return 0
}

# True when the task's next retry only re-runs QA: a `resume` marker (a QA-stage infrastructure
# stop), or a verdict-less review of committed work, which prepare_retry turns into the marker
# but has not yet when the run summary is printed. Such a retry leaves a pin in place.
# Both are believed only while the worktree is still what was reviewed — the comparison
# resume_valid uses, and the marker prepare_retry is about to write gets the same test.
# This never deletes the marker; resume_check owns that.
qa_only_next() { # qa_only_next <plan> <id>
  local tdir="$1/tasks/$2" root="" wt=""
  root="$(cat "$(repos_task_home "$1" "$2")/wt_root" 2>/dev/null)"
  [ -n "$root" ] && wt="$root/$2"
  if [ "$(cat "$tdir/resume" 2>/dev/null)" = qa ]; then
    [ -n "$wt" ] && reviewed_state_matches "$tdir" "$wt"
    return
  fi
  case "$(task_status "$1" "$2")" in UNKNOWN|INVALIDATED) ;; *) return 1 ;; esac
  if [ -s "$tdir/reviewed.commit" ]; then
    [ -n "$wt" ] && reviewed_state_matches "$tdir" "$wt"
    return
  fi
  return 1
}

qa_only_next_flag() { # qa_only_next_flag <plan> <id> -> yes | no, for `escalation --check`
  if qa_only_next "$1" "$2"; then printf 'yes\n'; else printf 'no\n'; fi
}

# tasks/<id>/escalations.tsv, probed and appended the way forge-control writes a plan file
# (forge-route.py record loads that code): every component below the plan is a real
# directory, and the file is absent or a regular file. A symlink at any level is a refusal.
escalation_record_ok() { # escalation_record_ok <plan> <id>
  python3 "$SKILL_DIR/scripts/forge-route.py" record --plan "$1" --task "$2" --probe
}

escalation_record_line() { # escalation_record_line <plan> <id> <line>
  python3 "$SKILL_DIR/scripts/forge-route.py" record --plan "$1" --task "$2" --line "$3"
}

# tasks/<id>/lateral.tsv, probed and appended the same way (forge-route.py lateral).
lateral_record_ok() { # lateral_record_ok <plan> <id>
  python3 "$SKILL_DIR/scripts/forge-route.py" lateral --plan "$1" --task "$2" --probe
}

lateral_record_line() { # lateral_record_line <plan> <id> <line>
  python3 "$SKILL_DIR/scripts/forge-route.py" lateral --plan "$1" --task "$2" --line "$3"
}

# Writes the task's implementer column in tasks.tsv: a temp file, then a rename.
set_dwarf() { # set_dwarf <plan> <id> <spec>
  awk -F'\t' -v OFS='\t' -v id="$2" -v dw="$3" \
    '$0 !~ /^#/ && $1==id { $5=dw } { print }' "$1/tasks.tsv" > "$1/.tasks.tsv.retry" \
    && mv "$1/.tasks.tsv.retry" "$1/tasks.tsv"
}

# The same for the reviewer column (6) in tasks.tsv.
set_qa() { # set_qa <plan> <id> <spec>
  awk -F'\t' -v OFS='\t' -v id="$2" -v qa="$3" \
    '$0 !~ /^#/ && $1==id { $6=qa } { print }' "$1/tasks.tsv" > "$1/.tasks.tsv.retry" \
    && mv "$1/.tasks.tsv.retry" "$1/tasks.tsv"
}

# --- retry preparation ----------------------------------------------------------
# Carries the last review's report forward as the findings of the next attempt, and records
# which commit that report judged (what reviewed.commit holds now, since qa.last is that
# review's). The two are written together: the commit first, so a report never sits beside a
# commit that belongs to an older one. Repeating the call writes the same bytes.
carry_findings() { # carry_findings <tdir>
  local tdir="$1"
  if [ -s "$tdir/reviewed.commit" ]; then
    cp "$tdir/reviewed.commit" "$tdir/.retry_findings.commit.tmp" \
      && mv "$tdir/.retry_findings.commit.tmp" "$tdir/retry_findings.commit"
  else
    rm -f "$tdir/retry_findings.commit" "$tdir/retry_findings.source"
  fi
  # The reviewer session that wrote these findings, and what it ran as, kept beside them for a
  # plan with --reviewer-session. Removed first, so an older session never sits next to newer
  # findings; a review that left no session leaves none here.
  rm -f "$tdir/retry_findings.session" "$tdir/retry_findings.resolved" "$tdir/retry_findings.fixes.diff"
  carry_implementer_session "$tdir"
  printf 'review\n' > "$tdir/retry_findings.source"
  local gthr='' gdec='' greason='' failed_names=''
  if [ -f "$tdir/qa.gate" ]; then
    IFS="$(printf '\t')" read -r gthr gdec _ _ _ _ greason < "$tdir/qa.gate" || true
  fi
  if [ "${gdec:-}" = fail ]; then
    # forge, not the reviewer, failed this attempt: say so above the copied report.
    if [ "${greason:-}" = tests ]; then
      failed_names="$(python3 "$SKILL_DIR/scripts/forge-contract.py" tests --failed --qa-last "$tdir/qa.last" 2>/dev/null || true)"
      if [ -n "$failed_names" ] && [ "$failed_names" != FAILED ]; then
        { printf "forge: the reviewer's verdict was PASS, but it reported failing tests (%s), so forge failed the attempt. Fix those failing tests, except any that the task says to leave as it is.\n\n" "$failed_names"
          cat "$tdir/qa.last"; } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
      else
        { printf "forge: the reviewer's verdict was PASS, but it reported failing tests, so forge failed the attempt. Fix those failing tests, except any that the task says to leave as it is.\n\n"
          cat "$tdir/qa.last"; } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
      fi
    else
      { printf "forge: the reviewer's verdict was PASS, but this report lists CONFIRMED findings at or above the \`%s\` blocking threshold, so forge failed the attempt. Fix those findings.\n\n" "$gthr"
        cat "$tdir/qa.last"; } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
    fi
  else
    cp "$tdir/qa.last" "$tdir/retry_findings.md"
  fi
  # --review-fixes: the retry starts from the reviewer's repair, and only what it left open is to do. One that nobody
  # else has read is among the changes since that review, for the next reviewer.
  if grep -q '^taken ' "$tdir/review.fixes" 2>/dev/null; then
    { printf 'forge: the reviewer fixed the findings marked [FIXED] itself, and its changes are committed in your working tree. Address the ones still open.\n'
      forge_repair_unread_line "$tdir"; printf '\n'
      cat "$tdir/retry_findings.md"; } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
    local made_on
    if made_on="$(forge_repair_unread "$tdir")"; then printf '%s\n' "$made_on" > "$tdir/retry_findings.commit"; fi
  # A repair that forge did not take, for its size say, is still work done: the retry reads it instead of doing it
  # again. Only where the copy held other work is what changed there no repair of this one.
  elif awk '/^refused / && !/no longer holds the reviewed change/ {found=1} END {exit !found}' "$tdir/review.fixes" 2>/dev/null \
      && [ -s "$tdir/review.fixes.diff" ] && cp "$tdir/review.fixes.diff" "$tdir/retry_findings.fixes.diff" 2>/dev/null; then
    { printf "forge: the changes the reviewer made to repair these findings are in %s, as a diff on top of the work it reviewed. Take over what is right of them and belongs to this task instead of writing it again: all of it is reviewed once more.\n\n" "$tdir/retry_findings.fixes.diff"
      cat "$tdir/retry_findings.md"; } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
  fi
  [ ! -f "$tdir/qa.session" ] || cp "$tdir/qa.session" "$tdir/retry_findings.session" 2>/dev/null || true
  [ ! -f "$tdir/qa.resolved" ] || cp "$tdir/qa.resolved" "$tdir/retry_findings.resolved" 2>/dev/null || true
}

# The work that was reviewed is to be reviewed once more, with no implementer between (do_task): the findings of its last
# review go with it, under words of their own from stdin, since those of carry_findings are for an implementer. That
# review does not count, so the status is INVALIDATED, which a later run takes up as this same review.
review_once_more() { # review_once_more <tdir> <overtaken|repair> [<the commit that review was given>] < words
  local tdir="$1"
  carry_findings "$tdir"
  { cat; printf '\n'; cat "$tdir/qa.last"; } > "$tdir/.retry_findings.md.tmp" \
    && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md" && printf '%s\n' "$2" > "$tdir/retry_findings.source" || return 1
  rm -f "$tdir/retry_findings.commit" "$tdir/retry_findings.fixes.diff"
  [ -z "${3:-}" ] || printf '%s\n' "$3" > "$tdir/retry_findings.commit" || return 1
  echo review > "$tdir/invalidated.reason" && echo qa > "$tdir/resume" && echo INVALIDATED > "$tdir/status"
}

# A task passed, and its reviewer had repaired more of it than goes in unread (FORGE_FIX_MAX_LINES): prepares the review
# that reads the repair, which is told apart as what changed since the first one. The reader runs another model than
# the reviewer that wrote it, where the pool has one (qa.once, for this review alone), and never that reviewer's session.
# A task that failed needs no such review: its next attempt is reviewed as a whole. 1 when there is nothing to read.
read_repair() { # read_repair <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" from
  from="$(forge_repair_unread "$tdir")" || return 1
  { echo 'forge: the reviewer that wrote this fixed the findings marked [FIXED] itself.'; forge_repair_unread_line "$tdir"; } |
    review_once_more "$tdir" repair "$from" || { echo ERROR > "$tdir/status"; note "$id: could not prepare the review of the repair"; return 0; }
  rm -f "$tdir/retry_findings.session" "$tdir/retry_findings.resolved" "$tdir/qa.once"
  python3 "$SKILL_DIR/scripts/forge-route.py" qa-fallback --plan "$PLAN" --task "$id" --repair > "$tdir/qa.once" 2>/dev/null \
    || rm -f "$tdir/qa.once"
  note "$id: that is more than goes in unread ($(forge_fix_max_lines) lines), so $(cat "$tdir/qa.once" 2>/dev/null || echo 'a second review') reads it before it merges"
}

# The retry findings of an attempt forge sent back without a review: <file> (prereview.md,
# bounce.md or message.md) is copied to retry_findings.md and <source> names where it came from.
# They are kept against the commit they were written about, and no reviewer session goes with them.
# With `keep`, retry_findings.commit stays as it is: a bounce's findings are the last review's,
# and its reviewed.commit is the bounced attempt's, which nobody reviewed.
carry_sent_back() { # carry_sent_back <tdir> <file> <source> [keep]
  local tdir="$1" file="$2" source="$3" keep="${4:-}"
  if [ "$keep" = keep ]; then
    :
  elif [ -s "$tdir/reviewed.commit" ]; then
    cp "$tdir/reviewed.commit" "$tdir/.retry_findings.commit.tmp" \
      && mv "$tdir/.retry_findings.commit.tmp" "$tdir/retry_findings.commit"
  else
    rm -f "$tdir/retry_findings.commit" "$tdir/retry_findings.source"
  fi
  rm -f "$tdir/retry_findings.session" "$tdir/retry_findings.resolved"
  carry_implementer_session "$tdir"
  printf '%s\n' "$source" > "$tdir/.retry_findings.source.tmp" && mv "$tdir/.retry_findings.source.tmp" "$tdir/retry_findings.source"
  cp "$tdir/$file" "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md"
}

# The failing tests and the end of their output (#85).
carry_prereview() { carry_sent_back "$1" prereview.md prereview; }   # carry_prereview <tdir>
# The blocking findings a retry left unaddressed (#43).
carry_bounce() { carry_sent_back "$1" bounce.md bounce keep; }       # carry_bounce <tdir>
# What the implementer's final message said about not finishing (#44).
carry_message() { carry_sent_back "$1" message.md message; }         # carry_message <tdir>
# That the implementer ran out of output room before it wrote anything, and how to avoid it (#277).
carry_cutoff() { carry_sent_back "$1" cutoff.md cutoff; }            # carry_cutoff <tdir>

# An implementer that stopped at its output limit with an empty diff (#277): FAIL with no review and
# no noretry, so --retry-failed and the escalation policy apply as to any failed attempt. cutoff.md
# is what the next attempt is told; the findings this attempt was sent go on with it, as a bounce
# keeps them.
send_back_cutoff() { # send_back_cutoff <tdir> <id>
  local tdir="$1" id="$2" detail
  detail="$(sed -n 's/^detail=//p' "$tdir/dwarf.cutoff" | head -1)"
  {
    echo "forge: your previous attempt stopped at the model's output limit before it wrote anything${detail:+ ($detail)}."
    echo "Nothing was saved: a file written in one tool call that exceeds the limit is lost whole."
    echo
    echo "Write large files in parts: create the file with a short skeleton first, then add each"
    echo "section with its own edit or append, and keep every single tool call well under the limit."
    local carried=""
    if [ "$(cat "$tdir/retry_findings.source" 2>/dev/null)" = cutoff ]; then
      # A second cut-off in a row: pass on only the findings the first one carried, not its advice again.
      carried="$(sed -n '/^The findings this attempt was sent, still to fix:$/,$p' "$tdir/retry_findings.md" 2>/dev/null | sed '1,2d')"
    elif [ -s "$tdir/retry_findings.md" ]; then
      carried="$(cat "$tdir/retry_findings.md")"
    fi
    if [ -n "$carried" ]; then
      echo
      echo "The findings this attempt was sent, still to fix:"
      echo
      printf '%s\n' "$carried"
    fi
  } > "$tdir/.cutoff.md.tmp" && mv "$tdir/.cutoff.md.tmp" "$tdir/cutoff.md" || { echo FAIL > "$tdir/status"; : > "$tdir/noretry"; return 0; }
  : > "$tdir/cutoff.failed"
  rm -f "$tdir/qa.last"
  echo FAIL > "$tdir/status"
  note "$id: the implementer stopped at its output limit before it wrote anything — sent back without a review (see $tdir/cutoff.md)"
}

# The implementer session that produced the judged commit (reviewed.dwarf.*, recorded with
# reviewed.commit), kept beside the findings for a plan with --implementer-session, as
# carry_findings keeps the reviewer's.
carry_implementer_session() { # carry_implementer_session <tdir>
  local tdir="$1" n
  for n in session resolved; do
    rm -f "$tdir/retry_findings.dwarf.$n"
    [ ! -f "$tdir/reviewed.dwarf.$n" ] || cp "$tdir/reviewed.dwarf.$n" "$tdir/retry_findings.dwarf.$n" 2>/dev/null || true
  done
}

# session_cache_ttl <plan>: the FORGE_CACHE_TTL of its sessions. One that goes on after the other role's turn
# waits longer than five minutes, so where sessions continue the CLI's own choice stands (empty = dispatch's default).
session_cache_ttl() {
  if [ -f "$1/implementer_session" ] || [ -f "$1/reviewer_session" ]; then echo "${FORGE_CACHE_TTL:-cli}"; else echo "${FORGE_CACHE_TTL:-}"; fi
}

# --- reviewer-session continuation (plan --reviewer-session, an opt-in experiment) ------------
# reviewer_session_pick <plan> <rate>: the task ids whose reviews continue under
# --reviewer-session-rate, one per line. Within each difficulty, round(rate x n) tasks with the
# lowest sha256 of "<run id>/<task id>", so the halves are balanced by difficulty and stable.
reviewer_session_pick() {
  python3 - "$1/tasks.tsv" "$(cat "$1/run_id" 2>/dev/null || basename "$1")" "$2" <<'PY'
import hashlib, sys
from collections import defaultdict
rows = [line.split('\t') for line in open(sys.argv[1], encoding='utf-8').read().splitlines()
        if line and not line.startswith('#')]
run, rate = sys.argv[2], float(sys.argv[3])
tiers = defaultdict(list)
for row in rows:
    tiers[row[2] if len(row) > 2 else ''].append(row[0])
keep = set()
for ids in tiers.values():
    ids.sort(key=lambda i: hashlib.sha256(('%s/%s' % (run, i)).encode()).hexdigest())
    keep.update(ids[:int(rate * len(ids) + 0.5)])
for row in rows:
    if row[0] in keep:
        print(row[0])
PY
}

# review_session_decide <session-file> <resolved-file> <resolution-file> [harnesses]: whether this
# round continues the earlier session. Prints `mode<TAB>reason<TAB>session`; the session is the
# id to continue, and empty for every fresh answer.
#   session-file     the id the earlier round ran under (retry_findings.session / qa.session)
#   resolved-file    that round's resolution (retry_findings.resolved / qa.resolved)
#   resolution-file  this dispatch's resolution (doctor output): harness=, model=, effort=
#   harnesses        the ones that can continue this role (default: a reviewer's, claude
#                    openclaude codex; an implementer passes claude openclaude)
# The caller has already handled the cases that need no files (the first round). Anything
# that cannot be checked is fresh; nothing here aborts.
review_session_decide() {
  local sf="$1" rf="$2" cf="$3" can="${4:-claude openclaude codex}" id="" k a b h
  [ -f "$sf" ] && id="$(head -1 "$sf" 2>/dev/null | tr -d '\r')"
  if [ -z "$id" ]; then printf 'fresh\tno-session\t\n'; return 0; fi
  case "$id" in *[!A-Za-z0-9-]*) printf 'fresh\tinvalid-session\t\n'; return 0 ;; esac
  if [ "${#id}" -lt 8 ] || [ "${#id}" -gt 128 ]; then printf 'fresh\tinvalid-session\t\n'; return 0; fi
  h="$(sed -n 's/^harness=//p' "$cf" 2>/dev/null | head -1)"
  if [ -z "$h" ]; then printf 'fresh\tharness-unsupported\t\n'; return 0; fi
  for k in harness model effort; do
    a="$(sed -n "s/^$k=//p" "$rf" 2>/dev/null | head -1)"
    b="$(sed -n "s/^$k=//p" "$cf" 2>/dev/null | head -1)"
    if [ -z "$a" ] || [ "$a" != "$b" ]; then printf 'fresh\tspec-changed\t\n'; return 0; fi
  done
  case " $can " in
    *" $h "*) printf 'continued\tsame-spec\t%s\n' "$id" ;;
    *) printf 'fresh\tharness-unsupported\t\n' ;;
  esac
  return 0
}

# Whether the task's worktree is still exactly the commit the carried findings judged: nothing
# committed or edited since (a timed-out or interrupted implementer leaves edits behind). Only
# then does the implementer session that made that commit know the work it would continue.
implementer_work_unchanged() { # implementer_work_unchanged <tdir> <worktree>
  local tdir="$1" wt="$2" head
  [ -s "$tdir/retry_findings.commit" ] || return 1
  head="$(git -C "$wt" rev-parse -q --verify HEAD 2>/dev/null)" || return 1
  [ "$head" = "$(cat "$tdir/retry_findings.commit")" ] || return 1
  [ -z "$(git -C "$wt" status --porcelain --untracked-files=all -- . ':(exclude).forge' 2>/dev/null)" ]
}

# Whether an earlier start of this task left work that nobody committed: a stop, a limit or a timeout ended it before
# forge took what it had changed. (.forge/setup leaves files too, but every attempt that ended has a commit after them.)
unfinished_work() { # unfinished_work <tdir> <worktree>
  local was
  was="$(cat "$1/dwarf.head.before" 2>/dev/null)"
  [ -n "$was" ] && [ "$(git -C "$2" rev-parse -q --verify HEAD 2>/dev/null)" = "$was" ] || return 1
  [ -n "$(git -C "$2" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ]
}

# The diff between the attempt the carried findings judged and the one under review now, as
# files a later gate can reuse (tasks/<id>/changes.since.{diff,range,stat}). All three go
# when there is no valid range: no findings, no recorded commit, a commit that is unknown or
# no ancestor of the reviewed one, or nothing changed.
attempt_delta() { # attempt_delta <tdir> <worktree> <reviewed-commit>
  local tdir="$1" wt="$2" reviewed="$3" from="" to=""
  rm -f "$tdir/.changes.since.diff" "$tdir/.changes.since.stat"
  if [ -s "$tdir/retry_findings.md" ] && [ -s "$tdir/retry_findings.commit" ] \
     && from="$(git -C "$wt" rev-parse --verify -q "$(cat "$tdir/retry_findings.commit")^{commit}")" \
     && to="$(git -C "$wt" rev-parse --verify -q "$reviewed^{commit}")" \
     && git -C "$wt" merge-base --is-ancestor "$from" "$to" \
     && git -C "$wt" diff --binary --irreversible-delete "$from" "$to" -- . ':(exclude).forge' > "$tdir/.changes.since.diff" 2>/dev/null \
     && [ -s "$tdir/.changes.since.diff" ] \
     && git -C "$wt" diff --stat "$from" "$to" -- . ':(exclude).forge' > "$tdir/.changes.since.stat" 2>/dev/null; then
    printf '%s %s\n' "$from" "$to" > "$tdir/changes.since.range"
    mv "$tdir/.changes.since.diff" "$tdir/changes.since.diff"
    mv "$tdir/.changes.since.stat" "$tdir/changes.since.stat"
    return 0
  fi
  rm -f "$tdir/.changes.since.diff" "$tdir/.changes.since.stat" \
        "$tdir/changes.since.diff" "$tdir/changes.since.range" "$tdir/changes.since.stat"
  return 0
}

# --- NEEDS_INPUT (#44) ------------------------------------------------------------
# The end of the implementer's last message, whole characters: a byte cut can split a UTF-8 character, and sed then
# fails on the illegal byte sequence (invalid input bytes become U+FFFD).
last_message() { # last_message <tdir>
  python3 -c '
import sys
text = open(sys.argv[1], "rb").read().decode("utf-8", "replace")[-3000:]
sys.stdout.buffer.write(text.encode("utf-8"))' "$1/dwarf.last" 2>/dev/null
}

# Stops a task for the user's answer to what its implementer asked. An earlier review describes other code, or is among
# the findings that go on beside the answer, so qa.last goes. 1 when it could not be written: nothing changed then.
stop_for_answer() { # stop_for_answer <tdir> <id>
  local tdir="$1" id="$2"
  {
    echo "The implementer asked:"
    echo
    printf '%s\n' "$(last_message "$tdir")"
  } > "$tdir/.needs_input.md.tmp" && mv "$tdir/.needs_input.md.tmp" "$tdir/needs_input.md" || return 1
  rm -f "$tdir/qa.last"
  : > "$tdir/noretry"
  echo NEEDS_INPUT > "$tdir/status"
  note "$id: the implementer asked a question only you can answer — stopped (see $tdir/needs_input.md)"
}

# What a task waits to be told, on one line for the run's summary: its question, or what it says first.
asked_line() { # asked_line <needs_input.md>
  { python3 "$SKILL_DIR/scripts/forge_talk.py" asks "$1" 2>/dev/null || awk '$0 != "The implementer asked:"' "$1" 2>/dev/null; } \
    | awk 'NF { print substr($0, 1, 120); exit }'
}

# An implementer that left nothing new and asks something in its last message waits for the answer: another try would be
# told the same and ask the same. No model reads the message for this (the dwarf-message gate does, also of an attempt
# that did change something). Not in a run that nobody is there for (--on-decision accept).
asked_instead() { # asked_instead <plan> <tdir> <id>
  forge_on_decision_has "$1" accept && return 1
  python3 "$SKILL_DIR/scripts/forge_talk.py" asks "$2/dwarf.last" >/dev/null 2>&1 && stop_for_answer "$2" "$3"
}

# A task stopped for the user's answer (needs_input.md holds the question). It resumes only
# when answer.md is non-empty and strictly newer than the question; a stale answer, left over
# from before the question was asked, is no answer. Compared in nanoseconds: the shell's -nt looks
# at whole seconds on some systems.
answer_ready() { # answer_ready <tdir>
  [ -s "$1/answer.md" ] || return 1
  [ -f "$1/needs_input.md" ] || return 0   # no question left to be older than
  python3 -c 'import os, sys; sys.exit(0 if os.stat(sys.argv[1]).st_mtime_ns > os.stat(sys.argv[2]).st_mtime_ns else 1)' \
    "$1/answer.md" "$1/needs_input.md" 2>/dev/null
}

# retry_findings.next: the findings so far, then the question quoted and the answer. Nothing
# else changes until commit_answer_findings.
compose_answer_findings() { # compose_answer_findings <tdir>
  local tdir="$1" tmp="$1/.retry_findings.next.tmp"
  {
    if [ -s "$tdir/retry_findings.md" ]; then
      cat "$tdir/retry_findings.md"
      printf '\n\n'
    fi
    printf "## The user's answer\n\n"
    if [ -f "$tdir/needs_input.md" ]; then sed 's/^/> /' "$tdir/needs_input.md"; printf '\n'; fi
    cat "$tdir/answer.md"
    printf '\n'
  } > "$tmp" && mv "$tmp" "$tdir/retry_findings.next" || { rm -f "$tmp"; return 1; }
}

# answers.jsonl keeps every question of a task with what the user answered: {at, attempt, question, answer},
# attempt the one that asked. The findings above go with the next review; this stays, for reading back.
keep_answer() { # keep_answer <tdir>
  python3 - "$1" <<'PY'
import json, sys, time
from pathlib import Path
tdir = Path(sys.argv[1])
def text(name):
    try:
        return (tdir / name).read_text(encoding='utf-8', errors='replace').strip()
    except OSError:
        return ''
attempt = text('attempt')
row = dict(at=int(time.time()), attempt=int(attempt) if attempt.isdigit() else None,
           question=text('needs_input.md'), answer=text('answer.md'))
with open(tdir / 'answers.jsonl', 'ab') as out:
    out.write((json.dumps(row) + '\n').encode('utf-8'))
PY
}

# The retry goes ahead: the composed findings replace the old ones, their source is the answer,
# retry_findings.commit stays as it was, and the question and answer are consumed. The reviewer
# and implementer sessions kept beside the old findings stay with them.
commit_answer_findings() { # commit_answer_findings <tdir>
  local tdir="$1"
  printf 'answer\n' > "$tdir/.retry_findings.source.tmp" && mv "$tdir/.retry_findings.source.tmp" "$tdir/retry_findings.source" \
    && mv "$tdir/retry_findings.next" "$tdir/retry_findings.md" || return 1
  keep_answer "$tdir" || note "$(basename "$tdir"): the answer goes to the next attempt, but could not be kept in answers.jsonl"
  rm -f "$tdir/needs_input.md" "$tdir/answer.md"
}

# --- NEEDS_DECISION (#69) ---------------------------------------------------------
# A task whose reviews do not converge, or that the retry policy cannot move to a stronger model,
# stops and waits for a person. Only `retry --decide`, `retry --dwarf` (both with --reason and
# --approved) or `accept` resumes it: the scheduler, a retry budget and a pinned model do not.
# decision.md holds the reasons and the choices; decisions.tsv (epoch, attempt, choice, reason)
# records the answer, and everything that counts failures counts only the attempts after its last row.
decision_reason_text() { # decision_reason_text <reason>: what a reason in decision.md means
  case "$1" in
    converging) echo "the last reviews failed one after another, most of their findings were new, and the worst severity did not improve: more attempts keep finding new problems instead of closing the old ones" ;;
    split) echo "the retry policy found no stronger model to escalate to after repeated failures on one: another attempt on the same model rarely passes" ;;
    plan) echo "every blocking finding of the last review needs a change in a file this task does not declare: the plan, not the implementer, has to change" ;;
    cap) echo "the attempts spent across runs reach the task's cap (max_attempts, plus each retry=N a person granted): another attempt needs a person's retry=N" ;;
    *) echo "$1" ;;
  esac
}

# The attempt cap (#69): "<used> <cap>" from forge-route.py attempt-cap, cap - for no cap. Attempts used
# are the attempts.tsv attempts that were not infrastructure stops; the cap is max_attempts plus every retry=N.
attempt_cap_of() { # attempt_cap_of <plan> <id>; "? ?" and status 1 when the answer cannot be read
  local out
  out="$(python3 "$SKILL_DIR/scripts/forge-route.py" attempt-cap --plan "$1" --task "$2")"
  if [[ "$out" =~ ^[0-9]+\ ([0-9]+|-)$ ]]; then echo "$out"; return 0; fi
  note "$2: cannot read its attempt cap: forge-route.py attempt-cap printed '${out:0:80}'"
  echo '? ?'
  return 1
}

# A task at its attempt cap runs no attempt until a person raises the cap with --decide retry=N, and that
# N must reach past it: any other decision waits, as does a plain retry. A task not yet waiting for a
# decision is stopped for one (`cap`), so no scheduler pass, budget or pin dispatches it.
attempt_cap_gate() { # attempt_cap_gate <plan> <id> <status> <decide>; 0 may run, 1 refused or stopped
  local PLAN="$1" id="$2" st="$3" decide="$4" used cap n=0
  read -r used cap <<< "$(attempt_cap_of "$PLAN" "$id")"
  # An unreadable cap starts nothing and decides nothing; attempt_cap_of said why.
  [ "$used" != '?' ] || { note "$id: no attempt starts while its attempt cap cannot be read"; return 1; }
  if [ "$cap" = - ] || [ "$used" -lt "$cap" ]; then return 0; fi
  case "$decide" in retry=*) n="${decide#retry=}" ;; esac
  # retry=N raises the cap by N, so it starts an attempt while the spent attempts are under the raised cap:
  # at the cap that is exactly N attempts; past a lowered cap, the attempts the raised cap still leaves.
  if [ "$n" -gt 0 ] && [ "$used" -lt $(( cap + 10#$n )) ]; then return 0; fi
  # A question waiting for its answer is not stopped: the answer is kept, and only the plan's cap can let it run.
  if [ "$st" != NEEDS_DECISION ] && [ "$st" != NEEDS_INPUT ]; then
    stop_for_decision "$PLAN" "$id" cap || return 1
  fi
  if [ "$n" -gt 0 ]; then
    note "$id: retry=$n would not start an attempt: $used attempts are used against a cap of $cap, and the grant must take the cap past $used; retry=$(( used - cap + 1 )) starts attempt $(( used + 1 ))"
  elif [ "$st" = NEEDS_INPUT ]; then
    note "$id: at its attempt cap (attempts $used of $cap), so its answer would start attempt $(( used + 1 )): raise the plan's cap first, forge control set max-attempts N --confirm"
  else
    local accept_too=""
    case "$(decision_from "$PLAN/tasks/$id")" in FAIL|UNKNOWN) accept_too=" (or accept it)" ;; esac
    note "$id: at its attempt cap (attempts $used of $cap): it runs again only on a decision: forge-parallel.sh retry $PLAN $id --decide retry=N --reason \"...\" --approved$accept_too; see $PLAN/tasks/$id/decision.md"
  fi
  return 1
}

# The status a NEEDS_DECISION task had when it stopped, from decision.from, as recorded: the attempt cap
# stops a task from any status (UNKNOWN, TIMEOUT, INTERRUPTED, INFRA, ...), and only FAIL and UNKNOWN have
# a reviewer verdict to accept. FAIL when the file is missing or empty, as every stop was before the cap.
decision_from() { # decision_from <task-dir>
  local st; st="$(head -c 32 "$1/decision.from" 2>/dev/null | tr -dc 'A-Z_')"
  echo "${st:-FAIL}"
}

# The one exception to that: a task that stopped for files of tasks still at work, which forge looks at again once they
# have changed those files (overtaken_task).
outside_waits() { # outside_waits <plan> <id> <reason>...
  local r files
  for r in "${@:3}"; do
    [ "$r" = plan ] || continue
    files="$(python3 "$SKILL_DIR/scripts/forge_outside.py" --describe "$1" "$2" 2>/dev/null)" || files=""
    if grep -q 'by itself$' <<< "$files"; then printf ' The work of a task that is not done yet does (below).'; fi
  done
}

# decision.md, then the status. Reasons are words (`converging`, `split`); the first line of
# the file lists them. The status is the last thing written, so a task never reads as
# NEEDS_DECISION without its decision.md.
stop_for_decision() { # stop_for_decision <plan> <id> <reason>...
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" reasons="" r win decided summary="" used cap tmp="$1/tasks/$2/.decision.md.tmp"
  local from
  shift 2
  for r in "$@"; do reasons="${reasons:+$reasons, }$r"; done
  [ -n "$reasons" ] || return 0
  # What the stop replaces: a task already waiting keeps the status it first stopped from.
  from="$(task_status "$PLAN" "$id")"
  case "$from" in NEEDS_DECISION|NEEDS_INPUT) from="$(decision_from "$tdir")" ;; esac
  win="$( { tr -dc '0-9' < "$PLAN/converge_window"; } 2>/dev/null | head -c 4)"
  [ -n "$win" ] && [ "$win" -ge 1 ] 2>/dev/null || win=4
  decided="$(awk -F'\t' '$2 ~ /^[0-9]+$/ && $2 + 0 > m { m = $2 + 0 } END { print m + 0 }' "$tdir/decisions.tsv" 2>/dev/null)"
  case ",${reasons// /}," in *,converging,*)
    summary="$(python3 "$SKILL_DIR/scripts/forge-ledger.py" signal "$tdir" 2>/dev/null | sed -n 's/^fire.//p')" ;;
  esac
  {
    echo "reasons: $reasons"
    echo
    echo "$id stopped for your decision. Nothing resumes it except a decision of yours: the scheduler,"
    echo "a retry budget and a pinned model do not.$(outside_waits "$PLAN" "$id" "$@")"
    echo
    echo "What each reason means:"
    for r in "$@"; do echo "  $r: $(decision_reason_text "$r")"; done
    if [ -n "$summary" ]; then echo; echo "Signal: $summary"; fi
    if [ -s "$tdir/split.suggested" ] && [ "${reasons#*split}" != "$reasons" ]; then
      echo; echo "Retry policy: $(head -1 "$tdir/split.suggested")"
    fi
    if [ -s "$tdir/ledger.tsv" ]; then
      echo
      echo "The last reviews (tasks/$id/ledger.tsv):"
      awk -F'\t' -v after="$decided" 'NF == 11 && $2 + 0 > after { print }' "$tdir/ledger.tsv" | tail -n "$win" |
        awk -F'\t' 'BEGIN { printf "  %-8s %-14s %-10s %-4s %s\n", "attempt", "verdict", "confirmed", "new", "worst" }
                    { v = $4; if ($5 == "fail") v = v " (gate)"; printf "  %-8s %-14s %-10s %-4s %s\n", $2, v, $7, $8, $6 }'
    fi
    echo
    read -r used cap <<< "$(attempt_cap_of "$PLAN" "$id")"
    if [ "$cap" = - ]; then echo "Attempts used so far: $used (no cap)"; else echo "Attempts used so far: $used (attempts $used of $cap)"; fi
    echo
    case ",${reasons// /}," in *,plan,*)
      if [ -s "$tdir/outside.json" ]; then
        echo "Files outside this task:"
        python3 "$SKILL_DIR/scripts/forge_outside.py" --describe "$PLAN" "$id" 2>/dev/null | sed 's/^/  /'
        [ ! -s "$tdir/overtaken.why" ] || echo "forge did not review it again on what came in: $(cat "$tdir/overtaken.why")."
        echo
        local unowned elsewhere
        # Of the paths in another repository of the run: which one. This task cannot take those.
        elsewhere="$(python3 -c 'import json, sys
print(next((i["repo"] for i in json.load(open(sys.argv[1], encoding="utf-8")) if i.get("repo")), ""))' "$tdir/outside.json" 2>/dev/null)"
        unowned="$(python3 -c 'import json, sys
items = json.load(open(sys.argv[1], encoding="utf-8"))
print(",".join(i["path"] for i in items) if items and not any(i.get("owner") or i.get("repo") for i in items) else "")' "$tdir/outside.json" 2>/dev/null)"
        if [ -n "$unowned" ]; then
          # #199: no task declares any of them, so the simplest plan choice is one command, on a live run too.
          echo "Add the path to this task's files and resume it, on a live run too (no task declares it):"
          echo "  forge control retry $PLAN $id --decide files+=$unowned --reason \"...\" --approved"
          echo "  (with no run live: forge-parallel.sh retry $PLAN $id --decide files+=$unowned --reason \"...\" --approved)"
          echo "If the finding is not a change you want (it describes another module's behaviour, say), clarify the"
          echo "brief instead and retry with --decide retry=1, as below."
          echo
        fi
        echo "Plan choices (this is a change of the plan, edit $PLAN/tasks.tsv):"
        if [ -n "$elsewhere" ]; then
          echo "  1. make this task depend on the owner (edit its deps)"
          echo "  2. add a task that makes the change: its row, its tasks/<id>/prompt.md, and \`$elsewhere\` in its tasks/<id>/repo.name"
          echo "     (a task changes one repository, so a path of $elsewhere cannot go to this one)"
        else
          echo "  1. add the path to this task's files"
          echo "  2. make this task depend on the owner (edit its deps)"
          echo "  3. merge the two rows into one task"
        fi
        echo "  After editing tasks.tsv: forge-parallel.sh plan $PLAN again when no run is live, then"
        echo "  forge-parallel.sh retry $PLAN $id --decide retry=1 --reason \"...\" --approved"
        echo
      fi ;;
    esac
    echo "On a live run, give each choice below as forge control retry $PLAN $id with the same arguments"
    echo "(forge-parallel.sh retry refuses while the run holds the plan); accept is forge control accept."
    echo
    echo "Choices (each needs your reason; --approved says the decision is yours):"
    echo "  N more attempts:        forge-parallel.sh retry $PLAN $id --decide retry=N --reason \"...\" --approved"
    case ",${reasons// /}," in
      *,cap,*) echo "                          (this raises the cap by N; at the cap, only this choice runs it again)" ;;
    esac
    echo "  lower the threshold:    forge-parallel.sh retry $PLAN $id --decide threshold=P1 --reason \"...\" --approved"
    echo "                          (this task's blocking threshold, then one retry)"
    echo "  clarify the brief:      edit tasks/$id/prompt.md (or approach.md), then retry with --decide retry=1"
    echo "                          (--reason \"...\" --approved; unchanged code is re-reviewed against the new brief)"
    case ",${reasons// /}," in *,converging,*)
      # #264: reviews that keep inventing new edge cases converge once the brief says which are not the task's.
      echo "                          First choice: add an \"## Out of scope\" entry for the cases the last reviews"
      echo "                          invented. Reviewers treat a case an entry covers as a note, not a finding."
      local oos_cands
      oos_cands="$(python3 "$SKILL_DIR/scripts/forge-ledger.py" candidates "$tdir" --window "$win" 2>/dev/null)"
      if [ -n "$oos_cands" ]; then
        echo "                          Candidates, the last reviews' new findings with reach=unusual:"
        printf '%s\n' "$oos_cands" | sed 's/^/                            - /'
      else
        echo "                          (the last reviews marked no new finding reach=unusual: see their qa.last)"
      fi ;;
    esac
    echo "  a named model:          forge-parallel.sh retry $PLAN $id --dwarf <spec> --reason \"...\" --approved"
    echo "                          (one attempt; with --decide retry=N, up to N attempts held on that model)"
    case "$from" in FAIL|UNKNOWN)       # with no reviewer verdict, accept has nothing to override
      echo "  accept it as it is:     forge-parallel.sh accept $PLAN $id --reason \"...\" --approved"
      echo "                          (merges it; its findings become known issues)" ;;
    esac
    echo "  split it into subtasks: forge-parallel.sh retry $PLAN $id --decide split --subtasks <file> --reason \"...\" --approved"
    echo "                          (<file> holds the subtasks, each owning paths inside this task's files; or --planner <spec>"
    echo "                          to have a planner write them. They build on the work so far, run as a plan of their own in"
    echo "                          tasks/$id/sub and merge into this task, which is then reviewed on all of it."
    echo "                          --decide split=fresh starts over from the task's base instead and keeps the old work on a ref)"
    echo "                          $(python3 "$SKILL_DIR/scripts/forge_decompose.py" limits "$PLAN" 2>/dev/null)"
  } > "$tmp" && mv "$tmp" "$tdir/decision.md" || { rm -f "${tmp:?}"; note "$id: could not write decision.md; the task stays FAIL"; return 1; }
  rm -f "${tdir:?}/decided.left"
  echo "$from" > "$tdir/decision.from"
  echo NEEDS_DECISION > "$tdir/status"
  note "$id: stopped for your decision ($reasons) — see $tdir/decision.md"
}

# After an attempt (do_task): the review goes into the findings ledger, and a task that ended FAIL
# stops for a decision when the signal fires (`converging`) or this attempt's `escalation --check`
# stopped it (`split`: <stop-before> is escalation.stop as it was before the check, <check-rc> the
# check's exit). attempts.tsv was written before this and keeps FAIL for the attempt. A later
# reason (an attempt cap) is one more line here.
decision_after_attempt() { # decision_after_attempt <plan> <id> <stop-before> <check-rc>
  local PLAN="$1" id="$2" before="${3:-}" crc="${4:-0}" tdir="$1/tasks/$2" reasons="" stop used cap
  python3 "$SKILL_DIR/scripts/forge-ledger.py" append "$PLAN" "$id" >/dev/null 2>&1 \
    || note "$id: could not add this review to the findings ledger"
  [ "$(task_status "$PLAN" "$id")" = FAIL ] || return 0
  # A scripted task's reviews judge the same command again, not findings a person closes one by one:
  # no convergence count (#142).
  if [ "$(field "$PLAN/tasks.tsv" "$id" dwarf)" != script ] \
      && python3 "$SKILL_DIR/scripts/forge-ledger.py" signal "$tdir" >/dev/null 2>&1; then reasons="converging"; fi
  stop="$(cat "$tdir/escalation.stop" 2>/dev/null)"
  if [ -n "$stop" ] && { [ "$crc" = 3 ] || [ "$stop" != "$before" ]; }; then reasons="${reasons:+$reasons }split"; fi
  read -r used cap <<< "$(attempt_cap_of "$PLAN" "$id")"
  if [ "$used" != '?' ] && [ "$cap" != - ] && [ "$used" -ge "$cap" ]; then reasons="${reasons:+$reasons }cap"; fi
  [ -z "$reasons" ] || stop_for_decision "$PLAN" "$id" $reasons || true
}

# Refuses, with a message, a `retry` that is not an explicit decision for a NEEDS_DECISION task, and a
# decision offered to a task that waits for none. Runs before anything is written.
retry_decision_gate() { # retry_decision_gate <plan> <id> <status> <decide> <dwarf> <reason> <approved 0|1>
  local PLAN="$1" id="$2" st="$3" decide="$4" dwarf="$5" reason="$6" approved="$7" n
  # A split (#153) is a decision any task that has not passed can take, not only one that stopped for it.
  if [ "$st" != NEEDS_DECISION ] && forge_decide_is_split "$decide"; then
    case "$st" in
      MERGED|PASS|RUNNING|IMPLEMENTED|NEEDS_INPUT)
        die "retry: '$id' is $st: only a task that has not passed, is not running and waits for no answer can be split" ;;
    esac
    reason="$(printf '%s' "$reason" | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//')"
    [ -n "$reason" ] || die "retry: a decision needs --reason \"<why>\": it is recorded with the task"
    [ "$approved" = 1 ] || die "retry: a decision needs --approved: a split changes the plan, and is only given on the user's instruction"
    return 0
  fi
  if [ "$st" != NEEDS_DECISION ]; then
    if [ -n "$decide" ]; then
      case "$st" in
        FAIL|UNKNOWN|ERROR|TIMEOUT|INTERRUPTED|INVALIDATED|CONFLICT)
          die "retry: '$id' is $st, not waiting for a decision; --decide only decides a NEEDS_DECISION task (run without --decide: forge-parallel.sh retry $PLAN $id)" ;;
        *)
          die "retry: '$id' is $st, not waiting for a decision; --decide only decides a NEEDS_DECISION task" ;;
      esac
    fi
    return 0
  fi
  if [ -z "$decide" ] && [ -z "$dwarf" ]; then
    die "retry: '$id' is waiting for your decision, and only a decision resumes it:
$(sed -n '1,3p' "$PLAN/tasks/$id/decision.md" 2>/dev/null)
read $PLAN/tasks/$id/decision.md, then retry with --decide retry=N, --decide threshold=Pn or --decide split, or --dwarf <spec>, each with --reason \"...\" --approved; or accept the task"
  fi
  case "$decide" in
    "") ;;
    retry=*) n="${decide#retry=}"
             case "$n" in ''|*[!0-9]*) n=0 ;; esac
             [ "${#n}" -le 3 ] && [ "$n" -ge 1 ] && [ "$n" -le 20 ] || die "retry: --decide retry=N takes N from 1 to 20" ;;
    threshold=P[0-3]) ;;
    split|split=keep|split=fresh) ;;
    files+=?*) ;;   # #199: checked by files_add_decision, before anything is recorded
    *) die "retry: --decide takes retry=N (1 to 20), threshold=P0|P1|P2|P3, files+=PATH[,PATH] or split (split=fresh), not '$decide'" ;;
  esac
  reason="$(printf '%s' "$reason" | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//')"
  [ -n "$reason" ] || die "retry: a decision needs --reason \"<why>\": it is recorded with the task"
  [ "$approved" = 1 ] || die "retry: a decision needs --approved: it resumes a task forge stopped, and is only given on the user's instruction"
}

# Whether a task's brief changed since its last dispatch (#220): true, false, or nothing when no attempt
# recorded what it was given.
brief_changed_word() { # brief_changed_word <tdir>
  local tdir="$1" f cur
  [ -f "$tdir/prompt.dispatched" ] || return 0
  for f in prompt approach; do
    cur="$tdir/$f.md"; [ -f "$cur" ] || cur=/dev/null
    [ -f "$tdir/$f.dispatched" ] || continue
    cmp -s "$tdir/$f.dispatched" "$cur" || { echo true; return 0; }
  done
  echo false
}

# #199: `--decide files+=<path>[,<path>]` adds paths no task declares to the task's files in tasks.tsv
# (forge-control.py files_add: refused, with nothing written, when another task declares one). With check,
# only checks. A refusal says why on the run output, and the caller exits 6.
files_add_decision() { # files_add_decision <plan> <id> <decide> <reason> [check]
  python3 - "$SKILL_DIR/scripts/forge-control.py" "$@" <<'PY'
import importlib.util, sys
spec = importlib.util.spec_from_file_location('forge_control', sys.argv[1])
module = importlib.util.module_from_spec(spec)
sys.modules['forge_control'] = module
spec.loader.exec_module(module)
plan, task, decide, reason = sys.argv[2:6]
try:
    files = module.files_add(plan, task, decide, reason, check=len(sys.argv) > 6)
except (module.Invalid, module.Refused) as error:
    print('forge: %s: %s' % (task, error), file=sys.stderr)
    sys.exit(3)
if len(sys.argv) <= 6:
    print('forge: %s: now owns %s' % (task, files), file=sys.stderr)
PY
}

# The decision of a NEEDS_DECISION task, recorded and then the retry prepared as `retry` does.
# Recorded first because the escalation policy reads decisions.tsv to restart its count; when the
# preparation refuses, the files the decision touched are put back and the task stays as it was.
retry_decided() { # retry_decided <plan> <id> <decide> <new-dwarf> <reason>
  local PLAN="$1" id="$2" decide="$3" newdwarf="$4" reason="$5" tdir="$1/tasks/$2" choice f rc=0 attempt
  local undo="$1/tasks/$2/.decision.undo"
  choice="$decide"; [ -z "$newdwarf" ] || choice="${choice:+$choice }dwarf=$newdwarf"
  reason="$(printf '%s' "$reason" | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//')"
  attempt="$(cat "$tdir/attempt" 2>/dev/null || echo 0)"
  local brief; brief="$(brief_changed_word "$tdir")"
  case "$decide" in files+=*) files_add_decision "$PLAN" "$id" "$decide" "$reason" check || return 6 ;; esac
  rm -rf "${undo:?}"; mkdir "$undo" 2>/dev/null || { note "$id: could not record the decision; nothing was retried"; return 1; }
  for f in decisions.tsv qa_threshold escalation.stop split.suggested escalation.next decided.left; do
    if [ -f "$tdir/$f" ]; then cp -p "$tdir/$f" "$undo/$f"; else : > "$undo/$f.absent"; fi
  done
  if ! printf '%s\t%s\t%s\t%s\n' "$(date +%s)" "$attempt" "$choice" "$reason" >> "$tdir/decisions.tsv"; then
    rm -rf "${undo:?}"; note "$id: could not record the decision in decisions.tsv; nothing was retried"; return 1
  fi
  case "$decide" in
    threshold=*) printf '%s\n' "${decide#threshold=}" > "$tdir/qa_threshold" || rc=1 ;;
  esac
  rm -f "${tdir:?}/escalation.stop" "${tdir:?}/split.suggested" "${tdir:?}/escalation.next"
  [ "$rc" != 0 ] || decided_left_set "$tdir" $(( $(decided_attempts "$decide") - 1 )) || rc=$?
  [ "$rc" != 0 ] || prepare_retry "$PLAN" "$id" "$newdwarf" decided || rc=$?
  # The row is written once the retry is prepared, so a refused preparation leaves tasks.tsv as it was.
  case "$decide" in files+=*) [ "$rc" != 0 ] || files_add_decision "$PLAN" "$id" "$decide" "$reason" || rc=6 ;; esac
  if [ "$rc" != 0 ]; then
    for f in decisions.tsv qa_threshold escalation.stop split.suggested escalation.next decided.left; do
      if [ -f "$undo/$f" ]; then cp -p "$undo/$f" "$tdir/$f"; else rm -f "${tdir:?}/${f:?}"; fi
    done
  else
    forge_dataset_event decision --dir "$PLAN" --task "$id" --set "choice=$choice" --set "reason=$reason" \
      --set "attempt=$attempt" ${brief:+--set "brief_changed=$brief"}
    [ "$brief" != true ] || note "$id: its brief changed since attempt $attempt was dispatched; the next attempt gets the new text"
  fi
  rm -rf "${undo:?}"
  return $rc
}

# How many attempts a decision grants in all: retry=N is N, every other choice (threshold=Pn,
# dwarf=<spec>) is the one attempt it resumes the task for. Empty (no decision) is one.
decided_attempts() { # decided_attempts <decide>
  case "${1:-}" in
    retry=[0-9]*) echo $(( 10#${1#retry=} )) ;;
    *) echo 1 ;;
  esac
}

# The automatic retries a decision still allows, in tasks/<id>/decided.left (a number, written
# with the decision and counted down as each retry is prepared). It lives in a file because the
# run that uses it may end first (a quota stop) and a later `run` or `retry` must still honour it.
# Absent means no decision governs and the retry budget rules; 0 means the decided attempts are used.
decided_left() { # decided_left <task-dir>: the number, or nothing
  local v
  [ -f "$1/decided.left" ] || return 0
  v="$(tr -dc '0-9' < "$1/decided.left" | head -c 3)"
  [ -n "$v" ] && echo $(( 10#$v ))
  return 0
}

decided_left_set() { # decided_left_set <task-dir> <n>
  printf '%s\n' "$2" > "$1/.decided.left.tmp" && mv "$1/.decided.left.tmp" "$1/decided.left" \
    || { rm -f "${1:?}/.decided.left.tmp"; note "could not record the decided attempts left"; return 1; }
}

# The run summary's block for tasks waiting for a decision: one line each, the choices once.
report_decisions() { # report_decisions <plan>
  local plan="$1" id waiting used cap from acceptable=0
  waiting="$(awk -F'\t' '$2=="NEEDS_DECISION" {print $1}' "$plan/results.tsv" 2>/dev/null)"
  [ -n "$waiting" ] || return 0
  echo "waiting for your decision:"
  for id in $waiting; do
    printf '  %s: %s — %s\n' "$id" "$(sed -n '1s/^reasons: //p' "$plan/tasks/$id/decision.md" 2>/dev/null)" "$plan/tasks/$id/decision.md"
    read -r used cap <<< "$(attempt_cap_of "$plan" "$id")"
    printf '      attempts %s/%s\n' "$used" "$cap"
    from="$(decision_from "$plan/tasks/$id")"
    case "$from" in
      FAIL|UNKNOWN) acceptable=1 ;;
      *) printf '      stopped after a %s attempt: no reviewer verdict, so it cannot be accepted\n' "$from" ;;
    esac
  done
  echo "decide with (each needs --reason \"...\" --approved; decision.md has the commands filled in):"
  echo "  forge-parallel.sh retry $plan <task-id> --decide retry=N | --decide threshold=Pn | --dwarf <spec>"
  [ "$acceptable" = 0 ] || echo "  forge-parallel.sh accept $plan <task-id>    (merge it with its findings as known issues)"
  echo "  or split it into subtasks: forge-parallel.sh retry $plan <task-id> --decide split --subtasks <file> | --planner <spec>"
  echo "several side by side: add --no-dispatch to each retry, which records the decision and starts nothing, then:"
  echo "  forge-parallel.sh run $plan"
  echo
}

# Shared by `retry` (a human asked) and the scheduler's automatic retries. The findings
# are the whole point of retrying rather than re-running: the dwarf is told what was
# wrong with its own previous attempt.
prepare_retry() { # prepare_retry <plan> <id> [new-dwarf [decided]]
  local PLAN="$1" id="$2" newdwarf="${3:-}" T="$1/tasks.tsv" tdir="$1/tasks/$2" st verdict
  st="$(task_status "$PLAN" "$id")"
  # A NEEDS_DECISION task resumes only through retry_decided, which says so with `decided` once the
  # decision is recorded. It retries as the status it stopped from: a FAIL carries its findings, and an
  # unjudged attempt (UNKNOWN, INVALIDATED) goes back to QA rather than to the implementer.
  if [ "$st" = NEEDS_DECISION ]; then
    if [ "${4:-}" != decided ]; then
      note "$id is waiting for your decision (see $tdir/decision.md): forge-parallel.sh retry $PLAN $id --decide ... --reason \"...\" --approved"
      return 2
    fi
    st="$(decision_from "$tdir")"
  fi
  # A NEEDS_INPUT task waits for the user, and nothing here may change before the answer is
  # known to be there: no file removed, no status changed, no escalation.
  if [ "$st" = NEEDS_INPUT ] && ! answer_ready "$tdir"; then
    note "$id is waiting for an answer: forge-parallel.sh retry $PLAN $id --answer \"<text>\""
    return 2
  fi
  verdict="$(forge_verdict "$tdir/qa.last" 2>/dev/null)"
  if [ "$st" = INFRA ]; then
    # Nothing was judged, so there is nothing new to carry forward; the stop already
    # recorded where to resume (a `resume` marker for a QA-stage stop).
    note "$id: resuming after an infrastructure stop"
  elif [ "$st" = NEEDS_INPUT ]; then
    # Exclusive: an older qa.last (a reviewed FAIL before the question) must not reach
    # carry_findings and overwrite the answer. The result is composed into retry_findings.next
    # and only moved into place once escalation and pins have agreed to the retry.
    compose_answer_findings "$tdir" || return 1
  elif { [ "$st" = UNKNOWN ] || [ "$st" = INVALIDATED ]; } && [ -s "$tdir/reviewed.commit" ]; then
    # The reviewer never reached a verdict, or its verdict was voided because something changed
    # during the review: either way the code was not rejected. Re-asking QA is cheaper and more
    # honest than paying an implementer to rewrite unjudged work; the marker is validated
    # against the worktree below before it is believed (a changed worktree runs the full task).
    echo qa > "$tdir/resume"
  elif [ "$st" = INTERRUPTED ] && unjudged_attempt_commit "$PLAN" "$tdir"; then
    # The run stopped while this attempt's committed work was under review: ask the reviewer again,
    # with the same worktree check as above.
    echo qa > "$tdir/resume"
  elif [ "$st" = FAIL ] && [ -f "$tdir/prereview.failed" ] && [ -s "$tdir/prereview.md" ]; then
    # No reviewer ran: forge's own pre-review tests failed (#85), and their output is the finding.
    carry_prereview "$tdir"
  elif [ "$st" = FAIL ] && [ -f "$tdir/bounced" ] && [ -s "$tdir/bounce.md" ]; then
    # No reviewer ran: the retry left the blocking findings it was sent unaddressed (#43).
    carry_bounce "$tdir"
  elif [ "$st" = FAIL ] && [ -f "$tdir/message.failed" ] && [ -s "$tdir/message.md" ]; then
    # No reviewer ran: the implementer's own final message said it did not finish (#44).
    carry_message "$tdir"
  elif [ "$st" = FAIL ] && [ -f "$tdir/cutoff.failed" ] && [ -s "$tdir/cutoff.md" ]; then
    # No reviewer ran: the implementer stopped at its output limit before it wrote anything (#277).
    carry_cutoff "$tdir"
  # Only a real review replaces the findings. The runner also writes explanatory text
  # into qa.last when it fails a task without dispatching QA ("produced no changes at
  # all"), and copying that over would throw away the actual findings the previous
  # reviewer gave — the one thing a retry exists to carry forward.
  elif [ "$verdict" = PASS ] || [ "$verdict" = FAIL ]; then
    carry_findings "$tdir"
  elif grep -q 'FORGE_VERDICT' "$tdir/qa.last" 2>/dev/null; then
    carry_findings "$tdir"
  elif [ -s "$tdir/retry_findings.md" ]; then
    note "$id: no new review since the last retry — reusing the previous findings"
  else
    note "$id: no previous QA findings to pass on (last status was $st)"
    : > "$tdir/retry_findings.md"
    rm -f "$tdir/retry_findings.commit" "$tdir/retry_findings.source" "$tdir/retry_findings.session" "$tdir/retry_findings.resolved" \
          "$tdir/retry_findings.dwarf.session" "$tdir/retry_findings.dwarf.resolved"
  fi
  # A QA-only resume (an unreviewed verdict, or a QA-stage infrastructure stop) re-asks the
  # reviewer about work that is already committed; the dwarf does not run, so it is no moment
  # to change the implementer. Both branches above wrote the `resume` marker; it holds only
  # while the worktree is still what was reviewed, which do_task_body checks again.
  local qa_only=0
  if resume_check "$PLAN" "$id"; then
    qa_only=1
    [ "$st" = UNKNOWN ] && note "$id: the reviewer gave no verdict — re-running QA on the unchanged work"
    [ "$st" = INVALIDATED ] && note "$id: the last review was voided — re-running QA on the unchanged work"
    [ "$st" = INTERRUPTED ] && note "$id: the run stopped during its review — re-running QA on the committed work"
  fi
  # Who decides the next implementer, in this order: an explicit --dwarf (the human's call,
  # source `retry`), a pin (the human's call, applied once, source `pin`), then the retry
  # policy (forge-route.py escalation): after escalate_after failed attempts on one model
  # (default 3) the next attempt goes a tier up in the user's own pools instead of repeating
  # the dispatch whose fourth try passes least often, or the task stops with a split
  # suggestion.
  local cur next rc esc_source="" pinned="" has_pin=0 per_model=""
  cur="$(field "$T" "$id" dwarf)"
  [ -f "$tdir/escalation.pin" ] && [ ! -L "$tdir/escalation.pin" ] && has_pin=1
  if [ -n "$newdwarf" ]; then
    esc_source=retry
    rm -f "$tdir/escalation.stop" "$tdir/split.suggested" "$tdir/escalation.next"
  elif [ "$has_pin" = 1 ] && [ "$qa_only" = 1 ]; then
    note "$id: the escalation pin waits for the next full retry (this one only re-runs QA)"
  elif [ "$has_pin" = 1 ] && ! escalation_record_ok "$PLAN" "$id"; then
    # Before the claim: a refused record leaves the pin unclaimed and tasks.tsv as it was.
    note "$id: could not record the escalation in escalations.tsv; nothing was retried"
    rm -f "$tdir/retry_findings.next"
    return 1
  elif [ "$has_pin" = 1 ] && pinned="$(claim_pin "$tdir")"; then
    esc_source=pin
    newdwarf="$pinned"
    note "$id: applying the pinned escalation to $pinned"
  else
    next="$(python3 "$SKILL_DIR/scripts/forge-route.py" escalation --plan "$PLAN" --task "$id")"; rc=$?
    if [ "$rc" = 3 ]; then
      rm -f "$tdir/retry_findings.next"
      note "$(cat "$tdir/split.suggested" 2>/dev/null)"
      return 3
    fi
    if [ -n "$next" ]; then
      # retry_per_model replaces escalate_after (forge-route.py escalation). The note names the
      # count that moved the task, and does not point at a flag that no longer governs the plan.
      per_model="$(tr -d '[:space:]' 2>/dev/null < "$PLAN/retry_per_model" || true)"
      case "$per_model" in
        [1-9]|[1-9][0-9]) ;;
        *) per_model="" ;;
      esac
      if [ -n "$per_model" ]; then
        note "$id: escalating from $cur to $next after $per_model failed attempts on one model"
      else
        note "$id: escalating from $cur to $next after $(cat "$PLAN/escalate_after" 2>/dev/null || echo 3) failed attempts on one model (--escalate-after 0 turns this off)"
      fi
      newdwarf="$next"
      esc_source=policy
    fi
  fi
  # The same spec again is no escalation, except a pin: a human asked for it, so the
  # request is recorded and consumed.
  if [ "$newdwarf" = "$cur" ] && [ "$esc_source" != pin ]; then newdwarf=""; fi
  if [ -n "$newdwarf" ]; then
    write_escalation "$PLAN" "$id" "$cur" "$newdwarf" "$esc_source" || { rm -f "$tdir/retry_findings.next"; return 1; }
  fi
  [ "$st" != NEEDS_INPUT ] || commit_answer_findings "$tdir" || return 1
  rm -f "$tdir/noretry" "$tdir/decision.md" "$tdir/decision.from"
}

# Puts the next implementer in place: tasks.tsv, the escalations.tsv record and the dataset
# event. Returns 1, with tasks.tsv and a claimed pin given back, when nothing was changed.
write_escalation() { # write_escalation <plan> <id> <from> <to> <retry|pin|policy>
  local PLAN="$1" id="$2" cur="$3" newdwarf="$4" esc_source="$5" tdir="$1/tasks/$2" line qa
  # A pin is held to its record: whether the record can be written is learned before
  # anything is changed, so a failure there leaves tasks.tsv and the pin as they were.
  if [ "$esc_source" = pin ] && ! escalation_record_ok "$PLAN" "$id"; then
    note "$id: could not record the escalation in escalations.tsv; nothing was retried"
    settle_pin "$tdir" restore
    return 1
  fi
  # Written into tasks.tsv rather than kept in a side file: the table then shows the
  # model that will actually be spent, and plan's rule that an explicit column value
  # survives a re-plan protects the escalation for free. Rewritten first, so a failed
  # rewrite is never recorded as an escalation that happened.
  if [ "$newdwarf" != "$cur" ]; then
    set_dwarf "$PLAN" "$id" "$newdwarf" || {
      note "$id: could not write $newdwarf into tasks.tsv; nothing was retried"
      [ "$esc_source" = pin ] && settle_pin "$tdir" restore
      return 1
    }
  fi
  # The rewrite loses which model failed first, and an escalation is exactly the record
  # of "this tier was too weak for this task". The last column says who decided: forge's
  # policy, a human's `retry --dwarf`, or a pin.
  line="$(printf '%s\t%s\t%s\t%s\t%s' "$(date +%s)" "$(cat "$tdir/attempt" 2>/dev/null || echo 0)" \
      "$cur" "$newdwarf" "$esc_source")"
  if ! escalation_record_line "$PLAN" "$id" "$line" && [ "$esc_source" = pin ]; then
    # The rewrite is undone with the record, so the pin given back is still a real
    # escalation next time, not a same-spec one that hides the model it replaced.
    if [ "$newdwarf" = "$cur" ] || set_dwarf "$PLAN" "$id" "$cur"; then
      note "$id: could not record the escalation in escalations.tsv; nothing was retried"
      settle_pin "$tdir" restore
      return 1
    fi
    note "$id: could not record the escalation in escalations.tsv, and tasks.tsv could not be put back to $cur; it keeps $newdwarf, so the pin is consumed and the retry goes on"
  fi
  # Recorded at the rewrite itself: it happens before the retried attempt begins, so no
  # attempt capture would ever see it as something that attempt produced.
  forge_dataset_event escalation --dir "$PLAN" --task "$id" --set "from=$cur" \
    --set "to=$newdwarf" --set "after_attempt=$(cat "$tdir/attempt" 2>/dev/null || echo 0)" \
    --set "source=$esc_source"
  # A pin, like an explicit --dwarf, settles the retry policy's verdicts about this task.
  [ "$esc_source" = pin ] && rm -f "$tdir/escalation.stop" "$tdir/split.suggested"
  rm -f "$tdir/escalation.next"
  [ "$esc_source" = pin ] && settle_pin "$tdir" done
  # The move may have put the task on its reviewer's model. Then the next of the reviewer's own pool reads
  # it, as `plan` hands reviewers out: a task is not reviewed by the model that wrote it where another is there.
  if qa="$(python3 "$SKILL_DIR/scripts/forge-route.py" qa-fallback --plan "$PLAN" --task "$id" --if-same)" \
      && [ -n "$qa" ] && set_qa "$PLAN" "$id" "$qa"; then
    note "$id: its reviewer runs the model that writes it now, so $qa reviews it instead"
  fi
  return 0
}

# An infrastructure stop dispatched again by the scheduler. It is no retry: no attempt or
# budget is spent, the findings carried forward stay, and the retry policy is not asked. But
# unless the stop came at QA (and the reviewed work is intact), the entry is a full
# implementer attempt, so a pending pin applies here exactly as prepare_retry applies it.
# Returns 1 when a claimed pin could not be put in place; the task is then not resumed.
prepare_resume() { # prepare_resume <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" pinned
  [ -f "$tdir/escalation.pin" ] && [ ! -L "$tdir/escalation.pin" ] || return 0
  if resume_check "$PLAN" "$id"; then
    note "$id: the escalation pin waits for the next full retry (this resume only re-runs QA)"
  elif ! escalation_record_ok "$PLAN" "$id"; then
    note "$id: could not record the escalation in escalations.tsv; nothing was retried"
    return 1
  elif pinned="$(claim_pin "$tdir")"; then
    note "$id: applying the pinned escalation to $pinned"
    write_escalation "$PLAN" "$id" "$(field "$PLAN/tasks.tsv" "$id" dwarf)" "$pinned" pin || return 1
  fi
  return 0
}

# --infra-fallback: a lateral stop (capacity, a usage limit, ...) moves the task to the next healthy
# member of its own tier pool (forge-route.py fallback). A move is no escalation: it is recorded in
# tasks/<id>/lateral.tsv and as a `lateral` dataset event, not in escalations.tsv, so the retry
# policy's streak carries across it. No attempt is spent: the stop already refunded it. Returns
# 1, changing nothing, when there is no candidate, a pin is waiting (a human's choice wins) or the
# move cannot be recorded. The fourth argument names the cause of the stop.
# The fifth names the stage that stopped: dwarf (the default) or qa. A review that stopped moves to a
# peer reviewer of the plan's qa-routing.json (forge-route.py qa-fallback), keeping its attempt and its
# `resume` marker, so the next entry is a QA-only dispatch to the new reviewer; a pin waits for the
# next full retry as it does for any QA-only resume, and the escalation streak is not touched.
prepare_fallback() { # prepare_fallback <plan> <id> <excluded harness/model,...> [<cause> [<dwarf|qa>]]
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" role="${5:-dwarf}" setter=set_dwarf cur pick cause attempt line phrase
  if [ "$role" = qa ]; then
    setter=set_qa
    # A stopped review keeps its attempt only through a valid QA-only resume; a task not yet started
    # (held back by its reviewer's pause) has none to keep, and its full dispatch takes the peer.
    if [ -e "$tdir/resume" ] || [ -n "$(cat "$tdir/status" 2>/dev/null)" ]; then
      resume_check "$PLAN" "$id" || return 1
    fi
    cur="$(field "$PLAN/tasks.tsv" "$id" qa)"
    pick="$(python3 "$SKILL_DIR/scripts/forge-route.py" qa-fallback --plan "$PLAN" --task "$id" --exclude "$3")" || return 1
  else
    [ -e "$tdir/escalation.pin" ] && return 1
    cur="$(field "$PLAN/tasks.tsv" "$id" dwarf)"
    pick="$(python3 "$SKILL_DIR/scripts/forge-route.py" fallback --plan "$PLAN" --task "$id" --exclude "$3")" || return 1
  fi
  [ -n "$pick" ] || return 1
  cause="${4:--}"
  attempt="$(cat "$tdir/attempt" 2>/dev/null || echo 0)"
  # Learned before anything changes, as a pin's record is: a refused record leaves tasks.tsv as it was.
  if ! lateral_record_ok "$PLAN" "$id"; then
    note "$id: could not record the lateral move in lateral.tsv; nothing was moved"
    return 1
  fi
  "$setter" "$PLAN" "$id" "$pick" || { note "$id: could not write $pick into tasks.tsv; nothing was moved"; return 1; }
  line="$(printf '%s\t%s\t%s\t%s\t%s\t%s' "$(date +%s)" "$attempt" "$role" "$cur" "$pick" "$cause")"
  if ! lateral_record_line "$PLAN" "$id" "$line"; then
    if "$setter" "$PLAN" "$id" "$cur"; then
      note "$id: could not record the lateral move in lateral.tsv; nothing was moved"
    else
      note "$id: could not record the lateral move in lateral.tsv, and tasks.tsv could not be put back to $cur; it keeps $pick"
    fi
    return 1
  fi
  forge_dataset_event lateral --dir "$PLAN" --task "$id" --set "role=$role" --set "from=$cur" --set "to=$pick" \
    --set "cause=$cause" --set "attempt=$attempt"
  # A review's move keeps the escalation streak: only the stop's status and record are cleared.
  if [ "$role" = qa ]; then rm -f "$tdir/status" "$tdir/infra.txt"; else rm -f "$tdir/escalation.next" "$tdir/status" "$tdir/infra.txt"; fi
  # The note names the cause: a capacity stop (also when none came) and a spent budget have their
  # own words; any other class is shown as classed.
  case "$cause" in
    -|capacity) phrase='is at capacity' ;;
    budget) phrase='is out of budget' ;;
    *) phrase="stopped ($cause)" ;;
  esac
  if [ "$role" = qa ]; then
    note "$id: reviewer $cur $phrase; moving sideways to reviewer $pick (same tier)"
  else
    note "$id: $cur $phrase; moving sideways to $pick (same tier)"
  fi
}

# The next entry of a STALE task (#150): its prompt or approach changed while the attempt ran, so the
# attempt was not reviewed and spent nothing. The attempt number is given back (as a dwarf-stage infra
# stop does), the implementer is told what changed, and no escalation, decision or attempt-cap gate runs:
# nothing was spent. The status is cleared by the caller.
# --- messages for the next attempt (#134) --------------------------------------
# `forge control steer` queues them in tasks/<id>/steer.jsonl. As an implementer attempt starts,
# steer_take moves them to steered.<attempt>.jsonl under the control lock; steer_section prints them
# into that attempt's implementer and reviewer prompts (again on a re-dispatch of the same attempt),
# and into those of every later attempt, as said before.
steer_take() { # steer_take <plan> <id> <attempt>
  # steer.inbox.jsonl: live messages an earlier attempt's killed dispatch never sent (#252).
  [ -s "$1/tasks/$2/steer.jsonl" ] || [ -s "$1/tasks/$2/steer.inbox.jsonl" ] || [ -e "$1/tasks/$2/steer.live" ] || return 0
  local moved
  moved="$(python3 "$SKILL_DIR/scripts/forge-control.py" _steer-take "$1" "$2" "$3" 2>&1)" \
    || { note "$2: the waiting messages could not be given to attempt $3 ($moved); they stay for the next one"; return 0; }
  [ "${moved:-0}" = 0 ] || note "$2: attempt $3 gets $moved message(s) from the user (forge control steer)"
}

# What the user told the task, for this attempt and on the ones before it (forge_talk.py). A task that was told nothing
# starts no process for it.
steer_section() { # steer_section <tdir> <attempt> dwarf|qa
  local said
  for said in "$1"/steered.*.jsonl "$1/answers.jsonl"; do
    [ -s "$said" ] || continue
    python3 "$SKILL_DIR/scripts/forge_talk.py" told "$1" "$2" "$3"
    return
  done
}

prepare_prompt_retry() { # prepare_prompt_retry <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" st attempt n
  st="$(task_status "$PLAN" "$id")"
  if [ "$st" != STALE ]; then
    note "$id: is $st, not STALE; --prompt only prepares a task whose prompt changed during its attempt"
    return 2
  fi
  attempt="$(cat "$tdir/attempt" 2>/dev/null)"
  case "$attempt" in ''|*[!0-9]*) attempt=0 ;; esac
  [ "$attempt" -gt 0 ] && echo $((attempt - 1)) > "$tdir/attempt"
  {
    printf 'The requirements changed while you worked on this task. The full new requirements are above; what changed follows.\n\n'
    printf 'Bring your committed work in line with the new text, keep what still holds, and explain anything you change.\n\n'
    printf '```diff\n'
    cat "$tdir/stale.diff" 2>/dev/null
    printf '```\n'
    # Changed during the review (#212): that review judged the old text, so its verdict did not count, but
    # what it found may still hold.
    if [ -s "$tdir/qa.stale.last" ]; then
      printf '\nThe review of your previous work finished after the change, so it judged the old text and its verdict does not count. What it said, for reference (check each point against the new requirements):\n\n'
      cat "$tdir/qa.stale.last"
      printf '\n'
    fi
  } > "$tdir/.retry_findings.md.tmp" && mv "$tdir/.retry_findings.md.tmp" "$tdir/retry_findings.md" || return 1
  rm -f "$tdir/qa.stale.last"
  printf 'prompt\n' > "$tdir/.retry_findings.source.tmp" && mv "$tdir/.retry_findings.source.tmp" "$tdir/retry_findings.source" || return 1
  rm -f "$tdir/retry_findings.commit" "$tdir/resume" "$tdir/retry_findings.session" "$tdir/retry_findings.resolved"
  if [ -f "$PLAN/implementer_session" ]; then
    carry_implementer_session "$tdir"
  else
    for n in session resolved; do rm -f "$tdir/retry_findings.dwarf.$n"; done
  fi
  # The stale attempt was never reviewed, and the requirements it worked from are gone. A re-dispatch
  # that keeps its committed work (a wording fix needs no code change) must be reviewed, not refused as
  # "identical to the previous attempt": forge-parallel.sh compares the new diff with changes.prev.diff,
  # which a dwarf stage fills from changes.diff, so neither is left for it to compare. The stale diff of
  # the prompt (stale.diff) and committed.diff stay as the record.
  rm -f "$tdir/changes.diff" "$tdir/changes.prev.diff"
  rm -f "$tdir/status" "$tdir/noretry"
}

# An IMPLEMENTED task that no group reviews any more (#140): it stopped for its group's review, and its group now
# reviews each task alone, or it is in no group since. The committed work was judged by nobody, so its next entry is a
# QA-only resume: the implementer does not run and no attempt is spent. A worktree that changed since runs the full task.
prepare_own_review() { # prepare_own_review <plan> <id>
  local tdir="$1/tasks/$2"
  echo qa > "$tdir/resume" || return 1
  resume_check "$1" "$2" && note "$2: implemented, and no longer reviewed with its group — reviewing it alone (no attempt spent)"
  rm -f "$tdir/status"
}

# The scheduler's `_prepare_retry` target: prepare, then clear the status so the task
# reads as PENDING again. `retry` clears it itself, after its own preflight. With --resume it
# prepares an infrastructure stop's resume instead (prepare_resume), and the status stays;
# with --review the first review of its own for a task its group no longer reviews (prepare_own_review);
# with --overtaken the next review of a task that stopped for files other tasks have changed since (overtaken_task);
# with --dwarf <spec> the spec is the explicit new implementer; --fallback <pairs> [--cause <cause> [--role qa]]
# is prepare_fallback.
retry_for_scheduler() { # retry_for_scheduler <plan> <id> [--resume | --review | --overtaken | --prompt | --dwarf <spec> | --fallback <pairs> [--cause <cause> [--role qa]]]
  if [ "${3:-}" = --prompt ]; then
    prepare_prompt_retry "$1" "$2"
    return $?
  fi
  if [ "${3:-}" = --review ]; then
    prepare_own_review "$1" "$2"
    return $?
  fi
  if [ "${3:-}" = --overtaken ]; then
    # Only a task that waits for a person because of files of other tasks, whichever of them has come in since.
    [ "$(task_status "$1" "$2")" = NEEDS_DECISION ] && [ "$(decision_from "$1/tasks/$2")" = FAIL ] || return 1
    case ", $(sed -n '1s/^reasons: //p' "$1/tasks/$2/decision.md" 2>/dev/null)," in *", plan,"*) ;; *) return 1 ;; esac
    overtaken_task "$1" "$2" || return 1
    rm -f "$1/tasks/$2/status" "$1/tasks/$2/decision.md" "$1/tasks/$2/decision.from"
    return 0
  fi
  if [ "${3:-}" = --resume ]; then
    # An infrastructure stop spends no attempt, but the resume starts one: at the cap it is stopped for a decision.
    attempt_cap_gate "$1" "$2" INFRA "" || return 4
    prepare_resume "$1" "$2"
    return $?
  fi
  if [ "${3:-}" = --fallback ]; then
    local cause="" role=dwarf
    if [ "${5:-}" = --cause ]; then cause="${6:-}"; fi
    if [ "${7:-}" = --role ]; then role="${8:-dwarf}"; fi
    prepare_fallback "$1" "$2" "${4:-}" "$cause" "$role"
    return $?
  fi
  # --dwarf: `forge control retry --dwarf`, the same explicit escalation as `retry --dwarf`.
  # --decide, --reason and --approved: the same request for a NEEDS_DECISION task, which only a
  # decision resumes (retry_decision_gate refuses the rest).
  local PLAN="$1" id="$2" newdwarf="" decide="" reason="" approved=0 st
  shift 2
  while [ $# -gt 0 ]; do
    case "$1" in
      --dwarf) [ -n "${2:-}" ] || die "_prepare_retry: --dwarf needs a spec"; newdwarf="$2"; shift 2 ;;
      --decide) decide="${2:-}"; shift 2 ;;
      --reason) reason="${2:-}"; shift 2 ;;
      --approved) approved=1; shift ;;
      *) die "_prepare_retry: unknown option '$1'" ;;
    esac
  done
  st="$(task_status "$PLAN" "$id")"
  retry_decision_gate "$PLAN" "$id" "$st" "$decide" "$newdwarf" "$reason" "$approved"
  if forge_decide_is_split "$decide"; then
    # A split queued into the live run (#153): `forge control retry --decide split` checked the subtasks and
    # stored them as the task's proposal. The split grants the one attempt that reviews the whole task.
    attempt_cap_gate "$PLAN" "$id" "$st" retry=1 || return 4
    retry_split "$PLAN" "$id" "$decide" "$reason" "" "" user || return $?
    rm -f "$PLAN/tasks/$id/status"
    return 0
  fi
  # A CONFLICT task that passed review (#271): re-based on the integration branch, no attempt spent.
  if [ "$st" = CONFLICT ] && [ -z "$decide" ] && remerge_eligible "$PLAN" "$id"; then
    prepare_remerge "$PLAN" "$id" "$newdwarf" || return $?
    rm -f "$PLAN/tasks/$id/status"
    return 0
  fi
  # At its attempt cap (#69), a scheduler's or a control's retry is stopped for a decision, not dispatched.
  attempt_cap_gate "$PLAN" "$id" "$st" "$decide" || return 4
  if [ "$st" = NEEDS_DECISION ]; then
    retry_decided "$PLAN" "$id" "$decide" "$newdwarf" "$reason" || return $?
  else
    prepare_retry "$PLAN" "$id" "$newdwarf" || return $?
  fi
  rm -f "$PLAN/tasks/$id/status"
}

# --- implementer guards ---------------------------------------------------------
# Observed facts, never self-reports. They warn and are recorded in guard.txt; they do
# not change a task's status, because the diff and the reviewer still decide that.
guard_before_dwarf() { # guard_before_dwarf <wt> <tdir>
  rm -f "$2/guard.txt"
  git -C "$1" rev-parse HEAD > "$2/dwarf.head.before" 2>/dev/null || rm -f "$2/dwarf.head.before"
  git -C "$1" symbolic-ref -q HEAD > "$2/dwarf.ref.before" 2>/dev/null || echo detached > "$2/dwarf.ref.before"
}

guard_after_dwarf() { # guard_after_dwarf <wt> <tdir> <id>
  local wt="$1" tdir="$2" id="$3" h0 h1 r0 r1 n g="$2/guard.txt" line
  : > "$g"
  h0="$(cat "$tdir/dwarf.head.before" 2>/dev/null)"; h1="$(git -C "$wt" rev-parse HEAD 2>/dev/null)"
  r0="$(cat "$tdir/dwarf.ref.before" 2>/dev/null)"; r1="$(git -C "$wt" symbolic-ref -q HEAD 2>/dev/null || echo detached)"
  if [ -n "$h0" ] && [ -n "$h1" ] && [ "$h0" != "$h1" ]; then
    n="$(git -C "$wt" rev-list --count "$h0..$h1" 2>/dev/null || echo '?')"
    printf 'self-commit: the implementer committed (%s new commit(s)) although it was told not to; the cumulative diff against the task base is still what gets reviewed\n' "$n" >> "$g"
  fi
  if [ -n "$r0" ] && [ "$r0" != "$r1" ]; then
    printf 'branch switch: the implementer changed the checked-out ref from %s to %s; the work is rejected as INVALIDATED unless it ends on the task branch\n' "$r0" "$r1" >> "$g"
  fi
  if [ -s "$tdir/dwarf.orphans" ]; then
    printf 'orphan processes: %s process(es) the implementer left running were stopped (listed in %s)\n' \
      "$(wc -l < "$tdir/dwarf.orphans" | tr -d ' ')" "$tdir/dwarf.orphans" >> "$g"
  fi
  if [ -s "$tdir/dwarf.last" ]; then
    python3 "$SKILL_DIR/scripts/forge-guard.py" promises "$tdir/dwarf.last" 2>/dev/null |
      while IFS= read -r line; do
        printf 'promised later work: %s\n' "$line"
      done >> "$g"
  fi
  if [ -s "$g" ]; then
    while IFS= read -r line; do note "$id: guard — $line"; done < "$g"
  else
    rm -f "$g"
  fi
  return 0
}

# --- QA severity gate -----------------------------------------------------------
# The bash mirror of forge-contract.py's DEFAULT_THRESHOLD; a test asserts the two agree.
FORGE_QA_THRESHOLD_DEFAULT=P2

# qa_threshold_walk <plan> <id> -> "<level> <set|default>": the per-task file, then the plan
# file, then the default. "none" in a file means nothing is tolerated, the same as P3 (so a
# per-task none still exempts a task from a plan-wide tolerant threshold). Anything but P0-P3
# or none is ignored: a garbage per-task value falls through to the plan file, a garbage plan
# value to the default. An empty id reads the plan level only (the approval table).
qa_threshold_walk() {
  local f v
  for f in "$1/tasks/$2/qa_threshold" "$1/qa_threshold"; do
    [ -n "$2" ] || [ "$f" = "$1/qa_threshold" ] || continue
    [ -s "$f" ] || continue
    v="$(head -1 "$f" | tr -d ' \r' | tr 'a-z' 'A-Z')"
    case "$v" in
      P0|P1|P2|P3) printf '%s set\n' "$v"; return 0 ;;
      NONE) printf 'P3 set\n'; return 0 ;;
    esac
  done
  printf '%s default\n' "$FORGE_QA_THRESHOLD_DEFAULT"
}

qa_threshold_for() { # qa_threshold_for <plan> <id> -> the effective threshold, always a value
  local v; v="$(qa_threshold_walk "$1" "$2")"; printf '%s\n' "${v%% *}"
}

qa_threshold_source() { # qa_threshold_source <plan> <id> -> set | default
  local v; v="$(qa_threshold_walk "$1" "$2")"; printf '%s\n' "${v##* }"
}

# qa_threshold_notice <plan>: one line naming the plan-level threshold in force and where it came
# from, when $PLAN/qa_threshold sets one other than the default; nothing otherwise. `review
# --qa-threshold` writes that same file, so without this a later `run` changes its gate
# silently (#226).
qa_threshold_notice() {
  local v level
  v="$(qa_threshold_walk "$1" "")"; level="${v%% *}"
  [ "${v##* }" = set ] && [ "$level" != "$FORGE_QA_THRESHOLD_DEFAULT" ] || return 0
  printf 'QA threshold in force: %s, from %s/qa_threshold (the default is %s; --qa-threshold default or forge control set %s qa-threshold default resets it)\n' \
    "$level" "$1" "$FORGE_QA_THRESHOLD_DEFAULT" "$1"
}

# Epoch seconds with milliseconds, for the flip log and FORGE_RUN_STARTED. Whole seconds cannot
# tell a flip from just before a run started apart from one in the same second after it.
forge_now() { python3 -c 'import time; print("%.3f" % time.time())' 2>/dev/null || date +%s; }

# The gate goes both ways, at the effective threshold. A reviewer's FAIL whose confirmed
# findings are all labelled and less severe than the threshold is accepted as
# PASS-with-known-issues; the literal status stays PASS, so the merge path and the scheduler
# need no new vocabulary. A PASS that lists a blocking CONFIRMED finding (at the
# threshold or worse, or with no severity) becomes FAIL.
# The optional 5th argument is the threshold the caller already used for this attempt's review
# prompt; when given it is used as-is, so a change to the files between the prompt and the
# gate cannot split one attempt across two thresholds. Absent (or empty), the files are read.
qa_gate() { # qa_gate <plan> <id> <tdir> <verdict> [threshold]
  local plan="$1" id="$2" tdir="$3" verdict="$4" thr="${5:-}" line worst greason
  rm -f "$tdir/qa.gate" "$tdir/known_issues.md"
  [ -n "$thr" ] || thr="$(qa_threshold_for "$plan" "$id")"
  line="$(python3 "$SKILL_DIR/scripts/forge-contract.py" gate --verdict "${verdict:-UNKNOWN}" \
      --qa-last "$tdir/qa.last" --threshold "$thr" --known-issues "$tdir/known_issues.md" 2>/dev/null)" || return 0
  [ -n "$line" ] || return 0
  printf '%s\t%s\n' "$thr" "$line" > "$tdir/qa.gate"
  # #264: cases the brief's `## Out of scope` covers are notes, not findings; say how many there were.
  local oos
  oos="$(grep -E '^[[:space:]>*_`+-]*FORGE_OUT_OF_SCOPE:' "$tdir/qa.last" 2>/dev/null | grep -vc '<entry number>')"
  if [ "${oos:-0}" -gt 0 ] 2>/dev/null; then
    note "$id: the reviewer set $oos case(s) aside under the brief's Out of scope (FORGE_OUT_OF_SCOPE lines in $tdir/qa.last)"
  fi
  case "$(printf '%s' "$line" | awk -F'\t' '{print $1}')" in
    accept)
      echo PASS > "$tdir/status"
      note "$id: the reviewer said FAIL, but every confirmed finding is less severe than the $thr threshold — accepted with known issues ($tdir/known_issues.md)" ;;
    fail)
      echo FAIL > "$tdir/status"
      worst="$(printf '%s' "$line" | awk -F'\t' '{print $2}')"
      greason="$(printf '%s' "$line" | awk -F'\t' '{print $6}')"
      if [ "$greason" = tests ]; then
        note "$id: the reviewer said PASS but reported failing tests — forge made it FAIL"
      else
        note "$id: the reviewer said PASS but listed a CONFIRMED finding at or above the $thr threshold (worst $worst) — forge made it FAIL"
      fi
      # A scheduled task's notes go to its task.out, and a later attempt replaces qa.gate: this
      # log is what lets the run's summary say forge overrode a verdict (report_gate_flips).
      printf '%s\t%s\t%s\t%s\t%s\n' "$(forge_now)" "$(cat "$tdir/attempt" 2>/dev/null || echo 0)" "$thr" "$worst" "${greason:-findings}" \
        >> "$tdir/qa.flips" ;;
  esac
  return 0
}

# --review-fixes: after a review that reached a verdict, take what the reviewer repaired in its own copy
# (forge_take_fixes) and make it the task's reviewed state, so every later step (the merge, a retry, accept) sees
# one commit that holds the attempt and the repair. A repair forge refuses leaves the attempt as it was, and the
# findings the reviewer had marked [FIXED] are open again for the gate. 1: git failed; the status says so.
task_take_fixes() { # task_take_fixes <plan> <id> <tdir> <wt> <snapshot> <base> <reviewed> <attempt> <title> [read]
  local plan="$1" id="$2" tdir="$3" wt="$4" snap="$5" base="$6" reviewed="$7" attempt="$8" title="$9" rc state commit files lines unread
  forge_take_fixes "$snap" "$wt" "$base" "$reviewed" "$tdir" "$(field "$plan/tasks.tsv" "$id" files)" \
    "forge($id) attempt $attempt, fixed in review: $title" "${10:-}"
  rc=$?
  if [ "$rc" = 2 ]; then
    echo ERROR > "$tdir/status"; note "$id: could not take the reviewer's fixes from its copy (git or python3 failed)"; return 1
  fi
  [ -s "$tdir/review.fixes" ] || return 0
  read -r state commit files lines unread < "$tdir/review.fixes"
  if [ "$state" = taken ]; then
    git -C "$wt" diff --binary "$base" "$commit" -- . ':(exclude).forge' > "$tdir/changes.diff" \
      && cp "$tdir/changes.diff" "$tdir/committed.diff" \
      && forge_fingerprint "$wt" > "$tdir/source.fingerprint.tmp" && mv "$tdir/source.fingerprint.tmp" "$tdir/source.fingerprint" \
      && printf '%s\n' "$commit" > "$tdir/reviewed.commit" || { echo ERROR > "$tdir/status"; return 1; }
    forge_dataset_event review_fixes --dir "$plan" --task "$id" --set state=taken --set files="$files" --set lines="$lines" \
      ${unread:+--set unread=yes} --file fixes="$tdir/review.fixes.diff"
    note "$id: the reviewer fixed what it found in its own copy — taken as ${commit:0:12} ($lines line(s) in $files file(s); $tdir/review.fixes.diff)"
  elif [ "$state" = left ]; then
    forge_dataset_event review_fixes --dir "$plan" --task "$id" --set state=left --set lines="$commit" \
      --file fixes="$tdir/review.fixes.diff"
    note "$id: files changed in the reviewer's copy ($commit line(s)), but it reported no fix, so they were left there (see $tdir/review.fixes.diff)"
  else
    state="$(sed -n 's/^refused //p' "$tdir/review.fixes")"
    python3 "$SKILL_DIR/scripts/forge-contract.py" unfix --qa-last "$tdir/qa.last" --why "$state" > "$tdir/.qa.last.tmp" \
      && mv "$tdir/.qa.last.tmp" "$tdir/qa.last" || { rm -f "$tdir/.qa.last.tmp"; echo ERROR > "$tdir/status"; return 1; }
    forge_dataset_event review_fixes --dir "$plan" --task "$id" --set state=refused --set reason="$state" \
      --file fixes="$tdir/review.fixes.diff"
    note "$id: the reviewer's own fixes were not taken: $state (see $tdir/review.fixes.diff)"
  fi
  forge_log_fixes "$tdir" "$attempt"
}

# --- report blocks ----------------------------------------------------------------
# The id column is as wide as the plan's longest task id, and never narrower than 14. Here and
# not in forge-parallel.sh, which uses it too, because this file is also sourced on its own.
id_col_width() { # id_col_width <tsv...> -> longest col-1 task id length across readable TSVs, at least 14
  local w=14 f n=0
  for f in "$@"; do
    [ -r "$f" ] || continue
    n="$(awk -F'\t' '!/^#/ && NF { if (length($1) > m) m = length($1) } END { print m + 0 }' "$f" 2>/dev/null)" || n=0
    [ "$n" -gt "$w" ] && w="$n"
  done
  echo "$w"
}

# The wording of each line, and what the causes need, is forge_infra.py's; this block only lays them out.
# A lateral move is news whether or not a task is still paused, so its lines come out either way.
report_infra() { # report_infra <plan>
  local plan="$1" id n=0 infra_ids="" moved held needs=1
  for id in $(all_ids "$plan/tasks.tsv"); do
    [ "$(task_status "$plan" "$id")" = INFRA ] || continue
    [ "$n" = 0 ] && echo "paused on an infrastructure failure (not a task failure, no attempt spent):"
    n=$((n+1)); infra_ids="$infra_ids $id"
    python3 "$SKILL_DIR/scripts/forge_infra.py" stop "$plan" "$id"
  done
  [ "$n" = 0 ] || ! python3 "$SKILL_DIR/scripts/forge_infra.py" needs-you "$plan" $infra_ids || needs=0
  # Tasks a pause held back never stopped, so they are not INFRA: the pause the run ended with names them.
  held="$(python3 "$SKILL_DIR/scripts/forge_infra.py" held "$plan")" && needs=0
  if [ -n "$held" ]; then
    echo "held back by an infrastructure pause (not started, no attempt spent):"
    echo "$held"
  fi
  if [ "$n" -gt 0 ] || [ -n "$held" ]; then
    if [ "$needs" = 0 ]; then
      echo "  fix what is marked 'needs you', then re-run: forge-parallel.sh run $plan"
    else
      echo "  fix the cause (quota, login, network), then re-run: forge-parallel.sh run $plan"
    fi
    echo
  fi
  moved="$(python3 "$SKILL_DIR/scripts/forge_infra.py" moved "$plan" "${FORGE_RUN_STARTED:-0}")"
  if [ -n "$moved" ]; then
    echo "$moved"
    echo
  fi
  return 0
}

report_known_issues() { # report_known_issues <plan>
  local plan="$1" id n=0 p=0 id_w
  id_w="$(id_col_width "$plan/tasks.tsv")"
  # Work the unattended policy merged although its reviewer rejected it (#263), apart from the rest:
  # a script and a person reading the summary must not take it for a clean pass.
  for id in $(all_ids "$plan/tasks.tsv"); do
    grep -qx 'by=forge' "$plan/tasks/$id/accepted.by" 2>/dev/null || continue
    case "$(task_status "$plan" "$id")" in PASS|MERGED) ;; *) continue ;; esac
    [ "$p" = 0 ] && echo "accepted by --on-decision accept (its reviewer said FAIL; nobody was there to decide; the findings are open):"
    p=$((p+1))
    printf '  %-*s %s finding(s)  %s\n' "$id_w" "$id" "$(grep -c '^- ' "$plan/tasks/$id/known_issues.md" 2>/dev/null || echo 0)" "$plan/tasks/$id/known_issues.md"
  done
  [ "$p" -gt 0 ] && echo
  for id in $(all_ids "$plan/tasks.tsv"); do
    [ -s "$plan/tasks/$id/known_issues.md" ] || continue
    grep -qx 'by=forge' "$plan/tasks/$id/accepted.by" 2>/dev/null && continue
    # A FAIL task's tolerated findings are on disk too (the gate writes them whatever its
    # decision), but nothing was accepted: only a passed or merged task's are.
    case "$(task_status "$plan" "$id")" in PASS|MERGED) ;; *) continue ;; esac
    [ "$n" = 0 ] && echo "known issues accepted (findings below the QA threshold, or accepted by a human):"
    n=$((n+1))
    printf '  %-*s %s finding(s)  %s\n' "$id_w" "$id" "$(grep -c '^- ' "$plan/tasks/$id/known_issues.md" 2>/dev/null || echo 0)" "$plan/tasks/$id/known_issues.md"
  done
  # What an adopted range kept: findings below the threshold, or a verdict --approved overrode.
  local dir
  for dir in $(awk -F'\t' '{ print $7 }' "$plan/adoptions.tsv" 2>/dev/null); do
    [ -s "$plan/$dir/known_issues.md" ] || continue
    [ "$n" = 0 ] && echo "known issues accepted (findings below the QA threshold, or accepted by a person):"
    n=$((n+1))
    printf '  %-*s %s finding(s)  %s\n' "$id_w" adopted "$(grep -c '^- ' "$plan/$dir/known_issues.md" 2>/dev/null)" "$plan/$dir/known_issues.md"
  done
  [ "$n" -gt 0 ] && echo
  report_open_findings "$plan"
  return 0
}

# What a fixing reviewer (plan --review-fixes) left for the person who asked: shown here, not only
# counted, because no later step takes it up again.
report_open_findings() { # report_open_findings <plan>
  local plan="$1" id n=0 line
  for id in $(all_ids "$plan/tasks.tsv"); do
    case "$(task_status "$plan" "$id")" in PASS|MERGED) ;; *) continue ;; esac
    while IFS= read -r line; do
      [ "$n" = 0 ] && echo "for you to decide (the reviewer left these open; they did not fail the change):"
      n=$((n+1))
      printf '  %s: %s\n' "$id" "$(printf '%s' "$line" | sed -E 's/^[[:space:]]*[-*+][[:space:]]*//; s/[[:space:]]*\{reach=[^}]*\}.*$//' | cut -c1-240)"
    done < <(grep -E '^[[:space:]]*[-*+][[:space:]].*P[0-3].{0,6}DECISION' "$plan/tasks/$id/known_issues.md" 2>/dev/null)
  done
  [ "$n" -gt 0 ] && echo
  return 0
}

# The PASS verdicts forge turned into FAIL, since FORGE_RUN_STARTED (set by run and retry;
# unset shows them all), including those whose task a later attempt fixed.
report_gate_flips() { # report_gate_flips <plan>
  local plan="$1" id n=0 at attempt thr worst greason id_w
  id_w="$(id_col_width "$plan/tasks.tsv")"
  for id in $(all_ids "$plan/tasks.tsv"); do
    [ -s "$plan/tasks/$id/qa.flips" ] || continue
    while IFS="$(printf '\t')" read -r at attempt thr worst greason; do
      awk -v at="${at:-0}" -v since="${FORGE_RUN_STARTED:-0}" 'BEGIN { exit !(at + 0 >= since + 0) }' || continue
      [ "$n" = 0 ] && echo "forge overrode the reviewer's verdict (PASS -> FAIL):"
      n=$((n+1))
      if [ "${greason:-findings}" = tests ]; then
        printf '  %-*s attempt %s: PASS -> FAIL at the %s threshold (reported failing tests)\n' "$id_w" "$id" "$attempt" "$thr"
      else
        printf '  %-*s attempt %s: PASS -> FAIL at the %s threshold (worst %s)\n' "$id_w" "$id" "$attempt" "$thr" "$worst"
      fi
    done < "$plan/tasks/$id/qa.flips"
  done
  [ "$n" -gt 0 ] && echo
  return 0
}

report_guard_notes() { # report_guard_notes <plan>
  local plan="$1" id n=0 line id_w
  id_w="$(id_col_width "$plan/tasks.tsv")"
  for id in $(all_ids "$plan/tasks.tsv"); do
    [ -s "$plan/tasks/$id/guard.txt" ] || continue
    [ "$n" = 0 ] && echo "implementer guard notes (observed by forge, not self-reported):"
    n=$((n+1))
    while IFS= read -r line; do printf '  %-*s %s\n' "$id_w" "$id" "$line"; done < "$plan/tasks/$id/guard.txt"
  done
  [ "$n" -gt 0 ] && echo
  return 0
}

report_verify_notes() { # report_verify_notes <dir holding verification.*, or a plan in several repositories: then each one's>
  local d="$1" name said
  if repos_several "$d"; then
    for name in $(repos_each "$d"); do
      said="$(report_verify_notes "$(repos_results "$d" "$name")")"
      [ -z "$said" ] || printf '%s:\n%s\n\n' "$name" "$said"
    done
    return 0
  fi
  if [ -s "$d/verification.lanes.json" ]; then
    # Lanes: per lane, from the runner's own record
    python3 - "$d" <<'PY'
import json, os, sys
d = sys.argv[1]
try:
    with open(os.path.join(d, 'verification.lanes.json'), encoding='utf-8') as fh:
        lanes = [l for l in json.load(fh).get('lanes') or [] if isinstance(l, dict) and l.get('name')]
except (OSError, ValueError, AttributeError):
    sys.exit(0)
lines = ['FLAKY: lane %s failed once and passed on rerun' % l['name'] for l in lanes if l.get('state') == 'flaky']
lines += ['known failures only: lane %s' % l['name'] for l in lanes if l.get('state') == 'known']
failed = [l['name'] for l in lanes if l.get('state') == 'fail']
if failed:
    lines.append('verification failed in lane%s %s: read %s' % ('s' if len(failed) > 1 else '', ', '.join(failed),
                                                                 os.path.join(d, 'verification.log')))
if lines:
    print('\n'.join(lines) + '\n')
PY
  elif [ -s "$d/verification.flaky" ]; then
    echo "FLAKY verification: the command failed once and passed on rerun — read $d/verification.log"
    echo "  before trusting this result; an intermittent failure can be a real bug."
    echo
  fi
  if [ -s "$d/verification.coverage.txt" ]; then
    echo "verification coverage (suites the project defines that the verify command does not run):"
    sed 's/^/  /' "$d/verification.coverage.txt"
    echo
  fi
  if [ "$(cat "$d/verification.status" 2>/dev/null)" = FAIL ] && [ -s "$d/verification.stale_setup" ]; then
    echo "warning: stale setup ($(cat "$d/verification.stale_setup")): generated files predate merged commits; use --setup-before-verify or prepend setup to the verify command"
    echo
  fi
  return 0
}

# Everything worth saying under the results table, in one call.
# Advisory notes under the approval table: tasks large enough that their first attempt
# usually fails review, and prompts with no acceptance criteria (forge-plan-check.py).
report_size() { # report_size <plan>
  python3 "$SKILL_DIR/scripts/forge-plan-check.py" size --plan "$1" 2>/dev/null || true
}

# The retry policy's verdicts: a task that stopped with a split suggestion, or whose next
# retry would go a tier up. Decided after every attempt, so a spent budget still says it.
# A pending pin is read from the file itself: it can be set between two attempts, and it
# outranks both verdicts (the retry applies it first). The converse needs care too: a pin
# withdrawn since the last attempt leaves the `escalation.next` that `--check` wrote for it,
# so a marker found with no pin pending is decided again rather than trusted.
report_escalations() { # report_escalations <plan>
  local plan="$1" id n=0 head pin id_w
  id_w="$(id_col_width "$plan/tasks.tsv")"
  head="retry policy (after $(cat "$plan/escalate_after" 2>/dev/null || echo 3) failed attempts on one model):"
  for id in $(all_ids "$plan/tasks.tsv"); do
    pin="$(pin_spec "$plan/tasks/$id/escalation.pin")"
    if [ -n "$pin" ] && [ "$(task_status "$plan" "$id")" != MERGED ]; then
      [ "$n" = 0 ] && echo "$head"
      n=$((n+1))
      if qa_only_next "$plan" "$id"; then
        printf '  %-*s its next retry goes to %s (pinned; after the QA-only re-run)\n' "$id_w" "$id" "$pin"
      else
        printf '  %-*s its next retry goes to %s (pinned)\n' "$id_w" "$id" "$pin"
      fi
      continue
    fi
    if [ -s "$plan/tasks/$id/escalation.next" ] && [ "$(task_status "$plan" "$id")" != MERGED ]; then
      python3 "$SKILL_DIR/scripts/forge-route.py" escalation --plan "$plan" --task "$id" --check \
        --qa-only-next "$(qa_only_next_flag "$plan" "$id")" >/dev/null 2>&1 || true
    fi
    if [ -s "$plan/tasks/$id/split.suggested" ]; then
      [ "$n" = 0 ] && echo "$head"
      n=$((n+1)); printf '  %-*s split suggested: %s\n' "$id_w" "$id" "$(cat "$plan/tasks/$id/split.suggested")"
    elif [ -s "$plan/tasks/$id/escalation.next" ] && [ "$(task_status "$plan" "$id")" != MERGED ]; then
      [ "$n" = 0 ] && echo "$head"
      n=$((n+1)); printf '  %-*s its next retry goes to %s\n' "$id_w" "$id" "$(cat "$plan/tasks/$id/escalation.next")"
    fi
  done
  [ "$n" -gt 0 ] && echo
  return 0
}

# A role's last message, so that whoever started the run needs to read nothing else to report it.
role_message() { # role_message <title> <file>
  [ -s "$2" ] || return 0
  echo "--- $1 ($2) ---"
  awk -v file="$2" '{ n += length($0) + 1 } n > 12000 { print "[... cut here; the rest is in " file "]"; exit } { sub(/\r$/, ""); print }' "$2"
  echo
}

# A run of one task prints both reports, as a solo run does. What the implementer chose or left open, and what the
# reviewer repaired, stands nowhere else in the summary. With more tasks it only names the files.
report_one_task() { # report_one_task <plan>
  local id="" n=0 t
  for t in $(all_ids "$1/tasks.tsv"); do id="$t"; n=$((n+1)); done
  [ "$n" = 1 ] || return 0
  role_message "The implementer's report" "$1/tasks/$id/dwarf.last"
  [ "$(cat "$1/tasks/$id/retry_findings.source" 2>/dev/null)" != repair ] ||
    role_message "The first review, whose repair the second one read" "$1/tasks/$id/retry_findings.md"
  role_message "The review" "$1/tasks/$id/qa.last"
}

# What stood out on the pages of the merged work, and why nobody saw any (forge-screenshots.py).
report_pages() { # report_pages <plan>
  [ -s "$1/screens.unseen" ] || compgen -G "$1/tasks/*/qa-screens/index.json" >/dev/null || return 0
  python3 "$SKILL_DIR/scripts/forge-screenshots.py" report "$1" 2>/dev/null || true
}

run_report_extras() { # run_report_extras <plan> [<verification dir>]
  report_infra "$1"
  report_escalations "$1"
  report_gate_flips "$1"
  report_known_issues "$1"
  python3 "$SKILL_DIR/scripts/forge-sweep.py" report "$1" 2>/dev/null || true
  report_pages "$1"
  report_guard_notes "$1"
  report_verify_notes "${2:-$1}"
}

# Integrating a partial run is allowed (a human may want what passed), but never silently:
# say which tasks are NOT in the result.
report_unmerged() { # report_unmerged <plan>
  local plan="$1" id st list=""
  for id in $(all_ids "$plan/tasks.tsv"); do
    st="$(task_status "$plan" "$id")"
    [ "$st" = MERGED ] || list="$list $id($st)"
  done
  [ -z "$list" ] || note "WARNING: not merged, so NOT part of this integration:$list"
  return 0
}
