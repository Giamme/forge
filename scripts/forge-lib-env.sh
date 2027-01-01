#!/usr/bin/env bash
# Shared environment helpers for cross-platform shell entrypoints.
#
# On Windows (Git Bash / MSYS2), `python3` on PATH is often the Microsoft Store
# execution alias in WindowsApps while a real Python 3.9+ lives at `python` or
# `py -3`. On macOS and Linux it can be a starter of pyenv, asdf or mise that has no
# Python to start in this project. Prepending a small per-user wrapper directory to PATH
# fixes every downstream `python3` call (in bash scripts and Windows subprocesses), with
# zero overhead or external commands on macOS/Linux where no such starter is on PATH.

source "${BASH_SOURCE[0]%/*}/forge-lib-git.sh"

# BASH_ENV, or SHELLOPTS exported, gives the habits of one's own shell to every script: a file is not written over, a
# pattern that finds nothing vanishes. forge's scripts are written for bash as it comes.
set +o noclobber +o noglob
shopt -u nullglob failglob dotglob nocaseglob nocasematch xpg_echo

# One repository can be named for every git: in a shell of yadm's or vcsh's, by git for an alias in a worktree and for a hook, in
# the terminal of the editor that a commit opened. A git in a task's worktree would work on that one: a scripted task emptied the
# user's own folder, and forge's commits came onto their branch. forge says itself which folder it means.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_NAMESPACE GIT_PREFIX

# What a run says goes through a process of its own, so that a reader that goes away does not end the run (outlive_the_reader in
# scripts/forge_proc.py). Some callers stop listening the moment a command ends: this one ends once that process has passed on the
# last line. What is started from here has no such process, hence the `unset`. 0 says that there is nothing to wait for, and nothing
# at all that whoever started the script has not seen to it.
FORGE_HEARD="${FORGE_HEARD_BY:-}"; unset FORGE_HEARD_BY
forge_said() { # the last step of the script's own EXIT trap: nothing can be said after it
  local waited=0
  [ "${FORGE_HEARD:-0}" != 0 ] && [ "$BASH_SUBSHELL" = 0 ] || return 0
  exec >&- 2>&-
  while [ "$waited" -lt 100 ] && kill -0 "$FORGE_HEARD" 2>/dev/null; do sleep 0.01; waited=$((waited + 1)); done
}
[ "${FORGE_HEARD:-0}" = 0 ] || trap forge_said EXIT

# bash 3.2, a Mac's, keeps the words that it could not write, to a terminal that is gone or to a log on a full disk, and puts them in
# front of what it writes next: the next $(...) got them, and a run ended with "harness 'claude' is not installed". An empty line to
# nowhere takes them out. bash 4 drops them by itself.
if [ "${BASH_VERSINFO[0]}" -lt 4 ]; then
  echo()   { builtin echo "$@"   || { builtin echo > /dev/null; return 1; }; }
  printf() { builtin printf "$@" || { builtin echo > /dev/null; return 1; }; }
fi

# With 2, Python drops the docstrings, and forge's commands take their usage text from there. 1 does all the rest of it.
case "${PYTHONOPTIMIZE:-0}" in 0|1) ;; *) export PYTHONOPTIMIZE=1 ;; esac

forge_is_windows() {
  case "${OSTYPE:-}" in
    msys*|cygwin*) [ "${FORGE_WIN_MODE:-native}" != msys2 ] ;;   # MSYS2 mode (#164) runs forge as on POSIX
    *) return 1 ;;
  esac
}

# Any Windows host, MSYS2 mode (#164) included: for what neither mode offers, such as live steering (#252, #278).
forge_on_windows_host() {
  case "${OSTYPE:-}" in msys*|cygwin*) return 0 ;; *) return 1 ;; esac
}

forge_posix_path() {
  local p="${1:-}"
  p="${p%$'\r'}"
  if [ -n "$p" ] && forge_is_windows && command -v cygpath >/dev/null 2>&1; then
    cygpath -u "$p" 2>/dev/null || printf '%s\n' "$p"
  else
    printf '%s\n' "$p"
  fi
}

forge_win_path() {
  local p="${1:-}"
  p="${p%$'\r'}"
  if [ -n "$p" ] && forge_is_windows && command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$p" 2>/dev/null || printf '%s\n' "$p"
  else
    printf '%s\n' "$p"
  fi
}

forge_host_path() {
  local p="${1:-}"
  p="${p%$'\r'}"
  if [ -n "$p" ] && forge_is_windows && command -v cygpath >/dev/null 2>&1; then
    cygpath -m "$p" 2>/dev/null || printf '%s\n' "$p"
  else
    printf '%s\n' "$p"
  fi
}

# forge_repo_memory_off REPO: `forge setup` chose no project memory for this clone
# (git config forge.memory off). The env var and --no-memory work as before, on top.
forge_repo_memory_off() {
  [ "$(git -C "${1:-.}" config --get forge.memory 2>/dev/null)" = off ]
}

# The program behind a command that starts Python, nothing where it does not start or is older than forge needs.
_forge_python_of() { # _forge_python_of <command> [arg...]
  "$@" -c 'import sys; sys.stdout.write(sys.executable if sys.version_info >= (3, 9) else "")' 2>/dev/null || true
}

# Written beside its place and then moved there: another script of forge's may start it at this moment.
_forge_python_wrapper() { # _forge_python_wrapper <file> <text>
  if [ "$(cat "$1" 2>/dev/null)" = "${2%$'\n'}" ]; then return 0; fi
  { printf '%s' "$2" > "$1.$$" && chmod +x "$1.$$" && mv -f "$1.$$" "$1"; } 2>/dev/null || { rm -f "$1.$$"; return 1; }
}

# On Windows python3 can be the Store's alias, or missing. The Python behind `python` or `py -3` does then.
_forge_python3_windows() {
  local exe="" win_exe cand dir text
  case "$(command -v python3 2>/dev/null || true)" in
    '') ;;
    *[Ww]indows[Aa]pps*) ;;
    */forge/bin/python3) ;;
    *) return 0 ;;
  esac
  for cand in python python3; do
    case "$(command -v "$cand" 2>/dev/null || true)" in
      ''|*[Ww]indows[Aa]pps*) continue ;;
    esac
    exe="$(_forge_python_of "$cand")"
    [ -n "$exe" ] && break
  done
  if [ -z "$exe" ] && command -v py >/dev/null 2>&1; then
    # Python's install manager would fetch a Python for this one, unseen. Called by python3 later on, it says what it does.
    exe="$(PYTHON_MANAGER_AUTOMATIC_INSTALL=false; export PYTHON_MANAGER_AUTOMATIC_INSTALL; _forge_python_of py -3)"
  fi
  [ -n "$exe" ] || return 0

  win_exe="$exe"
  if command -v cygpath >/dev/null 2>&1; then
    win_exe="$(cygpath -w "$exe" 2>/dev/null || printf '%s' "$exe")"
    exe="$(cygpath -u "$exe" 2>/dev/null || printf '%s' "$exe")"
  fi

  dir="${LOCALAPPDATA:-${XDG_STATE_HOME:-${HOME:-}/.local/state}}"
  dir="$(forge_posix_path "$dir")/forge/bin"
  ( umask 077 && mkdir -p "$dir" ) 2>/dev/null || return 0
  printf -v text '#!/usr/bin/env bash\nexec %q "$@"\n' "$exe"
  _forge_python_wrapper "$dir/python3" "$text" || return 0
  printf -v text '@echo off\r\n"%s" %%*\r\n' "$win_exe"
  _forge_python_wrapper "$dir/python3.cmd" "$text" || true
  case ":$PATH:" in
    *":$dir:"*) ;;
    *) export PATH="$dir:$PATH" ;;
  esac
}

# On macOS and Linux python3 can be a starter of pyenv, asdf or mise, in a folder of theirs called shims. It goes by the folder that
# one is in, and where a project pins a Python that this computer does not have it starts none. (uv pins one in each project
# that it makes, and gets it by itself.) For forge any Python does: the one that the person has everywhere else, or the next one
# on PATH. The wrapper asks the starter first each time, since the checks of a project that has its Python run with that one.
_forge_python3_starters() { # _forge_python3_starters [argument...]: a folder among them, and a plan's repository, is looked at too
  local starter exe="" dir repo text missing=0
  case ":$PATH:" in */shims:*) ;; *) return 0 ;; esac
  starter="$(command -v python3 2>/dev/null || true)"
  case "$starter" in */shims/python3) ;; *) return 0 ;; esac
  for dir in . "$@"; do
    [ -d "$dir" ] || continue
    (cd "$dir" && "$starter" -c '') </dev/null >/dev/null 2>&1 || missing=1
    for repo in "$dir/repo" "$dir"/repos/*/repo; do       # the second: of a run in several repositories
      [ ! -f "$repo" ] || (cd "$(cat "$repo")" 2>/dev/null || exit 0; "$starter" -c '') </dev/null >/dev/null 2>&1 || missing=1
    done
    [ "$missing" = 0 ] || break
  done
  [ "$missing" = 1 ] || return 0

  exe="$(cd "${HOME:-/}" 2>/dev/null && _forge_python_of "$starter")"
  while [ -z "$exe" ] && IFS= read -r -d : dir; do
    case "$dir" in */shims) continue ;; esac
    [ ! -x "$dir/python3" ] || exe="$(_forge_python_of "$dir/python3")"
  done <<< "$PATH:"
  [ -n "$exe" ] || return 0

  dir="${XDG_STATE_HOME:-${HOME:-}/.local/state}/forge/bin"
  ( umask 077 && mkdir -p "$dir" ) 2>/dev/null || return 0
  printf -v text '#!/usr/bin/env bash\n! %q -c "" </dev/null >/dev/null 2>&1 || exec %q "$@"\nexec %q "$@"\n' "$starter" "$starter" "$exe"
  _forge_python_wrapper "$dir/python3" "$text" || return 0
  export PATH="$dir:$PATH"
}

# A python3 on PATH that starts, for forge's scripts and for the Python programs that start others.
forge_ensure_python3() { # forge_ensure_python3 [argument...]: those of the script
  if forge_is_windows; then
    # Native Windows Python reads and writes in the ANSI code page (cp1252): a model's reply with a
    # curly quote was mangled and then lost when saved. UTF-8 mode, unless the user chose otherwise.
    export PYTHONUTF8="${PYTHONUTF8:-1}"
    _forge_python3_windows
  else
    _forge_python3_starters "$@"
  fi
}

_FORGE_ENV_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# The number that Windows knows a process of this shell by, nothing once it has ended: to Windows the shell's own number
# is some other program's. Elsewhere, MSYS2 mode included (/proc/<pid>/winpid exists there too), the pid as it is.
forge_winpid() {
  local pid="${1:-}" win=""
  [ -n "$pid" ] || return 0
  if ! forge_is_windows; then printf '%s\n' "$pid"; return 0; fi
  read -r win 2>/dev/null < "/proc/$pid/winpid" || win=""
  printf '%s\n' "${win%$'\r'}"
}

# Whether a process of this shell stands for a native Windows program: python, node, and git, but not a shell or sleep.
forge_runs_native() { # forge_runs_native <pid>
  local program=""
  forge_is_windows || return 1
  read -r program 2>/dev/null < "/proc/${1:-0}/exename" || true
  case "$program" in ''|/usr/bin/*|/bin/*) return 1 ;; esac
}

# Ends one process of this shell. With a native program Git Bash's own kill ends every process that names its number as its
# parent, and those can be the user's: most of their programs name a parent that ended long ago, and Windows gives numbers
# out again. So forge ends it itself, with what it started: forge-guard.py goes by the start times too.
forge_kill() { # forge_kill <pid> [TERM|KILL]
  local pid="${1:-}" win=""
  [ -n "$pid" ] || return 0
  ! forge_runs_native "$pid" || win="$(forge_winpid "$pid")"
  [ -z "$win" ] || ! python3 "$_FORGE_ENV_DIR/forge-guard.py" stop-tree "$win" --wait 2 </dev/null >/dev/null 2>&1 || return 0
  kill -s "${2:-TERM}" "$pid" 2>/dev/null
}

forge_kill_children() {
  local pid="${1:-}" sig="${2:-TERM}" cpid winpid
  [ -n "$pid" ] || return 0
  if command -v pkill >/dev/null 2>&1; then
    pkill "-$sig" -P "$pid" 2>/dev/null || true
    return 0
  fi
  # Git Bash has no pkill. What a native program started only Windows knows. What a shell started only the shell's own list
  # says: a program that takes another's place there (exec, as in forge's own python3) is a new process to Windows.
  [ -r "/proc/$pid/winpid" ] || return 0
  if forge_runs_native "$pid"; then
    winpid="$(forge_winpid "$pid")"
    [ -z "$winpid" ] || python3 "$_FORGE_ENV_DIR/forge-guard.py" kill-children "$winpid" "$sig" 2>/dev/null || true
  else
    while read -r cpid; do forge_kill "$cpid" "$sig" || true; done \
      < <(ps -ef 2>/dev/null | awk -v p="$pid" '$3 == p { print $2 }')
  fi
}

forge_kill_group() {
  local pid="${1:-}" sig="${2:-TERM}"
  [ -n "$pid" ] || return 0
  kill -s "$sig" -- "-$pid" 2>/dev/null || true
  if forge_is_windows && [ -r "/proc/$pid/winpid" ]; then
    forge_kill_children "$pid" "$sig"
  fi
}

# What a person's own command leaves at work, such as a server for its tests, must not keep the lock of the run that started it:
# before that ended, nobody could take the run into their branch or start it again. The shell that waits for the command keeps it.
forge_unlock() {
  case "${FORGE_LOCK_FD:-}" in ''|*[!0-9]*) ;; *) eval "exec $FORGE_LOCK_FD>&-" ;; esac
}

# First in whatever a signal sets off, and at the end of a script: nothing that starts from here on reads the terminal. In Git Bash's
# own window it could wait for ever, as it starts, for what a program had taken that Ctrl-C ended, and the prompt did not come back.
forge_reads_no_more() { exec </dev/null; }

# Whether anything of a process group still runs. A signal reaches a program that has ended too, until its parent collects it, and
# in a container whose first program is `sleep infinity` nobody ever does. Linux says in /proc which those are.
forge_group_runs() { # forge_group_runs <group>
  local one line stat ended=0
  kill -0 -- "-$1" 2>/dev/null || return 1
  for one in /proc/[0-9]*/stat; do
    { read -r line < "$one"; } 2>/dev/null || continue
    stat=(${line##*) })   # behind the program's name, which can hold anything: its state, its parent, its group, ... its threads
    [ "${stat[2]:-}" = "$1" ] || continue
    case "${stat[0]}${stat[17]:-}" in Z[01]|X[01]) ended=1 ;; *) return 0 ;; esac   # its first thread can end and others go on
  done
  [ "$ended" = 0 ]   # none of it is listed there: the signal's word stands
}

# Refused in one line, before anything is done, where this user cannot write: in the sandbox of an agent most of the computer is
# read-only. The permission bits do not tell that everywhere, so it is tried. A folder that is not there yet goes by the one that it
# would be made in.
forge_need_writing() { # forge_need_writing <folder>...
  local folder try
  for folder in "$@"; do
    while [ ! -d "$folder" ]; do
      case "$folder" in ?*/*) folder="${folder%/*}" ;; /*) folder=/ ;; *) folder=. ;; esac
    done
    try="${folder%/}/.forge-$$"
    if { : > "$try"; } 2>/dev/null; then rm -f "$try"; else python3 "$_FORGE_ENV_DIR/forge_sandbox.py" "$folder" || exit 3; fi
  done
}

# The same for what a command does to a plan's repository: branches and worktrees are made in its .git, and the worktrees stand
# in a folder of their own.
forge_need_writing_for() { # forge_need_writing_for <plan or repository>
  local repo="$1" common trees="" home
  if [ -f "$1/repo" ]; then
    repo="$(cat "$1/repo")"
    trees="$(head -1 "$1/wt_root" 2>/dev/null)"
    for home in "$1"/repos/*; do [ ! -f "$home/repo" ] || forge_need_writing_for "$home"; done      # a run in several repositories
  fi
  common="$(cd "$repo" 2>/dev/null && cd "$(git rev-parse --git-common-dir 2>/dev/null)" 2>/dev/null && pwd)" || return 0
  forge_need_writing "$common"
  [ ! -d "$trees" ] || forge_need_writing "$trees"
}

# Create a live directory link (<src> -> <dest>). Uses NTFS directory junctions on Windows
# (no admin/Developer Mode required; unlike MSYS `ln -sfn`, edits remain live and `-L` works).
forge_link_dir() {
  local src="${1:-}" dest="${2:-}"
  if forge_is_windows; then
    if [ -L "$dest" ]; then
      rmdir "$dest" 2>/dev/null || rm -f "$dest" 2>/dev/null || true
    fi
    MSYS_NO_PATHCONV=1 cmd /c mklink /J "$(forge_win_path "$dest")" "$(forge_win_path "$src")" >/dev/null 2>&1
    return $?
  fi
  ln -sfn "$src" "$dest"
}

# Mark an earlier verification result STALE when accepted.integration moves past verification.commit
# (#194): accept and deferred merges leave the new tip unverified until run or integrate verifies it.
mark_verification_stale() { # mark_verification_stale <plan> <new-tip>
  local plan="$1" tip="${2:-}" cur_status cur_vc
  cur_status="$(cat "$plan/verification.status" 2>/dev/null || true)"
  case "$cur_status" in
    PASS|FAIL|INTERRUPTED)
      cur_vc="$(cat "$plan/verification.commit" 2>/dev/null || true)"
      if [ "$cur_vc" != "$tip" ]; then
        echo STALE > "$plan/verification.status"
        rm -f "$plan/verification.exit"
      fi ;;
  esac
}
