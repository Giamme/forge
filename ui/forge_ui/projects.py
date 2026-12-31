"""The Projects screen (#126): one page per repository, with its runs, every finding forge wrote about it and
every memory forge wrote for it, whichever run or checkout they came from.

A project is one repository root, as repos.py resolves it, and its id is the one the run cloud uses
(cloudmodel.js hashId: FNV-1a over the root's UTF-16 code units), so links between the two views match.

Sources, run dirs first:
  runs       the catalog's run dirs, grouped by their identity's root. A run in several repositories (scripts/forge_repos.py)
             is in the project of each, with that one's checkout, branch and findings, and `in_repo`: its name in the run
  folders    what the person opened as a project before any run was in it: the file FOLDERS_ENV names, which the
             dashboard app keeps ({"folders": [{"root": ..., "opened": <epoch seconds>}]}). It is only read here
  findings   every review of every run dir (each attempt, shadow reviews, final reviews), parsed by forge's
             contract module through findings.py; their state in `forge issues` (dismissed, filed, swept) from
             one offline listing per project; repeats within a task collapsed by `forge issues`' own
             fingerprint (scripts/forge-issues.py, loaded read-only), never matched by guesswork
  memories   `forge memory learnings <dir> --json` for the root and each checkout a run started in that still
             exists: the states come from forge-memory.sh itself
  dataset    `forge dataset history --json` for runs whose dir is gone and checkouts that are gone; those rows
             say so and link to no run page or diff

Finding statuses come from forge_findings.status.effective (the one rule the CLI and the sweep share): the finding
record first (duplicate, dismissed, fixed, filed, to-file), then the issue's state in `forge issues` (online, so a
closed issue is `fixed`; offline when GitHub cannot be asked), then the review row: shadow, unlabelled, superseded
(a later review of the same task, or a later final review, passed: that does not claim the finding was fixed).
Only `open` and `to-file` are worked on.

Cost: nothing here runs on the page's poll. Each tab's endpoint is read when the tab opens; a run's findings
are cached by its `updated` time, the CLI answers for CACHE_S, and ?refresh=1 reads everything again.
"""
from __future__ import annotations

import functools
import importlib.machinery
import importlib.util
import inspect
import json
import os
from pathlib import Path
import posixpath
import sys
import threading
import time

from forge_ui import executions, findings as F, models, reader, repos

ISSUES = Path(__file__).resolve().parents[2] / 'scripts' / 'forge-issues.py'
SCRIPTS = ISSUES.parent
CACHE_S = 300
ONLINE_S = 60                    # the online listing may take this long before the offline one is read instead
COUNT_S = 0.3                    # how long the page's project list waits for findings nobody has counted yet
_MEMORY_MAX = 32 << 20           # a memory file over this is not read, as forge_memory_list has it
FOLDERS_ENV = 'FORGE_UI_FOLDERS'
_FOLDERS_MAX = 1 << 20
_SEVERITIES = ('P0', 'P1', 'P2', 'P3')
_STATE = {}
_LOCK = threading.Lock()


class _ReadOnlyLoader(importlib.machinery.SourceFileLoader):
    def set_data(self, *args, **kwargs):
        pass


def issues_module():
    """scripts/forge-issues.py for its fingerprint (finding_key over parse_findings), or None."""
    with _LOCK:
        if 'issues' not in _STATE:
            try:
                spec = importlib.util.spec_from_file_location(
                    'forge_issues_for_ui', ISSUES, loader=_ReadOnlyLoader('forge_issues_for_ui', str(ISSUES)))
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                if not (callable(module.finding_key) and callable(module.parse_findings)):
                    raise TypeError('not forge issues')
                _STATE['issues'] = module
            except Exception:
                _STATE['issues'] = None
        return _STATE['issues']


def project_id(root):
    """cloudmodel.js hashId(root): FNV-1a 32-bit over UTF-16 code units, 8 hex digits."""
    h = 0x811c9dc5
    data = str(root).encode('utf-16-le', 'surrogatepass')
    for i in range(0, len(data), 2):
        h ^= data[i] | (data[i + 1] << 8)
        h = (h * 0x01000193) & 0xffffffff
    return '%08x' % h


@functools.lru_cache(maxsize=1 << 16)
def parsed_finding(first_line):
    """The finding `forge issues` parses from a first line ({file, text, ...}), else None. Kept, so never changed.
    The canonical `[P1][CONFIRMED] path:line — text` form first, then the other forms forge issues reads from a
    known_issues.md (`parse_known`), so a tolerated finding written another way still finds its entry."""
    module = issues_module()
    if module is None or not first_line:
        return None
    try:
        parsed = module.parse_findings(first_line)
        if not parsed and callable(getattr(module, 'parse_known', None)):
            parsed = module.parse_known(first_line)
        return parsed[0] if parsed else None
    except Exception:
        return None


@functools.lru_cache(maxsize=1 << 16)
def _keyed(first_line, slug=None):
    """(key, file) of the finding with this first line: its key in the repository named `slug`, or the one `forge
    issues` has for it before it knows a name. (None, None) for a line it cannot parse. Kept, since a project with
    thousands of findings asks for all of them again each time one of its runs moves on."""
    parsed = parsed_finding(first_line)
    if parsed is None:
        return None, None
    try:
        module = issues_module()
        return module.finding_key(parsed) if slug is None else module.fingerprint(slug, parsed), parsed.get('file')
    except Exception:
        return None, parsed.get('file')


def fingerprint(first_line):
    """`forge issues`' key for a finding whose first line it can parse, else None (such rows never collapse)."""
    return _keyed(first_line)[0]


class _Record:
    """forge_findings' store, status and tags and forge_identity, loaded read-only like models.py loads forge_dataset."""

    def __init__(self, store, status, tags, identity):
        self.store, self.status, self.tags, self.identity = store, status, tags, identity


def record_modules():
    """The finding record's modules, or None when they cannot be loaded (rows then keep the old status)."""
    with _LOCK:
        if 'record' in _STATE:
            return _STATE['record']
        found = None
        scripts = str(SCRIPTS)
        inserted = scripts not in sys.path
        if inserted:
            sys.path.insert(0, scripts)
        try:
            import forge_identity
            loaded = {}
            for name in ('status', 'tags', 'store'):
                path = SCRIPTS / 'forge_findings' / (name + '.py')
                module_name = 'forge_findings_%s_for_ui' % name
                spec = importlib.util.spec_from_file_location(
                    module_name, path, loader=_ReadOnlyLoader(module_name, str(path)))
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                loaded[name] = module
            if not (callable(loaded['status'].effective) and callable(loaded['tags'].tags_for)
                    and callable(loaded['store'].load) and callable(forge_identity.identity)):
                raise TypeError('not the finding record')
            found = _Record(loaded['store'], loaded['status'], loaded['tags'], forge_identity)
        except Exception:
            found = None
        finally:
            if inserted and scripts in sys.path:
                sys.path.remove(scripts)
        _STATE['record'] = found
        return found


def read_record(root):
    """(ident, {fingerprint: entry}) of the repository at `root`; entries are {} when it has no identity or no
    record yet. None when the record cannot be read at all (not loadable, corrupt, no state directory)."""
    modules = record_modules()
    if modules is None or not root:
        return None
    try:
        ident = modules.identity.identity(root)
        if ident is None:
            return None, {}
        data = modules.store.load(ident)
        if isinstance(data, dict) and data.get('version') == 1 and isinstance(data.get('findings'), dict):
            data = data['findings']
        return ident, dict(data) if isinstance(data, dict) else {}
    except Exception:
        return None


def _isdir(path):
    try:
        return bool(path) and os.path.isabs(path) and os.path.isdir(path)
    except (OSError, ValueError):
        return False


# ---- runs and projects ---------------------------------------------------------------------------

def _catalog_runs(catalog):
    """Run summaries with their repository fields, identity source and dataset uid."""
    out = []
    for path, _source, summary, identity in reader.summaries(reader.discover(**catalog.options)):
        summary = reader._with_repo(summary, identity)
        summary['identity_source'] = identity['source']
        summary['dataset_uid'] = repos._read_line(os.path.join(str(path), 'dataset.uid')) or None
        summary['no_memory'] = os.path.exists(os.path.join(str(path), 'no_memory'))
        for at, item in enumerate(summary.get('repos') or ()):      # a person chooses it for each repository of a run
            home = os.path.join(str(path), reader.forge_repos.FOLDER, item['name']) if at else str(path)
            item['no_memory'] = os.path.exists(os.path.join(home, 'no_memory'))
        out.append(summary)
    out.sort(key=lambda r: r['updated'] if r['updated'] is not None else float('-inf'), reverse=True)
    return out


def _names(projects):
    """Two repositories with the same folder name get their parent folder too, as in the cloud."""
    counts = {}
    for p in projects:
        counts[p['name']] = counts.get(p['name'], 0) + 1
    for p in projects:
        if counts[p['name']] > 1:
            parts = [x for x in str(p['root']).split('/') if x]
            p['name'] = '%s (%s)' % (p['name'], parts[-2] if len(parts) > 1 else '/')


def _memory_lines(root):
    text = repos._read_file(os.path.join(root, '.forge', 'memory.md'), _MEMORY_MAX)
    return None if text is None else sum(1 for line in text.splitlines() if line.startswith('- '))


def opened_folders():
    """{root: when it was opened} of the folders the person made projects themselves. {} without such a file, or with one
    that cannot be read."""
    path = os.environ.get(FOLDERS_ENV)
    text = repos._read_file(path, _FOLDERS_MAX) if path else None
    try:
        rows = [(row['root'], row.get('opened')) for row in json.loads(text)['folders']] if text else []
    except (ValueError, TypeError, KeyError, AttributeError):
        return {}
    return {root: when if isinstance(when, (int, float)) and not isinstance(when, bool) else 0
            for root, when in rows if isinstance(root, str) and os.path.isabs(root)}


def of_folder(folder):
    """The project a folder is in, as one of the list: the main working tree of its repository, else the folder itself.
    A home folder that is a repository keeps somebody's settings, and a bare one has no files to work in: what is below
    them is a project of its own. Its path is written as git writes it, links resolved and with / on Windows too, so that
    a folder is still the same project once it becomes a repository."""
    found = repos._checkout_identity(folder)[1]
    own = repos._real(folder).replace(os.sep, '/')
    root = found['root'] if found else own
    if found and root != own and (repos._real(root) == repos._real(os.path.expanduser('~')) or repos._git_dir_of(root) is None):
        root = found['worktree'] or own
    return dict(id=project_id(root), root=root, name=_name(root), git=repos._git_dir_of(root) is not None)


def _name(root):
    return os.path.basename(root.rstrip('/')) or root


def _in_each(run):
    """[(root, the run as that project lists it)]: one, or one for each repository of a run in several."""
    root = reader.repo_root(dict(root=run.get('repo_root')), run.get('repo'))
    if not run.get('repos'):
        return [(root, run)] if root else []
    return [(item['root'], dict(run, repo=item['path'], repo_root=item['root'], repo_worktree=item['worktree'],
                                repo_branch=item['branch'], no_memory=item.get('no_memory'), in_repo=item['name']))
            for item in run['repos'] if item['root']]


def _here(run, found):
    """Those of a run's findings that are in the project which lists it: all of them, or in a run in several repositories
    the ones in its own."""
    return [row for row in found if row['repo'] == run['in_repo']] if 'in_repo' in run else found


def group(runs, opened=None):
    """{project id: project} for the catalog's runs, and for the folders `opened` as projects ({root: when})."""
    out = {}

    def at(root):
        pid = project_id(root)
        return out.setdefault(pid, dict(id=pid, root=root, name=_name(root), runs=[], exists=_isdir(root), live=0,
                                        last=None, path_only=0, opened=None))

    for root, when in (opened or {}).items():
        at(root)['opened'] = when
    for root, run in (pair for run in runs for pair in _in_each(run)):
        p = at(root)
        p['runs'].append(run)
        if (run.get('counts') or {}).get('RUNNING'):
            p['live'] += 1
        if run.get('updated') is not None and (p['last'] is None or run['updated'] > p['last']):
            p['last'] = run['updated']
        if run.get('identity_source') == 'path':
            p['path_only'] += 1
    _names(list(out.values()))
    return out


def checkouts(project):
    """[{path, exists, branch, runs}] of the checkouts the project's runs started in, the root first. Before its first
    run a project has its root."""
    seen = {}
    if not project['runs']:
        seen[project['root']] = dict(path=project['root'], exists=project['exists'], branch=None, runs=0, root=True)
    for run in project['runs']:
        path = run.get('repo_worktree') or project['root']
        c = seen.setdefault(path, dict(path=path, exists=_isdir(path), branch=run.get('repo_branch'), runs=0,
                                       root=path == project['root']))
        c['runs'] += 1
        c['branch'] = c['branch'] or run.get('repo_branch')
    return sorted(seen.values(), key=lambda c: (not c['root'], c['path']))


def _on_branch(checkout):
    """The checkout with the branch it is on now. One that is gone, or that cannot tell, keeps the branch its
    runs started on."""
    known, branch = repos.branch_now(checkout['path']) if checkout['exists'] else (False, None)
    return dict(checkout, branch=branch) if known else checkout


# ---- findings --------------------------------------------------------------------------------------

def _listed(text):
    """[(finding, its fingerprint)] of a reply."""
    return [(item, fingerprint((item['text'] or '').split('\n', 1)[0])) for item in F.listing(text) or []]


def _review_rows(rd, run, owner, reviews, names=None):
    """One occurrence per finding of each review in `reviews` (oldest first), with `superseded` set. `names`
    gives each final review's dir name; a task's reviews have none."""
    out = []
    passes = [(i, r) for i, r in enumerate(reviews) if r['verdict'] == 'PASS' and r['kind'] in ('primary', 'final')]
    for index, review in enumerate(reviews):
        if not review['last']:
            continue
        listed = executions._cached(rd, review['last'], 'rows', _listed, executions._LISTED)
        if not listed:
            continue
        info = rd.stat(review['last'])
        at = float(info.st_mtime) if info is not None else None
        attempt = review['attempt']

        def later(pass_index, pass_review):
            if review['kind'] == 'shadow':
                return pass_review['attempt'] is not None and attempt is not None and pass_review['attempt'] > attempt
            if attempt is not None and pass_review['attempt'] is not None and review['kind'] == 'primary':
                return pass_review['attempt'] > attempt
            return pass_index > index
        superseded = any(later(i, r) for i, r in passes)
        final_name = names[index] if names else None
        for n, (item, fp) in enumerate(listed):
            fid = reader._finding_id(review, n)
            if final_name:
                href = '#/runs/%s/final-review/%s/diff/finding/%s' % (run['key'], final_name, fid)
            else:
                href = '#/runs/%s/tasks/%s/diff/finding/%s' % (run['key'], owner, fid)
            out.append(dict(source='run', run=run['key'], run_id=run.get('run_id'), task=None if final_name else owner,
                            final_review=final_name, attempt=attempt, kind=review['kind'], reviewer=review['spec'],
                            verdict=review['verdict'], at=at, id=fid, severity=item['severity'],
                            confidence=item['status'], location=item['location'], summary=item['summary'],
                            text=item['text'], fp=fp, superseded=superseded, href=href))
    return out


def run_occurrences(run, give_way=lambda: None):
    """Every finding of every review of one run dir, oldest review first within each task. `give_way` is called
    before each task."""
    rd = reader._Read(run['path'])
    rd.keep = False
    kind = reader._kind(rd.path)
    out = []
    if kind is None:
        return out
    tasks = None if kind == 'solo' else reader._tasks(rd)
    for task_id in ['solo'] if tasks is None else [t['id'] for t in tasks]:
        give_way()
        ctx = reader._diff_task(rd, task_id, tasks)
        if ctx:
            out += _review_rows(rd, run, task_id, ctx['reviews'])
    if kind == 'plan':
        items, published = executions.review_dirs(rd)[0], reader._published(rd)
        finals = []
        for index, item in enumerate(items[:reader._MAX_REVIEWS]):
            summary = reader._final_review(rd, item, index == 0, published)[0]
            finals.append((item, reader._diff_review('final', None, None, summary['spec'], summary['verdict'],
                                                     item[3] + '/qa.last', [], summary['execution'])))
        finals.reverse()                                   # oldest first: a later PASS supersedes
        out += _review_rows(rd, run, None, [review for _, review in finals], names=[item[0] for item, _ in finals])
    if reader.forge_repos.several(rd.path):
        for row in out:
            _give_repo(row, lambda file, task=row['task']: reader.forge_repos.locate(rd.path, task, file) if task
                       else reader.forge_repos.placed(rd.path, file))
    return out


def _give_repo(row, place):
    """Give a finding of a run in several repositories the one that it is in (`repo`, its name in the run), and write its file as
    that one has it, as `forge issues` does (in_repositories in scripts/forge-issues.py): what the review of the whole run calls
    api/src/a.ts is src/a.ts in the api. `place` says it: (the repository, the file there) of a file as the finding names it."""
    first, end, rest = (row['text'] or '').partition('\n')
    parsed = parsed_finding(first)
    file = parsed['file'] if parsed else str(row['location'] or '').rsplit(':', 1)[0]
    row['repo'], there = place(file)
    if there != file and file:
        first = first.replace(file, there, 1)
        row.update({key: row[key].replace(file, there, 1) for key in ('location', 'summary') if row[key]},
                   text=first + end + rest, fp=fingerprint(first))


def _place_in_gone(folders, own, final, file):
    """(the repository, the file there) of a file that a review named in a run in several repositories whose dir is gone: what
    forge_repos.py's placed and locate say of one that is here. `folders` is {name: folder}, `own` the one that the review was in."""
    plain = posixpath.normpath(file.replace('\\', '/'))
    up = plain.startswith('../')
    first, _, rest = (plain[3:] if up else plain).partition('/')
    if first not in folders or (not final and not up and os.path.exists(os.path.join(folders.get(own) or '', first))):
        return own, file
    return first, rest or '.'


def _dataset_occurrences(hist, runs_here):
    """Rows from the dataset for runs whose dir is gone: no link, labelled `dataset`. `runs_here`: _dataset_runs."""
    out = []
    by_run, folders, here = {}, {}, {run for run, _repo in runs_here}
    for run in hist.get('runs') or []:
        if run.get('repo'):
            folders.setdefault(run['run'], {})[run['repo']] = run.get('repo_path')
    for review in hist.get('findings') or []:
        if review.get('run') in here:
            by_run.setdefault((review['run'], review.get('task')), []).append(review)
    for (run, task), reviews in by_run.items():
        reviews.sort(key=lambda r: r.get('ts') or 0)
        for index, review in enumerate(reviews):
            # A side dispatch is not a review of the task. qa_shadow stays a shadow row.
            if models.side_role(review.get('role')):
                continue
            superseded = any(r.get('verdict') == 'PASS' and r.get('role') == 'qa' for r in reviews[index + 1:])
            for item in review.get('findings') or []:
                head = item['head']
                module = F._load()
                try:
                    match = module._LOCATION.search(head) if module else None
                except Exception:
                    match = None
                sev = item.get('severity')
                out.append(dict(source='dataset', run=None, run_id=review.get('run_id'), task=task,
                                final_review='final' if review.get('scope') == 'final_review' else None,
                                attempt=review.get('attempt'), kind='shadow' if review.get('role') == 'qa_shadow' else
                                'final' if review.get('scope') == 'final_review' else 'primary',
                                reviewer=review.get('reviewer'), verdict=review.get('verdict'), at=review.get('ts'),
                                id=None, severity='P%d' % sev if isinstance(sev, int) else None,
                                confidence=item.get('status'), location=match.group(0) if match else None,
                                summary=F.headline(head), text=head, fp=fingerprint(head), superseded=superseded,
                                href=None))
                if run in folders:
                    _give_repo(out[-1], functools.partial(_place_in_gone, folders[run], review.get('repo'), not task))
                    if (run, out[-1]['repo']) not in runs_here:
                        out.pop()
    return out


def collapse(occurrences):
    """Rows: repeats of one finding within a task (or a run's final reviews) are one row with a count, by
    `forge issues`' fingerprint; a finding it cannot fingerprint is its own row. The newest occurrence leads, a
    primary one before any shadow one: a finding both reviewers reported is not hidden with the shadow reviews."""
    rows, order = {}, []
    for occ in occurrences:
        scope = (occ['source'], occ['run'] or occ['run_id'], occ['task'], bool(occ['final_review']))
        key = scope + (occ['fp'],) if occ['fp'] else ('one', id(occ))
        if key not in rows:
            rows[key] = dict(occ, count=0, occurrences=[])
            order.append(key)
        row = rows[key]
        row['count'] += 1
        row['occurrences'].append(dict(run=occ['run'], run_id=occ['run_id'], task=occ['task'], attempt=occ['attempt'],
                                       kind=occ['kind'], reviewer=occ['reviewer'], at=occ['at'], href=occ['href']))
        shadow, lead_shadow = occ['kind'] == 'shadow', row['kind'] == 'shadow'
        if (lead_shadow and not shadow) or (shadow == lead_shadow and (occ['at'] or 0) >= (row['at'] or 0)):
            row.update({k: occ[k] for k in occ})
    return [rows[k] for k in order]


def status_of(row, issue):
    """open | filed | fixed | swept | dismissed | superseded, as findingsview.statusOf plus superseded."""
    if issue:
        if issue.get('dismissed'):
            return 'dismissed'
        if issue.get('filed'):
            return 'fixed' if str((issue['filed'] or {}).get('state') or '').upper() == 'CLOSED' else 'filed'
        if issue.get('swept'):
            return 'swept'
        return 'open'
    return 'superseded' if row['superseded'] else 'open'


def _real(path):
    try:
        return os.path.realpath(path) if path else None
    except (OSError, ValueError):
        return None


def issue_index(listing):
    """{(run dir, task, forge issues key): entry} of an offline `forge issues --json --all-runs` listing. The key
    holds the run and the task: the same text found in two runs is two findings, each with its own state. (run dir,
    key) is the first entry of the run with that key, whatever its task."""
    module = issues_module()
    out, dirs = {}, {}
    for entry in (listing or {}).get('findings') or []:
        if not isinstance(entry, dict) or not isinstance(entry.get('text'), str):
            continue
        try:
            key = module.finding_key(dict(file=entry.get('file') or '', text=entry['text'])) if module else None
        except Exception:
            key = None
        if key:
            path = entry.get('plan_dir')
            where = dirs[path] if path in dirs else dirs.setdefault(path, _real(path))
            out.setdefault((where, entry.get('task'), key), entry)
            out.setdefault((where, key), entry)
    return out


def issue_for(index, row, where):
    """The entry of a row found in the run dir `where` (its real path): same run, same task (none for a final
    review). A solo run's task is named after its dir in forge issues and `solo` here: any entry of that run with the
    key is its own."""
    if not row['fp'] or row['source'] != 'run' or not where:
        return None
    found = index.get((where, row['task'], row['fp']))
    return index.get((where, row['fp'])) if found is None and row['task'] == 'solo' else found


def _first_of(row):
    return (row.get('text') or '').split('\n', 1)[0]


def _slug_of(ident):
    try:
        return record_modules().identity.github_slug(ident) or ''
    except Exception:
        return ''


def _carried(ident, slug, rows, entries):
    """`entries` with what was recorded of these rows before the repository was called `slug` (forge_findings.store
    `carried`): `forge issues` moves it for the runs that are here, not for the rows only the dataset has. Read only."""
    if not ident:
        return entries
    try:
        found = [(parsed['file'], parsed['text']) for parsed in (parsed_finding(_first_of(row)) for row in rows) if parsed]
        return record_modules().store.carried(ident, slug, found, keep=False)[0]
    except Exception:
        return entries


def _issues_call(issues, path, online):
    """issues(path, online=...) when the callable takes `online`, else issues(path) (it knows one way to ask)."""
    try:
        params = inspect.signature(issues).parameters
        takes = 'online' in params or any(q.kind == q.VAR_KEYWORD for q in params.values())
    except (TypeError, ValueError):
        takes = False
    return issues(path, online=online) if takes else issues(path)


# ---- the cached screen -----------------------------------------------------------------------------

class Screen:
    """Cached answers for one server: per-run findings by `updated`, the CLI's by CACHE_S."""

    def __init__(self, server=None):
        self.server = server
        self.lock = threading.Lock()
        self.runs = {}            # run path -> (updated, occurrences)
        self.counting = None      # the thread that reads the findings of runs nobody has counted yet
        self.waiting = 0          # the lists that wait for it
        self.cli = {}             # key -> (time, value)

    def _cli_at(self, key, call, refresh, now):
        """(value, the time it was read) of a CLI answer, cached for CACHE_S."""
        hit = self.cli.get(key)
        if not refresh and hit is not None and now - hit[0] < CACHE_S:
            return hit[1], hit[0]
        value = call()
        self.cli[key] = (now, value)
        return value, now

    def _cli(self, key, call, refresh, now):
        return self._cli_at(key, call, refresh, now)[0]

    def _cli_unlocked_at(self, key, call, refresh, now):
        """`_cli_at` for a caller that does not hold the lock: the cache is read and written under it, the call runs
        outside it, so a slow answer (GitHub, up to ONLINE_S) never holds up the other screens."""
        with self.lock:
            hit = self.cli.get(key)
            if not refresh and hit is not None and now - hit[0] < CACHE_S:
                return hit[1], hit[0]
        value = call()
        with self.lock:
            self.cli[key] = (now, value)
        return value, now

    def occurrences(self, run):
        hit = self.runs.get(run['path'])
        if hit is not None and hit[0] == run['updated']:
            return hit[1]
        found = run_occurrences(run)
        self.runs[run['path']] = (run['updated'], found)
        return found

    def projects(self, catalog):
        return group(_catalog_runs(catalog), opened_folders())

    def project(self, catalog, pid):
        return self.projects(catalog).get(pid)

    def listing(self, catalog, patience=None):
        """The projects, the one with the newest run, or that was opened last, first.

        A run's findings are read once and kept, but the first time that is every review of every run: seconds, with
        hundreds of runs or one of hundreds of tasks. With `patience` (seconds) a thread reads them and the list does
        not wait longer than that for it: a project with runs not read yet has `open_findings` null and the answer
        says `counting`, so that the list asked for again has them. None reads them all here."""
        with self.lock:
            projects = sorted(self.projects(catalog).values(), key=lambda p: max(p['last'] or 0, p['opened'] or 0), reverse=True)
            if patience is not None and self.counting is None:
                missing = list({run['path']: run for p in projects for run in p['runs'] if not self._counted(run)}.values())
                if missing:
                    self.counting = threading.Thread(target=self._count, args=(missing,), daemon=True)
                    self.counting.start()
            counting = self.counting
            if patience is None or patience <= 0 or counting is None:
                return self._listing(projects, patience is None)
            self.waiting += 1
        counting.join(patience)
        with self.lock:
            self.waiting -= 1
            return self._listing(projects, False)

    def _counted(self, run):
        hit = self.runs.get(run['path'])
        return hit is not None and hit[0] == run['updated']

    def _listing(self, projects, read):
        """The list of these projects; `read`: with the findings of runs nobody has counted yet. The lock is held."""
        out, later = [], False
        for p in projects:
            found, known = [], True
            for run in p['runs']:
                if read or self._counted(run):
                    found += _here(run, self.occurrences(run))
                else:
                    hit, later = self.runs.get(run['path']), True
                    known = known and hit is not None       # what it had before it changed does until then
                    found += _here(run, hit[1]) if hit is not None else []
            # Rows the finding record and the review rules call open (or to-file): not shadow, unlabelled,
            # superseded, nor closed in the record. The listing of issues needs GitHub, so filed and swept
            # findings are not known here: the Findings tab's own count can be lower still.
            out.append(dict(id=p['id'], name=p['name'], root=p['root'], exists=p['exists'],
                            git=repos._git_dir_of(p['root']) is not None if p['exists'] else None, runs=len(p['runs']),
                            live=p['live'], last=p['last'], path_only=p['path_only'], opened=p['opened'],
                            checkouts=len(checkouts(p)), memory_lines=_memory_lines(p['root']) if p['exists'] else None,
                            open_findings=self._open_findings(p, collapse(found)) if known else None))
        listed = {run['path'] for p in projects for run in p['runs']}
        if len(self.runs) > len(listed):
            self.runs = {path: hit for path, hit in self.runs.items() if path in listed}
        return dict(projects=out, counting=True) if later else dict(projects=out)

    def _give_way(self):
        """The count is in nobody's way: it waits while a page waits for something else, though not for long."""
        if self.server is not None:
            self.server.give_way(lambda: self.waiting)

    def _count(self, runs):
        """Read the findings of these runs, one at a time and without the lock, so that the pages are answered."""
        try:
            for run in runs:
                try:
                    found = run_occurrences(run, self._give_way)
                except Exception as exc:    # one odd run dir does not leave the others uncounted
                    print(f"forge-ui: cannot read the findings of {run['path']}: {type(exc).__name__}: {exc}", file=sys.stderr)
                    found = []
                with self.lock:
                    self.runs[run['path']] = (run['updated'], found)
        finally:
            self.counting = None

    def _open_findings(self, p, rows):
        record = read_record(p['root']) if p['exists'] else (None, {})
        modules = record_modules()
        if modules is None or record is None:
            return sum(1 for row in rows if not row['superseded'])
        ident, entries = record
        slug = _slug_of(ident) if ident and entries else ''
        entries = _carried(ident, slug, rows, entries) if entries else entries
        count = 0
        for row in rows:
            entry = entries.get(self._record_fp(slug, row)) if entries else None
            if modules.status.effective(entry, None, row) in modules.status.OPEN:
                count += 1
        return count

    @staticmethod
    def _record_fp(slug, row, issue=None):
        """The record's key of a row: its issues entry's `fp`, else the one forge-issues computes for its first line."""
        if issue is not None and isinstance(issue.get('fp'), str) and issue['fp']:
            return issue['fp']
        return _keyed(_first_of(row), slug)[0]

    def detail(self, catalog, pid):
        p = self.project(catalog, pid)
        if p is None:
            return None
        return dict(id=p['id'], name=p['name'], root=p['root'], exists=p['exists'], live=p['live'], last=p['last'],
                    path_only=p['path_only'], checkouts=[_on_branch(c) for c in checkouts(p)], runs=p['runs'],
                    memory_off_runs=sum(1 for r in p['runs'] if r.get('no_memory')))

    def _dataset_runs(self, p, hist, all_projects):
        """{(dataset uid, the repository's name in a run in several of them, else None)} of the project's runs whose dir is gone."""
        existing = {r['dataset_uid'] for q in all_projects.values() for r in q['runs'] if r.get('dataset_uid')}
        known_ids = {(r.get('run_id'), r.get('repo')) for r in p['runs']}
        here = {c['path'] for c in checkouts(p)} | {p['root']}
        roots = [q['root'] for q in all_projects.values() if q['exists']]
        out = set()
        for run in (hist or {}).get('runs') or []:
            if run.get('run') in existing or (run.get('run_id'), run.get('repo_path')) in known_ids:
                continue
            path = run.get('repo_path')
            if path in here:
                out.add((run['run'], run.get('repo')))
            elif path and not _isdir(path) and run.get('base') and p['exists']:
                # the rule repos.py uses for a run whose checkout is gone: its base commit in exactly one known root
                matches = [root for root in roots if _has_commit(root, run['base'])]
                if matches == [p['root']]:
                    out.add((run['run'], run.get('repo')))
        return out

    def _read_issues(self, p, issues, refresh, now):
        """(listing, online, read_at) of `forge issues` for the project: asked once of the repository's root, online
        first (it knows which issues are closed), offline when that fails or takes over ONLINE_S. Only a root
        that is no checkout, or that gave nothing, sends it through the project's runs (at most three).
        Called without the lock."""
        paths = []
        if p['exists']:
            paths.append(p['root'])
        paths += [run['path'] for run in sorted(p['runs'], key=lambda r: (r.get('repo_worktree') is not None,
                                                                          r.get('kind') != 'plan'))[:3]]
        online_failed = False
        for path in paths:
            if not online_failed:
                listing, at = self._cli_unlocked_at(('issues', path, True), lambda: _issues_call(issues, path, True),
                                                    refresh, now)
                if listing is not None:
                    # a repository with no GitHub name lists without asking GitHub, online or not (#174)
                    return listing, not (isinstance(listing, dict) and listing.get('online') is False), at
                online_failed = True
            listing, at = self._cli_unlocked_at(('issues', path, False), lambda: _issues_call(issues, path, False),
                                                refresh, now)
            if listing is not None:
                return listing, False, at
        return None, False, None

    def findings(self, catalog, pid, history, issues, refresh=False, now=None):
        now = time.time() if now is None else now
        with self.lock:
            p = self.projects(catalog).get(pid)
        if p is None:
            return None
        # `forge issues` asks GitHub (up to ONLINE_S): never under the lock the project list, the Memories tab and
        # every write's invalidation wait on
        listing, online, read_at = self._read_issues(p, issues, refresh, now)
        with self.lock:
            projects = self.projects(catalog)
            p = projects.get(pid)
            if p is None:
                return None
            if refresh:
                self.runs.clear()
            occ = []
            for run in p['runs']:
                occ += _here(run, self.occurrences(run))
            hist = self._cli('history', history, refresh, now)
            gone = self._dataset_runs(p, hist, projects) if hist else set()
            if hist:
                occ += _dataset_occurrences(hist, gone)
            index = issue_index(listing)
            dirs = {run['key']: _real(run['path']) for run in p['runs']}
            rows = collapse(occ)
            record = read_record(p['root']) if p['exists'] else (None, {})
            modules = record_modules()
            ident, entries = record if record is not None else (None, {})
            slug = (listing or {}).get('repo') if listing is not None else None
            if not isinstance(slug, str):
                slug = _slug_of(ident) if (ident and listing is None) else ''
            entries = _carried(ident, slug, rows, entries) if entries else entries
            tags = {}                                      # the default ones, by file
            for row in rows:
                issue = issue_for(index, row, dirs.get(row['run']))
                row['record_fp'] = self._record_fp(slug, row, issue)
                if modules is None or record is None:
                    row['status'], row['record'], row['tags'], row['draft'] = status_of(row, issue), None, [], None
                else:
                    entry = entries.get(row['record_fp']) if row['record_fp'] else None
                    where = (issue.get('file') if issue else _keyed(_first_of(row), slug)[1]) or \
                        str(row.get('location') or '').rsplit(':', 1)[0]
                    row['record'] = entry
                    row['status'] = modules.status.effective(entry, issue, row)
                    if entry is None and where not in tags:
                        tags[where] = modules.tags.tags_for(None, where)
                    row['tags'] = tags[where] if entry is None else modules.tags.tags_for(entry, where)
                    row['draft'] = entry.get('draft') if isinstance(entry, dict) else None
                row['fileable'] = (issue is not None and row['status'] in ('open', 'to-file')
                                   and row['source'] == 'run')
                row['origin'] = issue.get('origin') if issue else None
                row['filed'] = (issue.get('filed') if issue else None) or None
            rows.sort(key=lambda r: (_SEVERITIES.index(r['severity']) if r['severity'] in _SEVERITIES else 9, -(r['at'] or 0)))
            notes = []
            if hist is None:
                notes.append('the dataset could not be read: findings of runs whose directory is gone are not listed')
            elif not hist.get('enabled'):
                notes.append('the dataset is off (FORGE_DATASET=off): only the run directories that still exist are read')
            if listing is None:
                notes.append('forge issues could not be read: dismissed and filed findings show as open')
            elif not online and isinstance(listing, dict) and listing.get('online') is False and not listing.get('repo'):
                notes.append('the repository has no GitHub remote: issue states were not read from GitHub')
            elif not online:
                notes.append('issue states could not be read from GitHub: filed findings may show as open')
            if modules is None or record is None:
                notes.append('the finding record could not be read')
            named = (listing or {}).get('repo')     # where an issue would go; '' for a repository GitHub does not have
            return dict(id=pid, rows=rows, notes=notes, runs=len(p['runs']), dataset_runs=len(gone),
                        computed=now, available=F.available(), issues_online=online, issues_read_at=read_at,
                        repo=named if isinstance(named, str) else None)

    def memories(self, catalog, pid, learnings, history, refresh=False, now=None):
        now = time.time() if now is None else now
        with self.lock:
            projects = self.projects(catalog)
            p = projects.get(pid)
            if p is None:
                return None
            sources = []
            for c in checkouts(p):
                if not c['exists']:
                    continue
                stamp = tuple(_mtime(os.path.join(c['path'], '.forge', name)) for name in ('ledger.tsv', 'memory.md'))
                got = self._cli(('memory', c['path'], stamp), lambda: learnings(c['path']), refresh, now)
                sources.append(dict(path=c['path'], root=c['root'], branch=_on_branch(c)['branch'], result=got))
            hist = self._cli('history', history, refresh, now)
            merged = _merge_learnings(sources, p, hist, self._dataset_runs(p, hist, projects) if hist else set())
            texts = {s['path']: _memory_text(s['result']) for s in sources if s['result'] and s['result'].get('memory') is not None}
            notes = []
            if hist is None:
                notes.append('the dataset could not be read: learnings of checkouts that are gone are not listed')
            elif not hist.get('enabled'):
                notes.append('the dataset is off (FORGE_DATASET=off): only the checkouts that still exist are read')
            return dict(id=pid, sources=[dict(path=s['path'], root=s['root'], branch=s['branch'],
                                              ok=s['result'] is not None,
                                              ledger=bool(s['result'] and s['result'].get('ledger')),
                                              memory=(s['result'] or {}).get('memory'),
                                              rebuilt_differs=bool((s['result'] or {}).get('rebuilt_differs')),
                                              max_lines=(s['result'] or {}).get('max_lines'))
                                         for s in sources],
                        differs=len(set(texts.values())) > 1, learnings=merged, notes=notes,
                        memory_off_runs=sum(1 for r in p['runs'] if r.get('no_memory')), runs=len(p['runs']),
                        computed=now)


def _mtime(path):
    try:
        return os.stat(path).st_mtime_ns
    except OSError:
        return None


def _memory_text(result):
    return '\n'.join('%s:%s' % (s['category'], line['text']) for s in result['memory'] for line in s['lines'])


def _merge_learnings(sources, project, hist, gone_runs):
    """Every learning once: rows from each checkout's ledger, then the dataset's for checkouts that are gone.
    `states` says what each checkout's forge-memory.sh does with it."""
    merged, order = {}, []
    for s in sources:
        for item in (s['result'] or {}).get('learnings') or []:
            key = (item['category'], item['key'])
            if key not in merged:
                merged[key] = dict(category=item['category'], key=item['key'], text=item['text'], count=item['count'],
                                   states={}, rows=[], seen=set(), last=item['last'])
                order.append(key)
            m = merged[key]
            m['states'][s['path']] = item['state']
            if item['last'] >= m['last']:
                m['last'], m['text'] = item['last'], item['text']
            for row in item['rows']:
                ident = (row['ts'], row['run_id'], row['task'], row['role'], row['text'])
                if ident in m['seen']:
                    for r in m['rows']:
                        if (r['ts'], r['run_id'], r['task'], r['role'], r['text']) == ident and s['path'] not in r['from']:
                            r['from'].append(s['path'])
                    continue
                m['seen'].add(ident)
                m['rows'].append(dict(row, source='ledger', **{'from': [s['path']]}))
    norm = _norm_key
    for item in (hist or {}).get('learnings') or []:
        if (item.get('run'), item.get('repo')) not in gone_runs or item.get('category') not in ('verify', 'trap', 'finding'):
            continue
        key = (item['category'], norm(item['text']))
        ts = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(item['ts'])) if isinstance(item.get('ts'), (int, float)) else None
        if key not in merged:
            merged[key] = dict(category=item['category'], key=key[1], text=item['text'], count=0, states={}, rows=[],
                               seen=set(), last=ts or '')
            order.append(key)
        m = merged[key]
        ident = (ts, item.get('run_id'), item.get('task'), item.get('role'), item['text'])
        if ident not in m['seen']:
            m['seen'].add(ident)
            m['rows'].append(dict(ts=ts, run_id=item.get('run_id'), task=item.get('task'), role=item.get('role'),
                                  model=item.get('model'), verdict=None, text=item['text'], injectable=True,
                                  source='dataset', **{'from': ['dataset']}))
    out = []
    for key in order:
        m = merged.pop(key)
        m.pop('seen')
        m['dataset_only'] = not m['states']
        out.append(m)
    out.sort(key=lambda m: m['last'] or '', reverse=True)
    return out


def _norm_key(text):
    """forge-memory.sh's norm_key of a fact without its [anchor], for dataset learnings that have no ledger key."""
    import re
    body = re.sub(r'\s*\[[^][]+\]\s*$', '', text)
    return re.sub(r'[^a-z0-9]+', ' ', body.lower()).strip()


def _has_commit(root, sha):
    done = repos._run_git(root, 'cat-file', '-e', sha + '^{commit}')
    return done is not None and done.returncode == 0


def screen(server):
    with _LOCK:
        found = getattr(server, 'project_screen', None)
        if found is None:
            found = server.project_screen = Screen(server)
        return found
