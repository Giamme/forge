#!/usr/bin/env bash
# Shared artifact operations. A private index never stages or unstages user work.
_FORGE_ARTIFACT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$_FORGE_ARTIFACT_DIR/forge-lib-git.sh"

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
  # What an EXIT trap needs is never `local`: when `exit` ends the function, the bash of a Mac (3.2) has forgotten its
  # own names before the trap runs. This is a subshell, so they stay in here all the same.
  local tree actual_index f add=-A
  [ "${2:-}" = --tracked ] && add=-u
  idx="$(mktemp "${TMPDIR:-/tmp}/forge-index.XXXXXX")" || exit 1
  trap 'rm -f "$idx" "$idx.lock" "$idx.out"' EXIT
  actual_index="$(git rev-parse --git-path index)" || exit 1
  export GIT_INDEX_FILE="$idx"
  # HEAD goes on top of a copy of the checkout's own index, whose sizes and times tell git which files changed since:
  # with nothing to go by it reads the whole repository again, a second or more for some thousand files, and a review
  # takes six fingerprints. `cp -p` keeps the time by which git knows a file written in the same second as the index.
  # An entry git was told not to look at (assume-unchanged, skip-worktree) could hide a change: then all is read. One that a
  # sparse checkout left out hides none, for its file is not there. It stays marked, or `add` would take it for deleted.
  : > "$idx.out"
  { cp -p "$actual_index" "$idx" && git -c core.fsmonitor=false read-tree --reset HEAD && {
      git ls-files -v | awk '!/^H / { exit 1 }' || { [ "$(git config --bool core.sparseCheckout)" = true ] &&
        git ls-files -v -z | python3 "$_FORGE_ARTIFACT_DIR/forge_git.py" > "$idx.out"; }; }; } 2>/dev/null ||
    { rm -f "$idx" && git read-tree HEAD && git update-index -z --skip-worktree --stdin < "$idx.out"; } || exit 1
  git add "$add" -- . ':(exclude).forge' || exit 1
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
  idx="$(mktemp "${TMPDIR:-/tmp}/forge-export.XXXXXX")" || exit 1
  rm -f "$idx"; trap 'rm -f "$idx"' EXIT
  export GIT_INDEX_FILE="$idx"
  git -C "$1" read-tree "$2" && git -C "$1" checkout-index --all --force --prefix="$3/"
)

# _forge_copy_objects <source repository> <new repository> <tree>...: every object those trees hold. A loose one is
# copied as the file it is: a pack compresses each anew, eight seconds for a repository of 6,000 files that nobody has
# packed. The packed ones go over as one pack, with the deltas they have (--window=0: no search for better ones).
_forge_copy_objects() (
  set -o pipefail
  local src="$1" dest="$2" store tree     # not `list`, which the trap needs (see forge_tree)
  shift 2
  store="$(cd "$src" && cd "$(git rev-parse --git-path objects)" && pwd)" || exit 1
  list="$(mktemp -d "${TMPDIR:-/tmp}/forge-objects.XXXXXX")" || exit 1
  trap 'rm -rf "$list"' EXIT
  for tree in "$@"; do
    printf '%s\n' "$tree" && git -C "$src" ls-tree -r -t --full-tree "$tree" || exit 1   # the source may be one folder
  done > "$list/wanted"
  (cd "$store" && find . -type f -path './[0-9a-f][0-9a-f]/*') > "$list/have" || exit 1
  : > "$list/loose"; : > "$list/packed"
  (cd "$list" && awk '
    /^\.\// { have[substr($0, 3, 2) substr($0, 6)] = 1; next }
    $2 != "commit" { oid = NF > 1 ? $3 : $1
      if (!seen[oid]++) { if (oid in have) print substr(oid, 1, 2) "/" substr(oid, 3) > "loose"; else print oid > "packed" } }
  ' have wanted) || exit 1
  [ ! -s "$list/loose" ] || tar -C "$store" -cf - -T "$list/loose" | tar -C "$dest/.git/objects" -xf - || exit 1
  [ ! -s "$list/packed" ] || git -C "$src" pack-objects --stdout --window=0 -q < "$list/packed" |
    git -C "$dest" index-pack --stdin >/dev/null
)

# forge_need_repo <folder> <why it takes one>: ends the script (3) where the folder is no git repository, or is one that git leaves
# alone, as another user's or on a disk that does not say whose it is; then with the line that allows it.
forge_need_repo() {
  local said allow
  said="$(cd "$1" && LC_ALL=C git rev-parse --git-dir 2>&1)" && return 0
  allow="$(printf '%s\n' "$said" | sed -n 's/^[[:space:]]*\(git config .*safe\.directory .*\)/\1/p' | head -1)"
  [ -z "$allow" ] || die "'$1' belongs to another user of this computer, so git leaves it alone. If you trust what is in it, run this and try again: $allow" 3
  die "'$1' is not a git repository$2" 3
}

# --- the commits forge makes ---
# Its commits and merges are the record of a run: made by itself, on forge/ branches, in worktrees of its own, and
# judged by the task's review and the run's checks. What a repository sets up for the commits of a person stays out of
# them. A commit hook looks for tools a worktree may not have, wants another kind of message, or changes files after
# their diff was taken for the review, and one that lives in the repository may be one the task has just written; a
# signature says that the user made the commit, and can ask for a passphrase while nobody is there; a resolution that
# git remembers (rerere) is one that nobody reviewed. What a person allows for merges of their own (merge.ff = only, or signed
# commits alone) would refuse these. FORGE_COMMIT_HOOKS=on leaves the hooks and the signatures to git. Why git made none is
# read out of its English words (_GIT_ASIDE in ui/forge_ui/reader.py).
forge_git() { # forge_git <git arguments>: git for a commit or a merge of forge's own
  local own=(-c rerere.enabled=false -c merge.ff=true)
  [ "${FORGE_COMMIT_HOOKS:-off}" = on ] || own+=(-c core.hooksPath=/dev/null -c commit.gpgsign=false -c merge.verifySignatures=false)
  LANGUAGE=en git "${own[@]}" "$@"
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

# forge_worktree_remove <repo> <options of git worktree remove> <worktree>: every worktree that forge removes goes this way. On
# Windows the links to other folders in it go first, or git would follow them (forge_proc.unlink_junctions).
forge_worktree_remove() {
  local repo="$1"; shift
  if declare -F forge_is_windows >/dev/null && forge_is_windows; then
    python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import forge_proc
try: forge_proc.unlink_junctions(sys.argv[2])
except OSError as error: sys.exit("%s: %s" % (error.filename, error.strerror))' "$_FORGE_ARTIFACT_DIR" "${!#}" || return 1
  fi
  git -C "$repo" worktree remove "$@"
}

# forge_worktree_why [<file>]: of what git wrote when it made no worktree, there or on the standard input, the line with the reason:
# the last one but for those that only say that it stopped.
forge_worktree_why() {
  local why; why="$(grep -Ev '^(hint:|fatal: Could not reset index file to revision)' ${1+"$1"} | tail -1)"
  [ -n "$why" ] || why="git said nothing: is the disk full?"
  printf '%s%s' "$why" "${1:+ — see $1}"
  case "$why" in *'smudge filter lfs failed') printf '%s' ". With GIT_LFS_SKIP_SMUDGE=1 set, a run goes without the large files that Git LFS cannot get" ;; esac
  echo
}

# _forge_crypt_keys <checkout>: the folder with the keys of git-crypt, where the checkout is unlocked with them.
_forge_crypt_keys() {
  local of
  for of in --git-common-dir --git-dir; do
    of="$(cd "$1" && cd "$(git rev-parse "$of")" 2>/dev/null && pwd)/git-crypt"
    [ ! -d "$of/keys" ] || { printf '%s\n' "$of"; return 0; }
  done
  return 1
}

# forge_worktree_add <repo> <worktree> <the rest of git worktree add's arguments>: a post-checkout hook does run, for it
# may be what sets a worktree up. git passes its failure on as its own, though the worktree is there and whole by then:
# that is a hook that failed, not a worktree that is missing. What an earlier git left half made there goes first: nothing
# has worked in it yet. git-crypt looks for its keys in the worktree's own folder in .git, where they have to be before git
# writes the files: without them it makes no worktree at all. Until it has its files it is locked, as git does it itself.
forge_worktree_add() {
  local repo="$1" wt="$2" had=0 keys own whole=0; shift 2
  if forge_worktree_half "$repo" "$wt"; then
    # Twice --force: it is locked. The second time for one whose .git git cannot read: its folder has to go first.
    forge_worktree_remove "$repo" --force --force "$wt" >/dev/null 2>&1 \
      || { rm -rf "$wt"; forge_worktree_remove "$repo" --force --force "$wt" >/dev/null 2>&1; }
  fi
  [ ! -e "$wt/.git" ] || had=1
  if keys="$(_forge_crypt_keys "$repo")"; then
    git -C "$repo" worktree add --no-checkout --lock "$wt" "$@" || return 1
    own="$(git -C "$wt" rev-parse --absolute-git-dir)"
    ln -s "$keys" "$own/git-crypt" && git -C "$wt" checkout -q && whole=1
    [ -s "$own/index" ] || { forge_worktree_remove "$repo" --force --force "$wt"; return 1; }
    git -C "$repo" worktree unlock "$wt"
    [ "$whole" = 0 ] || return 0
  else
    git -C "$repo" worktree add "$wt" "$@" && return 0
  fi
  [ "$had" = 0 ] && [ -e "$wt/.git" ] && git -C "$wt" rev-parse -q --verify HEAD >/dev/null 2>&1 || return 1
  echo "the repository's post-checkout hook failed; the worktree is used as it is"
}

# forge_worktree_forget <repo> <worktree>: takes a worktree of forge's whose folder is gone off git's list, where it would keep git from
# making another in its place. Never `git worktree prune`: that forgets every worktree whose folder is not there just now, a person's
# too, on a disk that is not plugged in or on the computer around a container, with what is staged there and the commits of no branch.
# One that somebody locked stays, and git says so when the next is made there.
forge_worktree_forget() {
  [ -e "$2" ] || forge_worktree_remove "$1" "$2" >/dev/null 2>&1 || true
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
  _forge_copy_objects "$src" "$dest" "$base" "$tree" 2>/dev/null ||
    printf '%s\n%s\n' "$base" "$tree" |
    git -C "$src" pack-objects --revs --stdout |
    git -C "$dest" index-pack --stdin >/dev/null || exit 1
  local baseline final
  baseline="$(echo baseline | git -C "$dest" -c user.name=forge -c user.email=forge@local commit-tree "$base")" || exit 1
  final="$(echo artifact | git -C "$dest" -c user.name=forge -c user.email=forge@local commit-tree "$tree" -p "$baseline")" || exit 1
  [ "$(git -C "$dest" rev-parse "$baseline^{tree}")" = "$base" ] || exit 1
  echo "$baseline" > "$dest/../review.base"
  echo "$final" > "$dest/../review.head"
  git -C "$dest" reset --hard "$final" >/dev/null || exit 1
  [ "$(git -C "$dest" rev-parse HEAD^{tree})" = "$tree" ]

)

# forge_take_fixes (opt-in, --review-fixes): what the reviewer repaired in its own copy, as one more commit on the
# task's branch; without a message, in a solo run, as further changes to the user's working tree, whose index stays
# as it is. Only tracked content counts, as for the review's fingerprint (#95): a new file once the reviewer
# `git add`ed it. The tree that results must be exactly the tree the reviewer left, so what merges is what it
# checked. Not taken: a copy that no longer holds the reviewed change (the reviewer checked out another commit), a
# path under .forge/ or one that neither the task declares nor the attempt changed, and a repair that begins to use a new
# file the reviewer never added (forge-fixes.py). Past FORGE_FIX_MAX_LINES changed lines (default 200) a repair is a
# change of its own that nobody reviewed: it is taken where the caller says `read`, that is, has a review of its own
# read it (forge_repair_unread), and refused elsewhere.
#   review.fixes       `taken <commit, or the tree when nothing is committed> <files> <lines>`, and past the limit
#                      ` unread <the commit or tree it was made on>` after that, `refused <why>`, or
#                      `left <lines>` when the reply marks no finding [FIXED], so the changes are not a repair (a
#                      test run rewrote a lockfile, say); no file when the copy did not change
#   review.fixes.diff  what changed
# Exit 0: nothing repaired, left, or taken. 1: refused, and the worktree is as it was. 2: git or python3 failed.
forge_take_fixes() { # snapshot, worktree, base, reviewed commit or tree, task dir, declared files (comma list or -), [message, [read]]
  local snap="$1" wt="$2" base="$3" reviewed="$4" dir="$5" declared="$6" msg="${7:-}" large="${8:-}"
  local old new head lines files=0 f d ok said top why="" unread="" max
  max="$(forge_fix_max_lines)"
  rm -f "$dir/review.fixes" "$dir/review.fixes.diff"
  old="$(git -C "$wt" rev-parse "$reviewed^{tree}")" && new="$(forge_tree "$snap" --tracked)" || return 2
  [ "$old" != "$new" ] || return 0
  git -C "$snap" diff --binary --full-index --no-renames "$old" "$new" > "$dir/review.fixes.diff" || return 2
  head="$(cat "$dir/review.head" 2>/dev/null)"
  if [ -z "$head" ] || ! git -C "$snap" merge-base --is-ancestor "$head" HEAD 2>/dev/null \
      || [ "$new" = "$(git -C "$wt" rev-parse "$base^{tree}")" ]; then
    why="its copy no longer holds the reviewed change"
  fi
  lines="$(git -C "$snap" diff --numstat --no-renames "$old" "$new" | awk '{ n += ($1 == "-") ? 1 : $1 + $2 } END { print n + 0 }')"
  said="$(python3 "$_FORGE_ARTIFACT_DIR/forge-fixes.py" --reply "$dir/qa.last" --diff "$dir/review.fixes.diff" \
    --snapshot "$snap" --dep-dirs "$FORGE_DEP_DIRS")" || return 2
  said="${said%$'\r'}"
  if [ "$said" = left ]; then printf 'left %s\n' "$lines" > "$dir/review.fixes"; return 0; fi
  if [ -z "$why" ] && [ "$lines" -gt "$max" ]; then
    if [ "$large" = read ]; then unread=" unread $reviewed"; else why="it changed $lines lines, over the limit of $max"; fi
  fi
  if [ -z "$why" ]; then
    while IFS= read -r -d '' f; do
      files=$((files + 1)); ok=0
      case "$f" in .forge|.forge/*) why="it changed $f, which is forge's own"; break ;; esac
      # Asked of git by path: a list of names would come quoted for an accent or a tab.
      git -C "$wt" diff --quiet --no-renames "$base" "$reviewed" -- ":(top,literal)$f" 2>/dev/null
      [ "$?" != 1 ] || ok=1
      if [ "$ok" = 0 ] && [ "$declared" != - ]; then
        while IFS= read -r d; do
          d="${d%/}"
          [ -n "$d" ] || continue
          if [ "$d" = . ] || [ "$f" = "$d" ] || [ "${f#"$d"/}" != "$f" ]; then ok=1; break; fi
        done <<< "$(printf '%s' "$declared" | tr ',' '\n')"
      fi
      [ "$ok" = 1 ] || { why="it changed $f, which is not one of the task's files"; break; }
    done < <(git -C "$snap" diff --name-only --no-renames -z "$old" "$new")
  fi
  [ -n "$why" ] || why="${said#refused }"
  if [ -z "$msg" ]; then
    # From the top of the repository: below it, git apply skips the paths outside without a word.
    top="$(git -C "$wt" rev-parse --show-toplevel)" || return 2
    if [ -z "$why" ]; then
      if ! git -C "$top" apply --whitespace=nowarn "$dir/review.fixes.diff" 2>/dev/null; then
        why="its changes do not apply to the working tree"
      elif [ "$(forge_tree "$wt")" != "$new" ]; then
        git -C "$top" apply -R --whitespace=nowarn "$dir/review.fixes.diff" 2>/dev/null || return 2
        why="the working tree did not end up as the reviewer left its copy"
      fi
    fi
    if [ -n "$why" ]; then printf 'refused %s\n' "$why" > "$dir/review.fixes"; return 1; fi
    printf 'taken %s %s %s%s\n' "$new" "$files" "$lines" "$unread" > "$dir/review.fixes"
    return 0
  fi
  if [ -z "$why" ] && ! git -C "$wt" apply --index --whitespace=nowarn "$dir/review.fixes.diff" 2>/dev/null; then
    why="its changes do not apply to the task's worktree"
  fi
  if [ -n "$why" ]; then printf 'refused %s\n' "$why" > "$dir/review.fixes"; return 1; fi
  if [ "$(git -C "$wt" write-tree)" != "$new" ] \
      || ! forge_git -C "$wt" -c user.name=forge -c user.email=forge@local commit -q -m "$msg" >/dev/null 2>&1; then
    git -C "$wt" apply --index -R --whitespace=nowarn "$dir/review.fixes.diff" 2>/dev/null
    return 2
  fi
  printf 'taken %s %s %s%s\n' "$(git -C "$wt" rev-parse HEAD)" "$files" "$lines" "$unread" > "$dir/review.fixes"
}

# The most lines of a repair that go in on the word of the reviewer that made it.
forge_fix_max_lines() {
  case "${FORGE_FIX_MAX_LINES:-200}" in *[!0-9]*) echo 200 ;; *) echo "${FORGE_FIX_MAX_LINES:-200}" ;; esac
}

# What the last review's own repair was made on, a commit or a tree, when that repair is past the limit and no other
# reviewer has read it yet. Nothing and exit 1 otherwise.
forge_repair_unread() { # task or solo run dir
  awk '$1 == "taken" && $5 == "unread" { print $6; found = 1 } END { exit !found }' "$1/review.fixes" 2>/dev/null
}

# One line about such a repair, for whoever goes on with the work or takes it as it is. Nothing where there is none.
forge_repair_unread_line() { # task or solo run dir
  ! forge_repair_unread "$1" > /dev/null ||
    printf 'Nobody else has read those changes yet: %s lines, where %s is the most that goes in on the word of the reviewer that made them.\n' \
      "$(awk '{ print $4 }' "$1/review.fixes")" "$(forge_fix_max_lines)"
}

# The next review replaces review.fixes. This log keeps what became of each attempt's repair, for whoever reads the run
# afterwards:
#   review.fixes.tsv   <unix time> <attempt> <the line of review.fixes>, one line for each, tab-separated
forge_log_fixes() { # task or solo run dir, attempt
  [ -s "$1/review.fixes" ] || return 0
  printf '%s\t%s\t%s\n' "$(date +%s)" "$2" "$(head -n 1 "$1/review.fixes" | tr '\t' ' ')" >> "$1/review.fixes.tsv" 2>/dev/null || true
}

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
  _forge_drop_siblings "${dir%/*}"
  rm -rf -- "$dir" 2>/dev/null
  return 0
}

# The links beside a copy of one of a run's several repositories, which lead to the others (repos_links_beside), go with it.
_forge_drop_siblings() { # the folder that the copy is in
  local name
  [ -f "$1/.siblings" ] || return 0
  while IFS= read -r name; do
    case "$name" in ''|.|..|*/*) continue ;; esac
    [ ! -L "$1/$name" ] || rmdir "$1/$name" 2>/dev/null || rm -f -- "$1/$name" 2>/dev/null
  done < "$1/.siblings"
  rm -f -- "$1/.siblings"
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

forge_review_deps() { # source checkout, review snapshot, note file, [extra paths file], [top of the snapshot, folder/] (#117, #198)
  # Links the dependency directories and setup-generated (or .forge/review-links) ignored paths of
  # the checkout under review into its snapshot, and writes what the reviewer has to the note. An
  # untracked link counts for no fingerprint, and .git/info/exclude keeps it out of `git status`:
  # a `node_modules/` ignore pattern does not match a link. Paths the snapshot already holds stay
  # as they are. Secret-looking files (such as .env) are never linked. A snapshot of several repositories has one .git, at its
  # top: the last two say where, and which folder of it this one is.
  local top="${5:-$2}" pre="${6:-}" src rel linked="" committed gen_linked="" gen_unlinked="" kind script plan_rows extra="${4:-}"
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
      mkdir -p "$top/.git/info" && echo "/$pre$rel" >> "$top/.git/info/exclude"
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
                mkdir -p "$top/.git/info" && echo "/$pre$rel" >> "$top/.git/info/exclude"
                gen_linked="$gen_linked${gen_linked:+, }$rel"
              else
                gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
              fi
            elif ln -s "$src/$rel" "$2/$rel" 2>/dev/null; then
              mkdir -p "$top/.git/info" && echo "/$pre$rel" >> "$top/.git/info/exclude"
              gen_linked="$gen_linked${gen_linked:+, }$rel"
            else
              gen_unlinked="$gen_unlinked${gen_unlinked:+, }$rel"
            fi
            ;;
          LINK_FILE)
            if _forge_link_file "$src/$rel" "$2/$rel"; then
              mkdir -p "$top/.git/info" && echo "/$pre$rel" >> "$top/.git/info/exclude"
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

forge_pages_in() { # checkout: it has pages that forge can open for a reviewer, or somebody said how its server starts
  case "$(git -C "$1" config --get forge.screens 2>/dev/null)" in
    off|false|no|none) return 1 ;;
    '') [ -n "$(git -C "$1" ls-files -co --exclude-standard -- '*.html' '*.htm' '*.vue' '*.svelte' '*.astro' '*.tsx' '*.jsx' \
          '*.hbs' '*.ejs' '*.erb' '*.njk' '*.twig' '*.liquid' '*.mdx' 2>/dev/null | head -1)" ] ;;
  esac
}

forge_screens_asked() { # prompt.md files: one of them has a `## Screens` section
  grep -qisE '^#{2,3}[[:space:]]+screens[[:space:]]*#*[[:space:]]*$' "$@" 2>/dev/null
}

forge_review_images() { # folder with the pictures of a change: into the caller's array qa_images, as dispatch takes them
  local image
  qa_images=()
  [ -s "$1/images.list" ] || return 0
  while IFS= read -r image; do
    image="${image%$'\r'}"
    [ ! -f "$image" ] || qa_images+=(--image "$image")
  done < "$1/images.list"
}

forge_review_ran() { # run or task dir, checkout, base, reviewed: what the implementer ran on the finished change
  # From the session's own log (forge-ran.py), for the reviewer to build on instead of running it again. Nothing when
  # the log does not say, and never a failure.
  python3 "$SKILL_DIR/scripts/forge-ran.py" "$1/dwarf.log" --worktree "$2" --base "$3" --head "$4" \
      --clock "$1/dwarf.clock" 2>/dev/null || true
}

forge_quick_review() { # reviewer spec (model:effort[:harness]): the last words of its prompt when its effort is low
  local effort="${1#*:}"
  case "${effort%%:*}" in low|minimal|none) echo; python3 "$_FORGE_ARTIFACT_DIR/forge-contract.py" qa --part quick ;; esac
}

forge_review_said() { # run or task dir: the implementer's last message, for a reviewer that may repair the change
  local said
  said="$(python3 "$_FORGE_ARTIFACT_DIR/forge-contract.py" said --message "$1/dwarf.last" 2>/dev/null)" || said=""
  [ -z "$said" ] || printf '\n%s\n' "$said"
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
