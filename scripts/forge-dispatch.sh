#!/usr/bin/env bash
# forge-dispatch.sh — resolve a forge spec (alias[:effort[:harness]]) into a real
# CLI invocation and run it. Harness-agnostic: needs only bash + coreutils, so it
# behaves identically whether the orchestrator is codex, claude, openclaude or
# opencode.
#
# Usage:
#   forge-dispatch.sh doctor          (harnesses: codex claude openclaude opencode antigravity grok pi kimi copilot qwen vibe)
#   forge-dispatch.sh dwarf <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
#   forge-dispatch.sh qa    <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
#                                  [--native-review [--review-base <ref>]]
#   forge-dispatch.sh qa <spec> ... --continue-session <id>   continue that reviewer session
#                                  (claude, openclaude, codex; custom prompt only)
#   forge-dispatch.sh dwarf <spec> ... --continue-session <id>   continue that implementer session
#                                  (claude, openclaude)
#   forge-dispatch.sh dwarf <spec> ... --steer <plan> <task> <attempt>   live steering (#252): a claude or
#                                  openclaude implementer takes the task's `forge control steer --now`
#                                  messages while it runs (stream-json input fed by forge-control.py)
#   forge-dispatch.sh side  <spec> --prompt-file <f> [--repo <dir>] [--run-dir <d>] [--yolo] [--dry-run]
#                                  read-only; a brief or summary dispatch (default effort low)
#   forge-dispatch.sh side <spec> ... --continue-session <id>   continue that session (claude, openclaude,
#                                  codex): the prompt goes as it is, with no preamble (forge run chat)
#   any role: [--no-ripwire] [--ripwire-query-file <requirements>]
#   qa, planner, side: [--also <dir>]...   another repository to read, beside --repo: a plan or a question about several.
#                                  A harness that keeps an agent to its own folder is told of it; the others read there anyway
#   any role: [--timeout <seconds>]   0 disables the watchdog
#   any role: [--stream]           claude, openclaude: the log gets the answer's text as it is written
#                                  (--include-partial-messages), so a caller can show it coming. Other
#                                  harnesses, and a CLI that does not advertise the flag, run as before
#   any role: [--service-tier fast]   codex and claude only; any other harness exits 3
#                                  before it runs. doctor --spec takes the same option.
#   any role: [--image <file>]...   pictures for the model: a UI task's captures for a reviewer (#272), what the
#                                  user attached to a message (forge run chat). codex gets them attached
#                                  (--image); a codex whose help lacks the flag, and every other harness,
#                                  reads the files the prompt lists instead
#   any role: [--agent-spec <file>]   the attempt's agent, skills (#238; forge-skillset.py spec writes it) and
#                                  tools servers (forge run chat --setup): exits 3 before the harness starts
#                                  when the harness cannot have them
#   forge-dispatch.sh doctor --spec <spec> [--role dwarf|qa|planner|side] [--service-tier fast]
#                                  A measured slowdown is `forge: note: …` on stderr, never in
#                                  the resolved block. A plain dispatch does not print it.
#   forge-dispatch.sh efforts --spec <spec>
#                                  the efforts this pairing accepts, weakest first, one per
#                                  line. Prints nothing when the pairing has no ladder or no
#                                  effort dial. A literal model id (an alias with no row for the
#                                  named harness) takes its harness's whole ladder, as on a
#                                  dispatch. Exit 2 for an alias the registry does not know when
#                                  no harness is named. Never dispatches, never needs the
#                                  harness installed, and never writes a file.
#
# Timeout precedence: --timeout, then FORGE_TIMEOUT (both used as given, 0 included),
#   then the registry row's optional 5th `timeout` column, then the built-in 2700 (45m).
#   A registry or built-in value is scaled by the resolved effort: <= high x1,
#   xhigh x4/3, max/ultra/ultracode x2. The limit and its source are recorded as
#   `timeout=` / `timeout_source=` in $ROLE.resolved.
#
# Environment: FORGE_REGISTRY      alternate registry file (default: <skill>/registry.tsv)
#              FORGE_ORPHAN_GUARD  off = do not run the harness in its own process group
#                                  (default on)
#              FORGE_RESULT_GRACE  claude/openclaude: seconds a log that ends in the model's final
#                                  result may stay silent before forge ends the harness (an open
#                                  background task keeps it up); default 1800, 0 = off. Either way
#                                  a dispatch killed after that result is not a timeout.
#              FORGE_SESSION_TOOLS claude/openclaude: `lean` (default) gives a role only the built-in
#                                  tools a worker uses (LEAN_TOOLS below); `full` the CLI's whole set,
#                                  with its web, sub-agent and skill tools. A role with an agent or
#                                  forced skills always gets the whole set
#              FORGE_CACHE_TTL     claude: how long a session's prompt cache lives: 5m (default for
#                                  every session but the chat), 1h, or cli = the CLI's own choice. A
#                                  lifetime chosen in the CLI's environment variables stays
#              FORGE_LIVE_STEER    off = never run an implementer live, --steer or not (default on)
#              FORGE_LIVE_GRACE    live steering: seconds of silence after the final result, with no
#                                  background task open, before forge ends the harness (default 10;
#                                  its input stays open, so it never exits by itself)
#
# Exit codes: 0 ok | 2 usage/resolution error | 3 harness missing or unusable
#             (including a --service-tier fast the harness cannot take per invocation)
#             4 backend ran but failed | 7 backend exceeded --timeout and was killed
#               (not when its log ended in a final result and only background tasks kept it up:
#               that result stands, as after FORGE_RESULT_GRACE; $ROLE.settled says which)
#             8 infrastructure failure (auth, usage_limit, budget, capacity, rate_limit,
#               provider_down, network, or an empty answer; forge_infra.py says what each
#               means): the model never got to do its work. $ROLE.infra says which.
#               A DWARF that exits 0 with an empty final message also writes $ROLE.infra
#               (class=empty) but still exits 0, as does one its CLI cancelled (class=cancelled);
#               consult the file only if the diff is empty. A DWARF that ran out of output room
#               before it replied (#277) exits 0 with $ROLE.cutoff instead: its attempt failed,
#               it is not infrastructure.
#             9 the session was not continued (--continue-session only): the harness cannot
#               continue one, or it ran and failed. The caller may dispatch fresh; dispatch
#               never does, so each dispatch keeps its own record. $ROLE.continue says why.
# A process still alive in the harness's group after it exited, or one the harness started
# that moved to a session of its own (#129), is killed and listed in $ROLE.orphans (only
# written when there is something to list). A timeout ends them the same way.
set -uo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# Windows: re-run inside MSYS2 when started from Git Bash (no-op elsewhere).
. "$SKILL_DIR/scripts/forge-win.sh"
source "$SKILL_DIR/scripts/forge-lib-env.sh"
# Whoever takes in what this dispatch does (forge_proc.ending_with_this), for the follower of its harness and not for the harness
# itself. When the nearest one is gone already, the names came with an old environment and mean nothing.
OWNERS="${FORGE_ENDS_WITH:-}"; unset FORGE_ENDS_WITH
[ -z "$OWNERS" ] || kill -0 "${OWNERS##* }" 2>/dev/null || OWNERS=""
forge_ensure_python3 "$@"
REGISTRY="${FORGE_REGISTRY:-$SKILL_DIR/registry.tsv}"
RUNTIME="$SKILL_DIR/scripts/forge-runtime.py"
GUARD="$SKILL_DIR/scripts/forge-guard.py"

die()  { printf 'forge: %s\n' "$1" >&2; exit "${2:-2}"; }
note() { printf 'forge: %s\n' "$*" >&2; }

# --- effort ladders -----------------------------------------------------------
# codex does NOT validate model_reasoning_effort: a typo runs at some silent
# default instead of erroring. So forge validates before dispatch — a run at the
# wrong effort is expensive and invisible, which is exactly the failure worth
# spending ten lines to prevent.
ladder_for() {
  case "$1" in
    codex)       echo "low medium high xhigh max ultra" ;;
    claude)      echo "low medium high xhigh max" ;;
    openclaude)  echo "low medium high xhigh max ultracode" ;;
    antigravity) echo "low medium high" ;;
    grok)        echo "low medium high xhigh max" ;;   # each model offers a subset (registry)
    pi)          echo "low medium high xhigh max" ;;   # it lowers one the model lacks, and says nothing
    kimi)        echo "low medium high xhigh max" ;;   # K3 has low, high and max (registry)
    copilot)     echo "low medium high xhigh max" ;;   # each model offers a subset
    qwen)        echo "low medium high xhigh max" ;;
    vibe)        echo "low medium high xhigh max" ;;   # Mistral Large 4 has low, medium and high (registry)
    opencode)    echo "" ;;   # --variant is provider-specific; forwarded verbatim
    *)           echo "" ;;
  esac
}

# The harness name is not always the binary name.
binary_for() {
  case "$1" in antigravity) echo agy ;; *) echo "$1" ;; esac
}

# Resolve a harness CLI: first PATH, then well-known per-user Windows install paths.
resolve_binary() { # resolve_binary <harness> -> path on stdout, exit 1 if missing
  local name bin cand localappdata appdata userprofile
  name="$(binary_for "$1")"
  if bin="$(command -v "$name" 2>/dev/null)" && [ -n "$bin" ]; then
    printf '%s\n' "$bin"; return 0
  fi
  forge_is_windows || return 1
  if bin="$(command -v "$name.cmd" 2>/dev/null)" && [ -n "$bin" ]; then
    printf '%s\n' "$bin"; return 0
  fi
  localappdata="$(forge_posix_path "${LOCALAPPDATA:-}")"
  appdata="$(forge_posix_path "${APPDATA:-}")"
  userprofile="$(forge_posix_path "${USERPROFILE:-}")"
  case "$1" in
    antigravity)
      for cand in ${localappdata:+"$localappdata/agy/bin/agy.exe"}; do
        [ -f "$cand" ] && { printf '%s\n' "$cand"; return 0; }
      done ;;
    opencode)
      if bin="$(command -v opencode-cli 2>/dev/null)" && [ -n "$bin" ]; then
        printf '%s\n' "$bin"; return 0
      fi
      for cand in \
        ${localappdata:+"$localappdata/Programs/@opencode-aidesktop/resources/opencode-cli.exe"} \
        ${appdata:+"$appdata/npm/opencode.cmd"} \
        ${appdata:+"$appdata/npm/opencode"}; do
        [ -f "$cand" ] && { printf '%s\n' "$cand"; return 0; }
      done ;;
    claude)
      for cand in \
        ${userprofile:+"$userprofile/.local/bin/claude.exe"} \
        ${HOME:+"$HOME/.local/bin/claude.exe"}; do
        [ -f "$cand" ] && { printf '%s\n' "$cand"; return 0; }
      done ;;
    openclaude|codex|pi|kimi|copilot|qwen)
      for cand in \
        ${appdata:+"$appdata/npm/$name.cmd"} \
        ${appdata:+"$appdata/npm/$name"}; do
        [ -f "$cand" ] && { printf '%s\n' "$cand"; return 0; }
      done ;;
    vibe)
      for cand in \
        ${userprofile:+"$userprofile/.local/bin/vibe.exe"} \
        ${HOME:+"$HOME/.local/bin/vibe.exe"}; do
        [ -f "$cand" ] && { printf '%s\n' "$cand"; return 0; }
      done ;;
  esac
  return 1
}

# Every effort word forge recognizes, weakest first. Used only to tell "you asked
# for more thinking than this pairing offers" (clamp, keep going) apart from "that
# is not an effort level" (stop). ultra and ultracode are each their harness's top
# tier under different names, so they rank together.
CANON="low medium high xhigh max ultra ultracode"
rank_of() {
  case "$1" in
    low) echo 0 ;; medium) echo 1 ;; high) echo 2 ;; xhigh) echo 3 ;;
    max) echo 4 ;; ultra|ultracode) echo 5 ;; *) echo -1 ;;
  esac
}

idx_in() { # idx_in <needle> <space-separated haystack> -> index or -1
  local n="$1" i=0 w
  for w in $2; do [ "$w" = "$n" ] && { echo "$i"; return; }; i=$((i+1)); done
  echo -1
}

# --- registry lookup ----------------------------------------------------------
# The fourth and fifth fields print "-" when empty, because `IFS=$'\t' read` treats tab as
# whitespace and would collapse an empty field into its neighbour.
lookup() { # lookup <alias> [harness] -> "harness<TAB>model<TAB>ceiling<TAB>timeout"
  local alias="$1" want="${2:-}"
  awk -F'\t' -v a="$alias" -v h="$want" '
    /^#/ || NF < 3 { next }
    $1 == a && (h == "" || $2 == h) {
      t = $5; gsub(/[ \t\r]+$/, "", t)
      print $2 "\t" $3 "\t" ($4 == "" ? "-" : $4) "\t" (t == "" ? "-" : t); exit
    }
  ' "$REGISTRY"
}

known_harness() {
  case "$1" in codex|claude|openclaude|opencode|antigravity|grok|pi|kimi|copilot|qwen|vibe) return 0 ;; *) return 1 ;; esac
}

# Read-only listing of the efforts a pairing accepts. Resolves alias, default harness and the
# effort column the same way a dispatch does, then prints. No harness binary, no run dir.
efforts_cmd() { # efforts_cmd --spec <spec>
  if [ "${1:-}" != --spec ] || [ $# -ne 2 ]; then
    die "usage: forge-dispatch.sh efforts --spec <spec>"
  fi
  local SPEC="$2" ALIAS="" REST="" H="" HARNESS="" ROW="" MODEL="" CEILING="" timeout=""
  local LADDER="" ALLOWED="" top="" w="" pad=""
  ALIAS="${SPEC%%:*}"
  REST="${SPEC#*:}"
  if [ "$REST" = "$SPEC" ]; then HARNESS=""
  else
    H="${REST#*:}"
    if [ "$H" = "$REST" ]; then HARNESS=""; else HARNESS="$H"; fi
  fi
  [ -n "$ALIAS" ] || die "empty alias in spec '$SPEC'"
  if [ -n "$HARNESS" ] && ! known_harness "$HARNESS"; then
    die "unknown harness '$HARNESS' (expected codex, claude, openclaude, opencode, antigravity, grok, pi, kimi, copilot, qwen or vibe)"
  fi
  ROW="$(lookup "$ALIAS" "$HARNESS")"
  if [ -z "$ROW" ]; then
    # As on a dispatch: with a harness named, an alias with no row for it is a literal model
    # id with no ceiling; with none named, an alias the registry does not know is an error.
    [ -n "$HARNESS" ] || die "'$ALIAS' is not a known alias"
    CEILING="-"
  else
    IFS=$'\t' read -r HARNESS MODEL CEILING timeout <<< "$ROW"
  fi
  LADDER="$(ladder_for "$HARNESS")"
  [ -n "$LADDER" ] || exit 0          # opencode and anything else with no effort dial
  case "$CEILING" in
    none) exit 0 ;;
    -)  # no ceiling: a dispatch takes any word of the harness's ladder
      for w in $LADDER; do printf '%s\n' "$w"; done
      ;;
    "<="*)
      top="${CEILING#<=}"
      for w in $LADDER; do
        printf '%s\n' "$w"
        [ "$w" = "$top" ] && break
      done
      ;;
    *)
      # The list form, weakest first in ladder order. A listed word the ladder does not know
      # is not printed: a dispatch at it stops with "invalid effort".
      ALLOWED="$(printf '%s' "$CEILING" | tr ',' ' ')"
      pad=" $ALLOWED "
      for w in $LADDER; do
        case "$pad" in *" $w "*) printf '%s\n' "$w" ;; esac
      done
      ;;
  esac
  exit 0
}

# --- doctor -------------------------------------------------------------------
doctor() {
  local rc=0 h bin
  printf '%-12s %-10s %s\n' HARNESS STATUS DETAIL
  for h in codex claude openclaude opencode antigravity grok pi kimi copilot qwen vibe; do
    bin="$(resolve_binary "$h" 2>/dev/null)"
    if [ -z "$bin" ]; then
      printf '%-12s %-10s %s\n' "$h" MISSING "$(binary_for "$h") not on PATH"; rc=1; continue
    fi
    printf '%-12s %-10s %s\n' "$h" "found" "$bin"
  done
  python3 "$SKILL_DIR/scripts/forge-ripwire.py" --doctor
  printf '\n'
  python3 "$SKILL_DIR/scripts/forge-skills.py" doctor 2>/dev/null || true
  cat <<'EOT'

Binary presence is not reachability. A harness can be installed and still fail on
auth or billing (opencode in particular fails this way), and that failure only
shows up mid-dispatch. To prove a pairing end to end before spending a real run:

  forge-dispatch.sh dwarf <spec> --prompt-file /dev/stdin --repo <scratch dir> \
      <<< 'Reply with exactly: FORGE_OK'
EOT
  return $rc
}

[ $# -ge 1 ] || die "usage: forge-dispatch.sh <doctor|dwarf|qa|planner|side|efforts> [spec] [options]"
if [ "$1" = efforts ]; then shift; efforts_cmd "$@"; exit $?; fi
ROLE="$1"; shift
if [ "$ROLE" = report ]; then python3 "$RUNTIME" report "${1:?report needs a run directory}"; exit $?; fi
PREFLIGHT=0
if [ "$ROLE" = doctor ]; then
  if [ $# = 0 ]; then doctor; exit $?; fi
  [ "${1:-}" = --spec ] || die "doctor accepts --spec <spec> [--role dwarf|qa|planner|side] [--service-tier fast]"
  SPEC_CHECK="${2:?--spec needs a spec}"; shift 2
  ROLE=dwarf
  if [ "${1:-}" = --role ]; then ROLE="${2:?}"; shift 2; fi
  PREFLIGHT=1
  CHECK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/forge-doctor.XXXXXX")" || exit 3
  trap 'rm -rf "$CHECK_DIR"' EXIT
  echo 'Offline capability check' > "$CHECK_DIR/input"
  set -- "$SPEC_CHECK" --run-dir "$CHECK_DIR" --prompt-file "$CHECK_DIR/input" "$@"
fi
case "$ROLE" in dwarf|qa|planner|side) ;; *) die "unknown role '$ROLE' (expected dwarf, qa, planner, side or doctor)" ;; esac

# qa, planner and side all read the repo and write nothing to it: a reviewer that
# can edit the diff is no longer an independent check of it, a planner that edits
# has quietly become the dwarf, and a side dispatch (a brief or a summary) must
# not touch the work it is reading. They share one permission profile.
# FIXES=1 (--fixes, role qa): the reviewer repairs its own copy of the change, so it gets the implementer's
# permissions there. What may reach the task is forge's decision, never the harness's (forge_take_fixes).
FIXES=0
scratch_role() { case "$ROLE" in qa|planner|side) return 0 ;; *) return 1 ;; esac; }   # it gets a temp dir of its own
read_only_role() { [ "$FIXES" != 1 ] && scratch_role; }
# The built-in tools of a Claude Code session forge dispatches. Every tool's description is sent with every
# turn: the CLI's whole set, with the list of installed skills that comes with the Skill tool, opened each
# session at about 27,000 tokens and this list opens it at 8,500. Over 2,155 implementer and reviewer sessions of
# the benches (docs/bench-loop.md) workers used Bash, Read, Edit and Write; any other tool, fewer than 45 times.
# ToolSearch stays so that the user's own MCP tools are still found, and Skill is added where the repository has
# skills of its own. A read-only role loses the edit tools below.
LEAN_TOOLS="Bash,Read,Edit,Write,Glob,Grep,NotebookEdit,ToolSearch"
LEAN=0
[ $# -ge 1 ] || die "role '$ROLE' needs a spec, e.g. sol:xhigh:openclaude"
SPEC="$1"; shift

RIPWIRE_QUERY=""
OUTPUT=full
REPO="$PWD"; RUN_DIR=""; PROMPT_FILE=""; YOLO=0; DRY=0; REVIEW_BASE=""; PROMPT_VIA_STDIN=0; NATIVE_REVIEW=0; CONTINUE_ID=""; CONTINUE_GIVEN=0; AGY_TIMEOUT="30m"; TIMEOUT_FLAG=""; SERVICE_TIER=""
LIVE=0; LIVE_PLAN=""; LIVE_TASK=""; LIVE_ATTEMPT=""; STREAM=0
AGENT_SPEC=""; AGENT_ARGS=(); AGENT_ENV=(); AGENT_READS=0
IMAGES=(); ALSO=()
while [ $# -gt 0 ]; do
  case "$1" in
    --no-ripwire) export FORGE_RIPWIRE=off; shift ;;
    --ripwire-query-file) RIPWIRE_QUERY="${2:?}"; shift 2 ;;
    --output) OUTPUT="${2:?}"; shift 2 ;;
    --repo)         REPO="${2:?--repo needs a value}"; shift 2 ;;
    --also)         [ $# -ge 2 ] && [ -d "$2" ] || die "--also needs a directory"; ALSO+=("$(cd "$2" && pwd)"); shift 2 ;;
    --run-dir)      RUN_DIR="${2:?--run-dir needs a value}"; shift 2 ;;
    --prompt-file)  PROMPT_FILE="${2:?--prompt-file needs a value}"; shift 2 ;;
    --review-base)  REVIEW_BASE="${2:?--review-base needs a value}"; shift 2 ;;
    --native-review) NATIVE_REVIEW=1; shift ;;
    --continue-session) [ $# -ge 2 ] || die "--continue-session needs a session id"; CONTINUE_ID="$2"; CONTINUE_GIVEN=1; shift 2 ;;
    --agy-timeout)  AGY_TIMEOUT="${2:?--agy-timeout needs a value}"; shift 2 ;;
    --timeout)      TIMEOUT_FLAG="${2:?--timeout needs a value in seconds, 0 to disable}"; shift 2 ;;
    --service-tier) [ $# -ge 2 ] || die "--service-tier needs a value"; [ "$2" = fast ] || die "--service-tier accepts only fast"; SERVICE_TIER=fast; shift 2 ;;
    --yolo)         YOLO=1; shift ;;
    --stream)       STREAM=1; shift ;;
    --fixes)        FIXES=1; shift ;;
    --dry-run)      DRY=1; shift ;;
    --steer)        [ $# -ge 4 ] || die "--steer needs a plan dir, a task id and an attempt number"
                    LIVE_PLAN="$2"; LIVE_TASK="$3"; LIVE_ATTEMPT="$4"; shift 4 ;;
    --agent-spec)   AGENT_SPEC="${2:?--agent-spec needs a file}"; shift 2 ;;
    --image)        [ $# -ge 2 ] && [ -f "$2" ] || die "--image needs an image file"; IMAGES+=("$2"); shift 2 ;;
    *)              die "unknown option '$1'" ;;
  esac
done

case "$OUTPUT" in summary|full) ;; *) die "--output must be summary or full" ;; esac
[ "${#ALSO[@]}" = 0 ] || read_only_role || die "--also is for a role that only reads (qa, planner or side): an implementer works in one repository"
# Where the limit comes from is part of the record, so --timeout and FORGE_TIMEOUT are kept
# apart from the registry and built-in values instead of being folded into one variable.
case "$TIMEOUT_FLAG" in *[!0-9]*) die "--timeout must be a nonnegative integer" ;; esac
case "${FORGE_TIMEOUT:-}" in *[!0-9]*) die "FORGE_TIMEOUT must be a nonnegative integer" ;; esac
[ -z "${FORGE_REGISTRY:-}" ] || [ -f "$REGISTRY" ] || die "FORGE_REGISTRY '$REGISTRY' is not a file"

# --- resolve spec -------------------------------------------------------------
ALIAS="${SPEC%%:*}"; REST="${SPEC#*:}"
if [ "$REST" = "$SPEC" ]; then EFFORT=""; HARNESS=""
else
  EFFORT="${REST%%:*}"; H="${REST#*:}"
  if [ "$H" = "$REST" ]; then HARNESS=""; else HARNESS="$H"; fi
fi
[ -n "$ALIAS" ] || die "empty alias in spec '$SPEC'"
[ -z "$HARNESS" ] || known_harness "$HARNESS" \
  || die "unknown harness '$HARNESS' (expected codex, claude, openclaude, opencode, antigravity, grok, pi, kimi, copilot, qwen or vibe)"

ROW="$(lookup "$ALIAS" "$HARNESS")"
REG_TIMEOUT="-"
if [ -n "$ROW" ]; then
  IFS=$'\t' read -r HARNESS MODEL CEILING REG_TIMEOUT <<< "$ROW"
  PASSTHRU=0
else
  # Not in the registry. Treat the alias as a literal model id — but only with an
  # explicit harness, because there is no sane default for a model forge has
  # never seen, and guessing wrong burns a real dispatch.
  [ -n "$HARNESS" ] || die "'$ALIAS' is not a known alias. Either add it to $REGISTRY or name the harness explicitly, e.g. --dwarf $ALIAS:high:opencode"
  if [ -n "$(awk -F'\t' -v a="$ALIAS" '!/^#/ && $1 == a {print; exit}' "$REGISTRY")" ]; then
    # An alias is one model on every harness (#187): another version a harness serves has a
    # versioned alias of its own (opus-4.6 on antigravity). Name those, so the fix is one word.
    VERSIONED="$(awk -F'\t' -v a="$ALIAS-" -v h="$HARNESS" '!/^#/ && index($1, a) == 1 && $2 == h {printf "%s%s", sep, $1; sep=", "}' "$REGISTRY")"
    if [ -n "$VERSIONED" ]; then
      note "alias '$ALIAS' has no row for harness '$HARNESS' — using it as a literal model id ($HARNESS serves $VERSIONED)"
    else
      note "alias '$ALIAS' has no row for harness '$HARNESS' — using it as a literal model id"
    fi
  else
    note "'$ALIAS' is not in the registry — using it as a literal model id on $HARNESS"
  fi
  MODEL="$ALIAS"; CEILING="-"; PASSTHRU=1
fi

if [ "$FIXES" = 1 ] && { [ "$ROLE" != qa ] || [ "$NATIVE_REVIEW" = 1 ]; }; then
  die "--fixes goes with the qa role, and not with --native-review"
fi
if [ "$NATIVE_REVIEW" = 1 ] && { [ "$ROLE" != qa ] || [ "$HARNESS" != codex ]; }; then
  die "--native-review requires QA on codex"
fi
if [ "$CONTINUE_GIVEN" = 1 ]; then
  # codex's `exec resume` takes no sandbox flag, so only a read-only reviewer continues there:
  # an implementer's write access would rest on a config override nothing verifies.
  # side is read-only too: forge run chat continues its conversation there.
  [ "$NATIVE_REVIEW" != 1 ] && case "$ROLE:$HARNESS" in qa:codex|qa:claude|qa:openclaude|side:codex|side:claude|side:openclaude|dwarf:claude|dwarf:openclaude) true ;; *) false ;; esac \
    || die "--continue-session needs the qa or side role on codex, claude or openclaude, or the dwarf role on claude or openclaude, without --native-review"
  case "$CONTINUE_ID" in ''|*[!A-Za-z0-9-]*) die "--continue-session id must be letters, digits and '-' only" ;; esac
  [ "${#CONTINUE_ID}" -ge 8 ] && [ "${#CONTINUE_ID}" -le 128 ] || die "--continue-session id must be 8 to 128 characters"
fi

# --- resolve effort -----------------------------------------------------------
LADDER="$(ladder_for "$HARNESS")"
CLAMPED=""; NO_EFFORT=0

# Expand the registry's effort column into the concrete set this pairing accepts.
# The four forms exist because real backends differ in more than a ceiling: some
# models offer low and high but no medium, and some take no effort flag at all.
ALLOWED=""
case "$CEILING" in
  "-")    ALLOWED="" ;;                       # forwarded verbatim, no validation
  none)   NO_EFFORT=1 ;;
  "<="*)  top="${CEILING#<=}"
          for w in $LADDER; do ALLOWED="$ALLOWED $w"; [ "$w" = "$top" ] && break; done ;;
  *)      ALLOWED="$(printf '%s' "$CEILING" | tr ',' ' ')" ;;
esac

if [ "$NO_EFFORT" = 1 ]; then
  # Not a clamp to report: this model has no effort dial, so an effort the user
  # typed is simply inapplicable. Say so once rather than failing the dispatch.
  [ -n "$EFFORT" ] && note "$MODEL on $HARNESS takes no effort setting — ignoring ':$EFFORT'"
  EFFORT=""
else
  if [ -z "$EFFORT" ]; then
    # Build at medium, review at high: a reviewer that thinks less than the
    # implementer tends to rubber-stamp, which defeats the point of a second model;
    # xhigh reviews cost about twice as much for the same verdicts (#89). Planning is
    # the stage where thinking pays for itself most cheaply — a bad plan is executed
    # at full cost by every dwarf downstream of it. A side dispatch (brief, summary)
    # is a cheap read, so it defaults to low. forge-parallel.sh's approval
    # table names the QA default (render_table).
    case "$ROLE" in dwarf) EFFORT="medium" ;; qa) EFFORT="high" ;; planner) EFFORT="xhigh" ;; side) EFFORT="low" ;; esac
    DEFAULTED=1
    [ -n "$LADDER" ] || EFFORT=""   # opencode: no ladder, let the provider choose
  else
    DEFAULTED=0
  fi

  if [ -n "$EFFORT" ] && [ -n "$ALLOWED" ]; then
    if [ "$(idx_in "$EFFORT" "$ALLOWED")" -lt 0 ]; then
      want="$(rank_of "$EFFORT")"
      [ "$want" -ge 0 ] || die "'$EFFORT' is not a recognized effort (known: $CANON)"
      # Step down to the strongest accepted effort at or below what was asked;
      # if even the weakest is stronger, take that. Asking for more thinking than
      # a model offers should cost you thinking, not the whole run.
      pick=""
      for w in $ALLOWED; do
        r="$(rank_of "$w")"
        [ "$r" -le "$want" ] && pick="$w"
      done
      if [ -z "$pick" ]; then for w in $ALLOWED; do pick="$w"; break; done; fi
      [ "$DEFAULTED" = 1 ] || CLAMPED="$EFFORT -> $pick"
      EFFORT="$pick"
    fi
  fi
fi

if [ -n "$EFFORT" ] && [ -n "$LADDER" ] && [ "$(idx_in "$EFFORT" "$LADDER")" -lt 0 ]; then
  die "invalid effort '$EFFORT' for $HARNESS"
fi

# codex and claude can ask for the fast tier on this invocation. The others cannot
# (opencode's fast mode is per-model config; the rest have none). Refuse before
# preflight, so doctor --spec and a dispatch both stop before those CLIs start.
if [ "$SERVICE_TIER" = fast ] && [ "$HARNESS" != codex ] && [ "$HARNESS" != claude ]; then
  die "$HARNESS has no per-invocation fast tier (#68); drop the fast tier for the $ROLE role or pick a codex or claude spec" 3
fi

# --- resolve timeout ----------------------------------------------------------
# Explicit (--timeout, FORGE_TIMEOUT) wins as given, including 0. Otherwise the registry
# row's `timeout` column, then 2700. Only those two defaults scale with the resolved
# effort, because an xhigh/max run is expected to think for longer; a number the caller
# typed is never second-guessed.
if [ -n "$TIMEOUT_FLAG" ]; then LIMIT="$TIMEOUT_FLAG"; LIMIT_SOURCE=explicit
elif [ -n "${FORGE_TIMEOUT:-}" ]; then LIMIT="$FORGE_TIMEOUT"; LIMIT_SOURCE=env
elif [ "$REG_TIMEOUT" != "-" ]; then
  case "$REG_TIMEOUT" in ''|*[!0-9]*) die "registry timeout '$REG_TIMEOUT' for $ALIAS on $HARNESS is not a nonnegative integer ($REGISTRY)" ;; esac
  LIMIT="$REG_TIMEOUT"; LIMIT_SOURCE=registry
else LIMIT=2700; LIMIT_SOURCE=default
fi
# Normalize ("007" -> 7) so arithmetic is not read as octal and "00" really means off.
[ "${#LIMIT}" -gt 9 ] || LIMIT=$((10#$LIMIT))
if [ "$LIMIT_SOURCE" = registry ] || [ "$LIMIT_SOURCE" = default ]; then
  if [ "$LIMIT" != 0 ] && [ "${#LIMIT}" -le 9 ]; then
    effort_rank=-1; [ -z "$EFFORT" ] || effort_rank="$(rank_of "$EFFORT")"
    if [ "$effort_rank" -ge 4 ]; then LIMIT=$((LIMIT * 2)); LIMIT_SOURCE="$LIMIT_SOURCE+effort-scaled"
    elif [ "$effort_rank" -eq 3 ]; then LIMIT=$((LIMIT * 4 / 3)); LIMIT_SOURCE="$LIMIT_SOURCE+effort-scaled"
    fi
  fi
fi

# --- what a claude or openclaude session carries ---------------------------------
lean_session() {
  [ "${FORGE_SESSION_TOOLS:-lean}" = lean ] || return 0
  case "$HARNESS" in claude|openclaude) LEAN=1 ;; *) return 0 ;; esac
  # A repository that keeps skills of its own wrote them for whoever works in it.
  # From inside the folder: a [ in the path of the repository would be read as part of the pattern.
  ! (cd "$REPO/.$HARNESS/skills" 2>/dev/null && compgen -G '*/SKILL.md' >/dev/null) || LEAN_TOOLS="$LEAN_TOOLS,Skill"
}
case "${FORGE_SESSION_TOOLS:-lean}" in
  lean) [ -n "$AGENT_SPEC" ] || lean_session ;;   # an agent's session has the skills that it names
  full) ;;
  *) die "FORGE_SESSION_TOOLS must be lean or full" ;;
esac

# --- how long a claude session's prompt cache lives -----------------------------
# On a subscription the CLI keeps the cache for an hour and pays more for every write. That suits a person who comes
# back to a session; a role forge dispatches works without a break, and with five minutes the same runs cost 14 to 19%
# less (docs/bench-loop.md). The chat (--stream) is the one session a person may leave for a while.
CACHE_TTL=""
case "${FORGE_CACHE_TTL:-}" in
  '') [ "$STREAM" = 1 ] || [ -n "${CLAUDE_CODE_PROMPT_CACHE_TTL:-}${ENABLE_PROMPT_CACHING_1H:-}${FORCE_PROMPT_CACHING_5M:-}" ] || CACHE_TTL=5m ;;
  5m|1h) CACHE_TTL="$FORGE_CACHE_TTL" ;;
  cli) ;;
  *) die "FORGE_CACHE_TTL must be 5m, 1h or cli" ;;
esac
[ "$HARNESS" = claude ] || CACHE_TTL=""

# --- what the commands of a claude session read ---------------------------------
# An end instead of a wait: forge-agent-shell.sh says why. A file somebody chose stays, and so does Windows, where
# this was never tried.
AGENT_SHELL=""
[ "$HARNESS" != claude ] || [ -n "${CLAUDE_ENV_FILE:-}" ] || forge_is_windows || AGENT_SHELL="$SKILL_DIR/scripts/forge-agent-shell.sh"

# --- the grace after a final result (#110) --------------------------------------
# claude and openclaude stay up while a background task of the session is open, even after the
# model's final result. Once the log ends in that result and stays silent this long, forge ends
# the harness and the result stands. Long on purpose: a background test run can wake the session
# for another turn many minutes later.
RESULT_GRACE="${FORGE_RESULT_GRACE:-1800}"
case "$RESULT_GRACE" in ''|*[!0-9]*) die "FORGE_RESULT_GRACE must be a nonnegative integer" ;; esac
[ "${#RESULT_GRACE}" -gt 9 ] || RESULT_GRACE=$((10#$RESULT_GRACE))

# --- live steering (#252) -------------------------------------------------------
# A claude or openclaude implementer given --steer reads stream-json on stdin: forge-control.py
# _steer-feed sends the prompt as the first user message, then each `forge control steer --now`
# message, which the CLI takes in at its next tool boundary. Windows has no FIFO for the feed, so
# it dispatches as before, in MSYS2 mode too (#278). Preflight turns it off for a CLI whose help
# lacks the input flags.
LIVE_GRACE="${FORGE_LIVE_GRACE:-10}"
case "$LIVE_GRACE" in ''|*[!0-9]*) die "FORGE_LIVE_GRACE must be a nonnegative integer" ;; esac
if [ -n "$LIVE_PLAN" ]; then
  case "$LIVE_ATTEMPT" in ''|0*|*[!0-9]*) die "--steer needs a positive attempt number" ;; esac
  [ -d "$LIVE_PLAN" ] || die "--steer: '$LIVE_PLAN' is not a directory"
  LIVE_PLAN="$(cd "$LIVE_PLAN" && pwd)"
  case "${FORGE_LIVE_STEER:-on}" in off|OFF|Off|0|no|false) ;; *)
    if [ "$ROLE" = dwarf ] && ! forge_on_windows_host; then
      case "$HARNESS" in claude|openclaude) LIVE=1 ;; esac
    fi ;;
  esac
fi

# --- run dir & prompt ---------------------------------------------------------
[ -d "$REPO" ] || die "--repo '$REPO' is not a directory"
REPO="$(cd "$REPO" && pwd)"
if [ -z "$RUN_DIR" ]; then
  RUN_DIR="$(mktemp -d "${TMPDIR:-/tmp}/forge-XXXXXX")" || die "could not create run dir"
fi
mkdir -p "$RUN_DIR" || die "could not create run dir '$RUN_DIR'"
RUN_DIR="$(cd "$RUN_DIR" && pwd)"   # normalize, so the containment check below is real
# The run dir deliberately lives outside the repo: anything forge writes inside
# the working tree would show up in the dwarf's own diff and pollute QA's input.
case "$RUN_DIR" in "$REPO"|"$REPO"/*) die "--run-dir must be outside --repo, or it lands in the diff under review" ;; esac

# Start an immutable attempt record before preparation, including failures.
write_continue() { :; }   # redefined below once there is an attempt to archive it into
ATTEMPT=""
if [ "$PREFLIGHT" != 1 ] && [ "$DRY" != 1 ]; then
  ATTEMPT="$(python3 "$RUNTIME" begin "$RUN_DIR" "$ROLE")" || exit 3
  rm -f "$RUN_DIR/$ROLE.last" "$RUN_DIR/$ROLE.log" "$RUN_DIR/$ROLE.clock" "$RUN_DIR/$ROLE.resolved" "$RUN_DIR/$ROLE.cmd" "$RUN_DIR/$ROLE.timedout" "$RUN_DIR/$ROLE.settled" "$RUN_DIR/$ROLE.infra" "$RUN_DIR/$ROLE.cutoff" "$RUN_DIR/$ROLE.orphans" "$RUN_DIR/$ROLE.session" "$RUN_DIR/$ROLE.continue" "$RUN_DIR/$ROLE.harness" "$RUN_DIR/$ROLE.tracked" "$RUN_DIR/$ROLE.skills"
  # Between the start of the harness and the note of its pid the cleanup below has nothing to stop, and the harness
  # would go on without its dispatch: a signal that comes while it is being started is kept until the pids are in.
  starting=0 signalled=""
  on_signal() { # on_signal <exit code>
    if [ "$starting" = 1 ]; then signalled="$1"; else exit "$1"; fi
  }
  trap 'on_signal 143' TERM
  trap 'on_signal 130' INT
  trap 'on_signal 129' HUP
  # GUARD_ON is 1 only when the harness was started in its own process group (see the
  # launch below), in which case $hpid is also the group id and the whole group is
  # signalled. Every wait here is bounded: this runs on the way out of an interrupted
  # dispatch and must not be the thing that hangs it.
  exit_cleanup() {
    # A second signal must not cut this short: Ctrl-C twice, a terminal that closes (its shell says so too), or a shadow
    # review's dispatch, which gets one with its task's group and one from forge-shadow.py. What cannot be ignored, a kill, may
    # follow all the same, and then the follower goes on from here: so it is told last.
    trap '' HUP TERM INT
    forge_reads_no_more
    # Live steering: the feeder ends with its harness; its unsent messages go back to the queue.
    [ "${LIVE:-0}" != 1 ] || [ -z "${FEED_STOP:-}" ] || { : > "$FEED_STOP"; } 2>/dev/null
    local _hw="${hwinpid:-${hpid:-}}"
    if [ -n "${hpid:-}" ] && kill -0 "$hpid" 2>/dev/null; then
      [ "${GUARD_ON:-0}" != 1 ] || forge_kill_group "$hpid" TERM
      forge_kill_children "$hpid" TERM; forge_kill "$hpid" TERM
      if [ "${GUARD_ON:-0}" = 1 ]; then
        sleep 1; forge_kill_group "$hpid" KILL
        # what it started in sessions of their own (#129)
        python3 "$GUARD" reap "$_hw" "$RUN_DIR/$ROLE.orphans" --tracked "$RUN_DIR/$ROLE.tracked" >/dev/null 2>&1
      fi
    elif [ "${GUARD_ON:-0}" = 1 ] && [ "${reaped:-0}" != 1 ] && [ -n "${_hw:-}" ]; then
      # Interrupted after the harness exited but before the normal reap.
      python3 "$GUARD" reap "$_hw" "$RUN_DIR/$ROLE.orphans" --tracked "$RUN_DIR/$ROLE.tracked" >/dev/null 2>&1
    fi
    for watcher in ${wpid:-} ${spid:-}; do forge_kill_children "$watcher" TERM; kill "$watcher" 2>/dev/null; done
    [ -z "${cpid:-}" ] || forge_kill "$cpid"
    [ -z "${tpid:-}" ] || { forge_kill "$tpid" TERM; wait "$tpid" 2>/dev/null; }
    rm -f "$RUN_DIR/$ROLE.harness" "$RUN_DIR/$ROLE.tracked" "$RUN_DIR/.$ROLE.said" "$RUN_DIR/.$ROLE-qwen.json"
    case "${ROLE_TMP:-}" in "$RUN_DIR"/.*-tmp.*) [ ! -d "$ROLE_TMP" ] || rm -rf -- "$ROLE_TMP" ;; esac
    trap - HUP TERM INT
  }
  # What the EXIT trap's `finish` archives. Pessimistic until an outcome is known, so every
  # path out of a continue request (a signal, a usage error after this point) leaves a record.
  write_continue() { # write_continue <continued|failed> [reason]
    [ -n "$CONTINUE_ID" ] || return 0
    { echo "requested=$CONTINUE_ID"; echo "mode=$1"; [ -z "${2:-}" ] || echo "reason=$2"; } > "$RUN_DIR/$ROLE.continue.tmp" \
      && mv "$RUN_DIR/$ROLE.continue.tmp" "$RUN_DIR/$ROLE.continue"
  }
  write_continue failed "dispatch did not complete"
  trap 'result=$?; exit_cleanup; python3 "$RUNTIME" finish "$ATTEMPT" "$RUN_DIR" "$ROLE" "$HARNESS" "$result"; exit "$result"' EXIT
fi
[ -n "$PROMPT_FILE" ] || die "role '$ROLE' needs --prompt-file"
case "$PROMPT_FILE" in -|/dev/stdin) cat > "$RUN_DIR/$ROLE.prompt" ;;
  *) [ -r "$PROMPT_FILE" ] || die "cannot read --prompt-file '$PROMPT_FILE'"
     if [ "$PROMPT_FILE" != "$RUN_DIR/$ROLE.prompt" ]; then
       prompt_copy="$(mktemp "$RUN_DIR/.prompt.XXXXXX")" || die "cannot create prompt copy"
       cat "$PROMPT_FILE" > "$prompt_copy" || { rm -f "$prompt_copy"; die "cannot materialize prompt"; }
       mv "$prompt_copy" "$RUN_DIR/$ROLE.prompt" || die "cannot install prompt copy"
     fi ;;
esac
forge_reads_no_more     # the harness gets its input from a file
# Reusing the delivered prompt must not accumulate advisory sections or constraints.
if [ -f "$RUN_DIR/$ROLE.delivered" ] && cmp -s "$RUN_DIR/$ROLE.prompt" "$RUN_DIR/$ROLE.delivered"; then
  cp "$RUN_DIR/$ROLE.original" "$RUN_DIR/$ROLE.prompt"
fi
cp "$RUN_DIR/$ROLE.prompt" "$RUN_DIR/$ROLE.original"
[ -n "$RIPWIRE_QUERY" ] || RIPWIRE_QUERY="$RUN_DIR/$ROLE.original"
PROMPT_FILE="$RUN_DIR/$ROLE.prompt"
[ -z "$ATTEMPT" ] || touch "$ATTEMPT/prompt.ready"
# Streaming POSIX character class, using the caller's locale as Bash did.
grep -q '[^[:space:]]' "$PROMPT_FILE" || die "prompt file '$PROMPT_FILE' is empty"
PROMPT=""

LAST="$RUN_DIR/$ROLE.last"
LOG="$RUN_DIR/$ROLE.log"

# Some harnesses cannot do things the standard role prompt asks for. Telling the
# model up front beats letting it discover the wall mid-run: on antigravity a
# denied command does not degrade gracefully, it aborts the whole dispatch, so a
# dwarf that dutifully tries to run the test suite ends with an error and an
# empty diff after burning the full quota.
CONSTRAINT=""
if [ "$HARNESS" = "antigravity" ] && [ "$YOLO" != 1 ]; then
  CONSTRAINT="This environment cannot run terminal commands: permission is denied for every
shell command, and a single attempt aborts this run entirely. Do not try to run tests,
linters, git, or any other command. Verify your work by reading the code instead, and say
plainly in your final message that it is unverified by execution."
fi
if [ -n "$CONSTRAINT" ]; then
  printf '\n%s\n' "$CONSTRAINT" >> "$RUN_DIR/$ROLE.prompt"
  PROMPT="$(cat "$RUN_DIR/$ROLE.prompt")"
  PROMPT_FILE="$RUN_DIR/$ROLE.prompt"
  note "antigravity without --yolo cannot run commands; told the $ROLE not to try"
fi

if [ -n "$ATTEMPT" ]; then
  python3 "$SKILL_DIR/scripts/forge-ripwire.py" --repo "$REPO" --role "$ROLE" \
    --prompt "$PROMPT_FILE" --query "$RIPWIRE_QUERY" --baseline "$REVIEW_BASE" \
    --artifacts "$ATTEMPT" --native "$NATIVE_REVIEW" || note "Ripwire preparation failed; continuing"
fi
# A continued session remembers the earlier round, including its instructions. $ROLE.prompt
# records what was sent, so the preamble goes into the file itself. A continued implementer's
# work is exactly as it left it (forge-parallel.sh continues only then), so it need not re-read
# it; a continued reviewer is looking at changed work. A continued side dispatch is a conversation
# going on (forge run chat): its caller writes the whole prompt, so nothing goes before it.
if [ -n "$CONTINUE_ID" ] && [ "$ROLE" != side ]; then
  continued_prompt="$(mktemp "$RUN_DIR/.prompt.XXXXXX")" || die "cannot create continued prompt"
  {
    if [ "$ROLE" = dwarf ]; then
      printf 'This continues your earlier work on this task, which has been reviewed since. Your\n'
      printf 'working directory is %s; your changes are there as you left them,\n' "$REPO"
      printf 'committed on the task branch, so you need not read them again. Work this attempt\n'
      printf "exactly as instructed below; where it differs from earlier instructions, this attempt's\n"
      printf 'instructions win.\n\n'
    else
      printf 'This continues your earlier review of this work. The work has changed since you last\n'
      printf 'looked. Your working directory is now %s. Re-read files rather than relying on what\n' "$REPO"
      printf 'you read before. Review this round exactly as instructed below; where it differs from\n'
      printf "earlier instructions (a threshold, for example), this round's instructions win.\n\n"
    fi
    cat "$PROMPT_FILE"
  } > "$continued_prompt" && mv "$continued_prompt" "$RUN_DIR/$ROLE.prompt" || { rm -f "$continued_prompt"; die "cannot install continued prompt"; }
fi
# An agent, or skills a task forces or blocks (#238, #234): the attempt's own skills folder outside the
# repository, the harness's arguments and environment, and the agent's instructions and any inlined
# skill at the top of the prompt, recorded in $ROLE.skills. Without --agent-spec nothing here runs.
if [ -n "$AGENT_SPEC" ]; then
  [ "$NATIVE_REVIEW" != 1 ] || die "an agent or a task's skills need a prompt, and --native-review sends none" 3
  [ -r "$AGENT_SPEC" ] || die "cannot read --agent-spec '$AGENT_SPEC'"
  _also=(); for _agent_item in ${ALSO[@]+"${ALSO[@]}"}; do _also+=(--also "$_agent_item"); done
  python3 "$SKILL_DIR/scripts/forge-skillset.py" prepare --spec "$AGENT_SPEC" --harness "$HARNESS" --role "$ROLE" \
    --run-dir "$RUN_DIR" --repo "$REPO" --prompt "$PROMPT_FILE" ${_also[@]+"${_also[@]}"} || exit 3
  while IFS= read -r -d '' _agent_item; do AGENT_ARGS+=("$_agent_item"); done < "$RUN_DIR/$ROLE.skillset/argv"
  while IFS= read -r -d '' _agent_item; do AGENT_ENV+=("$_agent_item"); done < "$RUN_DIR/$ROLE.skillset/env"
  # An agent held to reading (forge_skillset.py, `"commands": "read"`): claude, openclaude, grok, pi, kimi, copilot,
  # qwen and vibe take
  # other flags for it below, and every other harness has what it needs in the lines above.
  if [ -f "$RUN_DIR/$ROLE.skillset/reads" ]; then
    { read_only_role && [ "$YOLO" != 1 ]; } || die "an agent that only reads cannot implement or run with --yolo" 3
    AGENT_READS=1
  fi
  # No agent and no skill, only tools servers, whose tools --tools does not touch: the planning chat.
  [ ! -f "$RUN_DIR/$ROLE.skillset/tools-only" ] || lean_session
fi
cp "$PROMPT_FILE" "$RUN_DIR/$ROLE.delivered"
case "$HARNESS" in opencode|antigravity) PROMPT="$(cat "$PROMPT_FILE")" ;; esac

# --- build argv ---------------------------------------------------------------
# A read-only codex role: the read-only sandbox, plus a permissions profile that reads everything
# and writes only ROLE_TMP (#148). The sandbox mode stays as the fallback: a codex that does not
# know profiles keeps a plain read-only sandbox. Probed with `codex sandbox -P` and
# `codex debug prompt-input` (0.164): the profile wins, and the repository stays read-only.
# What needs an approval is refused at once either way: nobody is there to give one.
codex_read_only() {
  local path item
  CMD+=(-c 'sandbox_mode="read-only"' -c 'approval_policy="never"')
  # An agent held to reading brings a profile of its own, for the project alone (codex_profile in forge_skillset.py).
  for item in ${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"}; do
    case "$item" in default_permissions=*) return 0 ;; esac
  done
  [ -n "$ROLE_TMP" ] || return 0
  path="${ROLE_TMP//\\/\\\\}"
  path="${path//\"/\\\"}"
  CMD+=(-c 'default_permissions="forge-read-only"'
        -c "permissions.forge-read-only.filesystem={\"/\"=\"read\", \"$path\"=\"write\"}")
}

# A codex that has a flag for the effort (0.180) warns of its older name in every session (preflight_command asks).
EFFORT_FLAG=0
codex_effort() {
  [ -n "$EFFORT" ] || return 0
  if [ "$EFFORT_FLAG" = 1 ]; then CMD+=(--effort "$EFFORT"); else CMD+=(-c "model_reasoning_effort=$EFFORT"); fi
}

# A UI task's captures for a codex reviewer (#272), right after the subcommand: --image takes several
# values, so an option must follow it, never the prompt's `-`.
codex_images() {
  local img
  for img in ${IMAGES[@]+"${IMAGES[@]}"}; do
    ! forge_is_windows || img="$(forge_host_path "$img")"
    CMD+=(--image "$img")
  done
}

# Sets CMD (and PROMPT_VIA_STDIN) for the dispatch, or for the fresh one when CONTINUE_ID is empty.
D_REPO="$REPO"; D_RUN_DIR="$RUN_DIR"; D_LAST="$LAST"; D_PROMPT_FILE="$PROMPT_FILE"; D_GUARD="$GUARD"; D_SCRIPTS="$SKILL_DIR/scripts"
D_ALSO=(${ALSO[@]+"${ALSO[@]}"})
if forge_is_windows; then
  for _at in ${!D_ALSO[@]}; do D_ALSO[$_at]="$(forge_host_path "${D_ALSO[$_at]}")"; done
  D_REPO="$(forge_host_path "$REPO")"
  D_RUN_DIR="$(forge_host_path "$RUN_DIR")"
  D_LAST="$(forge_host_path "$LAST")"
  D_PROMPT_FILE="$(forge_host_path "$PROMPT_FILE")"
  D_GUARD="$(forge_host_path "$GUARD")"
  D_SCRIPTS="$(forge_host_path "$SKILL_DIR/scripts")"
fi

# What a harness is told by its environment, for want of a flag.
HARNESS_ENV=()
if [ "$HARNESS" = kimi ]; then
  # A reminder that a session sets itself would hold a headless run open until it is due.
  HARNESS_ENV=(KIMI_DISABLE_CRON=1)
  [ -z "$EFFORT" ] || HARNESS_ENV+=("KIMI_MODEL_THINKING_EFFORT=$EFFORT")
fi
QWEN_SETTINGS="$RUN_DIR/.$ROLE-qwen.json"
case "$HARNESS" in
  # None of the three updates itself in the middle of a run.
  copilot) HARNESS_ENV=(COPILOT_AUTO_UPDATE=false) ;;
  # The effort is in a file of settings (forge-qwen-settings.py, which writes it just before the start).
  qwen) HARNESS_ENV=(QWEN_CODE_SYSTEM_SETTINGS_PATH="$D_RUN_DIR/.$ROLE-qwen.json" QWEN_CODE_SUPPRESS_YOLO_WARNING=1 QWEN_CODE_DISABLE_CRON=1) ;;
  # A program that a command leaves running would hold a headless run open.
  vibe) HARNESS_ENV=(VIBE_ENABLE_AUTO_UPDATE=false VIBE_ENABLE_UPDATE_CHECKS=false VIBE_HEADLESS_KEEP_PROCESSES=false) ;;
esac

build_cmd() {
  CMD=()
  case "$HARNESS" in
    codex)
      if [ "$ROLE" = "qa" ] && [ "$NATIVE_REVIEW" = 1 ]; then
        # codex's built-in reviewer. Its scope flags are mutually exclusive with a
        # custom PROMPT, so this mode trades away the goal context: it can judge
        # whether the diff is correct, but not whether it is the change that was
        # actually asked for. `codex exec review` also has no --cd, hence the
        # subshell cd below.
        CMD=(codex exec review --json -m "$MODEL" --skip-git-repo-check -o "$D_LAST")
        codex_effort
        [ "$SERVICE_TIER" = fast ] && CMD+=(-c "service_tier=fast")
        if [ -n "$REVIEW_BASE" ]; then CMD+=(--base "$REVIEW_BASE"); else CMD+=(--uncommitted); fi
        if [ "$YOLO" = 1 ]; then CMD+=(--dangerously-bypass-approvals-and-sandbox); fi
      elif [ -n "$CONTINUE_ID" ]; then
        # `codex exec resume` has no -C and no -s, so it runs where it is started (the
        # subshell cd below) and the sandbox is spelled out as a config override instead
        # of being left to what the first turn recorded. The quotes are TOML.
        # An id that starts with '-' would be read as a flag, so it goes after a `--`.
        CMD=(codex exec resume)
        case "$CONTINUE_ID" in -*) ;; *) CMD+=("$CONTINUE_ID") ;; esac
        codex_images
        CMD+=(--json -m "$MODEL" --skip-git-repo-check -o "$D_LAST")
        codex_effort
        [ "$SERVICE_TIER" = fast ] && CMD+=(-c "service_tier=fast")
        if [ "$YOLO" = 1 ]; then CMD+=(--dangerously-bypass-approvals-and-sandbox)
        else codex_read_only; fi
        CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
        case "$CONTINUE_ID" in -*) CMD+=(-- "$CONTINUE_ID") ;; esac
        CMD+=(-)
        PROMPT_VIA_STDIN=1
      else
        CMD=(codex exec)
        codex_images
        CMD+=(--json -m "$MODEL" -C "$D_REPO" --skip-git-repo-check -o "$D_LAST")
        codex_effort
        [ "$SERVICE_TIER" = fast ] && CMD+=(-c "service_tier=fast")
        # --approve-for-me and --dangerously-bypass-... are mutually exclusive.
        if [ "$YOLO" = 1 ]; then CMD+=(--dangerously-bypass-approvals-and-sandbox)
        elif ! read_only_role; then CMD+=(--approve-for-me)
        else codex_read_only; fi
        CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})   # an agent's skill overrides (#238)
        CMD+=(-)
        PROMPT_VIA_STDIN=1
      fi
      ;;
    claude|openclaude)
      # The run dir sits outside the repo (so it stays out of the diff), which also
      # puts it outside the harness's default reach — without this the agent
      # refuses to open the very artifacts forge just wrote for it.
      CMD=("$HARNESS" -p --model "$MODEL" --add-dir "$D_RUN_DIR" ${D_ALSO[@]+"${D_ALSO[@]}"})
      # Variadic too, so a flag always follows it.
      [ "$LEAN" != 1 ] || CMD+=(--tools "$LEAN_TOOLS")
      # An agent's skills folder and settings (#238), before the variadic flags below.
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      # One JSON message per line: what the agent said and every tool call, so the run keeps
      # its conversation (forge-ui reads it), ending in the `result` line forge-runtime.py
      # takes the final message and the tokens from. stream-json needs --verbose with -p.
      CMD+=(--output-format stream-json --verbose)
      # --stream: the answer's text, as it is written, as stream_event lines in the log.
      [ "$STREAM" != 1 ] || CMD+=(--include-partial-messages)
      # Live steering (#252): the prompt and later messages come as stream-json user messages, and
      # the log replays each one where the CLI took it in (forge-ui shows them in the conversation).
      [ "$LIVE" != 1 ] || CMD+=(--input-format stream-json --replay-user-messages)
      [ -n "$EFFORT" ] && CMD+=(--effort "$EFFORT")
      # Hidden: claude --help does not list it. openclaude has no per-invocation tier
      # and is refused before build_cmd; this guard keeps the flag off its argv too.
      [ "$SERVICE_TIER" = fast ] && [ "$HARNESS" = claude ] && CMD+=(--fast-mode on)
      # Before the variadic flags below, which would otherwise swallow it.
      # --resume takes an optional value, so an id that starts with '-' is joined with '='.
      case "$CONTINUE_ID" in
        '') ;;
        -*) CMD+=("--resume=$CONTINUE_ID") ;;
        *) CMD+=(--resume "$CONTINUE_ID") ;;
      esac
      if [ "$YOLO" = 1 ]; then
        CMD+=(--dangerously-skip-permissions)
      elif [ "$AGENT_READS" = 1 ]; then
        # In the default mode, with nobody to ask, the CLI refuses what it would ask for: any command but its
        # own list of those that read, and a file outside the repository and the run dir. Probed with claude
        # 2.1.357 and a stand-in API: `touch`, `rm`, `node -e` and a `cat` of a file elsewhere are refused;
        # `git log`, `grep`, Read and the tools servers' tools answer.
        CMD+=(--permission-mode default --disallowed-tools "Edit,Write,NotebookEdit")
      else
        # `acceptEdits`, not `auto`. Re-measured against this machine's CLIs:
        # acceptEdits allows both Edit and Bash, whereas `auto` allows Bash but
        # still prompts for Edit — and a headless dwarf has nobody to answer that
        # prompt, so it ends with "I need your permission to edit f.py" and an
        # empty diff. The failure is silent: the harness exits 0 and forge sees a
        # successful run that changed nothing.
        CMD+=(--permission-mode acceptEdits)
        # Neither mode alone is enough, and the gap is silent in both directions:
        # `auto` allows shell but prompts for Edit, so a dwarf ends with "I need
        # your permission to edit" and an empty diff; `acceptEdits` allows Edit but
        # still prompts for any non-trivial shell command, so a dwarf writes code
        # and then stalls on "awaiting approval to run pytest" without ever
        # verifying it. acceptEdits plus an explicit Bash allowance gives both, and
        # QA's --disallowed-tools below still overrides the edit permission.
        # Read, because Bash can print any file but shows no image: an agent that takes a
        # screenshot of its work in /tmp was refused the look at it.
        CMD+=(--allowedTools "Bash" "Read")
        # Disable editing tools as defense in depth. Bash can still write files;
        # runners use disposable snapshots and fingerprint checks for acceptance.
        read_only_role && CMD+=(--disallowed-tools "Edit,Write,NotebookEdit")
      fi
      # The prompt goes on stdin, not argv. --disallowed-tools and friends are
      # variadic, so any positional after them is silently eaten as another tool
      # name — the run then dies on "Input must be provided" if you are lucky, or
      # reviews nothing at all if you are not. stdin also lifts the argv length
      # limit, which a long goal plus an inlined diff will otherwise hit.
      PROMPT_VIA_STDIN=1
      ;;
    opencode)
      CMD=(opencode run -m "$MODEL" --dir "$D_REPO")
      [ -n "$EFFORT" ] && CMD+=(--variant "$EFFORT")
      # opencode run exposes no sandbox tier — without --auto it blocks on a
      # permission prompt that nothing can answer headlessly, so it is always set.
      CMD+=(--auto)
      read_only_role && [ "$YOLO" != 1 ] && CMD+=(--agent plan)
      # One JSON event per line (text, tool_use, step_finish, error): the conversation, the
      # final message and the tokens, read by forge-runtime.py and forge-ui.
      CMD+=(--format json)
      CMD+=("$PROMPT")
      ;;
    antigravity)
      # `agy --print` is a Go flag with an OPTIONAL value: written detached it eats
      # whatever token follows as its prompt ("--print took --print-timeout as its
      # prompt"). The attached --print=... form is the only safe spelling, and it
      # goes last so nothing can be captured after it.
      CMD=(agy --model "$MODEL" --print-timeout "$AGY_TIMEOUT")
      [ -n "$EFFORT" ] && CMD+=(--effort "$EFFORT")
      # --add-dir on the repo is not optional. Antigravity is workspace-scoped
      # rather than cwd-scoped, so without it the agent searches the wrong tree and
      # the run dies on "Find command timed out: context deadline exceeded".
      CMD+=(--add-dir "$D_REPO" --add-dir "$D_RUN_DIR")
      for _at in ${D_ALSO[@]+"${D_ALSO[@]}"}; do CMD+=(--add-dir "$_at"); done
      if [ "$YOLO" = 1 ]; then CMD+=(--dangerously-skip-permissions)
      elif read_only_role; then CMD+=(--mode plan)
      else CMD+=(--mode accept-edits); fi
      CMD+=(--print="$PROMPT")
      ;;
    grok)
      # Headless grok refuses any tool call that needs approval and still exits 0
      # ("permission required: Edit calc.py was not run"): the same silent empty diff
      # claude gives without acceptEdits, so the dwarf gets edits and the whole shell.
      # The Messages-format stream ends in a claude-shaped `result` line, which
      # forge-runtime.py reads for the final message and the tokens.
      CMD=(grok --model "$MODEL" --prompt-file "$D_PROMPT_FILE" --output-format streaming-messages-json)
      [ -n "$EFFORT" ] && CMD+=(--reasoning-effort "$EFFORT")
      # After its last turn a headless run waits for the background work it started (a test
      # suite, say) and wakes the model with each result, but by default for only 600 s: then
      # it stops that work and exits 1, and a dwarf whose suite outlasts the wait ends as an
      # error. forge's own limit bounds the run instead. grok counts from the last turn and
      # forge from the start, so forge's watchdog always fires first; a day stands in for no
      # limit (grok refuses 0).
      if [ "$LIMIT" = 0 ]; then CMD+=(--background-wait-timeout 86400)
      else CMD+=(--background-wait-timeout "$LIMIT"); fi
      if [ "$YOLO" = 1 ]; then
        CMD+=(--always-approve)
      elif [ "$AGENT_READS" = 1 ]; then
        # Its own list of commands that read, and what the agent's rules allow (forge_skillset.py).
        CMD+=(--permission-mode dontAsk --deny Edit --deny Write ${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      else
        CMD+=(--permission-mode acceptEdits --allow Bash)
        # A deny rule beats the mode and every allow, so a reviewer keeps its shell for
        # running tests but cannot edit. Bash can still write files, as with claude.
        # Since 1.0.122 at the latest, acceptEdits alone leaves an edit to be asked for, which ends the run.
        if read_only_role; then CMD+=(--deny Edit --deny Write); else CMD+=(--allow Edit); fi
      fi
      ;;
    pi)
      # pi asks nobody for permission and has no sandbox: with --yolo or without, an implementer edits and runs
      # what it likes. forge-stream.py reads the events this prints.
      CMD=(pi --mode json --no-session --model "$MODEL")
      [ -n "$EFFORT" ] && CMD+=(--thinking "$EFFORT")
      # A reviewer keeps bash for running tests, and can write files with it, as with claude. An agent held to
      # reading brings its own list of tools (forge_skillset.py).
      read_only_role && [ "$YOLO" != 1 ] && [ "$AGENT_READS" != 1 ] && CMD+=(--exclude-tools "edit,write")
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      PROMPT_VIA_STDIN=1
      ;;
    kimi)
      # With -p nobody is asked: edits and commands run by themselves, and --yolo and --auto are refused beside
      # it. So a reviewer is an agent of its own without the edit tools; its shell can still write files.
      CMD=(kimi --model "$MODEL" --output-format stream-json --add-dir "$D_RUN_DIR")
      for _at in ${D_ALSO[@]+"${D_ALSO[@]}"}; do CMD+=(--add-dir "$_at"); done
      if [ "$AGENT_READS" = 1 ]; then CMD+=(--agent-file "$D_SCRIPTS/forge-kimi-read.md")
      elif read_only_role && [ "$YOLO" != 1 ]; then CMD+=(--agent-file "$D_SCRIPTS/forge-kimi-review.md"); fi
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      # -p takes an optional value, so a flag always follows it.
      CMD+=(-p --stdin)
      PROMPT_VIA_STDIN=1
      ;;
    copilot)
      # Without a person a tool that would ask is refused, and so is every command that names a path outside the
      # repository, /usr/bin/env among them. So both are allowed; --yolo adds the addresses of the web.
      CMD=(copilot --model "$MODEL" --output-format json --no-ask-user --usage-output-file "$D_RUN_DIR/.$ROLE-usage.json")
      [ -n "$EFFORT" ] && CMD+=(--reasoning-effort "$EFFORT")
      for _at in ${D_ALSO[@]+"${D_ALSO[@]}"}; do CMD+=(--add-dir "$_at"); done
      if [ "$AGENT_READS" = 1 ]; then CMD+=(--add-dir "$D_RUN_DIR")        # forge_skillset.py names its tools
      elif [ "$YOLO" = 1 ]; then CMD+=(--allow-all)
      else
        CMD+=(--allow-all-tools --allow-all-paths)
        # A reviewer keeps its shell for running tests, and can write files with it, as with claude.
        read_only_role && CMD+=(--excluded-tools=create,edit,apply_patch)
      fi
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      PROMPT_VIA_STDIN=1
      ;;
    qwen)
      CMD=(qwen --model "$MODEL" --output-format stream-json --add-dir "$D_RUN_DIR")
      for _at in ${D_ALSO[@]+"${D_ALSO[@]}"}; do CMD+=(--add-dir "$_at"); done
      if [ "$AGENT_READS" = 1 ]; then
        # Whatever would ask is refused, for nobody is there.
        CMD+=(--approval-mode default --exclude-tools "run_shell_command,edit,write_file,notebook_edit,agent,web_fetch")
      else
        CMD+=(--approval-mode yolo)
        read_only_role && [ "$YOLO" != 1 ] && CMD+=(--exclude-tools "edit,write_file,notebook_edit")
      fi
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"})
      PROMPT_VIA_STDIN=1
      ;;
    vibe)
      CMD=(vibe --model "$MODEL" --output streaming --output-dir "$D_RUN_DIR/.$ROLE-vibe" --add-dir "$D_RUN_DIR")
      [ -n "$EFFORT" ] && CMD+=(--thinking "$EFFORT")
      for _at in ${D_ALSO[@]+"${D_ALSO[@]}"}; do CMD+=(--add-dir "$_at"); done
      if [ "$AGENT_READS" = 1 ]; then CMD+=(--approval-policy ask)         # forge_skillset.py names its tools
      else
        # Untrusted, it reads neither the project's AGENTS.md nor its skills.
        CMD+=(--auto-approve --trust)
        read_only_role && [ "$YOLO" != 1 ] && CMD+=(--disabled-tools edit --disabled-tools write_file)
      fi
      CMD+=(${AGENT_ARGS[@]+"${AGENT_ARGS[@]}"} --prompt-file "$D_PROMPT_FILE")
      ;;
    *) die "no dispatch recipe for harness '$HARNESS'" ;;
  esac
  if [ -n "${RESOLVED_BIN:-}" ] && ! command -v "$(binary_for "$HARNESS")" >/dev/null 2>&1; then
    CMD[0]="$RESOLVED_BIN"
  fi
}
# A read-only role's own writable temp dir (#148). Test runners need one (Vitest's EPERM in a
# read-only sandbox), and the role gets none otherwise. It sits in the run dir, outside the
# repository, so the tree under review and its fingerprint are untouched; TMPDIR, TMP and TEMP
# point at it, and the dispatch removes it when it ends. A dry run or a preflight only shows
# its shape.
ROLE_TMP=""
D_ROLE_TMP=""
if scratch_role; then
  if [ -n "$ATTEMPT" ]; then
    ROLE_TMP="$(mktemp -d "$RUN_DIR/.$ROLE-tmp.XXXXXX")" || ROLE_TMP=""
  else
    ROLE_TMP="$RUN_DIR/.$ROLE-tmp.XXXXXX"
  fi
  # An agent that only reads may write there and nowhere else, so it does not go without one: its harness would take the
  # computer's own temporary folder.
  [ -n "$ROLE_TMP" ] || [ "$AGENT_READS" != 1 ] || die "cannot make the temporary folder of an agent that only reads"
  D_ROLE_TMP="$ROLE_TMP"
  [ -z "$ROLE_TMP" ] || ! forge_is_windows || D_ROLE_TMP="$(forge_host_path "$ROLE_TMP")"
fi
build_cmd

# Offline validation uses the exact command recipe, never a model request.
capability_help() { # capability_help <binary> <help args...>
  python3 "$RUNTIME" help "${FORGE_CAPABILITY_CACHE:-$RUN_DIR/capabilities}" "$REGISTRY" "${BASH_SOURCE[0]}" "$@"
}
# The same text in the caller's $help. Several checks below need one harness's --help: it is read once.
HELP_FOR=""; HELP_TEXT=""
read_help() { # read_help <binary> <help args...>
  if [ "$HELP_FOR" != "$*" ]; then
    help="$(capability_help "$@")" || { help=""; return 1; }
    HELP_FOR="$*"; HELP_TEXT="$help"
  fi
  help="$HELP_TEXT"
}
# Prints the first flag of CMD the help text does not advertise; fails when all are.
unadvertised_flag() { # unadvertised_flag <help text>
  local arg flag
  for arg in "${CMD[@]:1}"; do
    [ "$arg" = "$PROMPT" ] && continue
    [ "$arg" = - ] && continue
    [ "$arg" = -- ] && continue
    [ -n "$CONTINUE_ID" ] && [ "$arg" = "$CONTINUE_ID" ] && continue
    case "$arg" in
      -*) flag="${arg%%=*}"
          # grok's help hides this one; preflight_command checks it with a probe instead.
          [ "$HARNESS $flag" = "grok --background-wait-timeout" ] && continue
          # claude's help hides this one. Unlike grok's, nothing probes it: this exemption is the whole check.
          [ "$HARNESS $flag" = "claude --fast-mode" ] && continue
          printf '%s\n' "$1" | grep -E -- "(^|[[:space:],|])$flag([=[:space:],|]|$)" >/dev/null || { printf '%s' "$flag"; return 0; } ;;
    esac
  done
  return 1
}
preflight_command() {
  local bin help flag request="$CONTINUE_ID"
  local help_args=(--help) continue_args=(--help)
  bin="$(resolve_binary "$HARNESS")" || die "harness '$HARNESS' is not installed" 3
  ! forge_is_windows || bin="$(forge_host_path "$bin")"
  RESOLVED_BIN="$bin"
  if ! command -v "$(binary_for "$HARNESS")" >/dev/null 2>&1; then
    CMD[0]="$RESOLVED_BIN"
  fi
  case "$HARNESS" in
    codex) help_args=(exec --help); continue_args=(exec resume --help); [ "$NATIVE_REVIEW" = 1 ] && help_args=(exec review --help) ;;
    opencode) help_args=(run --help) ;;
  esac
  # A CLI that does not advertise the stream-json input runs as before, without live steering.
  if [ "$LIVE" = 1 ]; then
    read_help "$bin" --help 2>/dev/null
    for flag in --input-format --replay-user-messages; do
      printf '%s\n' "$help" | grep -E -- "(^|[[:space:],|])$flag([=[:space:],|]|$)" >/dev/null && continue
      LIVE=0; build_cmd
      note "$HARNESS does not advertise $flag; this implementer runs without live steering"
      break
    done
  fi
  # A CLI that does not advertise --tools runs with its whole set, as before.
  if [ "$LEAN" = 1 ]; then
    read_help "$bin" --help 2>/dev/null
    if ! printf '%s\n' "$help" | grep -E -- "(^|[[:space:],|])--tools([=[:space:],|]|$)" >/dev/null; then
      LEAN=0; build_cmd
    fi
  fi
  # A CLI that does not advertise partial messages answers whole, as without --stream.
  if [ "$STREAM" = 1 ]; then
    case "$HARNESS" in
      claude|openclaude)
        read_help "$bin" --help 2>/dev/null
        if ! printf '%s\n' "$help" | grep -E -- "(^|[[:space:],|])--include-partial-messages([=[:space:],|]|$)" >/dev/null; then
          STREAM=0; build_cmd
          note "$HARNESS does not advertise --include-partial-messages; the answer comes whole"
        fi ;;
    esac
  fi
  if [ "$HARNESS" = codex ] && [ -n "$EFFORT" ]; then
    if [ -n "$CONTINUE_ID" ]; then read_help "$bin" "${continue_args[@]}" 2>/dev/null
    else read_help "$bin" "${help_args[@]}" 2>/dev/null; fi
    if printf '%s\n' "$help" | grep -E -- "(^|[[:space:],|])--effort([=[:space:],|]|$)" >/dev/null; then
      EFFORT_FLAG=1; build_cmd
    fi
  fi
  # Images go to a codex that advertises --image; without it the reviewer reads the listed files (#272).
  if [ "${#IMAGES[@]}" -gt 0 ] && [ "$HARNESS" = codex ] && [ "$NATIVE_REVIEW" != 1 ]; then
    if [ -n "$CONTINUE_ID" ]; then read_help "$bin" "${continue_args[@]}" 2>/dev/null
    else read_help "$bin" "${help_args[@]}" 2>/dev/null; fi
    if ! printf '%s\n' "$help" | grep -E -- "(^|[[:space:],|])--image([=[:space:],|]|$)" >/dev/null; then
      IMAGES=(); build_cmd
      note "$HARNESS does not advertise --image; the $ROLE reads the pictures from the files its prompt lists"
    fi
  fi
  # grok's help hides --background-wait-timeout, which every grok recipe passes. grok checks
  # every flag and its value before it answers --help, so a help call with the flag in front
  # proves it exists.
  if [ "$HARNESS" = grok ]; then
    capability_help "$bin" --background-wait-timeout 1 --help >/dev/null 2>&1 \
      || die "$HARNESS does not accept required flag --background-wait-timeout (update $HARNESS)" 3
  fi
  if [ -n "$CONTINUE_ID" ]; then
    # codex's resume subcommand has its own help, so its flags are checked against that one.
    if read_help "$bin" "${continue_args[@]}" 2>/dev/null && ! unadvertised_flag "$help" >/dev/null; then
      return 0
    fi
    # Cannot continue. Say so only if a fresh dispatch would have worked; otherwise this is
    # the harness being unusable, which keeps its exit 3 below.
    CONTINUE_ID=""; build_cmd
    preflight_command
    CONTINUE_ID="$request"
    write_continue failed unsupported
    note "$HARNESS does not advertise what continuing a session needs; the caller may dispatch fresh"
    exit 9
  fi
  read_help "$bin" "${help_args[@]}" || die "cannot read $HARNESS help" 3
  flag="$(unadvertised_flag "$help")" && die "$HARNESS does not advertise required flag $flag" 3
  return 0
}
[ -z "$ATTEMPT" ] || python3 "$RUNTIME" phase "$ATTEMPT" preflight
if [ "$DRY" != 1 ] || [ "$PREFLIGHT" = 1 ]; then preflight_command; fi

# --- report the resolution ----------------------------------------------------
{
  echo "role=$ROLE"
  echo "alias=$ALIAS"
  echo "harness=$HARNESS"
  echo "model=$MODEL"
  echo "effort=${EFFORT:-<harness default>}"
  [ "$SERVICE_TIER" = fast ] && echo "service_tier=fast"
  echo "yolo=$([ "$YOLO" = 1 ] && echo ON || echo off)"
  echo "passthrough=$([ "$PASSTHRU" = 1 ] && echo yes || echo no)"
  [ -n "$CLAMPED" ] && echo "clamped=$CLAMPED"
  echo "timeout=$LIMIT"
  echo "timeout_source=$LIMIT_SOURCE"
  case "$HARNESS" in claude|openclaude) echo "result_grace=$RESULT_GRACE" ;; esac
  [ "$LIVE" != 1 ] || echo "steer=live"
  [ "$LEAN" != 1 ] || echo "session_tools=lean"
  [ -z "$CACHE_TTL" ] || echo "cache_ttl=$CACHE_TTL"
  [ "$FIXES" != 1 ] || echo "fixes=on"
  [ "${#IMAGES[@]}" = 0 ] || [ "$HARNESS" != codex ] || [ "$NATIVE_REVIEW" = 1 ] || echo "images=${#IMAGES[@]}"
  [ -z "$AGENT_SPEC" ] || [ ! -f "$RUN_DIR/$ROLE.skills" ] || echo "skills=$ROLE.skills"
  # Native review ignores the assembled prompt, so whether it reached the model is a fact
  # worth recording rather than inferring from the role and harness later.
  echo "delivery=$([ "$NATIVE_REVIEW" = 1 ] && echo native_review || echo custom)"
  echo "repo=$REPO"
  echo "run_dir=$RUN_DIR"
} | tee "$RUN_DIR/$ROLE.resolved"

if [ "$PREFLIGHT" = 1 ]; then
  # Not for a run's own preflight (FORGE_SLOW_NOTE=off): its forecast says these from the dataset it has loaded.
  # Stderr only, and only here: the block above is parsed from stdout and $ROLE.resolved,
  # and a dispatch would repeat this at every task's preflight. A failure to say it
  # changes nothing, including the exit code. The module's cwd is scripts/, so a
  # relative FORGE_REGISTRY or FORGE_DATA_HOME is the caller's path made absolute first.
  # Opened from scripts/, the registry would miss the file this shell already resolved
  # (the note would vanish) and the dataset would miss the caller's store (the built-in
  # table would speak over measured rows). A FORGE_DATA_HOME that starts with ~ is left
  # for Python's expanduser; prefixing $PWD would point it at a directory named "~".
  _slow_registry="${FORGE_REGISTRY:-}"
  case "$_slow_registry" in
    ""|/*) ;;
    *) _slow_registry="$PWD/$_slow_registry" ;;
  esac
  _slow_home="${FORGE_DATA_HOME:-}"
  case "$_slow_home" in
    ""|/*|~*) ;;
    *) _slow_home="$PWD/$_slow_home" ;;
  esac
  _slow=""
  [ "${FORGE_SLOW_NOTE:-on}" = off ] || _slow="$(
    cd "$SKILL_DIR/scripts" || exit 1
    if [ -n "$_slow_registry" ]; then export FORGE_REGISTRY="$_slow_registry"; fi
    if [ -n "$_slow_home" ]; then export FORGE_DATA_HOME="$_slow_home"; fi
    python3 -m forge_dataset.efforts "$SPEC" 2>/dev/null
  )" || _slow=""
  if [ -n "$_slow" ]; then note "note: $_slow"; fi
  echo "offline preflight passed; authentication, quota and live model availability unverified"
  exit 0
fi
printf '%q ' ${HARNESS_ENV[@]+"${HARNESS_ENV[@]}"} "${CMD[@]}" > "$RUN_DIR/$ROLE.cmd"; echo >> "$RUN_DIR/$ROLE.cmd"
if [ "$DRY" = 1 ]; then
  echo "--- dry run, command not executed ---"
  cat "$RUN_DIR/$ROLE.cmd"
  [ "$PROMPT_VIA_STDIN" = 1 ] && echo "  (prompt delivered on stdin from $PROMPT_FILE)"
  exit 0
fi

if [ "$YOLO" = 1 ]; then
  note "YOLO: $HARNESS runs with sandbox and approvals disabled in $REPO"
fi
RESOLVED_BIN="$(resolve_binary "$HARNESS")" || die "harness '$HARNESS' is not installed ($(binary_for "$HARNESS") not on PATH)" 3
! forge_is_windows || RESOLVED_BIN="$(forge_host_path "$RESOLVED_BIN")"
if ! command -v "$(binary_for "$HARNESS")" >/dev/null 2>&1; then
  CMD[0]="$RESOLVED_BIN"
fi

# Harnesses that take the prompt on argv get stdin redirected from /dev/null:
# codex exec otherwise blocks waiting to append piped input to the prompt, which
# headless reads as a silent hang rather than an error.
#
# The harness runs in the background rather than through `| tee` so that its pid is
# knowable and therefore killable. `exec` matters: it replaces the subshell with the
# harness itself, so $hpid IS the backend process and not a shell that merely owns
# it — otherwise a timeout would kill the wrapper and leave the real process running.
# The cost is that the log is no longer echoed incrementally; it is printed whole at
# the end, so anything reading this script's stdout sees the same bytes as before.
# Clear the previous dispatch's artifacts. Only codex writes $LAST itself (-o);
# every other harness relies on the copy-from-log fallback below, which is a no-op
# when a stale $LAST is already there. That is harmless when each run gets a fresh
# run-dir, and silently wrong for `forge-parallel.sh retry`, which reuses the task
# directory — it would read the first attempt's result and never notice.
rm -f "$LAST" "$LOG" "$RUN_DIR/$ROLE.clock" "$RUN_DIR/$ROLE.clock.stop" "$RUN_DIR/$ROLE.timedout" "$RUN_DIR/$ROLE.settled" "$RUN_DIR/$ROLE.infra" "$RUN_DIR/$ROLE.cutoff" "$RUN_DIR/$ROLE.orphans" "$RUN_DIR/$ROLE.harness" "$RUN_DIR/$ROLE.tracked"
python3 "$RUNTIME" phase "$ATTEMPT" model
t0="$(date +%s)"
# Process-group guard. A dwarf that starts `npm test &` and ends its turn leaves that
# process running after dispatch returns, mutating the tree under whoever reads it next.
# forge-guard.py does setsid() and then exec()s the harness, so $! is still the harness
# pid and is now also its group id; after the harness exits, anything left in the group is
# reaped and listed. Off by kill switch. If the helper cannot
# even start, fall back to the plain exec: a guard failure must never cost the run.
GUARD_ON=0; reaped=0
case "${FORGE_ORPHAN_GUARD:-on}" in off|OFF|Off|0|no|false) ;; *)
  if [ -r "$GUARD" ] && [ "$(python3 "$GUARD" ping 2>/dev/null)" = ok ]; then GUARD_ON=1; fi ;;
esac
RUNCMD=("${CMD[@]}")
# Windows MSYS2 mode (forge-win.sh): the harness gets the PATH it had in Git Bash, not MSYS2's.
[ -z "${FORGE_WIN_AGENT_PATH:-}" ] || RUNCMD=(env -u MSYS -u FORGE_WIN_AGENT_PATH "PATH=$FORGE_WIN_AGENT_PATH" "MSYSTEM=${FORGE_WIN_MSYSTEM-}" "${CMD[@]}")
# These say too much, or say it in two places at once: forge-stream.py starts them and writes the log.
case "$HARNESS" in
  pi) RUNCMD=(python3 "$D_SCRIPTS/forge-stream.py" pi --model "$MODEL" -- "${RUNCMD[@]}") ;;
  kimi) RUNCMD=(python3 "$D_SCRIPTS/forge-stream.py" kimi -- "${RUNCMD[@]}") ;;
  copilot|qwen|vibe) RUNCMD=(python3 "$D_SCRIPTS/forge-stream.py" "$HARNESS" --model "$MODEL" -- "${RUNCMD[@]}") ;;
esac
if [ "$HARNESS" = qwen ]; then
  python3 "$SKILL_DIR/scripts/forge-qwen-settings.py" "$QWEN_SETTINGS" ${EFFORT:+--effort "$EFFORT"} \
    --with "$RUN_DIR/$ROLE.skillset/qwen.json" || die "cannot write the settings of this run for qwen" 3
fi
D_FILES=()   # on native Windows the guard stays beside the harness, and tells its own pid and what was left running
! forge_is_windows || D_FILES=(--record "$D_RUN_DIR/$ROLE.harness" --orphans "$D_RUN_DIR/$ROLE.orphans")
[ "$GUARD_ON" != 1 ] || RUNCMD=(python3 "$D_GUARD" session ${D_FILES[@]+"${D_FILES[@]}"} -- "${RUNCMD[@]}")
role_env() {
  [ -z "$D_ROLE_TMP" ] || export TMPDIR="$D_ROLE_TMP" TMP="$D_ROLE_TMP" TEMP="$D_ROLE_TMP"
  [ -z "$CACHE_TTL" ] || export CLAUDE_CODE_PROMPT_CACHE_TTL="$CACHE_TTL"   # an older CLI ignores it
  [ -z "$AGENT_SHELL" ] || export CLAUDE_ENV_FILE="$AGENT_SHELL"
  local kv
  for kv in ${HARNESS_ENV[@]+"${HARNESS_ENV[@]}"} ${AGENT_ENV[@]+"${AGENT_ENV[@]}"}; do export "$kv"; done   # an agent's harness settings (#238)
}
FEED_STOP="$RUN_DIR/$ROLE.feed.stop"; FEED_PID="$RUN_DIR/$ROLE.feed.pid"
rm -f "$RUN_DIR/.$ROLE.settle"
# A Ctrl-C that comes from here until `starting=0` must not be lost: the harness would go on.
# - Nothing is read with $(...), backticks or <(...): bash 5.2 loses one that comes in the instant in which it takes one of them
#   in. What a program says goes through a file.
# - This shell waits for no small program of its own, such as rm: in Git Bash one that is just starting as Ctrl-C comes can hang
#   for ever, and the shell with it. (The mv below is for the systems that have no such trouble, and the first sleep ends
#   before the harness begins.)
starting=1
if [ "$LIVE" = 1 ]; then
  # The feeder is the harness's stdin, and the harness becomes its parent through the exec: it stops
  # when the model ends its turn, when the harness is gone, or when FEED_STOP appears. Its own
  # messages go to $ROLE.feed, never into the log forge parses.
  rm -f "$FEED_STOP" "$FEED_PID"
  ( cd "$REPO" && role_env && exec "${RUNCMD[@]}" < <(exec python3 "$SKILL_DIR/scripts/forge-control.py" _steer-feed "$LIVE_PLAN" "$LIVE_TASK" \
      "$LIVE_ATTEMPT" "$PROMPT_FILE" "$LOG" --harness "$HARNESS" --stop "$FEED_STOP" --pidfile "$FEED_PID" \
      </dev/null 2>>"$RUN_DIR/$ROLE.feed") ) > "$LOG" 2>&1 &
elif [ "$PROMPT_VIA_STDIN" = 1 ]; then
  ( cd "$REPO" && role_env && { ! forge_is_windows || export MSYS_NO_PATHCONV=1; } && exec "${RUNCMD[@]}" < "$PROMPT_FILE" ) > "$LOG" 2>&1 &
else
  ( cd "$REPO" && role_env && { ! forge_is_windows || export MSYS_NO_PATHCONV=1; } && exec "${RUNCMD[@]}" </dev/null ) > "$LOG" 2>&1 &
fi
hpid=$!
if forge_is_windows && [ "$GUARD_ON" = 1 ]; then
  # What bash says of $hpid now is a step on the way to the guard, whose number is soon somebody else's.
  hwinpid="" looks=0
  while [ ! -s "$RUN_DIR/$ROLE.harness" ] && [ "$looks" -lt 100 ] && [ -z "$signalled" ] && kill -0 "$hpid" 2>/dev/null; do
    sleep 0.1; looks=$((looks + 1))
  done
  { IFS=$'\t' read -r hwinpid _ < "$RUN_DIR/$ROLE.harness"; } 2>/dev/null || hwinpid=""
else
  forge_winpid "$hpid" > "$RUN_DIR/.$ROLE.said"; IFS= read -r hwinpid < "$RUN_DIR/.$ROLE.said" || hwinpid=""
fi
# The harness's descendants, sampled while it runs (#129). A tool that starts a session of its
# own (a test runner's web server) leaves the group the reap below signals, but the tracker saw
# it as a descendant, so the reap finds it by pid and start time. Advisory, like the guard.
# The same process ends the harness where this dispatch cannot: when it was killed, and when whoever takes in its work was. So it
# is there from the start.
tpid=""
if [ "$GUARD_ON" = 1 ] && [ -n "$hwinpid" ]; then
  python3 "$GUARD" track "$hwinpid" "$RUN_DIR/$ROLE.tracked" --of $$ --with "$OWNERS" </dev/null >/dev/null 2>&1 & tpid=$!
fi
# Log clock: when the log grew, so forge-ui can time the commands of a harness whose events
# carry no time (codex, grok, kimi, qwen). Advisory and off with FORGE_LOG_CLOCK=off; it ends on its own
# if this dispatch dies first.
cpid=""
case "${FORGE_LOG_CLOCK:-on}" in off|OFF|Off|0|no|false) ;; *)
  [ -z "$ATTEMPT" ] || { python3 "$RUNTIME" clock "$LOG" "$RUN_DIR/$ROLE.clock" </dev/null >/dev/null 2>&1 & cpid=$!; } ;;
esac
# The harness leads its own session, so a scheduler's signal to this dispatch's group never
# reaches it; only the EXIT trap below does. Record it for the scheduler's backstop
# (forge-guard.py stop) in case this dispatch dies before the trap finishes. The start time
# tells the pid apart from a later reuse, and survives the exec chain $! still goes through.
if [ "$GUARD_ON" = 1 ] && ! forge_is_windows; then
  { python3 "$GUARD" identity "$hwinpid" > "$RUN_DIR/.$ROLE.said" && IFS= read -r hident < "$RUN_DIR/.$ROLE.said"; } 2>/dev/null || hident=""
  if [ -n "$hident" ]; then
    printf '%s\t%s\n' "$hwinpid" "$hident" > "$RUN_DIR/.$ROLE.harness.tmp" \
      && mv -f "$RUN_DIR/.$ROLE.harness.tmp" "$RUN_DIR/$ROLE.harness"
  fi
fi
stop_feeder() {
  local fp n=0
  : > "$FEED_STOP" 2>/dev/null
  fp="$(cat "$FEED_PID" 2>/dev/null)"
  case "$fp" in ''|*[!0-9]*) fp="" ;; esac
  # Its last act is to remove the pid file. kill -0 alone would wait out the whole bound where nothing
  # reaps it: it is no child of this shell, and PID 1 of a container may be slow at that or never do it.
  while [ -n "$fp" ] && [ -e "$FEED_PID" ] && kill -0 "$fp" 2>/dev/null && [ "$n" -lt 30 ]; do sleep 0.1; n=$((n + 1)); done
  [ -z "$fp" ] || [ ! -e "$FEED_PID" ] || kill -TERM "$fp" 2>/dev/null
  n="$(python3 "$SKILL_DIR/scripts/forge-control.py" _steer-close "$LIVE_PLAN" "$LIVE_TASK" 2>/dev/null)" || n=0
  case "$n" in ''|*[!0-9]*|0) ;; *) note "$n live message(s) arrived after the implementer's final result; they wait for the task's next attempt" ;; esac
  rm -f "$FEED_STOP" "$FEED_PID"
}

# Ends the harness: the whole process group first when the harness has its own (GUARD_ON),
# then children, then the process itself, then SIGKILL for a CLI that traps TERM and takes
# its time. Without the guard there is no group to signal as a unit.
stop_harness() {
  [ "$GUARD_ON" != 1 ] || forge_kill_group "$hpid" TERM
  forge_kill_children "$hpid" TERM
  forge_kill "$hpid" TERM
  sleep 5
  [ "$GUARD_ON" != 1 ] || forge_kill_group "$hpid" KILL
  forge_kill_children "$hpid" KILL
  forge_kill "$hpid" KILL
}

# Watchdog. Only antigravity has a time bound of its own, and `timeout` is not
# present on stock macOS, so without this a hung backend blocks forever — and under
# forge-parallel's `xargs -P` one hung task silently stalls its whole wave. The
# default is deliberately generous: killing a slow-but-working dwarf is its own
# failure, so this is a backstop, not a scheduler.
wpid=""
if [ "${LIMIT:-0}" != "0" ]; then
  (
    # It outlives a dispatch that is killed outright. It must not hold the lock of the run until its time is up, nor
    # end a stranger then: the harness is gone, and its number may be somebody else's.
    forge_unlock
    sleep "$LIMIT"
    kill -0 "$hpid" 2>/dev/null || exit 0
    is="$( [ -z "${hident:-}" ] || python3 "$GUARD" identity "$hwinpid" 2>/dev/null )"
    [ -z "$is" ] || [ "$is" = "$hident" ] || exit 0
    : > "$RUN_DIR/$ROLE.timedout"
    stop_harness
  ) >/dev/null 2>&1 &
  wpid=$!
fi
# A final result the CLI stays open after (#110): once the log ends in it and has been silent for
# the grace, the harness is ended like a timeout, but the result stands (see below).
# Live, its input stays open, so the CLI never exits by itself: with no background task open,
# FORGE_LIVE_GRACE of silence after the result is enough.
spid=""; LIVE_QUICK=""; [ "$LIVE" != 1 ] || LIVE_QUICK="$LIVE_GRACE"
case "$HARNESS" in claude|openclaude)
  if [ "$RESULT_GRACE" != 0 ] || [ "$LIVE" = 1 ]; then
    (
      # Straight into the file, not through $(...): the settler stays this watcher's own child, so
      # the kill after `wait` below reaches it (a grandchild would outlive the dispatch, holding
      # whatever it inherited, such as a solo run's lock).
      python3 "$RUNTIME" settle "$LOG" "$RESULT_GRACE" "$hwinpid" ${LIVE_QUICK:+"$LIVE_QUICK"} </dev/null > "$RUN_DIR/.$ROLE.settle" || exit 0
      kill -0 "$hpid" 2>/dev/null || exit 0
      mv -f "$RUN_DIR/.$ROLE.settle" "$RUN_DIR/$ROLE.settled"
      stop_harness
    ) >/dev/null 2>&1 &
    spid=$!
  fi ;;
esac

starting=0
[ -z "$signalled" ] || exit "$signalled"
wait "$hpid"; rc=$?
# Its last sample is in before `finish` copies the clock into the attempt. A stop file, not a TERM:
# a signal could reach a sampler still starting up and kill it before its first sample (#84). When
# the file cannot be written (the run dir is gone, the disk is full), a TERM it is: the sampler
# waits for that file or for its parent, and its parent is this `wait` (#100).
if [ -n "$cpid" ]; then
  { : > "$RUN_DIR/$ROLE.clock.stop"; } 2>/dev/null || forge_kill "$cpid" TERM
  wait "$cpid" 2>/dev/null; cpid=""; rm -f "$RUN_DIR/$ROLE.clock.stop"
fi
for watcher in $wpid $spid; do
  # The watchdog is asleep in a child of its own, and so is the grace watcher; kill that
  # too or it outlives the run as an orphan holding the timer.
  forge_kill_children "$watcher" TERM
  kill "$watcher" 2>/dev/null
  wait "$watcher" 2>/dev/null
done
rm -f "$RUN_DIR/.$ROLE.settle" "$RUN_DIR/.$ROLE.said"
# Anything the harness left running in its group is an abandoned background job, and so is
# anything the tracker saw it start that is still alive, in whatever session: a timeout stops
# the harness, not the test servers its tools started (#129). Kill them before reading the
# tree, and leave the list for the caller. Bounded (~6s) and advisory: a reaper failure
# changes nothing about the exit code.
# On Windows the tracker ends by itself with the harness.
if [ -n "$tpid" ]; then forge_is_windows || kill -TERM "$tpid" 2>/dev/null; wait "$tpid" 2>/dev/null; tpid=""; fi
# The feeder is forge's, not the harness's: it is stopped (at most ~3s) before the reap below could
# count it as an orphan, and what it left unsent goes back to the queue for the next attempt.
[ "$LIVE" != 1 ] || stop_feeder
if [ "$GUARD_ON" = 1 ]; then
  orphans_found="$(python3 "$GUARD" reap "${hwinpid:-0}" "$RUN_DIR/$ROLE.orphans" --tracked "$RUN_DIR/$ROLE.tracked" 2>/dev/null)"
  case "$orphans_found" in ''|*[!0-9]*|0) ;; *) note "$HARNESS left $orphans_found process(es) running after it exited; killed — see $RUN_DIR/$ROLE.orphans" ;; esac
fi
reaped=1
rm -f "$RUN_DIR/$ROLE.harness" "$RUN_DIR/$ROLE.tracked"
# Neither CLI refuses a fast request it cannot honour: it runs slower and still exits 0.
# One note when the log shows that. The exit below stays the one the harness already returned.
if [ "$SERVICE_TIER" = fast ]; then
  slow="$(python3 "$RUNTIME" speed "$LOG" "$HARNESS" 2>/dev/null)" || slow=""
  [ -z "$slow" ] || note "$slow"
fi
python3 "$RUNTIME" phase "$ATTEMPT" finalization
DURATION=$(( $(date +%s) - t0 ))
echo "duration_s=$DURATION" >> "$RUN_DIR/$ROLE.resolved"
[ "$OUTPUT" != full ] || cat "$LOG"
[ "$OUTPUT" != summary ] || echo "forge: role=$ROLE backend_exit=$rc final=$LAST log=$LOG metrics=$ATTEMPT/metrics.json"
# Ended by forge after the model's final result, with only background tasks open: the answer was
# in, so the role finished and its result stands, whether the grace or the watchdog ended it. The
# exit is the one the CLI gives for that result. A turn that began while forge was ending it is cut
# off, as by a timeout.
if [ -f "$RUN_DIR/$ROLE.settled" ] || [ -f "$RUN_DIR/$ROLE.timedout" ]; then
  case "$HARNESS" in claude|openclaude)
    if verdict="$(python3 "$RUNTIME" settled "$LOG" 2>/dev/null)"; then
      # The marker is written before the harness is stopped, so it says the grace came first.
      if [ "$(cat "$RUN_DIR/$ROLE.settled" 2>/dev/null)" = quick ]; then after="${LIVE_GRACE}s of silence"; ended_by=live
      elif [ -f "$RUN_DIR/$ROLE.settled" ]; then after="${RESULT_GRACE}s of silence"; ended_by=grace
      else after="the ${LIMIT}s timeout"; ended_by=timeout; fi
      printf 'ended_by=%s\nbackend_exit=%s\n' "$ended_by" "$rc" > "$RUN_DIR/$ROLE.settled"
      rm -f "$RUN_DIR/$ROLE.timedout"
      if [ "$verdict" = error ]; then rc=1; else rc=0; fi
      # Live, that is how every implementer ends: its input stays open, so it never exits by itself.
      [ "$ended_by" = live ] || note "$HARNESS gave its final result, then stayed open on a background task; forge ended it after $after — the result stands"
    elif [ -f "$RUN_DIR/$ROLE.settled" ]; then
      rm -f "$RUN_DIR/$ROLE.settled"; : > "$RUN_DIR/$ROLE.timedout"
      note "$HARNESS began another turn while forge was ending it after its final result — see $LOG"
      write_continue failed timeout
      exit 7
    fi ;;
  esac
fi
if [ -f "$RUN_DIR/$ROLE.timedout" ]; then
  note "$HARNESS exceeded the ${LIMIT}s timeout and was killed after ${DURATION}s — see $LOG"
  write_continue failed timeout
  exit 7
fi
# Infrastructure, not the model's work: auth, a usage limit, budget, capacity, rate limit, a
# provider or the network, or an answer that never arrived. Classified from the LOG because $LAST
# is only created later, by the EXIT trap's `finish`. Any trouble running the classifier counts as
# "not infrastructure".
INFRA="$(python3 "$RUNTIME" classify "$LOG" "$HARNESS" "$rc" "$LAST" "$ROLE" 2>/dev/null)" || INFRA=""
if [ -n "$INFRA" ]; then
  TAB=$'\t'
  infra_class="${INFRA%%"$TAB"*}"; infra_rest="${INFRA#*"$TAB"}"
  infra_after="${infra_rest%%"$TAB"*}"; infra_detail="${infra_rest#*"$TAB"}"
  {
    echo "class=$infra_class"
    echo "retry_after=$infra_after"
    # The moment the wait ends, when the message said how long it is.
    case "$infra_after" in ''|*[!0-9]*) ;; *) echo "reset_at=$(( $(date +%s) + infra_after ))" ;; esac
    echo "detail=$infra_detail"
    echo "rc=$rc"
    echo "role=$ROLE"
    echo "harness=$HARNESS"
    echo "model=$MODEL"
  } > "$RUN_DIR/$ROLE.infra"
  # A dwarf may legitimately finish with nothing to say when its work is the diff, so
  # an empty message alone is recorded but is not a failure; the caller decides when
  # the diff turns out to be empty too. Every other role has nothing but its message.
  if [ "$rc" -eq 0 ] && [ "$infra_class" = empty ] && [ "$ROLE" = dwarf ]; then
    note "$HARNESS finished with an empty final message — recorded in $RUN_DIR/$ROLE.infra"
  elif [ "$rc" -eq 0 ] && [ "$infra_class" = cancelled ]; then
    # The CLI stopped a working model: a dwarf's diff so far still goes to review, and a
    # reviewer cut off before its verdict is UNKNOWN, which re-runs only the review.
    note "$HARNESS cancelled the $ROLE before it finished: $infra_detail — recorded in $RUN_DIR/$ROLE.infra"
  else
    note "$HARNESS failed on infrastructure ($infra_class${infra_after:+, retry after ${infra_after}s}): $infra_detail — see $LOG"
    write_continue failed "infrastructure: $infra_class"
    exit 8
  fi
elif [ "$rc" -eq 0 ] && [ "$ROLE" = dwarf ]; then
  # An implementer that stopped at its output limit before it replied (#277): the model was
  # working, so it is a failed attempt, not infrastructure. The caller reads $ROLE.cutoff when
  # the diff is empty and sends the attempt back with that reason.
  cutoff="$(python3 "$RUNTIME" cutoff "$LOG" "$HARNESS" 2>/dev/null)" || cutoff=""
  if [ -n "$cutoff" ]; then
    { echo "detail=$cutoff"; echo "role=$ROLE"; echo "harness=$HARNESS"; echo "model=$MODEL"; } > "$RUN_DIR/$ROLE.cutoff"
    note "$cutoff — recorded in $RUN_DIR/$ROLE.cutoff"
  fi
fi
if [ "$rc" -ne 0 ]; then
  note "$HARNESS exited $rc — see $LOG"
  if [ -n "$CONTINUE_ID" ]; then
    # The log's last error-looking line, else its last line, on one line.
    reason="$(grep -i -E 'error|fail|not found|no conversation|invalid|unknown' "$LOG" 2>/dev/null | tail -n 1)"
    [ -n "$reason" ] || reason="$(grep '[^[:space:]]' "$LOG" 2>/dev/null | tail -n 1)"
    reason="$(printf '%s' "$reason" | tr '\r\t\n' '   ')"
    [ -n "${reason// }" ] || reason="$HARNESS exited $rc"
    write_continue failed "${reason:0:200}"
    note "the session was not continued; the caller may dispatch fresh"
    exit 9
  fi
  exit 4
fi
write_continue continued
note "$ROLE done in ${DURATION}s -> $LAST"
exit 0      # also where that line could not be written: a caller takes the number for the model's
