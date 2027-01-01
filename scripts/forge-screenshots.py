#!/usr/bin/env python3
"""What a change looks like (#267, #272): pictures for the people who follow a run and for the reviewers who judge it.

    forge-screenshots.py start   PLAN TASK COMMIT   capture in the background, detached; returns at once
    forge-screenshots.py capture PLAN TASK COMMIT   the capture itself, in the foreground
    forge-screenshots.py table   PLAN               the approval table's lines
    forge-screenshots.py report  PLAN               the lines of a run's last report
    forge-screenshots.py review  PLAN TASK BASE COMMIT ATTEMPT
                                 a review's captures of an attempt and of its base, in the foreground; prints the
                                 review prompt's section
    forge-screenshots.py group   PLAN GROUP BASE COMMIT
                                 the same for the review of a group of tasks, into groups/<id>/screens
    forge-screenshots.py final   PLAN BASE TIP OUT [NAME]
                                 the same for the final review of a whole run, into OUT/screens; of a run in several
                                 repositories, of the one with this name, into OUT/repos/NAME/screens
    forge-screenshots.py solo    REPO BASE COMMIT RUN
                                 the same for the review of a run of one task, into RUN/screens
    forge-screenshots.py offer   PLAN TASK          the implementer prompt's paragraph on its capture round
    forge-screenshots.py request PLAN TASK WORKTREE ATTEMPT --last dwarf.last
                                 an implementer's FORGE_CAPTURE round: capture its working tree, print the
                                 follow-up prompt (exit 1 when there is nothing to do)

Who takes the pictures. forge itself does (forge_look.py): it opens the project's page in the browser of this computer,
in a wide window and in a phone's, and tries what a click on each button lands on. It opens plain files by itself, and
starts a project's own server once a person has allowed it (`forge screens on`, kept in git config forge.screens). A
project that needs more brings its own hook, an executable `.forge/screenshots` in the run's repo (in a run of several,
in the repo of the task).

What is opened. A `## Screens` section in a task's prompt.md names the routes, states and widths that show its change,
or says `none`. Without one forge looks at the start page for every change that a page can show; the hook, which starts
whatever its author wrote, is only called for a task with a section.

After a task merges onto the integration branch, `merge_task` calls `start`: the capture runs on
the merged commit (so the screens include the work merged before it), in a throwaway export of
that commit, detached from the scheduler, one capture of a run at a time. The hook is called as

    .forge/screenshots <task id> <checkout> <out dir> [<declared file>...]

with the checkout as its working directory and FORGE_SCREENSHOTS_TASK, _CHECKOUT, _OUT, _COMMIT,
_FILES (one per line), _SCREENS (a file holding the `## Screens` section) and _RUN_DIR in its
environment, and FORGE_LOOK, the path of forge_look.py, for a hook that ends in it. It starts the app
and writes PNGs into the out dir, and may write `index.json` there (a list of {"file", "route", "width",
"state", "notes"}, `notes` being sentences on what stands out in that picture). forge keeps the PNGs in
`tasks/<id>/screenshots/` with an `index.json` (status, commit, the images and what was said of each)
and the output in `hook.log`, and prints one line: `forge: screenshots for <id>: <dir>`.

The same serves the task's own loop (#272). Before the review, `review` captures the attempt's
commit and its base (FORGE_SCREENSHOTS_PHASE after and before; `merged` after a merge, `request` for
an implementer's round) into tasks/<id>/qa-screens/, with the reference images the `## Screens`
section names (`reference: <path> — note`, or a Markdown image; read from the task dir or from the
repository at the task's base). Where the brief, or the run's goal, names a design board, its frames
of those pages are drawn beside them (forge_frames.py). The reviewer gets the images and the notes, and judges the look. An
implementer whose reply ends in `FORGE_CAPTURE: <states>` gets one capture of its working tree per
attempt (FORGE_SCREENSHOTS_REQUEST holds what it asked), in the same session. Where nobody can see the page (no
browser, or a server that nobody allowed forge to start), the reviewer is told so.

A capture that fails, writes no PNG, or runs past FORGE_SCREENSHOTS_TIMEOUT seconds (600) is reported
once as a warning. It never changes a task's status or the run's verdict, and this script always
exits 0 except on usage errors (2).
"""
from __future__ import annotations

import argparse
import contextlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import NamedTuple, Optional

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
import forge_flock  # noqa: E402
import forge_frames  # noqa: E402
import forge_git  # noqa: E402
import forge_look  # noqa: E402
import forge_packages  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_repos  # noqa: E402

HOOK = Path('.forge') / 'screenshots'
LOOK = SCRIPTS / 'forge_look.py'
SCREENS = re.compile(r'^#{2,3}[ \t]+screens[ \t]*#*[ \t]*$', re.IGNORECASE)
HEADING = re.compile(r'^(#{1,6})[ \t]')
PNG_MAGIC = b'\x89PNG\r\n\x1a\n'
SAFE_NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.png')
MAX_IMAGES = 50
MAX_BYTES = 20 * 1024 * 1024
LOG_TAIL = 20000
# What a task that touches the UI usually declares; `table` suggests a `## Screens` section for those.
UI_SUFFIXES = ('.css', '.scss', '.sass', '.less', '.styl', '.tsx', '.jsx', '.vue', '.svelte', '.astro',
               '.html', '.htm', '.hbs', '.ejs', '.erb', '.njk', '.twig', '.liquid', '.mdx')
UI_DIRS = ('components', 'styles', 'templates', 'views', 'pages', 'layouts', 'ui')
# What else a page is made of: a change to one of these can be seen on it too.
PAGE_SUFFIXES = UI_SUFFIXES + ('.js', '.mjs', '.cjs', '.ts', '.mts', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp',
                               '.avif', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.glb', '.gltf', '.glsl', '.wgsl')
PROSE = ('.md', '.markdown', '.rst', '.txt', '.adoc')
MAX_NOTES = 12
MAX_TOLD = 3                    # new notes of one capture that the run's output repeats


def warn(text: str) -> None:
    print('forge: warning: ' + text, file=sys.stderr, flush=True)


def say(text: str) -> None:
    print('forge: ' + text, file=sys.stderr, flush=True)


# --- what a run and a task say ------------------------------------------------------------------

def read(path: Path) -> str:
    try:
        return path.read_text(encoding='utf-8', errors='replace')
    except OSError:
        return ''


def is_sub_plan(plan: Path) -> bool:
    """A split task's sub-plan (#153) merges into its task's branch, not the integration branch."""
    return (plan / 'parent.json').is_file() and plan.name == 'sub' and plan.parent.parent.name == 'tasks'


def tasks_of(plan: Path) -> list:
    """[(id, [declared files])] of tasks.tsv, in order."""
    rows = []
    for line in read(plan / 'tasks.tsv').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        cols = line.split('\t')
        files = [f.strip() for f in cols[3].split(',')] if len(cols) > 3 else []
        rows.append((cols[0].strip(), [f for f in files if f and f != '-']))
    return rows


def screens_section(prompt: str):
    """The text of the `## Screens` section of a prompt.md (may be empty), or None when it has none."""
    lines, found, level = prompt.splitlines(), None, 0
    for i, line in enumerate(lines):
        if SCREENS.match(line):
            found, level = i, len(line) - len(line.lstrip('#'))
            break
    if found is None:
        return None
    body = []
    for line in lines[found + 1:]:
        head = HEADING.match(line)
        if head and len(head.group(1)) <= level:
            break
        body.append(line)
    return '\n'.join(body).strip()


def looks_like_ui(files) -> list:
    """The declared files that look like UI: components, styles or templates."""
    found = []
    for name in files:
        low = name.lower().rstrip('/')
        parts = low.split('/')
        if low.endswith(UI_SUFFIXES) or any(part in UI_DIRS for part in parts):
            found.append(name)
    return found


def hook_of(repo: Path, quiet: bool = False):
    """The repo's .forge/screenshots when it may run, else None (with a warning when it is unsafe).

    It is read from the repo itself, never from the merged checkout, so a task cannot change the hook
    it is captured with. Like .forge/verify it may be committed; it must be executable, a regular file,
    owned by you and not writable by others."""
    path = repo / HOOK
    try:
        info = path.lstat()
    except OSError:
        return None
    if not path.is_file() or not os.access(path, os.X_OK):
        return None
    why = None
    if path.is_symlink():
        why = 'it is a symbolic link'
    elif hasattr(os, 'getuid') and info.st_uid != os.getuid():
        why = 'it is not owned by you'
    elif os.name != 'nt' and info.st_mode & 0o022:
        why = 'it is writable by others'
    if why:
        if not quiet:
            warn(f'not running {path}: {why}')
        return None
    return path


def repo_of(plan: Path, task: str = ''):
    """The repository of the run that a task changes, else its first one, which an ordinary run has alone."""
    path = (forge_repos.of_task(plan, task) if task else forge_repos.all_of(plan)[0]).path
    return Path(path) if path else None


class Way(NamedTuple):
    """How a change is looked at."""
    by: str                       # hook: the repository's .forge/screenshots; files, server: forge's own look
    run: tuple                    # the command, up to its arguments
    start: Optional[str]          # of `server`: the command that starts the project's own server
    screens: str                  # what to open: the text of the `## Screens` section, '' for the start page
    asked: bool                   # there is such a section


def may_show(files, served: bool) -> bool:
    """Whether a page can show a change to these files. `served`: a server of the project's own makes its pages, so its
    code counts too."""
    test = script('forge-fail-first').TEST_PATH
    for name in files:
        low = name.lower()
        if low in ('.', './'):
            return True                            # a plan that leaves the files open
        if low.startswith('.') or low.endswith(PROSE) or test.search(name):
            continue
        if served or low.endswith(PAGE_SUFFIXES) or looks_like_ui([name]):
            return True
    return False


def way_to(repo: Path, commit: str, section, files):
    """(the Way to look at this change or None, forge_look.state when somebody ought to and nobody can or None).

    `section` is the brief's `## Screens` text, None without one: then forge looks at the start page, when the change can
    show there. The hook is only for tasks with a section, as its author expects."""
    if repo is None or (section is not None and forge_look.wants_none(section)) or \
            (section is None and not may_show(files, served=True)):
        return None, None
    state = forge_look.state(repo, commit, files)
    if state['by'] == 'hook':
        hook = hook_of(repo, quiet=True)
        return (Way('hook', (str(hook),), None, section, True) if hook and section is not None else None), None
    if state['by']:
        if section is None and state['by'] == 'files' and not may_show(files, served=False):
            return None, None
        start = ('--start', state['start']) if state['start'] else ()
        return Way(state['by'], (sys.executable, str(LOOK), *start), state['start'], section or '', section is not None), None
    ought = not state['off'] and (section is not None or (state['pages'] and bool(looks_like_ui(files))))
    return None, state if ought else None


def changed_files(repo: Path, base: str, commit: str) -> list:
    try:
        return [path for _status, path in script('forge-fail-first').changed_paths(repo, base, commit)]
    except (OSError, subprocess.SubprocessError):
        return []


def worktree_of(plan: Path, name: str, task: str = '') -> Path:
    """A worktree of the run, by the name of its folder; `task` says of which repository, else the name is a task's."""
    return Path(read(forge_repos.of_task(plan, task or name).home / 'wt_root').strip() or '.') / name


# --- capture ------------------------------------------------------------------------------------

def script(name: str):
    """Another of forge's scripts, as a module."""
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), SCRIPTS / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def timeout_s() -> float:
    try:
        return max(1.0, float(os.environ.get('FORGE_SCREENSHOTS_TIMEOUT') or 600))
    except ValueError:
        return 600.0


def hook_index(out: Path) -> dict:
    """file name -> what the hook said of it (route, width, state, title, notes), from its own index.json."""
    try:
        raw = json.loads((out / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    items = raw.get('images') if isinstance(raw, dict) else raw
    said = {}
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and isinstance(item.get('file'), str):
            entry = {key: item[key] for key in ('route', 'width', 'state', 'title')
                     if isinstance(item.get(key), (str, int, float)) and not isinstance(item.get(key), bool)}
            notes = item.get('notes')
            if isinstance(notes, list) and all(isinstance(note, str) for note in notes):
                entry['notes'] = [forge_look.clean(note) for note in notes[:MAX_NOTES]]
            said[Path(item['file']).name] = entry
    return said


def collect(out: Path, dest: Path, commit: str) -> list:
    """Copy the hook's PNGs (regular files that are PNGs, at most MAX_IMAGES) into dest; their index entries."""
    said, images, used = hook_index(out), [], set()
    try:
        names = sorted(p.name for p in out.iterdir())
    except OSError:
        return []
    for name in names:
        if len(images) >= MAX_IMAGES:
            break
        source = out / name
        if not name.lower().endswith('.png') or source.is_symlink() or not source.is_file():
            continue
        try:
            if source.stat().st_size > MAX_BYTES:
                continue
            with source.open('rb') as handle:
                if handle.read(len(PNG_MAGIC)) != PNG_MAGIC:
                    continue
        except OSError:
            continue
        target = name if SAFE_NAME.fullmatch(name) and name not in used else f'screen-{len(images) + 1}.png'
        used.add(target)
        shutil.copyfile(source, dest / target)
        images.append(dict(file=target, commit=commit, **said.get(name, {})))
    return images


def write_index(dest: Path, data: dict) -> None:
    tmp = dest / '.index.json.tmp'
    tmp.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')
    forge_posix.replace(tmp, dest / 'index.json')


def clear(dest: Path) -> None:
    """Empty the task's screenshots dir of an earlier capture (only what forge put there)."""
    if dest.is_symlink() or (dest.exists() and not dest.is_dir()):
        dest.unlink()
    dest.mkdir(parents=True, exist_ok=True)
    for item in dest.iterdir():
        if item.is_file() or item.is_symlink():
            item.unlink()


def merged_way(plan: Path, task: str, commit: str):
    """(the repository, how the merged task is looked at, its declared files), or None when nobody looks."""
    repo, rows = repo_of(plan, task), dict(tasks_of(plan))
    if repo is None or task not in rows:
        return None
    section = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
    files = rows[task] if section is not None else changed_files(repo, f'{commit}^', commit)
    if section is not None and (repo / HOOK).exists():
        hook_of(repo)                              # says why, when it may not run
    way = way_to(repo, commit, section, files)[0]
    return (repo, way, files) if way else None


def capture(plan: Path, task: str, commit: str) -> int:
    found = merged_way(plan, task, commit)
    if found is None:
        return 0
    repo, way, files = found
    dest = plan / 'tasks' / task / 'screenshots'
    with open(plan / 'screenshots.lock', 'a+') as lock:
        forge_flock.flock(lock, forge_flock.LOCK_EX)   # one capture of a run at a time: each starts an app
        return capture_locked(plan, repo, way, task, commit, files, dest)


def capture_locked(plan, repo, way, task, commit, files, dest) -> int:
    index = dict(task=task, commit=commit, status='running', reason=None, **how(way),
                 started=time.time(), ended=None, images=[])
    try:
        clear(dest)
        write_index(dest, index)
    except OSError as error:
        warn(f'screenshots for {task}: cannot write {dest}: {error}')
        return 0
    log = dest / 'hook.log'
    index.update(run_look(way, repo, commit, files, dest, log, 'merged', task, plan,
                          deps=[worktree_of(plan, '_integration', task)]), ended=time.time())
    status, reason, count = index['status'], index['reason'], len(index['images'])
    if status == 'unseen':
        shutil.rmtree(dest, ignore_errors=True)    # the page needs more than its files: the review has said so
        return 0
    try:
        write_index(dest, index)
    except OSError:
        pass
    if status == 'ok':
        say(f'screenshots for {task}: {dest} ({count} image{"" if count == 1 else "s"})')
    else:
        kept = f'; {count} image{"" if count == 1 else "s"} kept' if count else ''
        warn(f'screenshots for {task} failed: {reason}{kept}; see {log} (the task stays MERGED)')
    return 0


def how(way: Way) -> dict:
    """What an index.json says of who took its pictures."""
    return dict(by=way.by, hook=way.run[0] if way.by == 'hook' else None, start=way.start)


def run_look(way: Way, repo, commit, files, dest, log, phase, name, run_dir, deps=(), extra_env=None) -> dict:
    """Look at `commit` once, in a throwaway export, and keep the PNGs in `dest`.

    -> status, reason, images, and `loaded` where forge gave out plain files: those that the pages asked for. The status
    is ok, failed or timeout, or unseen when nobody can see the page as things are. `phase` is FORGE_SCREENSHOTS_PHASE:
    merged (#267), before or after (a review's captures, #272) or request (an implementer's capture round). What a package
    manager or a setup made is not in the tree: it comes from the first of `deps` that has it, else from the repo, as links,
    and as folders of its own for a server that forge starts (forge_packages.py). Never raises: a capture never takes the
    run down."""
    work = Path(tempfile.mkdtemp(prefix='forge-screens-')).resolve()      # on a Mac it is given through a link
    status, reason, images, told = 'failed', None, [], {}
    try:
        checkout, out = work / 'checkout', work / 'out'
        out.mkdir()
        ff = script('forge-fail-first')
        linked = next((path for path in deps if any((path / folder).is_dir() for folder in ff.DEP_DIRS)), repo)
        try:
            links = ff.export(repo, commit, checkout, deps_from=linked)
        except (subprocess.SubprocessError, OSError) as error:
            reason = f'could not check out {commit[:12]}: {error}'
            raise
        links += link_modules(checkout, (*deps, repo))
        made = [] if way.by == 'hook' else link_generated(checkout, (*deps, repo))       # a hook may build it itself
        told_first = forge_packages.lend(checkout, links + made, made) if way.by == 'server' else []
        (work / 'screens.md').write_text(way.screens + '\n', encoding='utf-8')
        env = dict(os.environ, FORGE_SCREENSHOTS_TASK=name, FORGE_SCREENSHOTS_CHECKOUT=str(checkout),
                   FORGE_SCREENSHOTS_OUT=str(out), FORGE_SCREENSHOTS_COMMIT=commit,
                   FORGE_SCREENSHOTS_FILES='\n'.join(files), FORGE_SCREENSHOTS_SCREENS=str(work / 'screens.md'),
                   FORGE_SCREENSHOTS_RUN_DIR=str(run_dir), FORGE_SCREENSHOTS_PHASE=phase, FORGE_LOOK=str(LOOK),
                   FORGE_SCREENSHOTS_LINKED='\n'.join(links + made), FORGE_SCREENSHOTS_TEMP=str(work),
                   FORGE_SCREENSHOTS_PID=str(os.getpid()), **(extra_env or {}))
        argv = [*way.run, name, str(checkout), str(out), *files]
        if forge_proc.IS_WINDOWS:
            argv = forge_proc.held(forge_proc.bash_cmd(*argv) if way.by == 'hook' else argv)
        limit = timeout_s()
        # Windows removes no folder that a process is in, and the look may have to throw this one away by itself.
        where = checkout if way.by == 'hook' else Path(tempfile.gettempdir())
        with open(log, 'wb') as sink:
            sink.write(''.join(f'forge: {line}\n' for line in told_first).encode())
            sink.flush()
            proc = subprocess.Popen(argv, cwd=str(where), env=env, stdin=subprocess.DEVNULL, stdout=sink,
                                    stderr=subprocess.STDOUT, **forge_proc.popen_group_kwargs())
            try:
                rc = proc.wait(timeout=limit)
            except subprocess.TimeoutExpired:
                rc = None
            finally:                      # its time is up, or forge itself was stopped
                if proc.poll() is None:
                    end(proc)
        images = collect(out, dest, commit)
        told = told_by(out)
        who = 'the hook' if way.by == 'hook' else 'the look at the page'
        if rc is None:
            status, reason = 'timeout', f'{who} ran past {limit:g}s and was stopped'
        elif rc != 0:
            status = 'unseen' if told.get('unseen') is True else 'failed'
            reason = told.get('reason') or f'{who} exited {rc}'
        elif not images:
            status, reason = 'failed', f'{who} wrote no PNG into its out dir'
        else:
            status = 'ok'
    except Exception as error:  # a capture never takes the run down
        reason = reason or f'{type(error).__name__}: {error}'
    finally:
        forge_look.end_all_of(work)
        with contextlib.suppress(OSError):
            forge_proc.remove_tree(work)
    trim(log)
    found = dict(status=status, reason=reason, images=images)
    if isinstance(told.get('loaded'), list) and way.by == 'files':
        found['loaded'] = [name for name in told['loaded'] if isinstance(name, str)][:500]
    return found


def end(proc: subprocess.Popen) -> None:
    """End a hook or a look before it is done. It has 15 seconds to end what it started: a look ends the project's server and
    the browser, which have process groups of their own."""
    for force in (False, True):
        forge_proc.kill_tree(proc.pid, force=force)
        with contextlib.suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=15)


def link_modules(checkout: Path, sources) -> list:
    """Link what npm installed for the parts of a project that have a package.json of their own (a web app in web/). -> the
    links it made."""
    made = []
    for name in forge_look.Folder(checkout).names:
        if name.endswith('/package.json'):
            there = Path(name).parent / 'node_modules'
            source = next((path / there for path in sources if (path / there).is_dir()), None)
            if source and not (checkout / there).exists():
                try:
                    forge_posix.link_folder(source, checkout / there)
                    made.append(there.as_posix())
                except OSError:
                    pass
    return made


def link_generated(checkout: Path, sources) -> list:
    """Link what else a review's snapshot gets: what the setup of the first of `sources` that has any made there, and what its
    .forge/review-links names (forge-review-links.py). -> the folders; a file is copied."""
    extra, made = script('forge-review-links').plan_extra, []
    for source in sources:
        for kind, name in extra(source, checkout) if source.is_dir() else ():
            with contextlib.suppress(OSError):
                if kind == 'LINK_DIR':
                    forge_posix.link_folder(source / name, checkout / name)
                    made.append(name)
                elif kind == 'LINK_FILE':
                    shutil.copy2(source / name, checkout / name)
        if made:
            break
    return made


def told_by(out: Path) -> dict:
    """What forge_look.py says of the look as a whole, also when a hook ends in it."""
    try:
        told = json.loads((out / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    if not isinstance(told, dict):
        return {}
    reason = told.get('reason')
    return dict(told, reason=forge_look.clean(reason, 400) if isinstance(reason, str) and reason.strip() else None)


def trim(log: Path) -> None:
    """Keep the last LOG_TAIL bytes of the hook's output."""
    try:
        if log.stat().st_size > LOG_TAIL:
            with log.open('rb') as handle:
                handle.seek(-LOG_TAIL, os.SEEK_END)
                tail = handle.read()
            log.write_bytes(b'...\n' + tail)
    except OSError:
        pass


def start(plan: Path, task: str, commit: str) -> int:
    """The cheap checks, then the capture in a process of its own that the scheduler never waits for."""
    if is_sub_plan(plan) or merged_way(plan, task, commit) is None:
        return 0
    try:
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), 'capture', str(plan), task, commit],
                         stdin=subprocess.DEVNULL, **forge_proc.popen_group_kwargs())
    except OSError as error:
        warn(f'screenshots for {task}: could not start the capture: {error}')
    return 0


# --- captures in the task's own loop (#272): the review's before/after, an implementer's capture round --

# A reference image in the `## Screens` section: `reference: <path> [— what it shows]`, or a Markdown image.
REFERENCE = re.compile(r'^\s*(?:[-*+]\s+)?reference:\s*(\S+)(?:\s+(?:—|–|-)\s*(.*\S))?\s*$', re.IGNORECASE)
IMAGE_LINK = re.compile(r'!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?\s*\)')
REF_SUFFIXES = {'.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg'}
JPEG_MAGIC = b'\xff\xd8\xff'
MAX_REFERENCES = 6
# What a review prompt attaches at most (after, then before, then references): images cost tokens.
MAX_ATTACHED = 12
# What a brief says when the look is the point; with UI files and no `## Screens`, `table` says so.
LOOK_WORDS = re.compile(r'\b(visible|visibly|glow|align(?:ed|ment)?|spacing|padding|margin|colou?rs?|contrast|'
                        r'looks?|layout|blur|shadow|opacity|font|icon|animation|responsive|pixel)\b', re.IGNORECASE)
CAPTURE_LINE = re.compile(r'^[ \t>*_`-]*FORGE_CAPTURE:[ \t]*(.*?)[ \t`*_]*$', re.MULTILINE)


def references_of(screens: str) -> list:
    """[(path, note)] the `## Screens` section names as reference images, in order, without repeats."""
    found, seen = [], set()
    for line in screens.splitlines():
        match = REFERENCE.match(line)
        pairs = [(match.group(1), match.group(2) or '')] if match else \
            [(m.group(2), m.group(1)) for m in IMAGE_LINK.finditer(line)]
        for path, note in pairs:
            path = path.strip().strip('`')
            if path and path not in seen:
                seen.add(path)
                found.append((path, note.strip()))
    return found[:MAX_REFERENCES]


def image_kind(data: bytes):
    if data.startswith(PNG_MAGIC):
        return 'png'
    if data.startswith(JPEG_MAGIC):
        return 'jpeg'
    return None


def reference_bytes(plan: Path, repo: Path, task: str, base: str, path: str):
    """(bytes, source) of a reference image, or (None, why). The task dir first (a board the planner put
    beside prompt.md), then the repository at the task's base. Never a path outside either, a link or a URL."""
    if '://' in path or path.startswith(('/', '\\', '~')) or re.match(r'^[A-Za-z]:', path):
        return None, 'only a path in the task dir or the repository is read'
    if Path(path).suffix.lower() not in REF_SUFFIXES:
        return None, 'a reference is a PNG or JPEG file'
    parts = Path(path).parts
    if '..' in parts:
        return None, 'a path with .. is not read'
    tdir = (plan / 'tasks' / task).resolve()
    local = plan / 'tasks' / task / path
    try:
        if not local.is_symlink() and local.is_file() and local.resolve().is_relative_to(tdir):
            if local.stat().st_size > MAX_BYTES:
                return None, 'larger than 20 MB'
            return local.read_bytes(), f'tasks/{task}/{path}'
    except (OSError, ValueError):
        pass
    if base and repo is not None:
        spec = f'{base}:{Path(path).as_posix()}'
        try:
            size = subprocess.run(['git', '-C', str(repo), 'cat-file', '-s', spec], capture_output=True, text=True,
                                  timeout=60)
            if size.returncode == 0:
                if int(size.stdout.strip() or 0) > MAX_BYTES:
                    return None, 'larger than 20 MB'
                blob = subprocess.run(['git', '-C', str(repo), 'cat-file', 'blob', spec], capture_output=True, timeout=60)
                if blob.returncode == 0:
                    return blob.stdout, f'{path} at {base[:12]}'
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    return None, 'not found in the task dir or in the repository at the task\'s base'


def copy_references(plan: Path, repo: Path, tasks, base: str, screens: str, dest: Path):
    """Copy the reference images of these tasks' briefs into dest; -> ([kept], [missing]) index entries."""
    kept, missing, used = [], [], set()
    for number, (path, note) in enumerate(references_of(screens), 1):
        for task in tasks:
            data, source = reference_bytes(plan, repo, task, base, path)
            if data is not None:
                break
        kind = image_kind(data) if data is not None else None
        if data is not None and kind is None:
            data, source = None, 'not a PNG or JPEG file'
        if data is None:
            missing.append(dict(path=path, reason=source))
            continue
        name = Path(path).name
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(png|jpe?g)', name, re.IGNORECASE) or name in used:
            name = f'reference-{number}.' + ('png' if kind == 'png' else 'jpg')
        used.add(name)
        try:
            dest.mkdir(parents=True, exist_ok=True)
            (dest / name).write_bytes(data)
        except OSError as error:
            missing.append(dict(path=path, reason=str(error)))
            continue
        kept.append(dict(file=name, path=path, source=source, note=note))
    return kept, missing


def described(image: dict) -> str:
    """`/ at 1280, default` from what the hook said of an image; empty when it said nothing."""
    where = str(image.get('route') or image.get('title') or '')
    if image.get('width') not in (None, ''):
        where = f'{where} at {image["width"]}' if where else f'width {image["width"]}'
    if image.get('state'):
        where = f'{where}, {image["state"]}' if where else str(image['state'])
    return where


def image_lines(folder: Path, images: list) -> list:
    return [f'  - {folder / item["file"]}' + (f' — {described(item)}' if described(item) else '') for item in images]


class Judged(NamedTuple):
    """A change that is reviewed, and where the pictures of it go."""
    name: str                     # the task's id; `final` for a whole run, `solo` for a run of one task
    repo: Path
    base: str
    commit: str
    run_dir: Path
    dest: Path
    this: str = 'this attempt'    # what it is, and what came before it, in the words of the review prompt
    origin: str = 'the task\'s base'
    attempt: str = ''
    deps: tuple = ()              # checkouts to take dependencies from, the best first
    tasks: tuple = ()             # whose folders can hold the brief's reference images; else the task `name`
    where: str = ''               # the repository's name, in a run of several


def notes_of(index: dict) -> list:
    """[(note, the pictures it is about, whether it was so before)] of the pictures after the change, each note once."""
    before = {note for image in (index.get('before') or {}).get('images') or [] for note in image.get('notes') or []}
    found = {}
    for image in (index.get('after') or {}).get('images') or []:
        for note in image.get('notes') or []:
            found.setdefault(note, []).append(image['file'])
    return [(note, files, note in before) for note, files in found.items()]


def opened(index: dict) -> str:
    return f'from its own server (`{index["start"]}`)' if index.get('start') else 'from its files'


def review_prompt(index: dict, dest: Path, screens: str, judged: Judged) -> str:
    """The review prompt's section on what forge captured of this change."""
    after, before, refs = index.get('after') or {}, index.get('before') or {}, index.get('references') or []
    if index['by'] == 'hook':
        lines = ["Screens: this task changes how something looks. Forge ran the repository's .forge/screenshots",
                 f'outside your sandbox, on {judged.this} and on its base, for what the brief\'s ## Screens section asks:']
    else:
        lines = ['Screens: forge opened the project\'s page in a browser, outside your sandbox, ' + opened(index) + ',',
                 f'with {judged.this} and without it' + (', for what the brief\'s ## Screens section asks:' if index['asked'] else
                                                         ': the start page, in a wide window and in a phone\'s.')]
    if index['asked']:
        lines += ['  | ' + line for line in screens.splitlines()] or ['  | (empty)']
    lines.append('')
    after_id, before_id = ('', '') if judged.name == 'solo' else (f' (commit {judged.commit[:12]})', f', {judged.base[:12]}')
    if after.get('images'):
        lines.append(f'After {judged.this}{after_id}:')
        lines += image_lines(dest / 'after', after['images'])
    else:
        lines.append(f'Forge could not capture {judged.this} ({after.get("reason") or "no image"}; see {dest / "after.log"}).')
        lines.append('Before it, the page did open: find out why it does not now.' if before.get('images') and index['by'] != 'hook'
                     else 'Review the code as usual: a missing capture is not a finding.')
    if before.get('images'):
        lines.append(f'Before it ({judged.origin}{before_id}):')
        lines += image_lines(dest / 'before', before['images'])
    elif after.get('images'):
        lines.append(f'No capture of the base ({before.get("reason") or "no image"}): judge the after images on their own.')
    lines += forge_frames.told([ref for ref in refs if ref.get('frame')], dest / 'reference')
    refs = [ref for ref in refs if not ref.get('frame')]
    if refs:
        lines.append('Reference images the brief gives (what it should look like):')
        lines += [f'  - {dest / "reference" / ref["file"]}' + (f' — {ref["note"]}' if ref.get('note') else '')
                  for ref in refs]
    for miss in index.get('missing_references') or []:
        lines.append(f'  (reference {miss["path"]} not shown: {miss["reason"]})')
    lines += note_lines(index)
    if after.get('images'):
        lines += ['',
                  'Look at the images: when your harness takes images they are attached to this prompt;',
                  'otherwise open each file with your file-reading tool, which shows an image. Judge the look',
                  'against the brief and the references, not only the code. Say in your reply what you see in',
                  'the after images. A finding about the look names the image and ends with evidence=seen.']
    return '\n'.join(lines) + '\n'


def note_lines(index: dict) -> list:
    """The prompt's lines on what stood out in the pictures; none where whoever took them says nothing of it."""
    images = (index.get('after') or {}).get('images') or []
    if not any('notes' in image for image in images):
        return []
    notes = notes_of(index)
    if not notes:
        return ['The browser found nothing in the way: a click reaches every button, link and field that forge tried on',
                'these pages, and there was no script error.'] if index['by'] != 'hook' else []
    lines = ['What stands out on them, as the browser tells it (forge asked it, for every button, link and field, what a',
             'click there lands on):'] if index['by'] != 'hook' else ['What stands out on them, says .forge/screenshots:']
    for note, files, already in notes:
        lines.append(f'  - {note} ({", ".join(files)}{"; it was so before, too" if already else ""})')
    return lines + ['Decide on each. A control that a person sees and cannot use, an error or a missing file is a finding with',
                    'evidence=seen, unless the brief means it so or it was so before. What a person would not notice is none.']


def unseen_prompt(reason: str, judged: Judged) -> str:
    return '\n'.join([
        f'Screens: nobody has seen what {judged.this} looks like. Forge could not open the page: {reason}.',
        'So follow in the code what a person does on it. For each button, link and field that the change adds or moves:',
        'does something lie over it, does a style around it turn clicks off (pointer-events), is what it needs loaded?',
        'Say in your reply that you did not see the page.']) + '\n'


def attach_list(index: dict, dest: Path) -> list:
    """The image files a harness that takes images gets, most useful first, at most MAX_ATTACHED."""
    files = [dest / 'after' / item['file'] for item in (index.get('after') or {}).get('images') or []]
    if files:
        refs = index.get('references') or []
        files += [dest / 'reference' / ref['file'] for ref in refs if ref.get('frame')]
        files += [dest / 'before' / item['file'] for item in (index.get('before') or {}).get('images') or []]
        files += [dest / 'reference' / ref['file'] for ref in refs if not ref.get('frame')]
    return [str(path) for path in files if path.is_file()][:MAX_ATTACHED]


def shows_nothing(index: dict, dest: Path, files) -> bool:
    """The change cannot be seen on these pictures: none of its files is on the page, or all is as it was before."""
    after, before = index['after'], index.get('before') or {}
    if after.get('status') != 'ok':
        return False
    if 'loaded' in after and not set(after['loaded']) & set(files):
        return True

    def seen(side: str, found: dict) -> list:
        return [(image['file'], image.get('notes'), (dest / side / image['file']).read_bytes()) for image in found['images']]
    return before.get('status') == 'ok' and seen('after', after) == seen('before', before)


def judge(judged: Judged, way, nobody, files, screens='') -> int:
    """Capture a change and its base for the review, outside every sandbox; print the prompt's section.

    Prints nothing (and leaves nothing) when nobody is to look at it. A review of the same commits made again reuses
    the captures. judged.dest holds after/, before/, reference/, index.json, prompt.txt and images.list (the files
    dispatch attaches with --image)."""
    dest, name = judged.dest, judged.name
    if way is None and nobody is None:
        if dest.is_dir() and not dest.is_symlink():
            shutil.rmtree(dest, ignore_errors=True)   # an earlier attempt's, from before the hook or section went
        return 0
    try:
        old = json.loads((dest / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    same = isinstance(old, dict) and (old.get('commit'), old.get('base')) == (judged.commit, judged.base)
    if way and same and old.get('status') not in ('running', 'unseen') and (old.get('by'), old.get('start')) == (way.by, way.start) \
            and (dest / 'prompt.txt').is_file():
        sys.stdout.write(read(dest / 'prompt.txt'))
        return 0
    index = dict(task=name, attempt=judged.attempt, commit=judged.commit, base=judged.base, status='running', reason=None,
                 offer=None, **(how(way) if way else dict(by=None, hook=None, start=None)), asked=bool(way and way.asked),
                 started=time.time(), ended=None, after={}, before={}, references=[], missing_references=[])
    try:
        if dest.is_symlink() or (dest.exists() and not dest.is_dir()):
            dest.unlink()
        shutil.rmtree(dest, ignore_errors=True)
        for side in ('after', 'before') if way else ():
            (dest / side).mkdir(parents=True, exist_ok=True)
        dest.mkdir(parents=True, exist_ok=True)
        write_index(dest, index)
    except OSError as error:
        warn(f'{name}: cannot write {dest}: {error}; the review goes on without screens')
        return 0
    text = look_twice(judged, way, files, index, screens) if way else ''
    if nobody or index['after'].get('status') == 'unseen':
        reason = nobody['why'] if nobody else index['after']['reason']
        offer = nobody['offer'] if nobody else forge_look.start_command(forge_look.Commit(judged.repo, judged.commit))
        for side in ('after', 'before'):
            shutil.rmtree(dest / side, ignore_errors=True)
        index.update(status='unseen', reason=reason, offer=offer, after={}, before={})
        ought = bool(nobody) or way.asked or bool(looks_like_ui(files))
        text = unseen_prompt(reason, judged) if ought else ''
        if ought:
            tell_once(judged.run_dir, reason, offer, judged.where)
    index['ended'] = time.time()
    try:
        (dest / 'prompt.txt').write_text(text, encoding='utf-8')
        (dest / 'images.list').write_text(''.join(path + '\n' for path in attach_list(index, dest)), encoding='utf-8')
        write_index(dest, index)
    except OSError:
        pass
    sys.stdout.write(text)
    return 0


def look_twice(judged: Judged, way: Way, files, index: dict, screens: str) -> str:
    """The captures after and before the change, into `index`. -> the prompt's section."""
    dest, name, number = judged.dest, judged.name, f' of attempt {judged.attempt}' if judged.attempt else ''
    with open(judged.run_dir / 'screenshots.lock', 'a+') as lock:
        forge_flock.flock(lock, forge_flock.LOCK_EX)   # one capture of a run at a time: each starts an app
        for side, sha in (('after', judged.commit), ('before', judged.base)):
            found = run_look(way, judged.repo, sha, files, dest / side, dest / f'{side}.log', side, name, judged.run_dir,
                             deps=judged.deps, extra_env={'FORGE_SCREENSHOTS_ATTEMPT': judged.attempt})
            index[side] = dict(found, commit=sha)
            if side == 'after' and found['status'] == 'unseen':
                return ''
            if side == 'after' and found['status'] != 'ok':
                warn(f'{name}: the review capture{number} {found["status"]}: {found["reason"]}; see {dest / "after.log"}'
                     ' (the review goes on without it)')
            if not way.asked and shows_nothing(index, dest, files):
                break
    index['status'] = index['after'].get('status') or 'failed'
    if not way.asked and shows_nothing(index, dest, files):
        for part in ('after', 'before'):
            shutil.rmtree(dest / part, ignore_errors=True)
        index.update(status='same', after={}, before={})
        return (f'Screens: forge opened the project\'s start page {opened(index)}, with {judged.this} and without it,\n'
                'in a wide window and in a phone\'s. It looks the same.\n') if looks_like_ui(files) else ''
    if way.asked:
        index['references'], index['missing_references'] = copy_references(
            judged.run_dir, judged.repo, judged.tasks or (name,), judged.base, screens, dest / 'reference')
    index['references'] += forge_frames.drawn(*asked_of(judged), judged.repo, judged.base,
                                              index['after'].get('images') or [], dest / 'reference', warn)
    count = len(index['after'].get('images') or [])
    if count:
        say(f'{name}: the review sees {count} capture{"" if count == 1 else "s"}{number}'
            f' ({len(index["before"].get("images") or [])} of its base): {dest}')
    new = [note for note, _files, already in notes_of(index) if not already]
    for note in new[:MAX_TOLD]:
        say(f'{name}: on the page: {note}')
    if len(new) > MAX_TOLD:
        say(f'{name}: on the page: {len(new) - MAX_TOLD} more, in {dest / "prompt.txt"}')
    return review_prompt(index, dest, screens, judged)


def asked_of(judged: Judged) -> tuple:
    """What was asked for of a change: the briefs of its tasks as one text, and the goal of their run."""
    briefs = [judged.run_dir / 'prompt.md'] if judged.name == 'solo' else \
        [judged.run_dir / 'tasks' / task / 'prompt.md' for task in judged.tasks or (judged.name,)]
    return '\n'.join(map(read, briefs)), read(judged.run_dir / 'goal.txt')


def tell_once(run_dir: Path, reason: str, offer, where: str = '') -> None:
    """Say in the run's output that nobody sees its pages, once for each reason."""
    line = f'nobody sees the pages of {where or "this run"} in {"the" if where else "its"} reviews: {reason}' \
           + (f'. `forge screens on`{" in " + where if where else ""} lets forge run `{offer}` for them, in a throwaway copy of the '
              'project' if offer else '')
    marker = run_dir / 'screens.unseen'
    if line not in read(marker).splitlines():
        try:
            with marker.open('a', encoding='utf-8', newline='\n') as handle:
                handle.write(line + '\n')
        except OSError:
            pass
        say(line)


def review(plan: Path, task: str, base: str, commit: str, attempt: str) -> int:
    """The captures for the review of one attempt of a task."""
    where, rows = forge_repos.of_task(plan, task), dict(tasks_of(plan))
    if not where.path or task not in rows:
        return 0
    repo = Path(where.path)
    section, changed = screens_section(read(plan / 'tasks' / task / 'prompt.md')), changed_files(repo, base, commit)
    way, nobody = way_to(repo, commit, section, changed)
    judged = Judged(task, repo, base, commit, plan, plan / 'tasks' / task / 'qa-screens', attempt=attempt, where=where.name,
                    deps=(worktree_of(plan, task), worktree_of(plan, '_integration', task)))
    return judge(judged, way, nobody, rows[task] if way and way.by == 'hook' else changed, section or '')


def together(judged: Judged, tasks) -> int:
    """The captures for a review of the work of several tasks: what each of them asks for, and the start page."""
    sections = [screens_section(read(judged.run_dir / 'tasks' / task / 'prompt.md')) for task in tasks]
    asked = [section for section in sections if section is not None]
    lines = dict.fromkeys(line for section in asked if not forge_look.wants_none(section)
                          for line in section.splitlines() if line.strip())
    changed = changed_files(judged.repo, judged.base, judged.commit)
    section = '\n'.join(lines) if lines else 'none' if asked and len(asked) == len(sections) else None
    way, nobody = way_to(judged.repo, judged.commit, section, changed)
    if way and way.by != 'hook' and lines and not any(route == '/' for route, _widths, _presses in forge_look.views_of(section)):
        way = way._replace(screens='- /\n' + section)
    return judge(judged._replace(tasks=tuple(tasks)), way, nobody, changed, way.screens if way else '')


def final(plan: Path, base: str, tip: str, out: Path, name: str = '') -> int:
    """The captures for the final review of a run, of one of its repositories where it has several."""
    repo = forge_repos.named(plan, name)
    if repo is None or not repo.path:
        return 0
    tasks = [task for task, _files in tasks_of(plan) if forge_repos.task_name(plan, task) == name]
    into, title = (out / 'repos' / name, f'final-{name}') if name else (out, 'final')
    return together(Judged(title, Path(repo.path), base, tip, plan, into / 'screens', 'the run\'s work', 'the run\'s base', where=name,
                           deps=(Path(read(repo.home / 'wt_root').strip() or '.') / '_integration',)), tasks)


def group(plan: Path, gid: str, base: str, commit: str) -> int:
    """The captures for the review of a group: its members on top of the integration branch."""
    folder = plan / 'groups' / gid
    rows = [line.split('\t') for line in read(folder / 'members.tsv').splitlines()]
    members = [row[1] for row in rows if len(row) > 1 and row[0] == rows[-1][0]]       # those of this round
    if not members or repo_of(plan, members[0]) is None:
        return 0
    return together(Judged(f'group-{gid}', repo_of(plan, members[0]), base, commit, plan, folder / 'screens', 'the group\'s work',
                           'the branch it goes into', where=forge_repos.task_name(plan, members[0]),
                           deps=(worktree_of(plan, f'_group-{gid}', members[0]), worktree_of(plan, '_integration', members[0]))),
                    members)


def solo(repo: Path, base: str, commit: str, run: Path) -> int:
    """The captures for the review of a run of one task; a request can hold a `## Screens` section of its own."""
    section, changed = screens_section(read(run / 'prompt.md')), changed_files(repo, base, commit)
    way, nobody = way_to(repo, commit, section, changed)
    judged = Judged('solo', repo, base, commit, run, run / 'screens', 'this change', 'where it started')
    return judge(judged, way, nobody, changed, section or '')


def offer(plan: Path, task: str) -> int:
    """The implementer prompt's paragraph on its one capture round; nothing without a `## Screens` section, or where
    nobody can take the pictures."""
    repo, rows = repo_of(plan, task), dict(tasks_of(plan))
    section = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
    if repo is None or task not in rows or section is None:
        return 0
    head = forge_look.git(worktree_of(plan, task), 'rev-parse', 'HEAD').strip() or 'HEAD'
    way = way_to(repo, head, section, rows[task])[0]
    if way is None:
        return 0
    print('Screens: this task changes how something looks (its brief has a ## Screens section), and your sandbox')
    print('may not let you start the app or a browser (listen EPERM). Forge can capture your change for you,')
    print('outside the sandbox, once in this attempt: when the work is ready to look at, end your reply with')
    print('one line')
    if way.by == 'hook':
        print('  FORGE_CAPTURE: <which screens, states and widths to show>')
        print('and stop. Forge captures your working tree with the repository\'s screenshot hook and sends you the')
    else:
        print('  FORGE_CAPTURE: </path> at <widths>, press "<the words on a button>"')
        print('and stop. Forge opens the page from your working tree in a browser, tries its buttons, and sends you the')
    print('images in this same session, so you can adjust by eye and then finish the attempt as usual.')
    print('The reviewer will also see before/after captures of what you commit.')
    return 0


def snapshot_commit(worktree: Path) -> str:
    """A commit holding the worktree as it is now (tracked and untracked files, not .forge/), made through a
    private index: the branch, the index and the files are untouched."""
    handle, index = tempfile.mkstemp(prefix='forge-capture-index.')
    os.close(handle); os.unlink(index)
    env = dict(os.environ, GIT_INDEX_FILE=index)
    def git(*args):
        return subprocess.run(forge_git.command('-C', worktree, '-c', 'user.name=forge', '-c', 'user.email=forge@local', *args),
                              env=env, check=True, capture_output=True, text=True, timeout=300).stdout.strip()
    try:
        forge_git.index_to_fill(worktree, index)
        git('add', '-A', '--', '.', ':(exclude).forge')
        tree = git('write-tree')
        return git('commit-tree', tree, '-p', 'HEAD', '-m', 'forge: capture request (not on any branch)')
    finally:
        try:
            os.unlink(index)
        except OSError:
            pass


def request(plan: Path, task: str, worktree: Path, attempt: str, last: Path) -> int:
    """An implementer's capture round: read its FORGE_CAPTURE line, capture its working tree, print the
    follow-up prompt. Exit 0 with the prompt (the capture may have failed: the prompt says so), 1 when
    there is nothing to do (no request, no hook or section, or this attempt already had its round)."""
    match = CAPTURE_LINE.search(read(last))
    repo, rows = repo_of(plan, task), dict(tasks_of(plan))
    section = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
    if match is None or repo is None or task not in rows or section is None:
        return 1
    dest = plan / 'tasks' / task / 'capture-request'
    try:
        old = json.loads((dest / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    if isinstance(old, dict) and str(old.get('attempt')) == str(attempt):
        return 1                                   # one round per attempt
    asked = match.group(1).strip()[:500]
    index = dict(task=task, attempt=attempt, request=asked, status='running', commit=None, reason=None,
                 started=time.time(), ended=None, images=[])
    try:
        clear(dest)
        write_index(dest, index)
    except OSError as error:
        warn(f'{task}: cannot write {dest}: {error}')
        return 1
    commit, way, found = None, None, dict(status='failed', reason=None, images=[])
    try:
        commit = snapshot_commit(worktree)
        way = way_to(repo, commit, section, rows[task])[0]
        found['reason'] = None if way else 'nobody can open it on this computer'
    except (OSError, subprocess.SubprocessError) as error:
        found['reason'] = f'could not snapshot the worktree: {error}'
    if way:
        if way.by != 'hook' and forge_look.views_of(asked):
            way = way._replace(screens=asked)
        with open(plan / 'screenshots.lock', 'a+') as lock:
            forge_flock.flock(lock, forge_flock.LOCK_EX)
            found = run_look(way, repo, commit, rows[task], dest, dest / 'hook.log', 'request', task, plan,
                             deps=[worktree, worktree_of(plan, '_integration', task)],
                             extra_env={'FORGE_SCREENSHOTS_REQUEST': asked, 'FORGE_SCREENSHOTS_ATTEMPT': str(attempt)})
        index.update(how(way))
    status, reason, images = found['status'], found['reason'], found['images']
    index.update(commit=commit, status=status, reason=reason, images=images, ended=time.time())
    try:
        write_index(dest, index)
    except OSError:
        pass
    if images:
        say(f'{task}: captured {len(images)} screen{"" if len(images) == 1 else "s"} the implementer asked for: {dest}')
        print(f'Forge captured your working tree for "{asked}"' + (' with the repository\'s screenshot hook:'
                                                                  if way.by == 'hook' else f', the page {opened(index)}:'))
        print('\n'.join(image_lines(dest, images)))
        for image in images:
            for note in image.get('notes') or []:
                print(f'  {image["file"]}: {note}')
        print('Open each image with your file-reading tool to see it. Adjust the work if it does not look as the')
        print('brief asks, then finish the attempt as usual. This was the attempt\'s only capture round: do not')
        print('ask for another one.')
    else:
        warn(f'{task}: the capture the implementer asked for {status}: {reason}; see {dest / "hook.log"}')
        print(f'Forge could not capture your working tree for "{asked}": {reason}.')
        print('Finish the attempt without the images; the reviewer will still see captures of what you commit')
        print('if they work then. This was the attempt\'s only capture round: do not ask for another one.')
    return 0


def plan_screens(plan: Path, repo: Path, name: str = '') -> dict:
    """How the reviews of this plan see its pages: forge_look.state, with `tasks`, the ones that are looked at (or ought
    to be, where nobody can), and `unasked`, UI tasks that the hook passes over for want of a `## Screens` section. `name` is
    the repository's, in a run of several: its own tasks are meant then."""
    state, tasks, unasked = forge_look.state(repo), [], []
    for task, files in tasks_of(plan):
        if forge_repos.task_name(plan, task) != name:
            continue
        section = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
        if section is not None:
            looked = not forge_look.wants_none(section)
        elif state['by'] == 'hook':
            looked, unasked = False, unasked + ([task] if looks_like_ui(files) else [])
        elif state['by']:
            looked = may_show(files, served=state['by'] == 'server')
        else:
            looked = state['pages'] and (bool(looks_like_ui(files)) or '.' in files)
        tasks += [task] if looked and not state['off'] else []
    return dict(state, tasks=tasks, unasked=unasked)


def table(plan: Path) -> int:
    """The approval table's lines: whose look the reviews see, and what is in the way where nobody can."""
    for repo in () if is_sub_plan(plan) else forge_repos.all_of(plan):
        if repo.path:
            table_of(plan, Path(repo.path), repo.name)
    return 0


def table_of(plan: Path, repo: Path, name: str) -> None:
    """`table` for one of the run's repositories; `name` is empty where it has one."""
    hook_of(repo, quiet=True)
    found = plan_screens(plan, repo, name)
    tasks, of = ', '.join(found['tasks']), name and name + ': '
    if found['by'] == 'hook':
        if tasks:
            print(f'screenshots: {of}{HOOK} captures {tasks} after each merges and for their reviews'
                  ' (their ## Screens); never changes a result')
        else:
            print(f'screenshots: {of}{HOOK} is there, but no task has a ## Screens section, so nothing is captured')
        named = [task + (' (its brief talks about how it looks)' if LOOK_WORDS.search(read(plan / 'tasks' / task / 'prompt.md'))
                         else '') for task in found['unasked']]
        if named:
            print(f'screenshots: {of}{", ".join(named)} touch UI files but have no ## Screens section in tasks/<id>/prompt.md;'
                  ' add one (routes, states, widths) so their reviewers see them and you see them when they merge')
    elif found['by'] and tasks:
        start = f'started with `{found["start"]}` in a throwaway copy' if found['start'] else 'from its files'
        print(f'screens: {of}forge opens the page, {start}, and tries its buttons for the reviews of {tasks}')
    elif tasks:
        print(f'screens: {of}nobody sees this project\'s pages in the reviews of {tasks}: {found["why"]}'
              + (f'. `forge screens on`{" in " + name if name else ""} lets forge run `{found["offer"]}` for them, in a throwaway '
                 'copy of the project' if found['offer'] else ''))


def report(plan: Path) -> int:
    """What a person should know at the end of a run: what stood out on the pages of the merged tasks when they were
    reviewed, and why nobody saw any."""
    lines = []
    for task, _files in tasks_of(plan):
        folder = plan / 'tasks' / task
        try:
            index = json.loads((folder / 'qa-screens' / 'index.json').read_text(encoding='utf-8'))
            new = [note for note, _files, already in notes_of(index) if not already] if (folder / 'merged').exists() else []
        except (OSError, ValueError, AttributeError, KeyError, TypeError):
            continue
        lines += [f'  {task}  {note}' for note in new[:MAX_TOLD]]
        lines += [f'  {task}  {len(new) - MAX_TOLD} more, in {folder / "qa-screens" / "prompt.txt"}'] if len(new) > MAX_TOLD else []
    if lines:
        print('on the pages of the merged work (its reviewers were told):', *lines, '', sep='\n')
    unseen = read(plan / 'screens.unseen').strip()
    if unseen:
        print(unseen, '', sep='\n')
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-screenshots.py', description=__doc__.split('\n')[0])
    sub = parser.add_subparsers(dest='command', required=True)
    for name in ('start', 'capture'):
        cmd = sub.add_parser(name)
        cmd.add_argument('plan', type=Path)
        cmd.add_argument('task')
        cmd.add_argument('commit')
    for name in ('table', 'report'):
        sub.add_parser(name).add_argument('plan', type=Path)
    for command, names in (('review', ('plan', 'task', 'base', 'commit', 'attempt')), ('group', ('plan', 'task', 'base', 'commit')),
                           ('final', ('plan', 'base', 'commit', 'out')), ('solo', ('repo', 'base', 'commit', 'run'))):
        cmd = sub.add_parser(command)
        for name in names:
            cmd.add_argument(name, type=Path if name in ('plan', 'out', 'repo', 'run') else str)
        if command == 'final':
            cmd.add_argument('name', nargs='?', default='', help='which repository, in a run of several')
    cmd = sub.add_parser('offer')
    cmd.add_argument('plan', type=Path)
    cmd.add_argument('task')
    cmd = sub.add_parser('request')
    cmd.add_argument('plan', type=Path)
    cmd.add_argument('task')
    cmd.add_argument('worktree', type=Path)
    cmd.add_argument('attempt')
    cmd.add_argument('--last', type=Path, required=True, help="the implementer's final message (dwarf.last)")
    args = parser.parse_args(argv)
    if args.command in ('table', 'report'):
        return (table if args.command == 'table' else report)(args.plan)
    if '/' in getattr(args, 'task', 'final') or getattr(args, 'task', 'final') in ('', '.', '..'):
        print('forge-screenshots.py: a task id is needed', file=sys.stderr)
        return 2
    if args.command == 'offer':
        return offer(args.plan, args.task)
    if args.command == 'request':
        return request(args.plan, args.task, args.worktree, args.attempt, args.last)
    shas = (args.base, args.commit) if hasattr(args, 'base') else (args.commit,)
    if not all(re.fullmatch(r'[0-9a-f]{7,64}', sha) for sha in shas):
        print('forge-screenshots.py: a task id and a commit sha are needed', file=sys.stderr)
        return 2
    if args.command == 'review':
        return review(args.plan, args.task, args.base, args.commit, args.attempt)
    if args.command == 'group':
        return group(args.plan, args.task, args.base, args.commit)
    if args.command == 'final':
        return final(args.plan, args.base, args.commit, args.out, args.name)
    if args.command == 'solo':
        return solo(args.repo, args.base, args.commit, args.run)
    return (start if args.command == 'start' else capture)(args.plan, args.task, args.commit)


if __name__ == '__main__':
    forge_look.run(main)
