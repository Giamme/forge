#!/usr/bin/env bash
# The dwarf-message gate (#44): the implementer's final message is read before a review is paid
# for. Sourced by forge-lib-gates.sh; forge_post_dwarf_gates calls it right after the dwarf's
# reply is in, before the diff snapshot and its empty-diff exits.
#
# `question` stops the task as NEEDS_INPUT for the user's answer; `blocked` and `unfinished`
# send the attempt back as FAIL, with the implementer's own words as the retry's findings, and no
# review. Neither writes qa.gate or dispatches QA. It fails open (a gate that is off or in
# shadow, no key, no answer, any error all return 0). An attempt that changed nothing and asks
# something stops for the answer without it too (forge-lib-task.sh asked_instead).

forge_gate_message() { # forge_gate_message <plan> <id> <tdir> <wt> <attempt>
  local plan="$1" id="$2" tdir="$3" wt="$4" attempt="$5"
  declare -F forge_decide_active >/dev/null || return 0
  forge_decide_active dwarf-message || return 0

  local row rc=0 which p said
  row="$(python3 "$SKILL_DIR/scripts/forge-jev.py" dwarf-message \
    --plan "$plan" --task "$id" --attempt "$attempt" --repo "$REPO" 2>/dev/null)" || rc=$?
  [ "$rc" -eq 0 ] && [ -n "$row" ] || return 0
  IFS=$'\t' read -r which p <<< "$row"
  case "$which" in
    question)
      stop_for_answer "$tdir" "$id" || return 0
      return 1
      ;;
    blocked|unfinished)
      said="$(last_message "$tdir")"
      {
        echo "forge: the implementer's final message says it did not finish ($which, $p); its own words:"
        echo
        printf '%s\n' "$said" | sed 's/^/> /'
        # The findings this attempt was sent replace nothing: they go on with the retry, as
        # a bounce keeps them (forge-gate-addressed.sh).
        if [ -s "$tdir/retry_findings.md" ]; then
          echo
          echo "The findings this attempt was sent, still to fix:"
          echo
          cat "$tdir/retry_findings.md"
        fi
      } > "$tdir/.message.md.tmp" && mv "$tdir/.message.md.tmp" "$tdir/message.md" || return 0
      : > "$tdir/message.failed"
      rm -f "$tdir/qa.last"
      echo FAIL > "$tdir/status"
      note "$id: the implementer says it did not finish ($which) — sent back without a review (see $tdir/message.md)"
      return 1
      ;;
  esac
  return 0
}
