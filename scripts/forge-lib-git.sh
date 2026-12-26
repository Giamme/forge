#!/usr/bin/env bash
# git, as forge reads it: by git's own defaults where a person's settings change what git prints. With `diff.mnemonicPrefix` the
# two patches of a task's work, before and after its commit, were not the same text, and no task was accepted; `color.ui = always`,
# a diff viewer of one's own (diff.external, a textconv) and `log.showSignature` put something else in front of the reviewer, and
# with `status.showUntrackedFiles = no` a new file was no change. What a person chose for their commits, their merges, their
# signature, their hooks and their network stays as it is (forge-artifact.sh's forge_git is for the commits of forge's own), and so
# do the settings for every git that an agent starts. forge_git.py is the same for the Python parts; for git as the person has it:
# `command git`.
# git's housekeeping (`git gc --auto`) is left to the person's own next commit. Where it is due, a commit begins it in the background,
# with every file open that the shell has: the lock of the run too, so that nobody could go on with the run before it is done.
# And `add` and `rm` take a file that a sparse checkout left out as any other (--sparse): git passes over a change there, or stops at it.
# (No script of forge's goes by `set -e`, under which bash 3.2 ends at a `command` that fails, in a condition too.)
FORGE_GIT_DEFAULTS=(
  color.ui=auto color.diff=auto diff.mnemonicPrefix=false diff.noprefix=false diff.srcPrefix=a/ diff.dstPrefix=b/
  diff.context=3 diff.interHunkContext=0 diff.renames=true diff.relative=false diff.submodule=short
  diff.ignoreSubmodules=untracked log.showSignature=false status.showUntrackedFiles=normal submodule.recurse=false
  gc.auto=0 maintenance.auto=false
)
_forge_git_knows_sparse() {      # since 2.34; before it, git took them by itself
  [ -n "${_FORGE_GIT_SPARSE:-}" ] || case "$(command git add -h 2>&1)" in *sparse*) _FORGE_GIT_SPARSE=yes ;; *) _FORGE_GIT_SPARSE=no ;; esac
  [ "$_FORGE_GIT_SPARSE" = yes ]
}
git() {
  local at=1 one words=()
  for one in "${FORGE_GIT_DEFAULTS[@]}"; do words+=(-c "$one"); done
  while [ "$at" -le "$#" ]; do                # past git's own options, to the name of the command
    case "${!at}" in -C|-c|--git-dir|--work-tree|--namespace) at=$((at + 2)) ;; -*) at=$((at + 1)) ;; *) break ;; esac
  done
  if [ "$at" -le "$#" ] && [ "${!at}" = diff ]; then
    words+=("${@:1:at}" --no-ext-diff --no-textconv "${@:at+1}")       # no setting can turn these off
  elif [ "$at" -le "$#" ] && [[ "${!at}" = add || "${!at}" = rm ]] && _forge_git_knows_sparse; then
    words+=("${@:1:at}" --sparse "${@:at+1}")
  else
    words+=("$@")
  fi
  command git "${words[@]}"
}
