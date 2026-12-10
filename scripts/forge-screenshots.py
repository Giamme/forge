#!/usr/bin/env python3
"""Screenshots of a UI task as soon as it merges (#267), so a person can react while the run goes on.

    forge-screenshots.py start   PLAN TASK COMMIT   capture in the background, detached; returns at once
    forge-screenshots.py capture PLAN TASK COMMIT   the capture itself, in the foreground
    forge-screenshots.py table   PLAN               the approval table's lines (nothing without a hook)

Opt-in twice: the repository provides the hook, an executable `.forge/screenshots` in the run's repo,
and a task asks for it with a `## Screens` section in its `tasks/<id>/prompt.md` (the routes, states
and widths that show its change). Without both, nothing happens.

After a task merges onto the integration branch, `merge_task` calls `start`: the capture runs on
the merged commit (so the screens include the work merged before it), in a throwaway export of
that commit, detached from the scheduler, one capture of a run at a time. The hook is called as

    .forge/screenshots <task id> <checkout> <out dir> [<declared file>...]

with the checkout as its working directory and FORGE_SCREENSHOTS_TASK, _CHECKOUT, _OUT, _COMMIT,
_FILES (one per line), _SCREENS (a file holding the `## Screens` section) and _RUN_DIR in its
environment. It starts the app and writes PNGs into the out dir, and may write `index.json` there
(a list of {"file", "route", "width", "state"}). forge keeps the PNGs in `tasks/<id>/screenshots/`
with an `index.json` (status, commit, the images and what the hook said of each) and the hook's
output in `hook.log`, and prints one line: `forge: screenshots for <id>: <dir>`.

A hook that fails, writes no PNG, or runs past FORGE_SCREENSHOTS_TIMEOUT seconds (600) is reported
once as a warning. It never changes a task's status or the run's verdict, and this script always
exits 0 except on usage errors (2).
"""
from __future__ import annotations

import argparse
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

SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
import forge_flock  # noqa: E402
import forge_proc  # noqa: E402

HOOK = Path('.forge') / 'screenshots'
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


def repo_of(plan: Path):
    text = read(plan / 'repo').strip()
    return Path(text) if text else None


# --- capture ------------------------------------------------------------------------------------

def fail_first():
    """forge-fail-first.py's export (a private-index checkout, dependency dirs linked)."""
    spec = importlib.util.spec_from_file_location('forge_fail_first', SCRIPTS / 'forge-fail-first.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def timeout_s() -> float:
    try:
        return max(1.0, float(os.environ.get('FORGE_SCREENSHOTS_TIMEOUT') or 600))
    except ValueError:
        return 600.0


def hook_index(out: Path) -> dict:
    """file name -> what the hook said of it (route, width, state, title), from its own index.json."""
    try:
        raw = json.loads((out / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    items = raw.get('images') if isinstance(raw, dict) else raw
    said = {}
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and isinstance(item.get('file'), str):
            said[Path(item['file']).name] = {key: item[key] for key in ('route', 'width', 'state', 'title')
                                            if isinstance(item.get(key), (str, int, float)) and not isinstance(item.get(key), bool)}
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
    os.replace(tmp, dest / 'index.json')


def clear(dest: Path) -> None:
    """Empty the task's screenshots dir of an earlier capture (only what forge put there)."""
    if dest.is_symlink() or (dest.exists() and not dest.is_dir()):
        dest.unlink()
    dest.mkdir(parents=True, exist_ok=True)
    for item in dest.iterdir():
        if item.is_file() or item.is_symlink():
            item.unlink()


def capture(plan: Path, task: str, commit: str) -> int:
    repo = repo_of(plan)
    rows = dict(tasks_of(plan))
    if repo is None or task not in rows:
        return 0
    hook = hook_of(repo)
    screens = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
    if hook is None or screens is None:
        return 0
    dest = plan / 'tasks' / task / 'screenshots'
    with open(plan / 'screenshots.lock', 'a+') as lock:
        forge_flock.flock(lock, forge_flock.LOCK_EX)   # one capture of a run at a time: each starts an app
        return capture_locked(plan, repo, hook, task, commit, rows[task], screens, dest)


def capture_locked(plan, repo, hook, task, commit, files, screens, dest) -> int:
    started = time.time()
    index = dict(task=task, commit=commit, status='running', reason=None, hook=str(hook),
                 started=started, ended=None, images=[])
    try:
        clear(dest)
        write_index(dest, index)
    except OSError as error:
        warn(f'screenshots for {task}: cannot write {dest}: {error}')
        return 0
    work = Path(tempfile.mkdtemp(prefix='forge-screens-'))
    log = dest / 'hook.log'
    status, reason = 'failed', None
    try:
        checkout, out = work / 'checkout', work / 'out'
        out.mkdir()
        ff = fail_first()
        # Dependencies are not in the tree: linked from the integration worktree when it has them, else the repo.
        int_wt = Path(read(plan / 'wt_root').strip() or '.') / '_integration'
        deps = int_wt if any((int_wt / name).is_dir() for name in ff.DEP_DIRS) else repo
        try:
            ff.export(repo, commit, checkout, deps_from=deps)
        except (subprocess.SubprocessError, OSError) as error:
            reason = f'could not check out {commit[:12]}: {error}'
            raise
        (work / 'screens.md').write_text(screens + '\n', encoding='utf-8')
        env = dict(os.environ, FORGE_SCREENSHOTS_TASK=task, FORGE_SCREENSHOTS_CHECKOUT=str(checkout),
                   FORGE_SCREENSHOTS_OUT=str(out), FORGE_SCREENSHOTS_COMMIT=commit,
                   FORGE_SCREENSHOTS_FILES='\n'.join(files), FORGE_SCREENSHOTS_SCREENS=str(work / 'screens.md'),
                   FORGE_SCREENSHOTS_RUN_DIR=str(plan))
        argv = [str(hook), task, str(checkout), str(out), *files]
        if forge_proc.IS_WINDOWS:
            argv = forge_proc.bash_cmd(*argv)
        limit = timeout_s()
        with open(log, 'wb') as sink:
            proc = subprocess.Popen(argv, cwd=str(checkout), env=env, stdin=subprocess.DEVNULL, stdout=sink,
                                    stderr=subprocess.STDOUT, **forge_proc.popen_group_kwargs())
            try:
                rc = proc.wait(timeout=limit)
            except subprocess.TimeoutExpired:
                rc = None
                forge_proc.kill_tree(proc.pid)
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    forge_proc.kill_tree(proc.pid, force=True)
                    proc.wait()
        index['images'] = collect(out, dest, commit)
        if rc is None:
            status, reason = 'timeout', f'the hook ran past {limit:g}s and was stopped'
        elif rc != 0:
            status, reason = 'failed', f'the hook exited {rc}'
        elif not index['images']:
            status, reason = 'failed', 'the hook wrote no PNG into its out dir'
        else:
            status = 'ok'
    except Exception as error:  # a capture never takes the run down
        reason = reason or f'{type(error).__name__}: {error}'
    finally:
        shutil.rmtree(work, ignore_errors=True)
    trim(log)
    index.update(status=status, reason=reason, ended=time.time())
    try:
        write_index(dest, index)
    except OSError:
        pass
    count = len(index['images'])
    if status == 'ok':
        say(f'screenshots for {task}: {dest} ({count} image{"" if count == 1 else "s"})')
    else:
        kept = f'; {count} image{"" if count == 1 else "s"} kept' if count else ''
        warn(f'screenshots for {task} failed: {reason}{kept}; see {log} (the task stays MERGED)')
    return 0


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
    if is_sub_plan(plan):
        return 0
    repo = repo_of(plan)
    if repo is None or hook_of(repo) is None:
        return 0
    if screens_section(read(plan / 'tasks' / task / 'prompt.md')) is None:
        return 0
    try:
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), 'capture', str(plan), task, commit],
                         stdin=subprocess.DEVNULL, **forge_proc.popen_group_kwargs())
    except OSError as error:
        warn(f'screenshots for {task}: could not start the capture: {error}')
    return 0


def table(plan: Path) -> int:
    """The approval table's lines: who is captured after merging, and who looks like UI but is not."""
    if is_sub_plan(plan):
        return 0
    repo = repo_of(plan)
    if repo is None or hook_of(repo, quiet=True) is None:
        return 0
    wanted, suggest = [], []
    for task, files in tasks_of(plan):
        if screens_section(read(plan / 'tasks' / task / 'prompt.md')) is not None:
            wanted.append(task)
        elif looks_like_ui(files):
            suggest.append(task)
    if wanted:
        print(f'screenshots: {HOOK} captures {", ".join(wanted)} after each merges (their ## Screens); never changes a result')
    else:
        print(f'screenshots: {HOOK} is there, but no task has a ## Screens section, so nothing is captured')
    if suggest:
        print(f'screenshots: {", ".join(suggest)} touch UI files but have no ## Screens section in tasks/<id>/prompt.md;'
              ' add one (routes, states, widths) to see them when they merge')
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge-screenshots.py', description=__doc__.split('\n')[0])
    sub = parser.add_subparsers(dest='command', required=True)
    for name in ('start', 'capture'):
        cmd = sub.add_parser(name)
        cmd.add_argument('plan', type=Path)
        cmd.add_argument('task')
        cmd.add_argument('commit')
    sub.add_parser('table').add_argument('plan', type=Path)
    args = parser.parse_args(argv)
    if args.command == 'table':
        return table(args.plan)
    if not re.fullmatch(r'[0-9a-f]{7,64}', args.commit) or '/' in args.task or args.task in ('', '.', '..'):
        print('forge-screenshots.py: a task id and a commit sha are needed', file=sys.stderr)
        return 2
    return (start if args.command == 'start' else capture)(args.plan, args.task, args.commit)


if __name__ == '__main__':
    sys.exit(main())
