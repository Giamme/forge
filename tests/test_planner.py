"""scripts/forge-planner.py: the prompt, the strict reply parse, the pre-plan gate, one-task."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'forge-planner.py'
REQUEST = 'Add a `limits` section to the config.\n\n- It has a max_items key.\n- Defaults apply.\n'
CRITERIA = '\n\n## Acceptance criteria\n\n- the check passes'


def task(tid='parse-config', deps=(), difficulty='medium', files=('src/config.py', 'tests/test_config.py'),
         title='Parse the new config section', approach='Add parse_section().', prompt=None):
    return {'id': tid, 'deps': list(deps), 'difficulty': difficulty, 'files': list(files),
            'title': title, 'approach': approach, 'prompt': prompt or f'Do {tid}.{CRITERIA}'}


def reply(tasks, text_before='Here is the plan.\n', groups=None):
    body = {'tasks': tasks}
    if groups is not None:
        body['groups'] = groups
    return f'{text_before}```forge-plan\n{json.dumps(body)}\n```\nDone.\n'


def group(gid='limits', title='Config limits', goal='The limits section is read into Config.',
          members=('parse-config',)):
    return {'id': gid, 'title': title, 'goal': goal, 'members': list(members)}


class PlannerCase(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.plan = self.dir / 'plan'
        self.plan.mkdir()
        self.goal = self.dir / 'goal.md'
        self.goal.write_text(REQUEST)

    def run_planner(self, *args):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True,
                              text=True, env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})

    def files(self):
        return sorted(str(p.relative_to(self.plan)) for p in self.plan.rglob('*') if p.is_file())

    def wipe(self):
        for path in sorted(self.plan.rglob('*'), reverse=True):
            path.rmdir() if path.is_dir() else path.unlink()


class ParseTests(PlannerCase):
    def parse(self, text, request=True):
        if request:
            (self.plan / 'request.md').write_text(REQUEST)
        path = self.dir / 'reply.txt'
        path.write_text(text)
        return self.run_planner('parse', '--plan', self.plan, '--reply', path), path

    def test_one_task(self):
        r, _ = self.parse(reply([task()]))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(),
                         '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
                         'parse-config\t-\tmedium\tsrc/config.py,tests/test_config.py\t-\t-\tParse the new config section\n')
        self.assertEqual((self.plan / 'tasks/parse-config/prompt.md').read_text(),
                         f'Do parse-config.{CRITERIA}\n\n## The whole request\n\n{REQUEST}')
        self.assertEqual((self.plan / 'tasks/parse-config/approach.md').read_text(), 'Add parse_section().')
        self.assertEqual(self.files(), ['request.md', 'tasks.tsv', 'tasks/parse-config/approach.md',
                                        'tasks/parse-config/prompt.md'])

    def test_chain_and_empty_approach(self):
        r, _ = self.parse(reply([task('a', files=['a.py'], approach=''),
                                 task('b', ['a'], 'high', ['b.py']),
                                 task('c', ['a', 'b'], 'low', ['c.py'])]))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        rows = (self.plan / 'tasks.tsv').read_text().splitlines()[1:]
        self.assertEqual(rows, ['a\t-\tmedium\ta.py\t-\t-\tParse the new config section',
                                'b\ta\thigh\tb.py\t-\t-\tParse the new config section',
                                'c\ta,b\tlow\tc.py\t-\t-\tParse the new config section'])
        self.assertFalse((self.plan / 'tasks/a/approach.md').exists())
        self.assertTrue((self.plan / 'tasks/b/approach.md').exists())

    def test_two_branches(self):
        r, _ = self.parse(reply([task('left', files=['l.py']), task('right', files=['r.py']),
                                 task('join', ['left', 'right'], 'low', ['out.html'])]))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn('join\tleft,right\tlow\tout.html\t-\t-\t', (self.plan / 'tasks.tsv').read_text())
        for tid in ('left', 'right', 'join'):
            self.assertTrue((self.plan / 'tasks' / tid / 'prompt.md').read_text().endswith(REQUEST))

    def test_success_clears_a_stale_refusal(self):
        (self.plan / 'planner.refused').write_text('old\n')
        r, _ = self.parse(reply([task()]))
        self.assertEqual(r.returncode, 0)
        self.assertFalse((self.plan / 'planner.refused').exists())

    def test_heading_with_crlf_and_u2028(self):
        crlf = 'Change app.\r\n\r\n## Acceptance criteria\r\n- Tests pass.'
        text = reply([task('a', files=['a.py'], prompt=crlf), task('b', files=['b.py'], prompt='x\u2028y' + CRITERIA)])
        r, _ = self.parse(text)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertTrue((self.plan / 'tasks/a/prompt.md').read_bytes().startswith(crlf.encode()))
        self.assertIn('x\u2028y', (self.plan / 'tasks/b/prompt.md').read_text())

    def test_crlf_reply_and_request_are_kept(self):
        request = 'Do this.\r\n\r\n\r\n'
        (self.plan / 'request.md').write_bytes(request.encode())
        path = self.dir / 'reply.txt'
        path.write_bytes(reply([task()]).replace('\n', '\r\n').encode())
        r = self.run_planner('parse', '--plan', self.plan, '--reply', path)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertTrue((self.plan / 'tasks/parse-config/prompt.md').read_bytes().endswith(request.encode()))

    def test_fenced_heading_is_not_a_heading(self):
        fenced = 'Update this example:\n```md\n## Acceptance criteria\n```\n'
        self.assert_refused(self.broken(prompt=fenced), '"## Acceptance criteria" heading is inside a code block')
        both = fenced + CRITERIA
        r, _ = self.parse(self.broken(prompt=both))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_nul_and_surrogate_are_refused_before_any_write(self):
        good = task('a', files=['a.py'])
        self.assert_refused(reply([good, task('b', files=['src/app\x00.py'])]), 'control character')
        (self.plan / 'planner.refused').unlink()
        surrogate = reply([good, task('b', files=['b.py'], prompt='x\\ud800' + CRITERIA)]).replace('\\\\ud800', '\\ud800')
        self.assertIn('\\ud800', surrogate)
        self.assert_refused(surrogate, 'lone surrogate')

    def test_empty_approach_removes_a_stale_one(self):
        stale = self.plan / 'tasks/parse-config/approach.md'
        stale.parent.mkdir(parents=True)
        stale.write_text('old instructions')
        r, _ = self.parse(reply([task(approach='')]))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertFalse(stale.exists())

    def test_a_tasks_risk_is_a_side_record_that_never_refuses(self):
        # #122: tasks.tsv is the same with or without a risk; only a known value writes tasks/<id>/risk.
        plain = '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\nparse-config\t-\tmedium\tsrc/config.py,tests/test_config.py\t-\t-\tParse the new config section\n'
        risk = self.plan / 'tasks/parse-config/risk'
        cases = [
            ('a known value', dict(risk='high'), 'high\n'),
            ('no risk key', {}, None),
            ('an unknown value', dict(risk='severe'), None),
            ('not a string', dict(risk=2), None),
        ]
        for name, extra, written in cases:
            with self.subTest(name):
                for path in sorted(self.plan.rglob('*'), reverse=True):
                    path.rmdir() if path.is_dir() else path.unlink()
                risk.parent.mkdir(parents=True)
                risk.write_text('low\n')            # a stale rating never outlives a reply without one
                r, _ = self.parse(reply([dict(task(), **extra)]))
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
                self.assertEqual((self.plan / 'tasks.tsv').read_text(), plain)
                self.assertEqual(risk.read_text() if risk.exists() else None, written)

    def test_groups_tsv_keeps_the_other_outputs(self):
        # No groups key: the v0.18 task files, and no groups.tsv. A list writes groups.tsv
        # (review task, qa -, reply order) without changing those files. An empty list writes the header.
        tasks = [task('parse-config'),
                 task('write-docs', ['parse-config'], 'low', ['docs/limits.md'], 'Document the limits section'),
                 task('notes', files=['notes.md'], title='A one-task group'),
                 task('aside', files=['aside.md'], title='Left out of every group')]
        tasks_tsv = (
            '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
            'parse-config\t-\tmedium\tsrc/config.py,tests/test_config.py\t-\t-\tParse the new config section\n'
            'write-docs\tparse-config\tlow\tdocs/limits.md\t-\t-\tDocument the limits section\n'
            'notes\t-\tmedium\tnotes.md\t-\t-\tA one-task group\n'
            'aside\t-\tmedium\taside.md\t-\t-\tLeft out of every group\n')
        r, _ = self.parse(reply(tasks))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(), tasks_tsv)
        self.assertNotIn('groups.tsv', self.files())
        before = {rel: (self.plan / rel).read_bytes()
                  for rel in self.files() if rel != 'request.md'}

        self.wipe()
        title, goal = 'T' * 200, 'G' * 200
        solo = 'n' * 40
        # write-docs before parse-config is reply order: not dependency order, not alphabetical.
        groups = [
            group('wave-b', title, goal, ['write-docs', 'parse-config']),
            group(solo, 'Notes', 'The notes file exists.', ['notes']),
        ]
        r, _ = self.parse(reply(tasks, groups=groups))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertFalse((self.plan / 'planner.refused').exists())
        for rel, data in before.items():
            self.assertEqual((self.plan / rel).read_bytes(), data, rel)
        self.assertEqual((self.plan / 'groups.tsv').read_text(),
                         '# id\treview\tqa\tmembers\ttitle\tgoal\n'
                         'wave-b\ttask\t-\twrite-docs,parse-config\t' + title + '\t' + goal + '\n'
                         + solo + '\ttask\t-\tnotes\tNotes\tThe notes file exists.\n')
        self.assertNotIn('aside', (self.plan / 'groups.tsv').read_text())

        self.wipe()
        r, _ = self.parse(reply(tasks, groups=[]))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for rel, data in before.items():
            self.assertEqual((self.plan / rel).read_bytes(), data, rel)
        self.assertEqual((self.plan / 'groups.tsv').read_text(),
                         '# id\treview\tqa\tmembers\ttitle\tgoal\n')

    def test_malformed_groups_are_refused_and_write_nothing(self):
        # One mutation each, from a reply whose group would otherwise be accepted.
        long = 'x' * 201
        cases = {
            'member not a task': (reply([task()], groups=[group(members=['ghost'])]),
                                  'not a task of the reply'),
            'task in two groups': (reply([task('a', files=['a.py']), task('b', files=['b.py'])], groups=[
                group('first', members=['a']), group('second', members=['a'])]),
                                   'in two groups'),
            'listed twice': (reply([task()], groups=[group(members=['parse-config', 'parse-config'])]),
                             'listed twice'),
            'duplicate id': (reply([task('a', files=['a.py']), task('b', files=['b.py'])], groups=[
                group('same', members=['a']), group('same', members=['b'])]),
                             'duplicate id'),
            'id equals a task id': (reply([task()], groups=[group('parse-config')]),
                                    'also a task id'),
            'missing field': (reply([task()], groups=[{k: v for k, v in group().items() if k != 'goal'}]),
                              'missing goal'),
            'multiline title': (reply([task()], groups=[group(title='Config\nlimits')]),
                                'title is not one line'),
            'multiline goal': (reply([task()], groups=[group(goal='Done.\u2028Next')]),
                               'goal is not one line'),
            'tab in title': (reply([task()], groups=[group(title='Config\tlimits')]),
                             'tab or a control character'),
            'empty title': (reply([task()], groups=[group(title='   ')]), 'title is empty'),
            'title length': (reply([task()], groups=[group(title=long)]),
                             'title is longer than 200 characters'),
            'goal length': (reply([task()], groups=[group(goal=long)]),
                            'goal is longer than 200 characters'),
            'bad id': (reply([task()], groups=[group('a' * 41)]), 'does not match'),
            'extra key': (reply([task()], groups=[dict(group(), review='group')]), 'unexpected review'),
            'not a list': (reply([task()], groups={'id': 'limits'}), 'groups is not a list'),
            'empty members': (reply([task()], groups=[group(members=[])]), 'members is empty'),
            'member type': (reply([task()], groups=[group(members=['parse-config', 2])]),
                            'not a list of task ids'),
        }
        for name, (text, reason) in cases.items():
            with self.subTest(name):
                self.wipe()
                self.assert_refused(text, reason)

    def assert_refused(self, text, reason):
        r, path = self.parse(text)
        self.assertEqual(r.returncode, 4, r.stdout + r.stderr)
        self.assertIn(reason, r.stdout)
        self.assertIn(str(path), r.stdout)
        refused = (self.plan / 'planner.refused').read_text()
        self.assertIn(reason, refused)
        self.assertIn(str(path), refused)
        self.assertEqual(self.files(), ['planner.refused', 'request.md'])

    def broken(self, **changes):
        t = task()
        t.update(changes)
        return reply([t])

    def test_refusals(self):
        block = reply([task()])
        cases = {
            'two blocks': (block + block, '2 forge-plan blocks'),
            'no block': ('just prose, no plan', 'no forge-plan block'),
            'unclosed': ('```forge-plan\n{"tasks": []}', 'never closed'),
            'not json': ('```forge-plan\nnope\n```', 'not valid JSON'),
            'surrogate key': ('```forge-plan\n{"tasks": [], "\\ud800": 1}\n```', 'unexpected'),
            'huge integer': ('```forge-plan\n{"tasks": [' + '9' * 5000 + ']}\n```', 'not valid JSON'),
            'deep nesting': ('```forge-plan\n{"tasks": ' + '[' * 1100 + ']' * 1100 + '}\n```', 'not valid JSON'),
            'extra top key': ('```forge-plan\n{"tasks": [], "x": 1}\n```', 'unexpected x'),
            'no tasks': (reply([]), '1 to 20'),
            '21 tasks': (reply([task(f't{i}', files=[f'f{i}']) for i in range(21)]), '1 to 20 objects (21)'),
            'extra key': (self.broken(owner='me'), 'unexpected owner'),
            'missing key': (self.broken(approach=None).replace('"approach": null, ', ''), 'missing approach'),
            'bad id': (self.broken(id='Bad_Id'), 'does not match'),
            'duplicate id': (reply([task('a', files=['a']), task('a', files=['b'])]), 'duplicate id'),
            'unknown dep': (reply([task('a', ['ghost'])]), "unknown dep 'ghost'"),
            'cycle': (reply([task('a', ['b'], files=['a']), task('b', ['c'], files=['b']),
                             task('c', ['a'], files=['c'])]), 'a -> b -> c -> a'),
            'self cycle': (reply([task('a', ['a'])]), 'a -> a'),
            'difficulty': (self.broken(difficulty='hard'), "difficulty 'hard'"),
            'dotdot': (self.broken(files=['../x']), '.. component'),
            'absolute': (self.broken(files=['/etc/passwd']), 'absolute path'),
            'comma in file': (self.broken(files=['a,b']), 'tab, comma, newline or control'),
            'tab in file': (self.broken(files=['a\tb']), 'tab, comma, newline or control'),
            'no files': (self.broken(files=[]), 'non-empty list'),
            'multiline title': (self.broken(title='a\nb'), 'one non-empty line'),
            'tab title': (self.broken(title='a\tb'), 'one non-empty line'),
            'approach type': (self.broken(approach=['x']), 'approach is not a string'),
            'empty prompt': (self.broken(prompt='  '), 'prompt is empty'),
            'no criteria': (self.broken(prompt='Do it.'), 'no "## Acceptance criteria"'),
            'criteria in prose': (self.broken(prompt='see ## Acceptance criteria below'), 'no "## Acceptance'),
        }
        for name, (text, reason) in cases.items():
            with self.subTest(name):
                for p in self.plan.iterdir():
                    p.unlink()
                self.assert_refused(text, reason)

    def test_missing_request_is_a_usage_error(self):
        r, _ = self.parse(reply([task()]), request=False)
        self.assertEqual(r.returncode, 2)
        self.assertEqual(self.files(), [])

    def test_existing_tasks_tsv_is_never_overwritten(self):
        (self.plan / 'tasks.tsv').write_text('mine\n')
        r, _ = self.parse(reply([task()]))
        self.assertEqual(r.returncode, 2)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(), 'mine\n')
        self.assertFalse((self.plan / 'tasks').exists())


class GateTests(PlannerCase):
    def gate(self, text):
        self.goal.write_text(text)
        r = self.run_planner('gate', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.strip(), json.loads((self.plan / 'plan-gate.json').read_text())

    def test_chars_edge(self):
        text = 'Fix the bug in src/app.py now. ' * 1000
        self.assertGreater(len(text), 30000)
        decision, record = self.gate(text[:30000])
        self.assertEqual((decision, record['signals']['chars']), ('one-task', 30000))
        decision, record = self.gate(text[:30001])
        self.assertEqual((decision, record['signals']['chars']), ('plan', 30001))

    def test_trailing_newline_counts(self):
        decision, record = self.gate('x' * 30000 + '\n')
        self.assertEqual((decision, record['signals']['chars']), ('plan', 30001))

    def test_the_number_of_requirements_is_recorded_and_does_not_decide(self):
        decision, record = self.gate(''.join(f'- Requirement number {i} holds\n' for i in range(25)))
        self.assertEqual((decision, record['signals']['requirements']), ('one-task', 25))

    def test_record(self):
        _, record = self.gate('Change src/app.py and tests/test_app.py so the cache expires. Done.\n')
        self.assertEqual(record['decision'], 'one-task')
        self.assertEqual(record['thresholds'], {'chars': 30000})
        self.assertEqual(record['rule'], 'size')
        self.assertEqual(sorted(record['signals']), ['chars', 'paths', 'requirements'])
        self.assertEqual(record['signals']['paths'], 2)
        self.assertEqual(self.files(), ['plan-gate.json'])

    def test_refuses_an_existing_plan(self):
        (self.plan / 'tasks.tsv').write_text('mine\n')
        r = self.run_planner('gate', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 2)
        self.assertFalse((self.plan / 'plan-gate.json').exists())


class OneTaskTests(PlannerCase):
    def test_files(self):
        self.goal.write_text('## Add a limits section\n\nIt has max_items.\n')
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(),
                         '# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
                         'task\t-\tmedium\t.\t-\t-\tAdd a limits section\n')
        self.assertEqual((self.plan / 'tasks/task/prompt.md').read_text(),
                         '## Add a limits section\n\nIt has max_items.\n\n## Acceptance criteria\n\n'
                         '- Every requirement of the request above is met, and the tests for the files you changed pass.\n')
        self.assertEqual(self.files(), ['tasks.tsv', 'tasks/task/prompt.md'])

    def test_request_is_kept_verbatim(self):
        request = 'Do this.\r\n\n\n'
        self.goal.write_bytes(request.encode())
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue((self.plan / 'tasks/task/prompt.md').read_bytes().startswith(request.encode()))

    def test_difficulty_and_title_cut(self):
        self.goal.write_text('\n\n# ' + 'x\ty' * 60 + '\nbody\n')
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal, '--difficulty', 'high')
        self.assertEqual(r.returncode, 0, r.stderr)
        row = (self.plan / 'tasks.tsv').read_text(encoding='utf-8').splitlines()[1].split('\t')
        self.assertEqual(len(row), 7)
        self.assertEqual(row[2], 'high')
        self.assertLessEqual(len(row[6]), 80)
        self.assertNotIn('#', row[6])

    def test_without_a_difficulty_the_size_of_the_request_picks_it(self):
        # docs/bench-loop.md, "Who builds": how many sentences a request has says nothing, and a code block is not counted.
        code = 'x' * 8000 + '\n'
        for request, difficulty in ((''.join(f'- Requirement number {i} holds\n' for i in range(40)), 'medium'),
                                    ('x' * 2999 + '\n', 'medium'), ('x' * 3000 + '\n', 'high'), (code, 'high'),
                                    (f'Fix it.\n```yaml\n~~~\n{code}````\n', 'medium'), (f'~~~\r\n```\r\n{code}~~~ \r\n', 'medium'),
                                    (f'```\na\n```\n{code}', 'high'), (f'```a`b```\n{code}', 'high'), (f'```\nnever closed\n{code}', 'medium')):
            with self.subTest(chars=len(request), difficulty=difficulty):
                self.goal.write_text(request)
                r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual((self.plan / 'tasks.tsv').read_text().splitlines()[1].split('\t')[2], difficulty)
                (self.plan / 'tasks.tsv').unlink()

    def test_where_there_is_no_program_yet_no_request_is_small(self):
        repo = self.dir / 'repo'
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        for name, difficulty in (('README.md', 'high'), ('app.py', 'medium')):
            (repo / name).write_text('x\n')
            subprocess.run(['git', '-C', str(repo), 'add', name], check=True)
            r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual((self.plan / 'tasks.tsv').read_text().splitlines()[1].split('\t')[2], difficulty)
            (self.plan / 'tasks.tsv').unlink()
            r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo)
            self.assertEqual(r.returncode, 0, r.stderr)
            prompt = (self.plan / 'planner.prompt').read_text()
            self.assertEqual('The repository holds no program yet' in prompt, difficulty == 'high')
            self.assertIn('nothing it does not ask for', prompt)     # of several implementers each builds its own part
        # A plan that follows another one starts from a commit that the checkout doesn't have yet.
        git = lambda *args: subprocess.run(['git', '-C', str(repo), '-c', 'user.name=t', '-c', 'user.email=t@t', *args], check=True)
        git('commit', '-qm', 'the program')
        git('rm', '-q', 'app.py')
        for at, difficulty in ((['--at', 'HEAD'], 'medium'), ([], 'high')):
            r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo, *at)
            self.assertEqual('The repository holds no program yet' in (self.plan / 'planner.prompt').read_text(), difficulty == 'high')
            r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo, *at)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual((self.plan / 'tasks.tsv').read_text().splitlines()[1].split('\t')[2], difficulty)
            (self.plan / 'tasks.tsv').unlink()

    def test_a_described_service_is_as_large_as_the_words_around_it(self):
        repo = self.dir / 'repo'
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        self.goal.write_text('Build this server.\n```\nopenapi: 3.0.0\n' + '# more\n' * 1000 + '```\n')
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((self.plan / 'tasks.tsv').read_text().splitlines()[1].split('\t')[2], 'medium')
        (self.plan / 'tasks.tsv').unlink()
        r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal, '--repo', repo)
        self.assertNotIn('The repository holds no program yet', (self.plan / 'planner.prompt').read_text())

    def test_a_long_first_line_is_cut_at_a_word(self):
        for request, title in (
                ('Add a cart to the shop: add and take out items, keep prices in whole cents, take a coupon off the total.',
                 'Add a cart to the shop: add and take out items, keep prices in whole cents…'),
                ('w' * 80, 'w' * 80),
                ('w' * 81, 'w' * 79 + '…')):
            with self.subTest(request):
                (self.plan / 'tasks.tsv').unlink(missing_ok=True)
                self.goal.write_text(request + '\n')
                r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertEqual((self.plan / 'tasks.tsv').read_text(encoding='utf-8').splitlines()[1].split('\t')[6], title)

    def test_refuses_an_existing_plan(self):
        (self.plan / 'tasks.tsv').write_text('mine\n')
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 2)
        self.assertEqual((self.plan / 'tasks.tsv').read_text(), 'mine\n')
        self.assertFalse((self.plan / 'tasks').exists())


class PromptTests(PlannerCase):
    def prompt(self, *extra):
        r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal, *extra)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip(), str(self.plan / 'planner.prompt'))
        return (self.plan / 'planner.prompt').read_text()

    def test_where_forge_can_open_the_pages_each_task_names_the_views_to_look_at(self):
        repo, rule = self.dir / 'repo', 'gets a `## Screens` section in its prompt'
        git = lambda *args: subprocess.run(['git', '-C', str(repo), '-c', 'user.name=t', '-c', 'user.email=t@t', *args], check=True)
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        def told(browser=sys.executable, *more):
            with mock.patch.dict(os.environ, FORGE_BROWSER=browser):
                return rule in self.prompt('--repo', str(repo), *more)
        self.assertTrue(told())                                     # a new program: its pages are still to come
        (repo / 'app.py').write_text('x\n')
        git('add', '-A')
        git('commit', '-qm', 'no pages')
        self.assertFalse(told())
        (repo / 'index.html').write_text('<p>x')
        git('add', '-A')
        git('commit', '-qm', 'a page')
        self.assertTrue(told())
        self.assertFalse(told(sys.executable, '--at', 'HEAD~1'))
        self.assertFalse(told('nowhere'))
        git('config', 'forge.screens', 'off')
        self.assertFalse(told())
        self.assertNotIn(rule, self.prompt())

    def test_contents_and_order(self):
        text = self.prompt('--level', 'high')
        self.assertIn(REQUEST.rstrip('\n'), text)
        self.assertIn('read-only', text)
        self.assertIn('typically 7-12', text)
        self.assertNotIn('typically 4-6', text)
        for needle in ('One task is a valid answer', 'A pure chain is worse than one task',
                       'Prefer branches that can run in parallel', 'Never two tasks that edit the same file',
                       'single-file deliverable', 'src/physics.js', 'final low-difficulty task',
                       'not to commit what the build writes',
                       '## Acceptance criteria', 'Never ask for the whole test suite',
                       '7000 characters of prompt and 9 files', '```forge-plan', '"tasks"',
                       'usually one per wave of the plan\'s dependency order',
                       'goal sentence that says what is true once its tasks are done',
                       'A group may have one task', 'left out of every group', '"groups"',
                       '"config-limits"'):
            self.assertIn(needle, text)
        self.assertLess(text.index('read-only'), text.index(REQUEST.rstrip('\n')))
        self.assertLess(text.index(REQUEST.rstrip('\n')), text.index('A pure chain'))
        self.assertLess(text.index('A pure chain'), text.index('# Reply format'))

    def test_the_planner_sees_the_rules_its_implementers_get(self):
        # docs/bench-loop.md, "One task or a plan": it wrote "a visually hidden text input" into the tasks, and they built it.
        text = self.prompt()
        told = subprocess.run([sys.executable, str(SCRIPT.parent / 'forge-contract.py'), 'dwarf'], capture_output=True, text=True, check=True).stdout
        for rule in ('- Build what the task says', '- In a user interface use native controls', '- A value from outside the program'):
            whole = told[told.index(rule):].split('\n- ', 1)[0]
            self.assertIn('\n'.join('   ' + line for line in whole.splitlines()), text)
        self.assertNotIn('Do not run git commit', text)
        self.assertLess(text.index('never write a design'), text.index('# Reply format'))

    def test_request_is_kept_verbatim(self):
        request = 'Do this.\r\n\n\n'
        self.goal.write_bytes(request.encode())
        self.prompt()
        self.assertIn(request, (self.plan / 'planner.prompt').read_bytes().decode())

    def test_each_level_and_none(self):
        for level, words in (('low', '2-3 coarse'), ('medium', 'typically 4-6')):
            self.assertIn(words, self.prompt('--level', level))
            (self.plan / 'planner.prompt').unlink()
        self.assertNotIn('Decomposition level', self.prompt())

    def test_example_is_a_valid_reply(self):
        text = self.prompt()
        start = text.index('```forge-plan\n{"tasks"')
        (self.plan / 'request.md').write_text(REQUEST)
        reply_file = self.dir / 'example.txt'
        reply_file.write_text(text[start:text.index('```\n', start + 5) + 4])
        r = self.run_planner('parse', '--plan', self.plan, '--reply', reply_file)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.plan / 'groups.tsv').read_text(),
                         '# id\treview\tqa\tmembers\ttitle\tgoal\n'
                         'config-limits\ttask\t-\tparse-config\tConfig limits\t'
                         'The limits section is read into Config with the defaults the request names.\n')

    def test_refuses_an_existing_plan(self):
        (self.plan / 'tasks.tsv').write_text('mine\n')
        r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual(r.returncode, 2)
        self.assertFalse((self.plan / 'planner.prompt').exists())


class SeveralRepositoriesTests(PlannerCase):
    """A plan that works in several: every task says which one it changes."""

    def setUp(self):
        super().setUp()
        self.folders = {name: self.dir / name for name in ('api', 'web')}
        for name, folder in self.folders.items():
            subprocess.run(['git', 'init', '-q', '-b', 'main', str(folder)], check=True)
            (folder / 'src').mkdir()
            (folder / 'src' / 'cart').write_text(name)
            for words in (('add', '-A'), ('commit', '-qm', 'one')):
                subprocess.run(['git', '-C', str(folder), '-c', 'user.name=t', '-c', 'user.email=t@t', *words], check=True)
        (self.plan / 'repos.tsv').write_text(''.join(f'{name}\t{folder}\n' for name, folder in self.folders.items()))
        (self.plan / 'request.md').write_text(REQUEST)

    def prompt(self, *extra):
        r = self.run_planner('prompt', '--plan', self.plan, '--goal-file', self.goal, *extra)
        self.assertEqual(r.returncode, 0, r.stderr)
        return (self.plan / 'planner.prompt').read_text()

    def parse(self, *tasks, text=None):
        path = self.dir / 'reply.txt'
        path.write_text(text or reply(list(tasks)))
        return self.run_planner('parse', '--plan', self.plan, '--reply', path)

    def test_the_prompt_lists_them_and_how_a_goal_is_divided_over_them(self):
        text = self.prompt()
        for needle in (f"- `api` at `{self.folders['api']}` (your working directory)\n- `web` at `{self.folders['web']}`\n",
                       '**One task changes one repository**', '- `repo`: the repository that the task changes: `api` or `web`;',
                       'from the top of its repository', "but `repo` (a subtask changes its task's repository)",
                       '**A pure chain is worse than one task**, except from one repository to the next.'):
            self.assertIn(needle, text)
        self.assertNotIn('One task is a valid answer', text)
        (self.plan / 'repos.tsv').unlink()
        self.assertNotIn('`repo`', self.prompt())

    def test_its_example_is_a_valid_reply(self):
        text = self.prompt()
        start = text.index('```forge-plan\n{"tasks"')
        r = self.parse(text=text[start:text.index('```\n', start + 5) + 4])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([(self.plan / 'tasks' / name / 'repo.name').read_text() for name in ('limits-endpoint', 'limits-shown')],
                         ['api\n', 'web\n'])

    def test_it_is_read_where_the_plan_starts_from(self):
        text = self.prompt('--reads', f'web={self.dir / "earlier"}')
        self.assertIn(f"- `web` at `{self.dir / 'earlier'}`: `{self.folders['web']}` as this plan starts from it\n", text)

    def test_one_that_holds_nothing_yet_is_named(self):
        self.assertNotIn('no program yet', self.prompt())
        folder = self.folders['web']
        for words in (('checkout', '-q', '--orphan', 'new'), ('rm', '-rqf', '.'), ('commit', '-qm', 'empty', '--allow-empty')):
            subprocess.run(['git', '-C', str(folder), '-c', 'user.name=t', '-c', 'user.email=t@t', *words], check=True)
        self.assertIn('**`web` holds no program yet', self.prompt())
        self.assertNotIn('no program yet', self.prompt('--at', 'web=main'))        # as the plan starts, it has one

    def test_a_task_is_kept_with_its_repository(self):
        r = self.parse(dict(task('serve', files=['src/cart']), repo='api'),
                       dict(task('show', deps=['serve'], files=['src/new.js']), repo=' web '))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual({name: (self.plan / 'tasks' / name / 'repo.name').read_text() for name in ('serve', 'show')},
                         {'serve': 'api\n', 'show': 'web\n'})
        self.assertIn('show\tserve\tmedium\tsrc/new.js\t', (self.plan / 'tasks.tsv').read_text())

    def test_a_reply_that_does_not_say_whose_a_task_is_is_refused(self):
        plain = task('serve', files=['src/cart'])
        parts = [dict(task(name, files=['src/cart']), prompt=f'Do it.{CRITERIA}') for name in ('one', 'two')]
        for what, given, said in (
                ('no repository', plain, 'no `repo`: name the repository that the task changes (api, web)'),
                ('another name', dict(plain, repo='shop'), "`repo` is 'shop', and the repositories of this plan are api, web"),
                ('no text', dict(plain, repo=['api']), 'the repositories of this plan are api, web'),
                ('a path as seen from outside', dict(plain, repo='api', files=['api/src/cart']), "write 'src/cart'"),
                ('a subtask elsewhere', dict(plain, repo='api', subtasks=[parts[0], dict(parts[1], repo='web')]),
                 "a subtask changes its task's repository, api")):
            with self.subTest(what):
                r = self.parse(given)
                self.assertEqual(r.returncode, 4, r.stdout + r.stderr)
                self.assertIn(said, (self.plan / 'planner.refused').read_text())
                self.assertFalse((self.plan / 'tasks.tsv').exists())
        (self.plan / 'repos.tsv').unlink()
        r = self.parse(dict(plain, repo='api'))
        self.assertEqual(r.returncode, 4)       # nobody asked a plan in one repository for the key

    def test_the_subtasks_of_a_task_need_no_repository(self):
        parts = [task('one', files=['src/cart']), dict(task('two', files=['src/new']), repo='web')]
        r = self.parse(dict(task('whole', files=['src']), repo='web', subtasks=parts))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        stored = json.loads((self.plan / 'tasks/whole/split.proposal.json').read_text())
        self.assertEqual([part['id'] for part in stored['tasks']], ['one', 'two'])
        self.assertNotIn('repo', stored['tasks'][1])

    def test_a_planner_is_asked_however_short_the_request_is(self):
        r = self.run_planner('gate', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual((r.returncode, r.stdout), (0, 'plan\n'))
        self.assertEqual(json.loads((self.plan / 'plan-gate.json').read_text())['rule'], 'repositories')
        r = self.run_planner('one-task', '--plan', self.plan, '--goal-file', self.goal)
        self.assertEqual((r.returncode, (self.plan / 'tasks.tsv').exists()), (2, False))
        self.assertIn('one task changes one repository', r.stderr)

    def test_the_question_about_one_task_says_where_it_works(self):
        self.assertEqual(self.parse(dict(task('show', files=['src/']), repo='web')).returncode, 0)
        r = self.run_planner('node-prompt', '--plan', self.plan, '--task', 'show')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('The task changes `web` alone', (self.plan / 'tasks/show/split.prompt').read_text())


if __name__ == '__main__':
    unittest.main()
