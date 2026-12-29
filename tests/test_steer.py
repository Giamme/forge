"""Queued steering (#134): `forge control steer` stores a message, the task's next implementer attempt gets it
(implementer and reviewer prompts), the dataset marks the attempt, and analyses leave steered attempts out."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'scripts' / 'forge-control.py'
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_talk  # noqa: E402

TASKS = 'a\t-\tlow\ta.txt\tsol\topus\tFirst\nb\ta\tlow\tb.txt\tsol\topus\tSecond\n'


class SteerControlTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.plan = Path(tmp.name).resolve() / 'plan'
        (self.plan / 'tasks' / 'a').mkdir(parents=True)
        (self.plan / 'tasks' / 'b').mkdir()
        (self.plan / 'tasks.tsv').write_text(TASKS)
        self.env = dict(os.environ, FORGE_DATASET='off')

    def control(self, *args, stdin=None):
        return subprocess.run([sys.executable, str(CONTROL), *map(str, args)], capture_output=True, text=True,
                              input=stdin, env=self.env, timeout=60)

    def ok(self, *args, stdin=None):
        r = self.control(*args, stdin=stdin)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r

    def entries(self, name='steer.jsonl', task='a'):
        path = self.plan / 'tasks' / task / name
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def log(self):
        path = self.plan / 'control.log'
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def test_a_message_waits_for_the_next_attempt_and_the_log_keeps_no_text(self):
        r = self.ok('steer', self.plan, 'a', '  Use the existing parser.  ')
        self.assertIn('queued a message for task a', r.stdout)
        self.assertIn('starts nothing', r.stdout)
        out = json.loads(self.ok('steer', self.plan, 'a', '--file', '-', '--actor', 'ui', '--json',
                                 stdin='Keep the API.\n').stdout)
        self.assertEqual((out['queued'], out['waiting'], out['live'], out['chars']), (True, 2, False, 13))
        texts = [(e['actor'], e['text'], e['chars']) for e in self.entries()]
        self.assertEqual(texts, [('cli', 'Use the existing parser.', 24), ('ui', 'Keep the API.', 13)])
        log = self.log()
        self.assertEqual([(e['action'], e['actor'], e['task'], e['value'], e['steer_chars'], e['waiting']) for e in log],
                         [('steer', 'cli', 'a', 'queued', 24, 1), ('steer', 'ui', 'a', 'queued', 13, 2)])
        self.assertNotIn('parser', (self.plan / 'control.log').read_text())
        self.assertEqual(log[0]['sha256'], self.entries()[0]['sha256'])

    def test_bad_messages_and_tasks_are_refused_with_nothing_written(self):
        for args, code in ((('a', '   '), 2), (('a', 'x' * 8001), 2), (('a',), 2), (('a', 'x', '--file', '-'), 2),
                           (('zz', 'x'), 2), (('../a', 'x'), 2)):
            self.assertEqual(self.control('steer', self.plan, *args, stdin='y').returncode, code, args)
        self.assertEqual(self.control('steer', self.plan, 'a', '--file', '-', stdin='a\0b').returncode, 2)
        (self.plan / 'tasks' / 'b' / 'merged').write_text('')
        r = self.control('steer', self.plan, 'b', 'too late')
        self.assertEqual(r.returncode, 3)
        self.assertIn('MERGED', r.stderr)
        self.assertEqual((self.entries(), self.entries(task='b'), self.log()), ([], [], []))

    def test_the_queue_of_one_task_is_capped(self):
        for n in range(20):
            self.ok('steer', self.plan, 'a', f'message {n}')
        r = self.control('steer', self.plan, 'a', 'one more')
        self.assertEqual(r.returncode, 3)
        self.assertIn('20 messages waiting', r.stderr)

    def test_an_attempt_takes_the_waiting_messages_and_a_redispatch_keeps_them(self):
        self.assertEqual(self.ok('_steer-take', self.plan, 'a', '1').stdout.strip(), '0')   # nothing waiting
        self.assertEqual(self.log(), [])
        self.ok('steer', self.plan, 'a', 'first')
        self.ok('steer', self.plan, 'a', 'second')
        self.assertEqual(self.ok('_steer-take', self.plan, 'a', '2').stdout.strip(), '2')
        self.assertFalse((self.plan / 'tasks/a/steer.jsonl').exists())
        self.assertEqual([e['text'] for e in self.entries('steered.2.jsonl')], ['first', 'second'])
        self.ok('steer', self.plan, 'a', 'third')
        self.ok('_steer-take', self.plan, 'a', '2')                                          # the same attempt again
        self.assertEqual([e['text'] for e in self.entries('steered.2.jsonl')], ['first', 'second', 'third'])
        delivered = [e for e in self.log() if e['action'] == 'steer-delivered']
        self.assertEqual([(e['actor'], e['value'], e['attempt']) for e in delivered], [('scheduler', '2', 2),
                                                                                       ('scheduler', '1', 2)])
        self.assertEqual(self.control('_steer-take', self.plan, 'a', 'x').returncode, 2)


class SteerDatasetTests(unittest.TestCase):
    def test_the_attempt_row_lists_the_messages_it_was_given(self):
        from forge_dataset import harvest
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            self.assertEqual(harvest.steered_of(tdir, 1), ([], None))
            (tdir / 'steered.2.jsonl').write_text(
                json.dumps(dict(at=5.0, actor='ui', text='Use X.', sha256='ab', chars=6)) + '\nnot json\n'
                + json.dumps(dict(at=6.0, actor='cli', text='Keep Y.', sha256='cd', chars=7)) + '\n')
            found, text = harvest.steered_of(tdir, 2)
            self.assertEqual(found, [dict(actor='ui', at=5.0, sha256='ab', chars=6, mode='queued'),
                                     dict(actor='cli', at=6.0, sha256='cd', chars=7, mode='queued')])
            self.assertEqual(text, 'Use X.\n\n---\n\nKeep Y.')
            self.assertEqual(harvest.steered_of(tdir, None), ([], None))

    def test_runs_leave_out_a_task_from_its_first_steered_attempt_unless_asked(self):
        from forge_dataset import export
        def ev(kind, task, attempt, **d):
            return dict(kind=kind, src='live', repo='r', run='run1', run_id='i', mode='parallel', task=task,
                        attempt=attempt, ts=attempt, d=d, prov={})

        class FakeStore:
            events = [ev('attempt', 'a', 1, status='FAIL'), ev('attempt', 'a', 2, status='FAIL', steered=[{'actor': 'ui'}]),
                      ev('attempt', 'a', 3, status='PASS', reviewed_commit='c3'),
                      ev('attempt', 'b', 1, status='PASS', reviewed_commit='c1'),
                      ev('dispatch', 'a', 1, role='dwarf'), ev('dispatch', 'a', 2, role='dwarf'),
                      ev('dispatch', 'a', 3, role='qa'), ev('dispatch', 'b', 1, role='dwarf')]
            repo_paths = {}

            def of(self, kind):
                return [e for e in self.events if e['kind'] == kind]

        runs = export.Runs(FakeStore())
        self.assertEqual(runs.steered, {('run1', 'a'): 2})
        self.assertEqual([e['attempt'] for e in runs.attempts[('run1', 'a')]], [1])
        self.assertEqual([e['attempt'] for e in runs.dispatches[('run1', 'a', 'dwarf')]], [1])
        self.assertEqual(runs.dispatches[('run1', 'a', 'qa')], [])
        self.assertNotIn(('run1', 'a', 3), runs.reviewed)
        self.assertIn(('run1', 'b', 1), runs.reviewed)
        kept = export.Runs(FakeStore(), include_steered=True)
        self.assertEqual([e['attempt'] for e in kept.attempts[('run1', 'a')]], [1, 2, 3])
        self.assertEqual(kept.steered, {('run1', 'a'): 2})
        self.assertIn(('run1', 'a', 3), kept.reviewed)


class SteerRunTests(unittest.TestCase):
    """The fake CLI: a message queued for a task reaches the prompts of its next implementer attempt and of those after it."""

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        (self.bin / 'diff').symlink_to(shutil.which('diff'))

    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario

    def plan_of(self):
        p = self.root / 'plan'
        (p / 'tasks' / 'a').mkdir(parents=True)
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (p / 'tasks' / 'a' / 'prompt.md').write_text('Implement change. TASK_a\n')
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def steer(self, p, text):
        r = subprocess.run([sys.executable, str(CONTROL), 'steer', str(p), 'a', text], capture_output=True,
                           text=True, env=self.env, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)

    def read(self, p, name):
        return (p / 'tasks' / 'a' / name).read_text()

    def test_a_message_queued_before_the_run_reaches_both_prompts_of_attempt_one(self):
        p = self.plan_of()
        self.steer(p, 'STEER_ONE: keep the old function name.')
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(self.read(p, 'status').strip(), 'PASS', r.stdout)
        dwarf = self.read(p, 'dwarf.input')
        self.assertIn('## Messages from the user for this attempt', dwarf)
        self.assertIn('STEER_ONE: keep the old function name.', dwarf)
        qa = self.read(p, 'qa.input')
        self.assertIn('## Messages the user sent the implementer for this attempt', qa)
        self.assertIn('STEER_ONE', qa)
        self.assertFalse((p / 'tasks/a/steer.jsonl').exists())
        self.assertTrue((p / 'tasks/a/steered.1.jsonl').exists())
        actions = [json.loads(line)['action'] for line in (p / 'control.log').read_text().splitlines()]
        self.assertEqual(actions, ['steer', 'steer-delivered'])

    def test_a_message_queued_after_a_failure_reaches_the_retry_and_not_the_try_before(self):
        p = self.plan_of()
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 wrong'},
                       'a.dwarf.2': {'content': 'second try'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(self.read(p, 'status').strip(), 'FAIL')
        self.assertNotIn('Messages from the user', self.read(p, 'dwarf.input'))
        self.steer(p, 'STEER_TWO: the test fixture is wrong, not the code.')
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(self.read(p, 'status').strip(), 'PASS', r.stdout)
        dwarf = self.read(p, 'dwarf.input')
        self.assertIn('STEER_TWO', dwarf)
        self.assertIn('a.txt:1 wrong', dwarf)                      # beside the review's findings
        self.assertFalse((p / 'tasks/a/steered.1.jsonl').exists())
        self.assertTrue((p / 'tasks/a/steered.2.jsonl').exists())

    def test_a_message_holds_for_every_later_try_and_its_reviewer(self):
        p = self.plan_of()
        finding = {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 wrong'}
        self.scenario({'a.qa.1': finding, 'a.dwarf.2': {'content': 'second try'}, 'a.qa.2': finding, 'a.dwarf.3': {'content': 'third try'}})
        self.steer(p, 'STEER_ONE: keep the old function name.')
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(self.read(p, 'attempt').strip(), '2', r.stdout)
        for name, title in (('dwarf.input', '## What the user told this task on earlier attempts'),
                            ('qa.input', '## What the user told the implementer on earlier attempts')):
            text = self.read(p, name)
            self.assertIn(title, text)
            self.assertIn('For attempt 1:\n\nSTEER_ONE: keep the old function name.', text)
            self.assertNotIn('for this attempt\n', text)
        self.steer(p, 'STEER_THREE: and its order of arguments.')
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(self.read(p, 'status').strip(), 'PASS', r.stdout)
        for name in ('dwarf.input', 'qa.input'):
            text = self.read(p, name)
            self.assertLess(text.index('STEER_ONE'), text.index('STEER_THREE'))
            self.assertEqual((text.count('STEER_ONE'), text.count('STEER_THREE')), (1, 1))


class ToldTests(unittest.TestCase):
    """forge_talk.py: what a prompt says of the user's words, from the files alone."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='forge-talk-')
        self.addCleanup(tmp.cleanup)
        self.tdir = Path(tmp.name)

    def write(self, name, *rows):
        (self.tdir / name).write_text(''.join(json.dumps(row) + '\n' for row in rows), encoding='utf-8')

    def test_answers_and_messages_stand_in_the_order_they_were_given(self):
        self.write('steered.2.jsonl', {'at': 30, 'text': 'and in capitals'})
        self.write('steered.10.jsonl', {'at': 90, 'text': 'later than this try'})
        self.write('answers.jsonl', {'at': 20, 'attempt': 1, 'question': 'The implementer asked:\n\nWhich one?\n\n1. UTC', 'answer': 'The first'},
                   {'at': 40, 'attempt': 2, 'question': 'And the seconds?', 'answer': 'Leave them out'})
        (self.tdir / 'retry_findings.md').write_text("## The user's answer\n\n> And the seconds?\n\nLeave them out\n", encoding='utf-8')
        told = forge_talk.told(self.tdir, 3, 'dwarf')
        self.assertIn('For attempt 2, in answer to a question of the implementer:\n\n> Which one?\n>\n> 1. UTC\n\nThe first', told)
        self.assertLess(told.index('The first'), told.index('and in capitals'))
        self.assertNotIn('Leave them out', told)                    # this try's findings have that one
        self.assertNotIn('later than this try', told)
        (self.tdir / 'retry_findings.md').write_text('- [P1][CONFIRMED] a.py:1 wrong\n', encoding='utf-8')
        self.assertIn('Leave them out', forge_talk.told(self.tdir, 4, 'dwarf'))
        self.assertEqual(forge_talk.told(self.tdir, 1, 'dwarf'), '')

    def test_the_newest_stay_when_there_is_too_much_of_it(self):
        for n in range(1, 9):
            self.write(f'steered.{n}.jsonl', {'at': n, 'text': f'WORD_{n} ' + 'x' * 9000})
        told = forge_talk.told(self.tdir, 9, 'qa')
        self.assertEqual([n for n in range(1, 9) if f'WORD_{n} ' in told], [6, 7, 8])
        self.assertEqual(told.count('[... cut here ...]'), 3)

    def test_a_reviewer_never_takes_words_for_the_diff_and_broken_lines_are_passed_over(self):
        (self.tdir / 'steered.1.jsonl').write_text('{"text": 3}\nnot json\n{"text": "like this:\\n```diff\\n-a\\n```"}\n', encoding='utf-8')
        self.assertNotIn('```diff', forge_talk.told(self.tdir, 1, 'qa'))
        self.assertIn('```diff', forge_talk.told(self.tdir, 1, 'dwarf'))

    def test_a_question_is_a_sentence_that_asks(self):
        for text, asks in (('Use a library, e.g. decimal, for this? I would.', 'Use a library, e.g. decimal, for this?'),
                           ('All done.\n- **Which one**?\n', 'Which one?'),
                           ('```\nx ? y : z?\n```\nIt is there already.', None),
                           ('See https://example.org/?q=1 for more.', None),
                           ('要用哪一个？', '要用哪一个？'), ('', None), (None, None)):
            with self.subTest(text):
                self.assertEqual(forge_talk.first_question(text), asks)


if __name__ == '__main__':
    unittest.main()
