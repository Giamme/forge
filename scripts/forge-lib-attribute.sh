#!/usr/bin/env bash
# Integration attribution for forge-parallel.sh (#45). Sourced; functions only.
#
# When a run's combined verification fails, every task passed its own review and the merge as a
# whole is broken. This searches the merge order for a BREAKING MERGE: a merge k whose prefix
# k-1 verified PASS and whose prefix k verified FAIL, both actually verified. Prefix 0 is the
# integration base, prefix n the tip. Verification is an arbitrary command, so failure need not
# be monotonic over the merges (1 breaks it, 2 fixes it, 3 breaks it again): a binary search finds
# *a* verified pass->fail boundary, not the earliest failing merge, and nothing here says "first".
#
#   forge-parallel.sh attribute <plan> [--repo NAME] [--force]
#   forge-parallel.sh run <plan> --attribute        (the same search after a failed verification)
#
# In a run of several repositories the search is in one of them, the one whose checks failed: in its merges, with its own checks, beside
# what the run has of the others (ATTR_HOME and ATTR_RESULTS are what forge_repos.py calls its home and its results).
#
# Every step verifies a prefix in a scratch worktree with the verification the run used (its
# verification.lanes.d/, or its verification.command), never today's config and never discovery.
# Nothing is merged, reverted or accepted; no task status changes.
#
# State of one search, in files under $PLAN/attribute/ (the flag file is $PLAN/attribute_on):
#   merges.tsv   k, commit, task id        steps.tsv   prefix, commit, status, seconds, source
# Each verified step writes into $PLAN/attribute/<prefix>-<short sha>/.
#
# The gate (`attribution`, #45): before the binary search, a decision model ranks the merged tasks
# by how likely each broke the failing verification. In `on`, the top suspect's boundary is probed
# first (prefix k-1, then prefix k): a pass->fail pair names it, anything else narrows the bounds
# of the search. In `shadow` only the ranking is recorded. $PLAN/attribute/gate.json holds what
# attribution.json reports as `gate`.

# The prefix's commit: the base, or the k-th first-parent merge commit. The last merge commit is
# the tip unless something follows it (a `forge: combine` commit, a hand commit); the run's
# failure belongs to the tip, so it only stands for prefix n when the two are the same commit.
attribute_commit() { # attribute_commit <k>
  if [ "$1" = 0 ]; then printf '%s\n' "$ATTR_BASE"
  elif [ "$1" -gt "$ATTR_N" ]; then printf '%s\n' "$ATTR_TIP"     # prefix n+1: commits follow the last merge
  else awk -F'\t' -v k="$1" '$1 == k { print $2; exit }' "$ATTR_DIR/merges.tsv"
  fi
}

# The scratch worktree is this search's own: a path no task owns and nothing else uses. A task id
# may be any name, so `_attribute` can be a task's worktree; that one is never touched. A detached
# worktree at the path is a leftover of an earlier search and is reused.
attribute_scratch_pick() { # attribute_scratch_pick <wt_root>
  local root="$1" name="_attribute" i=0
  while :; do
    if ! { [ -s "$ATTR_PLAN/tasks.tsv" ] && has_id "$ATTR_PLAN/tasks.tsv" "$name"; } \
       && { [ ! -e "$root/$name" ] || { [ -e "$root/$name/.git" ] && ! git -C "$root/$name" symbolic-ref -q HEAD >/dev/null 2>&1; }; }; then
      break
    fi
    i=$((i + 1)); name="_attribute-$i"
  done
  ATTR_SCRATCH="$root/$name"
  ATTR_SCRATCH_OWNED=1
  forge_worktree_forget "$ATTR_REPO" "$ATTR_SCRATCH"
}

attribute_scratch_remove() {
  [ "${ATTR_SCRATCH_OWNED:-0}" = 1 ] && [ -n "${ATTR_SCRATCH:-}" ] || return 0
  if forge_worktree_remove "$ATTR_REPO" --force "$ATTR_SCRATCH" >/dev/null 2>&1; then
    forge_worktree_event removed "$ATTR_PLAN" "$ATTR_REPO" "$ATTR_SCRATCH" - attribute
  fi
  rm -rf "$ATTR_SCRATCH"
  forge_worktree_forget "$ATTR_REPO" "$ATTR_SCRATCH"
  return 0
}

attribute_record() { # attribute_record <prefix> <commit> <status> <seconds> <source>
  printf '%s\t%s\t%s\t%s\t%s\n' "$1" "$2" "$3" "$4" "$5" >> "$ATTR_DIR/steps.tsv"
}

# Verify prefix k once. The result is cached: a second call answers from steps.tsv. Sets
# ATTR_STATUS (PASS, FAIL, UNVERIFIED, INTERRUPTED or SETUP_FAILED) and, when it is not a
# verified result, ATTR_REASON. Returns 0 verified, 1 inconclusive, 2 the step could not run.
attribute_verify() { # attribute_verify <k>
  local k="$1" commit dir t0 rc=0 status setup_cmd
  ATTR_REASON=""
  status="$(awk -F'\t' -v k="$k" '$1 == k && ($3 == "PASS" || $3 == "FAIL") { print $3; exit }' "$ATTR_DIR/steps.tsv" 2>/dev/null)"
  if [ -n "$status" ]; then ATTR_STATUS="$status"; return 0; fi
  commit="$(attribute_commit "$k")"
  dir="$ATTR_DIR/$k-${commit:0:12}"
  rm -rf "$dir"; mkdir -p "$dir" || { ATTR_REASON="could not create $dir"; return 2; }
  attribute_scratch_remove
  if ! forge_worktree_add "$ATTR_REPO" "$ATTR_SCRATCH" --detach "$commit" > "$dir/worktree.out" 2>&1; then
    ATTR_REASON="could not create the scratch worktree for prefix $k: $(forge_worktree_why < "$dir/worktree.out")"
    return 2
  fi
  forge_worktree_event created "$ATTR_PLAN" "$ATTR_REPO" "$ATTR_SCRATCH" - attribute
  note "attribute: verifying prefix $k of $ATTR_N (${commit:0:12})"
  populate_submodules "$ATTR_REPO" "$ATTR_SCRATCH" "$dir" "prefix $k"
  setup_cmd="$(worktree_setup_command "$ATTR_HOME" "$ATTR_REPO")"
  if [ -n "$setup_cmd" ]; then
    # Stoppable like the verification: a stop reaches the setup command's whole group.
    ( FORGE_RUN_STOPPABLE=1 FORGE_VERIFY_STOP=0 FORGE_VERIFY_GROUP="" FORGE_VERIFY_TIMER="" FORGE_VERIFY_KEEPS=1
      trap verify_signal HUP TERM INT
      verify_exec "$ATTR_SCRATCH" "$setup_cmd" "$dir/setup.out" ) <&0 &
    ATTR_CHILD=$!
    [ "$ATTR_STOP" = 1 ] && kill -TERM "$ATTR_CHILD" 2>/dev/null
    run_wait "$ATTR_CHILD"; rc=$run_rc
    ATTR_CHILD=""
    if [ "$rc" = 130 ] || [ "$ATTR_STOP" = 1 ]; then
      ATTR_STATUS=INTERRUPTED; ATTR_REASON="interrupted during the worktree setup of prefix $k"
      attribute_record "$k" "$commit" SETUP_INTERRUPTED 0 search
      attribute_scratch_remove
      return 1
    elif [ "$rc" != 0 ]; then
      attribute_record "$k" "$commit" SETUP_FAILED 0 search
      ATTR_STATUS=SETUP_FAILED
      ATTR_REASON="the worktree setup failed at prefix $k (see $dir/setup.out)"
      attribute_scratch_remove
      return 1
    fi
    # The scratch checkout's own setup record, so verification's stale-setup check sees it fresh.
    python3 "$SKILL_DIR/scripts/forge-setup-stale.py" record-commit "$ATTR_SCRATCH" 2>/dev/null || true
  fi
  t0="$(date +%s)"
  # In the background, as `run` does: a stop reaches this shell, which passes it on, and the
  # verification stops its command's whole group.
  ( FORGE_RUN_STOPPABLE=1; verify_result_body "$ATTR_HOME" "$ATTR_SCRATCH" "$dir" "$ATTR_SOURCE" ) <&0 &
  ATTR_CHILD=$!
  [ "$ATTR_STOP" = 1 ] && kill -TERM "$ATTR_CHILD" 2>/dev/null
  run_wait "$ATTR_CHILD"; rc=$run_rc
  ATTR_CHILD=""
  status="$(cat "$dir/verification.status" 2>/dev/null)"
  if [ "$rc" = 130 ] || [ "$ATTR_STOP" = 1 ] || [ "$status" = INTERRUPTED ]; then
    ATTR_STATUS=INTERRUPTED; ATTR_REASON="interrupted while verifying prefix $k"
  else
    case "$status" in
      PASS|FAIL) ATTR_STATUS="$status" ;;
      *) ATTR_STATUS=UNVERIFIED; ATTR_REASON="prefix $k could not be verified (see $dir)" ;;
    esac
  fi
  attribute_record "$k" "$commit" "$ATTR_STATUS" "$(( $(date +%s) - t0 ))" search
  attribute_scratch_remove
  case "$ATTR_STATUS" in PASS|FAIL) return 0 ;; esac
  return 1
}

# Prefix lo is known PASS and prefix hi known FAIL: halve the interval until hi = lo + 1. Merge
# hi is then a breaking merge (ATTR_LO, ATTR_HI). Returns as attribute_verify does.
attribute_bisect() { # attribute_bisect <lo> <hi>
  local lo="$1" hi="$2" mid rc
  while [ $((hi - lo)) -gt 1 ]; do
    mid=$(( (lo + hi) / 2 ))
    attribute_verify "$mid"; rc=$?
    [ "$rc" = 0 ] || return "$rc"
    if [ "$ATTR_STATUS" = PASS ]; then lo="$mid"; else hi="$mid"; fi
  done
  ATTR_LO="$lo"; ATTR_HI="$hi"
  return 0
}

# attribution.json (atomically), from merges.tsv and steps.tsv.
attribute_write_json() { # attribute_write_json <culprit prefix or empty> <base_fails 0|1> <inconclusive text>
  python3 - "$ATTR_PLAN" "$ATTR_DIR" "$1" "$2" "$3" "$ATTR_NAME" <<'PY'
import json, os, sys
plan, adir, culprit_k, base_fails, inconclusive, repo = sys.argv[1:7]

def rows(name):
    try:
        with open(os.path.join(adir, name), encoding='utf-8') as fh:
            return [line.rstrip('\n').split('\t') for line in fh if line.strip()]
    except OSError:
        return []

merges = [{'id': r[2], 'commit': r[1]} for r in rows('merges.tsv')]
try:
    with open(os.path.join(adir, 'gate.json'), encoding='utf-8') as fh:
        gate = json.load(fh)
except (OSError, ValueError):
    gate = None
steps = []
for r in rows('steps.tsv'):
    steps.append({'prefix': int(r[0]), 'commit': r[1], 'status': r[2],
                  'seconds': int(r[3]) if r[3] else None, 'source': r[4]})
doc = {
    'culprit': merges[int(culprit_k) - 1]['id'] if culprit_k else None,
    'base_fails': base_fails == '1',
    'inconclusive': inconclusive or None,
    'merges': merges,
    'steps': steps,
    'verification_runs': sum(1 for s in steps if s['source'] == 'search' and not s['status'].startswith('SETUP_')),
    'gate': gate,
}
if repo != '.':
    doc['repo'] = repo      # of a run in several: the merges and the steps are this one's
tmp = os.path.join(plan, '.attribution.json.tmp')
with open(tmp, 'w', encoding='utf-8') as fh:
    json.dump(doc, fh, indent=2)
    fh.write('\n')
os.replace(tmp, os.path.join(plan, 'attribution.json'))
PY
}

# tasks/<culprit>/verification.md: the failing step's log, its last 200 lines, under a header.
attribute_write_log() { # attribute_write_log <prefix k>
  local k="$1" commit id dir log tmp
  commit="$(attribute_commit "$k")"
  id="$(awk -F'\t' -v k="$k" '$1 == k { print $3; exit }' "$ATTR_DIR/merges.tsv")"
  case "$id" in adopt-*) return 0 ;; esac                  # no task dir: the summary names the range
  dir="$ATTR_DIR/$k-${commit:0:12}"
  log="$dir/verification.log"
  [ -f "$log" ] || log="$ATTR_RESULTS/verification.log"    # the tip, known FAIL from the run itself
  mkdir -p "$ATTR_PLAN/tasks/$id" || return 0
  tmp="$ATTR_PLAN/tasks/$id/.verification.md.$$"
  {
    printf '# Verification failed at prefix %s (%s)\n\n' "$k" "$commit"
    printf 'Merge %s is a merge that breaks verification: prefix %s passed and prefix %s failed.\n' "$id" "$((k - 1))" "$k"
    printf 'The last 200 lines of the failing verification log follow.\n\n```\n'
    tail -n 200 "$log" 2>/dev/null
    printf '```\n'
  } > "$tmp" && mv -f "$tmp" "$ATTR_PLAN/tasks/$id/verification.md" || rm -f "$tmp"
  return 0
}

# What the search says and records once it has stopped: attribution.json, the culprit's log, the
# dataset event and the summary line.
attribute_conclude() { # attribute_conclude <culprit prefix or empty> <base_fails 0|1> <inconclusive text>
  local runs
  attribute_write_json "$1" "$2" "$3" || return 1
  [ -z "$1" ] || attribute_write_log "$1"
  forge_dataset_event attribution --dir "$ATTR_PLAN" --file attribution="$ATTR_PLAN/attribution.json"
  local of; of="$(repos_label "$ATTR_NAME")"
  runs="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["verification_runs"])' "$ATTR_PLAN/attribution.json" 2>/dev/null)"
  if [ -n "$1" ]; then
    printf 'integration failure: %smerge %s breaks verification (prefix %s passes, %s fails; %s verification runs)%s\n' "$of" \
      "$(awk -F'\t' -v k="$1" '$1 == k { print $3; exit }' "$ATTR_DIR/merges.tsv")" "$(( $1 - 1 ))" "$1" "$runs" \
      "$([ "$ATTR_GATE_OUTCOME" = confirmed ] && printf " (the decision model's first guess)")"
  elif [ "$2" = 1 ]; then
    printf 'integration failure: %sthe base already fails verification%s (%s runs)\n' "$of" \
      "$([ -z "$of" ] || echo " beside what this run did in the other repositories, so no merge in this one is the cause")" "$runs"
  else
    printf 'integration failure: %sattribution inconclusive — %s (%s runs)\n' "$of" "$3" "$runs"
  fi
}

# Everything the search needs, checked before anything runs. Each refusal is exit 2.
attribute_evidence() { # attribute_evidence <plan> <force> <home> <results> <name>
  local plan="$1" force="$2" home="$3" results="$4" repo run_id
  [ -s "$home/wt_root" ] && [ -s "$home/repo" ] || die "this plan has never been run: there is nothing to attribute"
  repo="$(cat "$home/repo")"; run_id="$(cat "$plan/run_id" 2>/dev/null)"
  if [ "$force" != 1 ]; then
    local vstatus
    vstatus="$(cat "$results/verification.status" 2>/dev/null)"
    if [ "$vstatus" = STALE ]; then
      die "the failed verification was not of the accepted integration commit (verification.status is 'STALE'): it says nothing about the tip; --force verifies the tip itself"
    fi
    [ "$vstatus" = FAIL ] \
      || die "$(repos_label "$5")the run's verification did not fail (verification.status is '$vstatus'): nothing to attribute; --force verifies the tip itself"
    [ -s "$results/verification.commit" ] && [ -s "$home/accepted.integration" ] \
      && [ "$(cat "$results/verification.commit")" = "$(cat "$home/accepted.integration")" ] \
      || die "the failed verification was not of the accepted integration commit: it says nothing about the tip; --force verifies the tip itself"
  fi
  [ -s "$home/integration.base" ] || die "$home/integration.base is missing: no base to search from"
  git -C "$repo" rev-parse --verify --quiet "$(cat "$home/integration.base")^{commit}" >/dev/null \
    || die "the integration base $(cat "$home/integration.base") is not a commit of $repo"
  git -C "$repo" rev-parse --verify --quiet "forge/$run_id-integration^{commit}" >/dev/null \
    || die "the integration branch forge/$run_id-integration does not exist in $repo"
  if [ "$force" != 1 ] && [ "$(git -C "$repo" rev-parse "forge/$run_id-integration")" != "$(cat "$results/verification.commit")" ]; then
    die "the integration branch moved since the failed verification: it says nothing about the tip; --force verifies the tip itself"
  fi
  return 0
}

# Which of the run's repositories: the one that is named, else the first one whose checks failed.
attribute_repo_of() { # attribute_repo_of <plan> <force> [<name>]
  local name failed=""
  if ! repos_several "$1"; then
    [ -z "${3:-}" ] || die "attribute: --repo is for a run in several repositories, and this one works in $(cat "$1/repo" 2>/dev/null)"
    echo .; return 0
  fi
  for name in $(repos_each "$1"); do
    if [ -n "${3:-}" ]; then [ "$3" != "$name" ] || { echo "$name"; return 0; }; continue; fi
    [ "$(cat "$(repos_results "$1" "$name")/verification.status" 2>/dev/null)" != FAIL ] || { echo "$name"; return 0; }
  done
  [ -n "${3:-}" ] || [ "$2" = 1 ] || die "the checks of no repository of this run failed (verification.status is '$(cat "$1/verification.status" 2>/dev/null)'): nothing to attribute; --repo NAME --force verifies the tip of one itself"
  die "attribute: say in which of the run's repositories with --repo NAME: $(repos_each "$1" | tr '\n' ' ' | sed 's/ $//')"
}

# The log of the failing verification the model reads: the tip's own step when it was verified
# here (--force), else the run's verification.log. May not exist, and the verb then has no opinion.
attribute_tip_log() {
  local c dir
  for c in "$((ATTR_N + 1))" "$ATTR_N"; do
    dir="$ATTR_DIR/$c-$(attribute_short "$c")"
    if [ -f "$dir/verification.log" ]; then printf '%s\n' "$dir/verification.log"; return 0; fi
  done
  printf '%s\n' "$ATTR_RESULTS/verification.log"
}
attribute_short() { local commit; commit="$(attribute_commit "$1")"; printf '%s\n' "${commit:0:12}"; }

# The gate's mode (on or shadow) from the status forge_decide_active cached; empty when unknown.
attribute_gate_mode() {
  printf '%s' "${FORGE_DECIDE_STATUS_JSON:-}" | python3 -c '
import json, sys
try:
    print(json.load(sys.stdin)["gates"]["attribution"]["mode"])
except Exception:
    pass' 2>/dev/null
}

# gate.json (atomically) from ATTR_GATE_*: the mode alone when the verb gave no ranking.
attribute_gate_save() {
  [ -n "$ATTR_GATE_MODE" ] || return 0
  python3 - "$ATTR_DIR/gate.json" "$ATTR_GATE_MODE" "$ATTR_GATE_RANK" "$ATTR_GATE_TRIED" "$ATTR_GATE_OUTCOME" <<'PY'
import json, os, sys
path, mode, rank, tried, outcome = sys.argv[1:6]
gate = {'mode': mode}
if rank:
    ranking = []
    for line in rank.splitlines():
        ident, _, p = line.partition('\t')
        try:
            ranking.append({'id': ident, 'p': float(p)})
        except ValueError:
            continue
    gate.update(ranking=ranking, tried=tried or None, outcome=outcome or None)
tmp = path + '.tmp'
with open(tmp, 'w', encoding='utf-8') as fh:
    json.dump(gate, fh)
os.replace(tmp, path)
PY
  return 0
}

# Ask the decision model who broke the tip. Sets ATTR_GATE_MODE (empty: no gate), ATTR_GATE_RANK
# (`id<TAB>p` lines, highest first) and ATTR_GUESS, the merge number of the top suspect when the
# gate is `on` and the suspect is a merged task (not `none`). A failed verb leaves the mode alone.
attribute_gate_ask() {
  local mode rc=0 top
  ATTR_GATE_MODE="" ATTR_GATE_RANK="" ATTR_GATE_TRIED="" ATTR_GATE_OUTCOME="" ATTR_GUESS=""
  declare -F forge_decide_active >/dev/null || return 0
  declare -F forge_decide_env >/dev/null && repos_decide_env "$ATTR_PLAN" "$ATTR_REPO"
  forge_decide_active attribution || return 0
  mode="$(attribute_gate_mode)"
  case "$mode" in on|shadow) ;; *) return 0 ;; esac
  ATTR_GATE_MODE="$mode"
  # In the background like a verification: a stop reaches the verb and ends the wait.
  ( exec python3 "$SKILL_DIR/scripts/forge-jev.py" attribution \
      --plan "$ATTR_PLAN" --repo "$ATTR_REPO" --log "$(attribute_tip_log)" \
      > "$ATTR_DIR/gate.out" 2>/dev/null ) </dev/null &
  ATTR_CHILD=$!
  [ "$ATTR_STOP" = 1 ] && kill -TERM "$ATTR_CHILD" 2>/dev/null
  run_wait "$ATTR_CHILD"; rc=$run_rc
  ATTR_CHILD=""
  [ "$ATTR_STOP" = 1 ] && return 0
  if [ "$rc" = 0 ]; then ATTR_GATE_RANK="$(cat "$ATTR_DIR/gate.out" 2>/dev/null)"; fi
  attribute_gate_save
  [ "$mode" = on ] && [ -n "$ATTR_GATE_RANK" ] || return 0
  top="${ATTR_GATE_RANK%%$'\t'*}"
  ATTR_GUESS="$(ID="$top" awk -F'\t' '$3 == ENVIRON["ID"] { print $1; exit }' "$ATTR_DIR/merges.tsv")"
  return 0
}

# The search. Runs as a subshell of its caller (`( attribute_search ... )`): it owns its scratch
# worktree, its traps and its globals. Exit 0 when it finished (a culprit or not), 1 when a step
# could not run at all, 2 on a refusal.
attribute_search() { # attribute_search <plan> <force 0|1> [<repository>]
  ATTR_PLAN="$1"; local force="$2" run_id rc=0 line k=0 src kind loc lo=0 hi
  ATTR_NAME="$(attribute_repo_of "$ATTR_PLAN" "$force" "${3:-}")" || exit $?
  ATTR_HOME="$(repos_home "$ATTR_PLAN" "$ATTR_NAME")"; ATTR_RESULTS="$(repos_results "$ATTR_PLAN" "$ATTR_NAME")"
  attribute_evidence "$ATTR_PLAN" "$force" "$ATTR_HOME" "$ATTR_RESULTS" "$ATTR_NAME"
  ATTR_REPO="$(cat "$ATTR_HOME/repo")"; run_id="$(cat "$ATTR_PLAN/run_id")"
  ATTR_DIR="$ATTR_PLAN/attribute"
  ATTR_BASE="$(git -C "$ATTR_REPO" rev-parse "$(cat "$ATTR_HOME/integration.base")^{commit}")"
  ATTR_TIP="$(git -C "$ATTR_REPO" rev-parse "forge/$run_id-integration^{commit}")"
  ATTR_SCRATCH="" ATTR_SCRATCH_OWNED=0
  ATTR_STOP=0 ATTR_CHILD="" ATTR_STATUS="" ATTR_REASON="" ATTR_LO="" ATTR_HI="" ATTR_SOURCE=""
  ATTR_GATE_MODE="" ATTR_GATE_RANK="" ATTR_GATE_TRIED="" ATTR_GATE_OUTCOME="" ATTR_GUESS=""
  trap 'ATTR_STOP=1; [ -n "$ATTR_CHILD" ] && kill -TERM "$ATTR_CHILD" 2>/dev/null' HUP TERM INT
  trap 'attribute_scratch_remove' EXIT
  attribute_scratch_pick "$(cat "$ATTR_HOME/wt_root")"
  rm -rf "$ATTR_DIR" "$ATTR_PLAN/attribution.json"
  mkdir -p "$ATTR_DIR" || die "could not create $ATTR_DIR" 1
  : > "$ATTR_DIR/steps.tsv"

  # The merges, oldest first, as forge-sweep.py merged_since reads the subjects.
  # An adopted range is a step of its own, named for its tip: it can break verification as a merge can.
  git -C "$ATTR_REPO" log --first-parent --reverse --format='%H %s' "$ATTR_BASE..$ATTR_TIP" 2>/dev/null \
    | awk -v tips="$(awk -F'\t' '{ printf "%s ", $3 }' "$ATTR_PLAN/adoptions.tsv" 2>/dev/null)" '
        BEGIN { split(tips, t, " "); for (i in t) adopted[t[i]] = 1 }
        { if ($1 in adopted) { n++; printf "%d\t%s\tadopt-%s\n", n, $1, substr($1, 1, 12) }
          else if (match($0, /^[0-9a-f]+ forge: merge [^ ]+ *$/)) { n++; printf "%d\t%s\t%s\n", n, $1, $4 } }' > "$ATTR_DIR/merges.tsv"
  ATTR_N="$(wc -l < "$ATTR_DIR/merges.tsv" | tr -d ' ')"

  # The run's own predicate. Lanes win: a lanes verification leaves a verification.command that
  # only describes them.
  if verify_lanes_present "$ATTR_RESULTS/verification.lanes.d"; then ATTR_SOURCE="lanes:$ATTR_RESULTS/verification.lanes.d"
  elif [ -s "$ATTR_RESULTS/verification.command" ]; then ATTR_SOURCE="command:$ATTR_RESULTS/verification.command"
  elif [ "$force" = 1 ]; then
    src="$(verify_source_for "$ATTR_HOME" "$ATTR_REPO" "$(repos_int_wt "$ATTR_HOME")")"; kind="${src%%$'\t'*}"; loc="${src#*$'\t'}"
    case "$kind" in
      lanes:*) ATTR_SOURCE="lanes:$loc" ;;
      command:*) ATTR_SOURCE="command:$loc" ;;
    esac
  fi
  if [ -z "$ATTR_SOURCE" ]; then
    if [ "$force" = 1 ]; then attribute_conclude "" 0 "no verification is configured"
    else attribute_conclude "" 0 "the run's verification was not recorded"; fi
    return 0
  fi
  if [ "$ATTR_N" = 0 ]; then
    attribute_conclude "" 0 "the integration branch has no merge after its base"
    return 0
  fi

  # 1. the base
  attribute_verify 0; rc=$?
  [ "$rc" != 2 ] || { note "attribute: $ATTR_REASON"; return 1; }
  if [ "$rc" = 1 ]; then attribute_conclude "" 0 "$ATTR_REASON"; return 0; fi
  if [ "$ATTR_STATUS" = FAIL ]; then attribute_conclude "" 1 ""; return 0; fi
  # 2. the tip: FAIL from the run's own verification when it is the last merge commit itself.
  # With --force the tip is verified here, and when commits follow the last merge it is its own
  # step (prefix n+1): a tip that passes ends the search whatever the last merge does. Prefix n
  # is verified whenever the run's FAIL cannot stand for it, so a boundary is always between two
  # verified merge commits.
  if [ "$force" = 1 ] && [ "$(attribute_commit "$ATTR_N")" != "$ATTR_TIP" ]; then
    attribute_verify "$((ATTR_N + 1))"; rc=$?
    [ "$rc" != 2 ] || { note "attribute: $ATTR_REASON"; return 1; }
    if [ "$rc" = 1 ]; then attribute_conclude "" 0 "$ATTR_REASON"; return 0; fi
    if [ "$ATTR_STATUS" = PASS ]; then attribute_conclude "" 0 "the tip passes"; return 0; fi
  fi
  if [ "$force" = 1 ] || [ "$(attribute_commit "$ATTR_N")" != "$ATTR_TIP" ]; then
    attribute_verify "$ATTR_N"; rc=$?
    [ "$rc" != 2 ] || { note "attribute: $ATTR_REASON"; return 1; }
    if [ "$rc" = 1 ]; then attribute_conclude "" 0 "$ATTR_REASON"; return 0; fi
    if [ "$ATTR_STATUS" = PASS ]; then
      if [ "$(attribute_commit "$ATTR_N")" = "$ATTR_TIP" ]; then attribute_conclude "" 0 "the tip passes"
      else attribute_conclude "" 0 "the last merge passes: the failure comes from a commit after it, not from a merge"; fi
      return 0
    fi
  else
    attribute_record "$ATTR_N" "$ATTR_TIP" FAIL "" run
  fi
  # 3. the boundary between the passing base and the failing tip. In `on` the model's top suspect
  # is probed first: prefix k-1 then prefix k. A pass->fail pair is a breaking merge; otherwise the
  # bounds of the search narrow to the side of the suspect the failure is on.
  hi="$ATTR_N"
  attribute_gate_ask
  if [ "$ATTR_STOP" = 1 ]; then attribute_conclude "" 0 "interrupted while asking the decision model"; return 0; fi
  if [ -n "$ATTR_GUESS" ]; then
    ATTR_GATE_TRIED="$(awk -F'\t' -v k="$ATTR_GUESS" '$1 == k { print $3; exit }' "$ATTR_DIR/merges.tsv")"
    attribute_verify "$((ATTR_GUESS - 1))"; rc=$?
    if [ "$rc" = 0 ] && [ "$ATTR_STATUS" = PASS ]; then
      lo="$((ATTR_GUESS - 1))"
      attribute_verify "$ATTR_GUESS"; rc=$?
      if [ "$rc" = 0 ] && [ "$ATTR_STATUS" = FAIL ]; then
        ATTR_GATE_OUTCOME=confirmed; attribute_gate_save
        attribute_conclude "$ATTR_GUESS" 0 ""
        return 0
      elif [ "$rc" = 0 ]; then lo="$ATTR_GUESS"; ATTR_GATE_OUTCOME=refuted; fi
    elif [ "$rc" = 0 ]; then hi="$((ATTR_GUESS - 1))"; ATTR_GATE_OUTCOME=refuted; fi
    attribute_gate_save
    [ "$rc" != 2 ] || { note "attribute: $ATTR_REASON"; return 1; }
    if [ "$rc" = 1 ]; then attribute_conclude "" 0 "$ATTR_REASON"; return 0; fi
  fi
  attribute_bisect "$lo" "$hi"; rc=$?
  [ "$rc" != 2 ] || { note "attribute: $ATTR_REASON"; return 1; }
  if [ "$rc" = 1 ]; then attribute_conclude "" 0 "$ATTR_REASON"; return 0; fi
  attribute_conclude "$ATTR_HI" 0 ""
  return 0
}

# forge-parallel.sh attribute <plan> [--repo NAME] [--force]
do_attribute() {
  local PLAN="${1:?attribute needs a plan dir}"; shift
  local force=0 job="" rc=0 stopped=0 which=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) force=1; shift ;;
      --repo) [ $# -ge 2 ] || die "attribute: --repo needs the name of one of the run's repositories"; which="$2"; shift 2 ;;
      *) die "attribute: unknown option '$1'" ;;
    esac
  done
  # The plan's frozen decision selection (--gate, --no-gates, budget), as `run` and `retry` restore it:
  # the gate resolves as it did in the run, never from whatever this shell has today.
  [ "${JEV_OPTS:-0}" = 1 ] && [ -d "$PLAN" ] && forge_jev_restore "$PLAN"
  # A job this shell can stop: a TERM here reaches the search, which stops its verification.
  trap 'stopped=1; [ -n "$job" ] && kill -TERM "$job" 2>/dev/null' HUP TERM INT
  repos_links_all "$PLAN"
  ( attribute_search "$PLAN" "$force" "$which" ) <&0 &
  job=$!
  [ "$stopped" = 1 ] && kill -TERM "$job" 2>/dev/null
  run_wait "$job"; rc=$run_rc
  trap - HUP TERM INT
  [ "$stopped" = 1 ] && [ "$rc" -gt 128 ] && rc=130
  return "$rc"
}
