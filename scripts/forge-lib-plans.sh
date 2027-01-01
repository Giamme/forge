#!/usr/bin/env bash
# Plan operations for forge-parallel.sh: `accept`, `combine` and `split`.
#
# Sourced by forge-parallel.sh, which provides die/note/field/all_ids/task_status,
# merge_task, compute_waves, write_results, record_attempt, run_worktree_setup,
# forge_fingerprint and SELF. Functions only; nothing runs at source time.
#
#   accept  <plan> <task> --reason "<why>" --approved      (runs under the plan's lock)
#   split   <plan> <new-plan> --tasks a,b [--dry-run]      (runs under the plan's lock)
#   combine <new-plan> <plan-a> <plan-b>... [--verify CMD] [--dry-run]
#
# Exit codes follow forge-parallel.sh: 0 ok, 2 usage, 3 precondition (nothing was
# changed), 6 integration conflict (anything created was removed again).
#
# `combine` and `split` only ever move git refs and worktrees that forge itself made
# (forge/<run>-integration, forge/<run>/<task>, <wt_root>/...). Nothing they do touches
# the user's branches or working tree.

# --- shared helpers -------------------------------------------------------------
plans_abs() { # absolute path of a directory that may not exist yet
  if [ -d "$1" ]; then (cd "$1" && pwd)
  else python3 -c 'import os, sys; print(os.path.abspath(sys.argv[1]))' "$1"
  fi
}

plans_dir_empty() { # plans_dir_empty <dir>: true when it holds nothing at all
  local f
  for f in "$1"/* "$1"/.[!.]* "$1"/..?*; do
    if [ -e "$f" ] || [ -L "$f" ]; then return 1; fi
  done
  return 0
}

plans_run_id() { basename "$1" | sed 's/^forge-//'; }

# A run is named after its plan's folder, and its branches and worktrees after the run.
plans_name_ok() { # plans_name_ok <run id>
  [ -n "$1" ] && git check-ref-format "refs/heads/forge/$1-integration" >/dev/null 2>&1 &&
    git check-ref-format "refs/heads/forge/$1/x" >/dev/null 2>&1
}

# Refuses (exit 3) a plan folder whose name git cannot use, before the planner is paid for: `run` would
# only find it out once the plan is approved. A plan that has its run id already keeps it.
plans_name_check() { # plans_name_check <plan dir>
  local rid
  [ ! -s "$1/run_id" ] || return 0
  rid="$(plans_run_id "$1")"
  plans_name_ok "$rid" ||
    die "'$rid' (from '$1') cannot be part of a branch name, and a run's branches carry its plan folder's name; use a folder name of plain letters, digits, '-' and '_'" 3
}

# Whether no run has left anything under this name: no branch here, and no worktree in the place for them, which beside this project is
# also that of the projects around it.
plans_name_free() { # plans_name_free <repo> <run id>
  local root; root="$(plans_wt_root_for "$1" "$2")"
  plans_name_no_branch "$1" "$2" && { [ ! -e "$root" ] || plans_dir_empty "$root"; }
}
plans_name_no_branch() { # plans_name_no_branch <repo> <run id>
  [ -z "$(git -C "$1" for-each-ref --count=1 --format=x "refs/heads/forge/$2" "refs/heads/forge/$2-integration" 2>/dev/null)" ]
}
# The same for a plan in several repositories: its branches carry one name in all of them. They are those of the plan, or are named here
# while it has none yet.
plans_name_free_for() { # plans_name_free_for <plan dir> <run id> <repo> [<further repo>...]
  local plan="$1" rid="$2" name home
  plans_name_free "$3" "$rid" || return 1
  shift 3
  for name in "$@"; do plans_name_no_branch "$name" "$rid" || return 1; done
  repos_several "$plan" || return 0
  for name in $(repos_each "$plan"); do
    home="$(repos_home "$plan" "$name")"
    [ "$home" = "$plan" ] || plans_name_no_branch "$(cat "$home/repo")" "$rid" || return 1
  done
}

# The name of a new run: its plan folder's, or <name>-2, <name>-3 and so on where an earlier run has that one. Under the same name it
# would go on from the other one's work, in its worktrees.
plans_new_name() { # plans_new_name <plan dir> <repo> [<further repo>...]
  local plan="$1" name rid n=1; shift
  name="$(plans_run_id "$plan")"; rid="$name"
  until plans_name_free_for "$plan" "$rid" "$@"; do n=$((n + 1)); rid="$name-$n"; done
  printf '%s\n' "$rid"
}

# Gives a plan that has not run yet its name. One that it has already stays, unless another run has taken it since.
plans_name_take() { # plans_name_take <plan dir> <repo>
  local rid; rid="$(cat "$1/run_id" 2>/dev/null)"
  if [ -z "$rid" ] || ! plans_name_free_for "$1" "$rid" "$2"; then
    rid="$(plans_new_name "$1" "$2")"
    printf '%s\n' "$rid" > "$1/run_id"
    [ "$rid" = "$(plans_run_id "$1")" ] || note "an earlier run is named $(plans_run_id "$1"): this one is $rid"
  fi
  repos_share_name "$1"
}

plans_short() { printf '%s' "${1:0:7}"; }

# The folder of a run's worktrees: beside the repository or, where this user cannot make a folder there, in forge's own data folder
# (scripts/forge_worktrees.py has the rule). Never in TMPDIR: isolated worktrees are never pushed, so when that folder went, as it once
# did, the only copy of real work went with it.
plans_wt_root_for() { # plans_wt_root_for <repo path as written in a plan> <run id>
  local own; own="$(python3 -S "$SKILL_DIR/scripts/forge_worktrees.py" own "$1" "$2" 2>/dev/null)"
  if [ -n "$own" ]; then printf '%s' "$own"; else printf '%s/.forge-worktrees/%s' "$(cd "$1/.." && pwd)" "$2"; fi
}

# Refuses (exit 3, nothing touched) unless <new-plan> and its git names are free to use.
plans_target_checks() { # plans_target_checks <repo> <new-plan> <run id> <wt root>
  local repo="$1" new="$2" rid="$3" wtr="$4"
  [ -n "$rid" ] || die "'$new' has no usable name: its run id is the directory name minus a leading 'forge-'" 3
  plans_name_ok "$rid" ||
    die "'$rid' (from '$new') cannot be part of a branch name; use a plan directory name of plain letters, digits, '-' and '_'" 3
  if [ -e "$new" ] || [ -L "$new" ]; then
    [ -d "$new" ] || die "'$new' exists and is not a directory" 3
    plans_dir_empty "$new" || die "'$new' already exists and is not empty; pick a new plan directory" 3
  fi
  if git -C "$repo" show-ref --verify --quiet "refs/heads/forge/$rid-integration"; then
    die "branch forge/$rid-integration already exists; pick a different plan directory name" 3
  fi
  if git -C "$repo" show-ref --verify --quiet "refs/heads/forge/$rid"; then
    die "branch forge/$rid would block the task branches forge/$rid/<task> (git refs are files); pick a different plan directory name" 3
  fi
  if [ -n "$(git -C "$repo" for-each-ref --count=1 --format=x "refs/heads/forge/$rid/" 2>/dev/null)" ]; then
    die "branches forge/$rid/... already exist; pick a different plan directory name" 3
  fi
  if [ -e "$wtr" ]; then
    plans_dir_empty "$wtr" || die "worktree root '$wtr' already exists; pick a different plan directory name" 3
  fi
  return 0
}

# Copies a task's artifact directory, minus review snapshots (review-<attempt>-<pid>/ is a
# full export of the reviewed tree, rebuilt by every review, and nothing reads it back).
plans_copy_taskdir() { # plans_copy_taskdir <src dir> <dst dir>
  local src="$1" dst="$2" f
  mkdir -p "$dst" || return 1
  for f in "$src"/* "$src"/.[!.]*; do
    if [ -e "$f" ] || [ -L "$f" ]; then
      case "$(basename "$f")" in review-*) continue ;; esac
      cp -pR "$f" "$dst/" || return 1
    fi
  done
  return 0
}

# The state `undo` must reverse. Globals, so an interrupt trap can reach them.
plans_reset_undo() {
  PLANS_U_REPO=""; PLANS_U_BR=""; PLANS_U_WT=""; PLANS_U_WTR=""; PLANS_U_WTR_NEW=0
  PLANS_U_PLAN=""; PLANS_U_PLAN_NEW=0; PLANS_U_JOURNAL=""
}

# Reverses everything combine/split created, newest first. Best effort and silent: it runs
# on the way out of a failure that has already been reported.
plans_undo() {
  local kind a b line
  trap '' HUP INT TERM      # a second signal must not cut it short: a terminal that closes sends two
  while IFS="$(printf '\t')" read -r kind a b; do
    case "$kind" in
      head)   git -C "$a" symbolic-ref HEAD "refs/heads/$b" >/dev/null 2>&1 ;;
      move)   git -C "$PLANS_U_REPO" worktree move "$b" "$a" >/dev/null 2>&1 ;;
      branch) git -C "$PLANS_U_REPO" branch -D "$a" >/dev/null 2>&1 ;;
    esac
  done <<EOF
$PLANS_U_JOURNAL
EOF
  if [ -n "$PLANS_U_WT" ]; then
    forge_worktree_remove "$PLANS_U_REPO" --force "$PLANS_U_WT" >/dev/null 2>&1
    rm -rf "$PLANS_U_WT"
    forge_worktree_forget "$PLANS_U_REPO" "$PLANS_U_WT"
  fi
  [ -z "$PLANS_U_BR" ] || git -C "$PLANS_U_REPO" branch -D "$PLANS_U_BR" >/dev/null 2>&1
  if [ "$PLANS_U_WTR_NEW" = 1 ] && [ -n "$PLANS_U_WTR" ]; then rm -rf "$PLANS_U_WTR"; fi
  if [ -n "$PLANS_U_PLAN" ]; then
    if [ "$PLANS_U_PLAN_NEW" = 1 ]; then rm -rf "$PLANS_U_PLAN"
    else rm -rf "$PLANS_U_PLAN"/* "$PLANS_U_PLAN"/.[!.]* 2>/dev/null
    fi
  fi
  return 0
}

plans_journal() { # plans_journal <kind> <a> <b>: newest entry first
  PLANS_U_JOURNAL="$1$(printf '\t')$2$(printf '\t')$3
$PLANS_U_JOURNAL"
}

# Creates <branch> at <commit> with a worktree at <wt>, both recorded for undo. PLANS_U_WHY: why it could not.
plans_make_integration() { # plans_make_integration <repo> <branch> <commit> <wt>
  PLANS_U_WHY="$(git -C "$1" branch "$2" "$3" 2>&1)" || return 1
  PLANS_U_BR="$2"
  forge_worktree_forget "$1" "$4"
  PLANS_U_WHY="$(forge_worktree_add "$1" "$4" "$2" 2>&1)" || { PLANS_U_WHY="$(printf '%s\n' "$PLANS_U_WHY" | forge_worktree_why)"; return 1; }
  PLANS_U_WT="$4"
}

# Per-plan option files carried to a derived plan. The cost-bearing choices a user made
# for this plan apply to the plan made from it; `planner` does not (nothing plans again).
PLANS_OPTION_FILES="no_ripwire no_memory yolo_dwarf yolo_qa reviewer_session reviewer_session_rate reviewer_session_tasks implementer_session fast pre_review_tests pre_review_parallel review_fixes qa_threshold qa_test_minutes timeout verify_retries verify_cmd verify_parallel setup_cmd setup_before_verify final_qa shadow_qa shadow_rate explore escalate_after retry_per_model dwarf-routing.json fractal-routing.json jev-selection.json profile.json routed.json retro_mode brief brief_scope brief_model summaries summaries_model groups.tsv groups.frozen group_max_tasks group_max_diff_kb after agents.json extensions.json"

# --- plan --after: a plan that starts from another plan's integration branch (#143) -------
# $PLAN/after holds the previous plan's absolute path; $PLAN/integration.base the commit its work
# started from (the previous plan's accepted.integration). The integration branch of this plan is
# created there at plan time, so `run` finds it and reuses it.
# --at COMMIT starts it from a commit that has the previous plan's work in it, not from that work alone: the
# merge with your branch whose checks failed, say (integrate.result names it), so that what fails there can be
# put right there. $PLAN/after.accepted then holds the previous plan's accepted.integration of that moment.

# The repository a checkout belongs to: its main working tree, as a physical path. The same for the
# main checkout and every linked worktree; repo.identity names it once the checkout is gone.
plans_repo_root() { # plans_repo_root <checkout> <plan dir>
  local root=""
  root="$(git -C "$1" worktree list --porcelain 2>/dev/null | awk '/^worktree /{ sub(/^worktree /, ""); print; exit }')"
  if [ -z "$root" ] && [ -f "$2/repo.identity" ]; then
    root="$(python3 -X utf8 -I -c 'import json, sys; print(json.load(open(sys.argv[1])).get("root") or "")' "$2/repo.identity" 2>/dev/null)"
  fi
  [ -n "$root" ] || root="$1"
  (cd "$root" 2>/dev/null && pwd -P) || printf '%s\n' "$root"
}

# The pid of a plan's live scheduler (scheduler.live names it), else nothing.
plans_live_pid() { # plans_live_pid <plan dir>
  [ -f "$1/scheduler.live" ] || return 0
  python3 -X utf8 -I -c 'import json, sys
sys.path.insert(0, sys.argv[1])
import forge_proc
live = json.load(open(sys.argv[2]))
if forge_proc.record_runs(live, sys.argv[3]): print(live["pid"])' "$SKILL_DIR/scripts" "$1/scheduler.live" "$1/schedule.lock" 2>/dev/null
  return 0
}

# The plan's own _integration worktree, when it is the only checkout of forge/<rid>-integration,
# clean, and still at <commit>. `run` leaves the branch there. Empty when another checkout holds
# it, or this one has uncommitted changes: those are not moved.
plans_chain_own_wt() { # plans_chain_own_wt <repo> <plan> <run id> <commit>
  local repo="$1" plan="$2" rid="$3" commit="$4" want="" wt="" line="" n=0 found=""
  local found_phys="" want_phys=""
  [ -s "$plan/wt_root" ] || return 0
  want="$(head -1 "$plan/wt_root")/_integration"
  [ -d "$want" ] || return 0
  [ "$(git -C "$want" rev-parse --abbrev-ref HEAD 2>/dev/null)" = "forge/$rid-integration" ] || return 0
  [ "$(git -C "$want" rev-parse HEAD 2>/dev/null)" = "$commit" ] || return 0
  git -C "$want" diff --quiet && git -C "$want" diff --cached --quiet || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      worktree\ *) wt="${line#worktree }" ;;
      "branch refs/heads/forge/$rid-integration") n=$((n + 1)); found="$wt" ;;
    esac
  done < <(git -C "$repo" worktree list --porcelain 2>/dev/null)
  [ "$n" = 1 ] || return 0
  found_phys="$(cd "$found" 2>/dev/null && pwd -P)" || return 0
  want_phys="$(cd "$want" 2>/dev/null && pwd -P)" || return 0
  [ "$found_phys" = "$want_phys" ] || return 0
  printf '%s\n' "$want"
}

# Where a plan keeps what it has of a repository (forge-lib-repos.sh calls it the home), with the name it goes by there. Nothing where
# the plan does not work in that one. The repository is given by its root, as plans_repo_root says it.
plans_home_of() { # plans_home_of <plan> <root> -> name<TAB>home
  local name home
  for name in $(repos_each "$1"); do
    home="$(repos_home "$1" "$name")"
    [ "$(plans_repo_root "$(head -1 "$home/repo" 2>/dev/null)" "$home")" != "$2" ] || { printf '%s\t%s\n' "$name" "$home"; return 0; }
  done
}

# plans_chain_early <plan> <plan's arguments...>: settles --after, and --at with it, before plan writes
# anything. Refuses (exit 2) with nothing written; otherwise sets CHAIN_PREV (the previous plan's absolute
# path) and, with an entry for each repository that both plans work in, CHAIN_NAME (what this plan calls it), CHAIN_BASE (the
# commit to start from) and CHAIN_ACC (the previous plan's accepted commit, which is CHAIN_BASE too without --at). All are empty
# when plan has no new --after to apply: none given, or the one the plan already records.
# A run in several repositories may follow one that worked in some of them, and the other way round: what they have in common starts
# where the previous plan ended, and each other one at the HEAD of its checkout.
plans_chain_early() {
  local plan="$1" given="" ats=() flags=() want="" arg have_after=0
  shift
  CHAIN_PREV=""; CHAIN_NAME=(); CHAIN_BASE=(); CHAIN_ACC=(); CHAIN_MOVE=(); CHAIN_WT=()
  for arg in "$@"; do
    case "$want" in
      --after) given="$arg"; have_after=1; want=""; continue ;;
      --at) ats+=("$arg"); want=""; continue ;;
      --repo) flags+=("$arg"); want=""; continue ;;
    esac
    want=""
    case "$arg" in --after|--at|--repo) want="$arg" ;; esac
  done
  [ "$want" != --after ] || die "--after needs a plan directory" 2
  [ "$want" != --at ] || die "--at needs a commit" 2
  if [ "$have_after" = 0 ]; then
    [ "${#ats[@]}" = 0 ] || die "--at goes with --after: it is a commit that has that plan's work in it" 2
    return 0
  fi
  [ -n "$given" ] || die "--after needs a plan directory" 2
  [ -d "$given" ] || die "--after '$given' is not a directory" 2
  local prev prev_phys old="" merged=0
  prev="$(plans_abs "$given")"; prev_phys="$(cd "$given" && pwd -P)"
  [ "$prev_phys" != "$(cd "$plan" && pwd -P)" ] || die "--after: a plan cannot come after itself" 2
  [ -s "$prev/tasks.tsv" ] && [ -s "$prev/run_id" ] && [ -s "$prev/repo" ] \
    || die "--after '$given' is not a plan directory (it needs tasks.tsv, run_id and repo)" 2

  # The repositories of this plan, with the names they get in it, and what the previous plan has of each.
  local names=() repos=() i name repo
  if [ "${#flags[@]}" -gt 1 ]; then
    for repo in "${flags[@]}"; do [ -d "$repo" ] || die "--repo '$repo' is not a directory" 2; done
    local listed; listed="$(python3 "$SKILL_DIR/scripts/forge_repos.py" names "${flags[@]}" 2>&1)" || die "$listed" 2
    while IFS=$'\t' read -r name repo; do names+=("$name"); repos+=("${repo%$'\r'}"); done <<< "$listed"
    [ "${#names[@]}" -gt 1 ] || names=(.)
  elif [ "${#flags[@]}" = 1 ]; then names=(.); repos=("${flags[0]}")
  elif [ -s "$plan/repo" ]; then
    for name in $(repos_each "$plan"); do names+=("$name"); repos+=("$(cat "$(repos_home "$plan" "$name")/repo")"); done
  fi

  # Once a task of this plan has merged, its base is fixed: the predecessor it records again is a
  # plain re-plan, any other is refused.
  local m at
  for m in "$plan"/tasks/*/merged; do [ ! -e "$m" ] || merged=1; done
  [ ! -s "$plan/after" ] || old="$(head -1 "$plan/after")"
  if [ "$merged" = 1 ] && [ -n "$old" ]; then
    if [ "$old" = "$prev" ] || { [ -d "$old" ] && [ "$(cd "$old" && pwd -P)" = "$prev_phys" ]; }; then
      for at in ${ats[@]+"${ats[@]}"}; do
        m=""
        for name in $(repos_each "$plan"); do
          repo="$(repos_home "$plan" "$name")"
          [ "$(git -C "$(head -1 "$repo/repo")" rev-parse --verify --quiet "${at#"$name="}^{commit}" 2>/dev/null)" != "$(head -1 "$repo/integration.base" 2>/dev/null)" ] || m=1
        done
        [ -n "$m" ] || die "this plan has merged work: --at '$at' would move it to another base" 2
      done
      return 0
    fi
    die "this plan already follows '$old' and has merged work: --after '$given' would move it to another base" 2
  fi

  [ "${#repos[@]}" -gt 0 ] || die "plan needs --repo the first time" 2
  local homes=() pnames=() found="" several=0
  [ "${#repos[@]}" = 1 ] || several=1
  for i in ${!repos[@]}; do
    [ -d "${repos[$i]}" ] || die "--repo '${repos[$i]}' is not a directory" 2
    homes[$i]="" pnames[$i]=""
    # In two steps: bash 3.2, a Mac's, has the IFS of a `read` in force while the text for it is made, and no list in there is split.
    m="$(plans_home_of "$prev" "$(plans_repo_root "${repos[$i]}" "$(repos_home "$plan" "${names[$i]}")")")"
    [ -z "$m" ] || { homes[$i]="${m#*$'\t'}" pnames[$i]="${m%%$'\t'*}" found=1; }
  done
  if [ -z "$found" ]; then
    m=""; for name in $(repos_each "$prev"); do m="${m:+$m, }$(head -1 "$(repos_home "$prev" "$name")/repo")"; done
    if [ "$several" = 1 ]; then die "--after '$given' works in none of these repositories, but in $m" 2; fi
    die "--after '$given' belongs to another repository ($m), not ${repos[0]}" 2
  fi

  local prid id st bad="" ibr tip accs=() starts=() label
  prid="$(head -1 "$prev/run_id")"
  for id in $(all_ids "$prev/tasks.tsv"); do
    st="$(task_status "$prev" "$id")"
    [ "$st" != MERGED ] || continue
    # An external step (#227), a sign-off say, names its owner and what it waits for.
    if [ "$(field "$prev/tasks.tsv" "$id" dwarf)" = external ]; then
      bad="${bad:+$bad, }$id ($st, an external step: $(python3 "$SKILL_DIR/scripts/forge_external.py" describe "$prev" "$id" 2>/dev/null); mark it done with forge control done $prev $id --evidence ...)"
    else
      bad="${bad:+$bad, }$id ($st)"
    fi
  done
  [ -z "$bad" ] || die "plan $prid is not finished: not merged yet: $bad" 2
  ibr="forge/$prid-integration"
  for i in ${!repos[@]}; do
    [ -n "${homes[$i]}" ] || continue
    label="$(repos_label "${names[$i]}")"
    tip="$(git -C "${repos[$i]}" rev-parse --verify --quiet "refs/heads/$ibr")" \
      || die "${label}plan $prid's integration branch $ibr is missing" 2
    accs[$i]="$(head -1 "${homes[$i]}/accepted.integration" 2>/dev/null)"
    [ -n "${accs[$i]}" ] || die "${label}plan $prid has no accepted.integration: run it first" 2
    [ "$tip" = "${accs[$i]}" ] \
      || die "${label}$ibr is at $(plans_short "$tip") but plan $prid accepted $(plans_short "${accs[$i]}"): adopt it into that plan first (forge-parallel.sh adopt $prev$([ "${pnames[$i]}" = . ] || echo " --repo ${pnames[$i]}") --head --reason \"...\")" 2
    starts[$i]="${accs[$i]}"
  done
  local pid; pid="$(plans_live_pid "$prev")"
  [ -z "$pid" ] || die "plan $prid is running (scheduler pid $pid): wait for it to stop" 2
  for at in ${ats[@]+"${ats[@]}"}; do
    local where="" start one own
    for i in ${!repos[@]}; do
      # NAME=COMMIT says whose it is. Without a name it is the one that has this commit.
      own="$at"; m=0
      for name in "${names[$i]}" "${pnames[$i]:-.}"; do case "$at" in "$name="?*) own="${at#*=}" m=1 ;; esac; done
      one="$(git -C "${repos[$i]}" rev-parse --verify --quiet "${own:-none}^{commit}" 2>/dev/null)" || one=""
      [ "$m" = 1 ] || [ -n "$one" ] || [ "$several" = 0 ] || continue
      [ -z "$where" ] || [ "$m" = 1 ] || die "--at '$at' is a commit of more than one of the repositories: say whose, as in --at ${names[$i]}=$at" 2
      where="$i" start="$one"
      [ "$m" = 0 ] || break
    done
    if [ -z "$where" ]; then die "--at '$at' is a commit of none of the plan's repositories" 2; fi
    [ -n "$start" ] || die "--at '$at' is not a commit of ${repos[$where]}" 2
    [ -n "${homes[$where]}" ] && git -C "${repos[$where]}" merge-base --is-ancestor "${accs[$where]}" "$start" >/dev/null 2>&1 \
      || die "--at $(plans_short "$start") does not have the work of plan $prid in it$([ -z "${homes[$where]}" ] || echo " ($(plans_short "${accs[$where]}"))")" 2
    starts[$where]="$start"
  done
  # This plan's own integration branch: a re-plan finds it where it belongs. A new plan has none yet.
  local rid mine home
  if [ -s "$plan/run_id" ]; then rid="$(head -1 "$plan/run_id")"; else rid="$(plans_new_name "$plan" "${repos[@]}")"; fi
  [ -n "$rid" ] || die "'$plan' has no usable name: its run id is the directory name minus a leading 'forge-'" 2
  git check-ref-format "refs/heads/forge/$rid-integration" >/dev/null 2>&1 \
    || die "'$rid' cannot be part of a branch name; use a plan directory name of plain letters, digits, '-' and '_'" 2
  for i in ${!repos[@]}; do
    [ -n "${homes[$i]}" ] || continue
    repo="${repos[$i]}" start="${starts[$i]}" label="$(repos_label "${names[$i]}")" home="$(repos_home "$plan" "${names[$i]}")"
    local move=0 wt=""
    if mine="$(git -C "$repo" rev-parse --verify --quiet "refs/heads/forge/$rid-integration")"; then
      if [ "$mine" != "$start" ]; then
        # Its own branch, still where this plan started and holding nothing of its work (a re-plan after the
        # plan it follows moved, or after another --after), is moved to the new base. Any other branch of
        # that name is somebody's work: it is never reset. `run` leaves that branch checked out in this
        # plan's _integration worktree, and then tells you to re-plan the same predecessor once it moves:
        # that checkout is moved with the branch. A different --after, or any other checkout, is refused.
        local oldbase=""
        [ ! -s "$home/integration.base" ] || oldbase="$(head -1 "$home/integration.base")"
        if [ "$merged" = 0 ] && [ -n "$oldbase" ] && [ "$mine" = "$oldbase" ]; then
          if [ -n "$(git -C "$repo" worktree list --porcelain 2>/dev/null | grep -xF "branch refs/heads/forge/$rid-integration")" ]; then
            if [ -n "$old" ] && { [ "$old" = "$prev" ] || { [ -d "$old" ] && [ "$(cd "$old" && pwd -P)" = "$prev_phys" ]; }; }; then
              wt="$(plans_chain_own_wt "$repo" "$home" "$rid" "$oldbase")"
            fi
            if [ -z "$wt" ]; then
              die "${label}forge/$rid-integration is checked out in a worktree: remove that worktree (git worktree remove) before planning from another base" 2
            fi
          fi
          move=1
        else
          die "${label}forge/$rid-integration already exists at $(plans_short "$mine"), not at $(plans_short "$start") where $([ "$start" = "${accs[$i]}" ] && echo "plan $prid ended" || echo "this plan starts"): pick another plan directory name or delete that branch" 2
        fi
      fi
    fi
    CHAIN_NAME+=("${names[$i]}"); CHAIN_BASE+=("$start"); CHAIN_ACC+=("${accs[$i]}"); CHAIN_MOVE+=("$move"); CHAIN_WT+=("$wt")
  done
  CHAIN_PREV="$prev"
}

# Writes what plans_chain_early settled: after and, for each repository that the two plans share, after.accepted, integration.base and
# the integration branch.
plans_chain_store() { # plans_chain_store <plan> <run id>
  local plan="$1" rid="$2" i home repo base oldbase label
  [ -n "${CHAIN_PREV:-}" ] || return 0
  for i in ${!CHAIN_NAME[@]}; do
    home="$(repos_home "$plan" "${CHAIN_NAME[$i]}")"; repo="$(cat "$home/repo")"; base="${CHAIN_BASE[$i]}" oldbase=""
    label="$(repos_label "${CHAIN_NAME[$i]}")"
    [ ! -s "$home/integration.base" ] || oldbase="$(head -1 "$home/integration.base")"
    if [ "${CHAIN_MOVE[$i]}" = 1 ]; then
      if [ -n "${CHAIN_WT[$i]}" ]; then
        # The branch is checked out there, so `branch -f` cannot move it. The worktree is this plan's,
        # clean, and still at the old base: reset follows the new tip and keeps untracked setup files.
        git -C "${CHAIN_WT[$i]}" reset --hard "$base" >/dev/null 2>&1 \
          || die "${label}could not move forge/$rid-integration to $(plans_short "$base")" 3
      else
        git -C "$repo" branch -f "forge/$rid-integration" "$base" >/dev/null 2>&1 \
          || die "${label}could not move forge/$rid-integration to $(plans_short "$base")" 3
      fi
      # What an earlier run accepted was that branch at the old base: it is not a tip to hold the branch to.
      if [ -n "$oldbase" ] && [ "$(head -1 "$home/accepted.integration" 2>/dev/null)" = "$oldbase" ]; then
        rm -f "$home/accepted.integration"
      fi
    elif ! git -C "$repo" rev-parse --verify --quiet "refs/heads/forge/$rid-integration" >/dev/null; then
      git -C "$repo" branch "forge/$rid-integration" "$base" >/dev/null 2>&1 \
        || die "${label}could not create forge/$rid-integration at $(plans_short "$base")" 3
    fi
    printf '%s\n' "$base" > "$home/integration.base" || die "could not write $home/integration.base" 3
    if [ "$base" = "${CHAIN_ACC[$i]}" ]; then rm -f "$home/after.accepted"
    else printf '%s\n' "${CHAIN_ACC[$i]}" > "$home/after.accepted" || die "could not write $home/after.accepted" 3; fi
  done
  printf '%s\n' "$CHAIN_PREV" > "$plan/after" || die "could not write $plan/after" 3
}

# `auto` on a chained plan: its planner reads the code the plan starts from, which the user's checkout does not have
# before the plan it follows was taken in. That is a checkout of CHAIN_BASE in the plan's own directory, there while
# the planner works; one for each repository that the two plans share. The plan's repositories are given in their order:
# a plan of one does not name it before it is made.
plans_chain_tree_at() { [ "$2" = . ] && printf '%s\n' "$1/planner.tree" || printf '%s\n' "$1/planner.tree.$2"; } # plans_chain_tree_at <plan> <name>
plans_chain_repo() { # plans_chain_repo <plan> <name> <repo>...
  local plan="$1" want="$2" name; shift 2
  for name in $(repos_each "$plan"); do
    [ "$name" != "$want" ] || { printf '%s\n' "$1"; return 0; }
    shift
  done
}

plans_chain_trees() { # plans_chain_trees <plan> <repo>...
  local plan="$1" i tree repo err; shift
  plans_chain_trees_drop "$plan" "$@"
  for i in ${!CHAIN_NAME[@]}; do
    tree="$(plans_chain_tree_at "$plan" "${CHAIN_NAME[$i]}")"; repo="$(plans_chain_repo "$plan" "${CHAIN_NAME[$i]}" "$@")"
    err="$(forge_worktree_add "$repo" "$tree" --detach "${CHAIN_BASE[$i]}" 2>&1 >/dev/null)" \
      || die "$(repos_label "${CHAIN_NAME[$i]}")could not check out $(plans_short "${CHAIN_BASE[$i]}") for the planner to read: $(printf '%s\n' "$err" | forge_worktree_why)" 3
    populate_submodules "$repo" "$tree" "$plan" planner >&2
    rm -f "$plan/submodules.txt"
  done
}

plans_chain_trees_drop() { # plans_chain_trees_drop <plan> <repo>...
  local plan="$1" name tree; shift
  for name in $(repos_each "$plan"); do
    tree="$(plans_chain_tree_at "$plan" "$name")"
    [ ! -e "$tree" ] || forge_worktree_remove "$1" --force "$tree" >/dev/null 2>&1 \
      || { rm -rf "$tree"; forge_worktree_forget "$1" "$tree"; }
    shift
  done
  return 0
}

# The table's line for a chained plan. Nothing without `after`.
plans_chain_line() { # plans_chain_line <plan>
  [ -s "$1/after" ] || return 0
  local prev prid base="" name home
  prev="$(head -1 "$1/after")"
  prid="$(head -1 "$prev/run_id" 2>/dev/null)"
  [ -n "$prid" ] || prid="$(plans_run_id "$prev")"
  for name in $(repos_each "$1"); do
    home="$(repos_home "$1" "$name")"
    [ -s "$home/integration.base" ] || continue
    [ "$name" = . ] || base="${base:+$base, }$name "
    base="$base$(head -1 "$home/integration.base" | awk '{ printf "%s", substr($0, 1, 12) }')"
  done
  printf 'after: %s (%s)\n' "$prid" "$base"
}

# `run` on a chained plan, before it creates or reuses the integration branch: while no task of
# this plan has merged, the plan it follows must still end where this plan started. A plan that
# moved on since (an adoption, a later run) would make this plan's tasks start from old code.
# An ancestor is enough: a plan split from a chained plan starts later than its predecessor ended.
plans_chain_run_check() { # plans_chain_run_check <plan>
  local plan="$1" repo prev prid acc base m name home phome any=""
  [ -s "$plan/after" ] || return 0
  for m in "$plan"/tasks/*/merged; do [ ! -e "$m" ] || return 0; done
  prev="$(head -1 "$plan/after")"
  if [ ! -s "$prev/accepted.integration" ]; then
    note "plan --after: '$prev' has no accepted.integration to check this plan's base against; going on"
    return 0
  fi
  prid="$(head -1 "$prev/run_id" 2>/dev/null)"; [ -n "$prid" ] || prid="$(plans_run_id "$prev")"
  for name in $(repos_each "$plan"); do
    home="$(repos_home "$plan" "$name")"; repo="$(cat "$home/repo")"
    if repos_several "$plan" || repos_several "$prev"; then
      phome="$(plans_home_of "$prev" "$(plans_repo_root "$repo" "$home")")"; phome="${phome#*$'\t'}"
      [ -n "$phome" ] || continue             # the plan before this one did not work here
    else phome="$prev"; fi
    any=1
    acc="$(head -1 "$phome/accepted.integration" 2>/dev/null)"
    base="$(head -1 "$home/integration.base" 2>/dev/null)"
    [ -n "$base" ] || die "$(repos_label "$name")plan $plan follows $prev but has no integration.base: run plan $plan --after $prev again" 3
    git -C "$repo" merge-base --is-ancestor "$acc" "$base" >/dev/null 2>&1 \
      || die "$(repos_label "$name")plan $prid moved since this plan was made: run plan $plan --after $prev again" 3
  done
  [ -n "$any" ] || die "plan $plan follows $prev, which works in none of its repositories: run plan $plan --after $prev again" 3
}

# `integrate` on a chained plan: the run ids from the first plan to this one, from the after files.
plans_chain_names() { # plans_chain_names <plan>
  local cur="$1" ids="" rid next n=0
  while :; do
    rid="$(head -1 "$cur/run_id" 2>/dev/null)"; [ -n "$rid" ] || rid="$(plans_run_id "$cur")"
    ids="$rid${ids:+ → $ids}"
    # A missing after file is the start of the chain. A zero-byte after cannot name its
    # predecessor, so the list stops the same way a missing plan directory does.
    [ -e "$cur/after" ] || { printf '%s\n' "$ids"; return 0; }
    [ -s "$cur/after" ] || { printf '… → %s\n' "$ids"; return 0; }
    next="$(head -1 "$cur/after")"
    n=$((n + 1))
    if [ "$n" -gt 64 ] || [ ! -r "$next/run_id" ]; then printf '… → %s\n' "$ids"; return 0; fi
    cur="$next"
  done
}

# --- groups across a split (#140) -----------------------------------------------------
# groups.tsv names tasks, so a split has to say where each group goes. A group whose members all
# move goes with them; one whose members all stay stays; one that would be cut in two is refused
# when it reviews its members together (review=group) and cut otherwise (review=task: each plan
# keeps the members it has). Both plans end with a groups.tsv that validates and a matching
# groups.frozen, or with neither.
# plans_groups_py <mode> <src plan> <dest plan> <moved ids, space separated>
#   check    exit 1 and say why when a review=group group would be cut in two
#   moved    <dest>/groups.tsv = the groups of <src>, cut to the moved ids; frozen
#   staying  <dest>/groups.tsv = the groups of <src>, cut to the tasks of <src> not moved; frozen
plans_groups_py() {
  python3 - "$SKILL_DIR/scripts" "$@" <<'PY'
import os
import sys
from pathlib import Path

sys.path.insert(0, sys.argv[1])
import forge_groups as fg

mode, src, dest, moved = sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4]), set(sys.argv[5].split())
try:
    groups = fg.load(src)
    if mode == 'check':
        def member_merged(member):
            # task_status: the merged marker wins, otherwise the status file's word.
            task = src / 'tasks' / member
            if (task / 'merged').is_file():
                return True
            try:
                text = (task / 'status').read_text()
            except OSError:
                return False
            return text.strip() == 'MERGED'

        for g in groups:
            hit = [m for m in g.members if m in moved]
            if g.review == 'group' and hit and len(hit) != len(g.members):
                left = [m for m in g.members if m not in moved]
                merged_left = [m for m in left if member_merged(m)]
                plural, who, verb = 's' if len(hit) > 1 else '', ', '.join(hit), 'are' if len(hit) > 1 else 'is'
                if merged_left:
                    # split refuses a MERGED task, so "--tasks <every member>" is not a command the user can run.
                    parts = []
                    open_left = [m for m in left if m not in merged_left]
                    if open_left:
                        parts.append('%s, which would stay behind' % ', '.join(open_left))
                    parts.append('%s, which %s MERGED and cannot move' % (
                        ', '.join(merged_left), 'are' if len(merged_left) > 1 else 'is'))
                    sys.stderr.write("task%s %s %s in review group %s with %s, so the group can be neither moved whole nor cut\n"
                                     % (plural, who, verb, g.id, ', and '.join(parts)))
                else:
                    sys.stderr.write("task%s %s %s in review group %s with %s, which would stay behind: move the whole group "
                                     "(--tasks %s) or none of it\n"
                                     % (plural, who, verb, g.id, ', '.join(left), ','.join(g.members)))
                sys.exit(1)
        sys.exit(0)
    if mode == 'moved':
        keep = moved
    else:
        keep = {m for m in fg._tasks(src)} - moved
    cut = [g._replace(members=tuple(m for m in g.members if m in keep)) for g in groups]
    cut = [g for g in cut if g.members]
    if cut:
        fg.write(dest, cut)
        fg.freeze(dest)
    else:
        for name in ('groups.tsv', 'groups.frozen'):
            try:
                os.unlink(dest / name)
            except FileNotFoundError:
                pass
except fg.GroupError as error:
    sys.stderr.write('%s\n' % ' '.join(str(error).split()))
    sys.exit(1)
PY
}

# plans_groups_restore <plan> <backup dir>: the source's groups as they were before a split touched them.
plans_groups_restore() {
  [ -d "$2" ] || return 0
  local f
  for f in groups.tsv groups.frozen; do
    if [ -e "$2/$f" ]; then cp -p "$2/$f" "$1/$f"; else rm -f "$1/$f"; fi
  done
  rm -rf "$2"
}

# An IMPLEMENTED task (#140) is a group member whose own pipeline is done; only its group's review
# judges it, so neither retry nor accept can act on it. Exit 3.
plans_implemented_refuse() { # plans_implemented_refuse <plan> <id>
  local gid="" review=""
  IFS=$'\t' read -r gid review _ < <(forge_groups_py of "$1" "$2" 2>/dev/null) || true
  [ "$review" = group ] || die "$2 is implemented and not reviewed yet: 'forge-parallel.sh run $1' reviews it" 3
  die "$2 is implemented and waits for group ${gid:-?}'s review" 3
}

# --- accept ---------------------------------------------------------------------
# A reviewer's FAIL is the QA gate; overriding it is the user's call and never forge's or
# the orchestrator's, hence both --reason and --approved. Only work the reviewer actually
# judged can be accepted: the branch tip and the worktree must still be exactly what was
# reviewed, or the human would be signing off on code nobody reviewed.
plans_why_not() { # plans_why_not <plan> <id> <status>: exit 3 with advice for a status accept cannot take
  local plan="$1" id="$2" st="$3"
  case "$st" in
    IMPLEMENTED) plans_implemented_refuse "$plan" "$id" ;;
    MERGED) die "task '$id' is already merged — nothing to accept" 3 ;;
    PASS) die "task '$id' already passed review; 'forge-parallel.sh run $plan' merges it — nothing to accept" 3 ;;
    INVALIDATED) die "task '$id' is INVALIDATED: its work or the integration branch changed after the review, so the review no longer describes it. Use 'forge-parallel.sh retry $plan $id' for a fresh review" 3 ;;
    CONFLICT) die "task '$id' is CONFLICT: its reviewed work does not merge cleanly, so accepting it cannot help. Resolve the conflict or 'forge-parallel.sh retry $plan $id'" 3 ;;
    ERROR|TIMEOUT|INFRA|INTERRUPTED) die "task '$id' is $st: no reviewer verdict exists to override. Use 'forge-parallel.sh retry $plan $id' (or 'run')" 3 ;;
    BLOCKED|PENDING) die "task '$id' is $st: it has not been reviewed yet, so there is nothing to override" 3 ;;
    RUNNING) die "task '$id' is RUNNING (or a run was killed): re-run 'forge-parallel.sh run $plan' so it settles first" 3 ;;
    *) die "task '$id' has status '$st'; only a FAIL, UNKNOWN, NEEDS_INPUT or NEEDS_DECISION task can be accepted" 3 ;;
  esac
}

# Prints the reviewer's text for known_issues.md: the reply minus the verdict line, and,
# when the last attempt was a no-progress retry whose qa.last is just forge's explanation,
# the real review that retry carried forward.
plans_reviewer_text() { # plans_reviewer_text <tdir> <status>
  local tdir="$1" st="$2"
  if [ -s "$tdir/qa.last" ]; then tr -d '\r' < "$tdir/qa.last" | grep -v '^FORGE_VERDICT:'; fi
  if [ "$st" = FAIL ] && [ -s "$tdir/retry_findings.md" ] && ! grep -q '^FORGE_VERDICT:' "$tdir/qa.last" 2>/dev/null; then
    echo
    echo "Earlier review of the same work (retry_findings.md):"
    echo
    tr -d '\r' < "$tdir/retry_findings.md" | grep -v '^FORGE_VERDICT:'
  fi
  return 0
}

# A try that ended without any change was failed with nothing for a reviewer to read (`noretry`, an empty
# changes.diff). A person who says that the code has this work already, from another task or from before the run,
# takes the task as done: an empty commit stands for it, so it merges and its dependents start as after any other.
plans_unchanged() { # plans_unchanged <tdir>: 0 when the task's last try left no change at all
  [ -e "$1/noretry" ] && [ -e "$1/changes.diff" ] && [ ! -s "$1/changes.diff" ]
}

plans_commit_unchanged() { # plans_commit_unchanged <tdir> <worktree> <message>: the state a review would have saved
  { git -C "$2" add -A -- . ':(exclude).forge' \
      && forge_git -C "$2" -c user.name=forge -c user.email=forge@local commit --allow-empty -q -m "$3"; } >"$1/commit.out" 2>&1 || return 1
  rm -f "$1/commit.out"
  : > "$1/committed.diff"
  git -C "$2" rev-parse HEAD > "$1/reviewed.commit" && forge_fingerprint "$2" > "$1/source.fingerprint"
}

do_accept() {
  local PLAN="${1:?accept needs a plan dir}" id="" reason="" approved=0
  shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --reason) [ $# -ge 2 ] || die "accept: --reason needs a text"; reason="$2"; shift 2 ;;
      --approved) approved=1; shift ;;
      -*) die "accept: unknown option '$1'" ;;
      *) [ -z "$id" ] || die "accept: unexpected argument '$1'"; id="$1"; shift ;;
    esac
  done
  [ -n "$id" ] || die "usage: forge-parallel.sh accept <plan-dir> <task-id> --reason \"<why>\" --approved"
  reason="$(printf '%s' "$reason" | tr '\n\r\t' '   ' | sed 's/^ *//; s/ *$//')"
  [ -n "$reason" ] || die "accept needs --reason \"<why this work is acceptable despite the reviewer>\": it is recorded with the work"
  [ "$approved" = 1 ] || die "accept needs --approved: it overrides the reviewer's verdict and is only run on the user's explicit instruction"

  local T="$PLAN/tasks.tsv" tdir="$PLAN/tasks/$id" REPO run_id wt br int_wt st dep dst name home
  [ -s "$T" ] || die "no tasks.tsv in '$PLAN'"
  has_id "$T" "$id" || die "no task '$id' in this plan"
  name="$(repos_of_task "$PLAN" "$id")"; home="$(repos_home "$PLAN" "$name")"
  [ -s "$home/wt_root" ] && [ -s "$PLAN/run_id" ] && [ -s "$home/repo" ] \
    || die "this plan has never been run, so there is no reviewed work to accept" 3
  REPO="$(cat "$home/repo")"; run_id="$(cat "$PLAN/run_id")"
  wt="$(cat "$home/wt_root")/$id"; br="forge/$run_id/$id"
  int_wt="$(cat "$home/wt_root")/_integration"

  st="$(task_status "$PLAN" "$id")"
  case "$st" in
    FAIL|UNKNOWN) ;;
    # Its implementer asks something and left nothing new (asked_instead): what the user takes is the work its last review
    # judged, or none at all. The checks below refuse work that no reviewer saw.
    NEEDS_INPUT) st=FAIL ;;
    NEEDS_DECISION)
      # The attempt cap stops a task from any status: only a reviewed one has a verdict to override.
      st="$(decision_from "$tdir")"
      case "$st" in FAIL|UNKNOWN) ;; *)
        die "task '$id' stopped for a decision after a $st attempt: no reviewer verdict exists to override. Decide with 'forge-parallel.sh retry $PLAN $id --decide retry=N --reason \"...\" --approved' (see $tdir/decision.md)" 3 ;;
      esac ;;
    *) plans_why_not "$PLAN" "$id" "$st" ;;
  esac

  local unchanged=0
  if plans_unchanged "$tdir"; then
    unchanged=1
    [ -e "$wt/.git" ] || die "task '$id': its worktree $wt is gone; use 'forge-parallel.sh retry $PLAN $id'" 3
    [ "$(forge_tree "$wt" 2>/dev/null)" = "$(git -C "$wt" rev-parse --verify --quiet "$(cat "$tdir/base_ref" 2>/dev/null)^{tree}")" ] \
      || die "task '$id' changed nothing on its last try, and the worktree $wt changed since. Accepting would sign off on code no reviewer saw; use 'forge-parallel.sh retry $PLAN $id' for a review" 3
  else
    # The reviewed work must be exactly what is on disk: same commit on the branch, same
    # tree, index and HEAD in the worktree as when QA finished.
    [ -s "$tdir/reviewed.commit" ] && [ -s "$tdir/source.fingerprint" ] \
      || die "task '$id' has no saved review state (it never reached a reviewed commit); use 'forge-parallel.sh retry $PLAN $id'" 3
    [ -e "$wt/.git" ] || die "task '$id': its worktree $wt is gone, so the reviewed work cannot be verified; use 'forge-parallel.sh retry $PLAN $id'" 3
    [ "$(git -C "$REPO" rev-parse --verify --quiet "refs/heads/$br" 2>/dev/null)" = "$(cat "$tdir/reviewed.commit")" ] \
      || die "task '$id': branch $br is no longer at the commit that was reviewed — the work changed since review. Use 'forge-parallel.sh retry $PLAN $id' for a fresh review" 3
    [ "$(forge_fingerprint "$wt" 2>/dev/null)" = "$(cat "$tdir/source.fingerprint")" ] \
      || die "task '$id': the worktree $wt changed since it was reviewed (edited, staged or committed). Accepting would sign off on code no reviewer saw; use 'forge-parallel.sh retry $PLAN $id' for a fresh review" 3
  fi

  # Checked here, not left to merge_task: it records INVALIDATED/BLOCKED on a task it
  # refuses, and a refused accept must leave the task exactly as it was.
  for dep in $(field "$T" "$id" deps | tr ',' ' '); do
    [ "$dep" = - ] && continue
    dst="$(task_status "$PLAN" "$dep")"
    [ "$dst" = MERGED ] || die "task '$id' depends on '$dep', which is not merged (status $dst); merge or accept '$dep' first" 3
  done
  [ -e "$int_wt/.git" ] || die "the integration worktree $int_wt is missing" 3
  [ -s "$home/accepted.integration" ] && [ "$(git -C "$int_wt" rev-parse HEAD 2>/dev/null)" = "$(cat "$home/accepted.integration")" ] \
    || die "$(repos_label "$name")integration branch changed outside this run; refusing to merge onto it. To bring those commits into the run: forge-parallel.sh adopt $PLAN$([ "$name" = . ] || echo " --repo $name") --head --reason \"...\"" 3
  [ -z "$(git -C "$int_wt" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ] \
    || die "the integration worktree $int_wt has uncommitted changes; refusing to merge onto it" 3

  # Record first, merge second, and put it all back if the merge does not happen.
  local ki="$tdir/known_issues.md" kibak="$tdir/.known_issues.before" tmp="$tdir/.known_issues.new"
  local who="${USER:-${LOGNAME:-unknown}}" when body n sha attempt
  when="$(date '+%Y-%m-%dT%H:%M:%S%z')"
  attempt="$(cat "$tdir/attempt" 2>/dev/null || echo 0)"
  if [ "$unchanged" = 1 ]; then
    plans_commit_unchanged "$tdir" "$wt" "forge($id) attempt $attempt: $(field "$T" "$id" title) (nothing to change)" \
      || die "task '$id': git did not make its empty commit — see $tdir/commit.out" 3
  fi
  sha="$(cat "$tdir/reviewed.commit")"
  body="$(plans_reviewer_text "$tdir" "$st")"
  n="$(printf '%s\n' "$body" | grep -c '^- ')"
  local gthr='' gdec='' greason=''
  if [ -f "$tdir/qa.gate" ]; then
    IFS="$(printf '\t')" read -r gthr gdec _ _ _ _ greason < "$tdir/qa.gate" || true
  fi
  rm -f "$kibak"; [ -f "$ki" ] && cp -p "$ki" "$kibak"
  if [ "$unchanged" = 0 ]; then   # no change, no findings to keep with it
    {
      if [ -s "$ki" ]; then cat "$ki"; echo; fi
      if [ "${gdec:-}" = fail ] && [ "${greason:-}" = tests ]; then
        echo "## Accepted by a human despite forge's FAIL (the reviewer said PASS, but reported failing tests)"
      elif [ "${gdec:-}" = fail ]; then
        echo "## Accepted by a human despite forge's FAIL (the reviewer said PASS, but listed findings at or above $gthr)"
      else
        echo "## Accepted by a human despite the reviewer's $st verdict"
      fi
      echo
      echo "Reason: $reason"
      echo "Accepted by $who on $when (task $id, attempt $attempt, reviewed commit ${sha:0:12})."
      echo "The reviewer's reply follows, copied from tasks/$id/qa.last. None of it was fixed."
      forge_repair_unread_line "$tdir"
      echo
      [ -z "$body" ] || printf '%s\n' "$body"
      if [ "$n" = 0 ]; then
        echo
        echo "- [$st] the reviewer left no itemised findings; read tasks/$id/qa.last"
      fi
    } > "$tmp" && mv "$tmp" "$ki" || { rm -f "$tmp"; die "could not write $ki" 3; }
  fi
  {
    echo "task=$id"
    echo "status=$st"
    echo "reason=$reason"
    echo "by=$who"
    echo "at=$when"
    echo "epoch=$(date +%s)"
    echo "attempt=$attempt"
    echo "reviewed_commit=$sha"
    [ "${gdec:-}" != fail ] || echo "gate=fail"
    [ "$unchanged" = 0 ] || echo "change=none"
    # Through forge control on a live run: who asked (ui or cli), as control.log has it (#138).
    [ -z "${FORGE_ACCEPT_ACTOR:-}" ] || echo "actor=$FORGE_ACCEPT_ACTOR"
  } > "$tdir/accepted.by"
  echo PASS > "$tdir/status"

  if ! merge_task "$PLAN" "$id"; then
    # merge_task already wrote CONFLICT or INVALIDATED. The task was not accepted, so the
    # acceptance record goes too; a stale known_issues.md would be listed as accepted work.
    rm -f "$tdir/accepted.by" "$ki"
    [ -f "$kibak" ] && mv "$kibak" "$ki"
    write_results "$PLAN"
    die "task '$id' could not be merged (status now $(task_status "$PLAN" "$id")); nothing was accepted. See 'git -C $int_wt status' and the task branch $br" 6
  fi
  rm -f "$kibak" "$tdir/decision.md" "$tdir/decision.from" "$tdir/needs_input.md"
  record_attempt "$PLAN" "$id"
  write_results "$PLAN"
  if [ "$unchanged" = 1 ]; then
    echo "$id had nothing to change: taken as done by a human, and merged"
  else
    echo "$id accepted by a human and merged"
    echo "known issues recorded in $ki"
  fi
  # A live run starts the tasks that waited on it by itself.
  if [ -z "${FORGE_ACCEPT_LIVE:-}" ]; then
    local rem
    rem="$(awk -F'\t' '$2!="MERGED" {n++} END {print n+0}' "$PLAN/results.tsv")"
    if [ "$rem" -gt 0 ]; then
      echo "tasks that were waiting on it are unchanged; continue with: forge-parallel.sh run $PLAN"
    fi
    if [ "$(cat "$PLAN/verification.status" 2>/dev/null)" = STALE ] || [ "$rem" -eq 0 ]; then
      echo "merged result is unverified until 'run' or 'integrate' verifies it: forge-parallel.sh run $PLAN"
    fi
  fi
  return 0
}

# --on-decision accept (#263): a task that stopped for a decision (or, from the scheduler, a FAIL with
# no retry left) when nobody is there to decide. Its last reviewed attempt is accepted as `accept`
# would, with the reviewer's findings as known issues, and marked PASS for the caller to merge (the
# scheduler, or `retry`, merges a PASS the way it merges any). Refused, leaving the task as it was,
# unless the policy accepts, a reviewer judged the attempt (a verdict in qa.last, or in the findings that
# a retry was sent and changed nothing for), the reviewed work is exactly what is on disk, and the tests
# it affects (.forge/verify-subset) do not fail. 0 when accepted.
forge_policy_accept() { # forge_policy_accept <plan> <id>
  local PLAN="$1" id="$2" tdir="$1/tasks/$2" st why REPO run_id wt br sha attempt when body n review home
  forge_on_decision_has "$PLAN" accept || return 1
  [ ! -s "$tdir/sub.waiting" ] || return 1
  st="$(task_status "$PLAN" "$id")"
  case "$st" in
    NEEDS_DECISION)
      case "$(decision_from "$tdir")" in FAIL|UNKNOWN) ;; *) return 1 ;; esac
      why="it stopped for a decision ($(sed -n '1s/^reasons: //p' "$tdir/decision.md" 2>/dev/null))" ;;
    FAIL) why="it failed review with no automatic retry left" ;;
    *) return 1 ;;
  esac
  review="$tdir/qa.last"
  if [ -e "$tdir/noretry" ] && [ "$(cat "$tdir/retry_findings.source" 2>/dev/null)" = review ] \
     && cmp -s "$tdir/retry_findings.commit" "$tdir/reviewed.commit"; then review="$tdir/retry_findings.md"; fi
  case "$(forge_verdict "$review" 2>/dev/null)" in PASS|FAIL) ;; *)
    note "$id: --on-decision accept: no reviewer verdict on its last attempt to accept; it stays $st"; return 1 ;;
  esac
  home="$(repos_task_home "$PLAN" "$id")"
  [ -s "$home/wt_root" ] && [ -s "$PLAN/run_id" ] && [ -s "$home/repo" ] || return 1
  REPO="$(cat "$home/repo")"; run_id="$(cat "$PLAN/run_id")"
  wt="$(cat "$home/wt_root")/$id"; br="forge/$run_id/$id"
  if [ ! -s "$tdir/reviewed.commit" ] || [ ! -s "$tdir/source.fingerprint" ] || [ ! -e "$wt/.git" ] \
     || [ "$(git -C "$REPO" rev-parse --verify --quiet "refs/heads/$br" 2>/dev/null)" != "$(cat "$tdir/reviewed.commit")" ] \
     || [ "$(forge_fingerprint "$wt" 2>/dev/null)" != "$(cat "$tdir/source.fingerprint")" ]; then
    note "$id: --on-decision accept: its work changed since its last review, so there is no reviewed attempt to accept; it stays $st"
    return 1
  fi
  sha="$(cat "$tdir/reviewed.commit")"
  # Nobody reads the findings before this merge, so the tests the attempt affects must still pass: an
  # attempt that breaks one (balqa's pandas-ai, whose last attempt broke an existing test) waits for a
  # person instead. Needs .forge/verify-subset; without it the end-of-run verification is the check.
  if ! forge_accept_tests "$PLAN" "$tdir" "$REPO" "$sha"; then
    if [ -f "$tdir/decision.md" ] && ! grep -q '^## Not accepted unattended' "$tdir/decision.md"; then
      { echo; echo "## Not accepted unattended"; echo
        echo "--on-decision accept did not merge the last reviewed attempt: the tests it affects fail on it and pass on its base."
        echo "See tasks/$id/accept.tests.md."; } >> "$tdir/decision.md"
    fi
    note "$id: --on-decision accept: the tests this attempt affects fail on it and pass on its base, so forge does not accept it (see $tdir/accept.tests.md); it stays $st"
    return 1
  fi
  attempt="$(cat "$tdir/attempt" 2>/dev/null || echo 0)"
  when="$(date '+%Y-%m-%dT%H:%M:%S%z')"
  body="$(plans_reviewer_text "$tdir" FAIL)"
  n="$(printf '%s\n' "$body" | grep -c '^- ')"
  {
    if [ -s "$tdir/known_issues.md" ]; then cat "$tdir/known_issues.md"; echo; fi
    echo "## Accepted by forge's unattended policy (--on-decision accept), not by a person"
    echo
    echo "Why: $why, and nobody was there to decide."
    echo "Accepted on $when (task $id, attempt $attempt, reviewed commit ${sha:0:12})."
    echo "The reviewer's reply follows, copied from tasks/$id/qa.last. None of it was fixed."
    forge_repair_unread_line "$tdir"
    echo
    [ -z "$body" ] || printf '%s\n' "$body"
    [ "$n" != 0 ] || { echo; echo "- [FAIL] the reviewer left no itemised findings; read tasks/$id/qa.last"; }
  } > "$tdir/.known_issues.new" && mv "$tdir/.known_issues.new" "$tdir/known_issues.md" \
    || { rm -f "$tdir/.known_issues.new"; note "$id: --on-decision accept: could not write known_issues.md; it stays $st"; return 1; }
  {
    echo "task=$id"
    echo "status=FAIL"
    echo "reason=--on-decision accept: $why"
    echo "by=forge"
    echo "policy=on-decision"
    echo "at=$when"
    echo "epoch=$(date +%s)"
    echo "attempt=$attempt"
    echo "reviewed_commit=$sha"
  } > "$tdir/accepted.by"
  forge_dataset_event decision --dir "$PLAN" --task "$id" --set choice=accept --set "reason=--on-decision accept: $why" \
    --set "attempt=$attempt" --set by=auto
  rm -f "$tdir/decision.md" "$tdir/decision.from"
  echo PASS > "$tdir/status"
  note "$id: accepted by --on-decision accept ($why); its reviewer's findings are known issues in $tdir/known_issues.md"
  return 0
}

# Whether --on-decision accepted a task of <plan> since <epoch> (this run's start).
forge_policy_accepted_since() { # forge_policy_accepted_since <plan> <epoch>
  local id at
  for id in $(all_ids "$1/tasks.tsv"); do
    grep -qx 'by=forge' "$1/tasks/$id/accepted.by" 2>/dev/null || continue
    at="$(sed -n 's/^epoch=//p' "$1/tasks/$id/accepted.by" | head -1)"
    awk -v at="${at:-0}" -v since="${2:-0}" 'BEGIN { exit !(at + 0 >= int(since + 0)) }' && return 0
  done
  return 1
}

# --- combine --------------------------------------------------------------------
# Every source plan is locked for the whole operation (a concurrent run would move the
# very integration branch being merged). The lock is taken by re-exec, like the router's
# own lock for run/retry/integrate, so the file descriptors stay open for bash.
PLANS_LOCK_PY='
import os, sys
script, count = sys.argv[1], int(sys.argv[2])
_scripts = os.path.dirname(os.path.abspath(script))
if _scripts not in sys.path:
    sys.path.insert(0, _scripts)
import forge_flock as fcntl
import forge_proc
held = []
for path in sys.argv[3:3 + count]:
    try:
        handle = open(path, "a")
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError as error:
        sys.stderr.write("forge: plan %s is locked by another forge command (%s); wait for it to finish\n"
                         % (os.path.dirname(path), error))
        sys.exit(3)
    os.set_inheritable(handle.fileno(), True)
    held.append(handle)
env = dict(os.environ, FORGE_COMBINE_LOCKED="1")
forge_proc.exec_or_exit(forge_proc.bash_cmd(script, "combine", *sys.argv[3 + count:]), env=env, inherit_fds=True)
'

plans_predict_conflict() { # 0 merges cleanly, 1 would conflict, 2 cannot tell (git before 2.38)
  git -C "$1" merge-tree --write-tree "$2" "$3" >/dev/null 2>&1
  case "$?" in 0) return 0 ;; 1) return 1 ;; *) return 2 ;; esac
}

do_combine() {
  local orig=("$@") NEW="" VERIFY="" DRY=0 SRC=() p f i n id d
  [ $# -ge 1 ] || die "usage: forge-parallel.sh combine <new-plan> <plan-a> <plan-b> [<plan>...] [--verify <command>] [--dry-run]"
  NEW="$1"; shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --verify) [ -n "${2:-}" ] || die "combine: --verify needs a command"; VERIFY="$2"; shift 2 ;;
      --dry-run) DRY=1; shift ;;
      -*) die "combine: unknown option '$1'" ;;
      *) SRC+=("$1"); shift ;;
    esac
  done
  [ "${#SRC[@]}" -ge 2 ] || die "combine needs at least two source plans to combine (got ${#SRC[@]})" 3
  NEW="$(plans_abs "$NEW")"

  local norm=() seen=""
  for p in "${SRC[@]}"; do
    [ -d "$p" ] || die "combine: plan dir '$p' does not exist" 3
    p="$(cd "$p" && pwd)"
    [ -f "$p/tasks.tsv" ] || die "combine: '$p' is not a forge plan (no tasks.tsv)" 3
    [ "$p" != "$NEW" ] || die "combine: the new plan cannot be one of its sources" 3
    # The subtasks of a split task (#153) merge into that task; they are not a plan to combine.
    ! forge_is_sub_plan "$p" || die "combine: '$p' holds the subtasks of a split task: its work merges into that task, not into a combined plan" 3
    ! repos_several "$p" || die "combine: '$p' works in several repositories ($(repos_each "$p" | tr '\n' ' ' | sed 's/ $//')), and plans are put together in one repository alone. A plan can go on from it instead: plan --after $p" 3
    case "$seen" in *"|$p|"*) die "combine: plan '$p' is listed twice" 3 ;; esac
    seen="$seen|$p|"
    norm+=("$p")
  done
  SRC=("${norm[@]}")
  if [ "$DRY" != 1 ]; then
    forge_need_writing "$NEW"
    forge_need_writing_for "${SRC[0]}"
  fi

  if [ "${FORGE_COMBINE_LOCKED:-}" != 1 ]; then
    local locks=()
    for p in "${SRC[@]}"; do locks+=("$p/schedule.lock"); done
    exec python3 -c "$PLANS_LOCK_PY" "$SELF" "${#SRC[@]}" "${locks[@]}" "${orig[@]}"
  fi

  # --- every precondition, before anything is created -------------------------------
  local REPO="" repo_i rid wtr acc br wt tip
  local S_RUN=() S_TIP=() S_NAME=()
  for p in "${SRC[@]}"; do
    for f in repo run_id wt_root accepted.integration; do
      [ -s "$p/$f" ] || die "plan '$p' has no $f: it never ran far enough to have integration state to combine" 3
    done
    repo_i="$(cat "$p/repo")"
    [ -d "$repo_i" ] || die "plan '$p': its repository '$repo_i' does not exist" 3
    repo_i="$(cd "$repo_i" && pwd -P)"
    if [ -z "$REPO" ]; then REPO="$repo_i"
    elif [ "$repo_i" != "$REPO" ]; then
      die "plans from different repositories cannot be combined: '${SRC[0]}' is in $REPO but '$p' is in $repo_i" 3
    fi
    rid="$(cat "$p/run_id")"; wtr="$(cat "$p/wt_root")"; acc="$(cat "$p/accepted.integration")"
    br="forge/$rid-integration"; wt="$wtr/_integration"
    tip="$(git -C "$REPO" rev-parse --verify --quiet "refs/heads/$br^{commit}")" \
      || die "plan '$p': integration branch $br does not exist" 3
    [ "$tip" = "$acc" ] \
      || die "plan '$p': $br is at $(plans_short "$tip") but the run accepted $(plans_short "$acc"); it changed outside forge, so it is not safe to combine" 3
    [ -e "$wt/.git" ] || die "plan '$p': its integration worktree $wt is missing" 3
    [ "$(git -C "$wt" rev-parse HEAD 2>/dev/null)" = "$tip" ] \
      || die "plan '$p': its integration worktree $wt is not at the accepted tip" 3
    [ -z "$(git -C "$wt" status --porcelain -- . ':(exclude).forge' 2>/dev/null)" ] \
      || die "plan '$p': its integration worktree $wt has uncommitted changes; commit or discard them first" 3
    [ -z "$(awk -F'\t' '!/^#/ && NF && NF!=7 {print $1}' "$p/tasks.tsv")" ] \
      || die "plan '$p': tasks.tsv must have exactly seven columns" 3
    S_RUN+=("$rid"); S_TIP+=("$tip"); S_NAME+=("$(basename "$p")")
  done

  # The new plan's own names are checked before the sources' contents: they are the
  # cheapest refusal and the one most often caused by a typo.
  local NEWRID NEWWTR NEWBR NEWINT repo_text
  repo_text="$(cat "${SRC[0]}/repo")"
  NEWRID="$(plans_run_id "$NEW")"
  NEWWTR="$(plans_wt_root_for "$repo_text" "$NEWRID")"
  NEWBR="forge/$NEWRID-integration"; NEWINT="$NEWWTR/_integration"
  plans_target_checks "$REPO" "$NEW" "$NEWRID" "$NEWWTR"

  local owners="" owner
  n="${#SRC[@]}"; i=0
  while [ "$i" -lt "$n" ]; do
    for id in $(all_ids "${SRC[$i]}/tasks.tsv"); do
      owner="$(printf '%s' "$owners" | awk -F'\t' -v id="$id" '$1==id {print $2; exit}')"
      [ -z "$owner" ] || die "duplicate task id '$id': it is in both '$owner' and '${SRC[$i]}'; ids must be unique across the plans being combined" 3
      owners="$owners$id$(printf '\t')${SRC[$i]}
"
    done
    i=$((i+1))
  done
  i=0
  while [ "$i" -lt "$n" ]; do
    for id in $(all_ids "${SRC[$i]}/tasks.tsv"); do
      for d in $(field "${SRC[$i]}/tasks.tsv" "$id" deps | tr ',' ' '); do
        [ "$d" = - ] && continue
        printf '%s' "$owners" | awk -F'\t' -v d="$d" '$1==d {f=1} END {exit !f}' \
          || die "plan '${SRC[$i]}': task '$id' depends on '$d', which is in none of the plans being combined" 3
      done
    done
    i=$((i+1))
  done

  # Only finished work can be combined: a task that never merged has no place in the result
  # and silently dropping it would hide a failure.
  local left="" st
  i=0
  while [ "$i" -lt "$n" ]; do
    for id in $(all_ids "${SRC[$i]}/tasks.tsv"); do
      st="$(task_status "${SRC[$i]}" "$id")"
      [ "$st" = MERGED ] || left="$left
  ${S_NAME[$i]}: $id ($st)"
    done
    i=$((i+1))
  done
  [ -z "$left" ] || die "tasks left behind: every task of every source plan must be MERGED before plans are combined.$left
Retry or accept them (or split them off into their own plan) first." 3

  # The base the new plan's whole-run review diffs from: the oldest base of any source.
  local bases="" b
  i=0
  while [ "$i" -lt "$n" ]; do
    b="$(cat "${SRC[$i]}/integration.base" 2>/dev/null)"
    [ -n "$b" ] || b="$(git -C "$REPO" merge-base "${S_TIP[$i]}" HEAD 2>/dev/null)"
    [ -z "$b" ] || bases="$bases $b"
    i=$((i+1))
  done
  local newbase=""
  [ -z "$bases" ] || newbase="$(git -C "$REPO" merge-base --octopus $bases 2>/dev/null)"

  local ntasks=0
  for p in "${SRC[@]}"; do ntasks=$((ntasks + $(all_ids "$p/tasks.tsv" | wc -l | tr -d ' '))); done

  if [ "$DRY" = 1 ]; then
    echo "combine: would create plan $NEW (run forge/$NEWRID) from $n plans, $ntasks tasks, all MERGED"
    echo "  integration branch $NEWBR at $(plans_short "${S_TIP[0]}") (${S_NAME[0]}), worktree $NEWINT"
    i=1
    while [ "$i" -lt "$n" ]; do
      echo "  then git merge --no-ff ${S_NAME[$i]} ($(plans_short "${S_TIP[$i]}"))"
      i=$((i+1))
    done
    i=0
    while [ "$i" -lt "$n" ]; do
      local j=$((i+1))
      while [ "$j" -lt "$n" ]; do
        plans_predict_conflict "$REPO" "${S_TIP[$i]}" "${S_TIP[$j]}"
        case "$?" in
          0) echo "  merge check: ${S_NAME[$i]} and ${S_NAME[$j]} merge cleanly" ;;
          1) echo "  merge check: ${S_NAME[$i]} and ${S_NAME[$j]} WOULD CONFLICT; the real run would stop with exit 6" ;;
          *) echo "  merge check: ${S_NAME[$i]} and ${S_NAME[$j]}: git cannot tell before the merge (2.38 and newer can)" ;;
        esac
        j=$((j+1))
      done
      i=$((i+1))
    done
    echo "  tasks:$(for p in "${SRC[@]}"; do for id in $(all_ids "$p/tasks.tsv"); do printf ' %s' "$id"; done; done)"
    if [ -n "$VERIFY" ]; then echo "  verify: $VERIFY"; fi
    echo "(dry run — nothing created or changed)"
    return 0
  fi

  # --- build ----------------------------------------------------------------------
  plans_reset_undo
  PLANS_U_REPO="$REPO"; PLANS_U_PLAN="$NEW"; PLANS_U_WTR="$NEWWTR"
  trap 'plans_undo; exit 130' HUP INT TERM
  if [ -d "$NEW" ]; then PLANS_U_PLAN_NEW=0
  else mkdir -p "$NEW" || { plans_undo; die "could not create '$NEW'" 3; }; PLANS_U_PLAN_NEW=1
  fi
  if [ -d "$NEWWTR" ]; then PLANS_U_WTR_NEW=0
  else mkdir -p "$NEWWTR" || { plans_undo; die "could not create '$NEWWTR'" 3; }; PLANS_U_WTR_NEW=1
  fi
  plans_make_integration "$REPO" "$NEWBR" "${S_TIP[0]}" "$NEWINT" \
    || { plans_undo; die "could not create $NEWBR and its worktree: $PLANS_U_WHY" 3; }

  local mlog="$NEW/.merge.log" files merged_names="${S_NAME[0]}"
  i=1
  while [ "$i" -lt "$n" ]; do
    if ! forge_git -C "$NEWINT" -c user.name=forge -c user.email=forge@local \
         merge --no-ff -m "forge: combine ${S_NAME[$i]}" "${S_TIP[$i]}" > "$mlog" 2>&1; then
      files="$(git -C "$NEWINT" diff --name-only --diff-filter=U 2>/dev/null | tr '\n' ' ')"
      git -C "$NEWINT" merge --abort >/dev/null 2>&1
      local why; why="$(tail -3 "$mlog" 2>/dev/null | tr '\n' ' ')"
      # Recorded before the rollback deletes the new plan: two plans whose work collides
      # is a coupling label nothing else keeps.
      forge_dataset_event combine_conflict --dir "${SRC[0]}" --set new_plan="$NEW" \
        --set plans="${SRC[*]}" --set failed="${S_NAME[$i]}" --set into="$merged_names" --set conflicts="$files"
      plans_undo
      trap - HUP INT TERM
      if [ -n "$files" ]; then
        die "plans conflict: '${S_NAME[$i]}' cannot be merged with $merged_names (conflicting files: $files). Nothing was created; split the overlapping work into one plan or run it in sequence." 6
      fi
      die "merging '${S_NAME[$i]}' into $merged_names failed: $why Nothing was created." 6
    fi
    merged_names="$merged_names + ${S_NAME[$i]}"
    i=$((i+1))
  done
  rm -f "$mlog"

  local ok=1 tsv="$NEW/tasks.tsv"
  {
    printf '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
    for p in "${SRC[@]}"; do awk -F'\t' '!/^#/ && NF' "$p/tasks.tsv"; done
  } > "$tsv" || ok=0
  printf '%s\n' "$repo_text" > "$NEW/repo" || ok=0
  # The same repository as the first source, so its identity carries over (none when it has none).
  # Best effort: a copy that fails leaves no file and never fails the combine.
  [ ! -f "${SRC[0]}/repo.identity" ] || cp -p "${SRC[0]}/repo.identity" "$NEW/repo.identity" 2>/dev/null || rm -f "$NEW/repo.identity"
  forge_note_origin "$NEW" "${SRC[0]}"
  printf '%s\n' "$NEWRID" > "$NEW/run_id" || ok=0
  printf '%s\n' "$NEWWTR" > "$NEW/wt_root" || ok=0
  git -C "$NEWINT" rev-parse HEAD > "$NEW/accepted.integration" || ok=0
  [ -z "$newbase" ] || printf '%s\n' "$newbase" > "$NEW/integration.base"
  for p in "${SRC[@]}"; do [ ! -s "$p/adoptions.tsv" ] || cat "$p/adoptions.tsv" >> "$NEW/adoptions.tsv" || ok=0; done
  for p in "${SRC[@]}"; do
    for id in $(all_ids "$p/tasks.tsv"); do
      plans_copy_taskdir "$p/tasks/$id" "$NEW/tasks/$id" || ok=0
    done
  done
  [ "$ok" = 1 ] || { plans_undo; trap - HUP INT TERM; die "could not write the combined plan" 3; }

  # Options: a plan-wide choice carries over when every source made it identically; the
  # permission flags, session continuation, pre-review tests and review fixes only when every source chose them.
  local goals="" g
  for p in "${SRC[@]}"; do
    if [ -s "$p/goal.txt" ]; then g="$(tr '\n' ' ' < "$p/goal.txt" | sed 's/  *$//')"; else g="$(basename "$p")"; fi
    if [ -z "$goals" ]; then goals="$g"; else goals="$goals + $g"; fi
  done
  printf '%s\n' "$goals" > "$NEW/goal.txt"
  for f in no_ripwire no_memory; do
    for p in "${SRC[@]}"; do [ -f "$p/$f" ] && { : > "$NEW/$f"; break; }; done
  done
  local all same
  for f in yolo_dwarf yolo_qa; do
    all=1; for p in "${SRC[@]}"; do [ -f "$p/$f" ] || all=0; done
    [ "$all" = 1 ] && : > "$NEW/$f"
  done
  # Same gate as the permission flags. The file holds `on`, which is what `plan` writes
  # and what the dataset records; readers only test that the file exists.
  for f in reviewer_session implementer_session; do
    all=1; for p in "${SRC[@]}"; do [ -f "$p/$f" ] || all=0; done
    [ "$all" = 1 ] && printf '%s\n' on > "$NEW/$f"
  done
  for f in pre_review_tests review_fixes; do
    all=1; for p in "${SRC[@]}"; do [ -f "$p/$f" ] || all=0; done
    [ "$all" = 1 ] && : > "$NEW/$f"
  done
  all=1; for p in "${SRC[@]}"; do [ -f "$p/setup_before_verify" ] || all=0; done
  [ "$all" = 1 ] && printf '%s\n' on > "$NEW/setup_before_verify"
  for f in qa_threshold qa_test_minutes timeout verify_retries verify_parallel pre_review_parallel fast retry_per_model; do
    same=1
    for p in "${SRC[@]}"; do
      if [ ! -f "$p/$f" ] || ! cmp -s "$p/$f" "${SRC[0]}/$f"; then same=0; fi
    done
    if [ "$same" = 1 ]; then cp -p "${SRC[0]}/$f" "$NEW/$f"
    else
      for p in "${SRC[@]}"; do
        if [ -f "$p/$f" ]; then note "the plans do not agree on $f; the combined plan leaves it unset"; break; fi
      done
    fi
  done
  # A frozen profile (#48) carries over when every source froze the same one: its name, level and
  # body (the time it was frozen and the flags that replaced a value do not tell profiles apart).
  same=1
  for p in "${SRC[@]}"; do
    [ -f "$p/profile.json" ] && python3 -c '
import json, sys
def key(path):
    data = json.load(open(path))
    return [data.get(k) for k in ("name", "level", "body")]
sys.exit(0 if key(sys.argv[1]) == key(sys.argv[2]) else 1)' "$p/profile.json" "${SRC[0]}/profile.json" 2>/dev/null || same=0
  done
  if [ "$same" = 1 ]; then cp -p "${SRC[0]}/profile.json" "$NEW/profile.json"
  else
    for p in "${SRC[@]}"; do
      if [ -f "$p/profile.json" ]; then note "the plans do not agree on profile.json; the combined plan leaves it unset"; break; fi
    done
  fi
  # The integration worktree needs a setup step to build and test the combined result, and
  # no task is ever dispatched here, so the first source's is as good as any.
  for p in "${SRC[@]}"; do [ -s "$p/setup_cmd" ] && { cp -p "$p/setup_cmd" "$NEW/setup_cmd"; break; }; done
  if [ -n "$VERIFY" ]; then printf '%s' "$VERIFY" > "$NEW/verify_cmd"
  else
    # The first source that declares verification gives it: its lanes, else its command.
    for p in "${SRC[@]}"; do
      if verify_lanes_present "$p/verify.d"; then cp -Rp "$p/verify.d" "$NEW/verify.d"; break; fi
      [ -s "$p/verify_cmd" ] && { cp -p "$p/verify_cmd" "$NEW/verify_cmd"; break; }
    done
  fi
  for f in dwarf-routing.json fractal-routing.json jev-selection.json; do
    for p in "${SRC[@]}"; do [ -f "$p/$f" ] && { cp -p "$p/$f" "$NEW/$f"; break; }; done
  done
  {
    i=0
    while [ "$i" -lt "$n" ]; do
      printf '%s\t%s\t%s\n' "${SRC[$i]}" "${S_RUN[$i]}" "${S_TIP[$i]}"
      i=$((i+1))
    done
  } > "$NEW/combined-from.txt"

  compute_waves "$NEW"
  write_results "$NEW"
  trap - HUP INT TERM
  # The integration worktree validates the combined result, so it needs what a task
  # worktree gets: whatever setup the repository asks for. Never fatal.
  mkdir -p "$NEW/tasks/_integration"
  run_worktree_setup "$NEW" "$repo_text" "$NEWINT" "$NEW/tasks/_integration" _integration
  forge_worktree_event created "$NEW" "$repo_text" "$NEWINT" "$NEWBR" integration

  echo "combined $n plans into $NEW (run forge/$NEWRID): $ntasks tasks, all MERGED"
  echo "integration branch: $NEWBR at $(plans_short "$(cat "$NEW/accepted.integration")")"
  i=0
  while [ "$i" -lt "$n" ]; do
    echo "  from ${S_NAME[$i]}: $(all_ids "${SRC[$i]}/tasks.tsv" | tr '\n' ' ')"
    i=$((i+1))
  done
  echo "task branches keep their original names (forge/<original run>/<task>); results.tsv shows the new run id."
  echo "next: forge-parallel.sh run $NEW        (verification only; no model is called)"
  echo "      forge-parallel.sh integrate $NEW --approved"
  return 0
}

# --- split ----------------------------------------------------------------------
# Moves some tasks of a plan, with their branches, worktrees and saved review state, into
# a new plan that can run on its own. Copy first, delete last: until the new plan is fully
# written the source is untouched, and any failure on the way puts the moved worktrees and
# branches back.
do_split() {
  local PLAN="${1:?split needs a plan dir}" NEW="" LIST="" DRY=0 id f PICKED
  shift
  [ $# -ge 1 ] && [ "${1#-}" = "$1" ] || die "usage: forge-parallel.sh split <plan-dir> <new-plan> --tasks <id,id> [--dry-run]"
  NEW="$1"; shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --tasks) [ -n "${2:-}" ] || die "split: --tasks needs a comma-separated list of task ids"; LIST="$2"; shift 2 ;;
      --dry-run) DRY=1; shift ;;
      *) die "split: unknown option '$1'" ;;
    esac
  done
  [ -n "$LIST" ] || die "split needs --tasks <id,id>: the tasks to move into the new plan"
  NEW="$(plans_abs "$NEW")"
  [ "$NEW" != "$PLAN" ] || die "split: the new plan cannot be the source plan" 3

  local T="$PLAN/tasks.tsv" SEL=" "
  [ -s "$T" ] || die "no tasks.tsv in '$PLAN'" 3
  for id in $(printf '%s' "$LIST" | tr ',' ' '); do
    has_id "$T" "$id" || die "task '$id' is not in this plan" 3
    case "$SEL" in *" $id "*) ;; *) SEL="$SEL$id " ;; esac
  done
  PICKED="$(printf '%s' "$SEL" | sed 's/^ *//; s/ *$//')"

  # A plan made with Fractal (removed in forge 0.23) kept each task's state under paths of its own
  # runtime: its tasks cannot be moved to a plan that runs.
  forge_refuse_fractal_run "$PLAN" split
  ! repos_several "$PLAN" || die "split: '$PLAN' works in several repositories ($(repos_each "$PLAN" | tr '\n' ' ' | sed 's/ $//')), and its tasks stay together: only the tasks of a plan in one repository can move to another plan" 3
  # #153: a split task's subtasks are a plan under this run's id, on its branches. They stay with
  # the run: neither they nor the task they belong to move to another plan.
  ! forge_is_sub_plan "$PLAN" || die "split: '$PLAN' holds the subtasks of a split task; they stay with that task" 3
  for id in $PICKED; do
    ! forge_is_split "$PLAN" "$id" || die "split: task '$id' is split into subtasks ($PLAN/tasks/$id/sub), which stay with this run; it cannot move to another plan" 3
  done
  for f in repo run_id wt_root accepted.integration; do
    [ -s "$PLAN/$f" ] || die "plan has no $f: it has not run far enough to split ('run' it first)" 3
  done
  local REPO repo_text run_id old_wtr acc
  repo_text="$(cat "$PLAN/repo")"; run_id="$(cat "$PLAN/run_id")"
  old_wtr="$(cat "$PLAN/wt_root")"; acc="$(cat "$PLAN/accepted.integration")"
  [ -d "$repo_text" ] || die "the plan's repository '$repo_text' does not exist" 3
  REPO="$(cd "$repo_text" && pwd -P)"
  git -C "$REPO" rev-parse --verify --quiet "$acc^{commit}" >/dev/null \
    || die "the accepted integration commit $acc is not in $REPO" 3

  # Per selected task: what it is, and whether it may move.
  local st dep dst others=0
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) others=$((others+1)) ;; esac
  done
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) continue ;; esac
    st="$(task_status "$PLAN" "$id")"
    case "$st" in
      MERGED) die "task '$id' is MERGED: its work is already in the integration branch and cannot move to another plan" 3 ;;
      RUNNING) die "task '$id' is RUNNING (or a run was killed); 'forge-parallel.sh run $PLAN' settles it first" 3 ;;
    esac
  done
  # Closed under dependents: a task left behind may not depend on a task that moves away.
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) continue ;; esac
    for dep in $(field "$T" "$id" deps | tr ',' ' '); do
      case "$SEL" in *" $dep "*) die "task '$id' stays behind but depends on '$dep', which is being moved; include '$id' in --tasks (or leave '$dep' too)" 3 ;; esac
    done
  done
  # A moved task may depend on merged work (the new integration branch already has it),
  # but not on a task that is neither moving with it nor merged.
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) continue ;; esac
    for dep in $(field "$T" "$id" deps | tr ',' ' '); do
      [ "$dep" = - ] && continue
      case "$SEL" in *" $dep "*) continue ;; esac
      dst="$(task_status "$PLAN" "$dep")"
      [ "$dst" = MERGED ] || die "task '$id' depends on '$dep', which is not merged (status $dst) and is not being moved; move '$dep' too or finish it first" 3
    done
  done
  # A review group is reviewed as one: it moves whole or stays whole (a review=task group is cut).
  if [ -f "$PLAN/groups.tsv" ]; then
    local groups_err
    groups_err="$(plans_groups_py check "$PLAN" "$PLAN" "$PICKED" 2>&1)" \
      || die "split: ${groups_err:-groups.tsv could not be read}" 3
  fi
  local STAYS=""   # built in a loop: bash 3.2 cannot parse a `case` inside $( )
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) STAYS="$STAYS $id" ;; esac
  done
  [ "$others" -gt 0 ] || die "that selection is every task in the plan: nothing would stay behind. Choose a subset, or just use a new plan directory" 3

  local NEWRID NEWWTR NEWBR NEWINT
  NEWRID="$(plans_run_id "$NEW")"
  NEWWTR="$(plans_wt_root_for "$repo_text" "$NEWRID")"
  NEWBR="forge/$NEWRID-integration"; NEWINT="$NEWWTR/_integration"
  plans_target_checks "$REPO" "$NEW" "$NEWRID" "$NEWWTR"

  if [ "$DRY" = 1 ]; then
    echo "split: would move $PICKED from $PLAN to a new plan $NEW (run forge/$NEWRID)"
    echo "  integration branch $NEWBR at $(plans_short "$acc"), worktree $NEWINT"
    for id in $(all_ids "$T"); do
      case "$SEL" in *" $id "*) ;; *) continue ;; esac
      echo "  $id ($(task_status "$PLAN" "$id")): branch forge/$run_id/$id -> forge/$NEWRID/$id; worktree $old_wtr/$id -> $NEWWTR/$id"
    done
    echo "  stays in $PLAN:$STAYS"
    echo "(dry run — nothing created or changed)"
    return 0
  fi

  # --- copy ------------------------------------------------------------------------
  plans_reset_undo
  PLANS_U_REPO="$REPO"; PLANS_U_PLAN="$NEW"; PLANS_U_WTR="$NEWWTR"
  trap 'plans_undo; exit 130' HUP INT TERM
  if [ -d "$NEW" ]; then PLANS_U_PLAN_NEW=0
  else mkdir -p "$NEW" || { plans_undo; die "could not create '$NEW'" 3; }; PLANS_U_PLAN_NEW=1
  fi
  if [ -d "$NEWWTR" ]; then PLANS_U_WTR_NEW=0
  else mkdir -p "$NEWWTR" || { plans_undo; die "could not create '$NEWWTR'" 3; }; PLANS_U_WTR_NEW=1
  fi
  plans_make_integration "$REPO" "$NEWBR" "$acc" "$NEWINT" \
    || { plans_undo; trap - HUP INT TERM; die "could not create $NEWBR and its worktree: $PLANS_U_WHY" 3; }

  local oldbr newbr oldwt newwt head_ref old_branches="" moved_wts=""
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) continue ;; esac
    oldbr="forge/$run_id/$id"; newbr="forge/$NEWRID/$id"
    oldwt="$old_wtr/$id"; newwt="$NEWWTR/$id"
    git -C "$REPO" show-ref --verify --quiet "refs/heads/$oldbr" || continue   # never ran
    git -C "$REPO" branch "$newbr" "$oldbr" >/dev/null 2>&1 \
      || { plans_undo; trap - HUP INT TERM; die "could not create branch $newbr" 3; }
    plans_journal branch "$newbr" ""
    old_branches="$old_branches $oldbr"
    if [ -e "$oldwt/.git" ]; then
      head_ref="$(git -C "$oldwt" symbolic-ref -q HEAD 2>/dev/null)"
      forge_worktree_forget "$REPO" "$newwt"
      git -C "$REPO" worktree move "$oldwt" "$newwt" >/dev/null 2>&1 \
        || { plans_undo; trap - HUP INT TERM; die "could not move worktree $oldwt to $newwt" 3; }
      plans_journal move "$oldwt" "$newwt"
      moved_wts="$moved_wts $id"
      # Same commit, same index, same working tree: only the name HEAD points at changes.
      if [ "$head_ref" = "refs/heads/$oldbr" ]; then
        git -C "$newwt" symbolic-ref HEAD "refs/heads/$newbr" >/dev/null 2>&1 \
          || { plans_undo; trap - HUP INT TERM; die "could not switch $newwt to branch $newbr" 3; }
        plans_journal head "$newwt" "$oldbr"
      fi
    fi
  done

  # --- write the new plan -----------------------------------------------------------
  local ok=1
  {
    printf '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
    # Dependencies on merged tasks are satisfied by the new integration branch and are
    # dropped; dependencies between moved tasks are kept.
    awk -F'\t' -v OFS='\t' -v ids="$SEL" '
      /^#/ || !NF { next }
      index(ids, " " $1 " ") {
        n = split($2, d, ","); out = ""
        for (i = 1; i <= n; i++)
          if (d[i] != "" && d[i] != "-" && index(ids, " " d[i] " "))
            out = out (out == "" ? "" : ",") d[i]
        $2 = (out == "" ? "-" : out); print
      }' "$T"
  } > "$NEW/tasks.tsv" || ok=0
  printf '%s\n' "$repo_text" > "$NEW/repo" || ok=0
  # Best effort, as in combine: a copy that fails leaves no file and never fails the split.
  [ ! -f "$PLAN/repo.identity" ] || cp -p "$PLAN/repo.identity" "$NEW/repo.identity" 2>/dev/null || rm -f "$NEW/repo.identity"
  forge_note_origin "$NEW" "$PLAN"
  printf '%s\n' "$NEWRID" > "$NEW/run_id" || ok=0
  printf '%s\n' "$NEWWTR" > "$NEW/wt_root" || ok=0
  printf '%s\n' "$acc" > "$NEW/accepted.integration" || ok=0
  [ ! -s "$PLAN/adoptions.tsv" ] || cp -p "$PLAN/adoptions.tsv" "$NEW/adoptions.tsv" || ok=0
  [ ! -s "$PLAN/integration.base" ] || cp -p "$PLAN/integration.base" "$NEW/integration.base" || ok=0
  [ ! -s "$PLAN/goal.txt" ] || cp -p "$PLAN/goal.txt" "$NEW/goal.txt" || ok=0
  for f in $PLANS_OPTION_FILES; do
    [ ! -e "$PLAN/$f" ] || cp -p "$PLAN/$f" "$NEW/$f" || ok=0
  done
  # The copy above brought groups.tsv whole; the new plan keeps the groups of the tasks it got.
  # tasks.tsv is written already: the frozen fingerprint is of its rows.
  [ ! -e "$PLAN/groups.tsv" ] || plans_groups_py moved "$PLAN" "$NEW" "$PICKED" >/dev/null 2>&1 || ok=0
  [ -e "$PLAN/groups.tsv" ] || rm -f "$NEW/groups.frozen"
  # The plan's verification lanes travel with it, like its --verify.
  [ ! -d "$PLAN/verify.d" ] || cp -Rp "$PLAN/verify.d" "$NEW/verify.d" || ok=0
  for id in $(all_ids "$T"); do
    case "$SEL" in *" $id "*) ;; *) continue ;; esac
    plans_copy_taskdir "$PLAN/tasks/$id" "$NEW/tasks/$id" || ok=0
  done
  { echo "split from $PLAN"; echo "run_id $run_id"; echo "tasks $PICKED"; } > "$NEW/split-from.txt" || ok=0
  [ "$ok" = 1 ] || { plans_undo; trap - HUP INT TERM; die "could not write the new plan" 3; }
  compute_waves "$NEW"
  write_results "$NEW"

  # --- delete ----------------------------------------------------------------------
  # Only now does the source lose anything. From here an interrupt must NOT undo the move:
  # the new plan is complete, and undoing it would leave the source without its rows.
  trap - HUP INT TERM
  local srctmp="$PLAN/.tasks.tsv.split" marker="$PLAN/split-$(basename "$NEW").txt"
  # The source's groups lose the moved tasks, and are frozen again, before its tasks.tsv does: the
  # members that stay have the same rows in both. A failure puts them back.
  local gbak="$PLAN/.groups.split.bak"
  if [ -e "$PLAN/groups.tsv" ]; then
    rm -rf "$gbak"; mkdir "$gbak" && cp -p "$PLAN/groups.tsv" "$gbak/groups.tsv" \
      && { [ ! -e "$PLAN/groups.frozen" ] || cp -p "$PLAN/groups.frozen" "$gbak/groups.frozen"; } \
      && plans_groups_py staying "$PLAN" "$PLAN" "$PICKED" >/dev/null 2>&1 \
      || { plans_groups_restore "$PLAN" "$gbak"; plans_undo; trap - HUP INT TERM; die "could not update the groups of '$PLAN'; nothing was moved" 3; }
  fi
  if ! awk -F'\t' -v ids="$SEL" '/^#/ || !NF {print; next} index(ids, " " $1 " ") {next} {print}' "$T" > "$srctmp" \
     || ! mv "$srctmp" "$T"; then
    rm -f "$srctmp"; plans_groups_restore "$PLAN" "$gbak"; plans_undo; trap - HUP INT TERM
    die "could not update '$T'; nothing was moved" 3
  fi
  rm -rf "$gbak"
  {
    echo "moved to $NEW (run forge/$NEWRID) on $(date '+%Y-%m-%dT%H:%M:%S%z')"
    for id in $PICKED; do
      printf '%s\t%s\n' "$id" "forge/$run_id/$id -> forge/$NEWRID/$id"
    done
  } > "$marker"
  for id in $PICKED; do rm -rf "$PLAN/tasks/$id"; done
  compute_waves "$PLAN"
  write_results "$PLAN"
  for oldbr in $old_branches; do
    git -C "$REPO" branch -D "$oldbr" >/dev/null 2>&1 || note "could not delete the old branch $oldbr; it is harmless, delete it by hand"
  done
  mkdir -p "$NEW/tasks/_integration"
  run_worktree_setup "$NEW" "$repo_text" "$NEWINT" "$NEW/tasks/_integration" _integration
  forge_worktree_event created "$NEW" "$repo_text" "$NEWINT" "$NEWBR" integration
  # A moved worktree is one forge removed from the old run and one it created in the new run.
  for id in $moved_wts; do
    forge_worktree_event removed "$PLAN" "$repo_text" "$old_wtr/$id" "forge/$run_id/$id" task "$id"
    forge_worktree_event created "$NEW" "$repo_text" "$NEWWTR/$id" "forge/$NEWRID/$id" task "$id"
  done

  echo "split: moved $PICKED from $PLAN to $NEW (run forge/$NEWRID)"
  echo "integration branch: $NEWBR at $(plans_short "$acc")"
  for id in $PICKED; do
    echo "  $id ($(task_status "$NEW" "$id")): forge/$NEWRID/$id   worktree $NEWWTR/$id"
  done
  echo "stays in $PLAN: $(all_ids "$T" | tr '\n' ' ')"
  echo "next: forge-parallel.sh run $NEW [--retry-failed 1]   or   forge-parallel.sh retry $NEW <task-id>"
  echo "      the two plans have separate locks and integration branches; 'combine' joins them again"
  return 0
}
