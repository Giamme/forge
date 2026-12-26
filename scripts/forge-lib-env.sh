#!/usr/bin/env bash
# Shared environment helpers for cross-platform shell entrypoints.
#
# On Windows (Git Bash / MSYS2), `python3` on PATH is often the Microsoft Store
# execution alias in WindowsApps while a real Python 3.9+ lives at `python` or
# `py -3`. Prepending a small per-user wrapper directory to PATH fixes every
# downstream `python3` call (in bash scripts and Windows subprocesses) with zero
# overhead or external commands on macOS/Linux.

source "${BASH_SOURCE[0]%/*}/forge-lib-git.sh"

# One repository can be named for every git: in a shell of yadm's or vcsh's, by git for an alias in a worktree and for a hook, in
# the terminal of the editor that a commit opened. A git in a task's worktree would work on that one: a scripted task emptied the
# user's own folder, and forge's commits came onto their branch. forge says itself which folder it means.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_NAMESPACE GIT_PREFIX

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

forge_ensure_python3() {
  forge_is_windows || return 0
  # Native Windows Python reads and writes in the ANSI code page (cp1252): a model's reply with a
  # curly quote was mangled and then lost when saved. UTF-8 mode, unless the user chose otherwise.
  export PYTHONUTF8="${PYTHONUTF8:-1}"

  local current exe win_exe cand base shim_dir shim cmd_shim expected cmd_expected
  current="$(command -v python3 2>/dev/null || true)"
  case "$current" in
    '') ;;
    *[Ww]indows[Aa]pps*) ;;
    */forge/bin/python3) ;;
    *) return 0 ;;
  esac

  exe=""
  for cand in python python3; do
    command -v "$cand" >/dev/null 2>&1 || continue
    case "$(command -v "$cand" 2>/dev/null || true)" in
      *[Ww]indows[Aa]pps*) continue ;;
    esac
    exe="$("$cand" -c 'import sys; print(sys.executable if sys.version_info >= (3, 9) else "")' 2>/dev/null || true)"
    [ -n "$exe" ] && break
  done
  if [ -z "$exe" ] && command -v py >/dev/null 2>&1; then
    # Python's install manager would fetch a Python for this one, unseen. Called by python3 later on, it says what it does.
    exe="$(PYTHON_MANAGER_AUTOMATIC_INSTALL=false py -3 -c 'import sys; print(sys.executable if sys.version_info >= (3, 9) else "")' 2>/dev/null || true)"
  fi
  [ -n "$exe" ] || return 0

  exe="${exe%$'\r'}"
  win_exe="$exe"
  if command -v cygpath >/dev/null 2>&1; then
    win_exe="$(cygpath -w "$exe" 2>/dev/null || printf '%s' "$exe")"
    exe="$(cygpath -u "$exe" 2>/dev/null || printf '%s' "$exe")"
  fi

  base="${LOCALAPPDATA:-${XDG_STATE_HOME:-${HOME:-}/.local/state}}"
  [ -n "$base" ] || return 0
  base="$(forge_posix_path "$base")"
  shim_dir="$base/forge/bin"
  ( umask 077 && mkdir -p "$shim_dir" ) 2>/dev/null || return 0

  shim="$shim_dir/python3"
  printf -v expected '#!/usr/bin/env bash\nexec %q "$@"\n' "$exe"
  if [ ! -x "$shim" ] || [ "$(cat "$shim" 2>/dev/null)" != "${expected%$'\n'}" ]; then
    printf '%s' "$expected" > "$shim" 2>/dev/null || return 0
    chmod +x "$shim" 2>/dev/null || true
  fi

  cmd_shim="$shim_dir/python3.cmd"
  printf -v cmd_expected '@echo off\r\n"%s" %%*\r\n' "$win_exe"
  if [ ! -f "$cmd_shim" ] || [ "$(cat "$cmd_shim" 2>/dev/null)" != "${cmd_expected%$'\n'}" ]; then
    printf '%s' "$cmd_expected" > "$cmd_shim" 2>/dev/null || true
  fi

  case ":$PATH:" in
    *":$shim_dir:"*) ;;
    *) export PATH="$shim_dir:$PATH" ;;
  esac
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
