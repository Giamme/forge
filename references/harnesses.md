# Harness reference

Per-CLI invocation details behind `scripts/forge-dispatch.sh`. Read this when a dispatch
fails, when adding a backend, or when you need to know what a role can actually do.

Everything below was verified by running the CLIs on this machine, not read from docs —
several of these behaviours are undocumented and a few contradict what the `--help` text
implies.

## Contents

- [At a glance](#at-a-glance)
- [codex](#codex)
- [claude / openclaude](#claude--openclaude)
- [opencode](#opencode)
- [antigravity (agy)](#antigravity-agy)
- [grok](#grok)
- [Pi](#pi)
- [Kimi Code](#kimi-code)
- [Copilot CLI](#copilot-cli)
- [Qwen Code](#qwen-code)
- [Mistral Vibe](#mistral-vibe)
- [Fast service tier](#fast-service-tier)
- [Continuing a reviewer session](#continuing-a-reviewer-session) (and an implementer's)
- [Tools for one run](#tools-for-one-run)
- [An agent that only reads](#an-agent-that-only-reads)
- [The sandbox you run in yourself](#the-sandbox-you-run-in-yourself)
- [Adding a harness](#adding-a-harness)

## At a glance

| Harness | Non-interactive form | Model flag | Effort flag | Full bypass |
|---------|----------------------|------------|-------------|-------------|
| `codex` | `codex exec` | `-m` | `--effort`, before 0.180 `-c model_reasoning_effort=<e>` | `--dangerously-bypass-approvals-and-sandbox` |
| `claude` | `claude -p` | `--model` | `--effort` | `--dangerously-skip-permissions` |
| `openclaude` | `openclaude -p` | `--model` | `--effort` | `--dangerously-skip-permissions` |
| `opencode` | `opencode run` | `-m provider/model` | `--variant` | `--auto` |
| `antigravity` | `agy --print=...` | `--model` | `--effort` | `--dangerously-skip-permissions` |
| `grok` | `grok --prompt-file` | `--model` | `--reasoning-effort` | `--always-approve` |
| `pi` | `pi --mode json` | `--model` | `--thinking` | none: it never asks |
| `kimi` | `kimi -p --stdin` | `--model` | `KIMI_MODEL_THINKING_EFFORT` | none: with `-p` it never asks |
| `copilot` | `copilot --output-format json` | `--model` | `--reasoning-effort` | `--allow-all` |
| `qwen` | `qwen --output-format stream-json` | `--model` | a file of settings | none: it never asks |
| `vibe` | `vibe --prompt-file` | `--model` | `--thinking` | none: it never asks |

**Only antigravity bounds its own runtime.** The others will sit on a hung request
indefinitely, and stock macOS ships no `timeout` binary to wrap them in — so a hung dwarf
used to stall its whole wave under `forge-parallel.sh`'s `xargs -P` with no output and no
way to distinguish stuck from slow. `forge-dispatch.sh` therefore runs every backend in the
background and kills it after its timeout: `--timeout`, else `FORGE_TIMEOUT` (an explicit `0`
disables), else the optional `timeout` column of the model's registry row, else 2700 s — scaled
×4/3 for `xhigh` and ×2 for `max`/`ultra` effort when not explicit (`<role>.resolved` records
`timeout=` and `timeout_source=`). A killed dispatch exits `7`, unless claude or openclaude had
already given its final result and only an open background task kept it up: that result stands,
whether the watchdog or `FORGE_RESULT_GRACE` (default 1800 s of silence after it; `0` = off) ended
it, and `<role>.settled` records which (see [commands](../docs/commands.md)). A live-steered
implementer (#252) keeps its input open, so with no background task open it is ended after
`FORGE_LIVE_GRACE` (default 10 s), recorded as `ended_by=live`.

**Infrastructure failures exit `8`.** After the backend exits, `forge-runtime.py classify` reads
the dispatch log (never `<role>.last`, which is only created afterwards): claude/openclaude/grok/copilot/qwen/vibe
`result` events with `is_error`, codex `turn.failed`/`error` and opencode `error` events that no
answer followed, the error that pi's last message or kimi's run ended with, and for the raw-log harness (antigravity) the last 2 KB when the exit was nonzero —
looking for strong phrases (usage/session limit, quota, insufficient balance/credit, rate limit,
429/529, unauthorized/401/403, invalid API key, not logged in, ECONNRESET/ENOTFOUND/…). An
`empty` answer (exit 0, nothing said) is the fifth class. codex's non-fatal reconnect notices
followed by a normal reply never classify. `<role>.infra` holds `class=`, `retry_after=` (parsed
from "resets 3pm", "try again in 2h", `|<epoch>`, capped at 24 h), `detail=`, `rc=`, `role=`,
`harness=`, `model=` (the scheduler pauses by them: a rate limit pauses that model on that
harness, a quota or auth stop that harness).
A dwarf that exits 0 with nothing said writes the file but still exits 0; callers consult it
only when the diff is empty.

Implementation notes worth keeping, because they were arrived at the hard way: the backend is
started with `exec` inside its subshell, so the pid forge holds is the backend itself rather than
a wrapper it would be useless to kill. macOS has no `setsid` binary, so the harness is launched
through `forge-guard.py session` (python's `os.setsid()` then `exec`, same pid, pgid == pid)
unless `FORGE_ORPHAN_GUARD=off`. That gives a process group to signal as a
unit: the watchdog (TERM, then KILL for a CLI that traps TERM) and the exit trap signal the whole
group in addition to `pkill -P`, and after a normal exit `forge-guard.py reap` lists and stops
anything still alive in it (`<role>.orphans`). Tools can leave the group (codex runs commands in
groups of their own, and a test runner's web server starts a session of its own), so
`forge-guard.py track` samples the harness's descendants every 2 s into `<role>.tracked` (pid and
start time), and `reap --tracked` stops those still alive and their children as well (#129). This is proven offline only; verify a new harness
with one live dispatch before relying on it, and use the kill switch if a harness deliberately
leaves a helper running.

On an interrupt the harness leads its own session, so the TERM a decomposed run's scheduler
sends to a task's process group reaches the dispatch, whose exit trap stops the harness. The
scheduler waits up to `FORGE_INTERRUPT_GRACE` seconds (default 10) for each task's group to
empty before KILLing it. As a backstop, a guarded dispatch records its harness right after
launch in `<role>.harness` (`<pid><TAB><start time>`, from `forge-guard.py identity`; removed when
the dispatch ends). For a task whose dispatch could not stop its harness, and at the next
scheduler start for tasks a killed scheduler left `RUNNING`, `forge-guard.py stop <record>`
signals the recorded group (TERM, about 2 s, KILL) only when the pid still has the recorded
start time, so a reused pid is left alone.

A kill of the dispatch, or of a command above it, tells nobody. `forge-guard.py track` looks out for that as well: it
leads a session of its own, and when the dispatch is gone it ends the harness, what the harness started and the
dispatch's helpers. A command that takes in the work of what it starts puts its pid into `FORGE_ENDS_WITH`, the nearest
one last. The tracker is given those (`--of`, `--with`) and tells the dispatch to end as soon as one of them has ended.
They count only while the nearest one is above the dispatch: a tmux server, say, can keep an old environment for days.

Effort ladders, low to high:

- codex — `low medium high xhigh max ultra`
- claude — `low medium high xhigh max`
- openclaude — `low medium high xhigh max ultracode`
- antigravity — `low medium high`, and **per-model**: see below
- opencode — no fixed ladder; `--variant` is provider-specific and is forwarded verbatim
- grok — `low medium high xhigh max`; each model offers a subset (grok-4.7: up to `xhigh`)
- pi — `low medium high xhigh max`; it lowers one that the model lacks and does not say so, so the registry
  names what each model has
- kimi — `low medium high xhigh max`; Kimi K3 has `low`, `high` and `max`
- copilot, qwen — `low medium high xhigh max`; each model offers a subset (grok-4.7 on copilot: up to `xhigh`)
- vibe — `low medium high xhigh max`; Mistral Large 4 has `low`, `medium` and `high`

## codex

```
codex exec -m <model> -C <repo> --skip-git-repo-check -o <last-message-file> \
  --effort <effort> (--approve-for-me | --dangerously-bypass-...) "<prompt>"
```

A codex whose help does not list `--effort` gets `-c model_reasoning_effort=<effort>`, which 0.180 still takes and
warns of in every session.

**It does not validate the effort.** `--effort bogus` starts a run and sends `bogus` to the
provider (0.180), without a word of its own. A typo therefore costs
a full run at some unintended level, with nothing in the output saying so. This is the main
reason forge validates efforts itself before dispatch.

**Prompt delivery uses stdin.** Forge copies the input once (including FIFOs), checks it
with a streaming whitespace character class, and runs `codex exec ... - < role.prompt`.
Native review has no custom prompt and uses `/dev/null`. Codex JSONL events, Claude and openclaude
`--output-format stream-json` and opencode `--format json` provide native usage; final responses
remain in `<role>.last`.
See the official [Codex non-interactive guide](https://learn.chatgpt.com/docs/non-interactive-mode)
and [Claude headless guide](https://code.claude.com/docs/en/headless).

`--approve-for-me` and `--dangerously-bypass-approvals-and-sandbox` are mutually exclusive,
and `--approve-for-me` additionally conflicts with an explicit `-s/--sandbox`.

**A read-only role's temp dir.** Every read-only role (QA, including shadow, group, whole-run and
adopt reviews, the planner and side dispatches) gets a temp dir of its own, `<run dir>/.<role>-tmp.*`,
outside the repository, exported as `TMPDIR`, `TMP` and `TEMP` and removed when the dispatch
ends. Test runners such as Vitest stop with `EPERM` without one. On codex the read-only sandbox
allows no write at all, so a read-only role is passed as config overrides:
`-c 'sandbox_mode="read-only"' -c 'approval_policy="never"' -c 'default_permissions="forge-read-only"'
-c 'permissions.forge-read-only.filesystem={"/"="read", "<temp dir>"="write"}'`. The profile reads
everything and writes only the temp dir, so the repository and its fingerprint stay as they were
(probed with `codex sandbox -P` and `codex debug prompt-input` on 0.164). A codex without permission
profiles keeps the plain read-only sandbox from the first override. An agent that only reads gets a narrower
profile ([below](#an-agent-that-only-reads)). Claude, openclaude and grok
reviewers write through Bash anyway, and the variable is what they need.

**Native review** (`codex exec review`) has two constraints worth knowing:

- Its scope flags (`--uncommitted`, `--base`, `--commit`) are **mutually exclusive with a
  custom PROMPT** — `error: the argument '--uncommitted' cannot be used with '[PROMPT]'`.
  So native review cannot be told what the dwarf was asked to do. It judges whether the
  code is correct, never whether it is the right change.
- It has **no `-C/--cd`**, unlike `codex exec`. It must be launched from inside the repo.

## claude / openclaude

```
<harness> -p --model <model> --add-dir <run-dir> [<other-repo>…] --tools "Bash,Read,Edit,Write,Glob,Grep,NotebookEdit,ToolSearch" \
  --output-format stream-json --verbose --effort <effort> \
  (--permission-mode acceptEdits --allowedTools Bash Read | --dangerously-skip-permissions)
  [--disallowed-tools "Edit,Write,NotebookEdit"]
```
with the prompt delivered on **stdin**.

**The log is a stream.** `--output-format stream-json` (which `-p` accepts only with `--verbose`)
writes one JSON message per line: the session, every assistant message and tool call, every tool
result, and a closing `result` line with the final answer and the token counts, which is what
forge reads into `<role>.last` and the metrics. The rest is the run's conversation, which forge-ui
shows. Hook and rate-limit events in the stream are ignored.

**Only the tools a worker uses.** The CLI sends every built-in tool's description, and with the Skill
tool the list of installed skills, on every turn. Its whole set opened a session at about 27,000
tokens on a machine with 65 skills; the list above opens it at 8,500, for every turn of every
session. In 2,155 implementer and reviewer sessions of the benches, workers used Bash, Read, Edit
and Write, and any other tool fewer than 45 times. ToolSearch stays, so MCP tools configured for the
user are still found, and `CLAUDE.md` is read as before. Where the repository keeps skills of its own
(`.claude/skills`, or `.openclaude/skills` for openclaude) the Skill tool stays too. `FORGE_SESSION_TOOLS=full` gives the whole
set back (web, sub-agents, skills); a role with an agent or forced skills always gets it (one that only has tools servers
besides, as the planning chat, does not), and so does a CLI whose help does not list `--tools`. `session_tools=lean` in `<role>.resolved` records it.

**The prompt must not go on argv when a variadic flag precedes it.** `--disallowed-tools`,
`--allowed-tools` and friends are variadic, so a following positional is consumed as
another value. In practice the prompt is parsed word by word into tool names — you get a
pile of `Permission deny rule "the" matches no known tool` warnings and then
`Error: Input must be provided either through stdin or as a prompt argument`. Passing it on
stdin sidesteps this entirely and also lifts the argv length limit, which matters once a
diff is inlined into a review prompt.

**Permission modes are not interchangeable, and no single mode is enough.** Re-measured on
this machine with a prompt that asks the agent to edit a file *and* run a real command:

| Mode | Can edit files | Can run shell |
|------|----------------|---------------|
| `acceptEdits` | yes | trivial commands only — prompts for the rest |
| `dontAsk` | — | **no** |
| `auto` | **no** — prompts for Edit | yes |
| `bypassPermissions` | yes | yes |

Both single-mode choices fail, and both fail *silently*:

- under `auto`, a dwarf writes nothing and ends with "I need your permission to edit f.py".
  The harness still exits 0, so forge sees a successful run that produced an empty diff;
- under `acceptEdits` alone, a dwarf writes the code and then stalls on "awaiting approval
  to run pytest", shipping unverified work while reporting success.

Beware that `acceptEdits` auto-approves *some* shell — `echo` goes through — so a smoke test
using a trivial command will wrongly suggest shell access works.

Forge therefore uses **`--permission-mode acceptEdits` plus `--allowedTools "Bash" "Read"`** for
non-yolo roles, which gives both. `Read` is there for images: the shell can print any file, but
only `Read` shows a picture, and without the allowance it is refused outside the worktree, so an
agent could not look at the screenshot it had just put in `/tmp`. QA additionally gets
`--disallowed-tools "Edit,Write,NotebookEdit"`, which still overrides the mode's edit
permission for those tools. Bash can still write files. The solo and parallel runners use
disposable review repositories and fingerprint checks to invalidate changed artifacts.

`--add-dir <run-dir>` is required because the run directory deliberately sits outside the
repo; without it the agent refuses to open the artifacts forge just wrote for it
("outside the allowed working directory").

openclaude is a Claude Code fork and takes the same flags, plus `--provider` and an extra
`ultracode` effort tier. It routes to whatever provider it is authenticated against —
check with `openclaude auth status`, which on this machine reports
`{"authMethod": "third_party", "apiProvider": "codex"}`, meaning GPT models run through a
Claude-Code-shaped harness. That is the point of `sol:xhigh:openclaude`.

## opencode

```
opencode run -m <provider>/<model> --dir <repo> --variant <effort> --auto [--agent plan] --format json "<prompt>"
```

Models are always `provider/model`; `opencode models` lists what is configured.

`opencode run` exposes **no sandbox tier** — there is only `--auto`. Without it the run
blocks on a permission prompt that nothing can answer headlessly, so forge always passes
it. This means opencode's non-yolo mode is weaker than the other three harnesses': the
containment for a QA role comes from `--agent plan`, its built-in read-only agent, rather
than from a permission boundary.

**Credentials are the usual failure.** Being installed proves nothing. On this machine all
three configured routes currently fail, each differently:

- `github-copilot/*` → `Unauthorized: unauthorized: AuthenticateToken authentication failed`
- `opencode-go/*` → `Insufficient balance.`
- `opencode/*-free` → `UnknownError ... Unexpected server error`

`forge-dispatch.sh doctor` reports binaries on PATH; it cannot detect any of these, which
surface only mid-dispatch as an exit 4. When an opencode dispatch fails, show the user the
actual error — it is almost always auth or billing, and swapping to another backend would
hide a problem they need to fix.

## antigravity (agy)

```
agy --model <model> --print-timeout <t> [--effort <e>] --add-dir <repo> --add-dir <run-dir> [--add-dir <other-repo>]… \
  (--mode accept-edits | --mode plan | --dangerously-skip-permissions) --print='<prompt>'
```

The harness is named `antigravity` in forge; the binary is `agy`. This is how Gemini is
reached.

**Its log stays plain text.** agy has `--output-format stream-json`, but only its closing event
has been seen (`{"event": "result", "result": {"status", "response", "error", "usage", ...}}`, on a
lapsed login), not the stream of a working run, and the final answer would come from it. Until
then forge keeps agy's printed output, which is both its log and its answer.

**`--print` must use the attached `=` form.** It is a Go flag with an optional value, so
written detached it consumes whatever token follows as its prompt. `agy --print
--print-timeout 120s --model X "real prompt"` fails with *"--print took --print-timeout as
its prompt, so the intended prompt was left as an argument and ignored"*. Forge puts
`--print=...` last so nothing can be captured after it.

**`--add-dir <repo>` is mandatory.** Antigravity is workspace-scoped, not cwd-scoped.
Without it the agent searches the wrong tree and the run dies on *"Find command timed out.
Use a more targeted search directory or pattern.: context deadline exceeded"* — which reads
like a performance problem and is actually a missing workspace.

**It cannot run shell commands without yolo.** Measured: `--mode accept-edits` and
`--sandbox` both deny every command, and the denial is *fatal* — the run aborts with
`permission check failed for command ... user denied permission`, leaving an empty diff
after consuming the quota. Only `--dangerously-skip-permissions` allows execution. Because
the standard dwarf prompt asks the model to run the project's tests, forge appends an
explicit "do not attempt commands" note to the prompt whenever antigravity runs without
yolo. This is the one harness where the non-yolo dwarf genuinely cannot verify its own work.

**Effort is validated, and varies per model** — unlike codex, which accepts anything:

| Model | Accepts |
|-------|---------|
| `gemini-3.7-flash`, `-3.6-flash`, `-3.5-flash` | `low`, `medium`, `high` |
| `gemini-3.1-pro` | `low`, `high` — **no medium** |
| `gpt-oss-120b` | `medium` only |
| `claude-sonnet-4-6`, `claude-opus-4-6-thinking` (aliases `sonnet-4.6`, `opus-4.6`) | none; passing `--effort` errors |

Two traps here. `agy models` lists effort-suffixed ids (`gemini-3.7-flash-low`), but a
suffixed id **conflicts** with `--effort`: *"--model gemini-3.7-flash-low conflicts with
--effort=high"*. Forge therefore registers the unsuffixed ids and sets effort via the flag,
which is what makes `gemini:high` mean the same thing here as on every other harness. And
`gemini-3.1-pro` has a hole in the middle rather than a low ceiling, which is why the
registry's effort column supports explicit sets and not just a `<=ceiling`.

QA runs under `--mode plan`, antigravity's read-only mode.

**Installing forge *into* antigravity works differently from the others.** agy ignores a
loose skill directory under `~/.gemini/skills` — it cannot see skills placed there at all,
including ones that were already sitting in that folder. Skills are only loaded as part of
a plugin: a directory containing `plugin.json` **at its root** (not in `.claude-plugin/`,
which is why `agy plugin validate` rejects a Claude plugin directly) plus a `skills/`
subdirectory. `forge-install.sh` generates that wrapper at `~/.gemini/forge-plugin` and runs
`agy plugin install`.

The catch: `agy plugin install` **copies** the files into `~/.gemini/config/plugins/forge/`
rather than referencing them. Every other harness tracks this directory live through a
symlink or a shim, so editing `SKILL.md` updates them all at once — antigravity is the
exception and keeps running whatever it copied. Re-run `forge-install.sh` after changing
the skill, or agy will silently run a stale version.

`--print-timeout` defaults to 5m in agy, which is short for real implementation work; forge
passes 30m and exposes `--agy-timeout` to change it.

## grok

```
grok --model <model> --prompt-file <prompt> --output-format streaming-messages-json \
  --reasoning-effort <effort> --background-wait-timeout <limit> \
  (--permission-mode acceptEdits --allow Bash (--allow Edit | --deny Edit --deny Write) | --always-approve)
```

The xAI Grok Build CLI, signed in with `grok login` (or `XAI_API_KEY`); `grok models` lists
what the account can use and each model's efforts live in `~/.grok/models_cache.json`. The
`grok` alias runs `grok-4.7` here. Grok 4.6 through GitHub Copilot on opencode is a different
model, so it has its own alias, `grok-4.6` (an alias is one model on every harness).

- **A headless run cannot ask, so it refuses and exits 0.** In the default mode an edit that
  needs approval is skipped with `permission required: Edit calc.py was not run` on stderr:
  the same silent empty diff claude gives. The dwarf therefore runs in `acceptEdits` with
  `--allow Bash` (shell for tests) and `--allow Edit`: in 1.0.122 and 2.0.31 `acceptEdits` alone still asks
  for an edit inside the repository. A reviewer gets `--deny Edit --deny Write` instead;
  deny beats the mode and every allow, and Bash can still write files, as with claude.
- **Output is the claude stream.** `streaming-messages-json` ends in a `result` event with
  `result`, `is_error` and the three disjoint token buckets, so `forge-runtime.py` reads the
  final message, the tokens and an `is_error` failure exactly as it does for claude. An error
  subtype can leave `result` empty and put the reason in `errors[]`, which is read instead.
- **A tool call that still needs approval cancels the whole session.** `--allow Bash` does not
  cover every command. Seen in a real run: a `mkdir -p /tmp/… && cp …` into a directory outside
  the worktree, and a multi-line `cd …/ui && \` command. Each printed `permission required: …
  was not run`, and the session then ended with an `error_during_execution` result (`stop_reason`
  `cancelled`), still exiting 0.
  - **What forge records:** class `cancelled` in `<role>.infra`, with the refused command, and
    a note in the run output.
  - **It is not an infrastructure stop when there is work to judge:** the dwarf's diff so far
    still goes to review, and a reviewer cut off before its verdict is UNKNOWN, which re-runs
    only the review. A dwarf cancelled before it changed anything is an infrastructure stop
    (status `INFRA`, no attempt spent), not a failed attempt with an empty diff.
  - **Also seen:** a multi-line scratch script starting `tmp=$(mktemp -d)`.
  - **Untested:** whether `--permission-mode dontAsk` (deny without cancelling) together with
    explicit Edit/Write/Bash allows would avoid the cancel. Nothing changes until that is
    proven live.
- **Background work waits as long as forge's limit allows.** After its last turn a headless run
  waits for the background jobs it started (a test suite run in the background, say) and wakes
  the model with each result. By default it waits only 600 s, then stops the work and exits 1:
  a real dwarf whose full suite ran longer ended as an error. forge passes the role's own limit
  as `--background-wait-timeout`, or a day when the limit is off (`--timeout 0`; grok refuses
  0). grok counts from the last turn and forge from the start, so forge's watchdog always fires
  first and the run ends as a timeout. The flag is missing from `grok --help`; preflight checks
  it with `grok --background-wait-timeout 1 --help` instead, because grok rejects an unknown flag
  that comes before `--help` (exit 2).
- The prompt goes by `--prompt-file`, never argv, and stdin is `/dev/null`.

Verified live on 2026-10-19 with a `FORGE_OK` dispatch: exit 0, `permissionMode` acceptEdits,
the answer extracted from the `result` line, tokens recorded, nothing left running. The same
day, grok-4.7 dwarfs implemented and passed review on real tasks (the forge-ui integration run).
A grok reviewer has not been proven live yet.

Probed again on 2027-01-01 with Grok Build 2.0.31, which x.ai's installer gives since Cursor became Grok Build, and with
npm's 1.0.122, against a stand-in API: every flag above is still taken, and a dwarf and a reviewer ran to the end.
2.0.31 gives the model other tools (`StrReplace`, `Write`, `Delete`, `Shell`), and the same rules hold them.

## Pi

```
pi --mode json --no-session --model <model> --thinking <effort> [--exclude-tools edit,write]
```
with the prompt on **stdin**. The [Pi coding agent](https://pi.dev), npm package `@earendil-works/pi-coding-agent`.

- **It has no permissions and no sandbox.** pi asks nobody: every role that has its shell can do what your user
  account can, and `--yolo-dwarf` and `--yolo-qa` change little (a reviewer gets the edit tools back). A reviewer
  goes without `edit` and `write`, and keeps `bash` for the tests, which can still write files.
- **A model has a provider.** pi reaches one model through many, so the registry's rows name the model alone
  (`claude-opus-5-6`) and pi takes the provider it is signed in to. Signed in to several that have the model, it
  stops before any call and says the name is ambiguous. Then name one,
  `anthropic/claude-opus-5-6:high:pi`, or add a row of your own with the provider in the model column.
  `pi --list-models` shows them.
- **A name it lacks can run another model.** pi matches names loosely. `forge-stream.py` compares the model that
  answers with the one asked for, and ends the run when they differ.
- **It exits 0 when the provider refused.** The refusal is only in the last message (`stopReason` `error`), so
  `forge-stream.py` turns it into exit 1, and `classify` reads the reason there.
- **Its stream repeats itself.** Every token and every line a command prints comes with all that came before it: a
  command of 2,000 lines made a log of 6 MB. `scripts/forge-stream.py` runs pi, writes what is new to the
  log and drops the rest.
- **A repository's `.pi` folder counts only where you trust the project in pi** (`/trust` there). forge does not
  change that, and the skill catalogue says which skills wait for it.

Probed with pi 1.12.0 through `forge-dispatch.sh`, against a stand-in for a provider's API, 2026-12-31: a dwarf
that edits and runs commands, a reviewer without edit tools, a refused sign-in, an empty answer, an answer cut at the
output limit, a timeout. **Not proven yet with a real model.**

## Kimi Code

```
[KIMI_MODEL_THINKING_EFFORT=<effort>] KIMI_DISABLE_CRON=1 kimi --model <model> --output-format stream-json \
  --add-dir <run-dir> [--add-dir <other-repo>]… [--agent-file scripts/forge-kimi-review.md] -p --stdin
```
with the prompt on **stdin**. Moonshot's [Kimi Code](https://github.com/MoonshotAI/kimi-code) CLI, npm package
`@moonshot-ai/kimi-code`, signed in with `kimi login`; the binary is `kimi`.

- **With `-p` it never asks.** Edits and commands run by themselves, and `--yolo` and `--auto` are refused beside
  `-p`. There is no sandbox either. So a reviewer is an agent of its own, `scripts/forge-kimi-review.md`, without the
  edit tools. Its shell can still write files. `--yolo-qa` leaves that agent out.
- **The effort has no flag.** It goes by `KIMI_MODEL_THINKING_EFFORT`, which `<role>.cmd` shows before the command.
- **A reminder keeps it open.** A session can set itself a timer, and a headless run then stays up until it is due.
  `KIMI_DISABLE_CRON=1` takes that tool away.
- **What its commands print goes to stderr, raw.** A line there can look like an event of the stream, so
  `scripts/forge-stream.py` runs kimi and keeps stderr out of the log, but for the error a run ended with
  (`{"role":"meta","type":"forge.error"}`).
- **The stream says nothing of tokens.** `forge-stream.py` reads them from the session that kimi keeps in
  `~/.kimi-code/sessions` and adds them as `{"role":"meta","type":"forge.usage"}`.
- **A failed edit looks like one that worked.** The stream has a tool's words but no error flag, so forge-ui cannot
  mark it. A command's exit code is in its words and does show.
- **Kimi K3 is `k3` here**, under the name of the plan kimi is signed in to (`kimi-code/k3`). The alias `kimi`
  runs it here when no harness is named; `kimi:high:opencode` and `kimi:high:pi` run it there.

Probed with kimi 2.12.0 the same way as pi, 2026-12-31. **Not proven yet with a real model.**

## Copilot CLI

```
COPILOT_AUTO_UPDATE=false copilot --model <model> --output-format json --no-ask-user \
  --usage-output-file <run-dir>/.<role>-usage.json --reasoning-effort <effort> [--add-dir <other-repo>]… \
  --allow-all-tools --allow-all-paths [--excluded-tools=create,edit,apply_patch]
```
with the prompt on **stdin**. GitHub's [Copilot CLI](https://github.com/github/copilot-cli), npm package `@github/copilot`,
signed in with `copilot login`; the binary is `copilot`. It runs OpenAI's, Anthropic's and xAI's models on a Copilot plan.

- **It has no sandbox here.** What would ask is refused in a headless run, and so is every command that names a path
  outside the repository: `/usr/bin/env python3` was. So forge allows all tools and all paths, and a role with its
  shell can do what your user account can. `--yolo` gives `--allow-all`, which adds the addresses of the web.
  A reviewer goes without the edit tools and keeps its shell, which can still write files.
- **Its event stream is large and its own.** `scripts/forge-stream.py` runs copilot and writes the log in Claude's
  message shape, without the pieces of each message and the events of subagents.
- **Tokens come from a file**, `--usage-output-file`, which `forge-stream.py` reads and deletes.
- **Model ids have a dot** where the vendor's have a dash: `claude-opus-5.6`. Which models you get depends on your plan.
- **It cannot load an agent's skills alone.** Its own stay beside them, so an isolated agent is refused, or runs
  additive with `fallback: additive`.

## Qwen Code

```
QWEN_CODE_SYSTEM_SETTINGS_PATH=<run-dir>/.<role>-qwen.json QWEN_CODE_DISABLE_CRON=1 qwen --model <model> \
  --output-format stream-json --add-dir <run-dir> [--add-dir <other-repo>]… --approval-mode yolo \
  [--exclude-tools edit,write_file,notebook_edit]
```
with the prompt on **stdin**. Alibaba's [Qwen Code](https://github.com/QwenLM/qwen-code), npm package
`@qwen-code/qwen-code`, signed in with `/auth` in a session of its own; the binary is `qwen`.

- **The effort has no flag.** It goes by a file of settings that `scripts/forge-qwen-settings.py` writes just before
  the start, readable by you alone, and that is deleted when the run ends. It has this computer's own system settings
  in it, for the variable takes their place. Your settings in `~/.qwen` count as always. It also turns qwen's memory
  off for the run.
- **It runs without asking and without a sandbox** (`--approval-mode yolo`), with `--yolo` or without. A reviewer
  goes without the edit tools and keeps its shell, which can still write files. `--yolo-qa` gives them back.
- **It can answer with another model.** `forge-stream.py` ends the run when the model that answers is not the one asked for.
- **A provider that cannot be reached takes over a minute to fail**: qwen tries again about 75 s long.
- **Its log has no times**, so forge-ui reads them from `<role>.clock`.
- **The alias `qwen` runs here** when no harness is named; `qwen:high:opencode` runs it there.

## Mistral Vibe

```
VIBE_ENABLE_AUTO_UPDATE=false VIBE_HEADLESS_KEEP_PROCESSES=false vibe --model <model> --output streaming \
  --output-dir <run-dir>/.<role>-vibe --add-dir <run-dir> [--add-dir <other-repo>]… --thinking <effort> \
  --auto-approve --trust [--disabled-tools edit --disabled-tools write_file] --prompt-file <prompt>
```
[Mistral Vibe](https://github.com/mistralai/mistral-vibe), PyPI package `mistral-vibe`, set up with `vibe --setup`;
the binary is `vibe`.

- **It runs without asking and without a sandbox** (`--auto-approve`), with `--yolo` or without. A reviewer goes
  without the edit tools and keeps its shell, which can still write files. `--yolo-qa` gives them back.
- **`--trust` is for the run alone.** In a folder that it does not trust, vibe reads neither `AGENTS.md` nor the
  repository's skills.
- **A model is named as vibe's settings name it.** `mistral-large-4-0` is built in and is the alias `mistral`; one that you
  added to `~/.vibe/config.toml` goes by its name there: `<name>:high:vibe`.
- **Programs left running would hold the run open**, so forge has vibe end them with it
  (`VIBE_HEADLESS_KEEP_PROCESSES=false`).
- **Tokens come from a file** in `--output-dir`, which `forge-stream.py` reads and deletes.
- **Its shell does not say which session it is.** A run started from vibe says that it was vibe, and the app cannot
  go on with that session.

Copilot CLI 1.0.129, Qwen Code 0.35.1 and Mistral Vibe 3.2.10 were probed through `forge-dispatch.sh`, against a
stand-in for a provider's API, 2027-01-01: a dwarf that edits and runs commands, a reviewer without edit tools, an
agent that only reads, a tools server, a refused sign-in, no connection. **None is proven yet with a real model.**

## Fast service tier

`forge-dispatch.sh <role> <spec> … --service-tier fast` asks for a faster service tier of the same model on this invocation, and `doctor --spec <spec> [--role <role>] --service-tier fast` resolves and preflights exactly as that dispatch would, so a refusal comes before any model call. `fast` is the only value; anything else is a usage error (exit 2). Specs never grow a `+fast` suffix, and forge never writes the user's global harness config. `<role>.resolved` gains `service_tier=fast` only when the option was given. Without the option the command line, the resolved block and the exit are unchanged.

| Harness | Added to the command | Notes |
|---|---|---|
| codex | `-c service_tier=fast`, beside the effort | Fresh, resume and native-review commands alike. The CLI records the tier as `priority`. |
| claude | `--fast-mode on` | A hidden flag: `claude --help` does not list it. Preflight exempts it the same way it exempts grok's hidden `--background-wait-timeout`, and no other way. |
| openclaude, opencode, antigravity, grok, pi, kimi, copilot, qwen, vibe | — | Refused, exit 3, before anything runs: `forge: <harness> has no per-invocation fast tier (#68); drop the fast tier for the <role> role or pick a codex or claude spec`. opencode's fast mode is per-model config only, and the others have none. |

Claude's fast mode is billed as extra usage. Without that extra usage the CLI does not refuse: the run stays at standard speed and exits 0. The `result` event's `usage.speed` is `fast` or `standard`, and `fast_mode_disabled_reason` (for example `extra_usage_disabled` or `sdk_opt_in_required`) says why it was not fast. Forge reports the miss with one line, `forge: claude ran at standard speed: fast mode is unavailable (extra_usage_disabled)`.

Opus 5.6, today's `opus`, has no fast mode on a Claude plan or the Claude API, and no Sonnet has one: such a run stays at standard speed too. For a fast role on claude, name `opus-5.5`.

Codex's fast tier is not available with EU data residency for GPT-6 models, and it uses plan usage or credits faster. An unsupported tier is an `item.completed` error whose message contains `is not advertised as supported for model`; the CLI then continues at the default tier and exits 0. Forge records that speed as `default` and prints one note. When the stream says nothing about the tier, the speed is unknown and no note is printed. The note never changes the exit code.

The attempt's `metrics.json` always carries `service_tier` (what `<role>.resolved` asked, else null), `speed` (what the log showed) and `speed_reason`, null when the log does not say.

## Continuing a reviewer session

`forge-dispatch.sh qa <spec> ... --continue-session <id>` continues an earlier reviewer session instead of
starting a fresh one. `<id>` is the session or thread id a dispatch left in `<run-dir>/<role>.session`
(8 to 128 characters of `[A-Za-z0-9-]`, not starting with `-`). It is accepted for the `qa` role on claude,
openclaude and codex in custom-prompt mode only, and for the `dwarf` role on claude and openclaude
(`plan --implementer-session`), and for the read-only `side` role on claude, openclaude and codex (`forge
run chat` continues its conversation); any other role or harness, `--native-review` or a malformed id is a
usage error (exit 2). Nothing in forge's runs asks for it by default.

An implementer continues with the fresh dwarf argv plus `--resume <id>`, so it keeps `acceptEdits` and its
Bash allowance. codex is reviewer-only: `exec resume` has no `-s` and no `--approve-for-me` (checked against
codex-cli 0.164.0), so its write access would rest on a config override that nothing verifies, and a
sandbox it silently lacked would end in an empty diff. Its preamble says the work has been reviewed since,
is in `<repo>` as the implementer left it and need not be re-read, and that this attempt's instructions win.

Probed 2026-10-22 (claude 2.1.307, codex 0.162.0):

| Harness | Argv | Notes |
|---|---|---|
| claude, openclaude | the fresh QA argv plus `--resume <id>` | Continues from a different working directory and keeps the same session id. Permission flags and the read-only restriction stay; the prompt is still on stdin. |
| codex | `codex exec resume <id> --json -m MODEL --skip-git-repo-check -o LAST [--effort …] -c 'sandbox_mode="read-only"' -c 'approval_policy="never"' [the temp-dir profile overrides] -` | Continues from a different working directory. `exec resume` has **no `-C/--cd` and no `-s/--sandbox`**, so the dispatch's own `cd "$REPO"` sets the directory and the sandbox is passed as a config override (the quotes are TOML). The first turn's sandbox was inherited when probed (read-only); the override makes it explicit. Under `--yolo` the bypass flag replaces the override. |

The prompt is preceded by a short fixed preamble (this continues your earlier review, the work has changed,
the working directory is now `<repo>`, re-read files, this round's instructions win). `<role>.prompt` includes
it. A `side` dispatch gets none: its caller writes the whole prompt (the chat sends only the new message). `<role>.continue` records the attempt as `requested=<id>`, then `mode=continued` or `mode=failed` with
`reason=<one line>`, and is archived with the attempt.

**Exit 9** means the session was not continued and the caller may dispatch fresh. Dispatch never retries fresh
itself, so each dispatch keeps its own honest record. It happens when:

- the harness does not advertise the flags continuing needs (`codex exec resume --help`, or `--resume` in
  claude's help) but would pass preflight for a fresh QA dispatch: `reason=unsupported`, before any model call;
  a harness that fails the fresh preflight too keeps exit 3;
- the harness ran and exited non-zero: `reason=` the log's last error line.

A timeout stays exit 7 and an infrastructure stop stays exit 8; both still write `mode=failed`. `doctor --spec`
without `--continue-session` is unchanged.

## Tools for one run

A chat can give its agent tools of its own (`forge run chat --setup`, whose `servers` are MCP programs on their
standard input and output; the dashboard app starts one for an extension's chat). They are there for that
dispatch alone: nothing is written into the harness's own configuration. Probed offline with the real CLIs
against a stand-in API, 2026-12-22, pi and kimi 2026-12-31, copilot, qwen and vibe 2027-01-01 (grok and antigravity from their docs):

| Harness | How it takes a server |
|---|---|
| claude, openclaude | `--mcp-config <stage>/mcp.json --allowedTools mcp__<name>`; an isolated agent also gets `--strict-mcp-config`, so it sees no other server. claude hides MCP tools behind its tool search unless the server says `"alwaysLoad": true` |
| codex | `-c mcp_servers.<name>.command=…`, `.args`, `.env`, and `.default_tools_approval_mode="approve"` (a headless run cannot answer an approval) |
| opencode | an `mcp.<name>` entry in `OPENCODE_CONFIG_CONTENT` |
| grok | no flag for one run: the prompt lists the tools as commands to run from the shell, each through a small program in the stage (`call-<name> <tool>`) that knows this chat's tools and no other. grok asks before a command that sets a variable or quotes its program, and a run with nobody to ask ends there |
| pi | `--extension <stage>/forge-pi.mjs`, a small extension that registers the server for this run, its tools declared like pi's own |
| kimi | no flag for one run: as grok, commands to run from the shell |
| copilot | `--additional-mcp-config @<stage>/mcp.json` |
| qwen | `--mcp-config <stage>/mcp.json`, the server marked as trusted |
| vibe | `VIBE_MCP_SERVERS`, and `VIBE_TOOLS` so that it does not ask before it calls one |
| antigravity | refused, exit 3 with the reason: no flag, and no shell without `--yolo` |

`scripts/forge_skillset.py` builds them (`SERVERS`), and `<role>.skills` records what the attempt had.

## An agent that only reads

A read-only role keeps its shell, so a reviewer can run the tests, and is told to change nothing. That will not
do for an agent whose instructions and skills somebody else wrote, such as the one of a dashboard extension:
its spec has `"commands": "read"` (`forge run chat --setup`), and what it changes, it changes through its tools
servers. `forge-dispatch.sh` refuses such a spec for an implementer and with `--yolo`. Probed offline with the
real CLIs against a stand-in API, 2026-12-23, pi and kimi 2026-12-31, copilot, qwen and vibe 2027-01-01:

| Harness | How it is held to reading | What is left |
|---|---|---|
| claude, openclaude | `--permission-mode default` and no `Bash` rule: with nobody to ask, the CLI refuses all but its own list of commands that read (`git log`, `grep`, `ls`), and a file outside the repository. `disableSkillShellExecution`, or a skill's `` !`command` `` runs as the skill loads (openclaude is not given it: there such a skill does not load, unless its command only reads). `CLAUDE_CODE_DISABLE_FILE_MENTIONS`, or `@path` anywhere in the prompt reads that file unasked, wherever it is | a skill with `allowed-tools` or `hooks` does not load |
| codex | the read-only sandbox, as every read-only role, but on macOS and Linux with a permissions profile that reads the project alone: `forge-reads-<8 hex digits>`, a new name each time, since the `.codex/config.toml` of a project you trust in codex can add to a profile whose name it knows. It reads the project, its git folder, the agent's skills, and the programs that codex and git are with their libraries (`:minimal` has the system's), and writes its temp dir. On a Mac git goes without your settings there: it ends when it may not read them. `forge_skillset.py` asks codex first, with two short commands in `codex sandbox` | no network. A codex that knows no such profiles, and codex on Windows, can read any file you can, and `<role>.skills` says so |
| opencode | `permission` in `OPENCODE_CONFIG_CONTENT`: no `bash`, `edit`, `webfetch` or `websearch`, and nothing outside the repository | no `git log`: it reads files and searches in them |
| grok | `--permission-mode dontAsk`, with rules that allow its tools' small program and deny by name what a model is likely to try. A denied command is told to the model; one that no rule names ends the answer | it can read any file you can. On Windows it is not held at all, and `<role>.skills` says so |
| pi | `--tools` with the four of its tools that read, and the servers'. An extension keeps those four to the project, the run's folder and the agent's skills | no `git log`: it reads files and searches in them |
| kimi | an agent file, `scripts/forge-kimi-read.md`, that has no tool but Read, Glob, Grep and Skill | it can read any file you can, and `<role>.skills` says so. Without a shell it cannot call a tools server, so with one it is refused, exit 3 |
| copilot | `--available-tools` with the three of its tools that read, its skills and the servers', and no `--allow-all-tools` or `--allow-all-paths`: a file outside the project, the run's folder and the agent's skills is refused | no `git log`: it reads files and searches in them |
| qwen | its default mode, without the shell, edits, subagents and the web: what would ask is refused, a file outside the project too | as copilot |
| vibe | `--enabled-tools` with the one of its tools that reads, its skills and the servers', and `VIBE_OUTSIDE_WORKDIR=deny` | no search. It is not told to trust the project, so it reads no `AGENTS.md` |
| antigravity | its plan mode, as every read-only role | |

## The sandbox you run in yourself

Codex runs your commands in a sandbox by default, Claude Code where its user turned one on. No run can start in there: its
records, its worktrees and its branches are outside of what you may write, and its agents need the network. A command of
forge's that cannot write ends at once, with one line that names the sandbox; nothing was started. Run the same command again
outside, the way your harness has for that: Codex takes `sandbox_permissions: "require_escalated"` with the command, and
`prefix_rule: ["forge"]` where the user need be asked only once; Claude Code's Bash tool takes `dangerouslyDisableSandbox: true`.
Do not go round it by moving forge's data folder (`XDG_DATA_HOME`) or a copy of the project into a place that you may write:
the run's agents still have no network, and the user finds neither the run nor its branch.

On native Windows two of the three sandboxes that Codex has do not let Git Bash start. It ends with a line such as "fatal error -
CreateFileMapping … Win32 error 5", or with the exit code -1073741502 and no word: every command of forge's has to run outside
there, those that only read too. Nothing is wrong with forge, with Git or with the project.

What only reads works inside elsewhere, `forge watch PLAN` too, and tells of a run at work as such. Where the user has allowed forge's
commands for good ([docs/safety.md](../docs/safety.md#when-your-agents-commands-run-in-a-sandbox)), give the goal in a file
(`--request <file>`): a command with a heredoc stays inside even then.

## Installing forge into a harness

Each harness discovers skills differently, and the differences are not guessable — verify
with the listed check rather than trusting file placement.

| Harness | Mechanism | Verify with |
|---------|-----------|-------------|
| claude | `~/.claude/skills/forge/` (the source) | — |
| openclaude | symlink in `~/.openclaude/skills/` | `openclaude skills list --json` |
| codex | symlink in **`~/.codex/skills/`** | `codex exec "do you have a skill named forge?"` |
| opencode | **nothing** — it scans `~/.claude/` itself | `opencode debug skill` |
| antigravity | `agy plugin install` of a wrapper | `agy --print='/forge'` |
| grok | **nothing** — it lists `~/.claude/skills` itself | `skills` in a headless `init` line |
| pi | symlink in `~/.pi/agent/skills/` | `/skill:forge` in a pi session |
| kimi | symlink in `~/.kimi-code/skills/` | `/skill:forge` in a kimi session |
| copilot | symlink in `~/.copilot/skills/` | `/skills` in a copilot session |
| qwen | symlink in `~/.qwen/skills/` | `/skills` in a qwen session |
| vibe | symlink in `~/.vibe/skills/` | `/forge` in a vibe session |

Three traps here:

- **Codex reads `~/.codex/skills`, not `~/.codex/prompts`.** A file in `prompts/` gives you
  a slash command that expands as text; it does not register a skill.
- **opencode needs no install.** It scans `~/.claude/` and `~/.agents/` for skills unless
  `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS=1` is set, so it finds this directory on its own.
  Adding a `~/.config/opencode/command/forge.md` on top produces a duplicate entry.
- **Antigravity ignores `~/.gemini/skills` entirely** — it cannot see skills placed there,
  including any already in that folder. Skills load only inside a plugin: a directory with
  `plugin.json` **at its root** (not in `.claude-plugin/`, which is why `agy plugin validate`
  rejects a Claude plugin as-is) plus a `skills/` subdirectory. `forge-install.sh` generates
  that wrapper at `~/.gemini/forge-plugin`.

And one ongoing caveat: `agy plugin install` **copies** into `~/.gemini/config/plugins/forge/`
rather than referencing the source. The others track this directory live, so an edit to
`SKILL.md` reaches them immediately — antigravity keeps running whatever it copied. Re-run
`forge-install.sh` after any change, or agy silently runs a stale version.

### Frontmatter must be strict YAML

Codex parses skill frontmatter strictly and **refuses to load the skill** on any error,
logging `failed to load skill ...: invalid YAML` and then behaving as if it does not exist.
Claude Code and OpenClaude are lenient and load the same file fine, so a frontmatter bug can
sit unnoticed in most harnesses and break one. pi, Kimi Code and Copilot CLI skip such a file too.

The one that bit this skill: a value that *starts* with a quoted scalar and then continues
unquoted is invalid YAML —

```yaml
argument-hint: "<goal>" --dwarf <alias>      # invalid: text after the closing quote
argument-hint: '"<goal>" --dwarf <alias>'    # valid: whole value quoted
```

Note codex reports line numbers relative to the frontmatter body, i.e. excluding the opening
`---`, so its "line 3" is the file's line 4.

## Adding a harness

1. Add rows to `registry.tsv` mapping aliases to that harness's model ids.
2. Add its effort ladder to `ladder_for()` in `scripts/forge-dispatch.sh`, or leave it
   empty for verbatim forwarding.
3. Add a `case` branch building its argv, covering: non-interactive flag, model, effort,
   working directory, the other repositories it is to read (`D_ALSO`) where it keeps to that directory,
   the non-yolo containment for each role, the yolo bypass, and how the prompt is delivered.
4. Add it to `known_harness()` and to `doctor()`.
5. Teach `forge_runtime.py` its log (the final message, tokens, errors), `ui/forge_ui/transcripts.py` its
   events, `forge_skills.py` and `forge_skillset.py` its skills, `forge-models.py` its list of models,
   `forge_origin.py` how a command in its shell knows its session, `ui/forge_ui/origins.py` to read that
   session, and `dash/internal/harness/catalogue.json` its facts.
6. Prove it end to end before trusting it — a dwarf that really edits a scratch repo and a
   QA that really finds a planted bug. Every trap documented above was found this way and
   none of them were visible from `--help`.
