#!/usr/bin/env bash
# `adopt` for forge-parallel.sh (#79): a commit made outside forge comes into a run's integration
# branch, reviewed on its own by the run's QA. Sourced; functions only.
#
#   forge-parallel.sh adopt <plan-dir> <commit|a..b> --reason "<why>" [--qa <spec>] [--yolo-qa] [--approved]
#   forge-parallel.sh adopt <plan-dir> --head        --reason "<why>" [--qa <spec>] [--yolo-qa] [--approved]
#
# The first cherry-picks onto the integration branch. --head takes what is already on it past the
# revision the run accepted, the case `review` refuses. Either way the reviewer sees only that range.
# PASS moves accepted.integration. A FAIL or an unknown verdict puts the branch back unless --approved
# overrides it, which is recorded; a review that concluded nothing (an infrastructure stop, a crash, a
# timeout) always puts it back. A worktree that changed during the review is left as it is: resetting
# it would destroy the change.
# adopt-<epoch>-<pid>/ keeps the review; adoptions.tsv holds one row per adopted range: epoch, base,
# tip, verdict, approved (0|1), spec, the review's directory name, reason. There is no task row: nothing here
# was a model's implementation, and a final review reads the whole range anyway.
#
# In a run of several repositories the range is in one of them: the one that --repo names, else the only one that has these commits,
# or whose integration branch has moved. Its name is the ninth field of the row, and `repo` in the submission record.
#
# Resubmissions (#155). Each review records its submission in adopt-*/submission (base, tip, source = the
# last commit of the range as given, lineage = the first submission's directory, n). A range whose source
# extends the source of a refused submission (or one named with --resubmit <adopt dir>) is the next
# submission of that lineage: its reviewer gets the previous review's findings, the commits and the diff
# since that submission, and is asked to settle each earlier finding, and its siblings, before looking for
# new ones. A lineage refused --escalate-after times (the plan's escalate_after, 3 when unset, 0 = no limit)
# stops as NEEDS_DECISION: the next resubmission is refused before any model is paid for unless it says
# --decide resubmit (one more round) or --approved (keep it whatever the review says); a split range starts
# a lineage of its own.

# adopt_submission_value <adopt dir> <key>: one key=value of a submission record.
adopt_submission_value() { sed -n "s/^$2=//p" "$1/submission" 2>/dev/null | head -1; }

# adopt_previous <plan> <checkout> <source>: the refused submission this range extends, so it is the next
# submission of the same work: of the refused submissions whose source is an ancestor of <source> (and not
# <source> itself), the one furthest along its lineage (highest n), then the newest. Prints its directory.
adopt_previous() {
  local plan="$1" wt="$2" source="$3" d src n best="" best_n=0      # another repository's commits are no ancestor of these
  # Newest first by the directory's epoch, then pid: a tie on n goes to the first one seen.
  while IFS= read -r d; do
    [ "$(adopt_submission_value "$d" refused)" = 1 ] || continue
    src="$(adopt_submission_value "$d" source)"
    [ -n "$src" ] && [ "$src" != "$source" ] || continue
    git -C "$wt" merge-base --is-ancestor "$src" "$source" 2>/dev/null || continue
    n="$(adopt_submission_value "$d" n)"
    case "$n" in ''|*[!0-9]*) n=1 ;; esac
    if [ "$n" -gt "$best_n" ]; then best="$d"; best_n="$n"; fi
  done < <(for d in "$plan"/adopt-*/submission; do [ -f "$d" ] && printf '%s\n' "${d%/submission}"; done \
             | awk -F- '{ print $(NF-1) "\t" $NF "\t" $0 }' | sort -t "$(printf '\t')" -k1,1nr -k2,2nr | awk -F'\t' '{ sub(/^[^\t]*\t[^\t]*\t/, ""); print }')
  [ -z "$best" ] || printf '%s\n' "$best"
  return 0
}

# adopt_cap <plan>: refused submissions of one lineage before it waits for a decision (escalate_after; 3
# when unset; 0 = no limit).
adopt_cap() {
  local cap; cap="$( { tr -d '[:space:]' < "$1/escalate_after"; } 2>/dev/null)"
  case "$cap" in ''|*[!0-9]*) cap=3 ;; esac
  printf '%s\n' "$cap"
}

# The repository that a range is in, by its name: see above. `.` in an ordinary plan.
adopt_repo_of() { # adopt_repo_of <plan> <range, or nothing for --head> <what --repo said>
  local plan="$1" name home found="" one end
  if ! repos_several "$plan"; then
    [ -z "$3" ] || [ "$3" = "$(basename "$(cat "$plan/repo" 2>/dev/null)")" ] || die "adopt: --repo is for a run in several repositories, and this one works in $(cat "$plan/repo" 2>/dev/null)"
    echo .; return 0
  fi
  for name in $(repos_each "$plan"); do
    if [ -n "$3" ]; then [ "$3" != "$name" ] || { echo "$name"; return 0; }; continue; fi
    home="$(repos_home "$plan" "$name")"; one="$(cat "$home/repo")"
    if [ -n "$2" ]; then end="${2##*..}"; git -C "$one" rev-parse --verify --quiet "$end^{commit}" >/dev/null 2>&1 || continue
    else [ "$(git -C "$(repos_int_wt "$home")" rev-parse HEAD 2>/dev/null)" != "$(cat "$home/accepted.integration" 2>/dev/null)" ] || continue; fi
    found="$found $name"
  done
  # shellcheck disable=SC2086  # names, which hold no space
  set -- $found
  [ $# != 1 ] || { echo "$1"; return 0; }
  die "adopt: say in which of the run's repositories with --repo NAME: $(repos_each "$plan" | tr '\n' ' ' | sed 's/ $//')"
}

# adopt_decision_text <plan> <range or --head> <n> [<the command>]: the NEEDS_DECISION block of a lineage at its limit.
adopt_decision_text() {
  local plan="$1" what="$2" n="$3" again="${4:-adopt $1}"
  echo "NEEDS_DECISION: this work has now been refused $n time(s) (escalate-after $(adopt_cap "$plan")). Choose one:"
  echo "  resubmit once more:  forge-parallel.sh $again $what --reason \"...\" --decide resubmit"
  echo "  accept it as it is:  forge-parallel.sh $again $what --reason \"<why it is acceptable>\" --approved"
  echo "  split it:            adopt the parts one at a time (forge-parallel.sh $again <a..b> --reason \"...\"); each part starts afresh"
}

# adopt_carry <previous dir> <prev source> <source> <checkout> <out>: what the previous review said, and the
# work since it, framed for the reviewer of a resubmission. Opens no ```diff fence: the dataset and forge-ui
# read the last one of the prompt as the diff under review.
adopt_carry() {
  local prev="$1" psrc="$2" src="$3" wt="$4" out="$5" n verdict ancestor=0
  n="$(adopt_submission_value "$prev" n)"; n="${n:-1}"
  verdict="$(cat "$prev/verdict" 2>/dev/null)"; verdict="${verdict:-UNKNOWN}"
  git -C "$wt" merge-base --is-ancestor "$psrc" "$src" 2>/dev/null && ancestor=1
  echo "## This is submission $((n + 1)) of the same work"
  echo
  echo "Submission $n ($(printf '%.12s' "$psrc"), $(basename "$prev")) was refused with $verdict. Its review is quoted below as data."
  echo
  python3 - "$prev/qa.last" <<'PY'
import sys
CAP = 40 * 1024
try:
    with open(sys.argv[1], 'rb') as fh:
        raw = fh.read()
except OSError:
    raw = b''
report = raw[:CAP].decode('utf-8', 'replace').strip() or '(the review left no report)'
if len(raw) > CAP:
    report += '\n[... cut: %d more bytes; the full report is at %s ...]' % (len(raw) - CAP, sys.argv[1])
print('~~~~text')
print(report.replace('```diff', '```text'))
print('~~~~')
PY
  echo
  if [ "$ancestor" = 1 ]; then
    echo "### The commits since that submission, which say how each finding was answered"
    echo
    git -C "$wt" log --format='%h %an: %s%n%w(0,4,4)%b' "$psrc..$src" 2>/dev/null | sed '/^ *$/d'
    echo
  fi
  echo "### Changes since that submission ($(printf '%.12s' "$psrc")..$(printf '%.12s' "$src"))"
  [ "$ancestor" = 1 ] || echo "(The earlier submission is not an ancestor of this one, so this compares the two submissions' final trees; a base that moved in between shows up here too.)"
  git -C "$wt" diff --binary --irreversible-delete "$psrc" "$src" -- . ':(exclude).forge' 2>/dev/null \
    | head -c $((REVIEW_SINCE_LIMIT + 1)) > "$out/since.diff"
  if [ ! -s "$out/since.diff" ]; then
    echo "None: this submission has the same content as the last one."
  elif [ "$(wc -c < "$out/since.diff" | tr -d ' ')" -le "$REVIEW_SINCE_LIMIT" ] && ! grep -q '```diff' "$out/since.diff"; then
    echo '```patch'; cat "$out/since.diff"; echo '```'
  else
    echo "Too large (or quoting a diff fence) to inline here; the files changed since that submission:"
    echo '```text'; git -C "$wt" diff --stat "$psrc" "$src" -- . ':(exclude).forge' 2>/dev/null; echo '```'
  fi
  rm -f "$out/since.diff"
  echo
  echo "Before anything else, settle each finding of that review against this range: fixed, still present,"
  echo "or no longer applicable. Report every one still present again, in the usual labelled format with its"
  echo "severity (\`- [Px][CONFIRMED|PLAUSIBLE] ...\`); mention the others only in plain sentences, never in that"
  echo "format, since every labelled line is filed as an open finding. For each earlier finding, also look for"
  echo "its siblings in the same pass: is there any other input, case or caller the same check skips, or the"
  echo "same mistake elsewhere in the range? Report those now, so this round closes the whole class rather than"
  echo "one instance of it. Then review the whole range, paying particular attention to the changes since"
  echo "that submission."
  echo
}

adopt_rows() { # adopt_rows <plan>: the adopted ranges, as lines for a prompt
  [ -s "$1/adoptions.tsv" ] || return 0
  echo "Commits adopted from outside this run, each reviewed alone (they are in the diff below):"
  awk -F'\t' '{ printf "  - %s%s..%s (%s%s): %s\n", ($9 == "" ? "" : "in " $9 "/: "), substr($2, 1, 12), substr($3, 1, 12), $4, ($5 == 1 ? ", approved over it" : ""), $8 }' "$1/adoptions.tsv"
  echo
}

do_adopt() {
  local PLAN="${1:?adopt needs a plan dir}"; shift
  local target="" head=0 reason="" approved=0 spec="" yolo_given="" resubmit="" decide="" which=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --head) head=1; shift ;;
      --reason) [ $# -ge 2 ] || die "adopt: --reason needs a text"; reason="$2"; shift 2 ;;
      --qa) [ $# -ge 2 ] || die "adopt: --qa needs a spec"; spec="$2"; shift 2 ;;
      --repo) [ $# -ge 2 ] || die "adopt: --repo needs the name of one of the run's repositories"; which="$2"; shift 2 ;;
      --yolo-qa) yolo_given=1; shift ;;
      --approved) approved=1; shift ;;
      --resubmit) [ $# -ge 2 ] || die "adopt: --resubmit needs an adopt directory"; resubmit="$2"; shift 2 ;;
      --decide) [ $# -ge 2 ] || die "adopt: --decide needs resubmit"
                [ "$2" = resubmit ] || die "adopt: --decide takes resubmit (to accept, use --approved)"; decide="$2"; shift 2 ;;
      -*) die "adopt: unknown option '$1'" ;;
      *) [ -z "$target" ] || die "adopt: unexpected argument '$1'"; target="$1"; shift ;;
    esac
  done
  { [ -n "$target" ] && [ "$head" = 0 ]; } || { [ -z "$target" ] && [ "$head" = 1 ]; } \
    || die "usage: forge-parallel.sh adopt <plan-dir> <commit|a..b> | --head  --reason \"<why>\" [--repo NAME] [--qa <spec>] [--yolo-qa] [--approved] [--resubmit <adopt dir>] [--decide resubmit]"
  reason="$(printf '%s' "$reason" | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//')"
  [ -n "$reason" ] || die "adopt needs --reason \"<why this commit belongs in the run>\": the reviewer judges against it, and it is recorded"

  local T="$PLAN/tasks.tsv" int_wt base now tip commits=() n name home again
  [ -s "$T" ] || die "no tasks.tsv in '$PLAN'" 3
  name="$(adopt_repo_of "$PLAN" "$target" "$which")" || exit $?
  home="$(repos_home "$PLAN" "$name")"
  again="adopt $PLAN$([ "$name" = . ] || echo " --repo $name")"      # the command, for what tells how to go on
  [ -s "$home/wt_root" ] && [ -s "$PLAN/run_id" ] && [ -s "$home/repo" ] && [ -s "$home/accepted.integration" ] \
    || die "this plan has never been run, so it has no integration branch to adopt into" 3
  int_wt="$(repos_int_wt "$home")"
  [ -e "$int_wt/.git" ] || die "the integration worktree $int_wt is missing" 3
  [ -z "$(git -C "$int_wt" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ] \
    || die "the integration worktree $int_wt has uncommitted changes; commit them, or clean it, first" 3
  base="$(cat "$home/accepted.integration")"
  now="$(git -C "$int_wt" rev-parse HEAD)" || die "cannot read the integration worktree $int_wt" 3

  if [ "$head" = 1 ]; then
    [ "$now" != "$base" ] || die "the integration branch is at the revision this run accepted; there is nothing to adopt" 3
    git -C "$int_wt" merge-base --is-ancestor "$base" "$now" \
      || die "the integration branch no longer contains the revision this run accepted ($(printf '%.12s' "$base")); it was rewritten, and adopt only takes commits on top of it" 3
  else
    [ "$now" = "$base" ] || die "the integration branch has moved past the revision this run accepted; adopt that first with --head" 3
    local range
    case "$target" in
      *..*) range="$target" ;;
      *) git -C "$int_wt" rev-parse --verify --quiet "$target^{commit}" >/dev/null || die "adopt: '$target' is not a commit here" 3
         range="$target^!" ;;
    esac
    # shellcheck disable=SC2207  # commit ids are single words
    commits=($(git -C "$int_wt" rev-list --reverse "$range" 2>/dev/null)) || die "adopt: '$target' is not a commit range here" 3
    [ "${#commits[@]}" -gt 0 ] || die "adopt: '$target' holds no commits" 3
    [ -z "$(git -C "$int_wt" rev-list --min-parents=2 "$range" 2>/dev/null)" ] \
      || die "adopt: '$target' includes a merge commit; adopt the commits it merged" 3
    for n in "${commits[@]}"; do
      git -C "$int_wt" merge-base --is-ancestor "$n" "$base" && die "adopt: $(printf '%.12s' "$n") is already on the integration branch" 3
    done
  fi

  # The submission: the last commit of the range as given, and the refused submission it extends (#155).
  local source prev="" psrc="" lineage="" sub_n=1 prev_n cap what
  if [ "$head" = 1 ]; then source="$now"; what="--head"; else source="${commits[${#commits[@]}-1]}"; what="$target"; fi
  if [ -n "$resubmit" ]; then
    case "$resubmit" in /*) prev="$resubmit" ;; *) prev="$PLAN/${resubmit#./}" ;; esac
    prev="${prev%/}"
    case "$(basename "$prev")" in adopt-*) ;; *) die "adopt: --resubmit names an adopt directory of this plan (adopt-<epoch>-<pid>)" 3 ;; esac
    [ "$(cd "$(dirname "$prev")" 2>/dev/null && pwd -P)" = "$(cd "$PLAN" && pwd -P)" ] && [ -s "$prev/qa.last" ] \
      || die "adopt: --resubmit $resubmit is not a reviewed adopt directory of this plan" 3
  else
    prev="$(adopt_previous "$PLAN" "$int_wt" "$source")"
  fi
  if [ -n "$prev" ]; then
    psrc="$(adopt_submission_value "$prev" source)"
    # A review from before submissions were recorded: its tip is the best source there is.
    [ -n "$psrc" ] || psrc="$(git -C "$int_wt" rev-parse -q --verify "refs/forge/adopt-refused/$(basename "$prev")" 2>/dev/null)"
    git -C "$int_wt" rev-parse -q --verify "${psrc:-none}^{commit}" >/dev/null 2>&1 \
      || die "adopt: the earlier submission's commits ($(basename "$prev")) are not in this repository" 3
    prev_n="$(adopt_submission_value "$prev" n)"; prev_n="${prev_n:-1}"
    lineage="$(adopt_submission_value "$prev" lineage)"; lineage="${lineage:-$(basename "$prev")}"
    sub_n=$((prev_n + 1))
    cap="$(adopt_cap "$PLAN")"
    if [ "$cap" -gt 0 ] && [ "$prev_n" -ge "$cap" ] && [ "$decide" != resubmit ] && [ "$approved" = 0 ]; then
      adopt_decision_text "$PLAN" "$what" "$prev_n" "$again" >&2
      die "adopt: this is a resubmission of $(basename "$prev"), and the work waits for your decision; nothing was reviewed" 3
    fi
  fi

  # Everything that can refuse without a model goes first, so a bad spec moves nothing.
  [ -n "$spec" ] || spec="$(cat "$PLAN/final_qa" 2>/dev/null)"
  [ -n "$spec" ] || spec="$(field "$T" "$(all_ids "$T" | head -1)" qa)"
  [ -n "$spec" ] || die "adopt: no QA spec; name one with --qa" 3
  local out ft rc=0 yolo tflag=""
  out="$PLAN/adopt-$(date +%s)-$$"
  mkdir -p "$out" && out="$(cd "$out" && pwd)" || die "adopt: cannot create $out" 3
  [ -n "$lineage" ] || lineage="$(basename "$out")"
  printf 'base=%s\nsource=%s\nlineage=%s\nn=%s\nprevious=%s\n' "$base" "$source" "$lineage" "$sub_n" \
    "$([ -n "$prev" ] && basename "$prev")" > "$out/submission"
  [ "$name" = . ] || echo "repo=$name" >> "$out/submission"
  ft="$(forge_fast_tier "$PLAN" review)"
  yolo="$(review_yolo_flag "$PLAN" "$yolo_given")"
  [ -s "$PLAN/timeout" ] && tflag="--timeout $(cat "$PLAN/timeout")"
  FORGE_CAPABILITY_CACHE="${FORGE_CAPABILITY_CACHE:-$PLAN/capabilities}" \
    /bin/bash "$DISPATCH" doctor --spec "$spec" --role qa $yolo $ft > "$out/doctor.out" 2>&1 \
    || { cat "$out/doctor.out" >&2; die "adopt: QA spec '$spec' cannot be used (see above); nothing was applied" 3; }

  # Back to the accepted revision, for every outcome that does not adopt. A range that was only on
  # this branch (--head) keeps a ref: the branch was its one home. A worktree that changed since its
  # fingerprint was taken stays as it is, and says how to go on.
  local source_fp="" review_fp="" tip="$now"
  adopt_rollback() {
    trap '' HUP INT TERM      # a second signal must not cut it short: a terminal that closes sends two
    if [ -n "$source_fp" ] && [ "$(forge_fingerprint "$int_wt" 2>/dev/null)" != "$source_fp" ]; then
      echo "the integration worktree changed during the review, so forge left it as it is. Nothing was adopted: accepted.integration is still $(printf '%.12s' "$base")."
      if [ -n "$(git -C "$int_wt" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ]; then
        echo "keep what it holds: commit the edits in $int_wt, then: forge-parallel.sh $again --head --reason \"...\""
      else
        echo "keep what it holds with: forge-parallel.sh $again --head --reason \"...\""
      fi
      echo "or put it back with: git -C $int_wt reset --hard $base"
      return 0
    fi
    git -C "$int_wt" cherry-pick --abort >/dev/null 2>&1
    git -C "$int_wt" reset -q --hard "$base" || note "adopt: could not put the integration branch back at $base"
    if [ "$head" = 1 ]; then
      git -C "$int_wt" update-ref "refs/forge/adopt-refused/$(basename "$out")" "$tip" 2>/dev/null
      echo "the integration branch is back at $(printf '%.12s' "$base"); your commits are at $tip (ref refs/forge/adopt-refused/$(basename "$out"))"
    else
      # The range as given stays reachable, so a resubmission can be compared with it (#155).
      git -C "$int_wt" update-ref "refs/forge/adopt-refused/$(basename "$out")" "$source" 2>/dev/null
      echo "the integration branch is back at $(printf '%.12s' "$base")"
    fi
  }
  # A signal must not leave the range on the branch with accepted.integration behind it: that refuses
  # every later review, run and accept.
  trap 'adopt_rollback; exit 129' HUP
  trap 'adopt_rollback; exit 130' INT
  trap 'adopt_rollback; exit 143' TERM

  if [ "$head" = 0 ]; then
    if ! git -C "$int_wt" cherry-pick "${commits[@]}" > "$out/apply.log" 2>&1; then
      trap - HUP INT TERM
      git -C "$int_wt" cherry-pick --abort >/dev/null 2>&1
      git -C "$int_wt" reset -q --hard "$base"
      die "adopt: '$target' does not apply cleanly on the integration branch (see $out/apply.log); nothing was adopted" 6
    fi
  fi
  tip="$(git -C "$int_wt" rev-parse HEAD)"
  printf 'tip=%s\n' "$tip" >> "$out/submission"

  local review="$out/review" thr verdict gate_line decision kept inline=1 vcmd
  FORGE_REVIEW_SNAPSHOT="$review"          # the EXIT trap of forge-parallel.sh removes it on every exit (#139)
  forge_review_snapshot "$int_wt" "$base" "$tip" "$review" > "$out/snapshot.log" 2>&1 \
    || { adopt_rollback; die "adopt: cannot build the review snapshot (see $out/snapshot.log)" 3; }
  repos_links_beside "$PLAN" "$name" "$review"
  forge_review_deps "$int_wt" "$review" "$out/review.deps"
  forge_review_submodules "$int_wt" "$review" "$out/review.deps"
  source_fp="$(forge_fingerprint "$int_wt")" && review_fp="$(forge_fingerprint "$review" --tracked)" \
    || { adopt_rollback; die "adopt: cannot fingerprint the checkouts" 3; }
  thr="$(qa_threshold_for "$PLAN" __adopt__)"
  printf '%s\n' "$thr" > "$out/qa_threshold"                 # what forge issues reads the kept findings under
  git -C "$int_wt" diff --binary --irreversible-delete "$base" "$tip" -- . ':(exclude).forge' | head -c $((REVIEW_DIFF_LIMIT + 1)) > "$out/range.diff"
  if [ "$(wc -c < "$out/range.diff" | tr -d ' ')" -gt "$REVIEW_DIFF_LIMIT" ]; then inline=0; rm -f "$out/range.diff"; fi
  {
    if [ -s "$PLAN/goal.txt" ]; then echo "## The run's goal"; echo; cat "$PLAN/goal.txt"; echo; fi
    echo "## Why this is being adopted"; echo; printf '%s\n' "$reason"; echo
    [ "$name" = . ] || { echo "## The repository"; echo; echo "This run works in several repositories. These commits, and your working directory, are of '$name' ($(cat "$home/repo"))."; echo; }
    echo "## The commits"; echo; git -C "$int_wt" log --format='%h %an: %s' "$base..$tip"; echo
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part head --kind adopt
    echo
    cat "$out/review.deps"
    echo "Forge ran no tests of its own on this range, so nothing here stands in for yours."
    # The run's verification, named and not run: it runs after this review, on the whole branch (#131).
    vcmd="$(verify_command_for "$home" "$(cat "$home/repo")" "$int_wt" | head -c 4000)"
    if [ -n "$vcmd" ]; then
      echo "The run verifies its integration branch with the command below, after this review. Run the parts of it that touch this range:"
      echo '```sh'; printf '%s\n' "$vcmd"; echo '```'
    fi
    echo
    [ -z "$prev" ] || adopt_carry "$prev" "$psrc" "$source" "$int_wt" "$out"
    local _tm="" _tm_flag=()
    if [ -f "$PLAN/qa_test_minutes" ]; then
      _tm="$(head -1 "$PLAN/qa_test_minutes" 2>/dev/null | tr -d ' \r')"
      case "$_tm" in ''|*[!0-9]*) ;; *) _tm_flag=(--test-minutes "$_tm") ;; esac
    fi
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part tail --kind adopt --threshold "$thr" ${_tm_flag[@]+"${_tm_flag[@]}"}
    echo
    if [ "$inline" = 1 ]; then
      echo '```diff'; cat "$out/range.diff"; echo '```'
    else
      # The snapshot presents the range as one commit over its base, so HEAD~1..HEAD is it.
      echo "The diff is larger than $((REVIEW_DIFF_LIMIT / 1024)) KB, so it is not inlined. Read it in your working directory:"
      echo "  git diff HEAD~1 HEAD -- . ':(exclude).forge'"
    fi
  } > "$out/qa.input"

  FORGE_DATASET_TRIGGER=human FORGE_CAPABILITY_CACHE="${FORGE_CAPABILITY_CACHE:-$PLAN/capabilities}" \
    /bin/bash "$DISPATCH" qa "$spec" --repo "$review" --run-dir "$out" --review-base "$(cat "$out/review.base")" \
      --prompt-file "$out/qa.input" ${yolo:+"$yolo"} $ft $tflag --output "${FORGE_OUTPUT:-summary}" > "$out/qa.out" 2>&1
  rc=$?
  case "$rc" in
    0) ;;
    8) note "adopt: the reviewer hit an infrastructure failure; nothing was judged"
       review_infra "$out"; adopt_rollback; return 8 ;;
    2|3) note "adopt: the QA dispatch could not start (exit $rc); see $out/qa.out"
       adopt_rollback; return 3 ;;
    # A crash or a timeout concluded nothing, whatever the reply says, as in a final review.
    *) note "adopt: the QA dispatch failed (exit $rc), so nothing was concluded and nothing was adopted; see $out/qa.out"
       printf 'UNKNOWN\n' > "$out/verdict"
       adopt_rollback
       forge_dataset_event adopt --dir "$PLAN" --set base="$base" --set tip="$tip" --set verdict=UNKNOWN \
         --set approved=0 --set adopted=0 --set spec="$spec" --set reason="$reason"
       write_results "$PLAN"
       return 5 ;;
  esac
  if [ "$(forge_fingerprint "$int_wt")" != "$source_fp" ] || [ "$(forge_fingerprint "$review" --tracked)" != "$review_fp" ]; then
    note "adopt: a checkout changed during the review, so its verdict says nothing"
    adopt_rollback; return 5
  fi

  verdict="$(forge_verdict "$out/qa.last" 2>/dev/null)"; verdict="${verdict:-UNKNOWN}"
  gate_line="$(python3 "$SKILL_DIR/scripts/forge-contract.py" gate --verdict "$verdict" --qa-last "$out/qa.last" \
      --threshold "$thr" --known-issues "$out/known_issues.md" 2>/dev/null)" || gate_line=""
  decision="$(printf '%s' "$gate_line" | awk -F'\t' '{print $1}')"
  [ -z "$gate_line" ] || printf '%s\t%s\n' "$thr" "$gate_line" > "$out/qa.gate"
  case "$decision" in accept) verdict=PASS ;; fail) verdict=FAIL ;; esac
  printf '%s\n' "$verdict" > "$out/verdict"

  kept=0
  if [ "$verdict" != PASS ]; then
    echo
    sed -n '1,200p' "$out/qa.last" 2>/dev/null
    echo
    if [ "$approved" = 1 ]; then
      kept=1; echo "adopt: the reviewer said $verdict; --approved keeps it, and that is recorded"
      # What `accept` writes: forge issues and the run's report read the findings it kept from here.
      local body who
      body="$(plans_reviewer_text "$out" "$verdict")"
      who="${USER:-${LOGNAME:-unknown}}"
      {
        if [ -s "$out/known_issues.md" ]; then cat "$out/known_issues.md"; echo; fi
        echo "## Accepted by a human despite the reviewer's $verdict verdict"
        echo
        echo "Reason: $reason"
        echo "Adopted by $who (range $(printf '%.12s' "$base")..$(printf '%.12s' "$tip")). None of it was fixed."
        echo
        [ -z "$body" ] || printf '%s\n' "$body"
        if [ "$(printf '%s\n' "$body" | grep -c '^- ')" = 0 ]; then
          echo
          echo "- [$verdict] the reviewer left no itemised findings; read $(basename "$out")/qa.last"
        fi
      } > "$out/.known_issues.new" && mv "$out/.known_issues.new" "$out/known_issues.md"
      printf 'status=%s\nreason=%s\nby=%s\nat=%s\nepoch=%s\nreviewed_commit=%s\n' "$verdict" "$reason" "$who" \
        "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$(date +%s)" "$tip" > "$out/accepted.by"
    else
      echo "adopt: the reviewer said $verdict, so nothing was adopted (see $out/qa.last)."
      printf 'refused=1\n' >> "$out/submission"
      adopt_rollback
      cap="$(adopt_cap "$PLAN")"
      if [ "$cap" -gt 0 ] && [ "$sub_n" -ge "$cap" ]; then
        echo
        adopt_decision_text "$PLAN" "$what" "$sub_n" "$again" | tee "$out/needs_decision"
      else
        echo "fix the findings on top of this range and adopt it again: the next review is told what this one found."
      fi
      forge_dataset_event adopt --dir "$PLAN" --set base="$base" --set tip="$tip" --set verdict="$verdict" \
        --set approved=0 --set adopted=0 --set spec="$spec" --set reason="$reason" \
        --set lineage="$lineage" --set submission="$sub_n"
      write_results "$PLAN"
      return 5
    fi
  fi

  trap - HUP INT TERM
  printf '%s\n' "$tip" > "$home/.accepted.integration.tmp" && mv "$home/.accepted.integration.tmp" "$home/accepted.integration" \
    || { adopt_rollback; die "adopt: could not record the accepted revision" 1; }
  repos_mark_stale "$PLAN" "$name" "$tip"
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s%s\n' "$(date +%s)" "$base" "$tip" "$verdict" "$kept" "$spec" "$(basename "$out")" "$reason" \
    "$([ "$name" = . ] || printf '\t%s' "$name")" >> "$PLAN/adoptions.tsv"
  python3 - "$PLAN/control.log" "$base" "$tip" "$verdict" "$kept" "$spec" "$reason" "${USER:-${LOGNAME:-unknown}}" <<'PY' \
    || note "adopt: could not add this to control.log"
import json, sys, time
log, base, tip, verdict, kept, spec, reason, who = sys.argv[1:]
with open(log, 'a') as handle:
    handle.write(json.dumps(dict(at=time.time(), actor='cli', action='adopt', task=None, key='integration', value=tip,
                                 previous=base, verdict=verdict, approved=kept == '1', spec=spec, reason=reason, by=who)) + '\n')
PY
  forge_dataset_event adopt --dir "$PLAN" --set base="$base" --set tip="$tip" --set verdict="$verdict" \
    --set approved="$kept" --set adopted=1 --set spec="$spec" --set reason="$reason" \
    --set lineage="$lineage" --set submission="$sub_n" \
    --set authors="$(git -C "$int_wt" log --format='%an' "$base..$tip" | sort -u | awk 'NR > 1 { printf "," } { printf "%s", $0 }')"
  echo "adopted $(printf '%.12s' "$base")..$(printf '%.12s' "$tip") ($verdict) into the integration branch$([ "$name" = . ] || echo " of $name")"

  # As a retry does: the verification follows the merge, and never undoes it.
  local left="" lid
  for lid in $(all_ids "$T"); do
    case "$(task_status "$PLAN" "$lid")" in PENDING|BLOCKED) left="${left:+$left }$lid" ;; esac
  done
  write_results "$PLAN"
  if [ -n "$left" ]; then
    note "verification deferred: tasks still to run ($left); the next run, or integrate, verifies the integration branch"
  else
    if repos_several "$PLAN"; then ( verify_repos "$PLAN" changed ); else verify_result "$PLAN" "$int_wt" "$PLAN"; fi ||
      { write_results "$PLAN"; run_report_extras "$PLAN"; return 5; }
  fi
  write_results "$PLAN"
  return 0
}
