#!/usr/bin/env bash
# The retry of a CONFLICT task (#271). Sourced by forge-parallel.sh with the other forge-lib-*.sh files.
#
# A CONFLICT task passed review and only failed to merge: the integration branch moved under it. Its retry
# does not implement or review the task again. It merges the current integration head into the task's
# reviewed commit, in the task's worktree:
#   - clean: the task is PASS on that merge commit and merges with no model dispatched. When the
#     repository has .forge/verify-subset, the tests the change affects run first; red is a FAIL sent
#     back with their output, as --pre-review-tests does;
#   - conflicted: the implementer resolves the conflicted files (resolve mode), forge commits the merge,
#     and the reviewer judges the resolution alone: the reviewed diff, the integration commits that touched
#     the conflicted files, and the combined diff of the merge.
# Either way the task's base becomes that integration head, so a later attempt and `accept` see the task's
# change on top of the branch it merges into. A resolve that leaves conflict markers or never reaches a
# verdict puts the worktree back at the reviewed commit and leaves the task CONFLICT, to be retried again.
#
# Files, in tasks/<id>/: remerge (the marker: the reviewed commit the retry starts from) and remerge.d/
# (this re-merge's conflict.files, commits.txt, the dispatches' inputs and outputs, and its review).

# 0 when a CONFLICT task can take the re-merge path: its last judged attempt passed review (an `accept`
# of a FAIL that conflicted recorded nothing, so it is not taken for a pass), its reviewed commit is still
# what its branch and worktree hold, and it is not a member of a review=group group (whose conflict is its
# group's).
remerge_eligible() { # remerge_eligible <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" reviewed wt gid="" grev="" rhome; rhome="$(repos_task_home "$1" "$2")"
  [ "$(task_status "$PLAN" "$id")" = CONFLICT ] || return 1
  [ "$(awk -F'\t' 'NF >= 3 { s = $3 } END { print s }' "$tdir/attempts.tsv" 2>/dev/null)" = PASS ] || return 1
  reviewed="$(cat "$tdir/reviewed.commit" 2>/dev/null)"
  [ -n "$reviewed" ] && [ -s "$tdir/base_ref" ] && [ -s "$tdir/source.fingerprint" ] || return 1
  [ -s "$rhome/wt_root" ] && [ -s "$PLAN/run_id" ] && [ -s "$rhome/repo" ] || return 1
  if [ -f "$PLAN/groups.tsv" ]; then
    IFS=$'\t' read -r gid grev _ < <(forge_groups_py of "$PLAN" "$id" 2>/dev/null) || true
    [ -z "$gid" ] || [ "$grev" != group ] || return 1
  fi
  wt="$(cat "$rhome/wt_root")/$id"
  [ -e "$wt/.git" ] || return 1
  [ "$(git -C "$wt" rev-parse HEAD 2>/dev/null)" = "$reviewed" ] || return 1
  [ "$(git -C "$(cat "$rhome/repo")" rev-parse "forge/$(cat "$PLAN/run_id")/$id" 2>/dev/null)" = "$reviewed" ] || return 1
  [ "$(forge_fingerprint "$wt")" = "$(cat "$tdir/source.fingerprint")" ]
}

# Arms the re-merge: the next entry of the task (do_task) re-bases instead of running an attempt. A --dwarf
# names the implementer that resolves a conflict, written the way any retry --dwarf writes it.
prepare_remerge() { # prepare_remerge <plan> <id> [new-dwarf]
  local PLAN="$1" id="$2" newdwarf="${3:-}" tdir="$1/tasks/$2" cur
  cur="$(field "$PLAN/tasks.tsv" "$id" dwarf)"
  if [ -n "$newdwarf" ] && [ "$newdwarf" != "$cur" ]; then
    write_escalation "$PLAN" "$id" "$cur" "$newdwarf" retry || return 1
  fi
  cp "$tdir/reviewed.commit" "$tdir/remerge" || return 1
  rm -f "$tdir/noretry" "$tdir/decision.md" "$tdir/decision.from"
  note "$id: passed review and conflicted on merge — re-basing its reviewed commit on the integration branch (the implementer runs only if that conflicts, and only its resolution is reviewed)"
}

# A file's text in a fence longer than any run of backticks inside it, cut to <bytes> bytes.
remerge_fenced() { # remerge_fenced <file> <bytes> [lang]
  python3 - "$1" "$2" "${3:-}" <<'PY'
import re, sys
data = open(sys.argv[1], 'rb').read()
limit = int(sys.argv[2])
text = data[:limit].decode('utf-8', errors='replace')
fence = '`' * max([3] + [len(m) + 1 for m in re.findall(r'`+', text)])
print(fence + sys.argv[3])
print(text, end='' if text.endswith('\n') or not text else '\n')
if len(data) > limit:
    print('[... cut at %d of %d bytes]' % (limit, len(data)))
print(fence)
PY
}

# The worktree back at the reviewed commit, the task CONFLICT again: what every re-merge that does not
# reach a verdict leaves. Its retry is the same re-merge again.
remerge_undo() { # remerge_undo <wt> <tdir> <reviewed> <why>
  local wt="$1" tdir="$2" reviewed="$3"
  git -C "$wt" merge --abort >/dev/null 2>&1 || true
  git -C "$wt" reset -q --hard "$reviewed" >/dev/null 2>&1
  git -C "$wt" clean -fdq -e .forge >/dev/null 2>&1
  echo CONFLICT > "$tdir/status"
  note "$4"
}

# The task's reviewed state moved to the merge commit <new> over the integration head <head>, then its status.
remerge_settle() { # remerge_settle <wt> <tdir> <head> <new> <status>
  local wt="$1" tdir="$2" head="$3" new="$4"
  printf '%s\n' "$head" > "$tdir/base_ref" || return 1
  git -C "$wt" diff --binary "$head" "$new" -- . ':(exclude).forge' > "$tdir/committed.diff" || return 1
  printf '%s\n' "$new" > "$tdir/reviewed.commit" || return 1
  forge_fingerprint "$wt" > "$tdir/source.fingerprint.tmp" && mv "$tdir/source.fingerprint.tmp" "$tdir/source.fingerprint" || return 1
  echo "$5" > "$tdir/status"
}

# Runs the armed re-merge. 0 when the task is PASS (its caller merges it, as after any attempt), 1 otherwise.
remerge_task() ( # remerge_task <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" REPO wt int_wt reviewed old_base head new rc f
  local rd="$1/tasks/$2/remerge.d" yd="" yq="" dw qa thr verdict review left="" files=() rname rhome
  rname="$(repos_of_task "$PLAN" "$id")"; rhome="$(repos_home "$PLAN" "$rname")"
  REPO="$(cat "$rhome/repo")"
  wt="$(cat "$rhome/wt_root")/$id"; int_wt="$(cat "$rhome/wt_root")/_integration"
  reviewed="$(cat "$tdir/remerge")"; old_base="$(cat "$tdir/base_ref")"
  rm -f "$tdir/remerge"
  echo RUNNING > "$tdir/status"
  if [ "$(git -C "$wt" rev-parse HEAD 2>/dev/null)" != "$reviewed" ] \
      || [ "$(forge_fingerprint "$wt")" != "$(cat "$tdir/source.fingerprint" 2>/dev/null)" ]; then
    echo CONFLICT > "$tdir/status"
    note "$id: its worktree changed since it was reviewed, so its reviewed commit cannot be re-based; retry it again for a full attempt"
    return 1
  fi
  head="$(git -C "$int_wt" rev-parse HEAD 2>/dev/null)" || { echo CONFLICT > "$tdir/status"; note "$id: the integration branch cannot be read"; return 1; }
  for f in "$rd"/review-*; do forge_drop_snapshot "$f"; done
  rm -rf "$rd"; mkdir -p "$rd" || { echo CONFLICT > "$tdir/status"; return 1; }
  git -C "$wt" diff --binary "$old_base" "$reviewed" -- . ':(exclude).forge' > "$rd/reviewed.diff"
  if forge_git -C "$wt" -c user.name=forge -c user.email=forge@local merge --no-ff --no-edit \
       -m "forge($id): re-base on the integration branch at ${head:0:12}" "$head" > "$rd/merge.out" 2>&1; then
    new="$(git -C "$wt" rev-parse HEAD)"
    note "$id: its reviewed commit re-based cleanly on the integration branch — no model dispatched"
    if [ -s "$REPO/.forge/verify-subset" ]; then
      review="$rd/review-$$"
      if forge_review_snapshot "$wt" "$head" "$new" "$review" && repos_links_beside "$PLAN" "$rname" "$review" &&
         ! forge_pre_review "$review" "$rd" "$REPO" "$PLAN"; then
        forge_drop_snapshot "$review"
        cp "$rd/prereview.md" "$tdir/prereview.md"; : > "$tdir/prereview.failed"; rm -f "$tdir/qa.last"
        remerge_settle "$wt" "$tdir" "$head" "$new" FAIL || { echo ERROR > "$tdir/status"; return 1; }
        note "$id: after the re-base, the tests its change affects fail — sent back to the implementer (see $tdir/prereview.md)"
        return 1
      fi
      forge_drop_snapshot "$review"
    fi
    remerge_settle "$wt" "$tdir" "$head" "$new" PASS || { echo ERROR > "$tdir/status"; return 1; }
    return 0
  fi

  # Conflicted: what collided, and the integration commits that touched it since the task's base.
  git -C "$wt" diff --name-only --diff-filter=U > "$rd/conflict.files" 2>/dev/null
  if [ ! -s "$rd/conflict.files" ]; then
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: the re-base onto the integration branch failed (see $rd/merge.out); it stays CONFLICT"
    return 1
  fi
  while IFS= read -r f; do [ -z "$f" ] || files+=("$f"); done < "$rd/conflict.files"
  cp "$rd/conflict.files" "$tdir/conflict.files"
  git -C "$wt" log --format='%h %s' "$old_base..$head" -- "${files[@]}" > "$rd/commits.txt" 2>/dev/null
  git -C "$wt" log -p --format='commit %h %s' "$old_base..$head" -- "${files[@]}" > "$rd/commits.diff" 2>/dev/null
  note "$id: re-basing on the integration branch conflicts in ${files[*]} — dispatching its implementer to resolve them"
  [ -f "$PLAN/yolo_dwarf" ] && yd="--yolo"
  [ -f "$PLAN/yolo_qa" ] && yq="--yolo"
  dw="$(field "$PLAN/tasks.tsv" "$id" dwarf)"; qa="$(field "$PLAN/tasks.tsv" "$id" qa)"
  {
    echo "# Resolve a merge conflict"
    echo
    echo "This task's change already passed review, but the integration branch moved since, and merging"
    echo "the task onto it conflicts. A merge of the current integration head into this worktree is in"
    echo "progress, with conflict markers in:"
    sed 's/^/  - /' "$rd/conflict.files"
    echo
    echo "Your change passed review; integration moved; make both hold. Keep the behaviour the task's"
    echo "reviewed change adds and keep what the integration commits below changed. Do not change the"
    echo "passed behaviour and do not add new work. Edit other files only where the conflicted ones cannot"
    echo "be resolved without it. Remove every conflict marker. Do not commit and do not abort the merge:"
    echo "forge commits it."
    echo
    echo "## The task's requirements"
    echo
    cat "$tdir/prompt.md" 2>/dev/null
    echo
    echo "## Integration commits that touched the conflicted files"
    echo
    remerge_fenced "$rd/commits.diff" 65536 diff
    echo
    echo "## The task's reviewed change"
    echo
    remerge_fenced "$rd/reviewed.diff" 131072 diff
  } > "$rd/dwarf.input"
  /bin/bash "$DISPATCH" dwarf "$dw" --repo "$wt" --run-dir "$rd" --ripwire-query-file "$tdir/prompt.md" \
      --prompt-file "$rd/dwarf.input" ${yd:+"$yd"} --output "${FORGE_OUTPUT:-summary}" > "$rd/dwarf.out" 2>&1
  rc=$?
  if [ "$rc" != 0 ]; then
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: the implementer's resolve dispatch failed (exit $rc, see $rd/dwarf.out); it stays CONFLICT"
    return 1
  fi
  for f in "${files[@]}"; do
    if [ -f "$wt/$f" ] && grep -qE '^(<<<<<<<|>>>>>>>)( |$)' "$wt/$f"; then left="${left:+$left }$f"; fi
  done
  if [ -n "$left" ]; then
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: the resolve left conflict markers in $left; it stays CONFLICT"
    return 1
  fi
  if git -C "$wt" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
    { git -C "$wt" add -A -- . ':(exclude).forge' &&
      forge_git -C "$wt" -c user.name=forge -c user.email=forge@local commit -q --no-edit; } > "$rd/commit.out" 2>&1
  fi
  new="$(git -C "$wt" rev-parse HEAD)"
  if [ -n "$(git -C "$wt" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ] || [ "$new" = "$reviewed" ] \
      || ! git -C "$wt" merge-base --is-ancestor "$head" "$new" || ! git -C "$wt" merge-base --is-ancestor "$reviewed" "$new"; then
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: the resolve did not leave a merge of the reviewed commit and the integration head (see $rd/commit.out); it stays CONFLICT"
    return 1
  fi
  # The resolution: the combined diff of the merge, the lines that match neither side.
  git -C "$wt" diff-tree -p --cc --format= "$new" -- . ':(exclude).forge' > "$rd/resolution.diff" 2>/dev/null

  review="$rd/review-$$"
  if ! forge_review_snapshot "$wt" "$head" "$new" "$review"; then
    forge_drop_snapshot "$review"
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: could not make the review copy of the resolution; it stays CONFLICT"
    return 1
  fi
  # The reviewer can run the tests on the merged result, as in a task's own review.
  forge_review_deps "$wt" "$review" "$rd/review.deps"
  forge_review_submodules "$wt" "$review" "$rd/review.deps"
  repos_links_beside "$PLAN" "$rname" "$review"
  thr="$(qa_threshold_for "$PLAN" "$id")"
  {
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part head --kind task
    echo
    echo "This is a review of a merge resolution, not of the whole task. The task's change below already"
    echo "passed review. The integration branch moved since, merging it there conflicted, and the"
    echo "implementer resolved the conflicts. Judge only the resolution: that the merged result keeps the"
    echo "reviewed behaviour and the behaviour of the integration commits, that neither side was dropped,"
    echo "and that nothing else was added. Your working directory holds the merged result as its last"
    echo "commit over the integration head. Do not report findings in the reviewed change itself."
    echo
    echo "## The task's requirements"
    echo
    cat "$tdir/prompt.md" 2>/dev/null
    echo
    echo "## The conflicted files"
    echo
    sed 's/^/  - /' "$rd/conflict.files"
    echo
    echo "## The task's reviewed change (already passed)"
    echo
    remerge_fenced "$rd/reviewed.diff" 131072 diff
    echo
    echo "## Integration commits that touched the conflicted files"
    echo
    remerge_fenced "$rd/commits.diff" 65536 diff
    echo
    cat "$rd/review.deps" 2>/dev/null
    echo
    python3 "$SKILL_DIR/scripts/forge-contract.py" qa --part tail --kind task --threshold "$thr"
    echo
    echo "## The resolution (the merge's combined diff: the lines that match neither side)"
    echo
    remerge_fenced "$rd/resolution.diff" 131072 diff
  } > "$rd/qa.input"
  /bin/bash "$DISPATCH" qa "$qa" --repo "$review" --run-dir "$rd" --review-base "$(cat "$rd/review.base")" \
      --ripwire-query-file "$tdir/prompt.md" --prompt-file "$rd/qa.input" ${yq:+"$yq"} --output "${FORGE_OUTPUT:-summary}" \
      > "$rd/qa.out" 2>&1
  rc=$?
  forge_drop_snapshot "$review"
  verdict="$(forge_verdict "$rd/qa.last" 2>/dev/null)"
  if [ "$rc" != 0 ] || { [ "$verdict" != PASS ] && [ "$verdict" != FAIL ]; }; then
    remerge_undo "$wt" "$tdir" "$reviewed" "$id: the review of its resolution reached no verdict (exit $rc, see $rd/qa.out); it stays CONFLICT"
    return 1
  fi
  echo "$verdict" > "$rd/status"
  qa_gate "$PLAN" "$id" "$rd" "$verdict" "$thr"
  verdict="$(cat "$rd/status")"
  if [ "$verdict" = PASS ]; then
    [ ! -s "$rd/known_issues.md" ] || cp "$rd/known_issues.md" "$tdir/known_issues.md"
    remerge_settle "$wt" "$tdir" "$head" "$new" PASS || { echo ERROR > "$tdir/status"; return 1; }
    note "$id: its conflict resolution passed review"
    return 0
  fi
  # Rejected: the next attempt fixes the findings on the merged work, over the integration head.
  cp "$rd/qa.last" "$tdir/qa.last"
  remerge_settle "$wt" "$tdir" "$head" "$new" FAIL || { echo ERROR > "$tdir/status"; return 1; }
  note "$id: the review of its conflict resolution failed — a retry fixes its findings on the merged work (see $rd/qa.last)"
  return 1
)

# --- overtaken by another task (#149) -------------------------------------------
# A review can ask only for changes in files of other tasks, and those tasks, at work at the same time, have made them by
# the time it ends. Its verdict is about a state that is gone. A person who was asked then had to find out that the work
# was there. So the integration head is merged into the task's reviewed commit, as for a CONFLICT task, and the same work is
# reviewed once more on top of it, with that review's findings to check: no implementer runs.
#
# 0 when the task is ready for that review: `resume` is `qa`, the status INVALIDATED, since the verdict counts for nothing.
# 1, with everything as it was, when a blocking finding names no file that has changed since, or when what came in does
# not merge with the task's work (overtaken.why says so, for decision.md).
overtaken_task() { # overtaken_task <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" wt head reviewed new files gid="" grev="" rhome; rhome="$(repos_task_home "$1" "$2")"
  rm -f "$tdir/overtaken.why"
  [ "$(outside_report "$PLAN" "$id")" = overtaken ] || return 1
  if [ -f "$PLAN/groups.tsv" ]; then     # a member of a review=group group has no review of its own to make again
    IFS=$'\t' read -r gid grev _ < <(forge_groups_py of "$PLAN" "$id" 2>/dev/null) || true
    [ -z "$gid" ] || [ "$grev" != group ] || return 1
  fi
  wt="$(cat "$rhome/wt_root")/$id"
  reviewed_state_matches "$tdir" "$wt" || return 1
  reviewed="$(cat "$tdir/reviewed.commit")"
  head="$(git -C "$(cat "$rhome/wt_root")/_integration" rev-parse HEAD 2>/dev/null)" || return 1
  if ! forge_git -C "$wt" -c user.name=forge -c user.email=forge@local merge --no-ff --no-edit \
       -m "forge($id): re-base on the integration branch at ${head:0:12}" "$head" > "$tdir/overtaken.out" 2>&1; then
    files="$(git -C "$wt" diff --name-only --diff-filter=U 2>/dev/null | tr '\n' ' ' | sed 's/ $//; s/ /, /g')"
    printf 'it does not merge with this task\047s work%s\n' "${files:+, which changes $files too}" > "$tdir/overtaken.why"
    git -C "$wt" merge --abort >/dev/null 2>&1 || true
    git -C "$wt" reset -q --hard "$reviewed" >/dev/null 2>&1
    return 1
  fi
  new="$(git -C "$wt" rev-parse HEAD)"
  if git -C "$wt" diff --quiet "$head" "$new" -- . ':(exclude).forge'; then     # nothing of the task's own is left to review
    git -C "$wt" reset -q --hard "$reviewed" >/dev/null 2>&1
    return 1
  fi
  # No commit goes with them: what lies between that review and this one is the other tasks' work, which is not to review.
  {
    printf 'forge: each blocking finding below asks for a change in a file of another task. After the copy that was reviewed was made, these changed:\n\n'
    python3 "$SKILL_DIR/scripts/forge_outside.py" --came-in "$PLAN" "$id" | sed 's/^/  - /'
    if grep -q '^taken ' "$tdir/review.fixes" 2>/dev/null; then
      printf '\nThe findings marked [FIXED] were fixed by that reviewer: its changes are part of the task diff below.\n'
      forge_repair_unread_line "$tdir"
    fi
  } | review_once_more "$tdir" overtaken \
    && remerge_settle "$wt" "$tdir" "$head" "$new" INVALIDATED && cp "$tdir/committed.diff" "$tdir/changes.diff" \
    || { echo ERROR > "$tdir/status"; return 1; }
  note "$id: its review asks only for changes in files of other tasks, and they have changed since ($(
    python3 "$SKILL_DIR/scripts/forge_outside.py" --came-in "$PLAN" "$id" | tr '\n' ';' | sed 's/;$//; s/;/; /g')) — reviewing the same work again with that in it"
}

# Prevention (#271): the drift files another task of the run declares, one `  - <file>: declared by <task>`
# line each. Told to the reviewer, and noted, so a likely merge conflict is named before the merge.
drift_owners() { # drift_owners <plan> <id> <drift.txt>
  local others=" " id
  [ -s "$3" ] || return 0
  if repos_several "$1"; then      # a file of that name in another repository is another file
    for id in $(all_ids "$1/tasks.tsv"); do [ "$(repos_of_task "$1" "$id")" = "$(repos_of_task "$1" "$2")" ] || others="$others$id "; done
  fi
  awk -F'\t' -v self="$2" -v others="$others" 'NR == FNR { if (NF) d[$0] = 1; next }
    !/^#/ && NF && $1 != self && !index(others, " " $1 " ") { n = split($4, fs, ",")
      for (f in d) for (i = 1; i <= n; i++) { p = fs[i]; sub(/\/+$/, "", p)
        if (p == "" || p == "-") continue
        if (p == "." || f == p || index(f, p "/") == 1) { print "  - " f ": declared by " $1; break } } }' \
    "$3" "$1/tasks.tsv" 2>/dev/null | sort -u
}
