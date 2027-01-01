#!/usr/bin/env bash
# Flags shared by several forge-parallel.sh subcommands, parsed in one place.
#
# Sourced at the top of forge-parallel.sh (an option parser sourced from inside a
# function, after that function already walked its arguments, cannot parse anything).
# Each subcommand's own `case` handles its private flags and falls through to this for
# the rest, before the Jev hook and its own "unknown option" error.
#
#   forge_pp_flag <subcommand> <plan-dir> <args...>
#     0  the flag was ours and valid; PP_SHIFT holds how many arguments it used
#     1  not ours, or not accepted by this subcommand
#   A malformed value exits through die (2).
#
# A profile (plan --profile, frozen as $PLAN/profile.json) supplies --retry-failed and
# --infra-retries when `run` or `retry` is not given them; a flag wins. On `retry` they are
# the further attempts after this one (while its review fails) and the waits out of an infrastructure stop.
#
# `plan` also writes retro, brief, brief_scope, brief_model, summaries and summaries_model
# (--retro, --brief, --brief-scope, --brief-model, --summaries, --summaries-model; #132, #133,
# #135). They are plan-only flags, parsed in do_plan, not here; see forge_features_resolve.
#
# Persisted options become files in the plan dir, like --verify and --setup, so a later
# `retry` or the scheduler's task processes see them. Cost-bearing options that change
# what a run is allowed to spend (--retry-failed, --infra-retries) are deliberately NOT
# persisted: they apply to the invocation that asked for them. While the scheduler runs
# they are mirrored to $PLAN/retry_budget and $PLAN/infra_budget (plus scheduler.live) so
# `forge control` can change them live; the scheduler removes those files when it exits.
#
#   --timeout S             run retry         $PLAN/timeout        dispatch timeout, seconds (0 = none)
#   --retry-failed N        run retry         (this run only)      automatic reviewer-driven retries
#   --infra-retries M       run retry         (this run only)      waits out quota/auth/network stops
#   --infra-backoff SHAPE   run               $PLAN/infra_backoff  waits between those stops: exp:B[,C],
#                                                                  linear:S,T[,C] or list:a,b,... (default exp:60)
#   --infra-fallback        run               $PLAN/infra_fallback a dwarf's stop that another model can take (capacity,
#   --no-infra-fallback     plan run                               usage limit, ...) moves it to the next healthy
#                                                                  model of its tier pool; `plan` writes on, a
#                                                                  plan without the file stays off
#   --qa-threshold Pn|none|default  plan run retry review  $PLAN/qa_threshold  least severe CONFIRMED
#                                                                  finding that still blocks; none (or off) =
#                                                                  P3, default removes the file (P2)
#   --qa-test-minutes N|default  plan run retry review $PLAN/qa_test_minutes  reviewer test-time guideline
#                                                                  in minutes (0 = no cap; default removes, 5)
#   --verify-retries N      run retry integrate verify $PLAN/verify_retries  reruns of a failed verify command
#   --escalate-after N      run retry         $PLAN/escalate_after failed attempts on one model before the
#                                                                  next goes a tier up (default 3; 0 = off)
#   --max-attempts N        plan              $PLAN/max_attempts   attempts a task may spend across runs before it
#                                                                  waits for a person (default 8; 0 = no cap). Raised
#                                                                  later only with `forge control set max-attempts --confirm`
#   --converge-window N     plan              $PLAN/converge_window  reviews the non-converging signal looks at
#                                                                  (default 4; below 2 it never fires)
#   --escalate-effort       run retry         $PLAN/escalate_effort  on: before the stop, retry the same
#                                                                  model at the next effort its pairing accepts;
#                                                                  tasks already stopped are decided again
#   --no-escalate-effort    run retry         (removes the file)   turn that step off (the default)
#   --final-review SPEC     integrate         $PLAN/final_qa       QA spec for the whole-run review
#   --no-final-review       integrate         (this run only)      no such review, though the plan's profile
#                                                                  names a reviewer for it
#   --sweep Pn              run               (this run only)      once every task merged, fix the open findings
#                                                                  at Pn or worse in a few tasks, one per file
#   --sweep-plausible       run               (this run only)      the sweep takes PLAUSIBLE findings too
#   --sweep-max N           run               (this run only)      at most N sweep tasks (default 5)
#   --sweep-ahead           run               $PLAN/sweep_ahead    a task is told the open findings in files it
#   --no-sweep-ahead                                               owns, to fix on its way (off by default)
#   --attribute             run               $PLAN/attribute_on   after a failed combined verification, search the
#   --no-attribute                                                 merge order for a merge that breaks it (off by
#                                                                  default; `forge-parallel.sh attribute` does it later)
#   --verify-lane L=CMD     run retry         $PLAN/verify.d/<L>   a verification lane: name[options]=command,
#                                                                  options as in a lane file (group=g,first,...);
#                                                                  repeatable; replaces --verify and the lanes
#                                                                  of an earlier invocation
#   --verify-parallel N     run retry integrate verify $PLAN/verify_parallel  lanes run at once (1-32, default 3)
#   --setup-before-verify   plan run retry integrate verify $PLAN/setup_before_verify  re-run worktree setup in
#   --no-setup-before-verify                                       the integration checkout before verification
#                                                                  when HEAD (or a .forge/setup-inputs file) moved
PP_SHIFT=2
PP_RETRY_FAILED=0
PP_INFRA_RETRIES=0
PP_RETRY_FAILED_SET=0     # given on this command line, so a frozen profile's value does not replace it
PP_INFRA_RETRIES_SET=0
PP_FINAL_REVIEW=""
PP_NO_FINAL_REVIEW=0
PP_SWEEP=""
PP_SWEEP_MAX=5
PP_SWEEP_MAX_SET=0
PP_SWEEP_PLAUSIBLE=0
PP_LANES_AT=()     # where this invocation has written lanes: the first --verify-lane, or the first after a --verify, starts a fresh verify.d/

# --verify-lane 'name[opt,opt]=command' -> $PLAN/verify.d/name: the options become the lane
# file's first line, `#forge: opt opt`, and the command follows, as in a lane file.
pp_lane() { # pp_lane <plan> <argument>
  # (I, i, Y and y by themselves: a few languages do not have them between A and Z.)
  local plan="$1" arg="$2" re='^([A-Za-zIiYy0-9][A-Za-zIiYy0-9_-]{0,63})(\[([^]]*)\])?=(.*)$'
  [[ "$arg" =~ $re ]] \
    || die "--verify-lane '$arg': expected name[options]=command (a name of letters, digits, _ and -, at most 64; options in closed brackets)"
  local name="${BASH_REMATCH[1]}" opts="${BASH_REMATCH[3]}" cmd="${BASH_REMATCH[4]}"
  [ -n "${cmd//[[:space:]]/}" ] || die "--verify-lane '$arg': the command is empty"
  local at fresh=1
  for at in ${!PP_LANES_AT[@]}; do [ "${PP_LANES_AT[$at]}" != "$plan" ] || fresh=0; done
  if [ "$fresh" = 1 ]; then
    rm -rf "$plan/verify.d" && mkdir "$plan/verify.d" || die "could not create $plan/verify.d"
    PP_LANES_AT+=("$plan")
  fi
  { [ -z "$opts" ] || printf '#forge: %s\n' "${opts//,/ }"; printf '%s\n' "$cmd"; } > "$plan/verify.d/$name" \
    || die "could not write $plan/verify.d/$name"
  rm -f "$plan/verify_cmd"
}

# --verify takes the place of the lanes there are.
pp_verify() { # pp_verify <plan> <command>
  local at
  printf '%s' "$2" > "$1/verify_cmd"; rm -rf "$1/verify.d"
  for at in ${!PP_LANES_AT[@]}; do [ "${PP_LANES_AT[$at]}" != "$1" ] || PP_LANES_AT[$at]=""; done
}

pp_nonneg() { # pp_nonneg <flag> <value>
  case "$2" in ''|*[!0-9]*) die "$1 needs a non-negative integer" ;; esac
}

forge_pp_flag() {
  local cmd="$1" plan="$2"; shift 2
  PP_SHIFT=2
  case "${1:-}" in
    --timeout)
      case "$cmd" in run|retry) ;; *) return 1 ;; esac
      pp_nonneg --timeout "${2:-}"
      printf '%s' "$2" > "$plan/timeout" ;;
    --retry-failed)
      [ "$cmd" = run ] || [ "$cmd" = retry ] || return 1
      pp_nonneg --retry-failed "${2:-}"; PP_RETRY_FAILED="$2"; PP_RETRY_FAILED_SET=1 ;;
    --infra-retries)
      [ "$cmd" = run ] || [ "$cmd" = retry ] || return 1
      pp_nonneg --infra-retries "${2:-}"; PP_INFRA_RETRIES="$2"; PP_INFRA_RETRIES_SET=1 ;;
    --infra-fallback)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; printf 'on\n' > "$plan/infra_fallback" ;;
    --no-infra-fallback)
      PP_SHIFT=1
      # `plan` writes the file itself, after its options, so the default on and this off cannot clash.
      case "$cmd" in plan) PP_INFRA_FALLBACK=off ;; run) printf 'off\n' > "$plan/infra_fallback" ;; *) return 1 ;; esac ;;
    --infra-backoff)
      [ "$cmd" = run ] || return 1
      PP_MSG="$(python3 "$SKILL_DIR/scripts/forge-schedule.py" backoff-check "${2:-}" 2>&1)" || die "${PP_MSG#forge: }"
      printf '%s\n' "$2" > "$plan/infra_backoff" ;;
    --qa-threshold)
      case "$cmd" in plan|run|retry|review) ;; *) return 1 ;; esac
      # none (or off) means nothing is tolerated, the same as P3; no file means the default.
      case "${2:-}" in
        P0|P1|P2|P3) printf '%s' "$2" > "$plan/qa_threshold" || die "could not write $plan/qa_threshold" ;;
        none|off) printf 'none' > "$plan/qa_threshold" || die "could not write $plan/qa_threshold" ;;
        default) rm -f "$plan/qa_threshold" ;;
        *) die "--qa-threshold needs P0, P1, P2, P3, none or default" ;;
      esac ;;
    --qa-test-minutes)
      case "$cmd" in plan|run|retry|review) ;; *) return 1 ;; esac
      if [ "${2:-}" = default ]; then
        rm -f "$plan/qa_test_minutes"
      else
        pp_nonneg --qa-test-minutes "${2:-}"
        printf '%s\n' "$2" > "$plan/qa_test_minutes" || die "could not write $plan/qa_test_minutes"
      fi ;;
    --escalate-after)
      case "$cmd" in run|retry) ;; *) return 1 ;; esac
      pp_nonneg --escalate-after "${2:-}"
      printf '%s' "$2" > "$plan/escalate_after"
      # Off means off: the policy's own stop markers go too, so the scheduler retries again.
      if [ "$2" = 0 ]; then
        rm -f "$plan"/tasks/*/escalation.stop "$plan"/tasks/*/split.suggested "$plan"/tasks/*/escalation.next
      fi ;;
    --max-attempts)
      case "$cmd" in plan) ;; *) return 1 ;; esac
      pp_nonneg --max-attempts "${2:-}"
      printf '%s\n' "$2" > "$plan/max_attempts" || die "could not write $plan/max_attempts" ;;
    --converge-window)
      case "$cmd" in plan) ;; *) return 1 ;; esac
      pp_nonneg --converge-window "${2:-}"
      printf '%s\n' "$2" > "$plan/converge_window" || die "could not write $plan/converge_window" ;;
    --escalate-effort)
      case "$cmd" in run|retry) ;; *) return 1 ;; esac
      PP_SHIFT=1                                  # a switch, not --escalate-after's N
      printf 'on\n' > "$plan/escalate_effort"
      # A task the policy stopped with the step off is decided again: the step may have a move.
      rm -f "$plan"/tasks/*/escalation.stop "$plan"/tasks/*/split.suggested "$plan"/tasks/*/escalation.next ;;
    --no-escalate-effort)
      case "$cmd" in run|retry) ;; *) return 1 ;; esac
      PP_SHIFT=1
      rm -f "$plan/escalate_effort" ;;
    --verify-retries)
      case "$cmd" in run|retry|integrate|verify) ;; *) return 1 ;; esac
      pp_nonneg --verify-retries "${2:-}"
      printf '%s' "$2" > "$plan/verify_retries" ;;
    --verify-lane)
      case "$cmd" in run|retry) ;; *) return 1 ;; esac
      repos_command "$plan" --verify-lane "${2-}"      # NAME=LANE=COMMAND in a run in several repositories
      pp_lane "$REPOS_AT" "$REPOS_CMD" ;;
    --verify-parallel)
      case "$cmd" in run|retry|integrate|verify) ;; *) return 1 ;; esac
      case "${2:-}" in ''|*[!0-9]*) die "--verify-parallel needs an integer from 1 to 32" ;; esac
      [ "$2" -ge 1 ] && [ "$2" -le 32 ] || die "--verify-parallel needs an integer from 1 to 32"
      printf '%s' "$2" > "$plan/verify_parallel" ;;
    --sweep)
      [ "$cmd" = run ] || return 1
      case "${2:-}" in P0|P1|P2|P3) PP_SWEEP="$2" ;; *) die "--sweep needs P0, P1, P2 or P3: the least severe finding it fixes" ;; esac ;;
    --sweep-max)
      [ "$cmd" = run ] || return 1
      case "${2:-}" in ''|*[!0-9]*|0) die "--sweep-max needs a positive integer" ;; esac
      PP_SWEEP_MAX="$2"; PP_SWEEP_MAX_SET=1 ;;
    --sweep-plausible)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; PP_SWEEP_PLAUSIBLE=1 ;;
    --sweep-ahead)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; printf 'on\n' > "$plan/sweep_ahead" ;;
    --no-sweep-ahead)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; rm -f "$plan/sweep_ahead" ;;
    --attribute)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; printf 'on\n' > "$plan/attribute_on" ;;
    --no-attribute)
      [ "$cmd" = run ] || return 1
      PP_SHIFT=1; rm -f "$plan/attribute_on" ;;
    --setup-before-verify)
      case "$cmd" in plan|run|retry|integrate|verify) ;; *) return 1 ;; esac
      PP_SHIFT=1; printf 'on\n' > "$plan/setup_before_verify" ;;
    --no-setup-before-verify)
      case "$cmd" in plan|run|retry|integrate|verify) ;; *) return 1 ;; esac
      PP_SHIFT=1; rm -f "$plan/setup_before_verify" ;;
    --final-review)
      [ "$cmd" = integrate ] || return 1
      PP_FINAL_REVIEW="${2:?--final-review needs a QA spec}"; PP_NO_FINAL_REVIEW=0
      printf '%s' "$PP_FINAL_REVIEW" > "$plan/final_qa" ;;
    --no-final-review)
      [ "$cmd" = integrate ] || return 1
      PP_SHIFT=1; PP_FINAL_REVIEW=""; PP_NO_FINAL_REVIEW=1 ;;
    *) return 1 ;;
  esac
  return 0
}
