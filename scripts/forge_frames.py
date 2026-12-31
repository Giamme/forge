#!/usr/bin/env python3
"""The frames of a design board that a task builds, as pictures for its reviewer (forge-screenshots.py).

A goal that Design wrote, or a brief made of one, names the files of the frames: design/boards/<board>/frames/<page>.html.
A frame that was taken from the app says in board.json which route of it that is (`source.route`), so forge can tell which
picture of a page goes with it. `forge dash board shot` draws it, with the browser that opened the page, from the files as
they are at the task's base. This works only where the dashboard program is there: nothing is built or fetched for it, and
without it a review is as it was."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
import forge_browser  # noqa: E402

BOARDS, SYSTEM = 'design/boards', 'design/system'
# As Design's boardIn reads it (doc/goal.js): a dot ends the name where a sentence does.
NAMED = re.compile(r'design[\\/]boards[\\/]([A-Za-z0-9](?:[\w-]|\.(?=\w))*)(?:[\\/](frames[\\/][\w./\\-]*?\.html))?')
MOST = 4                         # frames of one review
NEAR = 1.6                       # a frame this much wider or narrower than the window is of another size
SHOT_SECONDS = 90
FILE_BYTES, ALL_BYTES = 20 * 1024 * 1024, 200 * 1024 * 1024


def named(text: str):
    """(the board that a text names, the files of its frames that it names), or None."""
    board, files = None, []
    for match in NAMED.finditer(text):
        board = board or match.group(1)
        file = (match.group(2) or '').replace('\\', '/')
        if file and match.group(1) == board and file not in files:
            files.append(file)
    return (board, files) if board else None


def program():
    """The dashboard program that `forge dash` runs, or None: the one FORGE_DASH_BIN names, this checkout's, the one that
    `forge dash install` fetched, one on PATH."""
    told = os.environ.get('FORGE_DASH_BIN')
    if told:
        return told if os.access(told, os.X_OK) and Path(told).is_file() else None
    data = os.environ.get('XDG_DATA_HOME', '')
    data = Path(data) if os.path.isabs(data) else Path.home() / '.local' / 'share'
    for folder in (SCRIPTS.parent / 'dash' / 'bin', data / 'forge' / 'dash'):
        for name in ('forge-dash', 'forge-dash.exe'):
            if (folder / name).is_file() and os.access(folder / name, os.X_OK):
                return str(folder / name)
    return shutil.which('forge-dash')


def as_route(text) -> str:
    """A route, or an address, as one can be told from another: /shop/index.html and /shop/ are /shop."""
    route = re.sub(r'^[a-z][a-z0-9+.-]*://[^/?#]*', '', str(text or ''), flags=re.IGNORECASE)
    route = re.sub(r'(?:/index)?\.html?$|/index$', '', re.split(r'[?#]', route)[0])
    return '/' + route.strip('/')


def source_of(frame: dict) -> dict:
    return frame['source'] if isinstance(frame.get('source'), dict) else {}


def route_of(frame: dict) -> str:
    """The route that a frame stands for: the one it was taken from, else what its page is called."""
    source = source_of(frame)
    if source.get('route') or source.get('url'):
        return as_route(source.get('route') or source['url'])
    name = Path(frame['file']).stem.lower()
    return '/' if name in ('home', 'start') else as_route('/' + name)


def frames_in(text: str) -> list:
    """The screens of a board.json, [] for one that does not read."""
    try:
        frames = json.loads(text).get('frames')
    except (ValueError, AttributeError):
        return []
    return [frame for frame in frames if isinstance(frame, dict) and isinstance(frame.get('id'), str)
            and str(frame.get('file', '')).startswith('frames/') and isinstance(frame.get('width'), int)
            and frame['width'] > 0] if isinstance(frames, list) else []


def fitting(frames: list, files: list, images: list, every: bool) -> list:
    """[(frame, the pictures of the page that it is)]: of each page the frame that is about as wide as the window it was opened
    in. With `every`, all that `files` names are there, also where no picture is known to be of theirs."""
    mine = [frame for frame in frames if frame['file'] in files] if files else frames
    found = []

    def give(frame, image=None):
        entry = next((one for one in found if one[0] is frame), None)
        if entry is None:
            entry = (frame, [])
            found.append(entry)
        if image:
            entry[1].append(image)
    # What a page looks like further down, or after a press, is another state of it.
    plain = [image for image in images if not image.get('state')] or images
    for route in dict.fromkeys(as_route(image['route']) for image in plain if image.get('route')):
        there = [frame for frame in mine if route_of(frame) == route]
        there = [frame for frame in there if not source_of(frame).get('state')] or there
        windows = [image for image in plain if image.get('route') and as_route(image['route']) == route]
        for image in windows if there else ():
            wide = image.get('width') if isinstance(image.get('width'), int) and image['width'] > 0 else None
            best = min(there, key=lambda frame: abs(frame['width'] - (wide or frame['width'])))
            if wide is None or 1 / NEAR <= best['width'] / wide <= NEAR:
                give(best, image)
        if there and not any(frame in there for frame, _images in found):
            give(there[0], windows[0])
    for frame in mine if files and every else ():
        give(frame)
    return found[:MOST]


def write_out(repo: Path, commit: str, folders, into: Path) -> bool:
    """These folders of the repository as a commit has them, without its links. -> whether there was anything.

    Not by `git archive`: a project may leave its design folder out of that (export-ignore)."""
    listed = subprocess.run(['git', '-C', str(repo), 'ls-tree', '-r', '-z', '-l', '--full-tree', commit, '--', *folders],
                            capture_output=True, timeout=60, check=True).stdout
    wanted, room = [], ALL_BYTES
    for line in listed.split(b'\0'):
        about, _tab, name = line.partition(b'\t')
        mode, _kind, blob, size = (about.split() + [b''] * 4)[:4]
        if mode in (b'100644', b'100755') and size.isdigit() and int(size) <= FILE_BYTES:
            room -= int(size)
            if room < 0:
                break
            wanted.append((blob, os.fsdecode(name)))
    if not wanted:
        return False
    told = subprocess.run(['git', '-C', str(repo), 'cat-file', '--batch'], input=b''.join(blob + b'\n' for blob, _name in wanted),
                          capture_output=True, timeout=120, check=True).stdout
    at = 0
    for _blob, name in wanted:
        line = told.index(b'\n', at)
        size = int(told[at:line].split()[2])
        path = into / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(told[line + 1:line + 1 + size])
        at = line + size + 2
    return True


def drawn(brief: str, goal: str, repo: Path, commit: str, images: list, dest: Path, warn=lambda text: None) -> list:
    """Draw into `dest` the frames of the board that a brief names, or else the goal of its run, for these pictures of pages. A
    goal names those of every task: of them only the ones whose page there is a picture of.

    -> index.json's entries, as those of a brief's reference images, with `frame`, its title, and `of`, the pictures of its
    page. Without the program, or a board, there are none."""
    asked = named(brief) or named(goal)
    tool = program() if asked and images else None
    if not tool:
        return []
    board, files = asked
    work = Path(tempfile.mkdtemp(prefix='forge-frames-'))
    kept = []
    try:
        if not write_out(repo, commit, (f'{BOARDS}/{board}', SYSTEM), work):
            return []
        folder = work / BOARDS / board
        try:
            frames = frames_in((folder / 'board.json').read_text(encoding='utf-8'))
        except OSError:
            return []
        env = dict(os.environ)
        env.setdefault('FORGE_DASH_CHROME', forge_browser.find_browser() or '')
        for number, (frame, of) in enumerate(fitting(frames, files, images, bool(named(brief))), 1):
            # Named like the picture of its page, the app shows the two together (looks.ts).
            name = of[0]['file'] if of else f'frame-{number}.png'
            if (dest / name).exists():
                name = f'frame-{number}.png'
            dest.mkdir(parents=True, exist_ok=True)
            done = subprocess.run([tool, 'board', 'shot', str(folder), frame['id'], '--out', str(dest / name)], env=env,
                                  capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=SHOT_SECONDS)
            title = str(frame.get('title') or frame['id'])[:80]
            if done.returncode or not (dest / name).is_file():
                warn(f'the frame {title} of {BOARDS}/{board} was not drawn for the review: '
                     + ((done.stderr or done.stdout).strip().splitlines() or [f'exit {done.returncode}'])[-1][:300])
                break                          # what keeps one from being drawn keeps the others too
            kept.append(dict(file=name, path=f'{BOARDS}/{board}/{frame["file"]}', source=f'the design board at {commit[:12]}',
                             note=f'{title}, as it was designed', frame=title, of=[image['file'] for image in of]))
    except (OSError, ValueError, IndexError, subprocess.SubprocessError) as error:
        warn(f'the frames of {BOARDS}/{board} were not drawn for the review: {error}')
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return kept


def told(entries: list, folder: Path) -> list:
    """The review prompt's lines on them."""
    if not entries:
        return []
    lines = ['What the design board has for these pages, drawn:']
    for entry in entries:
        of = f', to compare with {", ".join(entry["of"])}' if entry.get('of') else ''
        lines.append(f'  - {folder / entry["file"]} — {entry["frame"]} ({entry["path"]}){of}')
    return lines + ['Hold each of them against the picture of its page: structure, words, spacing, and colours by the tokens of the',
                    'board; what the page is about, such as names and amounts, may differ.']
