#!/usr/bin/env bash
# Shared artifact operations. A private index never stages or unstages user work.
_FORGE_ARTIFACT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

_forge_links_script() {
  if [ -n "${SKILL_DIR:-}" ] && [ -f "$SKILL_DIR/scripts/forge-review-links.py" ]; then
    printf '%s\n' "$SKILL_DIR/scripts/forge-review-links.py"
  else
    printf '%s\n' "$_FORGE_ARTIFACT_DIR/forge-review-links.py"
  fi
}

_forge_links_run() {
  if declare -F forge_ensure_python3 >/dev/null 2>&1; then forge_ensure_python3; fi
  local py=python3
  case "$(command -v python3 2>/dev/null || true)" in
    ''|*[Ww]indows[Aa]pps*) command -v python >/dev/null 2>&1 && py=python ;;
  esac
  "$py" "$@"
}

_forge_link_file() { # source file, dest path; hardlink on native Windows (no Admin), symlink on POSIX
  local src="$1" dest="$2" is_win=1
  if declare -F forge_is_windows >/dev/null 2>&1; then
    forge_is_windows && is_win=0
  else
    case "${OSTYPE:-}" in
      msys*|cygwin*) [ "${FORGE_WIN_MODE:-native}" != msys2 ] && is_win=0 ;;
    esac
  fi
  if [ "$is_win" = 0 ]; then
    ln "$src" "$dest" 2>/dev/null
  else
    ln -s "$src" "$dest" 2>/dev/null
  fi
}

forge_capture_ignored_before() { # checkout, out_file (#198)
  local script
  script="$(_forge_links_script)"
  [ -f "$script" ] || return 0
  _forge_links_run "$script" capture-before "$1" "$2" 2>/dev/null || true
}

forge_record_setup_generated() { # checkout, before_file, [out_file] (#198)
  local script
  script="$(_forge_links_script)"
  [ -f "$script" ] || return 0
  if [ -n "${3:-}" ]; then
    _forge_links_run "$script" capture-after "$1" "$2" --out "$3" --dep-dirs "$FORGE_DEP_DIRS" 2>/dev/null || true
  else
    _forge_links_run "$script" capture-after "$1" "$2" --dep-dirs "$FORGE_DEP_DIRS" 2>/dev/null || true
  fi
}
# forge_tree <dir> [--tracked]: the tree of everything in <dir> that is not ignored. --tracked
# leaves untracked files out, for a copy whose artifact is a commit: there an untracked file
# (a test run's __pycache__/ in a repository with no .gitignore) cannot reach what merges.
forge_tree() (
  cd "$1" || exit 1
  local idx tree actual_index f add=-A
  [ "${2:-}" = --tracked ] && add=-u
  idx="$(mktemp "${TMPDIR:-/tmp}/forge-index.XXXXXX")" || exit 1
  rm -f "$idx"
  trap 'rm -f "$idx"' EXIT
  actual_index="$(git rev-parse --git-path index)" || exit 1
  export GIT_INDEX_FILE="$idx"
  git read-tree HEAD && git add "$add" -- . ':(exclude).forge' || exit 1
  # Force-added ignored files are tracked in the real index, but not in HEAD yet.
  GIT_INDEX_FILE="$actual_index" git diff --cached --name-only --diff-filter=A -z HEAD |
    while IFS= read -r -d '' f; do
      case "$f" in .forge|.forge/*) continue ;; esac
      if [ -e "$f" ] || [ -L "$f" ]; then git add -f -- "$f" || exit 1; fi
    done || exit 1
  tree="$(git write-tree)" || exit 1
  printf '%s\n' "$tree"
)

forge_verdict() {
  # Only a standalone final line is authoritative; prose/quoted markers are not.
  # The QA prompt shows each verdict followed by a dash and its meaning, and some
  # reviewers copy that whole line; accept exactly that dash-separated gloss.
  # CRLF replies (some harnesses on some platforms) are the same line with a stray CR.
  awk 'NF {last=$0} END {sub(/\r$/,"",last); if(last ~ /^FORGE_VERDICT: (PASS|FAIL)([ \t]+(—|–|-)( .*)?)?[ \t]*$/) {sub(/^FORGE_VERDICT: /,"",last); sub(/[ \t].*$/,"",last); print last} else print "UNKNOWN"}' "$1"
}

forge_export_tree() ( # source repository, tree, destination; no archive attributes
  local idx
  idx="$(mktemp "${TMPDIR:-/tmp}/forge-export.XXXXXX")" || exit 1
  rm -f "$idx"; trap 'rm -f "$idx"' EXIT
  export GIT_INDEX_FILE="$idx"
  git -C "$1" read-tree "$2" && git -C "$1" checkout-index --all --force --prefix="$3/"
)

# --- the commits forge makes ---
# Its commits and merges are the record of a run: made by itself, on forge/ branches, in worktrees of its own, and
# judged by the task's review and the run's checks. What a repository sets up for the commits of a person stays out of
# them. A commit hook looks for tools a worktree may not have, wants another kind of message, or changes files after
# their diff was taken for the review, and one that lives in the repository may be one the task has just written; a
# signature says that the user made the commit, and can ask for a passphrase while nobody is there; a resolution that
# git remembers (rerere) is one that nobody reviewed. FORGE_COMMIT_HOOKS=on leaves the hooks and the signature to git.
forge_git() { # forge_git <git arguments>: git for a commit or a merge of forge's own
  if [ "${FORGE_COMMIT_HOOKS:-off}" = on ]; then git -c rerere.enabled=false "$@"
  else git -c rerere.enabled=false -c core.hooksPath=/dev/null -c commit.gpgsign=false "$@"; fi
}

# forge_merge <worktree> <git merge arguments>: a merge in the user's name, or in forge's where git knows no name for
# the user, and would refuse it.
forge_merge() {
  local wt="$1"; shift
  if git -C "$wt" var GIT_COMMITTER_IDENT >/dev/null 2>&1; then forge_git -C "$wt" merge "$@"
  else forge_git -C "$wt" -c user.name=forge -c user.email=forge@local merge "$@"; fi
}

# forge_worktree_half <repo> <worktree>: is that place taken by a worktree that git never finished? A git that is killed
# while it makes one (the computer went off) leaves some of the files, no index, and the registration locked. It looks like
# a worktree, but nothing can be committed in it; `git worktree prune` keeps it, and git makes no other in its place, not
# even when the folder is gone. A lock that a person set is on a worktree with an index: that one is never half made.
# forge-runs-rm.py has the same rule (unfinished).
forge_worktree_half() (
  unset CDPATH; exec 2>/dev/null
  if [ -f "$2/.git" ]; then           # empty, or zeros: the power went before what git had written was on the disk
    at=""; IFS= read -r at < "$2/.git"
    case "$at" in "gitdir: "*) ;; *) exit 0 ;; esac
  fi
  cd "$1" && cd "$(git rev-parse --git-common-dir)/worktrees" || exit 1
  for lock in */locked; do
    dir="${lock%/*}" at=""
    [ -e "$lock" ] && [ ! -s "$dir/index" ] && [ -e "$dir/gitdir" ] || continue
    IFS= read -r at < "$dir/gitdir"
    at="${at%/.git}"                  # a full path, or one from $dir (worktree.useRelativePaths)
    [ "${at##*/}" = "${2##*/}" ] || continue
    (cd "$dir" && [ "${at%/*}" -ef "${2%/*}" ]) && exit 0
  done
  exit 1
)

# forge_worktree_add <repo> <worktree> <the rest of git worktree add's arguments>: a post-checkout hook does run, for it
# may be what sets a worktree up. git passes its failure on as its own, though the worktree is there and whole by then:
# that is a hook that failed, not a worktree that is missing. What an earlier git left half made there goes first: nothing
# has worked in it yet.
forge_worktree_add() {
  local repo="$1" wt="$2" had=0; shift 2
  if forge_worktree_half "$repo" "$wt"; then
    # Twice --force: it is locked. The second time for one whose .git git cannot read: its folder has to go first.
    git -C "$repo" worktree remove --force --force "$wt" >/dev/null 2>&1 \
      || { rm -rf "$wt"; git -C "$repo" worktree remove --force --force "$wt" >/dev/null 2>&1; }
  fi
  [ ! -e "$wt/.git" ] || had=1
  git -C "$repo" worktree add "$wt" "$@" && return 0
  [ "$had" = 0 ] && [ -e "$wt/.git" ] && git -C "$wt" rev-parse -q --verify HEAD >/dev/null 2>&1 || return 1
  echo "the repository's post-checkout hook failed; the worktree is used as it is"
}

# forge_commit_hooks <repo>: the commit hooks that git would run there, one a line.
forge_commit_hooks() (
  cd "$1" 2>/dev/null && dir="$(git rev-parse --git-path hooks 2>/dev/null)" || exit 0
  for name in pre-commit prepare-commit-msg commit-msg pre-merge-commit; do
    [ -x "$dir/$name" ] || continue
    # husky puts a stand-in for every hook in .husky/_ and the repository's own beside that folder.
    case "$dir" in */_) [ -f "$dir/../$name" ] || continue ;; esac
    printf '%s\n' "$name"
  done
)

forge_review_snapshot() ( # source, baseline tree, final tree, destination
  local src="$1" base="$2" tree="$3" dest="$4"
  [ ! -e "$dest" ] || exit 1
  mkdir -p "$dest" || exit 1
  git -C "$dest" init -q || exit 1
  base="$(git -C "$src" rev-parse "$base^{tree}")" || exit 1
  tree="$(git -C "$src" rev-parse "$tree^{tree}")" || exit 1
  printf '%s\n%s\n' "$base" "$tree" |
    git -C "$src" pack-objects --revs --stdout |
    git -C "$dest" index-pack --stdin >/dev/null || exit 1
  local baseline final
  baseline="$(echo baseline | git -C "$dest" -c user.name=forge -c user.email=forge@local commit-tree "$base")" || exit 1
  final="$(echo artifact | git -C "$dest" -c user.name=forge -c user.email=forge@local commit-tree "$tree" -p "$baseline")" || exit 1
  [ "$(git -C "$dest" rev-parse "$baseline^{tree}")" = "$base" ] || exit 1
  echo "$baseline" > "$dest/../review.base"
  git -C "$dest" reset --hard "$final" >/dev/null || exit 1
  [ "$(git -C "$dest" rev-parse HEAD^{tree})" = "$tree" ]

)

# A review snapshot is a full export of the reviewed tree plus a git store, as large as the repository's
# tree, and nothing reads it once its review is over: the fingerprint check that ends the review is its
# last use (#139). review.base, review.deps, the prompt, the log and the verdict sit beside it and stay.
# FORGE_KEEP_SNAPSHOTS=1 keeps it, for debugging. Only a directory named like a snapshot is removed, never
# a link (rm -rf does not follow the dependency links forge_review_deps put inside it).
forge_drop_snapshot() { # review snapshot dir; always returns 0
  local dir="${1:-}"
  [ -n "$dir" ] && [ "${FORGE_KEEP_SNAPSHOTS:-0}" != 1 ] || return 0
  case "${dir##*/}" in review|review-*) ;; *) return 0 ;; esac
  [ -d "$dir" ] && [ ! -L "$dir" ] || return 0
  rm -rf -- "$dir" 2>/dev/null
  return 0
}

# Where package managers install into a checkout: npm and bower, Python virtualenvs, Go, PHP and Ruby
# vendor dirs, Bundler's config, CocoaPods, Mix (deps, _build), Dart, Elm and SwiftPM (#127). The same
# names as forge-fail-first.py's DEP_DIRS. Only a directory the snapshot does not hold is linked, so a
# committed one of these names is never replaced.
FORGE_DEP_DIRS='node_modules bower_components .venv venv vendor .bundle Pods deps _build .dart_tool elm-stuff .build'

_forge_dep_dirs() { # checkout: its dependency directories, relative, never one inside another
  # Five levels reach apps/group/name/node_modules.
  local name names=()
  for name in $FORGE_DEP_DIRS; do names+=(${names[0]+-o} -name "$name"); done
  (cd "$1" && find . -maxdepth 5 \( -name .git -o -name .forge \) -prune -o \
      \( "${names[@]}" \) \( -type d -o -type l \) -print -prune 2>/dev/null) |
    sed 's#^\./##'
}

forge_review_deps() { # source checkout, review snapshot, note file, [extra paths file] (#117, #198)
  # Links the dependency directories and setup-generated (or .forge/review-links) ignored paths of
  # the checkout under review into its snapshot, and writes what the reviewer has to the note. An
  # untracked link counts for no fingerprint, and .git/info/exclude keeps it out of `git status`:
  # a `node_modules/` ignore pattern does not match a link. Paths the snapshot already holds stay
  # as they are. Secret-looking files (such as .env) are never linked.
  local src rel linked="" committed gen_linked="" gen_unlinked="" kind script plan_rows extra="${4:-}"
  src="$(cd "$1" && pwd)" || src=""
  committed="$(_forge_dep_dirs "$2" | sort | awk 'NR > 1 { printf ", " } { printf "%s", $0 }')"
  if [ -n "$src" ]; then
    while IFS= read -r rel; do
      [ -n "$rel" ] && [ -d "$src/$rel" ] && [ ! -e "$2/$rel" ] && [ ! -L "$2/$rel" ] || continue
      if declare -F forge_link_dir >/dev/null 2>&1; then
        forge_link_dir "$src/$rel" "$2/$rel" 2>/dev/null || continue
      else
        ln -s "$src/$rel" "$2/$rel" 2>/dev/null || continue
      fi
      mkdir -p "$2/.git/info" && echo "/$rel" >> "$2/.git/info/exclude"
      linked="$linked${linked:+, }$rel"
    done <<< "$(_forge_dep_dirs "$src" | sort)"

    script="$(_forge_links_script)"
    if [ -f "$script" ]; then
      if [ -n "$extra" ]; then
        plan_rows="$(_forge_links_run "$script" plan-extra "$src" "$2" --extra-file "$extra" --dep-dirs "$FORGE_DEP_DIRS" 2>/dev/null || true)"
      else
        plan_rows="$(_forge_links_run "$script" plan-extra "$src" "$2" --dep-dirs "$FORGE_DEP_DIRS" 2>/dev/null || true)"
      fi
      while IFS=$'\t' read -r kind rel; do
        rel="${rel%$'\r'}"
        [ -n "$kind" ] && [ -n "$rel" ] || continue
        case "$kind" in
          LINK_DIR)
            if declare -F forge_link_dir >/dev/null 2>&1; then
              if forge_link_dir "$src/$rel" "$2/$rel" 2>/dev/null; then
                mkdir -p "$2/.git/info" && echo "/$rel" >> "$2/.git/info/exclude"
                gen_linked="$gen_linked${gen_linked:+, }$rel"
              else
                gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
              fi
            elif ln -s "$src/$rel" "$2/$rel" 2>/dev/null; then
              mkdir -p "$2/.git/info" && echo "/$rel" >> "$2/.git/info/exclude"
              gen_linked="$gen_linked${gen_linked:+, }$rel"
            else
              gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
            fi
            ;;
          LINK_FILE)
            if _forge_link_file "$src/$rel" "$2/$rel"; then
              mkdir -p "$2/.git/info" && echo "/$rel" >> "$2/.git/info/exclude"
              gen_linked="$gen_linked${gen_linked:+, }$rel"
            else
              gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
            fi
            ;;
          UNLINKED)
            gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
            ;;
        esac
      done <<< "$plan_rows"
    fi
  fi
  {
    if [ -n "$linked" ]; then
      echo "Dependencies linked into your checkout from the attempt's own copy: $linked. Use them to run tests, and do not write to them. forge does not check that they are complete, or look more than five levels down."
    elif [ -z "$committed" ] && [ -n "$gen_linked$gen_unlinked" ]; then
      echo "Dependencies in your checkout: no dependency directories."
    fi
    if [ -n "$committed" ]; then
      echo "Dependency directories committed in your checkout, holding only what was committed: $committed."
    fi
    if [ -n "$gen_linked" ]; then
      echo "Setup-generated paths linked into your checkout from the attempt's own copy: $gen_linked. Use them to run tests, and do not write to them."
    fi
    if [ -n "$gen_unlinked" ]; then
      echo "Setup-generated paths forge could not provide in your checkout: $gen_unlinked."
    fi
    if [ -z "$linked$committed$gen_linked$gen_unlinked" ]; then
      echo "Dependencies in your checkout: none. It holds committed files only, with no installed packages."
    fi
  } > "$3"
}

forge_tests_note() { # QA reply: the reason, when the reviewer says its tests were partial or could not run (#117, #223)
  grep -qs 'FORGE_TESTS:' "$1" || return 0
  python3 "$SKILL_DIR/scripts/forge-contract.py" tests --qa-last "$1" 2>/dev/null |
    awk -F'\t' '$1 == "could_not_run" { print ($2 == "" ? "no reason given" : $2) }
                $1 == "partial" { print "partial: " ($2 == "" ? "some checks stopped or skipped" : $2) }'
}

forge_review_submodules() { # source checkout, review snapshot, note file (#255)
  # A snapshot is a fresh repository, so every submodule (a gitlink) comes out an empty directory and
  # a reviewer cannot run tests that import it. Fill each one the way a task worktree is filled
  # (forge-submodules.py): from the submodule's own repository in the source when it has one, else a
  # copy of the source's files. No `.git` is made there, so git does not see the files: the
  # snapshot's fingerprint and the reviewer's `git status` stay as they were. Appends what the
  # reviewer has to the note that forge_review_deps wrote. Never fails the review.
  local list st path _sha detail filled="" missing=""
  git -C "$2" ls-files -s 2>/dev/null | awk '$1 == "160000" { found = 1 } END { exit !found }' || return 0
  list="$(mktemp "${TMPDIR:-/tmp}/forge-review-submodules.XXXXXX")" || return 0
  python3 "$SKILL_DIR/scripts/forge-submodules.py" populate --source "$1" --worktree "$2" --out "$list" \
    >/dev/null 2>&1 || :
  while IFS="$(printf '\t')" read -r st path _sha detail; do
    [ -n "$path" ] || continue
    case "$st" in
      exported|copied|kept) filled="$filled${filled:+, }$path" ;;
      *) missing="$missing${missing:+; }$path (${detail:-not available})" ;;
    esac
  done < "$list"
  rm -f "$list"
  {
    if [ -n "$filled" ]; then
      echo "Submodules filled in your checkout with the attempt's files: $filled. Use them to run tests. They are not part of the change, and git does not see them."
    fi
    if [ -n "$missing" ]; then
      echo "Submodules forge could not fill in your checkout, so their directories are empty: $missing."
    fi
  } >> "$3"
  return 0
}

forge_fingerprint() { # forge_fingerprint <dir> [--tracked], as forge_tree
  local tree head index
  tree="$(forge_tree "$1" "${2:-}")" || return 1
  head="$(git -C "$1" rev-parse HEAD)" || return 1
  index="$(git -C "$1" diff --cached --binary HEAD | git -C "$1" hash-object --stdin)" || return 1
  printf '%s %s %s\n' "$head" "$tree" "$index"
}

forge_pre_review() { # review snapshot, task dir, repo, plan dir: 1 when the affected tests fail (#85)
  # Runs only the tests the attempt affects, in throwaway exports of the review snapshot, so no
  # fingerprint changes. Writes <dir>/prereview.json, the reviewer's evidence to prereview.txt
  # and, when they fail, the implementer's findings to prereview.md. Anything but a red check
  # (nothing selected, too broad, a broken check) returns 0: the review runs as usual.
  local cmd="" map="" reviewed rc
  rm -f "$2/prereview.json" "$2/prereview.txt" "$2/prereview.md"
  [ -s "$3/.forge/verify-subset" ] && cmd="$(cat "$3/.forge/verify-subset")"
  [ -s "$3/.forge/test-map" ] && map="$3/.forge/test-map"
  reviewed="$(git -C "$1" rev-parse HEAD)" || return 0
  python3 "$SKILL_DIR/scripts/forge-pre-review.py" run --repo "$1" --base "$(cat "$2/review.base")" \
      --reviewed "$reviewed" --command "$cmd" ${map:+--map "$map"} --out "$2/prereview.json" \
      --report "$2/prereview.md" --deps-from "$3" --slots-dir "$4/.prereview-slots" \
      --slots "$(cat "$4/pre_review_parallel" 2>/dev/null || echo 2)" --log "$2/prereview.log" \
      > "$2/prereview.txt" 2>/dev/null
  rc=$?
  forge_dataset_event pre_review --dir "$2" --file prereview="$2/prereview.json"
  [ "$rc" = 1 ] && [ -s "$2/prereview.md" ] && return 1
  [ "$rc" = 0 ] || : > "$2/prereview.txt"
  return 0
}

forge_accept_tests() { # plan, task dir, repo, reviewed commit: 1 when the affected tests fail (#263)
  # run --on-decision accept merges a reviewed attempt with its findings open and nobody reading them,
  # so first the tests it affects run on the reviewed commit, as plan --pre-review-tests runs them: one
  # that breaks a test that passes on its base is not accepted. The command and test map come from the
  # repository, as for a pre-review, never from the attempt's own worktree, so an attempt cannot change
  # the check that gates it. Writes <task dir>/accept.tests.json, and accept.tests.md when they fail.
  # Anything but a red check (no .forge/verify-subset, nothing selected, too broad, a broken check)
  # returns 0, as it does before a review.
  local cmd="" map="" rc
  rm -f "$2/accept.tests.json" "$2/accept.tests.md"
  [ -s "$3/.forge/verify-subset" ] && [ -s "$2/base_ref" ] || return 0
  cmd="$(cat "$3/.forge/verify-subset")"
  [ -s "$3/.forge/test-map" ] && map="$3/.forge/test-map"
  python3 "$SKILL_DIR/scripts/forge-pre-review.py" run --for accept --repo "$3" --base "$(cat "$2/base_ref")" \
      --reviewed "$4" --command "$cmd" ${map:+--map "$map"} --out "$2/accept.tests.json" \
      --report "$2/accept.tests.md" --deps-from "$3" --slots-dir "$1/.prereview-slots" \
      --slots "$(cat "$1/pre_review_parallel" 2>/dev/null || echo 2)" --log "$2/accept.tests.log" > /dev/null 2>&1
  rc=$?
  [ "$rc" = 1 ] && [ -s "$2/accept.tests.md" ] && return 1
  return 0
}

forge_fail_first() { # review snapshot, run or task dir, repo: advisory fail-first evidence for QA
  # Writes <dir>/failfirst.json and the reviewer's section to <dir>/failfirst.txt; never fails
  # the run and never touches the snapshot (forge-fail-first.py exports through its own index).
  local cmd="" reviewed
  rm -f "$2/failfirst.json" "$2/failfirst.txt"
  [ -s "$3/.forge/verify-subset" ] && cmd="$(cat "$3/.forge/verify-subset")"
  reviewed="$(git -C "$1" rev-parse HEAD)" || return 0
  python3 "$SKILL_DIR/scripts/forge-fail-first.py" run --repo "$1" --base "$(cat "$2/review.base")" \
      --reviewed "$reviewed" --command "$cmd" --out "$2/failfirst.json" --deps-from "$3" \
      > "$2/failfirst.txt" 2>/dev/null || : > "$2/failfirst.txt"
  forge_dataset_event fail_first --dir "$2" --file failfirst="$2/failfirst.json"
  return 0
}
