#!/usr/bin/env python3
"""forge screens: how the reviews of a project see its pages.

    forge screens [--repo DIR] [--json]                what forge does for this project, and what is in the way
    forge screens on [--start COMMAND] [--repo DIR]    let forge start the project's own server for its reviews
    forge screens auto [--repo DIR]                    only what needs no server: pages of plain files (the default)
    forge screens off [--repo DIR]                     nobody looks at a page
    forge screens try [--start COMMAND] [--route /PATH]... [--width N]... [--out DIR] [--repo DIR] [--json]
                                                       open the pages now, as they are in the folder, and say what a
                                                       reviewer would get
    forge screens capture --name NAME ...              the pages of the running app as plain HTML and CSS, for a design
                                                       board (forge screens capture --help)

When a task changes what a page shows, forge opens the page in the browser of this computer (Chrome, Chromium, Edge or
Brave, without a window and with an empty profile), with the change and without it, in a wide window and in a phone's.
The reviewer gets the pictures, and what stood out: a button or a link that a click does not reach, a script error, a
file that did not load, a page wider than the window. Pages of plain files need nothing more. A project with a server
of its own needs your word once, since forge then runs that command, in a throwaway copy of the project, for each review
of such a change: `on` finds the command in package.json (`dev`, `start` or `serve`; at the top, or in the folder that the web
app has to itself) or takes the one you give it. The command gets a free port in $PORT, and forge opens the address that
it prints. The copy has the packages that are installed here, and no file that git ignores: where the server needs one,
the command puts it there (--start 'cp ~/shop/.env.local . && npm run dev').

The answer is kept in this clone's git config (forge.screens) and in no file. A project's own `.forge/screenshots`
(docs/decomposed-runs.md) takes the pictures instead, where there is one. `on` and `auto` count from the next review of a
run that is under way too.

--json prints {by, start, pages, off, why, offer, browser, setting}: by is `hook`, `server`, `files` or null (nobody sees
the pages), why says what is in the way, and offer is the command that `on` would take. `try --json` prints the look's
{status, reason, images, dir}. Exit codes: 0 ok, 1 the page did not open (`try`), 2 usage, 3 nothing to turn on or to try.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
import forge_look  # noqa: E402


class Refused(Exception):
    """What the person asked for cannot be done here; the text says why."""


def screenshots():
    spec = importlib.util.spec_from_file_location('forge_screenshots', SCRIPTS / 'forge-screenshots.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def state_of(repo: Path) -> dict:
    return dict(forge_look.state(repo), setting=forge_look.chosen(repo) or 'auto')


def words(state: dict) -> list:
    """How it stands, in sentences."""
    if state['by'] == 'hook':
        return ['The project\'s own .forge/screenshots takes the pictures for its reviews, for each task with a ## Screens section.']
    if state['by'] == 'server':
        lines = [f'forge opens this project\'s pages for its reviews, from the server that `{state["start"]}` starts '
                 'in a throwaway copy.']
    elif state['by'] == 'files':
        lines = ['forge opens this project\'s pages for its reviews, from their files.']
        if state['offer']:
            lines.append(f'Do they need the project\'s own server (`{state["offer"]}`)? Let forge start it: forge screens on')
    elif state['off']:
        lines = ['Nobody opens this project\'s pages for its reviews: it is turned off here. `forge screens auto` turns it on again.']
    elif not state['pages'] and not state['offer']:
        return ['This project has no pages that forge knows of. If it has: forge screens on --start "the command that starts its server"']
    else:
        lines = [f'Nobody sees this project\'s pages in its reviews: {state["why"]}.']
        if state['offer']:
            lines.append('Let forge start it, in a throwaway copy, for each review of a change to a page: forge screens on')
        elif state['browser']:
            lines.append('Say how: forge screens on --start "the command that starts it"')
    if state['by']:
        lines.append('See what a reviewer gets: forge screens try')
    return lines


def keep(repo: Path, value) -> None:
    """Write the answer into the clone's git config; None takes it out again."""
    if value is None and not forge_look.chosen(repo):
        return
    change = ['--unset-all', forge_look.SETTING] if value is None else [forge_look.SETTING, value]
    done = subprocess.run(['git', '-C', str(repo), 'config', *change], capture_output=True, text=True,
                          stdin=subprocess.DEVNULL, timeout=60)
    if done.returncode:
        raise Refused('git did not keep it: ' + (done.stderr.strip() or f'exit {done.returncode}'))


def turn_on(repo: Path, start) -> None:
    command = (start or '').strip()
    if '\n' in command or command.lower() in ('off', 'false', 'no', 'none'):
        raise Refused('--start needs a command in one line')
    project = forge_look.Folder(repo)
    command = command or forge_look.start_command(project)
    if command:
        keep(repo, command)
    elif forge_look.page_folder(project) is not None:
        keep(repo, None)                          # plain files: they need no server, only that it is not off
    else:
        raise Refused('package.json names no command that starts a server; say which one does: '
                      'forge screens on --start "COMMAND"')


def attempt(repo: Path, args) -> dict:
    """One look at the pages as they are in the folder, committed or not."""
    shots = screenshots()
    commit = shots.snapshot_commit(repo)
    state = forge_look.state(repo, commit)
    start = args.start or state['start']
    if not start and state['by'] != 'files':
        if state['by'] == 'hook':
            raise Refused('.forge/screenshots takes this project\'s pictures; --start "COMMAND" tries forge\'s own look instead')
        raise Refused(f'{state["why"]}' + (f'. Try it once: forge screens try --start "{state["offer"]}"' if state['offer'] else ''))
    out = Path(args.out or tempfile.mkdtemp(prefix='forge-screens-try-'))
    out.mkdir(parents=True, exist_ok=True)
    lines = [f'- {route}' + (f' at {" and ".join(map(str, args.width))}' if args.width else '') for route in args.route or ['/']]
    way = shots.Way('server' if start else 'files', (sys.executable, str(shots.LOOK), *(('--start', start) if start else ())),
                    start, '\n'.join(lines), True)
    found = shots.run_look(way, repo, commit, [], out, out / 'look.log', 'try', 'try', out)
    return dict(found, dir=str(out))


def copy_of(repo: Path, folder: Path) -> Path:
    """The project as it is in the folder, committed or not, once more in `folder`, with its packages: for a server that is
    started there and thrown away with it."""
    shots = screenshots()
    checkout = folder / 'checkout'
    links = shots.script('forge-fail-first').export(repo, shots.snapshot_commit(repo), checkout, deps_from=repo)
    links += shots.link_modules(checkout, (repo,))
    made = shots.link_generated(checkout, (repo,))
    shots.forge_packages.lend(checkout, links + made, made)
    return checkout


def tell(found: dict) -> None:
    for image in found['images']:
        print(f'{Path(found["dir"]) / image["file"]}')
        for note in image.get('notes') or []:
            print(f'  {note}')
    if found['status'] != 'ok':
        print(f'The page did not open: {found["reason"]}. What the server said is in {Path(found["dir"]) / "look.log"}', file=sys.stderr)
    elif not any(image.get('notes') for image in found['images']):
        print('Nothing stood out: a click reaches every button, link and field that forge tried.')


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ['capture']:
        import forge_capture
        return forge_capture.main(argv[1:], copy_of)
    parser = argparse.ArgumentParser(prog='forge screens', formatter_class=argparse.RawDescriptionHelpFormatter,
                                     description=__doc__.split('\n', 1)[1].strip('\n'),
                                     usage='forge screens [show | on | auto | off | try | capture] [--repo DIR] [--json] ...')
    parser.add_argument('verb', nargs='?', default='show', choices=('show', 'on', 'auto', 'off', 'try'), help=argparse.SUPPRESS)
    parser.add_argument('--repo', default='.', help=argparse.SUPPRESS)
    parser.add_argument('--json', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--start', help=argparse.SUPPRESS)
    parser.add_argument('--route', action='append', default=[], help=argparse.SUPPRESS)
    parser.add_argument('--width', action='append', default=[], type=int, help=argparse.SUPPRESS)
    parser.add_argument('--out', help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    if args.start is not None and args.verb not in ('on', 'try'):
        parser.error('--start goes with on and try')
    if (args.route or args.width or args.out) and args.verb != 'try':
        parser.error('--route, --width and --out go with try')
    top = forge_look.git(Path(args.repo), 'rev-parse', '--show-toplevel').strip()
    if not top:
        parser.error(f'{args.repo} is not a git repository')
    repo = Path(top)
    try:
        if args.verb == 'try':
            found = attempt(repo, args)
            print(json.dumps(found, indent=2, ensure_ascii=False)) if args.json else tell(found)
            return 0 if found['status'] == 'ok' else 1
        if args.verb == 'on':
            turn_on(repo, args.start)
        elif args.verb != 'show':
            keep(repo, 'off' if args.verb == 'off' else None)
    except Refused as error:
        print(json.dumps(dict(state_of(repo), error=str(error)), indent=2, ensure_ascii=False)) if args.json else None
        print(f'forge screens: {error}', file=sys.stderr)
        return 3
    state = state_of(repo)
    print(json.dumps(state, indent=2, ensure_ascii=False) if args.json else '\n'.join(words(state)))
    return 0


if __name__ == '__main__':
    forge_look.run(main)
