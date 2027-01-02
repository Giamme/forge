#!/usr/bin/env python3
"""forge uninstall [--all] [--dry-run] [--yes]: take forge off this computer again.

What goes is what can be had again: the links that `forge install` made for your agents, and the dashboard app with its icon, the
browser data of its window and what its extensions downloaded. What was made stays: your runs, what forge remembers of them, your
settings, and what the app and its extensions keep for you. --all deletes that too, after it has said how much it is.

Your projects are never touched, nor runs that lie in folders of their own. What forge has there is named.

npm runs nothing of a package's own when it removes it, so this comes first, and the last line says how forge itself goes.

  --dry-run  say what would go and what would stay, and change nothing
  --yes      do not ask

Exit: 0 done, or there was nothing to take away; 1 something could not go, or the answer was no; 2 usage; 3 refused, as a run is at
work or the app has terminals open.
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import secrets
import shlex
import shutil
import signal
import subprocess
import sys
import time

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / 'scripts'))

import forge_locations  # noqa: E402
import forge_posix  # noqa: E402
import forge_prefs  # noqa: E402
import forge_proc  # noqa: E402
import forge_registry  # noqa: E402
import forge_sandbox  # noqa: E402
import forge_storage  # noqa: E402

AGENTS = (('Claude Code', '.claude/skills/forge'), ('OpenClaude', '.openclaude/skills/forge'), ('Codex', '.codex/skills/forge'),
          ('Antigravity', '.gemini/config/skills/forge'), ('Pi', '.pi/agent/skills/forge'), ('Kimi Code', '.kimi-code/skills/forge'),
          ('Copilot CLI', '.copilot/skills/forge'), ('Qwen Code', '.qwen/skills/forge'), ('Mistral Vibe', '.vibe/skills/forge'))
COPY = '.forge-installed'                   # in a copy that forge-install.sh made where links do not work
NO_APP = 127                                # what `forge dash` answers where there is none
PATIENCE = 5.0                              # seconds that the app's window has to end once it is asked to


def say(text: str = '') -> None:
    print(text, flush=True)


def short(path) -> str:
    """The path as a person writes it, with ~ for their own folder."""
    home, path = str(Path.home()), str(path)
    return '~' + path[len(home):] if path == home or path.startswith(home + os.sep) else path


def xdg(name: str, folder: str) -> Path:
    base = os.environ.get(name, '')
    return Path(base) if os.path.isabs(base) else Path.home() / folder


def forge(*args: str, **how) -> int:
    """Runs a forge command and says how it ended. It can ask on the terminal, and say on stderr why it did not do it."""
    return subprocess.run(forge_proc.bash_cmd(SKILL / 'forge', *args), stdout=subprocess.DEVNULL, **how).returncode


def links() -> tuple[list, list]:
    """What `forge install` made for the agents here, as (what, path), and what stands in its place that is not this forge's."""
    ours, others = [], []
    for agent, name in AGENTS:
        at = Path.home() / name
        if forge_posix.is_link(at):
            leads = os.path.realpath(at)
            if leads == str(SKILL) or not os.path.exists(leads):
                ours.append((f'the link for {agent}', at))
            else:
                others.append(f'{short(at)} leads to another forge, {short(leads)}')
        elif (at / COPY).is_file():
            ours.append((f'the copy for {agent}', at))
        elif at.is_dir() and os.path.realpath(at) != str(SKILL):
            others.append(f'{short(at)} is a folder of its own')
    return ours, others


def plugin() -> list:
    """Antigravity's copy of forge, and the folder that it was installed from."""
    gemini = Path.home() / '.gemini'
    return [(what, at) for what, at in (("forge's plugin in Antigravity", gemini / 'config' / 'plugins' / 'forge'),
                                        ('what it was installed from', gemini / 'forge-plugin')) if at.is_dir()]


def fetched(data: Path, state: Path) -> list:
    """What of the app can be had again: its programs, what its extensions downloaded, and the browser data of its window."""
    bundle = 'io.github.giamme.forge'       # as dash/window/bundle.go names it
    library = Path.home() / 'Library'
    parts = [("the app's programs, and what its extensions downloaded", data / 'dash'),
             ('Go and Node, which `forge dash build` fetched', data / 'toolchains'),
             ("the browser data of its window", state / 'dash' / 'window'), ("the browser data of its window", state / 'dash' / 'webview')]
    if sys.platform == 'darwin':
        parts += [("the browser data of its window", library / folder / bundle) for folder in ('WebKit', 'Caches', 'HTTPStorages')]
        parts += [("the system's notes on its window", library / name) for name in (f'Preferences/{bundle}.plist',
                                                                                    f'Saved Application State/{bundle}.savedState')]
    elif sys.platform == 'win32':
        local = os.environ.get('LOCALAPPDATA', '')
        parts += [("forge's own way to your Python", Path(local) / 'forge')] if os.path.isabs(local) else []
    else:
        parts += [("the browser data of its window", data.parent / 'forge-dash'),
                  ("the browser data of its window", xdg('XDG_CACHE_HOME', '.cache') / 'forge-dash'),
                  ("its entry among the desktop's programs", data.parent / 'applications' / f'{bundle}.desktop')]
    return [(what, at) for what, at in parts if os.path.lexists(at)]


def icon(data: Path, state: Path) -> Path | None:
    """Where the app's icon is among the computer's programs, as its window tells (dash/window/programs.go)."""
    for folder in (data / 'dash', SKILL / 'dash' / 'bin'):
        window = shutil.which('forge-dash-window', path=str(folder))
        if window is None:
            continue
        try:
            done = subprocess.run([window, '--state', str(state / 'dash'), '--icon', 'where'], capture_output=True, text=True, timeout=20)
            at = json.loads(done.stdout).get('at')
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
        return Path(at) if at else None
    return None


def close_window(state: Path) -> None:
    """Closes the app's own window, which stays open when the app is stopped, to start it again. It has to prove that it is the one
    that wrote its file, as a launcher asks it to (dash/window/live.go): its number may be another program's by now. A Mac's asks
    its page first, which may ask the person: the app behind it is gone, so there is nothing left to ask about."""
    try:
        live = json.loads((state / 'dash' / 'window.json').read_text(encoding='utf-8'))
        pid, token, nonce = int(live['pid']), str(live['token']), secrets.token_hex(24)
        with contextlib.closing(http.client.HTTPConnection('127.0.0.1', int(live['port']), timeout=3)) as window:    # direct: no proxy
            window.request('POST', '/hello', json.dumps({'nonce': nonce}), {'X-Forge-Window-Token': token})
            proof = json.load(window.getresponse())['proof']
        if not hmac.compare_digest(proof, hmac.new(token.encode(), nonce.encode(), hashlib.sha256).hexdigest()):
            return
        for end in (signal.SIGTERM, getattr(signal, 'SIGKILL', signal.SIGTERM)):
            os.kill(pid, end)
            deadline = time.monotonic() + PATIENCE
            while forge_proc.pid_alive(pid) and time.monotonic() < deadline:
                time.sleep(0.1)
            if not forge_proc.pid_alive(pid):
                return
    except (OSError, ValueError, KeyError, TypeError, http.client.HTTPException):
        pass            # no window is open


def number(count: int, what: str) -> str:
    return f'{count} {what}{"" if count == 1 else "s"}'


def alone(runs) -> list[str]:
    """What is not forge's own to take away: what it has in projects, runs in folders of their own, other forges of the agents."""
    data = Path(os.path.realpath(forge_registry.data_home()))
    trees, found = {}, []
    for entry in forge_locations.entries('worktree'):
        at = Path(os.path.realpath(entry['path']))
        if entry.get('root') and at.is_dir() and not at.is_relative_to(data):
            beside = next((folder for folder in at.parents if folder.name == '.forge-worktrees'), at.parent)
            trees.setdefault(entry['root'], []).append(beside)
    roots = list(dict.fromkeys(os.path.realpath(path) for path in forge_locations.repositories() if os.path.isdir(path)))
    for root in roots:
        has = ['.forge'] if os.path.isdir(os.path.join(root, '.forge')) else []
        if trees.get(root):
            has.append(f'{number(len(trees[root]), "worktree")} in {", ".join(short(at) for at in dict.fromkeys(trees[root]))}')
        if has:
            found.append(f'{short(root)}: {", ".join(has)}, the branches that begin with forge/')
    lie = {}
    for run in runs:
        at = Path(run)
        if not any(at.is_relative_to(folder) for folder in (data, *roots)):
            lie[at.parent] = lie.get(at.parent, 0) + 1
    return found + [f'{short(folder)}: {number(count, "run")}' for folder, count in sorted(lie.items())] + links()[1]


def size(at) -> int:
    return forge_storage.tree_usage(at)[0] if os.path.isdir(at) and not forge_posix.is_link(at) else 0


def listed(parts) -> None:
    for what, at, big in parts:
        say(f'  {what}: {short(at)}' + (f' ({forge_storage.size_text(big)})' if big else ''))


def yes(question: str) -> bool:
    sys.stderr.write(f'{question} [y/N] ')
    sys.stderr.flush()
    try:
        answer = forge_posix.typed_line()
    except KeyboardInterrupt:
        answer = ''
    if not answer:                          # Ctrl-C and Ctrl-D leave the question's line open
        sys.stderr.write('\n')
    return answer.strip().lower() in ('y', 'yes')


def itself() -> str:
    """How forge's own files go, once nothing leads to them any more."""
    if 'node_modules' not in SKILL.parts:
        return f'Now forge itself: delete {short(SKILL)}'
    npm = 'npm.cmd' if forge_posix.IS_WINDOWS else 'npm'
    folder = SKILL.parent
    if not forge_posix.IS_WINDOWS and not os.access(folder, os.W_OK):
        npm = 'sudo npm'
    return f'Now forge itself: {npm} uninstall -g @giamme/forge'


def remembered(runs) -> str:
    """What stands in forge's data folder, but for the app."""
    home = Path(os.path.realpath(forge_registry.data_home()))
    here = sum(1 for run in runs if Path(run).is_relative_to(home))
    trees = len(os.listdir(home / 'worktrees')) if os.path.isdir(home / 'worktrees') else 0
    return ('what forge remembers of your runs' + (f', {here} of the {len(runs)} runs themselves' if here else '')
            + (f', the worktrees of {number(trees, "run")}' if trees else ''))


def find(runs, everything: bool) -> tuple[list, list, Path | None]:
    """What goes and what stays, each as (what, path, bytes), and where the app's icon is."""
    data, state = xdg('XDG_DATA_HOME', '.local/share') / 'forge', xdg('XDG_STATE_HOME', '.local/state') / 'forge'
    shown = icon(data, state)
    parts = {at: what for what, at in fetched(data, state) + plugin() + links()[0] + ([("the app's icon", shown)] if shown else [])}
    goes = [(what, at, size(at)) for at, what in reversed(parts.items())]
    stays = []
    for what, folder in ((remembered(runs), forge_registry.data_home()),
                         ('your settings and the list of your runs', forge_prefs.path().parent),
                         ('what the app, its extensions and forge-ui keep', state)):
        big = size(folder) - sum(part[2] for part in goes if part[1].is_relative_to(folder))
        if big > 0:
            stays.append((what, folder, big))
    if everything:
        goes = [part for part in goes if not any(part[1].is_relative_to(folder) for _, folder, _ in stays)] + stays
        stays = []
    return goes, stays, shown


def refused(runs) -> str | None:
    """Why nothing may be taken away now."""
    sandbox = forge_sandbox.agents()
    if sandbox:
        return f'does not work in {sandbox}. Run it outside of the sandbox.'
    busy = next((run for run in runs if forge_storage.at_work(run)), None)
    return busy and f'a run is at work, {short(busy)}. Wait for it, or stop it: forge control stop {shlex.quote(busy)}'


def take(goes, shown: Path | None) -> int:
    """Takes it away, what is open first: Windows deletes no program that runs. The app says no when it has terminals open and nobody
    lets it end them."""
    app = forge('dash', 'status', stderr=subprocess.DEVNULL) != NO_APP
    if app and forge('dash', 'stop') or forge('ui', 'stop'):
        print('forge uninstall: nothing was taken away', file=sys.stderr)
        return 3
    state = xdg('XDG_STATE_HOME', '.local/state') / 'forge'
    if shown:
        forge('dash', 'icon', '--remove')
    close_window(state)
    goes = [*goes, ("the app's window", state / 'dash' / 'Forge.app', 0)]       # where a Mac's icon goes when it is no longer wanted
    if any(at.parts[-2:] == ('plugins', 'forge') for _, at, _ in goes) and shutil.which('agy'):
        subprocess.run(forge_proc.resolve_win_command(['agy', 'plugin', 'uninstall', 'forge'])[1])
    failed = 0
    for what, at, _ in goes:
        try:
            forge_proc.remove_tree(at)
        except OSError as error:
            failed = 1
            print(f'forge uninstall: {what} did not go: {forge_sandbox.words(error, at.parent)}', file=sys.stderr)
    data = xdg('XDG_DATA_HOME', '.local/share') / 'forge'
    if data.is_dir() and not os.listdir(data):
        data.rmdir()
    return failed


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge uninstall', description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--all', action='store_true', help='your runs, what forge remembers and your settings too')
    parser.add_argument('--dry-run', action='store_true', help='only say what would go and what would stay')
    parser.add_argument('--yes', action='store_true', help='do not ask')
    args = parser.parse_args(argv)

    runs = [run for run, _ in forge_storage.run_dirs()]
    why = None if args.dry_run else refused(runs)
    if why:
        print('forge uninstall: ' + why, file=sys.stderr)
        return 3
    goes, stays, shown = find(runs, args.all)
    if goes:
        say('This goes from this computer:')
        listed(goes)
    else:
        say('The links for your agents and the app are gone from here already.')
    if stays:
        say('This stays, unless you add --all:')
        listed(stays)
    left = alone(runs)
    if left:
        say('This is left alone:')
        for line in left:
            say(f'  {line}')
    if args.dry_run:
        return 0
    if goes and not args.yes:
        if not forge_posix.is_terminal(sys.stdin):
            print('forge uninstall: nobody is here to be asked. Add --yes, or --dry-run to only look.', file=sys.stderr)
            return 2
        if not yes('Delete all of it, your runs and settings too?' if args.all else 'Take it away?'):
            say('Nothing was taken away.')
            return 1

    done = take(goes, shown) if goes else 0
    if done != 3:
        say(itself())
    return done


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print('\nforge uninstall: stopped. Run it again for the rest.', file=sys.stderr)
        sys.exit(130)
