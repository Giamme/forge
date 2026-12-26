#!/usr/bin/env python3
"""Screenshots of a UI task as soon as it merges (#267), so a person can react while the run goes on.

    forge-screenshots.py start   PLAN TASK COMMIT   capture in the background, detached; returns at once
    forge-screenshots.py capture PLAN TASK COMMIT   the capture itself, in the foreground
    forge-screenshots.py table   PLAN               the approval table's lines (nothing without a hook)
    forge-screenshots.py review  PLAN TASK BASE COMMIT ATTEMPT
                                 the review's captures of an attempt and its base (#272), in the foreground;
                                 prints the review prompt's section
    forge-screenshots.py offer   PLAN TASK          the implementer prompt's paragraph on its capture round
    forge-screenshots.py request PLAN TASK WORKTREE ATTEMPT --last dwarf.last
                                 an implementer's FORGE_CAPTURE round: capture its working tree, print the
                                 follow-up prompt (exit 1 when there is nothing to do)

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

The same hook serves the task's own loop (#272). Before the review, `review` captures the attempt's
commit and its base (FORGE_SCREENSHOTS_PHASE after and before; `merged` after a merge, `request` for
an implementer's round) into tasks/<id>/qa-screens/, with the reference images the `## Screens`
section names (`reference: <path> — note`, or a Markdown image; read from the task dir or from the
repository at the task's base). The reviewer gets the images and judges the look. An implementer
whose reply ends in `FORGE_CAPTURE: <states>` gets one capture of its working tree per attempt
(FORGE_SCREENSHOTS_REQUEST holds what it asked), in the same session.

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
import forge_git  # noqa: E402
import forge_posix  # noqa: E402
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
    forge_posix.replace(tmp, dest / 'index.json')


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
    log = dest / 'hook.log'
    status, reason, index['images'] = run_hook(plan, repo, hook, task, commit, files, screens, dest, log, 'merged')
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


def run_hook(plan, repo, hook, task, commit, files, screens, dest, log, phase, extra_env=None):
    """Run the hook once on `commit`, in a throwaway export, and keep its PNGs in `dest`.

    -> (status, reason, images): status ok, failed or timeout. `phase` is FORGE_SCREENSHOTS_PHASE: merged
    (#267), before or after (the review's captures, #272) or request (an implementer's capture round).
    Never raises: a capture never takes the run down."""
    work = Path(tempfile.mkdtemp(prefix='forge-screens-'))
    status, reason, images = 'failed', None, []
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
                   FORGE_SCREENSHOTS_RUN_DIR=str(plan), FORGE_SCREENSHOTS_PHASE=phase, **(extra_env or {}))
        argv = [str(hook), task, str(checkout), str(out), *files]
        if forge_proc.IS_WINDOWS:
            argv = forge_proc.held(forge_proc.bash_cmd(*argv))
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
        images = collect(out, dest, commit)
        if rc is None:
            status, reason = 'timeout', f'the hook ran past {limit:g}s and was stopped'
        elif rc != 0:
            status, reason = 'failed', f'the hook exited {rc}'
        elif not images:
            status, reason = 'failed', 'the hook wrote no PNG into its out dir'
        else:
            status = 'ok'
    except Exception as error:  # a capture never takes the run down
        reason = reason or f'{type(error).__name__}: {error}'
    finally:
        shutil.rmtree(work, ignore_errors=True)
    trim(log)
    return status, reason, images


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


def copy_references(plan: Path, repo: Path, task: str, base: str, screens: str, dest: Path):
    """Copy the brief's reference images into dest; -> ([kept], [missing]) index entries."""
    kept, missing, used = [], [], set()
    for number, (path, note) in enumerate(references_of(screens), 1):
        data, source = reference_bytes(plan, repo, task, base, path)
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


def screens_ready(plan: Path, task: str):
    """(repo, hook, screens, files) when the task's look is captured (a hook and a `## Screens`), else None."""
    repo = repo_of(plan)
    rows = dict(tasks_of(plan))
    if repo is None or task not in rows:
        return None
    hook = hook_of(repo, quiet=True)
    screens = screens_section(read(plan / 'tasks' / task / 'prompt.md'))
    if hook is None or screens is None:
        return None
    return repo, hook, screens, rows[task]


def review_prompt(index: dict, dest: Path, screens: str) -> str:
    """The review prompt's section on what forge captured for this attempt."""
    after, before, refs = index.get('after') or {}, index.get('before') or {}, index.get('references') or []
    lines = ["Screens: this task changes how something looks. Forge ran the repository's .forge/screenshots",
             'outside your sandbox, on this attempt and on its base, for what the brief\'s ## Screens section asks:']
    lines += ['  | ' + line for line in screens.splitlines()] or ['  | (empty)']
    lines.append('')
    if after.get('images'):
        lines.append(f'After this attempt (commit {str(index.get("commit"))[:12]}):')
        lines += image_lines(dest / 'after', after['images'])
    else:
        lines.append(f'Forge could not capture this attempt ({after.get("reason") or "no image"}; see {dest / "after.log"}).')
        lines.append('Review the code as usual: a missing capture is not a finding.')
    if before.get('images'):
        lines.append(f'Before it (the task\'s base, {str(index.get("base"))[:12]}):')
        lines += image_lines(dest / 'before', before['images'])
    elif after.get('images'):
        lines.append(f'No capture of the base ({before.get("reason") or "no image"}): judge the after images on their own.')
    if refs:
        lines.append('Reference images the brief gives (what it should look like):')
        lines += [f'  - {dest / "reference" / ref["file"]}' + (f' — {ref["note"]}' if ref.get('note') else '')
                  for ref in refs]
    for miss in index.get('missing_references') or []:
        lines.append(f'  (reference {miss["path"]} not shown: {miss["reason"]})')
    if after.get('images'):
        lines += ['',
                  'Look at the images: when your harness takes images they are attached to this prompt;',
                  'otherwise open each file with your file-reading tool, which shows an image. Judge the look',
                  'against the brief and the references, not only the code. Say in your reply what you see in',
                  'the after images. A finding about the look names the image and ends with evidence=seen.']
    return '\n'.join(lines) + '\n'


def attach_list(index: dict, dest: Path) -> list:
    """The image files a harness that takes images gets, most useful first, at most MAX_ATTACHED."""
    files = [dest / 'after' / item['file'] for item in (index.get('after') or {}).get('images') or []]
    if files:
        files += [dest / 'before' / item['file'] for item in (index.get('before') or {}).get('images') or []]
        files += [dest / 'reference' / ref['file'] for ref in index.get('references') or []]
    return [str(path) for path in files if path.is_file()][:MAX_ATTACHED]


def review(plan: Path, task: str, base: str, commit: str, attempt: str) -> int:
    """Capture this attempt and its base for the review, outside every sandbox; print the prompt's section.

    Prints nothing (and leaves nothing) without a hook and a `## Screens` section. A QA-only resume of the
    same commit reuses the captures. tasks/<id>/qa-screens/ holds after/, before/, reference/,
    index.json, prompt.txt and images.list (the files dispatch attaches with --image)."""
    ready = screens_ready(plan, task)
    dest = plan / 'tasks' / task / 'qa-screens'
    if ready is None:
        if dest.is_dir() and not dest.is_symlink():
            shutil.rmtree(dest, ignore_errors=True)   # an earlier attempt's, from before the hook or section went
        return 0
    repo, hook, screens, files = ready
    if hook is None:
        return 0
    try:
        old = json.loads((dest / 'index.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        old = {}
    if (isinstance(old, dict) and old.get('commit') == commit and old.get('base') == base and old.get('status') != 'running'
            and (dest / 'prompt.txt').is_file()):
        sys.stdout.write(read(dest / 'prompt.txt'))
        return 0
    index = dict(task=task, attempt=attempt, commit=commit, base=base, status='running', hook=str(hook),
                 started=time.time(), ended=None, after={}, before={}, references=[], missing_references=[])
    try:
        if dest.is_symlink() or (dest.exists() and not dest.is_dir()):
            dest.unlink()
        shutil.rmtree(dest, ignore_errors=True)
        for sub in ('after', 'before'):
            (dest / sub).mkdir(parents=True, exist_ok=True)
        write_index(dest, index)
    except OSError as error:
        warn(f'{task}: cannot write {dest}: {error}; the review goes on without screens')
        return 0
    with open(plan / 'screenshots.lock', 'a+') as lock:
        forge_flock.flock(lock, forge_flock.LOCK_EX)   # one capture of a run at a time: each starts an app
        for phase, sha in (('after', commit), ('before', base)):
            status, reason, images = run_hook(plan, repo, hook, task, sha, files, screens, dest / phase,
                                              dest / f'{phase}.log', phase, {'FORGE_SCREENSHOTS_ATTEMPT': str(attempt)})
            index[phase] = dict(status=status, reason=reason, commit=sha, images=images)
            if phase == 'after' and status != 'ok':
                warn(f'{task}: the review capture of attempt {attempt} {status}: {reason}; see {dest / "after.log"}'
                     ' (the review goes on without it)')
    index['references'], index['missing_references'] = copy_references(plan, repo, task, base, screens, dest / 'reference')
    index.update(status=index['after'].get('status') or 'failed', ended=time.time())
    text = review_prompt(index, dest, screens)
    try:
        (dest / 'prompt.txt').write_text(text, encoding='utf-8')
        (dest / 'images.list').write_text(''.join(path + '\n' for path in attach_list(index, dest)), encoding='utf-8')
        write_index(dest, index)
    except OSError:
        pass
    count = len(index['after'].get('images') or [])
    if count:
        say(f'{task}: the review sees {count} capture{"" if count == 1 else "s"} of attempt {attempt}'
            f' ({len(index["before"].get("images") or [])} of its base): {dest}')
    sys.stdout.write(text)
    return 0


def offer(plan: Path, task: str) -> int:
    """The implementer prompt's paragraph on its one capture round; nothing without a hook and a ## Screens."""
    ready = screens_ready(plan, task)
    if ready is None or ready[1] is None:
        return 0
    print('Screens: this task changes how something looks (its brief has a ## Screens section), and your sandbox')
    print('may not let you start the app or a browser (listen EPERM). Forge can capture your change for you,')
    print('outside the sandbox, once in this attempt: when the work is ready to look at, end your reply with')
    print('one line')
    print('  FORGE_CAPTURE: <which screens, states and widths to show>')
    print('and stop. Forge captures your working tree with the repository\'s screenshot hook and sends you the')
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
    ready = screens_ready(plan, task)
    if match is None or ready is None or ready[1] is None:
        return 1
    repo, hook, screens, files = ready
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
    try:
        commit = snapshot_commit(worktree)
    except (OSError, subprocess.SubprocessError) as error:
        commit, status, reason, images = None, 'failed', f'could not snapshot the worktree: {error}', []
    if commit:
        with open(plan / 'screenshots.lock', 'a+') as lock:
            forge_flock.flock(lock, forge_flock.LOCK_EX)
            status, reason, images = run_hook(plan, repo, hook, task, commit, files, screens, dest, dest / 'hook.log',
                                              'request', {'FORGE_SCREENSHOTS_REQUEST': asked,
                                                          'FORGE_SCREENSHOTS_ATTEMPT': str(attempt)})
    index.update(commit=commit, status=status, reason=reason, images=images, ended=time.time())
    try:
        write_index(dest, index)
    except OSError:
        pass
    if images:
        say(f'{task}: captured {len(images)} screen{"" if len(images) == 1 else "s"} the implementer asked for: {dest}')
        print(f'Forge captured your working tree for "{asked}" with the repository\'s screenshot hook:')
        print('\n'.join(image_lines(dest, images)))
        print('Open each image with your file-reading tool to see it. Adjust the work if it does not look as the')
        print('brief asks, then finish the attempt as usual. This was the attempt\'s only capture round: do not')
        print('ask for another one.')
    else:
        warn(f'{task}: the capture the implementer asked for {status}: {reason}; see {dest / "hook.log"}')
        print(f'Forge could not capture your working tree for "{asked}": {reason}.')
        print('Finish the attempt without the images; the reviewer will still see captures of what you commit')
        print('if they work then. This was the attempt\'s only capture round: do not ask for another one.')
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
        prompt = read(plan / 'tasks' / task / 'prompt.md')
        if screens_section(prompt) is not None:
            wanted.append(task)
        elif looks_like_ui(files):
            suggest.append(task + (' (its brief talks about how it looks)' if LOOK_WORDS.search(prompt) else ''))
    if wanted:
        print(f'screenshots: {HOOK} captures {", ".join(wanted)} after each merges and for their reviews'
              ' (their ## Screens); never changes a result')
    else:
        print(f'screenshots: {HOOK} is there, but no task has a ## Screens section, so nothing is captured')
    if suggest:
        print(f'screenshots: {", ".join(suggest)} touch UI files but have no ## Screens section in tasks/<id>/prompt.md;'
              ' add one (routes, states, widths) so their reviewers see them and you see them when they merge')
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
    cmd = sub.add_parser('review')
    for name in ('plan', 'task', 'base', 'commit', 'attempt'):
        cmd.add_argument(name, type=Path if name == 'plan' else str)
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
    if args.command == 'table':
        return table(args.plan)
    if '/' in args.task or args.task in ('', '.', '..'):
        print('forge-screenshots.py: a task id is needed', file=sys.stderr)
        return 2
    if args.command == 'offer':
        return offer(args.plan, args.task)
    if args.command == 'request':
        return request(args.plan, args.task, args.worktree, args.attempt, args.last)
    shas = (args.base, args.commit) if args.command == 'review' else (args.commit,)
    if not all(re.fullmatch(r'[0-9a-f]{7,64}', sha) for sha in shas):
        print('forge-screenshots.py: a task id and a commit sha are needed', file=sys.stderr)
        return 2
    if args.command == 'review':
        return review(args.plan, args.task, args.base, args.commit, args.attempt)
    return (start if args.command == 'start' else capture)(args.plan, args.task, args.commit)


if __name__ == '__main__':
    sys.exit(main())
