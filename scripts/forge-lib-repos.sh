#!/usr/bin/env bash
# A run in several repositories: where the run keeps what of which one. scripts/forge_repos.py says how a plan looks then, and
# makes and checks it. Sourced by forge-parallel.sh and forge-solo.sh; functions only.
#
# Every function here answers for an ordinary plan too, which works in one repository: its one "repository" is called `.`, and
# its home is the plan directory. So what loops over `repos_each` goes round once there, and does what it always did.

repos_several() { [ -s "$1/repos.tsv" ]; } # repos_several <plan>

# The names of a plan's repositories, one a line, the first one first. They hold no space.
repos_each() { # repos_each <plan>
  if [ -s "$1/repos.tsv" ]; then awk -F'\t' '!/^#/ && NF >= 2 && $1 != "" { print $1 }' "$1/repos.tsv"; else echo .; fi
}

repos_first() { # repos_first <plan>
  if [ -s "$1/repos.tsv" ]; then awk -F'\t' '!/^#/ && NF >= 2 && $1 != "" { print $1; exit }' "$1/repos.tsv"; else echo .; fi
}

# Where the run's state of a repository is: repo, run_id, wt_root, integration.base, accepted.integration, setup_cmd, verify_cmd and so on.
repos_home() { # repos_home <plan> <name>
  if [ "${2:-.}" = . ] || [ "$2" = "$(repos_first "$1")" ]; then printf '%s\n' "$1"; else printf '%s\n' "$1/repos/$2"; fi
}

# Where the results of its checks are (verification.*). An ordinary plan's are its own.
repos_results() { # repos_results <plan> <name>
  if [ "${2:-.}" = . ]; then printf '%s\n' "$1"; else printf '%s\n' "$1/repos/$2"; fi
}

# The repository that a task changes.
repos_of_task() { # repos_of_task <plan> <task>
  local name=""
  [ -s "$1/repos.tsv" ] || { echo .; return 0; }
  [ ! -s "$1/tasks/$2/repo.name" ] || IFS= read -r name < "$1/tasks/$2/repo.name" || true
  name="${name%$'\r'}"
  if [ -n "$name" ] && [ -d "$1/repos/$name" ]; then printf '%s\n' "$name"; else repos_first "$1"; fi
}
repos_task_home() { repos_home "$1" "$(repos_of_task "$1" "$2")"; } # repos_task_home <plan> <task>

# Every task names a repository of the plan. An ordinary plan is asked only where one of its tasks names any.
repos_check() { # repos_check <plan>
  local one="" said
  if ! repos_several "$1"; then
    for one in "$1"/tasks/*/repo.name; do [ ! -e "$one" ] || break; done
    [ -e "$one" ] || return 0
  fi
  said="$(python3 "$SKILL_DIR/scripts/forge_repos.py" check "$1" 2>&1)" || die "$said"
}

# The files of a task as names in the whole run: of the api, src/a.ts is api/src/a.ts and `.` is api. So two tasks never share a
# file across repositories, and the same comparison of paths does for both. An ordinary plan's are as the task has them.
repos_files() { # repos_files <plan> <task> <comma list>
  local name one out=""
  if ! repos_several "$1" || [ "$3" = - ]; then printf '%s\n' "$3"; return 0; fi
  name="$(repos_of_task "$1" "$2")"
  for one in $(printf '%s' "$3" | tr ',' ' '); do
    one="${one#./}"; one="${one%/}"
    case "$one" in .|'') one="$name" ;; *) one="$name/$one" ;; esac
    out="${out:+$out,}$one"
  done
  printf '%s\n' "$out"
}

repos_task_count() { # repos_task_count <plan> <name>: how many of its tasks change that repository
  local id n=0
  for id in $(all_ids "$1/tasks.tsv"); do [ "$(repos_of_task "$1" "$id")" != "$2" ] || n=$((n + 1)); done
  printf '%s\n' "$n"
}
repos_worked() { # repos_worked <plan>: how many of its repositories the tasks change
  local name n=0
  repos_several "$1" || { echo 1; return 0; }
  for name in $(repos_each "$1"); do [ "$(repos_task_count "$1" "$name")" = 0 ] || n=$((n + 1)); done
  printf '%s\n' "$n"
}
repos_tasks_words() { # repos_tasks_words <plan> <name>
  local n; n="$(repos_task_count "$1" "$2")"
  case "$n" in 0) echo "no task: read only" ;; 1) echo "1 task" ;; *) echo "$n tasks" ;; esac
}

# In front of a line that is about one repository of several; nothing in an ordinary plan.
repos_label() { [ "${1:-.}" = . ] || printf '%s: ' "$1"; } # repos_label <name>

repos_int_wt() { printf '%s/_integration\n' "$(cat "$1/wt_root" 2>/dev/null)"; } # repos_int_wt <home>

# How the plan's verification stands once one of its repositories has something new: verification.* of the plan are those of all of
# its repositories together. An ordinary plan has its own.
repos_join() { # repos_join <plan>
  ! repos_several "$1" || python3 "$SKILL_DIR/scripts/forge_repos.py" join "$1" >/dev/null || note "could not put the checks of the run's repositories together in $1"
}

# mark_verification_stale for the repository whose integration branch has moved.
repos_mark_stale() { # repos_mark_stale <plan> <name> <new tip>
  mark_verification_stale "$(repos_results "$1" "$2")" "$3"
  repos_join "$1"
}

# Files that a person's choice for the plan is kept in, and that the checks and the set-up of a further repository read from its own
# home. The commands are not among them: those are for one repository each.
REPOS_SHARED_FILES="verify_retries verify_parallel setup_before_verify no_ripwire"
repos_share_choices() { # repos_share_choices <plan>
  local name home file
  repos_several "$1" || return 0
  for name in $(repos_each "$1"); do
    home="$(repos_home "$1" "$name")"
    [ "$home" != "$1" ] || continue
    for file in $REPOS_SHARED_FILES; do
      if [ -e "$1/$file" ]; then cp -p "$1/$file" "$home/$file"; else rm -f "$home/$file"; fi
    done
  done
}

# What the person chose for each further repository, into a plan that is made after this one: a stage that follows, a combined plan.
repos_choices_copy() { # repos_choices_copy <plan> <new plan>
  local name from to file
  repos_several "$1" || return 0
  for name in $(repos_each "$1"); do
    from="$(repos_home "$1" "$name")"
    [ "$from" != "$1" ] || continue
    to="$2/repos/$name"; mkdir -p "$to" || die "could not write $to" 3
    for file in setup_cmd verify_cmd no_memory; do
      [ ! -f "$from/$file" ] || cp -p "$from/$file" "$to/$file" || die "could not write $to/$file" 3
    done
    [ ! -d "$from/verify.d" ] || cp -Rp "$from/verify.d" "$to/verify.d" || die "could not write $to/verify.d" 3
  done
}

repos_share_name() { # repos_share_name <plan>: the run has one name, which its branches carry in every repository
  local name home
  repos_several "$1" || return 0
  for name in $(repos_each "$1"); do
    home="$(repos_home "$1" "$name")"
    [ "$home" = "$1" ] || cp "$1/run_id" "$home/run_id"
  done
}

# A command that is for one of the repositories: NAME=COMMAND. Sets REPOS_AT (its home) and REPOS_CMD.
repos_command() { # repos_command <plan> <option> <value>
  local name
  REPOS_AT="$1" REPOS_CMD="$3"
  repos_several "$1" || return 0
  for name in $(repos_each "$1"); do
    case "$3" in "$name="?*) REPOS_AT="$(repos_home "$1" "$name")"; REPOS_CMD="${3#*=}"; return 0 ;; esac
  done
  die "$2: this plan works in several repositories, so say whose command it is: $2 '$(repos_first "$1")=$3' (its repositories: $(repos_each "$1" | tr '\n' ' ' | sed 's/ $//'))"
}

# Before a decision model is asked: one repository that keeps its text to itself (the privacy floor of .forge/decide.json) keeps
# the whole run's to itself, for what is asked about a run names what is in all of them.
repos_decide_env() { # repos_decide_env <plan> <repo>
  local name at="$2" path
  if repos_several "$1"; then
    for name in $(repos_each "$1"); do
      path="$(cat "$(repos_home "$1" "$name")/repo")"
      [ -f "$path/.forge/decide.json" ] || continue
      if python3 "$SKILL_DIR/scripts/forge-decide.py" status --repo "$path" --json 2>/dev/null \
           | python3 -c 'import json, sys; sys.exit((json.load(sys.stdin).get("privacy") or {}).get("floor") is not True)' 2>/dev/null; then
        at="$path"; break
      fi
    done
  fi
  forge_decide_env "$at" "$1"
}

# A split task's subtasks are a plan of their own (<plan>/tasks/<id>/sub), in the one repository of that task: what is to be known of
# the others is in the plan above it. Sets REPOS_PLAN and REPOS_NAME, which are what was given for every other plan.
repos_where() { # repos_where <plan> <name>
  local plan="$1" task
  REPOS_PLAN="$1" REPOS_NAME="$2"
  while ! repos_several "$plan"; do
    case "$plan" in */tasks/*/sub) ;; *) return 0 ;; esac
    task="${plan%/sub}"; task="${task##*/}"; plan="${plan%/tasks/*/sub}"
    if repos_several "$plan"; then REPOS_PLAN="$plan"; REPOS_NAME="$(repos_of_task "$plan" "$task")"; fi
  done
}

# The other repositories of the run, beside a worktree or a copy of one of them. In worktrees `../api` would lead nowhere, though the
# two folders stand side by side on the disk: a link of that name leads to what this run has of the api, its integration checkout
# (or the folder that <where> names for it). Nothing where they stand in different places, and nothing over a file that is there.
repos_links() { # repos_links <plan> <name> <folder> [<name>=<folder>]...
  local plan own into="$3" folder name to one
  repos_where "$1" "$2"; plan="$REPOS_PLAN" own="$REPOS_NAME"
  repos_several "$plan" || return 0
  shift 3
  mkdir -p "$into"
  while IFS=$'\t' read -r folder name; do
    name="${name%$'\r'}"
    [ -n "$folder" ] && [ -n "$name" ] || continue
    to="$(repos_int_wt "$(repos_home "$plan" "$name")")"
    for one in "$@"; do case "$one" in "$name="*) to="${one#*=}" ;; esac; done
    [ -d "$to" ] || continue
    if [ -L "$into/$folder" ] || [ ! -e "$into/$folder" ]; then
      forge_link_dir "$to" "$into/$folder" || note "$(repos_label "$own")could not link ../$folder to this run's $name: $into/$folder"
    fi
  done <<REPOS_LINKS
$(python3 "$SKILL_DIR/scripts/forge_repos.py" links "$plan" "$own" 2>/dev/null)
REPOS_LINKS
}

# In each of the run's folders of worktrees. An integrate has them lead to what it tries, and back.
repos_links_all() { # repos_links_all <plan> [<name>=<folder>]...
  local plan="$1" name root; shift
  for name in $(repos_each "$plan"); do
    root="$(cat "$(repos_home "$plan" "$name")/wt_root" 2>/dev/null)"
    [ ! -d "$root" ] || repos_links "$plan" "$name" "$root" "$@"
  done
}

# The same beside a review's copy of the repository, whose tests and whose reviewer look for `../api` as well. The copy's folder is
# the task's own, so what was put there is noted in .siblings, and forge_drop_snapshot takes it away with the copy.
repos_links_beside() { # repos_links_beside <plan> <name> <the copy> [<name>=<folder>]...
  local plan own into="${3%/*}" folder name
  repos_where "$1" "$2"; plan="$REPOS_PLAN" own="$REPOS_NAME"
  repos_several "$plan" || return 0
  shift 3
  _forge_drop_siblings "$into"
  # What the reviewer finds in the others: forge_outside.py asks it which of them has changed since.
  for name in $(repos_each "$plan"); do
    [ "$name" != "$own" ] && folder="$(git -C "$(repos_int_wt "$(repos_home "$plan" "$name")")" rev-parse --verify --quiet HEAD 2>/dev/null)" || continue
    printf '%s\t%s\n' "$name" "$folder"
  done > "$into/others.tsv"
  while IFS=$'\t' read -r folder name; do
    [ -n "$folder" ] && [ ! -e "$into/$folder" ] && [ ! -L "$into/$folder" ] && printf '%s\n' "$folder" >> "$into/.siblings"
  done <<REPOS_LINKS
$(python3 "$SKILL_DIR/scripts/forge_repos.py" links "$plan" "$own" 2>/dev/null)
REPOS_LINKS
  [ ! -s "$into/.siblings" ] || repos_links "$plan" "$own" "$into" "$@"
}

# --- a review of all of them ------------------------------------------------------
# It reads the run's repositories as one (forge_repos.py whole): a folder for each, one diff. A parts file says of which commits, and
# from which checkout come the packages that the tests need: name, base, tip and checkout, tab-separated, a line for each repository.

repos_review_deps() { # repos_review_deps <parts file> <the copy> <note file>: what forge_review_deps does for a copy of one
  local name _base _tip at
  : > "$3"
  while IFS=$'\t' read -r name _base _tip at; do
    [ -d "$2/$name" ] || continue
    forge_review_deps "$at" "$2/$name" "$3.one" "" "$2" "$name/"
    forge_review_submodules "$at" "$2/$name" "$3.one"
    { echo "In \`$name/\`:"; sed 's/^/  /' "$3.one"; } >> "$3"
  done < "$1"
  rm -f "$3.one"
}

# What the pages of each look like: the text into <out>/screens.txt, the pictures into the caller's qa_images.
repos_review_screens() { # repos_review_screens <plan> <parts file> <out>
  local name base tip at every=()
  while IFS=$'\t' read -r name base tip at; do
    [ "$base" != "$tip" ] && forge_screens_here "$1" "$at" "$name" || continue
    python3 "$SKILL_DIR/scripts/forge-screenshots.py" final "$1" "$base" "$tip" "$3" "$name" < /dev/null > "$3/screens.one" || continue
    [ -s "$3/screens.one" ] || continue
    { echo "In \`$name/\`:"; cat "$3/screens.one"; echo; } >> "$3/screens.txt"
    forge_review_images "$3/repos/$name/screens"
    every+=(${qa_images[@]+"${qa_images[@]}"})
  done < "$2"
  rm -f "$3/screens.one"
  qa_images=(${every[@]+"${every[@]}"})
}

repos_fingerprints() { # repos_fingerprints <parts file>: of each checkout
  local name _base _tip at
  while IFS=$'\t' read -r name _base _tip at; do
    printf '%s ' "$name"; forge_fingerprint "$at" || return 1
  done < "$1"
}

repos_review_note() { # repos_review_note <plan> <parts file>: what the reviewer has to know of them
  local name base tip _at said
  echo "## Repositories"
  echo "This run changed several repositories together. Your working directory holds them side by side, each in a folder of its"
  echo "name, and every path in the diff begins with that folder. So does every path in your findings."
  while IFS=$'\t' read -r name base tip _at; do
    said="$(repos_tasks_words "$1" "$name")"
    [ "$base" != "$tip" ] || said="unchanged: here to be read"
    echo "  $name/   $(cat "$(repos_home "$1" "$name")/repo") ($said)"
  done < "$2"
  echo "Each task below names its repository, and the paths in its requirements begin at the top of that one."
  echo "The reviews of the tasks saw one repository each. Where one of them calls, imports or reads what another provides (an"
  echo "endpoint, a type, a message, a file format, a name, a version), check that both sides agree: they land together."
  echo
}
