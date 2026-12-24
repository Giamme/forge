"""Deep retro (#275): warning signs from a run's own records, their review, and the report.

One fixture plan per sign, plus a clean run with none. Each sign names its task, attempt and
record. A review that is not `normal` becomes a deep note only when its quote is in the record.
Also #274's "asked once" record: a forge pattern answered for this run is not offered again.
"""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_retro.report as report  # noqa: E402
import forge_retro.signs as signs  # noqa: E402

RETRO = ROOT / 'scripts' / 'forge-retro.py'
IDENTICAL = signs.IDENTICAL


def run_retro(*args, env=None):
    return subprocess.run([sys.executable, str(RETRO), *args], capture_output=True, text=True,
                          encoding='utf-8', env=env, timeout=60)


def row(attempt, status, epoch=1700000000):
    return '%d\t%d\t%s\t\tsol\n' % (epoch + attempt, attempt, status)


class SignsTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        os.environ.pop('FORGE_RETRO_DEEP_LIMIT', None)

    def plan(self, name='plan', tasks=('a',)):
        plan = self.root / name
        (plan / 'tasks').mkdir(parents=True)
        (plan / 'run_id').write_text(name + '\n')
        (plan / 'tasks.tsv').write_text(''.join('%s\t-\tlow\t%s.txt\tsol\topus\t%s\n' % (t, t, t.upper())
                                                for t in tasks))
        for task in tasks:
            (plan / 'tasks' / task).mkdir()
        return plan

    def task(self, plan, task, status=None, attempt=None, rows=(), qa_last=None):
        tdir = plan / 'tasks' / task
        if status is not None:
            (tdir / 'status').write_text(status + '\n')
        if attempt is not None:
            (tdir / 'attempt').write_text('%d\n' % attempt)
        if rows:
            (tdir / 'attempts.tsv').write_text(''.join(rows))
        if qa_last is not None:
            (tdir / 'qa.last').write_text(qa_last)
        return tdir

    def kinds(self, plan):
        return [(sign['kind'], sign['task'], sign['attempt'], sign['record']) for sign in signs.check(plan)]

    # --- one fixture per sign ------------------------------------------------------

    def test_a_clean_run_has_no_signs(self):
        plan = self.plan(tasks=('a', 'b'))
        self.task(plan, 'a', 'PASS', 1, [row(1, 'PASS')])
        self.task(plan, 'b', 'PASS', 2, [row(1, 'FAIL'), row(1, 'INFRA'), row(2, 'PASS')])
        (plan / 'tasks' / 'b' / 'merged').write_text('abc\n')
        self.assertEqual(signs.check(plan), [])

    def test_the_146_shape_is_flagged_with_its_evidence(self):
        # Stopped during the review of attempt 1 (no row), sent back, no new changes: FAIL.
        plan = self.plan()
        self.task(plan, 'a', 'FAIL', 2, [row(2, 'FAIL')], qa_last=IDENTICAL + '\n')
        found = signs.check(plan)
        self.assertEqual([(s['kind'], s['task'], s['attempt'], s['record']) for s in found],
                         [('identical-diff', 'a', 2, 'tasks/a/qa.last')])
        self.assertEqual(found[0]['id'], 'identical-diff:a:2')
        self.assertIn('Attempt 1 has no judged row in attempts.tsv', found[0]['detail'])

    def test_an_identical_diff_after_a_judged_attempt_says_less(self):
        plan = self.plan()
        self.task(plan, 'a', 'FAIL', 2, [row(1, 'FAIL'), row(2, 'FAIL')], qa_last=IDENTICAL + '\n')
        found = signs.check(plan)
        self.assertEqual(found[0]['kind'], 'identical-diff')
        self.assertNotIn('no judged row', found[0]['detail'])

    def test_a_task_left_running_without_a_scheduler(self):
        plan = self.plan()
        self.task(plan, 'a', 'RUNNING', 1)
        (plan / 'scheduler.live').write_text(json.dumps({'pid': 2 ** 22 + 12345, 'started': 1}))
        self.assertEqual(self.kinds(plan), [
            ('left-running', None, None, 'scheduler.live'),
            ('left-running', 'a', 1, 'tasks/a/status'),
        ])

    def test_a_live_scheduler_is_not_a_sign(self):
        plan = self.plan()
        self.task(plan, 'a', 'RUNNING', 1)
        (plan / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': 1}))
        self.assertEqual(signs.check(plan), [])
        # another program has its number since the computer was started again
        (plan / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': 1, 'id': 'the one before it'}))
        self.assertEqual([kind for kind, *_ in self.kinds(plan)], ['left-running', 'left-running'])

    def test_a_review_without_a_verdict(self):
        plan = self.plan()
        self.task(plan, 'a', 'UNKNOWN', 1, [row(1, 'UNKNOWN')])
        self.assertEqual(self.kinds(plan), [('no-verdict', 'a', 1, 'tasks/a/attempts.tsv')])

    def test_attempt_counts_that_disagree(self):
        plan = self.plan(tasks=('a', 'b'))
        self.task(plan, 'a', 'FAIL', 1, [row(1, 'FAIL'), row(2, 'FAIL')])
        self.task(plan, 'b', 'PASS', 3, [row(1, 'PASS')])
        # b also ran after a PASS? No: one row only. Only the counter disagrees.
        self.assertEqual([k for k in self.kinds(plan) if k[0] == 'attempt-mismatch'], [
            ('attempt-mismatch', 'a', 1, 'tasks/a/attempt'),
            ('attempt-mismatch', 'b', 3, 'tasks/b/attempt'),
        ])

    def test_an_unfinished_task_may_lead_its_rows(self):
        plan = self.plan()
        self.task(plan, 'a', 'INFRA', 3, [row(1, 'FAIL')])
        self.assertEqual(signs.check(plan), [])

    def test_a_retry_that_repeated_judged_work(self):
        plan = self.plan(tasks=('a', 'b'))
        self.task(plan, 'a', 'FAIL', 1, [row(1, 'FAIL'), row(1, 'FAIL')])
        self.task(plan, 'b', 'FAIL', 2, [row(1, 'PASS'), row(2, 'FAIL')])
        self.assertEqual(self.kinds(plan), [
            ('repeated-work', 'a', 1, 'tasks/a/attempts.tsv'),
            ('repeated-work', 'b', 2, 'tasks/b/attempts.tsv'),
        ])

    def test_a_request_refused_then_applied(self):
        plan = self.plan()
        self.task(plan, 'a', 'PASS', 1, [row(1, 'PASS')])
        log = [
            {'at': 1, 'actor': 'scheduler', 'action': 'retry', 'task': 'a', 'key': None,
             'outcome': 'refused', 'reason': 'the task is running', 'request': 'x'},
            {'at': 2, 'actor': 'scheduler', 'action': 'retry', 'task': 'a', 'key': None,
             'outcome': 'applied', 'request': 'y'},
            {'at': 3, 'actor': 'scheduler', 'action': 'add', 'task': None, 'key': None,
             'outcome': 'refused', 'reason': 'run ended', 'request': 'z'},
        ]
        (plan / 'control.log').write_text(''.join(json.dumps(item) + '\n' for item in log))
        found = signs.check(plan)
        self.assertEqual([(s['kind'], s['task'], s['record']) for s in found],
                         [('refused-then-worked', 'a', 'control.log')])
        self.assertIn('the task is running', found[0]['detail'])

    # --- saving, the limit and the report ------------------------------------------

    def test_save_the_limit_and_the_report_counts(self):
        plan = self.plan(tasks=('a', 'b', 'c'))
        for task in ('a', 'b', 'c'):
            self.task(plan, task, 'UNKNOWN', 1, [row(1, 'UNKNOWN')])
        os.environ['FORGE_RETRO_DEEP_LIMIT'] = '2'
        self.addCleanup(os.environ.pop, 'FORGE_RETRO_DEEP_LIMIT', None)
        saved = signs.save(plan)
        self.assertEqual(saved['limit'], 2)
        self.assertEqual(len(saved['signs']), 3)
        data = signs.summary(plan)
        self.assertEqual((data['found'], data['reviewed'], data['left_out'], data['pending']), (3, 0, 1, 2))
        text = report.write(plan)[1].read_text(encoding='utf-8')
        self.assertIn('## Warning signs (deep mode)', text)
        self.assertIn('3 found, 0 reviewed, 1 left out by the limit of 2.', text)
        self.assertIn('Left out by the limit.', text)
        # The left-out one cannot be reviewed.
        with self.assertRaises(signs.Refused):
            signs.review(plan, 'no-verdict:c:1', 'normal')

    def test_a_clean_saved_check_adds_nothing_to_the_report(self):
        plan = self.plan()
        self.task(plan, 'a', 'PASS', 1, [row(1, 'PASS')])
        signs.save(plan)
        document, path = report.write(plan)
        self.assertTrue(document['empty'])
        self.assertEqual(document['signs']['found'], 0)
        self.assertEqual(path.read_text(encoding='utf-8'), report.EMPTY)

    def test_a_report_without_a_saved_check_has_no_signs_key(self):
        plan = self.plan()
        self.assertNotIn('signs', report.build(plan))

    def test_a_sign_without_a_supporting_record_never_becomes_a_note(self):
        plan = self.plan()
        self.task(plan, 'a', 'FAIL', 2, [row(2, 'FAIL')], qa_last=IDENTICAL + '\n')
        signs.save(plan)
        sign = 'identical-diff:a:2'
        for record, quote in ((None, None), ('tasks/a/qa.last', None),
                              ('tasks/a/qa.last', 'not in that file at all'),
                              ('../outside.txt', 'byte-identical'), ('tasks/a/missing', 'byte-identical')):
            with self.subTest(record=record, quote=quote):
                with self.assertRaises(signs.Refused):
                    signs.review(plan, sign, 'forge', record=record, quote=quote, summary_text='x')
        self.assertFalse((plan / 'retro' / 'notes.jsonl').exists())
        self.assertFalse((plan / 'retro' / signs.REVIEWED).exists())
        # Through the command: exit 3, nothing stored.
        result = run_retro('review', str(plan), sign, '--outcome', 'forge', '--summary', 'x')
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn('nothing was stored', result.stderr)
        self.assertEqual(report.build(plan)['forge_pending'], 0)

    def test_a_reviewed_forge_bug_becomes_a_deep_note_and_a_draft(self):
        plan = self.plan()
        self.task(plan, 'a', 'FAIL', 2, [row(2, 'FAIL')], qa_last=IDENTICAL + '\n')
        saved = run_retro('signs', str(plan), '--save', '--json')
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertEqual(json.loads(saved.stdout)['found'], 1)
        result = run_retro('review', str(plan), 'identical-diff:a:2', '--outcome', 'forge',
                           '--record', 'tasks/a/qa.last', '--quote', 'diff is  byte-identical',
                           '--summary', 'an unreviewed attempt was refused as an identical retry')
        self.assertEqual(result.returncode, 0, result.stderr)
        note = json.loads(result.stdout)
        self.assertEqual((note['source'], note['sign'], note['check'], note['fixable_by'], note['type']),
                         ('deep', 'identical-diff:a:2', 'verified', 'forge', 'forge-bug'))
        self.assertEqual(note['evidence']['error'], 'tasks/a/qa.last: diff is byte-identical')
        document = report.build(plan)
        self.assertEqual(document['forge_pending'], 1)
        self.assertEqual(document['signs']['reviewed'], 1)
        text = (plan / 'retro.md').read_text(encoding='utf-8')
        self.assertIn("Found by deep mode's check of the run's records.", text)
        self.assertIn('Reviewed: forge.', text)
        self.assertIn('tasks/a/qa.last: diff is byte-identical', text)

    def test_a_false_alarm_sorted_as_normal_is_not_a_note(self):
        plan = self.plan()
        self.task(plan, 'a', 'UNKNOWN', 1, [row(1, 'UNKNOWN')])
        signs.save(plan)
        result = run_retro('review', str(plan), 'no-verdict:a:1', '--outcome', 'normal')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((plan / 'retro' / 'notes.jsonl').exists())
        document = report.build(plan)
        self.assertEqual(document['forge_pending'], 0)
        self.assertEqual(document['signs']['reviewed'], 1)
        self.assertEqual(document['signs']['pending'], 0)

    def test_an_error_in_the_check_is_a_refusal_not_a_crash(self):
        result = run_retro('signs', str(self.root / 'missing'))
        self.assertEqual(result.returncode, 3)


class HandledTests(unittest.TestCase):
    """#274: answered once per run. The report counts the forge patterns not yet answered."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.plan = Path(tmp.name) / 'plan'
        (self.plan / 'retro').mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        notes = [
            {'type': 'forge-bug', 'fixable_by': 'forge', 'summary': 'one', 'task': 'a',
             'evidence': {'command': 'forge one', 'exit': 1, 'error': 'e'}},
            {'type': 'forge-bug', 'fixable_by': 'forge', 'summary': 'two', 'task': 'a',
             'evidence': {'command': 'forge two', 'exit': 1, 'error': 'e'}},
        ]
        (self.plan / 'retro' / 'notes.jsonl').write_text(''.join(json.dumps(n) + '\n' for n in notes))

    def handle(self, command, choice):
        key = ['forge-bug', 'command', report.normalise(command)]
        with (self.plan / 'retro' / report.HANDLED).open('a') as handle:
            handle.write(json.dumps({'key': key, 'fingerprint': 'f', 'choice': choice}) + '\n')

    def test_pending_counts_only_unanswered_patterns(self):
        self.assertEqual(report.build(self.plan)['forge_pending'], 2)
        self.handle('forge one', 'skip')
        document = report.build(self.plan)
        self.assertEqual(document['forge_pending'], 1)
        handled = [p.get('handled') for g in document['groups'] for p in g['patterns']]
        self.assertEqual(sorted(filter(None, handled)), ['skip'])
        self.handle('forge two', 'comment:12')
        self.assertEqual(report.build(self.plan)['forge_pending'], 0)
        text = report.render(report.build(self.plan))
        self.assertIn('Already answered for this run: skipped.', text)
        self.assertIn('Already answered for this run: added as a comment on #12.', text)


if __name__ == '__main__':
    unittest.main()
