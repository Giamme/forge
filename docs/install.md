# Install and update

[← README](../README.md) · [All docs](README.md)

Install forge from npm or a git checkout, check which agent CLIs it can reach, keep every harness installation current, and
take forge off again.

## Requirements

forge runs on macOS, Linux, and Windows. It needs bash, git and Python 3.9 or later, plus the
agent CLIs you route models through; the doctor below shows which ones it finds. Installing from
npm brings none of these with it.

With pyenv, asdf or mise a project can pin a Python that your computer does not have. forge then
uses the one you have everywhere else, or the next `python3` on `PATH`, through a small wrapper in
`~/.local/state/forge/bin`. Projects whose Python you have keep theirs for their checks.

### Windows

On Windows, forge runs natively through Git Bash (`bin/forge.js` for npm, `forge.cmd` for CMD or
PowerShell) and standard Windows Python 3.9+ (no WSL or MSYS2 Python install is required).
This is native mode, the default. MSYS2 mode, opt-in, runs forge inside MSYS2 instead:
see [Windows: MSYS2 mode](#windows-msys2-mode).

- **Prerequisites:** [Git for Windows](https://gitforwindows.org/) (provides `git` and Git Bash), for everybody or for your
  own account only, on any drive, and native Python 3.9 or later on `PATH` (or discoverable via `py -3`), such as
  [python.org](https://www.python.org/downloads/windows/)'s: with its install manager, which the Microsoft Store has too, a first
  `py install default` fetches one; or with an installer.
- **Rights:** forge needs neither an administrator nor Developer Mode.
- **PowerShell:** as Windows comes it runs no scripts, and the `forge` that npm puts there is one: "forge.ps1 cannot be loaded
  because running scripts is disabled on this system". Type `forge.cmd` instead, or allow them for your own account once, with
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. CMD and Git Bash run `forge` as it is.
- **`FORGE_BASH`:** If Git Bash lives in a non-standard location, set `FORGE_BASH` to the full
  path of your `bash.exe`; forge ignores Windows `System32\bash.exe` / `WindowsApps` WSL stubs.
- **`python3` shim:** When `python3` resolves to an alias in `WindowsApps`, forge writes a
  per-user wrapper in `%LOCALAPPDATA%\forge\bin` (`python3` and `python3.cmd`) pointing at your
  installed `python` or `py -3`.
- **UTF-8 mode:** Windows Python otherwise reads and writes in the ANSI code page, so forge sets
  `PYTHONUTF8=1` for itself and for what it starts (harness CLIs, setup and verify commands). A
  `PYTHONUTF8` you set yourself is kept.
- **Known platform differences:**
  - Skill links under `.claude`, `.codex`, and `.openclaude` use NTFS directory junctions
    (`mklink /J`), which do not require Administrator privileges or Developer Mode; Antigravity still
    receives a copied directory, so re-run `forge install` / `forge update` after pulling changes.
  - Process-tree termination (timeouts, Stop, Ctrl-C, orphan reaping) uses Win32 Job Objects and
    `TerminateProcess` because Windows lacks POSIX `SIGTERM`/`os.killpg`, so background helpers are
    ended forcefully rather than via a graceful shutdown signal. Each model, check and set-up command
    gets a job of its own, which it joins before it starts anything, so whatever comes of it ends with
    it. forge ends nothing by its process number alone: Windows gives the number of an ended process
    to a new one within seconds. Killing the scheduler abruptly ends its tasks with its Job Object. On
    macOS and Linux each task's dispatch sees that the scheduler is gone, and ends its model and itself.
  - `O_NOFOLLOW` / `O_DIRECTORY` symlink checks fall back to `os.lstat` (reparse-point) checks
    before open, which is best-effort rather than kernel-atomic, and POSIX `chmod` permission bits
    are not enforced natively on Windows.

## From npm

```bash
npm install -g @giamme/forge
forge install
```

`forge install` links the installed package into each harness, as the installer does for a
checkout below. It is a step of its own rather than an npm install script, so it works where
scripts are turned off (`--ignore-scripts`). To update:

```bash
npm install -g @giamme/forge@latest
forge install
```

With [the app](dashboard.md#updates) you need no terminal for that: it tells you when a newer forge is
out, and **Update…** in Settings, About brings forge and the app together. You can update in a terminal
while the app is open, on Windows too: it notices, and offers to start again. The first update, from
0.24 or older, is made in a terminal, as those have no app.

The links point into npm's global package directory, so they keep working across updates;
`forge install` refreshes antigravity's copied plugin. Under nvm, that directory belongs to
one Node version: after switching Node, install forge on the new one and run `forge install`
again.

> **Foundry users:** Foundry's `forge` has the same name, and whichever directory comes first
> on your `PATH` wins; npm's global bin usually comes first. Runs start from your harness
> (`/forge`), so this command is only for `forge install` and the optional tools. If you keep
> Foundry's `forge` first, run ours as `"$(npm root -g)/@giamme/forge/forge"`.

## From a git checkout

```bash
git clone https://github.com/Giamme/forge.git ~/.claude/skills/forge
bash ~/.claude/skills/forge/scripts/forge-install.sh
```

Clone anywhere you like — the installer works out its own location and links from there.
`~/.claude/skills/forge` is just the tidiest home: claude reads that path directly, and
opencode and grok scan it on their own.

On a terminal, the installer ends with `forge setup`: one short pass over what a first run needs
(the models that build and review, review preferences, brief and summaries, forge-ui, project
memory, decision models, storage, the update check and Ripwire), saved as defaults so the first
`/forge` run asks none of it. Once it is done the installer skips it, and `forge update`
never runs it. Without a terminal the installer prints the command instead.

```bash
forge setup                  # change the answers; Enter keeps each one
forge setup show             # every answer, where it lives, and the command that changes it
forge setup --defaults       # the recommended answers, no prompts
forge setup export > s.json  # the same answers for another machine: forge setup --from s.json
```

Setup never calls a model and sends nothing anywhere unless an answer says it will. Declining an
add-on, or one failing to install, never fails the install. See [setup](../references/setup.md)
for every answer.

Setup ends by offering to catalogue the agent skills on this machine (`forge skills scan`): which
skills each harness loads and under what name. A later `forge install` offers it again when there is
no catalogue yet or it is more than a week old; it is never asked under CI or without a terminal.
The catalogue is what [skills and agents](skills-and-agents.md) build on: the marketplace, named
agents and a task's own skills.

forge needs no runtime beyond the harness CLIs. Fractal, the optional backend earlier versions
could install, was removed in forge 0.23: splitting a task into subtasks is part of forge
itself ([Splitting a task into subtasks](decomposed-runs.md#splitting-a-task-into-subtasks)).
`forge du` shows what an old Fractal runtime left on disk.

## Windows: MSYS2 mode

On Windows forge has two modes. Native mode, the default, runs it in Git Bash with Windows' own
Python. MSYS2 mode runs it inside [MSYS2](https://www.msys2.org/) instead, where bash, git,
python3 and ps agree on process IDs, process groups, signals, `flock` and symlinks as they do on
Linux. MSYS2 mode is opt-in:

- Set `FORGE_WIN_MODE=msys2` where forge starts, and start forge from Git Bash as usual: each
  entry script re-runs itself inside MSYS2, and the agent CLIs still get the `PATH` they had in
  Git Bash. For Claude Code, put the variable under `"env"` in `~/.claude/settings.json`; for a
  terminal, in your shell profile.
- Or start forge from an MSYS2 shell. There it always runs in MSYS2 mode.

`FORGE_WIN_MODE` is `native` (the default) or `msys2`; any other value stops forge with an error.

To set MSYS2 mode up:

1. Install MSYS2 in `C:\msys64`, or set `FORGE_MSYS2_ROOT` to where it is. In an MSYS2 shell:

   ```bash
   pacman -Syu
   pacman -S python git procps-ng diffutils
   ```

2. Use Git 2.48 or newer, both MSYS2's and the Git for Windows the agent CLIs use. forge's
   worktrees link back to your repository with relative paths, which marks the repository as
   needing Git 2.48 (`extensions.relativeWorktrees` in its config): older Git, and libgit2- or
   JGit-based tools such as some IDEs, then refuse to open it. forge checks both versions and
   stops with a message when one is older.
3. Keep a native Windows Python on the Git Bash `PATH` (`python3`, `python` or `py`): the
   hand-over to MSYS2 goes through it, because two MSYS runtimes cannot pass their environment
   to each other directly.
4. Turn on Developer Mode in Windows settings, so MSYS2 can create real symlinks.
5. Clone forge where Claude Code reads skills:

   ```bash
   git clone https://github.com/Giamme/forge.git ~/.claude/skills/forge
   ```

   MSYS2 mode has only been tried from a git checkout: neither the npm package nor
   `scripts/forge-install.sh` (links into the other harnesses) has been tried
   in it.

What differs in MSYS2 mode:

- File modes are not enforced: MSYS2 mounts Windows drives with `noacl`, so files forge writes
  as 0600 (provider keys, settings) are as private as your user profile, no more.
- A script task's `tasks/<id>/run` counts as executable when it starts with `#!`.
- `forge watch` raises no desktop notification, and Ripwire has no Windows build.
- `stop` recognises a harness by its start time, which Cygwin gives to the second for the first
  24 hours and only to the day after that: past a day, a harness is recognised by the day it
  started.

If MSYS2 programs fail at random to start (`0xC0000142`, or `fork: Resource temporarily
unavailable`), look at Windows' Exploit protection. Cygwin's `fork` rebuilds the parent's memory
layout in the child, and forced ASLR gets in its way. First exempt MSYS2's own programs: in
Windows Security, App & browser control, Exploit protection, Program settings, add the programs
in `C:\msys64\usr\bin` and turn off "Force randomization for images (Mandatory ASLR)" and
"Randomize memory allocations (Bottom-up ASLR)" for them. Change those settings system-wide only
as a last resort: that weakens every program on the machine.

## Check what forge can reach

`<forge>` is your checkout, or `"$(npm root -g)/@giamme/forge"` for an npm install:

```bash
bash <forge>/scripts/forge-dispatch.sh doctor
```

```
HARNESS      STATUS     DETAIL
codex        found      /Users/you/.nvm/versions/node/v24.18.0/bin/codex
claude       found      /Users/you/.local/bin/claude
openclaude   found      /Users/you/.nvm/versions/node/v24.18.0/bin/openclaude
opencode     found      /Users/you/.opencode/bin/opencode
antigravity  MISSING    agy not on PATH
grok         found      /Users/you/.grok/bin/grok
pi           found      /Users/you/.pi/agent/bin/pi
kimi         MISSING    kimi not on PATH
copilot      found      /Users/you/.local/bin/copilot
qwen         MISSING    qwen not on PATH
vibe         MISSING    vibe not on PATH
```

A `MISSING` harness is fine — forge only needs the ones you actually route models through.

`forge doctor` runs the same check and ends with the skills part: the catalogue's age, skills no
harness loads, broken links, a harness that still runs another forge, name clashes, and which
harnesses can run additive and isolated agents ([skills and agents](skills-and-agents.md#forge-doctor)).

**Binary presence is not reachability.** A harness can be installed and still fail on auth or
billing (opencode in particular fails this way), and that failure only surfaces mid-dispatch.
To prove a pairing end to end before spending a real run:

```bash
bash <forge>/scripts/forge-dispatch.sh dwarf <spec> --prompt-file /dev/stdin --repo <scratch dir> \
    <<< 'Reply with exactly: FORGE_OK'
```

## What the installer does per harness

Each CLI discovers skills differently, and the differences are not guessable — so verify
with the listed check rather than trusting file placement.

| Harness | Mechanism | Verify with |
|---|---|---|
| claude | `~/.claude/skills/forge/` | `/forge` appears in the skill list |
| openclaude | symlink into `~/.openclaude/skills/` | `openclaude skills list --json` |
| codex | symlink into **`~/.codex/skills/`** | `codex exec "do you have a skill named forge?"` |
| opencode | **nothing** — it scans `~/.claude/` itself | `opencode debug skill` |
| antigravity | `agy plugin install` of a generated wrapper | `agy --print='/forge'` |
| grok | **nothing** — it lists `~/.claude/skills` itself | `skills` in a headless `init` line |
| pi | symlink into `~/.pi/agent/skills/` | `/skill:forge` in a pi session |
| kimi | symlink into `~/.kimi-code/skills/` | `/skill:forge` in a kimi session |
| copilot | symlink into `~/.copilot/skills/` | `/skills` in a copilot session |
| qwen | symlink into `~/.qwen/skills/` | `/skills` in a qwen session |
| vibe | symlink into `~/.vibe/skills/` | `/forge` in a vibe session |

A harness that is installed but has never made its skills folder (a fresh claude, openclaude,
codex, pi, kimi, copilot, qwen or vibe) gets the folder made, then
the link; a harness that is not installed is skipped.

> **The one ongoing caveat:** `agy plugin install` *copies* the files instead of referencing
> them. The others track the source directory live, so an edit reaches them instantly —
> antigravity keeps running whatever it copied. **Re-run `forge-install.sh` after any edit**,
> or agy silently runs a stale version.

`forge-install.sh --dry-run` prints what it would do and touches nothing. It never clobbers
a real directory that isn't a symlink.

### What invoking the skill pre-approves

`SKILL.md`'s `allowed-tools` lists what Claude Code may run without asking during the turn that
invokes `/forge`: `Read`, and shell commands that start with forge's own entry points (`forge …`,
`bash <skill dir>/scripts/…`, `python3 <skill dir>/scripts/…`, `<skill dir>/forge …`). Any other
command, and `Edit` / `Write`, follow your normal permission settings. The field grants, it does not
restrict: it never takes a tool away. The grant ends at your next message, so the `run` you approve
after seeing the task table is asked for as usual.

openclaude, built from Claude Code, is expected to read the field the same way. Codex, opencode,
antigravity, grok, pi, kimi, copilot, qwen and vibe are not known to read it, so there each command follows that harness's own approval
settings. This has not been checked against every CLI's current version.

## Updating all harness installations

Run the updater from your Forge checkout (or through one of its skill symlinks):

```bash
./forge update            # same as: bash ~/.claude/skills/forge/scripts/forge-update.sh
./forge version           # VERSION, checkout commit, tracked upstream, last known release
./forge version --check   # ask the upstream for its newest release now
```

It fetches the current branch's configured upstream, fast-forwards the checkout, and
runs Forge's installer to refresh Claude, OpenClaude and Codex links, OpenCode discovery,
and Antigravity's copied plugin. Harnesses that are not present are skipped. Restart
active harness sessions afterward to load the updated skill.

```bash
# Preview without fetching or changing files:
bash <forge-checkout>/scripts/forge-update.sh --dry-run

# Refresh harness installations after local edits, without fetching:
bash <forge-checkout>/scripts/forge-update.sh --local

# Point a copied installation's updater at the original checkout:
bash <path>/scripts/forge-update.sh --source <forge-checkout>
```

When a solo run, `plan` or `run` finishes, forge checks the checkout's upstream for a newer
release tag at most once a day (`git ls-remote`, 5-second timeout, cached in
`${XDG_STATE_HOME:-~/.local/state}/forge/update-check.json`) and, if there is one, prints a
single line on stderr: `forge 0.8 is available (you have 0.7.1): forge update`. The check is
silent offline, in a copied installation without Git, in CI (`CI` set) and with
`FORGE_UPDATE_CHECK=off`, and it never changes a run's outcome or exit code.

An npm installation has no Git upstream, so there the same daily check asks the npm registry
for the package's `latest` (`npm_config_registry` when you set one, as npm does), and the line
names npm's command instead: `forge 0.9.0 is available (you have 0.8): npm install -g
@giamme/forge@latest && forge install` (on Windows `npm.cmd install -g @giamme/forge@latest, then
forge.cmd install`, which its own PowerShell takes too). `forge version` shows the same command.

The first `forge install` after an update, and `forge update` itself, end with a line that says where
the notes of the new version are.

The default update requires a clean Git checkout and a branch with an upstream. Local
changes, detached HEAD, fetch failures and diverged branches stop the update without
resetting or stashing your work. `--local` deliberately allows current local edits.
Real skill directories are preserved; a conflicting directory or plugin installation
failure produces a nonzero exit and an explanation. After fixing an installation
failure, use `--local` to retry from the updated source. Updating Forge does not prompt
for optional Ripwire installation.

An npm installation is not a Git checkout, so the updater stops there and prints the npm
command [above](#from-npm) instead. `--local` still refreshes its harness installations.

## Taking forge off again

```bash
forge uninstall                   # says what goes and what stays, and asks; --dry-run only says it
npm uninstall -g @giamme/forge    # or delete the git checkout
```

npm runs nothing of a package's own when it takes it away, so `forge uninstall` comes first. What goes is
what you can have again: the links that `forge install` made for your agents, and [the app](dashboard.md) with
its icon, its window's browser data and what its extensions downloaded. It closes the app and its window
before. It does nothing while a run is at work, and nothing when the app has terminals open and you don't let
it close them.

What was made stays, in case you come back. It is in three folders, the same on every system:

| Folder | What is in it |
|---|---|
| `~/.local/share/forge` | the [dataset](dataset.md), forge's record of every run, and the runs you gave no folder of your own |
| `~/.config/forge` | your settings, profiles and gates, the extensions you added, and the list of your runs |
| `~/.local/state/forge` | what the app, its extensions and forge-ui keep between two starts, the findings you dismissed, and logs |

`XDG_DATA_HOME`, `XDG_CONFIG_HOME` and `XDG_STATE_HOME` move them. `forge uninstall --all` deletes them too,
after it has said how large each one is.

forge never touches your projects for this. In a project, `.forge/` holds its memory, its check and its settings
for forge; a run that did not finish has its worktrees in `.forge-worktrees/` beside the project, and its work
on branches that begin with `forge/`. The command names the projects that have something of the kind, and the
folders where you keep runs of your own.

## `scripts/forge-install.sh`

```
forge-install.sh [--dry-run]
```

Links this directory into every installed harness. Skips harnesses that aren't present,
skips a destination that exists and isn't a symlink (it will never clobber a directory you
may have edited in place), and reports opencode as auto-detected.
