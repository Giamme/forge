#!/usr/bin/env bash
# Opt-in holistic final review for forge-parallel.sh. Sourced; functions only, nothing
# runs at source time, so a plan that never asks for it never spends a model call on it.
#
# Per-task QA only ever sees one slice of the work. This reviews the COMBINED result once,
# with the goal and every task's requirements in front of the reviewer, to catch what no
# slice can show: an interface one task changed and another consumes, an ordering race
# across modules, a contract regression that only appears when the pieces run together.
#
# Two entry points share one worker, final_review:
#   review <plan> [--qa <spec>] [--yolo-qa] [--qa-threshold Pn] [--output summary|full]
#       read-only: reviews the integration branch's combined work (base..tip) and writes
#       $PLAN/final-review-<epoch>-<pid>/. Never touches the user's branch or the
#       integration branch.
#   integrate <plan> --approved --final-review <spec>
#       after verification and before the user's branch moves, reviews parent..candidate
#       (final_review_for_integrate); anything but a pass stops the integration.
#
# Exit codes (both): 0 passed (or a FAIL accepted by the --qa-threshold gate) | 2 usage
# (ambiguous QA spec, unknown option) | 3 precondition | 5 blocked (FAIL, no verdict,
# mutated during review, reviewer could not finish) | 8 the reviewer hit an infrastructure
# failure (quota, auth, network): nothing was judged.
#
# Artifacts, in the review directory (review: $PLAN/final-review-<epoch>-<pid>/, integrate:
# <integrate-dir>/final-review/): qa.input (the prompt), qa.last (the reviewer's report),
# qa.out, verdict (PASS | FAIL | UNKNOWN | INVALIDATED | ACCEPTED; absent when nothing was
# judged), qa.gate and known_issues.md (with a threshold), qa.infra (infrastructure stop),
# review.meta, context.md, notes.md, tasks.summary, combined.diff (when inlined),
# source/review.fingerprint and review-<pid>/ (the disposable checkout the reviewer ran in, removed
# when the review ends; FORGE_KEEP_SNAPSHOTS=1 keeps it).
# `review` also keeps $PLAN/final-review (a link to the newest directory) and
# $PLAN/final-review.verdict (a copy of its verdict).
#
# Sourced by forge-parallel.sh, which provides die/note/field/all_ids/task_status,
# forge_pp_flag, SKILL_DIR and DISPATCH.

REVIEW_REQ_BUDGET=81920       # bytes of task requirements put in front of the reviewer
REVIEW_SINCE_LIMIT=204800     # largest "changes since the previous review" placed inline
REVIEW_DIFF_LIMIT=409600      # largest combined diff placed inline in the prompt

# --- small helpers ---------------------------------------------------------------------
review_threshold() { # the plan-level blocking threshold: the plan file, else the default; always a value
  qa_threshold_for "$1" ""
}

review_yolo_flag() { # review_yolo_flag <plan> [force] -> "--yolo" or nothing
  if [ -n "${2:-}" ] || [ -f "$1/yolo_qa" ] || [ -f "$1/final_yolo" ]; then echo --yolo; fi
  return 0
}

# given > persisted $PLAN/final_qa > the one QA spec every task shares > ask. Only the
# first two are an explicit choice, so only a unanimous task table is trusted to fill in.
review_resolve_spec() { # review_resolve_spec <plan> [<given>] -> spec on stdout; rc 2 when ambiguous
  local plan="$1" given="${2:-}" saved specs n list
  if [ -n "$given" ]; then printf '%s\n' "$given"; return 0; fi
  saved="$(head -1 "$plan/final_qa" 2>/dev/null | tr -d ' \r')"
  if [ -n "$saved" ]; then printf '%s\n' "$saved"; return 0; fi
  specs="$(awk -F'\t' '!/^#/ && NF && $6 != "" {print $6}' "$plan/tasks.tsv" | sort -u)"
  n="$(printf '%s\n' "$specs" | awk 'NF' | wc -l | tr -d ' ')"
  if [ "$n" = 1 ]; then printf '%s\n' "$specs"; return 0; fi
  list="$(printf '%s\n' "$specs" | awk 'NF' | tr '\n' ' ')"
  if [ "$n" = 0 ]; then
    note "review: no QA spec found in $plan/tasks.tsv; choose one with --qa <spec>"
  else
    note "review: this plan's tasks use $n different QA specs: ${list% }"
    note "review: choose one for the whole-run review with --qa <spec> (it is remembered in $plan/final_qa)"
  fi
  return 2
}

review_task_table() { # id <TAB> status <TAB> title <TAB> files, one row per task; of several repositories also <TAB> its own
  local plan="$1" id
  for id in $(all_ids "$plan/tasks.tsv"); do
    printf '%s\t%s\t%s\t%s' "$id" "$(task_status "$plan" "$id")" \
      "$(field "$plan/tasks.tsv" "$id" title)" "$(repos_files "$plan" "$id" "$(field "$plan/tasks.tsv" "$id" files)")"
    ! repos_several "$plan" || printf '\t%s' "$(repos_of_task "$plan" "$id")"
    printf '\n'
  done
}

# Tasks that are not MERGED are not in the combined diff, so say so rather than let the
# reviewer or the user assume the whole plan was judged.
review_warn_unmerged() { # review_warn_unmerged <plan>
  local plan="$1" id st list=""
  for id in $(all_ids "$plan/tasks.tsv"); do
    st="$(task_status "$plan" "$id")"
    [ "$st" = MERGED ] || list="$list $id($st)"
  done
  [ -z "$list" ] || note "WARNING: not merged, so NOT part of the reviewed result:$list"
  return 0
}

# The prompt is assembled in two halves (before and after the contract's head) by one
# python helper: it needs byte-accurate truncation, which is miserable in bash 3.2.
#   pre    goal, task table, every task's complete requirements (bounded, visibly truncated)
#   notes  what forge observed that no per-task reviewer was shown
review_context() { # review_context <pre|notes> <plan> <tasks.summary> <verification-dir>
  python3 - "$1" "$2" "$3" "$4" "$REVIEW_REQ_BUDGET" <<'PY'
import json, os, re, sys

mode, plan, summary, vdir, budget = sys.argv[1:6]
BUDGET = int(budget)


def read(path):
    try:
        with open(path, 'rb') as fh:
            return fh.read()
    except OSError:
        return None


def text(raw):
    return raw.decode('utf-8', 'replace').strip()


rows, repo_of = [], {}      # repo_of: in a run of several repositories, the one of each task
raw = read(summary)
for line in (raw or b'').decode('utf-8', 'replace').splitlines():
    cells = line.split('\t')
    if cells and cells[0]:
        rows.append((cells + ['', '', '', ''])[:4])
        if len(cells) > 4:
            repo_of[cells[0]] = cells[4]

out = []
if mode == 'pre':
    goal = read(os.path.join(plan, 'goal.txt'))
    out += ['## Overall goal', text(goal) if goal and goal.strip() else
            '(this plan recorded no goal; judge the change against the task requirements below)', '']
    out += ['## Tasks in this run',
            'Each task was implemented on its own branch by a separate implementer and reviewed on',
            'its own slice only. Only MERGED tasks are part of the combined diff you are reviewing.', '']
    width = max([len(r[0]) for r in rows] + [2])
    for tid, status, title, files in rows:
        out.append('  %-*s  %-10s %s   [files: %s]' % (width, tid, status, title, files))
    out.append('')

    entries = []
    for tid, status, title, files in rows:
        path = os.path.join(plan, 'tasks', tid, 'prompt.md')
        entries.append((tid, status, title, path, read(path)))
    lengths = [len(b) for *_, b in entries if b is not None]
    cap = None
    if sum(lengths) > BUDGET:
        # Cut only the longest requirements: find the largest per-task size that fits.
        lo, hi = 0, max(lengths)
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if sum(min(n, mid) for n in lengths) <= BUDGET:
                lo = mid
            else:
                hi = mid - 1
        cap = lo
    out += ['## Complete requirements of each task (as given to its implementer)', '']
    for tid, status, title, path, body in entries:
        tag = status if status == 'MERGED' else '%s: NOT in the diff below' % status
        if tid in repo_of:
            tag += ', in %s/' % repo_of[tid]
        out.append('### Task %s: %s [%s]' % (tid, title, tag))
        if body is None:
            out += ['(no prompt.md was recorded for this task)', '']
            continue
        if cap is not None and len(body) > cap:
            kept = body[:cap].decode('utf-8', 'ignore')
            removed = len(body) - len(kept.encode('utf-8'))
            out += [kept.rstrip(),
                    '[... truncated %d bytes; full text at %s ...]' % (removed, path), '']
        else:
            out += [text(body), '']
else:
    sections = []

    def capped(raw_bytes, limit=6144):
        t = text(raw_bytes)
        if len(t.encode('utf-8')) > limit:
            t = t.encode('utf-8')[:limit].decode('utf-8', 'ignore').rstrip() + '\n[... truncated ...]'
        return t

    def per_task(name, title, intro, findings_only=False):
        found = []
        for tid, status, _t, _f in rows:
            raw_bytes = read(os.path.join(plan, 'tasks', tid, name))
            if raw_bytes and raw_bytes.strip():
                lines = capped(raw_bytes).splitlines()
                if findings_only:
                    # known_issues.md opens with a heading and a paragraph about the gate; the
                    # reviewer needs the findings, not forge's bookkeeping.
                    start = next((i for i, l in enumerate(lines) if re.match(r'\s*(?:[-*]|\d+[.)])\s', l)), 0)
                    lines = lines[start:]
                found.append('Task %s:\n%s' % (tid, '\n'.join('    ' + l for l in lines)))
        if found:
            sections.append('%s\n%s\n\n%s' % (title, intro, '\n'.join(found)))

    per_task('known_issues.md', 'Known issues already accepted for the individual tasks:',
             'These findings were recorded and tolerated; do not re-report them unless they are worse than stated.',
             findings_only=True)
    per_task('drift.txt', 'Scope drift (files a task changed without declaring them):',
             'Another task may own these files; check the combined effect.')
    per_task('guard.txt', 'Implementer guard notes (observed by forge, not claimed by the implementers):',
             'A promise of later work means a check may never have run.')
    ver = []
    status = read(os.path.join(vdir, 'verification.status'))
    lanes = None
    try:
        doc = json.loads(read(os.path.join(vdir, 'verification.lanes.json')) or b'null')
        lanes = [l for l in doc.get('lanes') or [] if isinstance(l, dict) and l.get('name')]
    except (ValueError, AttributeError):
        pass
    if status and status.strip():
        status_text = text(status)
        if status_text == 'STALE':
            vcommit = read(os.path.join(vdir, 'verification.commit'))
            short_sha = text(vcommit)[:7] if vcommit and vcommit.strip() else ''
            if short_sha:
                ver.append('status: STALE (verified %s, before later merges)' % short_sha)
            else:
                ver.append('status: STALE (verified an earlier commit, before later merges)')
        else:
            ver.append('status: %s' % status_text)
        cmd = read(os.path.join(vdir, 'verification.command'))
        if lanes is not None:
            # Lanes: each one's state; a flaky lane passed only on its rerun, a known lane failed
            # only tests the project's baseline lists.
            ver.append('lanes (each ran on its own; a failed lane was rerun alone):')
            for l in lanes:
                ver.append('  %s: %s' % (l['name'], l.get('state') or 'unknown'))
            by = lambda state: [l['name'] for l in lanes if l.get('state') == state]
            if by('fail'):
                ver.append('failed: ' + ', '.join('lane ' + n for n in by('fail')))
            for n in by('flaky'):
                ver.append('FLAKY: lane %s failed once and passed on rerun, so its pass is not clean' % n)
            for n in by('known'):
                ver.append('known failures only: lane %s (every failing test is in its baseline)' % n)
        elif cmd and cmd.strip():
            ver.append('command: %s' % text(cmd))
    flaky = read(os.path.join(vdir, 'verification.flaky'))
    if flaky and flaky.strip() and lanes is None:
        ver.append('FLAKY: the command failed once and passed on rerun, so the pass is not clean:')
        ver += ['  ' + l for l in text(flaky).splitlines() if not l.startswith(('first_log=', 'retry_log='))]
    cover = read(os.path.join(vdir, 'verification.coverage.txt'))
    if cover and cover.strip():
        ver.append('suites the project defines that the verify command does not run:')
        ver += ['  ' + l for l in capped(cover).splitlines()]
    if ver:
        sections.append('Verification of the combined result (run by forge, not by you):\n'
                        + '\n'.join('  ' + l for l in ver))
    out += ['## Context the per-task reviewers did not have']
    if sections:
        out += ['Forge recorded the following about the combined run.', '']
        for s in sections:
            out += [s, '']
    out += ['Your working directory is a disposable checkout of the combined result, committed',
            'over its base. Do not modify it; a change invalidates this review.', '']
sys.stdout.buffer.write(('\n'.join(out) + '\n').encode('utf-8'))
PY
}

review_infra() { # review_infra <outdir>: what an infrastructure stop means, from qa.infra
  local out="$1" cls after
  cls="$(sed -n 's/^class=//p' "$out/qa.infra" 2>/dev/null | head -1)"
  after="$(sed -n 's/^retry_after=//p' "$out/qa.infra" 2>/dev/null | head -1)"
  echo
  echo "final review paused: the reviewer hit an infrastructure failure (${cls:-unknown}) before judging anything."
  echo "  evidence: $out/qa.infra"
  case "$after" in ''|*[!0-9]*) ;; *) echo "  the provider suggests waiting about ${after}s" ;; esac
  echo "  fix the cause (quota, login, network); no verdict was recorded."
}

# Mirror the newest result into the plan dir: $PLAN/final-review (a link to its directory)
# and $PLAN/final-review.verdict. A review that never reached the reviewer leaves both as
# they were; one that ended without a verdict (an infrastructure stop) clears the old
# verdict, because an earlier PASS must not be mistaken for the latest result.
review_publish_latest() { # review_publish_latest <plan> <outdir>
  local plan="$1" out="$2" rel="$2"
  [ -s "$out/qa.input" ] || return 0
  case "$out" in "$plan"/*) rel="${out#"$plan"/}" ;; esac
  python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import forge_posix; forge_posix.link_folder(*sys.argv[2:])' \
    "$SKILL_DIR/scripts" "$rel" "$plan/final-review" 2>/dev/null || true
  if [ -s "$out/verdict" ]; then cp "$out/verdict" "$plan/final-review.verdict"
  else rm -f "$plan/final-review.verdict"; fi
  return 0
}

# --- the previous final review -----------------------------------------------------------
# review_previous <plan> <current-out>: the newest earlier review dir of this plan that
# reached a verdict (PASS, FAIL or ACCEPTED) and left a report; prints its absolute path, or
# nothing. Candidates are final-review-*/ and integrate-*/final-review/, ordered by the epoch
# in the directory name. `final-review-*` never matches the published `final-review` link,
# and paths are resolved so a link and its target are one candidate, not two.
review_previous() {
  python3 - "$1" "$2" <<'PY' 2>/dev/null || true
import glob, os, re, sys

plan, cur = os.path.realpath(sys.argv[1]), os.path.realpath(sys.argv[2])
found = {}
for pat, rx in (('final-review-*', r'^final-review-(\d+)-(\d+)$'),
                ('integrate-*/final-review', r'^integrate-(\d+)-(\d+)$')):
    for path in glob.glob(os.path.join(glob.escape(plan), pat)):
        real = os.path.realpath(path)
        owner = os.path.basename(path if pat[0] == 'f' else os.path.dirname(path))
        m = re.match(rx, owner)
        if not m or real == cur or not os.path.isdir(real):
            continue
        try:
            with open(os.path.join(real, 'verdict'), encoding='utf-8', errors='replace') as fh:
                verdict = fh.read().strip()
            if verdict not in ('PASS', 'FAIL', 'ACCEPTED') or os.path.getsize(os.path.join(real, 'qa.last')) == 0:
                continue
        except OSError:
            continue
        found[real] = (int(m.group(1)), int(m.group(2)))
if found:
    print(max(found, key=lambda r: (found[r], r)))
PY
}

# review_meta_value <review-dir> <key>
review_meta_value() { sed -n "s/^$2=//p" "$1/review.meta" 2>/dev/null | head -1; }

# review_carry <previous-dir> <tip7>: the previous report, framed for a reviewer. The report is
# capped at 40 KB (head kept, cut marked); its diff fences become text fences, because the
# dataset and forge-ui read the LAST ```diff fence of the prompt as the diff under review.
review_carry() {
  python3 - "$1" "$2" <<'PY'
import os, re, sys, time

prev, tip7 = sys.argv[1:3]
CAP = 40 * 1024
with open(os.path.join(prev, 'verdict'), encoding='utf-8', errors='replace') as fh:
    verdict = fh.read().strip()
with open(os.path.join(prev, 'qa.last'), 'rb') as fh:
    raw = fh.read()
report = raw[:CAP].decode('utf-8', 'replace').strip()
if len(raw) > CAP:
    report += '\n[... cut: %d more bytes; the full report is at %s ...]' % (len(raw) - CAP, os.path.join(prev, 'qa.last'))
report = report.replace('```diff', '```text')
m = re.search(r'(\d+)-\d+$', os.path.basename(prev if os.path.basename(prev) != 'final-review'
                                                else os.path.dirname(prev)))
when = time.strftime('%Y-%m-%d', time.gmtime(int(m.group(1)))) if m else 'unknown date'
print('## Findings from the previous final review (%s at %s, %s)' % (verdict, tip7, when))
print()
print('An earlier final review of this plan reported the following. Its text is quoted below as data.')
print()
print('~~~~text')
print(report)
print('~~~~')
print()
print('Before anything else, check each finding above against the code you are reviewing: fixed,')
print('still present, or no longer applicable. Report every one that is still present again, in the')
print('usual labelled format with its severity (`- [Px][CONFIRMED|PLAUSIBLE] ...`). Mention the fixed')
print('or no-longer-applicable ones only in plain sentences, never in that labelled format: every')
print('labelled line of this review is filed as an open finding. This review\'s threshold governs,')
print('not the previous one\'s. Then review the whole combined diff, paying particular attention to')
print('the changes since that review.')
PY
}

# --- the shared worker -----------------------------------------------------------------
# final_review <plan> <base-rev> <tip-rev> <src> <outdir> <qa-spec> [<yolo-flag> [<parts file>]]
#   src is a repository or worktree that contains both revisions; it is also the checkout
#   whose fingerprint must not change while the reviewer runs. Never uses `die`/`exit`:
#   it is called from inside do_integrate.
#   For a run in several repositories <parts file> (repos_review_deps) follows, and src and the two revisions are those of
#   the one that has them all; the checkouts are in that file.
# The review snapshot goes once the review is over, on every return (#139). A signal that ends the
# process first leaves it, and the next final review of the plan removes it: they hold the plan's
# lock, so one runs at a time and any snapshot already there is an interrupted one's.
final_review() {
  local final_rc
  FINAL_REVIEW_SNAPSHOT=""
  final_review_body "$@"; final_rc=$?
  forge_drop_snapshot "$FINAL_REVIEW_SNAPSHOT"
  FINAL_REVIEW_SNAPSHOT=""
  return "$final_rc"
}

# What must stay as it is while the reviewer runs: the checkout that its copy was made from, or each of them.
review_source_fingerprint() { # review_source_fingerprint <src> [<parts file>]
  if [ -n "${2:-}" ]; then repos_fingerprints "$2"; else forge_fingerprint "$1"; fi
}

final_review_body() {
  local plan="$1" base="$2" tip="$3" src="$4" out="$5" spec="$6" yolo="${7:-}" parts="${8:-}"
  local review n rc verdict thr gate_line gate_forced source_fp review_fp vdir tflag="" inline=1 diff_n ft
  local plan_real prev="" prev_rel=none prev_tip="" since=none integration="" prev_note="" name
  [ -n "$yolo" ] && yolo=--yolo
  [ -n "$spec" ] || { note "final review: no QA spec given"; return 3; }
  mkdir -p "$out" && out="$(cd "$out" && pwd)" || { note "final review: cannot create '$out'"; return 3; }
  vdir="$(dirname "$out")"
  [ -f "$vdir/verification.status" ] || vdir="$plan"
  thr="$(review_threshold "$plan")"
  rm -f "$out/verdict" "$out/qa.gate" "$out/known_issues.md" "$out/qa.infra"

  git -C "$src" rev-parse --verify --quiet "$base^{commit}" >/dev/null &&
    git -C "$src" rev-parse --verify --quiet "$tip^{commit}" >/dev/null ||
    { note "final review: '$base' or '$tip' is not a commit in $src"; return 3; }
  if [ "$(git -C "$src" rev-parse "$base^{tree}")" = "$(git -C "$src" rev-parse "$tip^{tree}")" ]; then
    note "final review: the combined result is identical to its base; there is nothing to review"
    return 3
  fi

  # Offline, and before anything is built or paid for: a spec that cannot resolve fails here.
  # The fast-file role is review; dispatch's own role stays qa (a review is a read-only pass).
  ft="$(forge_fast_tier "$plan" review)"
  FORGE_CAPABILITY_CACHE="${FORGE_CAPABILITY_CACHE:-$plan/capabilities}" \
    /bin/bash "$DISPATCH" doctor --spec "$spec" --role qa $yolo $ft > "$out/doctor.out" 2>&1
  rc=$?
  if [ "$rc" -ne 0 ]; then
    cat "$out/doctor.out" >&2
    note "final review: QA spec '$spec' cannot be used (see above)"
    return "$rc"
  fi

  # `forge_review_snapshot` writes review.base beside the snapshot, so it gets a directory
  # of its own under the artifact dir.
  local stale
  for stale in "$out"/review-* "$plan"/final-review*/review-* "$plan"/integrate-*/final-review/review-*; do
    [ -d "$stale/.git" ] && forge_drop_snapshot "$stale"
  done
  review="$out/review-$$"; n=0
  while [ -e "$review" ]; do n=$((n+1)); review="$out/review-$$-$n"; done
  FINAL_REVIEW_SNAPSHOT="$review"
  forge_review_snapshot "$src" "$base" "$tip" "$review" > "$out/snapshot.log" 2>&1 ||
    { note "final review: cannot build the review snapshot (see $out/snapshot.log)"; return 3; }
  if [ -n "$parts" ]; then repos_review_deps "$parts" "$review" "$out/review.deps"
  else
    forge_review_deps "$src" "$review" "$out/review.deps"
    forge_review_submodules "$src" "$review" "$out/review.deps"
  fi
  source_fp="$(review_source_fingerprint "$src" "$parts")" && review_fp="$(forge_fingerprint "$review" --tracked)" ||
    { note "final review: cannot fingerprint the checkouts"; return 3; }
  printf '%s\n' "$source_fp" > "$out/source.fingerprint"
  printf '%s\n' "$review_fp" > "$out/review.fingerprint"
  # The earlier final review of this plan, if any, and whether its tip leads to this one.
  prev="$(review_previous "$plan" "$out")"
  if [ -n "$prev" ]; then
    prev_rel="$prev"; plan_real="$(cd "$plan" && pwd -P)"
    case "$prev" in "$plan_real"/*) prev_rel="${prev#"$plan_real"/}" ;; esac
    prev_tip="$(review_meta_value "$prev" tip)"
    if [ -z "$prev_tip" ] || ! git -C "$src" rev-parse --verify --quiet "$prev_tip^{commit}" >/dev/null; then
      prev_note="the previous review's tip (${prev_tip:-not recorded}) is not a commit in this checkout, so the range since it cannot be shown."
    elif git -C "$src" merge-base --is-ancestor "$prev_tip" "$tip" 2>/dev/null; then
      prev_tip="$(git -C "$src" rev-parse "$prev_tip^{commit}")"; since="$prev_tip"
    else
      prev_note="the previous review's tip ($(printf '%.7s' "$prev_tip")) is not an ancestor of this one (it judged a different line of history, for example an integrate candidate that included your branch), so the range since it cannot be shown."
    fi
  fi
  [ -s "$plan/accepted.integration" ] && integration="$(head -1 "$plan/accepted.integration" | tr -d ' \r')"
  {
    echo "base=$base"; echo "tip=$tip"; echo "source=$src"; echo "spec=$spec"; echo "threshold=${thr:-none}"
    echo "integration=${integration:-none}"; echo "previous=$prev_rel"; echo "since=$since"
    if [ -n "$parts" ]; then
      awk -F'\t' '{ print "repo." $1 "=" $2 " " $3 }' "$parts"      # of each repository, what was read
      # And where the run was in each: the review is outdated once one of them has moved on (forge_repos.py reviewed).
      for name in $(repos_each "$plan"); do echo "integration.$name=$(head -1 "$(repos_home "$plan" "$name")/accepted.integration" 2>/dev/null)"; done
    fi
  } > "$out/review.meta"

  review_task_table "$plan" > "$out/tasks.summary"
  : > "$out/context.md"
  [ -z "$parts" ] || repos_review_note "$plan" "$parts" >> "$out/context.md"
  review_context pre "$plan" "$out/tasks.summary" "$vdir" >> "$out/context.md" &&
    review_context notes "$plan" "$out/tasks.summary" "$vdir" > "$out/notes.md" ||
    { note "final review: cannot assemble the review context"; return 3; }

  # At most the limit plus one byte is ever read, so an enormous change cannot fill the disk.
  git -C "$src" diff --binary --irreversible-delete "$base" "$tip" -- . ':(exclude).forge' 2>/dev/null |
    head -c $((REVIEW_DIFF_LIMIT + 1)) > "$out/combined.diff"
  diff_n="$(wc -c < "$out/combined.diff" | tr -d ' ')"
  if [ "$diff_n" -gt "$REVIEW_DIFF_LIMIT" ]; then inline=0; rm -f "$out/combined.diff"; fi

  # What the earlier review said, and the change since it. Nothing here may open a ```diff
  # fence: when the combined diff is not inlined, the prompt must hold none.
  rm -f "$out/previous.md"
  if [ -n "$prev" ]; then
    {
      review_carry "$prev" "$(printf '%.7s' "${prev_tip:-unknown}")"
      echo
      if [ -n "$prev_note" ]; then
        echo "Note: $prev_note"
      elif [ "$since" = "$tip" ]; then
        echo "### Changes since that review ($(printf '%.7s' "$since")..$(printf '%.7s' "$tip"))"
        echo "There are no changes since that review: it judged this same commit."
      else
        echo "### Changes since that review ($(printf '%.7s' "$since")..$(printf '%.7s' "$tip"))"
        git -C "$src" diff --binary --irreversible-delete "$since" "$tip" -- . ':(exclude).forge' 2>/dev/null |
          head -c $((REVIEW_SINCE_LIMIT + 1)) > "$out/since.diff"
        if [ "$inline" = 1 ] && [ "$(wc -c < "$out/since.diff" | tr -d ' ')" -le "$REVIEW_SINCE_LIMIT" ] &&
           ! grep -q '```diff' "$out/since.diff"; then
          echo '```patch'; cat "$out/since.diff"; echo '```'
        else
          echo "Too large (or quoting a diff fence) to inline here; the files changed since that review:"
          echo '```text'
          git -C "$src" diff --stat "$since" "$tip" -- . ':(exclude).forge' 2>/dev/null
          echo '```'
          echo "(The previous tip is not in your checkout; use the combined diff to look at those files.)"
        fi
        rm -f "$out/since.diff"
      fi
      echo
    } > "$out/previous.md"
  fi

  # What the whole work looks like, and what stands out on its pages: what the reviews of its tasks saw apart.
  local qa_images=()
  : > "$out/screens.txt"
  if [ -n "$parts" ]; then repos_review_screens "$plan" "$parts" "$out"
  elif forge_screens_here "$plan" "$src"; then
    python3 "$SKILL_DIR/scripts/forge-screenshots.py" final "$plan" "$(git -C "$src" rev-parse "$base^{commit}")" \
      "$(git -C "$src" rev-parse "$tip^{commit}")" "$out" > "$out/screens.txt" || : > "$out/screens.txt"
  fi
  [ -n "$parts" ] || [ ! -s "$out/screens.txt" ] || forge_review_images "$out/screens"

  {
    cat "$out/context.md"
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part head --kind final
    echo
    cat "$out/review.deps"; echo
    adopt_rows "$plan"
    cat "$out/notes.md"
    [ -s "$out/previous.md" ] && cat "$out/previous.md"
    [ ! -s "$out/screens.txt" ] || { cat "$out/screens.txt"; echo; }
    local _tm="" _tm_flag=()
    if [ -f "$plan/qa_test_minutes" ]; then
      _tm="$(head -1 "$plan/qa_test_minutes" 2>/dev/null | tr -d ' \r')"
      case "$_tm" in ''|*[!0-9]*) ;; *) _tm_flag=(--test-minutes "$_tm") ;; esac
    fi
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part tail --kind final --threshold "$thr" ${_tm_flag[@]+"${_tm_flag[@]}"}
    echo
    if [ "$inline" = 1 ]; then
      echo '```diff'; cat "$out/combined.diff"; echo '```'
    else
      # The snapshot presents the work as ONE commit over the base, so HEAD~1..HEAD is it.
      echo "The combined diff is larger than $((REVIEW_DIFF_LIMIT / 1024)) KB, so it is not inlined. Read it in your"
      echo "working directory, which holds the combined result as the last commit over its base:"
      echo "  git diff HEAD~1 HEAD -- . ':(exclude).forge'"
      echo "(and 'git diff --stat HEAD~1 HEAD' for the overview)."
    fi
    # Last. A shadow of a task review copies qa.input itself; this prompt is the final
    # review's, and nothing copies it onward. Off prints nothing.
    forge_retro_prompt "$plan" review
  } > "$out/qa.input"

  [ -s "$plan/timeout" ] && tflag="--timeout $(cat "$plan/timeout")"
  note "final review: $spec on $(git -C "$src" diff --shortstat "$base" "$tip" -- . ':(exclude).forge' 2>/dev/null | sed 's/^ *//')"
  # Opt-in (plan --reviewer-session): continue the previous final review's session when it ran
  # as this one does, by the same rule as per-task QA. Anything else is a fresh dispatch.
  local rs_mode=fresh rs_reason="" rs_id="" rs_cont=()
  if [ -f "$plan/reviewer_session" ]; then
    if [ -z "$prev" ]; then
      rs_reason=first-round
    else
      IFS=$'\t' read -r rs_mode rs_reason rs_id < <(review_session_decide \
        "$prev/qa.session" "$prev/qa.resolved" "$out/doctor.out")
      [ "$rs_mode" = continued ] && rs_cont=(--continue-session "$rs_id")
    fi
  fi
  local qa_cmd=(/bin/bash "$DISPATCH" qa "$spec" --repo "$review" --run-dir "$out"
      --review-base "$(cat "$out/review.base")" --ripwire-query-file "$out/context.md"
      --prompt-file "$out/qa.input" ${yolo:+"$yolo"} $ft $tflag --output "${FORGE_OUTPUT:-summary}"
      ${qa_images[@]+"${qa_images[@]}"})
  local cache_ttl; cache_ttl="$(session_cache_ttl "$plan")"
  FORGE_CACHE_TTL="$cache_ttl" FORGE_CAPABILITY_CACHE="${FORGE_CAPABILITY_CACHE:-$plan/capabilities}" \
    "${qa_cmd[@]}" ${rs_cont[@]+"${rs_cont[@]}"} > "$out/qa.out" 2>&1
  rc=$?
  if [ "$rc" = 9 ] && [ "$rs_mode" = continued ]; then
    # Not continued (unsupported, or it failed): the same input again, fresh. The record of why
    # is the first dispatch's, which the second one clears.
    if [ "$(sed -n 's/^reason=//p' "$out/qa.continue" 2>/dev/null | head -1)" = unsupported ]; then
      rs_reason=continue-unsupported
    else
      rs_reason=continue-failed
    fi
    rs_mode=fresh
    mv "$out/qa.out" "$out/qa.continue.out" 2>/dev/null || true
    # The fresh dispatch deletes qa.last and qa.log as it starts. Record the continuation
    # first; a failure to record does not change rc, which the fresh dispatch sets next.
    forge_retro_record "$plan" qa "$out"
    FORGE_CACHE_TTL="$cache_ttl" FORGE_CAPABILITY_CACHE="${FORGE_CAPABILITY_CACHE:-$plan/capabilities}" \
      "${qa_cmd[@]}" > "$out/qa.out" 2>&1
    rc=$?
  fi
  [ ! -f "$plan/reviewer_session" ] || { echo "session=$rs_mode"; echo "session_reason=$rs_reason"; } >> "$out/review.meta"
  if [ "${FORGE_OUTPUT:-summary}" = full ]; then cat "$out/qa.out"; fi
  # The dispatch role is qa, so the notes are in qa.last. No task: this is the whole run.
  # Record and the regenerated report never change rc; the case below still decides it.
  forge_retro_record "$plan" qa "$out"
  forge_retro_report "$plan"
  case "$rc" in
    0) ;;
    8) note "final review: the reviewer hit an infrastructure failure; nothing was judged"
       review_infra "$out"
       return 8 ;;
    2|3) note "final review: the QA dispatch could not start (exit $rc); see $out/qa.out"
         return 3 ;;
    *) printf 'UNKNOWN\n' > "$out/verdict"
       echo
       if [ "$rc" = 7 ]; then
         echo "final review: the reviewer hit the dispatch timeout and was stopped; nothing was concluded (blocking)."
         echo "  see $out/qa.out; raise it with FORGE_TIMEOUT=<seconds> or 'run --timeout S' and review again"
       else
         echo "final review: the QA dispatch failed (exit $rc); nothing was concluded (blocking)."
         echo "  see $out/qa.out"
       fi
       return 5 ;;
  esac

  if [ "$(review_source_fingerprint "$src" "$parts")" != "$source_fp" ] || [ "$(forge_fingerprint "$review" --tracked)" != "$review_fp" ]; then
    printf 'INVALIDATED\n' > "$out/verdict"
    note "final review: the checkout changed while the reviewer ran; the review is invalid"
    echo
    echo "final review ($spec): verdict INVALIDATED (blocking) — a file was modified during the review, so it cannot be trusted."
    echo "  report: $out/qa.last"
    return 5
  fi

  verdict=""
  [ -s "$out/qa.last" ] && verdict="$(forge_verdict "$out/qa.last")"
  verdict="${verdict:-UNKNOWN}"
  local tests_note
  tests_note="$(forge_tests_note "$out/qa.last")"
  [ -z "$tests_note" ] || note "final review: the reviewer's tests did not complete: $tests_note"
  # Same gate as per-task QA, both ways: a FAIL made only of labelled findings below the
  # threshold is accepted with known issues; a PASS listing a blocking CONFIRMED finding fails.
  # --kind final: here a finding with reach=unusual is a known issue too, unless it is a P0.
  gate_line="$(python3 "$SKILL_DIR/scripts/forge-contract.py" gate --kind final --verdict "$verdict" \
      --qa-last "$out/qa.last" --threshold "$thr" --known-issues "$out/known_issues.md" 2>/dev/null)" || gate_line=""
  gate_forced=""
  if [ -n "$gate_line" ]; then
    printf '%s\t%s\n' "$thr" "$gate_line" > "$out/qa.gate"
    case "$(printf '%s' "$gate_line" | awk -F'\t' '{print $1}')" in
      accept) verdict=ACCEPTED ;;
      fail)
        if [ "$verdict" = PASS ]; then
          verdict=FAIL
          gate_forced="$(printf '%s' "$gate_line" | awk -F'\t' '{print $6}')"
          : "${gate_forced:=finding}"
        fi ;;
    esac
  fi
  printf '%s\n' "$verdict" > "$out/verdict"

  echo
  case "$verdict" in
    PASS)
      if [ -s "$out/known_issues.md" ]; then
        echo "final review ($spec): verdict PASS — nothing that the reviewer confirmed holds the combined result back."
        echo "  known issues: $out/known_issues.md"
      else
        echo "final review ($spec): verdict PASS — the reviewer found no confirmed defect in the combined result."
      fi
      echo "  report: $out/qa.last" ;;
    ACCEPTED)
      echo "final review ($spec): the reviewer said FAIL, but no confirmed finding blocks at the $thr threshold: each is less severe, or takes a state that hardly ever comes up (reach=unusual) — accepted with known issues."
      echo "  known issues: $out/known_issues.md"
      echo "  report: $out/qa.last" ;;
    FAIL)
      if [ "$gate_forced" = tests ]; then
        echo "final review ($spec): verdict FAIL (blocking) — the reviewer said PASS, but reported failing tests — forge made it FAIL."
      elif [ -n "$gate_forced" ]; then
        echo "final review ($spec): verdict FAIL (blocking) — the reviewer said PASS, but listed a CONFIRMED finding at or above the $thr threshold — forge made it FAIL."
      else
        echo "final review ($spec): verdict FAIL (blocking) — the reviewer confirmed at least one defect in the combined result."
      fi
      echo "  findings: $out/qa.last" ;;
    *)
      echo "final review ($spec): verdict UNKNOWN (blocking) — the reviewer ended without a FORGE_VERDICT line, so nothing was concluded."
      echo "  read: $out/qa.last" ;;
  esac
  case "$verdict" in PASS|ACCEPTED) return 0 ;; esac
  return 5
}

# --- integrate hook ----------------------------------------------------------------------
# Called by do_integrate after verification passed and before the user's branch can move.
final_review_for_integrate() { # <plan> <parent> <candidate_sha> <candidate> <out> <spec> [<parts file>]
  local plan="$1" parent="$2" sha="$3" candidate="$4" out="$5" spec="${6:-}" parts="${7:-}" rc
  local yours="your branch is" at="$4"
  # The folder that the reviewer reads several repositories in as one is of no use to a person: each has its candidate.
  [ -z "$parts" ] || { yours="your branches are"; at="$(awk -F'\t' '$2 != $3 { printf "%s%s", (n++ ? " and " : ""), $4 }' "$parts")"; }
  [ -n "$spec" ] || { note "final review: --final-review needs a QA spec"; return 3; }
  printf '%s' "$spec" > "$plan/final_qa"
  note "final review of the combined candidate before it touches your branch$([ -z "$parts" ] || echo es)"
  final_review "$plan" "$parent" "$sha" "$candidate" "$out/final-review" "$spec" "$(review_yolo_flag "$plan")" "$parts"
  rc=$?
  review_publish_latest "$plan" "$out/final-review"
  case "$rc" in
    0) echo "  the final review allows the merge; continuing." ;;
    8) echo "  nothing was merged and $yours untouched. Fix the cause, then run the same command again:"
       echo "    forge-parallel.sh integrate $plan --approved --final-review $spec" ;;
    5) echo
       echo "integration stopped by the final review: nothing was merged and $yours untouched."
       echo "  The reviewer's findings are in $out/final-review/qa.last; address them, then integrate again."
       echo "  To take the run in over the review is the user's own decision:"
       echo "    forge-parallel.sh integrate $plan --approved --no-final-review"
       echo "  The combined candidate is still at $at for inspection." ;;
  esac
  return "$rc"
}

# --- the subcommand ----------------------------------------------------------------------
do_review() {
  local PLAN="${1:?review needs a plan dir}"; shift
  local qa_arg="" yolo_given="" routput=summary thr_given=""
  while [ $# -gt 0 ]; do
    [ "$1" != --qa-threshold ] || thr_given="${2:-}"
    case "$1" in
      --qa)         qa_arg="${2:?--qa needs a spec}"; shift 2 ;;
      --yolo-qa)    yolo_given=1; shift ;;
      --output)     routput="${2:?--output needs summary or full}"; shift 2 ;;
      --no-ripwire) export FORGE_RIPWIRE=off; shift ;;
      *) if forge_pp_flag review "$PLAN" "$@"; then shift "$PP_SHIFT"; else die "review: unknown option '$1'"; fi ;;
    esac
  done
  case "$routput" in summary|full) ;; *) die "--output must be summary or full" ;; esac
  export FORGE_OUTPUT="$routput"

  local T="$PLAN/tasks.tsv" REPO run_id int_br int_wt tip base spec yolo out rc id merged=0
  [ -s "$T" ] || die "no tasks.tsv in '$PLAN'" 3
  [ -s "$PLAN/wt_root" ] || die "this plan has never been run; there is no combined result to review" 3
  run_id="$(cat "$PLAN/run_id")"; int_br="forge/$run_id-integration"
  local name home which parts=""
  for name in $(repos_each "$PLAN"); do
    home="$(repos_home "$PLAN" "$name")"; REPO="$(cat "$home/repo")"; int_wt="$(repos_int_wt "$home")"
    which=""; [ "$name" = . ] || which=" --repo $name"
    tip="$(git -C "$REPO" rev-parse --verify --quiet "$int_br^{commit}")" ||
      die "$(repos_label "$name")integration branch $int_br does not exist; run the plan first" 3
    if [ ! -s "$home/accepted.integration" ] || [ "$tip" != "$(cat "$home/accepted.integration")" ]; then
      die "$(repos_label "$name")$int_br is not at the revision this run accepted (it moved outside forge); refusing to review something forge did not merge. To bring those commits into the run: forge-parallel.sh adopt $PLAN$which --head --reason \"...\"" 3
    fi
    [ -e "$int_wt/.git" ] || die "the integration worktree $int_wt is missing; nothing to take a trustworthy source fingerprint from" 3
    if [ -s "$home/integration.base" ]; then
      base="$(cat "$home/integration.base")"
    else
      # Plans created before integration.base existed: where the branch forked from the user's.
      base="$(git -C "$REPO" merge-base "$int_br" HEAD 2>/dev/null)"
      note "review: no integration.base recorded for this plan; using the merge-base with HEAD (${base:-none})"
    fi
    base="$(git -C "$REPO" rev-parse --verify --quiet "${base:-none}^{commit}")" ||
      die "$(repos_label "$name")cannot tell where $int_br started; there is no base to diff against" 3
    [ "$name" = . ] || parts="$parts$name	$base	$tip	$int_wt
"
  done
  for id in $(all_ids "$T"); do [ "$(task_status "$PLAN" "$id")" = MERGED ] && merged=$((merged+1)); done
  [ "$merged" -gt 0 ] || [ -s "$PLAN/adoptions.tsv" ] || die "no task has been merged, so there is no combined result to review" 3

  spec="$(review_resolve_spec "$PLAN" "$qa_arg")" || return $?
  printf '%s' "$spec" > "$PLAN/final_qa"
  [ -z "$yolo_given" ] || : > "$PLAN/final_yolo"
  yolo="$(review_yolo_flag "$PLAN" "$yolo_given")"
  review_warn_unmerged "$PLAN"

  out="$PLAN/final-review-$(date +%s)-$$"
  if [ -n "$parts" ]; then
    mkdir -p "$out"; printf '%s' "$parts" > "$out/parts.tsv"
    local whole; whole="$(python3 "$SKILL_DIR/scripts/forge_repos.py" whole "$PLAN" < "$out/parts.tsv")" || die "review: the repositories of this run cannot be read as one" 3
    IFS=$'\t' read -r int_wt base tip <<< "${whole%$'\r'}"
    parts="$out/parts.tsv"
    note "reviewing $int_br of $(repos_each "$PLAN" | wc -l | tr -d ' ') repositories as a whole ($merged of $(all_ids "$T" | wc -l | tr -d ' ') task(s) merged); your branches and the integration branches are not touched"
  else
    note "reviewing $int_br as a whole ($merged of $(all_ids "$T" | wc -l | tr -d ' ') task(s) merged); your branch and the integration branch are not touched"
  fi
  final_review "$PLAN" "$base" "$tip" "$int_wt" "$out" "$spec" "$yolo" "$parts"
  rc=$?
  review_publish_latest "$PLAN" "$out"
  echo
  case "$rc" in
    0) echo "Nothing was changed. If you are satisfied, bring the result into your branch with"
       echo "  forge-parallel.sh integrate $PLAN --approved" ;;
    5) echo "Nothing was merged or changed. The integration branch is exactly as it was."
       echo "Act on the findings with a follow-up task (the reviewer's report is the brief), or"
       echo "'forge-parallel.sh retry $PLAN <task-id>' for a task that is not MERGED; then review again." ;;
    8) echo "Nothing was judged and nothing was changed. Fix the cause, then run again:"
       echo "  forge-parallel.sh review $PLAN" ;;
  esac
  # --qa-threshold is a plan option: it stays in $PLAN/qa_threshold and gates the plan's later
  # task reviews too, not only this one (#226).
  case "$thr_given" in
    ''|default) ;;
    *) echo
       echo "Note: --qa-threshold $thr_given was saved in $PLAN/qa_threshold, so it now also applies to this"
       echo "plan's next task reviews (run, retry), not only to this review. To go back to the default ($FORGE_QA_THRESHOLD_DEFAULT):"
       echo "  forge control set $PLAN qa-threshold default   (or pass --qa-threshold default to the next run)" ;;
  esac
  return "$rc"
}
