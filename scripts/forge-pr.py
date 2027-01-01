#!/usr/bin/env python3
"""forge pr [RUN_DIR] [--repo DIR] [--base BRANCH] [--head BRANCH] [--title T] [--texts] [--paths] [--out FILE] [--create]

A draft pull-request description for a finished forge run, written from what the run recorded: the goal,
which tasks merged and which did not, who implemented and reviewed each, the verification status, the
final review and its open findings, and the integration branch. It is printed on stdout (a suggested
title goes to stderr), so it can be read, edited or piped: `forge pr | gh pr create --draft --body-file -`.

With no RUN_DIR it describes the newest run of the current repo (the Git top level, or --repo) that is
not still running. A run still running is refused: describe it once it ends.

A run in several repositories has a description for each one that it changed, with that one's tasks, checks and findings and
the names of the others. RUN_DIR prints them all, one below the other, and --create opens a draft in each; `--repo DIR` (or its
name in the run) picks one, and with no RUN_DIR it is the one that you are in.

What could be private stays out, as in `forge ui export`: the request, the prompts and the deferrals
(--texts adds the request and the deferrals) and local paths, which are reduced to their last
component (--paths keeps them). Finding headlines, task titles and the goal are kept, so read the
body before it goes anywhere public.

`--create` is the only thing here that does more than print: it runs `gh pr create --draft` in the repo
with that body, on the run's integration branch (forge/<run id>-integration, or --head). It never
pushes: the branch must already have an upstream (git push -u origin <branch>), and gh must be signed in.
Without --create nothing is written and neither gh nor the network is used (--out FILE writes the body
to a file). Exit status: 0 done, 1 gh failed, 2 usage or nothing to describe.
"""
from __future__ import annotations

import argparse
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

SKILL = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SKILL / 'scripts'))
sys.path.insert(0, str(SKILL / 'ui'))

import forge_posix  # noqa: E402
import forge_registry  # noqa: E402
import forge_repos  # noqa: E402
from forge_ui import reader  # noqa: E402

DONE = {'MERGED', 'PASS', 'NOCHANGES'}
SETTLED = DONE | {'FAIL', 'ERROR', 'CONFLICT', 'INFRA', 'TIMEOUT', 'INVALIDATED', 'INTERRUPTED', 'UNKNOWN', 'BLOCKED'}
MAX_FINDINGS = 20
TITLE_MAX = 72


def load_runs():
    """forge-runs.py's repo lookup and registry reader, so every command agrees on which runs a repo has."""
    spec = importlib.util.spec_from_file_location('forge_runs', SKILL / 'scripts' / 'forge-runs.py')
    module = importlib.util.module_from_spec(spec)
    sys.modules.setdefault('forge_runs', module)
    spec.loader.exec_module(module)
    return module


def unfinished(summary: dict) -> list:
    """Task statuses that mean the run is still going (a failed task is finished, and reported as failed)."""
    return sorted({t['status'] for t in summary.get('task_statuses') or [] if t['status'] not in SETTLED})


def newest_finished(repo: Path, runs) -> Path | None:
    best = None
    for path, source in reader.discover(plans=runs.registered(forge_registry.runs_registry(repo)), registry=False):
        try:
            summary = reader.summarize(path, source)
        except Exception:
            continue
        if summary.get('kind') != 'plan' or not summary.get('task_count') or unfinished(summary):
            continue
        if best is None or (summary['updated'] or 0) > best[0]:
            best = (summary['updated'] or 0, path)
    return best[1] if best else None


class Scrub:
    """Local paths reduced to their last component (the run, the repo) or `~` (the home), as the export does."""

    def __init__(self, keep: bool, *roots):
        self.keep = keep
        found = sorted({str(r) for r in roots if r and str(r) not in ('', '/')}, key=len, reverse=True)
        self.places = [(forge_posix.path_pattern(root), Path(root).name or root) for root in found]
        home = str(Path.home())
        if home not in ('', '/'):
            self.places.append((forge_posix.path_pattern(home), '~'))

    def __call__(self, text):
        text = '' if text is None else str(text)
        if self.keep:
            return text
        for place, name in self.places:
            text = place.sub(lambda _: name, text)
        return text


def cell(text) -> str:
    return str(text if text not in (None, '') else '–').replace('|', '\\|').replace('\n', ' ').strip()


def title_of(detail: dict, scrub) -> str:
    goal = scrub((detail.get('goal') or '').strip().splitlines()[0] if (detail.get('goal') or '').strip() else '')
    if not goal:
        return 'forge run %s' % (detail.get('run_id') or detail['key'])
    return goal if len(goal) <= TITLE_MAX else goal[:TITLE_MAX - 1].rstrip() + '…'


def headline(item: dict) -> str:
    """A finding's first line without its `[P1][CONFIRMED] path:line —` lead, which the list shows itself."""
    text = re.sub(r'^\s*(?:[-*]\s*)?(?:\[[^\]]*\]\s*)*', '', item['summary'])
    if item.get('location') and text.startswith(item['location']):
        text = text[len(item['location']):]
    return re.sub(r'^[\s:—–-]+', '', text).strip() or item['summary']


def fenced(text: str) -> list:
    fence = '`' * max(3, max((len(m) for m in re.findall(r'`+', text)), default=0) + 1)
    return [fence + 'text', text, fence]


def finding_lines(path: Path, source: str, scrub, part=None) -> list:
    """Open findings of the newest final review, worst first: severity, location, headline (never the text). For one of several
    repositories (part) those in its files, named from its top, and those that name no file."""
    try:
        found = reader.run_findings(path, source) or {}
    except Exception:
        return []
    finals = found.get('final_reviews') or []
    if not finals:
        return []
    order = {'P0': 0, 'P1': 1, 'P2': 2, 'P3': 3, None: 4}
    items = []
    for item in sorted(finals[0]['findings'], key=lambda f: order.get(f['severity'], 4)):
        name, place = forge_repos.placed(path, item['location']) if part and item.get('location') else ('', item.get('location'))
        if not name or name == part['name']:
            items.append((item, place))
    lines = []
    for item, place in items[:MAX_FINDINGS]:
        where = ' `%s`' % scrub(place) if place else ''
        label = item['severity'] or item['status'].lower()
        lines.append('- **%s**%s %s' % (label, where, scrub(headline(item))))
    if len(items) > MAX_FINDINGS:
        lines.append('- … and %d more (see the run in `forge ui`)' % (len(items) - MAX_FINDINGS))
    return lines


def integration_branch(detail: dict) -> str | None:
    return 'forge/%s-integration' % detail['run_id'] if detail.get('run_id') else None


def checked(status, commit) -> str:
    """What the checks said, for the body."""
    if status == 'STALE':
        return 'STALE (verified %s, before later merges)' % ('`%s`' % commit[:7] if commit else 'an earlier commit')
    return status or 'not recorded'


def several_lines(d: dict, part: dict, opened: dict, scrub) -> list:
    """Which other repositories the run changed, for the one that this body is for. `opened` has the pull requests in them so far."""
    others = [repo for repo in d['repos'] if repo['changed'] and repo['name'] != part['name']]
    if not others:
        return []
    out = ['## Together with', '', 'This is what the run changed in `%s`. It was planned and reviewed as one with what it changed in:' % part['name'], '']
    for repo in others:
        tasks = [t for t in d['tasks'] if t['repo'] == repo['name']]
        out.append('- %s: %d of %d tasks merged, verification %s' % (
            '`%s` (%s)' % (repo['name'], opened[repo['name']]) if repo['name'] in opened else '`%s`, branch `%s`' % (repo['name'], integration_branch(d)),
            sum(t['status'] in DONE for t in tasks), len(tasks), checked(repo['verification']['status'], (repo['verification']['commit'] or '').strip())))
    return out + ['', 'The one may need the other: merge them together.', '']


def build(path: Path, source: str, scrub, texts: bool, part=None, opened=()) -> tuple[str, str]:
    """(title, body) for a run, or for one of the repositories (part, by its name) of a run in several. `opened` has the pull
    requests that the others have already, by name."""
    d = reader.detail(path, source)
    rid = d.get('run_id') or d['key']
    if part:
        part = next(repo for repo in d['repos'] if repo['name'] == part)
    tasks = [t for t in d['tasks'] if not part or t['repo'] == part['name']]
    merged = [t for t in tasks if t['status'] in DONE]
    other = [t for t in tasks if t['status'] not in DONE]
    out = []
    goal = scrub((d.get('goal') or '').strip()) or 'Untitled run'
    out += ['## Summary', '', goal, '',
            'Built by forge run `%s`: %d of %d tasks%s merged.' % (scrub(rid), len(merged), len(tasks), ' in this repository' if part else ''), '']
    together = several_lines(d, part, dict(opened), scrub) if part else []
    out += together
    out += ['## Tasks', '', '| Task | Title | Difficulty | Status | Implementer | Reviewer |', '|---|---|---|---|---|---|']
    for t in tasks:
        out.append('| %s |' % ' | '.join(cell(scrub(v)) for v in (t['id'], t['title'], t['difficulty'], t['status'], t['dwarf'], t['qa'])))
    out.append('')
    if other:
        out += ['## Not merged', '']
        out += ['- `%s` %s: %s' % (scrub(t['id']), cell(scrub(t['title'])), t['status']) for t in other]
        out += ['', 'These tasks are not part of the integration branch.', '']
    verification = (part or d).get('verification') or {}
    ver_text = checked(verification.get('status') if part else d.get('verification_status'), (verification.get('commit') or '').strip())
    review = d.get('final_review')
    out += ['## Checks', '', '- Verification: %s' % ver_text]
    if review:
        note = ''
        if review.get('outdated'):
            later = ', '.join(scrub(i) for i in review.get('merged_since') or [])
            note = ' (outdated: the integration branch has moved since%s)' % (f'; merged after it: {later}' if later else '')
        out.append('- Final review%s: %s%s' % (' of all of it' if together else '', review.get('verdict') or 'no verdict', note))
    else:
        out.append('- Final review: none recorded')
    out.append('')
    found = finding_lines(path, source, scrub, part)
    if found:
        out += ['## Open findings from the final review', ''] + found + ['']
    integration = part or d.get('integration') or {}
    branch = integration_branch(d)
    out += ['## Branch', '', '- Integration branch: `%s`' % branch]
    if integration.get('base'):
        out.append('- Forked from: `%s`' % integration['base'][:12])
    out.append('')
    if texts:
        if (d.get('request') or '').strip():
            out += ['## Request', ''] + fenced(scrub(d['request'].strip())) + ['']
        if d.get('deferrals'):
            out += ['## Deferred', ''] + ['- %s' % scrub(x) for x in d['deferrals']] + ['']
    out += ['---', '_Draft written by `forge pr` from forge run `%s`. Read it before it goes public._' % scrub(rid), '']
    return title_of(d, scrub), '\n'.join(out)


def ready(repo: Path, head: str) -> bool:
    """Whether gh can propose this branch: it says why not. forge pushes nothing."""
    local = subprocess.run(['git', '-C', str(repo), 'rev-parse', '--verify', '--quiet', 'refs/heads/' + head],
                           capture_output=True, text=True, stdin=subprocess.DEVNULL).returncode == 0
    if local:
        upstream = subprocess.run(['git', '-C', str(repo), 'for-each-ref', '--format=%(upstream)', 'refs/heads/' + head],
                                  capture_output=True, text=True, stdin=subprocess.DEVNULL).stdout.strip()
        if not upstream:
            print(f'forge pr: {head} has not been pushed; forge pr never pushes. Run: git -C {repo} push -u origin {head}', file=sys.stderr)
            return False
    elif ':' not in head:
        print(f'forge pr: no branch {head} in {repo}; name the branch with --head', file=sys.stderr)
        return False
    return True


def create(repo: Path, head: str, title: str, body: str, base: str | None, opened=None) -> int:
    """`gh pr create --draft` for a branch that is already pushed. `opened` takes what gh prints, the pull request's address."""
    with tempfile.NamedTemporaryFile('w', suffix='.md', delete=False, encoding='utf-8') as handle:
        handle.write(body)
    try:
        argv = ['gh', 'pr', 'create', '--draft', '--title', title, '--body-file', handle.name, '--head', head]
        if base:
            argv += ['--base', base]
        try:
            done = subprocess.run(argv, cwd=repo, stdin=subprocess.DEVNULL, stdout=None if opened is None else subprocess.PIPE)
            if opened is not None:
                said = done.stdout.decode('utf-8', 'replace')
                print(said, end='', flush=True)
                opened += [line.strip() for line in said.splitlines() if line.startswith('https://')][-1:]
            return 1 if done.returncode else 0
        except FileNotFoundError:
            print('forge pr: --create needs the gh CLI (https://cli.github.com), signed in', file=sys.stderr)
            return 2
    finally:
        os.unlink(handle.name)


class Nothing(Exception):
    """There is nothing to describe (exit 2)."""


def names_of(repos) -> str:
    names = [repo.name for repo in repos]
    return ', '.join(names[:-1]) + ' and ' + names[-1] if len(names) > 1 else names[0]


def chosen(path: Path, one, runs) -> list:
    """The repositories of the run to describe, each a forge_repos.Repo: of a run in several those that it changed, or `one`, a folder
    or a name; else the run's only one."""
    repos = forge_repos.all_of(path)
    if len(repos) < 2:
        return repos
    names = names_of(repos)
    if one is None:
        repos = [repo for repo in repos if forge_repos.changed(repo)]
        if not repos:
            raise Nothing(f'the run changed nothing in {names}')
        return repos
    repo = forge_repos.named(path, str(one)) or forge_repos.of_path(path, runs.repo_of(one))
    if repo is None:
        raise Nothing(f'--repo: the run works in {names}, not in {one}')
    if not forge_repos.changed(repo):
        raise Nothing(f'the run changed nothing in {repo.name}')
    return [repo]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog='forge pr', description='A draft pull-request description for a finished forge run. Prints it; '
                                     'opens a draft PR with gh only when --create is given.')
    parser.add_argument('run_dir', nargs='?', type=Path, metavar='RUN_DIR', help='the run (default: the newest finished run of the current repo)')
    parser.add_argument('--repo', type=Path, metavar='DIR', help='the repo whose newest finished run to describe (default: the Git top level of the current directory); '
                        'with a RUN_DIR that works in several, the one to describe, by its folder or its name in the run')
    parser.add_argument('--title', help='the title (default: the goal, first line)')
    parser.add_argument('--base', metavar='BRANCH', help="with --create: the branch to merge into (default: gh's default branch)")
    parser.add_argument('--head', metavar='BRANCH', help="with --create: the branch to propose (default: the run's forge/<run id>-integration)")
    parser.add_argument('--texts', action='store_true', help='also include the run\'s request and its deferrals')
    parser.add_argument('--paths', action='store_true', help='keep local paths (default: their last component)')
    parser.add_argument('--out', type=Path, metavar='FILE', help='also write the body to FILE')
    parser.add_argument('--create', action='store_true', help='run `gh pr create --draft` with this body (never pushes)')
    args = parser.parse_args(argv)
    if args.run_dir is not None and args.repo is not None and not forge_repos.several(args.run_dir):
        parser.error('RUN_DIR cannot be combined with --repo, but where the run works in several repositories')
    if args.run_dir is None and args.repo is not None and not args.repo.is_dir():
        parser.error(f'--repo: no such directory: {args.repo}')
    if (args.base or args.head) and not args.create:
        parser.error('--base and --head are used by --create only')
    runs = load_runs()
    one = args.repo
    if args.run_dir is not None:
        path = args.run_dir.resolve()
    else:
        one = repo = runs.repo_of(args.repo if args.repo is not None else Path.cwd())
        path = newest_finished(repo, runs)
        if path is None:
            print('forge pr: ' + (forge_registry.closed(repo) or f'no finished run is registered for {repo} (forge runs lists them)'),
                  file=sys.stderr)
            return 2
    if reader._kind(path) != 'plan':
        what = 'a solo run (no tasks or integration branch to describe)' if reader._kind(path) == 'solo' else 'not a forge run (no tasks.tsv)'
        print(f'forge pr: {path} is {what}', file=sys.stderr)
        return 2
    summary = reader.summarize(path, 'plan')
    if not summary.get('task_count'):
        print(f'forge pr: {path} has no tasks yet', file=sys.stderr)
        return 2
    if unfinished(summary):
        print(f"forge pr: run {summary.get('run_id') or path.name} is still running ({', '.join(unfinished(summary)).lower()} tasks); describe it once it ends", file=sys.stderr)
        return 2
    try:
        repos = chosen(path, one, runs)
    except Nothing as why:
        print(f'forge pr: {why}', file=sys.stderr)
        return 2
    several = len(repos) > 1
    if several and args.out is not None:
        parser.error(f'--out writes one file, and this run has a description for each of {names_of(repos)}: '
                     'pick one with --repo')
    scrub = Scrub(args.paths, path, *forge_repos.paths(path))
    head = args.head or integration_branch(summary)
    if args.create:
        if not all(repo.path and os.path.isdir(repo.path) for repo in repos):
            print('forge pr: the run records no repo that exists here; --create needs it', file=sys.stderr)
            return 2
        if not all([ready(Path(repo.path), head) for repo in repos]):       # each says what is in its way, before any is made
            return 2
    opened = {}
    for repo in repos:
        title, body = build(path, 'plan', scrub, args.texts, repo.name, opened)
        title = args.title or title
        if args.out is not None:
            args.out.write_text(body, encoding='utf-8')
        if not args.create:
            if several:
                sys.stdout.write(f'<!-- forge pr: {repo.name}, {repo.path if args.paths else scrub(repo.path)} -->\n')
            sys.stdout.write(body)
            continue
        said = [] if several else None
        code = create(Path(repo.path), head, title, body, args.base, said)
        if code:
            if opened:
                left = [other for other in repos if other.name not in opened]
                print(f'forge pr: there is a draft in {names_of([other for other in repos if other.name in opened])}, and none in '
                      f'{names_of(left)}: go on with forge pr {path} --repo {left[0].name} --create', file=sys.stderr)
            return code
        if said:
            opened[repo.name] = said[0]
    others = [repo for repo in forge_repos.all_of(path) if repo not in repos and forge_repos.changed(repo)] if not several and repos[0].name else []
    if others:
        print(f'forge pr: the run changed {names_of(others)} too: forge pr {path} is for them all', file=sys.stderr)
    if args.create:
        return 0
    print(f'forge pr: suggested title: {title}\nforge pr: nothing was created; add --create to open a draft PR with gh'
          + (f' in each of {names_of(repos)}, or --repo for one of them' if several else ''), file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
