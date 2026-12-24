"""A person's whole way through a run, with a stand-in for the model: flow.py FLOW...

Says what each step gave and goes on after a step that failed, so that one round shows as much as it can."""
import json, os, re, shutil, subprocess, sys, tempfile, threading, time, traceback
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get('FLOW_FORGE') or HERE.parents[1])
WIN = os.name == 'nt'
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc
L = Path(tempfile.mkdtemp(prefix=os.environ.get('FLOW_NAME', 'flow'))).resolve()  # a person's folder may have letters and spaces
PY, BASH = sys.executable, forge_proc.bash_executable()
for one in ('home', 'config', 'state', 'data', 'cache', 'bin', 'agents', 'src', 'local', 'roaming'):
    (L / one).mkdir()
for name in ('claude', 'codex'):
    shutil.copy(HERE / 'agent.py', L / 'agents' / name)
    # as npm writes them: by where they lie, not by a path with a person's name in it
    (L / 'bin' / name).write_bytes(f'#!/bin/sh\nexec "{Path(PY).as_posix()}" -X utf8 -I "$(dirname "$0")/../agents/{name}" "$@"\n'.encode())
    (L / 'bin' / name).chmod(0o755)
    if WIN:
        (L / 'bin' / (name + '.cmd')).write_bytes(f'@"{PY}" -X utf8 -I "%~dp0..\\agents\\{name}" %*\r\n'.encode())
(L / 'speed').write_text(os.environ.get('FLOW_SPEED', '0.25'))
(L / 'home' / '.gitconfig').write_text('[user]\n\tname = Ada\n\temail = ada@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n')
ENV = dict(os.environ, HOME=str(L / 'home'), USERPROFILE=str(L / 'home'), LOCALAPPDATA=str(L / 'local'), APPDATA=str(L / 'roaming'),
           XDG_CONFIG_HOME=str(L / 'config'), XDG_STATE_HOME=str(L / 'state'), XDG_DATA_HOME=str(L / 'data'), XDG_CACHE_HOME=str(L / 'cache'),
           FORGE_DATA_HOME=str(L / 'data' / 'forge'), LIVE_ROOT=str(L), PATH=os.pathsep.join([str(L / 'bin'), os.environ['PATH']]),
           FORGE_MEMORY='off', FORGE_RIPWIRE='off', LAB_BASH=BASH)
for gone in ('GITHUB_TOKEN', 'GH_TOKEN', 'CI'):
    ENV.pop(gone, None)
bad = []


def say(*words):
    print(*words, flush=True)


def fail(what, more=''):
    bad.append(what)
    say(f'!!! {what}\n' + '\n'.join('    | ' + line for line in str(more).strip().splitlines()[-40:]))


def table():
    """What runs of ours: the numbers and the command lines."""
    if not WIN:
        return subprocess.run(['ps', '-eo', 'pid,ppid,args'], capture_output=True, text=True).stdout
    rows = forge_proc.win_ps_table()
    return '\n'.join(f'{pid:6} {row[0]:6} {row[2][:170]}' for pid, row in sorted(rows.items())
                     if any(word in row[2].lower() for word in ('forge', 'flow', 'python', 'bash', 'claude', 'codex')))


def forge(*args, stdin=None, ok=(0,), quiet=False, cwd=None, timeout=120):
    """A forge command as the app gives it: through Git Bash, its output through pipes. Whoever reads a pipe waits until all that
    hold its other end are gone: what a command leaves running must not."""
    began = time.time()
    process = subprocess.Popen([BASH, str(ROOT / 'forge'), *map(str, args)], cwd=cwd or str(L), env=ENV, stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    got = {name: bytearray() for name in ('stdout', 'stderr')}

    def read(name):
        while True:
            piece = os.read(getattr(process, name).fileno(), 65536)
            if not piece: return
            got[name].extend(piece)
    readers = [threading.Thread(target=read, args=(name,), daemon=True) for name in got]
    for one in readers: one.start()
    try:
        process.stdin.write((stdin or '').encode()); process.stdin.close()
    except OSError:
        pass
    what = 'forge ' + ' '.join(map(str, args))[:150]
    try:
        process.wait(timeout)
    except subprocess.TimeoutExpired:
        there = table()
        process.kill()
        fail(f'{what} did not end in {timeout} s', got['stdout'].decode(errors='replace')[-2000:] + '\n' + got['stderr'].decode(errors='replace')[-2000:] + '\n' + there)
        return ''
    ended = time.time()
    for one in readers: one.join(max(0, ended + 4 - time.time()))
    if any(one.is_alive() for one in readers):
        fail(f'{what}: its output stays open {time.time() - ended:.0f} s after it ended', table())
    said, errors = (got[name].decode('utf-8', 'replace').replace('\r\n', '\n') for name in ('stdout', 'stderr'))
    if not quiet:
        say(f'  $ forge {" ".join(map(str, args))[:170]}   -> {process.returncode} ({ended - began:.1f} s)')
    if process.returncode not in ok:
        fail(f'{what} gave {process.returncode}, not {ok}', said[-1500:] + '\n' + errors[-2500:])
    return said


def data(*args, **more):
    said = forge(*args, **more)
    try:
        return json.loads(said)
    except ValueError:
        if said.strip():
            fail(f'forge {" ".join(map(str, args))[:120]} gave no JSON', said)
        return {}


def git(repo, *args):
    done = subprocess.run(['git', '-C', str(repo), *args], env=ENV, capture_output=True, text=True, encoding='utf-8', errors='replace')
    return (done.stdout + done.stderr).strip()


def until(check, seconds, every=0.4):
    late = time.time() + seconds
    while time.time() < late:
        said = check()
        if said:
            return said
        time.sleep(every)
    return check()


def shop(name='shop', lanes=False):
    S = L / 'src' / name
    for one in ('src/shop', 'tests', 'docs', '.forge'):
        (S / one).mkdir(parents=True)
    def put(path, text): (S / path).write_bytes(text.encode())
    put('README.md', '# Shop\n\nA small shop. Prices are floats today.\n')
    put('src/shop/__init__.py', '"""A small shop."""\n\n\ndef price(value: float) -> str:\n    """A price as a person reads it."""\n    return f"{value:.2f}"\n')
    put('src/shop/old_prices.py', '"""The old helpers."""\n\n\ndef cents(value: float) -> int:\n    return round(value * 100)\n')
    put('tests/test_shop.py', 'import unittest\n\nfrom shop import price\n\n\nclass PriceTests(unittest.TestCase):\n    def test_two_decimals(self):\n        self.assertEqual(price(3.5), "3.50")\n')
    put('tests/__init__.py', '')
    put('docs/guide.md', '# Guide\n\nHow the shop works.\n\n1. one\n2. two\n3. three\n')
    put('.forge/verify', 'PYTHONPATH=src python3 -m unittest discover -s tests\n')
    put('.gitignore', '__pycache__/\n')
    git(S, 'init', '-q'); git(S, 'add', '-A'); said = git(S, 'commit', '-qm', 'A small shop')
    if said: say('  git commit said:', said[:300])
    return S


def plan_of(repo, goal, *flags, run=()):
    (L / 'goal.md').write_text(goal + '\n', encoding='utf-8')
    models = [] if '--profile' in flags else ['--planner', 'sonnet:low:claude', '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude']
    made = data('run', 'plan', '--repo', repo, '--goal-file', L / 'goal.md', '--detach', '--plan', 'always', *models, *flags,
                *(['--', *run] if run else []))
    if not made.get('plan_dir'):
        return None
    plan = Path(made['plan_dir'])
    now = until(lambda: (lambda n: n if n.get('state') != 'planning' else None)(data('run', 'show', plan, quiet=True)), 120) or {}
    say(f'  planned: {now.get("state")}, tasks {[t["id"] for t in now.get("tasks", [])]}, repo {now.get("repo")}')
    if now.get('state') != 'waiting':
        fail(f'the plan is {now.get("state")}', json.dumps(now.get('failure') or now, indent=1)[-2500:])
        return None
    return plan


def statuses(plan):
    return {one.parent.name: 'MERGED' if (one.parent / 'merged').exists() else one.read_text().strip() for one in sorted(plan.glob('tasks/*/status'))}


def tail(path, lines=30):
    try:
        return '\n'.join(path.read_text(encoding='utf-8', errors='replace').splitlines()[-lines:])
    except OSError as error:
        return str(error)


def newest(plan, what):
    found = sorted(plan.glob(what), key=lambda p: p.stat().st_mtime)
    return found[-1] if found else None


def over(plan, seconds=240, what='run'):
    """Waits until the run (or what ends one) is over; its exit code."""
    def ended():
        now = data('run', 'show', plan, quiet=True)
        entry = now.get('run') if what == 'run' else (now.get('after') or {}).get(what)
        return entry if entry and (entry.get('exit') is not None or not entry.get('alive')) else None
    entry = until(ended, seconds, 1)
    if not entry:
        fail(f'{what} of {plan.name} is not over after {seconds} s: {statuses(plan)}', tail(newest(plan, f'{what}-*.log') or plan, 40))
        return None
    if entry.get('exit') is None:
        fail(f'{what} ended without an exit code', tail(Path(entry['log']), 40))
    return entry.get('exit')


def rest(plan, seconds=240):
    """Waits until what was started last on the run is over; its exit code."""
    log = until(lambda: max([*plan.glob('run-*.log'), *plan.glob('resume-*.log')], key=lambda p: int(p.stem.rpartition('-')[2]), default=None), 5)
    if log is None:
        return fail('nothing was started')
    done = log.with_suffix('.done')
    if not until(done.exists, seconds, 0.5):
        return fail(f'{log.name} is not over after {seconds} s: {statuses(plan)}', tail(log, 50))
    return int(done.read_text())


def merged(plan, code, wanted=0):
    all_of = statuses(plan)
    say(f'  the run ended with {code}: {all_of}; verification: {tail(plan / "verification.status", 1)}')
    if code != wanted or any(one != 'MERGED' for one in all_of.values()):
        fail(f'the run ended with {code}: {all_of}', tail(newest(plan, 'run-*.log') or plan, 60))
        for name, one in all_of.items():
            if one != 'MERGED':
                say(f'    -- {name}:\n' + '\n'.join('    : ' + line for line in tail(plan / 'tasks' / name / 'task.out', 25).splitlines()))
        return False
    return True


def leftover():
    """Stand-ins that still run, from what each wrote down when it began."""
    left = []
    for line in tail(L / 'calls.log', 100000).splitlines():
        try:
            call = json.loads(line)
        except ValueError:
            continue
        if forge_proc.pid_alive(call['pid']):
            table = forge_proc.win_ps_table() if WIN else {}
            if not WIN or 'python' in table.get(call['pid'], (0, '', ''))[2].lower():
                left.append((call['pid'], call['argv'][:4]))
    return left


# ---- what a person does
def whole():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 3]]')
    if not plan: return
    data('run', 'start', plan)
    if merged(plan, over(plan)):
        for verb, more in (('verify', []), ('review', []), ('integrate', ['--approved'])):
            data('run', verb, plan, *more)
            code = over(plan, 120, verb)
            say(f'  {verb}: {code}')
            if code != 0:
                fail(f'{verb} ended with {code}', tail(newest(plan, f'{verb}-*.log') or plan, 40))
        say('  main now:', git(repo, 'log', '--oneline', '-6').replace('\n', ' | '))
        if not (repo / 'src/shop/cart.py').exists():
            fail('the work is not in main', git(repo, 'status'))
        said = git(repo, 'status', '--short')
        if said: fail('main is not clean afterwards', said)
        forge('runs', 'rm', plan, '--yes')
        if plan.exists(): fail('the run dir is still there')
        say('  worktrees:', git(repo, 'worktree', 'list').replace('\n', ' | '), '; branches:', git(repo, 'branch').replace('\n', ' | '))


def stop():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 3]] [[speed 3]]')
    if not plan: return
    data('run', 'start', plan)
    if not until(lambda: 'RUNNING' in statuses(plan).values() and leftover(), 60): fail('no task began', tail(newest(plan, 'run-*.log') or plan))
    time.sleep(3)
    forge('control', 'stop', plan, '--now')
    code = over(plan, 40)
    say(f'  stopped: {code}, {statuses(plan)}')
    if code != 130: fail(f'Stop now ended it with {code}', tail(newest(plan, 'run-*.log') or plan))
    if until(lambda: not leftover(), 10) is False: fail('models go on after Stop now', leftover())
    (L / 'speed').write_text('0.05')
    forge('handoff', 'resume', plan, '--harness', 'forge-dash')
    merged(plan, rest(plan))


def graceful():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 5]] [[shape fan]]')
    if not plan: return
    data('run', 'start', plan)
    until(lambda: 'RUNNING' in statuses(plan).values(), 60)
    forge('control', 'drain', plan); time.sleep(1); forge('control', 'resume', plan)
    forge('control', 'show', plan, '--json', quiet=True)
    forge('control', 'stop', plan)
    code = over(plan, 120)
    say(f'  stopped once its tasks were done: {code}, {statuses(plan)}')
    if code != 130: fail(f'Stop ended it with {code}', tail(newest(plan, 'run-*.log') or plan))


def failing():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 4]] [[shape fan]] [[stuck cart]] [[fail coupons 1]]', run=('--retry-failed', '1'))
    if not plan: return
    data('run', 'start', plan)
    code = over(plan)
    say(f'  ended with {code}: {statuses(plan)}')
    if statuses(plan).get('coupons') != 'MERGED': fail('a task that failed once was not tried again', tail(newest(plan, 'run-*.log') or plan, 50))
    if statuses(plan).get('cart') not in ('FAIL', 'NEEDS_DECISION'): fail('the stuck task is ' + str(statuses(plan).get('cart')), tail(plan / 'tasks/cart/task.out'))
    forge('control', 'retry', plan, 'cart', '--steer', 'Mind the coupon that is larger than the cart.')
    forge('handoff', 'resume', plan, '--harness', 'forge-dash')
    say(f'  after another try: {rest(plan)}', statuses(plan))
    if 'Mind the coupon' not in ''.join(p.read_text(encoding='utf-8', errors='replace') for p in plan.glob('tasks/cart/**/*prompt*') if p.is_file()): fail('the message did not reach the next try')
    forge('control', 'accept', plan, 'cart', '--reason', 'The floor comes later.', '--approved')
    forge('handoff', 'resume', plan, '--harness', 'forge-dash')
    merged(plan, rest(plan))


def conflict():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 3]] [[from 6]] [[shape wide]] [[conflict]]')
    if not plan: return
    data('run', 'start', plan)
    code = over(plan)
    say(f'  ended with {code}: {statuses(plan)}')
    for name, one in statuses(plan).items():
        if one == 'CONFLICT':
            forge('control', 'retry', plan, name)
    forge('handoff', 'resume', plan, '--harness', 'forge-dash')
    merged(plan, rest(plan))


def split():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 3]] [[stuck cart]]')
    if not plan: return
    data('run', 'start', plan)
    say(f'  ended with {over(plan)}: {statuses(plan)}')
    if statuses(plan).get('cart') == 'MERGED': fail('the stuck task is merged?')
    data('run', 'split', plan, 'cart', '--reason', 'It is two things.', '--approved', '--harness', 'forge-dash', '--fresh')
    now = until(lambda: (lambda s: s if s.get('state') not in (None, 'working') else None)(data('run', 'show', plan, quiet=True).get('split') or {}), 90) or {}
    say('  the planner:', {k: now.get(k) for k in ('state', 'parts', 'text')})
    if now.get('state') != 'split': fail('it was not split', json.dumps(now)[:2000] + tail(newest(plan, 'split-*.log') or plan))
    merged(plan, rest(plan))


def groups():
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 4]] [[shape fan]] [[groups]]')
    if not plan: return
    data('run', 'start', plan)
    merged(plan, over(plan))


def chat():
    repo = shop()
    made = data('run', 'chat', 'new', '--repo', repo, '--model', 'sonnet:low:claude')
    talk = made.get('chat_dir')
    if not talk: return
    said = data('run', 'chat', 'say', talk, '--text-file', '-', stdin='I would like orders. Où est le café?')
    if not said.get('messages') or said['messages'][-1]['kind'] != 'message': fail('no answer', json.dumps(said, indent=1)[-2500:])
    elif 'café' not in json.dumps(said, ensure_ascii=False): fail('the letters are lost', said['messages'][0])
    said = data('run', 'chat', 'goal', talk)
    if not said.get('messages') or said['messages'][-1]['kind'] != 'goal': fail('no goal', json.dumps(said, indent=1)[-2500:])
    said = data('run', 'chat', 'say', talk, '--text-file', '-', stdin='And now? [[chaterror]]', ok=(4,))
    data('run', 'chat', 'show', talk, quiet=True); data('run', 'chat', 'list', quiet=True)
    data('run', 'chat', 'rm', talk)


def solo():
    repo = shop()
    (L / 'solo').mkdir()
    (L / 'solo' / 'prompt.md').write_text('Add a cart. [[n 1]]\n')
    forge('models', '--json', quiet=True); forge('harnesses', quiet=True, ok=(0, 1, 2)); forge('doctor', quiet=True, ok=(0, 1))
    said = subprocess.run([BASH, str(ROOT / 'scripts/forge-solo.sh'), str(L / 'solo'), '--repo', str(repo), '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude'], env=ENV, capture_output=True, text=True, errors='replace', cwd=str(repo), timeout=200)
    say('  a solo run ended with', said.returncode, tail(L / 'solo' / 'verdict', 1))
    if said.returncode: fail('the solo run', said.stdout[-2500:] + said.stderr[-2500:])


def profile():
    """A saved profile for the models and the limits, and every extra switched on, as `forge setup` leaves them."""
    where = L / 'config' / 'forge'; where.mkdir(parents=True, exist_ok=True)
    (where / 'decide.json').write_text(json.dumps(dict(version=1, features=dict(retro='on', brief='task', summaries='on'), profiles=dict(mine=dict(
        routing=dict(dwarf=dict(low=['sonnet:low:claude'], medium=['sonnet:medium:claude'], high=['opus:low:claude']),
                     qa=dict(low=['opus:low:claude'], medium=['opus:medium:claude'], high=['opus:high:claude']),
                     planner='sonnet:low:claude', final_reviewer='opus:medium:claude', escalate_after=2, escalate_effort=True),
        policy=dict(qa_threshold='P1', timeout=300, verify_retries=1, explore=0, retry_failed=1, infra_retries=2))))))
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 3]] [[fail cart 1]]', '--profile', 'mine')
    if plan:
        say('  the plan:', (plan / 'tasks.tsv').read_text().replace('\t', ' | '))
        data('run', 'start', plan)
        merged(plan, over(plan))
        say('  budgets:', {name: tail(plan / name, 1) for name in ('retry_budget', 'infra_budget', 'qa_threshold', 'timeout', 'final_qa', 'retro_mode', 'brief', 'summaries')})
        data('run', 'review', plan)
        say('  review:', over(plan, 120, 'review'))
        for odd in sorted(one for one in plan.rglob('*') if '\r' in one.name or '\uf00d' in one.name): fail('a file with a stray character in its name', odd)
    (where / 'decide.json').unlink()


def letters():
    """Words in other letters, in the goal and in what the models say."""
    repo = shop()
    git(repo, 'config', 'user.name', 'Zoë “Z” 日本')
    plan = plan_of(repo, 'Orders from a cart, “with a coupon” – für das Café → 日本 🍵. [[n 2]] [[letters]] [[fail cart 1]]')
    if not plan: return
    now = data('run', 'show', plan, quiet=True)
    if '🍵' not in json.dumps(now, ensure_ascii=False): fail('the goal lost its letters', json.dumps(now, ensure_ascii=False, indent=1)[:1500])
    if not all('“café” 日本' in t.get('title', '') for t in now.get('tasks', [])): fail('the titles lost their letters', [t.get('title') for t in now.get('tasks', [])])
    data('run', 'start', plan)
    if merged(plan, over(plan)):
        for verb, more in (('verify', []), ('review', []), ('integrate', ['--approved'])):
            data('run', verb, plan, *more)
            code = over(plan, 120, verb)
            say(f'  {verb}: {code}')
            if code != 0: fail(f'{verb} ended with {code}', tail(newest(plan, f'{verb}-*.log') or plan, 40))
        say('  main now:', git(repo, 'log', '--format=%an %s', '-6').replace('\n', ' | '))
    for one in sorted(plan.rglob('*')):
        if one.is_file() and one.suffix in ('.json', '.last', '.md', '.txt', '.tsv', '.log', '.prompt', '.out', '') and '.git' not in one.parts and 'node_modules' not in one.parts:
            text = one.read_bytes()
            if b'\xef\xbf\xbd' in text or 'â€'.encode() in text or 'Ã©'.encode() in text: fail('letters were lost in ' + str(one.relative_to(plan)), text.decode(errors='replace')[:300])


def server():
    """What the app shows of a run that ended: forge's data server reads it."""
    repo = shop()
    plan = plan_of(repo, 'Orders from a cart, with a coupon. [[n 2]]')
    if not plan: return
    data('run', 'start', plan)
    merged(plan, over(plan))
    import urllib.request
    began = subprocess.Popen([BASH, str(ROOT / 'forge'), 'ui', 'open', '--no-browser'], env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    out = began.communicate(timeout=60)[0]
    say('  ', out.strip()[-400:])
    where = re.search(r'http://[^\s]+', out)
    if not where: return fail('the data server did not start', out)
    base, _, token = where.group(0).partition('?token=')
    base = base.split('/#')[0].rstrip('/')
    def get(path):
        ask = urllib.request.Request(base + path, headers={'Authorization': 'Bearer ' + token.split('#')[0], 'Cookie': 'forge_ui=' + token.split('#')[0]})
        with urllib.request.urlopen(ask, timeout=30) as said: return json.loads(said.read())
    try:
        runs = get('/api/runs' + ('?token=' + token.split('#')[0] if token else ''))
        for one in runs.get('runs', []):
            say('  run:', {k: one.get(k) for k in ('key', 'run_id', 'status', 'repo', 'repo_root', 'warnings')})
            detail = get(f'/api/runs/{one["key"]}')
            say('  detail:', {k: detail.get(k) for k in ('state', 'landed')}, [(t['id'], t['status']) for t in detail.get('tasks', [])], 'warnings', detail.get('warnings'))
    except Exception as error:
        fail('the data server', traceback.format_exc())
    forge('ui', 'stop')


def late(name):
    say(f'!!! {name} is still not over: what runs\n' + '\n'.join('    | ' + line for line in table().splitlines()))


import faulthandler
for name in sys.argv[1:]:
    say(f'\n================ {name}')
    began = time.time()
    alarm = threading.Timer(330, late, [name]); alarm.daemon = True; alarm.start()
    faulthandler.dump_traceback_later(360, exit=True)
    try:
        globals()[name]()
    except Exception:
        fail(f'{name} broke', traceback.format_exc())
    left = leftover()
    if left: fail('still running afterwards', left)
    say(f'---- {name}: {time.time() - began:.0f} s')
    alarm.cancel(); faulthandler.cancel_dump_traceback_later()
    (L / 'speed').write_text(os.environ.get('FLOW_SPEED', '0.25'))
    shutil.rmtree(L / 'src', ignore_errors=True)
print('\n' + (f'{len(bad)} faults:\n  ' + '\n  '.join(bad) if bad else 'nothing went wrong'))
sys.exit(1 if bad else 0)
