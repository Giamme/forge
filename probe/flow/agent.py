#!/usr/bin/python3 -I
"""A stand-in for claude and codex: it plans, writes files, reviews and chats, over real seconds, and calls no model.

What it does is told by tags in the goal, which every prompt of a run carries:
  [[n 7]] [[from 3]] [[shape fan|chain|wide]] [[speed 0.3]] [[plan refuse|crash|silent|limit|slow|empty]] [[groups]] [[later]]
  [[ask cart]] [[fail cart 2]] [[stuck cart]] [[limit cart 60]] [[crash cart]] [[none cart]] [[conflict]]
  [[verify]] [[final]] [[huge cart]] [[binary cart]] [[odd cart]] [[rename cart]] [[nits cart]] [[hidden cart]]
  [[sub cart]] (split into cart-code and cart-tests) and with it [[deep cart]] (cart-code is split again, into cart-lines and cart-rules)
  [[split whole|crash|limit|silent|bad|slow]] what the planner says when it is asked to split one task of a run (else: two parts)
"""
import hashlib, json, os, re, select, subprocess, sys, time
from pathlib import Path

LIVE = Path(os.environ.get('LIVE_ROOT') or '/tmp/live')
A = sys.argv[1:]
NAME = Path(sys.argv[0]).name
HELP = ('-p --print --resume --model --add-dir --effort --permission-mode --allowedTools --disallowed-tools --disallowedTools '
        '--dangerously-skip-permissions -m -C -o -c -s --skip-git-repo-check --approve-for-me --base --uncommitted --image '
        '--dangerously-bypass-approvals-and-sandbox --output-format --verbose --input-format --replay-user-messages --json '
        '--include-partial-messages --mcp-config --strict-mcp-config --settings --setting-sources --plugin-dir --session-id')

if '--version' in A or '-v' in A:
    print('2.1.212 (Claude Code)' if NAME == 'claude' else 'codex-cli 0.171.0'); sys.exit()
if '--help' in A:
    print('\n'.join('  ' + f + ' <value>' for f in HELP.split())); sys.exit()
if not ('-p' in A or (A and A[0] == 'exec')):
    os.execv(str(LIVE / 'fakes' / NAME), [NAME, *A])      # a terminal, or a question of the app's: the e2e's stand-in

CLAUDE = NAME != 'codex'


def flag(name):
    return A[A.index(name) + 1] if name in A else None


with open(LIVE / 'calls.log', 'a') as f:
    f.write(json.dumps({'at': round(time.time(), 1), 'pid': os.getpid(), 'name': NAME, 'argv': A, 'cwd': os.getcwd()}) + '\n')

# ---- stdin: the prompt, and what is said while it works
LIVE_IN = '--input-format' in A
buf, eof = b'', False


def line(timeout):
    global buf, eof
    end = time.time() + timeout
    while b'\n' not in buf:
        if eof:
            return ''
        left = end - time.time()
        if left <= 0 or not select.select([0], [], [], left)[0]:
            return None
        chunk = os.read(0, 65536)
        if not chunk:
            eof = True
        buf += chunk
    one, buf = buf.split(b'\n', 1)
    return one.decode('utf-8', 'replace')


said = []
if LIVE_IN:
    first = json.loads(line(30) or '{}')
    PROMPT = first['message']['content'][0]['text'] if isinstance(first['message']['content'], list) else first['message']['content']
else:
    PROMPT = sys.stdin.read()

TAGS = {}
for word, rest in re.findall(r'\[\[([a-z]+)((?:\s+[^\[\]\s]+)*)\]\]', PROMPT):
    TAGS.setdefault(word, []).append(rest.split())


def tag(word, target=None):
    """The words after a tag, for one task when it names one; None when the goal has none."""
    for rest in TAGS.get(word, []):
        if target is None or not rest or rest[0] == target:
            return rest
    return None


def speed():
    try:
        s = float((LIVE / 'speed').read_text())
    except (OSError, ValueError):
        s = 1.0
    own = tag('speed')
    return s * (float(own[0]) if own else 1.0)


run_dir = Path(flag('--add-dir') or (os.path.dirname(flag('-o')) if flag('-o') else '.')).resolve()
TASK = run_dir.name if run_dir.parent.name == 'tasks' else None
CWD = Path(flag('-C') or os.getcwd())
READ_ONLY = '--disallowed-tools' in A or 'sandbox_mode="read-only"' in A or 'review' in A[:2]
SESSION = flag('--resume') or (A[2] if A[:2] == ['exec', 'resume'] else None) or '%s-%04x-4000-8000-%012x' % (
    hashlib.sha1(str(time.time()).encode()).hexdigest()[:8], os.getpid() & 0xffff, time.time_ns() & 0xffffffffffff)


def count(role):
    """How many times this task's role was called, this one included."""
    p = LIVE / 'state' / (hashlib.sha1(str(run_dir).encode()).hexdigest()[:12] + '.' + role)
    p.parent.mkdir(parents=True, exist_ok=True)
    n = int(p.read_text()) + 1 if p.exists() else 1
    p.write_text(str(n))
    return n


# ---- talking as claude or codex does
def emit(event):
    if CLAUDE:
        event.setdefault('session_id', SESSION)
    sys.stdout.write(json.dumps(event, ensure_ascii=False) + '\n'); sys.stdout.flush()      # as the real ones: letters as they are


steps, usage = 0, [0, 0, 0]


def hear(seconds):
    """Waits, taking in what is said meanwhile."""
    end = time.time() + seconds * speed()
    if not LIVE_IN:
        time.sleep(max(0.0, end - time.time())); return
    while time.time() < end:
        got = line(max(0.0, end - time.time()))
        if got is None:
            return
        if got == '':
            time.sleep(max(0.0, end - time.time())); return
        said.append(json.loads(got))


def boundary():
    """A tool came back: what was said meanwhile joins the turn."""
    while said:
        m = said.pop(0)
        emit(dict(m, isReplay=True))
        c = m['message']['content']
        STEERED.append(c if isinstance(c, str) else ' '.join(x.get('text', '') for x in c))


STEERED = []


def say(text, kind='text'):
    global steps
    steps += 1
    usage[0] += 900; usage[1] += 11000; usage[2] += len(text) // 4 + 20
    if CLAUDE:
        mid = 'msg_%04d' % steps
        if '--include-partial-messages' in A:
            emit({'type': 'stream_event', 'event': {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'text', 'text': ''}}})
            for i in range(0, len(text), 24):
                emit({'type': 'stream_event', 'event': {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': text[i:i + 24]}}})
                time.sleep(0.06 * speed())
            emit({'type': 'stream_event', 'event': {'type': 'content_block_stop', 'index': 0}})
        emit({'type': 'assistant', 'message': {'id': mid, 'role': 'assistant', 'model': flag('--model'), 'content': [{'type': 'thinking', 'thinking': text} if kind == 'think' else {'type': 'text', 'text': text}],
                                               'usage': {'input_tokens': 900, 'cache_read_input_tokens': 11000, 'output_tokens': len(text) // 4 + 20}}})
    else:
        emit({'type': 'item.completed', 'item': {'id': 'item_%d' % steps, 'type': 'reasoning' if kind == 'think' else 'agent_message', 'text': text}})


def tool(name, args, result, seconds=1.0, error=False):
    global steps
    steps += 1
    usage[0] += 700; usage[1] += 14000; usage[2] += 60
    if CLAUDE:
        tid = 'toolu_%04d' % steps
        emit({'type': 'assistant', 'message': {'id': 'msg_%04d' % steps, 'role': 'assistant', 'model': flag('--model'), 'content': [{'type': 'tool_use', 'id': tid, 'name': name, 'input': args}],
                                               'usage': {'input_tokens': 700, 'cache_read_input_tokens': 14000, 'output_tokens': 60}}})
        hear(seconds)
        out = result() if callable(result) else result
        emit({'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': tid, 'content': out, 'is_error': error}]}})
        boundary()
    else:
        item = {'id': 'item_%d' % steps}
        if name in ('Write', 'Edit'):
            hear(seconds); result() if callable(result) else None
            emit({'type': 'item.completed', 'item': dict(item, type='file_change', status='completed', changes=[{'path': args['file_path'], 'kind': 'add' if name == 'Write' else 'update'}])})
            return
        command = args.get('command') or ('cat ' + args['file_path'] if 'file_path' in args else 'rg ' + json.dumps(args.get('pattern', '')))
        emit({'type': 'item.started', 'item': dict(item, type='command_execution', command="/bin/bash -lc '%s'" % command, aggregated_output='', exit_code=None, status='in_progress')})
        hear(seconds)
        out = result() if callable(result) else result
        emit({'type': 'item.completed', 'item': dict(item, type='command_execution', command="/bin/bash -lc '%s'" % command, aggregated_output=out, exit_code=1 if error else 0, status='failed' if error else 'completed')})


def sh(command):
    def go():
        p = subprocess.run([os.environ.get('LAB_BASH', '/bin/bash'), '-c', command], cwd=CWD, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', stdin=subprocess.DEVNULL)
        return p.stdout[-6000:] or '(no output)'
    return go


def bash(command, seconds=1.5, does=''):
    tool('Bash', {'command': command, 'description': does or command}, sh(command), seconds)


def read(path, seconds=0.6):
    def go():
        try:
            return ''.join('%6d\t%s' % (i, l) for i, l in enumerate((CWD / path).read_text().splitlines(True), 1))[:6000]
        except OSError as e:
            return str(e)
    tool('Read', {'file_path': str(CWD / path)}, go, seconds)


def write(path, text, seconds=1.2):
    def go():
        p = CWD / path
        p.parent.mkdir(parents=True, exist_ok=True)
        (p.write_bytes if isinstance(text, bytes) else p.write_text)(text)
        return 'File created successfully at: %s' % p
    tool('Write', {'file_path': str(CWD / path), 'content': text if isinstance(text, str) else '(binary)'}, go, seconds)


def edit(path, old, new, seconds=1.0):
    def go():
        p = CWD / path
        t = p.read_text()
        p.write_text(t.replace(old, new, 1))
        return 'The file %s has been updated.' % p
    tool('Edit', {'file_path': str(CWD / path), 'old_string': old, 'new_string': new}, go, seconds)


def done(text, error=False):
    if tag('letters') is not None:
        text = 'C’est prêt – “10 %” → 日本 🍵.\n\n' + text
    if CLAUDE:
        ask = '--include-partial-messages' in A
        say(text) if ask else emit({'type': 'assistant', 'message': {'id': 'msg_last', 'role': 'assistant', 'model': flag('--model'), 'content': [{'type': 'text', 'text': text}], 'usage': {'input_tokens': 900, 'output_tokens': len(text) // 4}}})
        emit({'type': 'result', 'subtype': 'success', 'is_error': error, 'result': text, 'total_cost_usd': round(usage[2] * 1.5e-5 + usage[1] * 3e-7, 4),
              'usage': {'input_tokens': usage[0], 'cache_read_input_tokens': usage[1], 'cache_creation_input_tokens': 2100, 'output_tokens': usage[2] + len(text) // 4}})
        while LIVE_IN:                       # as the real one: it stays up for what is said next
            got = line(1)
            if got == '':
                time.sleep(3600)
            if got:
                m = json.loads(got); emit(dict(m, isReplay=True)); hear(1.5)
                emit({'type': 'assistant', 'message': {'id': 'msg_late', 'role': 'assistant', 'content': [{'type': 'text', 'text': 'Noted, and done as you said.'}]}})
                emit({'type': 'result', 'subtype': 'success', 'is_error': False, 'result': text + '\n\nNoted what you said at the end too.', 'usage': {'input_tokens': 100, 'output_tokens': 20}})
    else:
        emit({'type': 'item.completed', 'item': {'id': 'item_last', 'type': 'agent_message', 'text': text}})
        Path(flag('-o')).write_text(text)
        emit({'type': 'turn.completed', 'usage': {'input_tokens': usage[0] + usage[1], 'cached_input_tokens': usage[1], 'output_tokens': usage[2] + len(text) // 4}})
    sys.exit(0)


def begin():
    if CLAUDE:
        emit({'type': 'system', 'subtype': 'init', 'cwd': str(CWD), 'model': flag('--model'), 'tools': ['Bash', 'Read', 'Edit', 'Write', 'Grep', 'Glob']})
        if LIVE_IN:
            emit(dict(first, isReplay=True))
    else:
        emit({'type': 'thread.started', 'thread_id': SESSION}); emit({'type': 'turn.started'})


def limit(rest, role):
    """Out of quota for the first N seconds since this task's role was first called."""
    if rest is None:
        return
    p = LIVE / 'state' / ('limit.' + hashlib.sha1((str(run_dir) + role).encode()).hexdigest()[:12])
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists():
        p.write_text(str(time.time()))
    until = float(p.read_text()) + float(next((r for r in rest if r.isdigit()), '60'))
    if time.time() < until:
        time.sleep(1.5 * speed())
        sys.stderr.write('Claude AI usage limit reached|%d\n' % until); sys.exit(1)


# ---- the shop's parts: id, title, difficulty, deps, what it is about
PARTS = [
    ('prices', 'Keep every price in whole cents', 'medium', [], 'Money'),
    ('cart', 'Add and take out items of a cart', 'medium', ['prices'], 'Cart'),
    ('coupons', 'Take a coupon off the total', 'high', ['prices'], 'Coupon'),
    ('orders', 'Turn a cart into an order', 'high', ['cart', 'coupons'], 'Order'),
    ('receipt', 'Print a receipt a person can read', 'low', ['orders'], 'Receipt'),
    ('orders-docs', 'Say how to place an order', 'low', ['orders'], None),
    ('stock', 'Never sell what is not in stock', 'high', ['prices'], 'Stock'),
    ('search', 'Find a product by part of its name', 'medium', [], 'Search'),
    ('export', 'Write the orders of a day as CSV', 'low', ['orders'], 'Export'),
    ('mail', 'Send the receipt by mail', 'medium', ['receipt'], 'Mail'),
    ('audit', 'Keep who changed an order and when', 'medium', ['orders'], 'Audit'),
    ('returns', 'Take an order back', 'high', ['orders', 'stock'], 'Return'),
    ('tax', 'Add the tax of each country', 'high', ['prices'], 'Tax'),
    ('rates', 'Read the exchange rates of the day', 'medium', ['prices'], 'Rate'),
    ('wishes', 'Keep a list of wishes', 'low', ['search'], 'Wish'),
    ('points', 'Give points for each order', 'medium', ['orders'], 'Points'),
    ('reports', 'Sum up a month of orders', 'medium', ['export', 'tax'], 'Report'),
    ('limits', 'Stop a cart over its limit', 'low', ['cart'], 'Limit'),
    ('gifts', 'Wrap an order as a gift', 'low', ['orders'], 'Gift'),
    ('cleanup', 'Drop the old price helpers', 'low', ['orders', 'receipt', 'export'], None),
]


def files_of(pid, what):
    if pid == 'orders-docs':
        return ['docs/orders.md']
    name = pid.replace('-', '_')
    return ['src/shop/%s.py' % name, 'tests/test_%s.py' % name]


def code_of(pid, what, extra=''):
    n = pid.replace('-', '_')
    c = what or 'Part'
    return f'''"""{c} of the shop."""
from __future__ import annotations

from dataclasses import dataclass, field


class {c}Error(ValueError):
    """What a {c.lower()} refuses, with the words a person reads."""


@dataclass(frozen=True)
class {c}Line:
    name: str
    cents: int
    count: int = 1

    @property
    def total(self) -> int:
        return self.cents * self.count


@dataclass
class {c}:
    """A {c.lower()} holds its lines in the order they came."""

    lines: list[{c}Line] = field(default_factory=list)

    def add(self, name: str, cents: int, count: int = 1) -> "{c}":
        if not name.strip():
            raise {c}Error("a line needs a name")
        if cents < 0 or count < 1:
            raise {c}Error("a price is zero or more, a count one or more")
        self.lines.append({c}Line(name.strip(), cents, count))
        return self

    def take_out(self, name: str) -> "{c}":
        kept = [line for line in self.lines if line.name != name]
        if len(kept) == len(self.lines):
            raise {c}Error(f"{{name}} is not in it")
        self.lines = kept
        return self

    @property
    def total(self) -> int:
        return sum(line.total for line in self.lines)
{extra}

def shown(cents: int) -> str:
    """{n}: cents as a person reads them."""
    return f"{{cents // 100}}.{{cents % 100:02d}}"
'''


def test_of(pid, what, broken=False):
    n, c = pid.replace('-', '_'), what or 'Part'
    return f'''import unittest

from shop.{n} import {c}, {c}Error, shown


class {c}Tests(unittest.TestCase):
    def test_the_total_is_the_sum_of_its_lines(self):
        it = {c}().add("tea", 350, 2).add("cup", 1200)
        self.assertEqual(it.total, {1899 if broken else 1900})

    def test_a_line_that_is_not_in_it_is_refused(self):
        with self.assertRaises({c}Error):
            {c}().take_out("tea")

    def test_cents_read_as_money(self):
        self.assertEqual(shown(1905), "19.05")


if __name__ == "__main__":
    unittest.main()
'''


# ---- planner
def split_one():
    """One task of a run is put to the planner, whose prompt does not carry the goal: its tags are read where it is kept."""
    root = run_dir
    while root != root.parent and not (root / 'goal.txt').exists() and not (root / 'request.md').exists() or root.name in ('sub', 'split'):
        root = root.parent
    for name in ('goal.txt', 'request.md'):
        if (root / name).exists():
            for word, rest in re.findall(r'\[\[([a-z]+)((?:\s+[^\[\]\s]+)*)\]\]', (root / name).read_text()):
                TAGS.setdefault(word, []).append(rest.split())
    mode = (tag('split') or [''])[0]
    begin()
    if mode == 'limit':
        limit(['600'], 'planner')
    if mode == 'crash':
        hear(3); sys.stderr.write('Error: the connection was closed before a reply came\n'); sys.exit(1)
    pid, title = re.search(r'Its id is `([^`]+)`, its difficulty `\w+`, its title "(.*?)"\. Its prompt', PROMPT, re.S).groups()
    say('I will read what the task asks for, and what was tried so far.')
    bash('git log --oneline | head; git diff --stat HEAD~1', 1.5, 'See the work so far')
    tool('Grep', {'pattern': 'def |class ', 'path': str(CWD / 'src')}, sh('grep -rn "def \\|class " src | head -40'), 1.2)
    hear(60 if mode == 'slow' else 6)
    if mode == 'silent':
        done('I would rather not split this: the module is small.')
    files = re.search(r"inside this task's files\*\* \((.*?)\)", PROMPT)[1].split(', ')
    if mode == 'whole':
        done('```forge-plan\n' + json.dumps({'reason': 'The module is 40 lines, and its tests need all of it.', 'tasks': [
            {'id': pid, 'deps': [], 'difficulty': 'medium', 'files': files, 'title': title, 'approach': '', 'prompt': 'All of it.\n\n## Acceptance criteria\n\n- It works.'}]}, indent=1) + '\n```')
    if mode == 'bad':
        files = ['somewhere/else.py']
    first, last = files[0], files[-1]
    one = first == last
    done('Two people could work on it side by side.\n\n```forge-plan\n' + json.dumps({'reason': 'What it holds and what proves it are two pieces of work.', 'tasks': [
        {'id': pid[:30] + ('-lines' if one else '-code'), 'deps': [], 'difficulty': 'medium', 'files': [first], 'title': title + (': its lines' if one else ': the module'), 'approach': 'As the other modules.',
         'prompt': f'Write `{first}`.\n\n## Acceptance criteria\n\n- `{first}` exists.'},
        {'id': pid[:30] + ('-rules' if one else '-tests'), 'deps': [pid[:30] + '-lines'] if one else [], 'difficulty': 'low', 'files': [last], 'title': title + (': what it refuses' if one else ': its tests'), 'approach': '',
         'prompt': f'Write `{last}`.\n\n## Acceptance criteria\n\n- `{last}` exists.'}]}, indent=1) + '\n```')


def planner():
    if 'One task of the plan is in front of you' in PROMPT:
        split_one()
    begin()
    mode = (tag('plan') or [''])[0]
    if mode == 'limit':
        limit(['600'], 'planner')
    if mode == 'crash':
        hear(3); sys.stderr.write('Error: the connection was closed before a reply came\n'); sys.exit(1)
    say('I will read the shop first, to see what is there and where the seams are.')
    bash('git log --oneline | head; ls -R src tests docs', 1.5, 'See what is there')
    read('README.md'); read('src/shop/__init__.py')
    tool('Grep', {'pattern': 'def |class ', 'path': str(CWD / 'src')}, sh('grep -rn "def \\|class " src | head -40'), 1.2)
    if mode == 'slow':
        for i in range(60):
            hear(3); say('Still reading: file %d of 60.' % (i + 1))
    hear(3)
    say('The prices come first: every other part counts on them. The rest splits by module.', 'think')
    hear(3)
    if mode == 'silent':
        done('I could not find a way to split this.')
    if mode == 'refuse':
        done('Here is the plan.\n\n```forge-plan\n{"tasks": [{"id": "Bad Id", "deps": ["nowhere"], "difficulty": "medium", "files": [], "title": "", "approach": "", "prompt": "x"}]}\n```')
    if mode == 'empty':
        done('```forge-plan\n{"tasks": []}\n```')
    if re.search(r'Make the checks pass after|Fix what the final review found', PROMPT) and tag('n') is None:
        checks = 'Make the checks pass after' in PROMPT
        f = 'tests/test_prices.py' if checks else 'src/shop/cart.py'
        done('One place is wrong, so the plan has one task.\n\n```forge-plan\n' + json.dumps({'tasks': [{'id': 'mend', 'deps': [], 'difficulty': 'low', 'risk': 'low', 'files': [f], 'title': 'Count the total of the test in whole cents' if checks else 'Say why a line cannot be taken out',
            'approach': 'Change the one line that is wrong.', 'prompt': 'Put `%s` right.\n\n## Acceptance criteria\n\n- All the tests of the shop pass.' % f}]}, indent=1) + '\n```')
    n = int((tag('n') or ['5'])[0])
    shape = (tag('shape') or ['fan'])[0]
    at = re.search(r'This is stage (\d+) of a larger goal', PROMPT)
    at = (int(at.group(1)) - 1) * n if at else 0       # each stage makes the next parts
    at += int((tag('from') or ['1'])[0]) - 1
    parts = [list(p) for p in PARTS[at:at + n]]
    ids = [p[0] for p in parts]
    tasks = []
    for i, (pid, title, diff, deps, what) in enumerate(parts):
        deps = [] if shape == 'wide' else [ids[i - 1]] if shape == 'chain' and i else [d for d in deps if d in ids]
        files = files_of(pid, what)
        if pid == 'cleanup':
            files = ['src/shop/old_prices.py']
        test = ' python3 -m unittest %s passes.' % files[1].replace('/', '.')[:-3] if len(files) > 1 else ' The page names every command it shows.'
        task = {'id': pid, 'deps': deps, 'difficulty': diff, 'risk': 'low' if diff == 'low' else 'medium', 'files': files, 'title': title,
                'approach': 'Keep the shape of the other modules: a dataclass that holds its lines, an error of its own with words a person reads, and prices as whole cents.',
                'prompt': f'{title}.\n\nWrite `{files[0]}`' + (f' with its tests in `{files[1]}`' if len(files) > 1 else '') + '. Prices are whole cents everywhere. What it refuses says why in one sentence.\n\n## Acceptance criteria\n\n- `' + files[0] + '` exists and does what the title says.\n-' + test}
        if tag('sub', pid) is not None and len(files) > 1:
            task['subtasks'] = [
                {'id': pid + '-code', 'deps': [], 'difficulty': 'medium', 'files': [files[0]], 'title': title + ': the module', 'approach': '', 'prompt': f'Write `{files[0]}`.\n\n## Acceptance criteria\n\n- `{files[0]}` exists.'},
                {'id': pid + '-tests', 'deps': [], 'difficulty': 'low', 'files': [files[1]], 'title': title + ': its tests', 'approach': '', 'prompt': f'Write `{files[1]}`.\n\n## Acceptance criteria\n\n- `{files[1]}` exists.'}]
            task['reason'] = 'The module and its tests can be written side by side.'
            if tag('deep', pid) is not None:      # the module's part is split once more
                rules = 'src/shop/%s_rules.py' % pid
                task['files'] = files + [rules]
                code = task['subtasks'][0]
                code['files'] = [files[0], rules]
                code['reason'] = 'What it holds and what it refuses are two modules.'
                code['subtasks'] = [
                    {'id': pid + '-lines', 'deps': [], 'difficulty': 'medium', 'files': [files[0]], 'title': title + ': its lines', 'approach': '', 'prompt': f'Write `{files[0]}`.\n\n## Acceptance criteria\n\n- `{files[0]}` exists.'},
                    {'id': pid + '-rules', 'deps': [], 'difficulty': 'low', 'files': [rules], 'title': title + ': what it refuses', 'approach': '', 'prompt': f'Write `{rules}`.\n\n## Acceptance criteria\n\n- `{rules}` exists.'}]
        if tag('letters') is not None:
            task['title'] += ' – “café” 日本'
            task['approach'] += ' It’s “easy” → 🍵.'
        tasks.append(task)
    plan = {'tasks': tasks}
    if tag('groups') is not None and len(ids) > 2:
        half = max(1, len(ids) // 2)
        plan['groups'] = [{'id': 'base', 'title': 'What a cart is made of', 'goal': 'Prices, carts and coupons work by themselves.', 'members': ids[:half]},
                          {'id': 'orders-all', 'title': 'From a cart to an order', 'goal': 'A cart becomes an order with a receipt.', 'members': ids[half:]}]
    if tag('later') is not None and 'of a larger goal' not in PROMPT:
        plan['later'] = [{'title': 'Pay by card', 'goal': 'Take a payment for an order.'}, {'title': 'Ship it', 'goal': 'Hand an order over to a carrier.'}]
    done('The shop has one module per part, so the plan has one task per part.\n\n```forge-plan\n' + json.dumps(plan, indent=1, ensure_ascii=False) + '\n```')


# ---- implementer
def dwarf():
    begin()
    n = count('dwarf')
    limit(tag('limit', TASK), 'dwarf')
    if tag('crash', TASK) is not None:
        hear(2); sys.stderr.write('Error: segmentation fault in the renderer\n'); sys.exit(134)
    owned = re.search(r'^Files this task owns: (.*)$', PROMPT, re.M)
    files = [f for f in re.split(r'[,\s]+', owned.group(1).strip()) if f and f != '.'] if owned else []
    base = TASK or 'task'
    part = next((p for p in PARTS if p[0] == base or base.startswith(p[0] + '-')), None)
    what = part[4] if part else 'Part'
    if not files:
        files = ['src/shop/part.py', 'tests/test_part.py']
    mod = next((f for f in files if f.endswith('.py') and not f.startswith('tests/')), None)
    pid = Path(mod).stem if mod else (Path(files[0]).stem[5:] if Path(files[0]).stem.startswith('test_') else base)
    again = 'Your previous attempt' in PROMPT or 'The user answered your question' in PROMPT
    if '# Resolve a merge conflict' in PROMPT:
        say('Both sides wrote the same line. I will keep what each of them adds.')
        bash('git diff --name-only --diff-filter=U; git diff | head -40', 1.0, 'See what collided')
        hear(3)
        if 'hard' in (tag('conflict') or []):
            done('I could not see which of the two should win, so I left the file as it is.')
        def together():
            p = CWD / 'src/shop/__init__.py'
            text = p.read_text()
            names = re.findall(r'__all__ = \["(\w+)"\]', text)
            p.write_text(re.sub(r'<<<<<<<.*?>>>>>>>[^\n]*\n', '__all__ = %s\n' % json.dumps(names), text, flags=re.S))
            return 'updated'
        tool('Edit', {'file_path': str(CWD / 'src/shop/__init__.py'), 'old_string': '<<<<<<<', 'new_string': '__all__'}, together, 1.0)
        bash('PYTHONPATH=src python3 -m unittest discover -s tests 2>&1 | tail -4', 1.5, 'Run the tests')
        done('Both names are in `__all__` now, and the tests pass.')
    say('I will look at the modules beside this one first.' if not again else 'I will read what was found, and what is there now.')
    bash('git status --short; ls src/shop tests', 1.0, 'See what is there')
    read('src/shop/__init__.py')
    hear(2 + (len(base) * 7) % 5)
    if tag('ask', TASK) is not None and 'The user answered your question' not in PROMPT and n == 1:
        bash('grep -rn "round" src | head', 1.0)
        done('I read the shop and can write this in either of two ways, and the difference is one a customer sees.\n\nShould a total be rounded for each line, or once for the whole order? Two lines of 0.335 come to 0.68 the first way and 0.67 the second. I cannot go on without knowing which one you want.')
    if tag('none', TASK) is not None:
        done('Everything this task asks for is there already, so I changed nothing.')
    if base in ('orders-docs',):
        write('docs/orders.md', '# Orders\n\nAn order starts from a cart.\n\n```python\nfrom shop.orders import Order\n\nOrder().add("tea", 350, 2).total\n```\n\n| Part | What it does |\n|---|---|\n| `Cart` | holds the items |\n| `Coupon` | takes something off |\n| `Order` | is what a person buys |\n')
        done('I wrote `docs/orders.md`: how an order starts from a cart, with an example that runs.')
    if base == 'mend':
        f = files[0]
        if f.startswith('tests/'):
            edit(f, '1899', '1900')
        else:
            bash('echo "# a line that is not there is refused" >> %s; tail -2 %s' % (f, f), 1.0, 'Say it in the module')
        bash('PYTHONPATH=src python3 -m unittest discover -s tests 2>&1 | tail -4', 1.5, 'Run the tests')
        done('The one line is right now, and all the tests of the shop pass.')
    if base == 'cleanup':
        bash('git rm -q src/shop/old_prices.py && echo gone', 1.0, 'Take the old helpers out')
        done('The old helpers are gone. Nothing used them.')
    extra = ''
    fixed = n > int((tag('fail', TASK) or ['', '1'])[1] if len(tag('fail', TASK) or []) > 1 else 1)
    if tag('fail', TASK) is not None and fixed:
        extra = f'''
    def off(self, cents: int) -> int:
        """The total with `cents` off, never below zero."""
        return max(0, self.total - cents)
'''
    for f in files:
        if f.startswith('tests/') or '/test_' in f:
            write(f, test_of(pid, what, broken=tag('verify') is not None and base == 'prices'))
        elif f.endswith('.py'):
            if again and (CWD / f).exists():
                edit(f, '    @property\n    def total(self) -> int:\n        return sum(', (extra.strip('\n') + '\n\n' if extra else '') + '    @property\n    def total(self) -> int:\n        # each line is counted once\n        return sum(')
            else:
                write(f, code_of(pid, what, extra))
        elif f.endswith('.md'):
            write(f, '# %s\n\nWritten for this task.\n' % base)
    if tag('conflict') is not None:                # both sides write a file neither named
        def go():
            p = CWD / 'src/shop/__init__.py'
            p.write_text(p.read_text().split('\n__all__')[0].rstrip() + '\n__all__ = ["%s"]\n' % pid)
            return 'updated'
        tool('Edit', {'file_path': str(CWD / 'src/shop/__init__.py'), 'old_string': '__all__', 'new_string': pid}, go, 1.0)
    if tag('huge', TASK) is not None:
        write('src/shop/data/products.json', '[\n' + ',\n'.join('  {"id": %d, "name": "Product %d", "cents": %d, "words": "%s"}' % (i, i, i * 7 % 9973, 'lorem ipsum ' * 6) for i in range(12000)) + '\n]\n')
        write('src/shop/data/one_line.min.js', 'var a=' + '"' + 'x' * 400000 + '"')
    if tag('binary', TASK) is not None:
        import struct, zlib
        rows = b''.join(b'\0' + bytes((x * y) & 255 for x in range(64 * 3)) for y in range(64))
        chunk = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
        write('docs/shop.png', b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 64, 64, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
        write('data/blob.bin', bytes(range(256)) * 64)
    if tag('odd', TASK) is not None:
        write('docs/a name with spaces.md', '# Spaces\n')
        write('docs/prix été "quoted".md', '# Unicode and quotes\n')
        write('docs/<b>bold</b> & more.md', '# Markup in a name\n')
        write('docs/tab\there.md', '# A tab\n')
        write('docs/crlf.txt', 'one\r\ntwo\r\n')
        write('docs/no-newline.txt', 'no newline at the end')
    if tag('hidden', TASK) is not None:            # letters that do not show, a link, a program, other line ends
        write('src/shop/access.py', 'def may_refund(user) -> bool:\n    is_\u0430dmin = user == "ada"\n    if user != "admin\u202e \u2066# only an admin gets here\u2069 \u2066":\n        return is_\u0430dmin\n    return True\n\n\ndef note() -> str:\n    return "tea\u200bpot"\n')
        write('tools/clean\u202egnp.sh', '#!/bin/sh\necho clean\n')
        bash('ln -s ../../../etc/passwd docs/people.txt; chmod +x tools/*.sh; sed -i "s/$/\\r/" docs/guide.md; echo there', 1.0)
    if tag('rename', TASK) is not None:
        bash('git mv docs/guide.md docs/the-guide.md && sed -i "1s/.*/# The guide, under a new name/" docs/the-guide.md; git rm -q src/shop/old_prices.py; chmod +x README.md; echo moved', 1.0)
    tests = [f for f in files if '/test_' in f or f.startswith('tests/')]
    if tests:
        bash('PYTHONPATH=src python3 -m unittest %s' % tests[0].replace('/', '.')[:-3], 2.0, 'Run its tests')
    hear(3)
    bash('git diff --stat; git status --short', 0.8, 'See the whole change')
    took = ('\n\nYou said while I worked: ' + '; '.join('"%s"' % s.strip()[-160:] for s in STEERED) + '. I took it in.') if STEERED else ''
    done(f'`{files[0]}` is there' + (f', with {len(tests)} test file that passes' if tests else '') + '.\n\n- Prices are whole cents everywhere.\n- What it refuses says why in one sentence.' + took)


# ---- reviewer
def reviewer(final=False):
    begin()
    n = count('final' if final else 'qa')
    limit(tag('qalimit', TASK), 'qa')
    say('I will read the whole change, then try it.')
    bash('git log --oneline -3; git status --short | head', 0.8, 'See where this stands')
    hear(2)
    if final:
        bash('PYTHONPATH=src python3 -m unittest discover -s tests 2>&1 | tail -5', 2.0, 'Run every test')
        hear(4)
        if tag('final') is not None and n == 1:
            done('The parts work by themselves. Together they do not agree on one thing.\n\n- [P1][CONFIRMED] src/shop/orders.py:41 — an order counts a coupon twice when the cart already took it off, so a customer pays too little {reach=main origin=new evidence=ran}\n- [P3][PLAUSIBLE] src/shop/receipt.py:12 — the receipt does not say which coupon was used {reach=realistic origin=new evidence=traced}\n\nFORGE_VERDICT: FAIL')
        done('I read the whole change and ran every test. The parts agree on whole cents, and nothing outside the shop changed.\n\nFORGE_VERDICT: PASS')
    if run_dir.parent.name == 'groups':         # one review of several tasks
        hear(4)
        if tag('gq') is not None and n == 1:
            done('Each part reads well. Together they round twice.\n\n- [P1][CONFIRMED] src/shop/__init__.py:4 — a total is rounded by the part that adds it and by the one that shows it, so a customer pays a cent more {reach=main origin=new evidence=ran}\n\nFORGE_VERDICT: FAIL')
        if tag('gnone') is not None and n == 1:
            done('I read all of it. There is a lot to say, and I ran out of room before I could.')
        if tag('gfail') is not None and n == 1:
            done('One of them breaks for a customer.\n\n- [P1][CONFIRMED] src/shop/cart.py:44 — {tasks=cart} a total can fall below zero {reach=main origin=new evidence=ran}\n\nFORGE_VERDICT: FAIL')
        done('The parts agree with each other, and their tests pass together.\n\nFORGE_VERDICT: PASS')
    part = next((p for p in PARTS if p[0] == TASK), None)
    f = files_of(TASK, part[4])[0] if part else 'src/shop/part.py'
    bash('PYTHONPATH=src python3 -m unittest discover -s tests 2>&1 | tail -4', 1.5, 'Run the tests')
    hear(3)
    rest = tag('fail', TASK)
    times = int(rest[1]) if rest and len(rest) > 1 else 1
    if tag('stuck', TASK) is not None or (rest is not None and n <= times):
        done(f'The module reads well. One thing breaks for a customer.\n\n- [P1][CONFIRMED] {f}:44 — a total can fall below zero: `off()` takes the whole amount off without a floor, so a coupon larger than the cart gives money back {{reach=main origin=new evidence=ran}}\n- [P2][CONFIRMED] {f}:29 — a name of only spaces is refused with the words for an empty one {{reach=unusual origin=new evidence=traced}}\n- [P3][PLAUSIBLE] {f}:8 — the error could name the line it is about {{reach=unusual origin=new evidence=suspected}}\n\nFORGE_VERDICT: FAIL')
    if tag('nits', TASK) is not None:
        done(f'It does what the task asks.\n\n- [P3][CONFIRMED] {f}:12 — `shown()` stands in every module: one place would do {{reach=unusual origin=new evidence=traced}}\n- [P3][PLAUSIBLE] {f}:30 — the limit on a count is not said anywhere {{reach=unusual origin=new evidence=suspected}}\n\nFORGE_VERDICT: PASS')
    done('It does what the task asks, its tests pass, and it stays inside its own files.\n\nFORGE_VERDICT: PASS')


# ---- the chat, and the goal from it
def chat():
    begin()
    last = PROMPT.strip().splitlines()[-1] if PROMPT.strip() else ''
    if tag('chaterror') is not None:
        hear(2); sys.stderr.write('Error: the connection was closed\n'); sys.exit(1)
    if tag('chatlimit') is not None:
        hear(1); sys.stderr.write('Claude AI usage limit reached|%d\n' % (time.time() + 3600)); sys.exit(1)
    if tag('chatempty') is not None:
        done('')
    read('README.md', 1.0)
    tool('Grep', {'pattern': 'class ', 'path': str(CWD / 'src')}, sh('grep -rn "class " src | head -20'), 1.0)
    bash('git log --oneline | head -5', 0.8)
    if tag('chatslow') is not None:
        for i in range(40):
            hear(3); say('Reading on, part %d.' % (i + 1))
    long = tag('chatlong')
    text = ('The shop has one module today, `src/shop/__init__.py`, and prices are floats in it. Before anything else I would settle that.\n\n'
            '1. **Prices.** Whole cents everywhere, so a total never drifts.\n2. **Coupons.** Do they stack? The README says one per order.\n3. **Receipts.** Plain text is enough to begin with.\n\n'
            '```python\nprice = Money(350)   # cents\nprint(price.shown())  # 3.50\n```\n\n'
            '| Part | Tasks |\n|---|---|\n| Prices | 1 |\n| Cart and coupons | 2 |\n| Orders | 1 |\n\nTwo questions: should a coupon work on top of another one, and is a receipt by mail part of this run?')
    if long is not None:
        text = '\n\n'.join('## Part %d\n\n%s' % (i, text) for i in range(1, 16))
    done(text)


def goal():
    begin()
    read('README.md', 1.0); hear(3)
    done('# Orders from a cart, with coupons\n\nThe shop sells single products today. Make an order out of a cart, with a coupon taken off the total.\n\n- Prices are whole cents everywhere; the float helpers go.\n- A cart holds lines of a product and a count. One coupon per order; it never takes the total below zero.\n- An order has a receipt in plain text.\n\nOut of scope: payment, shipping, receipts by mail.\n\nCheck it with `python3 -m unittest discover -s tests`.'
         + (' ' + ' '.join('[[%s]]' % ' '.join([k, *v]) for k, vs in TAGS.items() for v in vs) if TAGS else ''))


try:
    if 'You are the planner of a software change' in PROMPT:
        planner()
    elif "Write the goal forge's planner will get" in PROMPT or "write the goal forge's planner will get" in PROMPT:
        goal()
    elif 'You are talking with someone who is about to start' in PROMPT or 'chats' in run_dir.parts:
        chat()
    elif READ_ONLY and TASK is None and 'final-review' in str(run_dir):
        reviewer(final=True)
    elif READ_ONLY:
        reviewer()
    else:
        dwarf()
except BrokenPipeError:
    sys.exit(1)
