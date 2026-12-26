#!/usr/bin/env bash
# What each way to remove a folder on Windows does to the folder that a junction in it points to.
set -u
top="$(mktemp -d)"; cd "$top" || exit 1
git --version; python3 --version 2>/dev/null || python --version
PY="$(command -v python3 || command -v python)"
git config --global user.name probe; git config --global user.email probe@example.invalid
fresh() { # fresh NAME IGNORED: a repository with node_modules, and a worktree whose node_modules is a link of KIND to it
  rm -rf "$top/$1"; mkdir -p "$top/$1/main" "$top/$1/other/lib"; cd "$top/$1/main" || exit 1
  git init -q .; echo hello > a.txt; [ "$2" = ignored ] && echo 'node_modules/' > .gitignore
  git add -A; git commit -qm one
  mkdir -p node_modules/x; echo keep > node_modules/x/file.txt; echo keep > node_modules/top.txt
  echo 'not committed anywhere' > "$top/$1/other/lib/mine.txt"
  git worktree add -q ../wt -b "task-$1" 2>/dev/null
  if [ "$3" = junction ]; then flag=/J; else flag=/D; fi
  MSYS_NO_PATHCONV=1 cmd /c mklink $flag "$(cygpath -w "$top/$1/wt/node_modules")" "$(cygpath -w "$top/$1/main/node_modules")" >/dev/null || echo "mklink failed"
  [ -f ../wt/node_modules/x/file.txt ] || echo "the link does not lead there"
}
tell() { # tell WHAT: is the content still there, and is the worktree gone
  local left; left="$(cd "$top/$name/main" && find node_modules -type f 2>/dev/null | wc -l | tr -d ' ')"
  printf '%-34s %-9s exit %-3s main has %s of 2 files %s | worktree %s\n' "$1" "$kind" "$rc" "$left" "$([ "$left" = 2 ] || echo '<<<<<< LOST')" "$([ -e "$top/$name/wt" ] && echo there || echo gone)"
}
n=0
for kind in junction symlink; do
  for way in remove remove-force clean clean-x rm rmtree; do
    n=$((n+1)); name="t$n"
    case "$way" in remove|clean-x) fresh "$name" ignored $kind ;; *) fresh "$name" not $kind ;; esac
    cd "$top/$name/main" || exit 1
    case "$way" in
      remove) git worktree remove ../wt; rc=$? ;;
      remove-force) git worktree remove --force ../wt; rc=$? ;;
      clean) git -C ../wt clean -fdq; rc=$? ;;
      clean-x) git -C ../wt clean -fdxq; rc=$? ;;
      rm) rm -rf ../wt; rc=$? ;;
      rmtree) "$PY" -c 'import shutil, sys; shutil.rmtree(sys.argv[1])' "$(cygpath -w "$top/$name/wt")"; rc=$? ;;
    esac
    tell "$way"
  done
done
