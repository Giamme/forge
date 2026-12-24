"""rich.py LAB: seeds a machine that looks used: five git repositories, 46 runs over seven weeks (two at work, three
that wait for the user, a plan to approve), memory, worktrees, skills, agents and chats. Nothing calls a model."""
import json, os, random, re, shutil, subprocess, sys, time
from pathlib import Path

ROOT = Path.cwd()
LAB = Path(sys.argv[1])
HOME, CONFIG, DATA, STATE = LAB / 'home', LAB / 'config', LAB / 'data', LAB / 'state'
CODE = HOME / 'code'
now = time.time()
rng = random.Random(3)
env = dict(os.environ, HOME=str(HOME), XDG_CONFIG_HOME=str(CONFIG), XDG_DATA_HOME=str(DATA), XDG_STATE_HOME=str(STATE),
           GIT_AUTHOR_NAME='Dev', GIT_AUTHOR_EMAIL='dev@example.com', GIT_COMMITTER_NAME='Dev', GIT_COMMITTER_EMAIL='dev@example.com')


def sh(*args, cwd=None, check=True):
    done = subprocess.run([str(a) for a in args], cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if check and done.returncode:
        raise SystemExit(f'{args}: {done.returncode}\n{done.stdout}')
    return done.stdout


def put(path, text, at=None):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    if at:
        os.utime(path, (at, at))


PROJECTS = {
    'payments-api': ['src/payments/service.py', 'src/http/client.py', 'src/settings.py', 'docs/api.md'],
    'catalog-service': ['catalog/search.py', 'catalog/importer.py', 'tests/test_search.py'],
    'web-dashboard': ['src/orders/OrdersTable.tsx', 'src/nav/Sidebar.tsx', 'src/theme/tokens.css'],
    'search-indexer': ['indexer/pipeline.py', 'indexer/tokens.py'],
    'deploy-cli': ['cmd/deploy.go', 'internal/plan.go'],
}
for name, files in PROJECTS.items():
    repo = CODE / name
    repo.mkdir(parents=True)
    sh('git', 'init', '-q', '-b', 'main', repo)
    for f in files:
        put(repo / f, f'# {f}\n')
    put(repo / 'README.md', f'# {name}\n')
    put(repo / '.gitignore', '.forge/\n')
    sh('git', '-C', repo, 'add', '-A')
    sh('git', '-C', repo, 'commit', '-qm', 'first')

runs = sh(sys.executable, '-I', ROOT / 'ui/tools/demo_runs.py', LAB / 'runs', '--runs', '44').split()
runs = [Path(r) for r in runs]


def restore(run, at):
    for path in sorted(run.rglob('*'), key=lambda p: len(p.parts), reverse=True):
        if not path.is_symlink() and path.stat().st_mtime > at:
            os.utime(path, (at, at))
    os.utime(run, (at, at))


def updated(run):
    return max(p.stat().st_mtime for p in run.rglob('*') if p.is_file() and not p.is_symlink())


for run in runs:
    at = updated(run)
    repo = CODE / run.parent.name
    put(run / 'repo', f'{repo}\n')
    put(run / 'repo.identity', json.dumps({'root': str(repo), 'branch': 'main'}))
    restore(run, at)

# ---- runs that wait for the user: the newest finished run of three projects
newest = sorted(runs[1:], key=updated, reverse=True)


taken = []


def pick(project):
    run = next(r for r in newest if r.parent.name == project and (r / 'results.tsv').exists() and r not in taken)
    taken.append(run)
    return run


def stop(run, status, files, ago, dwarf=None):
    rows = [l.split('\t') for l in (run / 'tasks.tsv').read_text().splitlines() if l and not l.startswith('#')]
    task = rows[-1][0]
    tdir = run / 'tasks' / task
    for name in ('merged', 'accepted.by'):
        (tdir / name).unlink(missing_ok=True)
    put(tdir / 'status', status + '\n')
    for name, text in files.items():
        put(tdir / name, text)
    lines = [l for l in (run / 'results.tsv').read_text().splitlines() if l.split('\t')[0] != task]
    put(run / 'results.tsv', '\n'.join(lines) + '\n')
    for name in ('final-review', 'final-review.verdict', 'verification.status'):
        (run / name).unlink(missing_ok=True)
    if dwarf:
        table = (run / 'tasks.tsv').read_text().splitlines()
        cells = table[-1].split('\t')
        cells[4], cells[5] = dwarf, '-'
        table[-1] = '\t'.join(cells)
        put(run / 'tasks.tsv', '\n'.join(table) + '\n')
    at = now - ago
    for path in [p for p in run.rglob('*') if p.is_file() and not p.is_symlink()]:
        if path.stat().st_mtime > at:
            os.utime(path, (at, at))
    (run / 'taken').unlink(missing_ok=True)
    os.utime(run / 'results.tsv', (at, at))
    restore(run, at)
    for path in sorted(run.rglob('*'), key=lambda p: len(p.parts), reverse=True):
        if path.is_dir() and not path.is_symlink():
            os.utime(path, (at, at))
    os.utime(run, (at, at))
    return task


asks = pick('web-dashboard')
stop(asks, 'NEEDS_INPUT', {'needs_input.md': 'The implementer asked:\n\nShould a saved filter belong to one person or to the whole workspace?\n'
     'The store can hold either. One person is simpler and matches how the reports page keeps its columns; a workspace filter needs a permission check on edit, which nothing here has yet.\n'}, 25 * 60)
decide = pick('catalog-service')
stop(decide, 'NEEDS_DECISION', {'decision.md': 'reasons: cap\n\nThree attempts, and each review still finds the same race between the batch writer and the cache. '
     'The last one keeps the lock too long: imports of 50k rows take 4 min instead of 40 s.\n'}, 70 * 60)
step = pick('deploy-cli')
stop(step, 'EXTERNAL', {'prompt.md': 'Sign off the rollback plan.\n\nowner: user\ndone when: the on-call lead has read the rollback plan and said yes\n',
     'external.since': f'{int(now - 3 * 3600)}\n'}, 3 * 3600, dwarf='external')

# ---- a plan that waits for approval
made = now - 12 * 60
rid = time.strftime('%Y%m%d-%H%M%S', time.localtime(made)) + '-a1b2'
plan = LAB / 'runs' / 'search-indexer' / rid
goal = 'Index attachments: PDF and DOCX text, with their page as the anchor'
rows = [('extract', '-', 'high', 'indexer/extract.py', 'sol:xhigh', 'opus:xhigh', 'Text of PDF and DOCX files, page by page'),
        ('schema', '-', 'low', 'indexer/tokens.py', 'luna:low', 'opus:xhigh', 'A page anchor in the index'),
        ('pipeline', 'extract,schema', 'medium', 'indexer/pipeline.py', 'astra:high', 'opus:xhigh', 'Attachments in the pipeline, 4 at a time'),
        ('limits', 'pipeline', 'medium', 'indexer/pipeline.py', 'sonnet:high', 'sol:high', 'Size and time limits per file'),
        ('tests', 'pipeline', 'medium', 'tests/test_extract.py', 'sonnet:high', 'opus:xhigh', 'Fixtures and tests for broken files'),
        ('docs', 'limits', 'low', 'README.md', 'haiku', 'opus:xhigh', 'What is indexed, and what is not')]
wave = {'extract': 1, 'schema': 1, 'pipeline': 2, 'limits': 3, 'tests': 3, 'docs': 4}
put(plan / 'run_id', rid + '\n', made)
put(plan / 'repo', f'{CODE / "search-indexer"}\n', made)
put(plan / 'repo.identity', json.dumps({'root': str(CODE / 'search-indexer'), 'branch': 'main'}), made)
put(plan / 'goal.txt', goal + '\n', made)
put(plan / 'request.md', goal + '\n', made)
put(plan / 'max_parallel', '3\n', made)
put(plan / 'qa_threshold', 'P2\n', made)
put(plan / 'tasks.tsv', '# id deps difficulty files dwarf qa title\n' + ''.join('\t'.join(r) + '\n' for r in rows), made)
put(plan / 'waves.tsv', ''.join(f'{w}\t{t}\n' for t, w in wave.items()), made)
for t, *_ in rows:
    put(plan / 'tasks' / t / 'prompt.md', next(r[6] for r in rows if r[0] == t) + '.\n', made)
runs.append(plan)
os.utime(plan, (made, made))

(CONFIG / 'forge/runs').mkdir(parents=True)
put(CONFIG / 'forge/runs/lab.txt', ''.join(f'{r}\n' for r in runs))

# ---- memory
MEMORY = {
    'payments-api': [('verify', 'Run python3 -m pytest -q tests/test_payments.py before you say a change to a payment is done.', 'src/payments'),
                     ('trap', 'Money is integer cents everywhere: never a float, not even for a percentage.', 'src/payments'),
                     ('finding', 'Retries of a webhook run the handler twice when the first answer is slow: make handlers idempotent.', 'src/webhooks')],
    'web-dashboard': [('verify', 'npm run typecheck fails on unused exports: remove them, do not ignore them.', None),
                      ('trap', 'The orders table renders 50k rows in the demo account: measure with it.', 'src/orders')],
}
for name, items in MEMORY.items():
    for category, text, path in items:
        sh('bash', ROOT / 'scripts/forge-memory.sh', 'add', CODE / name, '--category', category, '--text', text, *(['--path', path] if path else []))

# ---- worktrees of three runs
for run, n in ((runs[0], 3), (newest[4], 2), (newest[7], 2)):
    repo, rid = CODE / run.parent.name, (run / 'run_id').read_text().strip()
    ids = [l.split('\t')[0] for l in (run / 'tasks.tsv').read_text().splitlines() if l and not l.startswith('#')][:n]
    for task in ids:
        sh('git', '-C', repo, 'worktree', 'add', '-q', '-b', f'forge/{rid}/{task}', CODE / '.forge-worktrees' / rid / task)
    if run is newest[4]:
        put(CODE / '.forge-worktrees' / rid / ids[0] / 'notes.txt', 'not committed\n')

# ---- skills and agents
SKILLS = {
    'pytest-tidy': 'Write pytest tests the way this team does: one behaviour a test, fixtures over setup, no sleeps.',
    'sql-migrations': 'Write a reversible migration with a plan for a large table: batches, locks, and how to go back.',
    'react-a11y': 'Check a React change for keyboard, focus and names, and fix what fails.',
    'release-notes': 'Turn merged pull requests into release notes a user can read.',
    'go-errors': 'Wrap and compare Go errors: what to wrap, when to use Is and As, what to log.',
}
for i, (name, text) in enumerate(SKILLS.items()):
    body = f'---\nname: {name}\ndescription: {text}\n---\n\n# {name}\n\n{text}\n'
    put(HOME / '.claude/skills' / name / 'SKILL.md', body)
    if i % 2 == 0:
        put(HOME / '.agents/skills' / name / 'SKILL.md', body)
put(CODE / 'web-dashboard/.claude/skills/design-tokens/SKILL.md', '---\nname: design-tokens\ndescription: The names of the colours and sizes of this app, and when to use each.\n---\n\nUse tokens.\n')
AGENTS = {
    'backend': ('Services and jobs: careful with data, tests first.', ['pytest-tidy', 'sql-migrations'], 'dwarf', 'Change the smallest thing that works. Say what you did not do.'),
    'strict-reviewer': ('Reviews for races, money and input that nobody checked.', ['pytest-tidy'], 'qa', 'Name the line and how it fails. No style remarks.'),
    'frontend': ('React pages with the keyboard in mind.', ['react-a11y'], 'dwarf, qa', 'Check every control with the keyboard alone.'),
}
for name, (text, skills, roles, body) in AGENTS.items():
    lines = ''.join(f'  - {s}\n' for s in skills)
    put(CONFIG / 'forge/agents' / f'{name}.md', f'---\nname: {name}\ndescription: "{text}"\nskills:\n{lines}mode: isolated\nroles: [{roles}]\nfallback: refuse\n---\n{body}\n')

# ---- chats
CHATS = [('payments-api', 'Where do refunds round?', 40, [('user', 'Where do refunds round, and could two currencies disagree?'),
          ('assistant', 'Refunds round once, in `src/payments/service.py`, after the conversion.\n\n- One currency: exact cents.\n- Two currencies: the rate has 6 decimals, so the refund can be 1 cent off.\n\nDo you want refunds to use the rate of the payment?')]),
         ('web-dashboard', 'Keyboard in the sidebar', 60 * 26, [('user', 'What would it take to move through the sidebar with the arrow keys?'),
          ('assistant', 'One component holds the list, so the change is small: a roving tab stop, Home and End, and type to find.')]),
         ('deploy-cli', 'Rollback without a plan', 60 * 24 * 4, [('user', 'Can we roll back when the plan file is gone?')])]
for name, title, minutes, talk in CHATS:
    at = int(now - minutes * 60)
    folder = DATA / 'forge/chats' / f'{name}-{time.strftime("%Y%m%d-%H%M%S", time.localtime(at))}'
    messages = [dict(id=f'm{i}', role=r, kind='message', text=t, at=at + i * 30) for i, (r, t) in enumerate(talk)]
    put(folder / 'chat.json', json.dumps(dict(v=1, made=at, repo=str(CODE / name), model='opus:high', title=title, messages=messages, turn=None)), at + 60)

put(CONFIG / 'forge/dash/prefs.json', json.dumps({'harnesses.checks': 'off', 'setup.done': True, 'terminal.shell': '/bin/sh', 'home.tour': 'done'}))
print('asks', asks, '\ndecide', decide, '\nstep', step, '\nplan', plan)
