"""`forge control retry` and `forge control accept` with no run live: they act at once, through
forge-parallel.sh, so a run that stopped goes on without its command line being typed again.

The first class looks at the command each hands to a stand-in for forge-parallel.sh; the second drives a
real run that stopped on a failed review, with test_forge's fake CLIs, to its end."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
from unittest import mock
import unittest

import test_control_answer as answers
import test_run_front_door as front_door
from test_auto import task

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'scripts' / 'forge-control.py'
HANDOFF = ROOT / 'scripts' / 'forge-handoff.py'

FAKE_PARALLEL = r'''#!/bin/bash
printf '%s\n' "$@" > "$FAKE_CALL"
echo "actor=${FORGE_ACCEPT_ACTOR:-}" > "$FAKE_ACTOR"
echo "fake forge-parallel says hello"
exit "${FAKE_EXIT:-0}"
'''


class CommandTests(answers.Base):
    def setUp(self):
        super().setUp()
        skill = self.root / 'skill'
        (skill / 'scripts').mkdir(parents=True)
        (skill / 'scripts/forge-parallel.sh').write_text(FAKE_PARALLEL)
        self.skill = skill
        self.call, self.actor = self.root / 'call', self.root / 'actor'
        self.env.update(FAKE_CALL=str(self.call), FAKE_ACTOR=str(self.actor))

    def run_cli(self, *args, exit_code=0):
        module = answers.load_control()
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(module, 'SKILL', str(self.skill)), \
                mock.patch.dict(os.environ, self.env | {'FAKE_EXIT': str(exit_code)}), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = module.main([str(arg) for arg in args])
        return code, out.getvalue(), err.getvalue()

    def words(self):
        return self.call.read_text().splitlines()

    def test_a_retry_is_prepared_for_the_next_run(self):
        self.task('f', status='FAIL')
        code, out, err = self.run_cli('retry', self.plan, 'f', '--actor', 'ui', '--json')
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out), {'queued': False, 'prepared': True})
        self.assertEqual(self.words(), ['retry', str(self.plan), 'f', '--no-dispatch'])
        self.assertIn('fake forge-parallel says hello', err)
        self.assertEqual(self.requests(), [])
        [entry] = self.log()
        self.assertEqual((entry['actor'], entry['action'], entry['task'], entry['value'], entry['live']),
                         ('ui', 'retry', 'f', None, False))
        self.assertNotIn('request', entry)

    def test_a_retry_with_another_model_checks_the_model_first(self):
        self.task('f', status='FAIL')
        code, out, err = self.run_cli('retry', self.plan, 'f', '--dwarf', 'sol:high')
        self.assertEqual(code, 0, err)
        self.assertEqual(self.words(), ['retry', str(self.plan), 'f', '--dwarf', 'sol:high', '--no-dispatch'])
        self.assertIn('forge handoff resume', out)
        self.assertEqual(self.log()[0]['value'], 'sol:high')
        self.call.unlink()
        code, out, err = self.run_cli('retry', self.plan, 'f', '--dwarf', 'bad:spec:x')
        self.assertEqual(code, 3, err)
        self.assertFalse(self.call.exists())

    def test_a_retry_with_a_message_leaves_it_for_the_attempt_it_starts(self):
        self.task('f', status='FAIL')
        with mock.patch.object(sys, 'stdin', io.TextIOWrapper(io.BytesIO(b' Round once, at the end.\n'))):
            code, out, err = self.run_cli('retry', self.plan, 'f', '--steer-file', '-', '--actor', 'ui')
        self.assertEqual(code, 0, err)
        self.assertEqual(self.words(), ['retry', str(self.plan), 'f', '--no-dispatch'])
        waiting = [json.loads(line) for line in (self.plan / 'tasks' / 'f' / 'steer.jsonl').read_text().splitlines()]
        self.assertEqual([(entry['actor'], entry['text']) for entry in waiting], [('ui', 'Round once, at the end.')])
        self.assertEqual([(entry['action'], entry['value']) for entry in self.log()], [('steer', 'queued'), ('retry', None)])
        self.assertNotIn('Round once', (self.plan / 'control.log').read_text())

    def test_a_message_that_cannot_go_along_stops_the_retry(self):
        self.task('f', status='FAIL')
        self.task('q', status='NEEDS_INPUT')
        self.task('m', status='MERGED')
        for args, code in ((('f', '--steer', '  '), 2), (('f', '--steer', 'x' * 8001), 2), (('f', '--steer', 'x', '--steer-file', '-'), 2),
                           (('q', '--answer', 'yes', '--steer', 'x'), 2), (('q', '--steer', 'x'), 3), (('m', '--steer', 'x'), 3)):
            self.assertEqual(self.run_cli('retry', self.plan, *args)[0], code, args)
        self.assertFalse(self.call.exists())
        self.assertEqual([path for path in (self.plan / 'tasks').glob('*/steer.jsonl')], [])

    def test_a_decision_goes_along_with_its_reason(self):
        self.task('d', status='NEEDS_DECISION')
        code, out, err = self.run_cli('retry', self.plan, 'd', '--decide', 'retry=2', '--reason', 'one  more\ntry', '--approved')
        self.assertEqual(code, 0, err)
        self.assertEqual(self.words(), ['retry', str(self.plan), 'd', '--decide', 'retry=2', '--reason', 'one more try',
                                        '--approved', '--no-dispatch'])
        [entry] = self.log()
        self.assertEqual((entry['value'], entry['reason']), ('retry=2', 'one more try'))

    def test_an_accept_merges_now_and_says_who_asked(self):
        self.task('f', status='FAIL')
        code, out, err = self.run_cli('accept', self.plan, 'f', '--reason', 'good enough', '--approved', '--actor', 'ui', '--json')
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out), {'queued': False, 'accepted': True})
        self.assertEqual(self.words(), ['accept', str(self.plan), 'f', '--reason', 'good enough', '--approved'])
        self.assertEqual(self.actor.read_text(), 'actor=ui\n')
        [entry] = self.log()
        self.assertEqual((entry['action'], entry['reason'], entry['live']), ('accept', 'good enough', False))

    def test_what_forge_parallel_refuses_is_refused_and_not_logged(self):
        self.task('f', status='FAIL')
        for args in (('retry', self.plan, 'f'), ('accept', self.plan, 'f', '--reason', 'r', '--approved')):
            with self.subTest(args[0]):
                code, out, err = self.run_cli(*args, '--json', exit_code=3)
                self.assertEqual((code, out), (3, ''))
                self.assertIn('fake forge-parallel says hello', err)
        self.assertEqual(self.log(), [])

    def test_what_nothing_can_retry_is_refused_before_anything_runs(self):
        self.waiting()
        self.task('m', status='PASS')
        (self.plan / 'tasks/m/merged').write_text('')
        self.task('d', status='NEEDS_DECISION')
        for name, says in (('x', 'waiting for your answer'), ('m', 'MERGED'), ('d', 'waiting for your decision')):
            with self.subTest(name):
                code, out, err = self.run_cli('retry', self.plan, name)
                self.assertEqual(code, 3, err)
                self.assertIn(says, err)
        self.assertFalse(self.call.exists())
        self.assertEqual(self.log(), [])


class StoppedRunTests(front_door.FrontDoorCase):
    """A run of two tasks, b after a, that stopped because a failed its review."""

    def stopped(self):
        self.env['FAIL_A'] = '1'
        plan, _ = self.planned(task('a'), task('b', deps=['a']), args=('--no-collapse',))
        self.assertEqual(self.front('start', plan).returncode, 0)
        self.assertEqual(self.ended(plan)['run']['exit'], 5)
        self.assertEqual(self.statuses(plan), {'a': 'FAIL', 'b': 'BLOCKED'})
        return plan

    def statuses(self, plan):
        rows = [line.split('\t') for line in (plan / 'results.tsv').read_text().splitlines()]
        return {row[0]: row[1] for row in rows}

    def forge(self, script, *args):
        return subprocess.run([sys.executable, str(script), *map(str, args)], cwd=self.repo, env=self.env, text=True,
                              capture_output=True, timeout=300)

    def go_on(self, plan):
        result = self.forge(HANDOFF, 'resume', plan, '--harness', 'forge-dash', '--json')
        self.assertEqual(result.returncode, 0, result.stderr)
        started = json.loads(result.stdout)['started']
        self.assertIsNotNone(started, result.stdout)
        done = Path(started['done'])
        self.until(plan, lambda _: done.exists(), 'the run did not end again')
        return done.read_text().strip(), Path(started['log']).read_text()

    def test_a_retry_then_resume_brings_the_run_to_its_end(self):
        plan = self.stopped()
        del self.env['FAIL_A']
        self.env['CONTENT'] = 'done as the reviewer said'
        result = self.forge(CONTROL, 'retry', plan, 'a', '--actor', 'ui', '--json')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {'queued': False, 'prepared': True})
        code, log = self.go_on(plan)
        self.assertEqual(code, '0', log)
        self.assertEqual(self.statuses(plan), {'a': 'MERGED', 'b': 'MERGED'})

    def test_an_accept_then_resume_starts_what_waited(self):
        plan = self.stopped()
        del self.env['FAIL_A']
        result = self.forge(CONTROL, 'accept', plan, 'a', '--reason', 'it does what was asked', '--approved', '--actor', 'ui')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.statuses(plan), {'a': 'MERGED', 'b': 'BLOCKED'})
        self.assertIn('actor=ui', (plan / 'tasks/a/accepted.by').read_text())
        code, log = self.go_on(plan)
        self.assertEqual(code, '0', log)
        self.assertEqual(self.statuses(plan), {'a': 'MERGED', 'b': 'MERGED'})


if __name__ == '__main__':
    unittest.main()
