"""`forge run split` end to end: a planner splits one task of a run, and the run goes on with the parts.

The run, the planner and the agents are those of test_decompose_run.py: d owns a.txt, b.txt and d.txt, c waits for d, and
a planner asked about d answers on the counter `d.qa.<n>`. What forge_split.py makes of the files it reads is in
test_split_record.py.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
import subprocess
import sys
import time
import unittest
from pathlib import Path

import test_decompose_run as split_fixtures
import test_forge as forge_fixtures

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_decompose  # noqa: E402
import forge_split  # noqa: E402

child, block = split_fixtures.child, split_fixtures.block


def says(*tasks, reason='two independent halves', **more):
    """What the planner answers."""
    return dict(findings=block(*tasks, reason=reason), verdict='none', **more)


# d's first review fails. Its second read-only call is then the planner's, its third the review of the whole task.
TRIES = {'d.qa.1': {'verdict': 'FAIL', 'findings': split_fixtures.SAME}, **{f'd.dwarf.{n}': {'content': f'try {n}'} for n in range(1, 9)}}
HALVES, DONE_ALONE = (child('a'), child('b')), (child('a'), child('e', files=['d.txt']))
WAIT_S = 120


class RunSplitTests(split_fixtures.SplitCase):
    def command(self, script, *args):
        return subprocess.run([sys.executable, str(ROOT / 'scripts' / script), *map(str, args)], cwd=self.repo, env=self.env,
                              text=True, capture_output=True)

    def ask(self, p, task='d', *args):
        # What works on it writes its exit code into the plan's folder last, after what came of it: before that the folder
        # cannot go.
        self.addCleanup(self.until, lambda: all(log.with_suffix('.done').exists() for log in p.glob('split-*.log')),
                        'its process to end')
        return self.command('forge-run.py', 'split', p, task, '--reason', 'it is two pieces', '--approved', *args)

    def until(self, found, what):
        end = time.time() + WAIT_S
        while not (got := found()):
            self.assertLess(time.time(), end, f'waited {WAIT_S} s for {what}')
            time.sleep(0.05)
        return got

    def ended(self, p):
        """What came of it, once it is over."""
        told = self.until(lambda: (lambda now: now and now['state'] != 'working' and now)(forge_split.read(p)), 'the split to end')
        self.log = '\n'.join(path.read_text() for path in sorted(p.glob('split-*.log')))
        return told

    def went_on(self, p):
        """The exit code of the run that the split started again."""
        [done] = self.until(lambda: list(p.glob('resume-*.done')), 'the run to go on and to end')
        return int(done.read_text())

    def failed(self, more, *flags):
        """A run that stands still: d failed its one review and waits for a way on, c waits for d."""
        p = self.planned('--dwarf-low', 'sol', *flags)
        self.scenario(dict(TRIES, **more))
        run = self.forge('run', p)
        self.assertEqual((run.returncode, self.status(p, 'd')), (5, 'FAIL'), run.stdout)
        return p

    def at_work(self, more):
        """A run at work: d failed its one review, and b's agent works until let_go()."""
        p = self.plan_dir()
        (p / 'tasks.tsv').write_text('d\t-\tlow\ta.txt,d.txt\tsol\topus\tThe whole of D\nb\t-\tlow\tb.txt\tsol\topus\tB\n')
        (p / 'tasks/b').mkdir()
        (p / 'tasks/b/prompt.md').write_text('Implement change. TASK_b')
        self.assertEqual(self.forge('plan', p, '--repo', self.repo, '--no-memory', '--planner', 'sol').returncode, 0)
        self.env.update(EVENTS=str(self.root / 'events'), B_UNTIL_C='1')      # b's agent works until c's is seen there,
        for cli in ('codex', 'claude'):                                       # on a slow machine too
            (self.bin / cli).write_text(forge_fixtures.FAKE.replace('time.time() + 60', 'time.time() + 900'))
        self.scenario(dict(TRIES, **more))
        run = subprocess.Popen(['bash', str(ROOT / 'scripts/forge-parallel.sh'), 'run', str(p)], cwd=self.repo, env=self.env,
                               text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.addCleanup(run.kill)
        self.until(lambda: self.status(p, 'd') == 'FAIL', 'd to fail')
        return p, run

    def let_go(self):
        with open(self.env['EVENTS'], 'a') as events:
            events.write('c.txt dwarf 0\n')

    def test_a_run_that_stands_still_goes_on_with_the_parts(self):
        p = self.failed({'d.qa.2': says(*HALVES)}, '--planner', 'sol')
        asked = self.ask(p, 'd', '--harness', 'forge-dash', '--actor', 'ui')
        self.assertEqual(asked.returncode, 0, asked.stderr)
        self.assertEqual(json.loads(asked.stdout)['split']['task'], 'd')
        told = self.ended(p)
        self.assertEqual((told['outcome'], told['parts'], told['planner'], told.get('text')), ('split', 2, 'sol', None), self.log)
        self.assertEqual(self.went_on(p), 0)
        self.assertEqual([self.status(p, task) for task in 'dc'], ['MERGED', 'MERGED'])
        node = self.node(p, 'd')
        self.assertEqual((node['decision'], node['by'], node['reason']), ('split', 'user', 'it is two pieces'))
        self.assertEqual(json.loads((p / 'handoff.driver.json').read_text())['harness'], 'forge-dash')
        self.assertFalse((p / 'tasks/d' / forge_decompose.ASKED).exists())

    def test_a_planner_that_keeps_it_whole_says_why_and_nothing_starts(self):
        one = says(child('a', files=['a.txt', 'b.txt', 'd.txt']), reason='one change in three places')
        p = self.failed({'d.qa.2': one}, '--planner', 'sol')
        asked = self.ask(p)
        self.assertEqual(asked.returncode, 0, asked.stderr)
        told = self.ended(p)
        self.assertEqual((told['outcome'], told['text']), ('whole', 'one change in three places'))
        self.assertEqual(self.status(p, 'd'), 'FAIL')
        node = self.node(p, 'd')
        self.assertEqual((node['decision'], node['by'], node['reason']), ('atomic', 'planner', 'one change in three places'))
        self.assertEqual(list(p.glob('resume-*')), [])

    def test_a_planner_that_breaks_or_writes_parts_of_no_use_leaves_the_task_as_it_was(self):
        p = self.failed({'d.qa.2': {'rc': 1, 'stderr': 'Error: the connection was closed'},
                         'd.qa.3': says(child('a'), child('b', files=['elsewhere.txt'])),
                         'd.qa.4': {'findings': 'I would leave it.', 'verdict': 'none'}}, '--planner', 'sol')
        for text, known in (
                ('Codex stopped with an error.', dict(words='The connection was closed')),
                ('forge could not use the parts Codex wrote.', dict(cause='refused', words=(
                    "Task d: subtask b: file 'elsewhere.txt' is outside its parent's files (a.txt, b.txt, d.txt)"))),
                ('Codex answered without parts.', dict(cause='no_plan', said='I would leave it.'))):
            with self.subTest(text):
                asked = self.ask(p)
                self.assertEqual(asked.returncode, 0, asked.stderr)
                told = self.ended(p)
                self.assertEqual((told['outcome'], told['text']), ('failed', text), self.log)
                self.assertEqual({key: told['failure'].get(key) for key in known}, known)
        self.assertEqual((self.status(p, 'd'), self.node(p, 'd')['decision']), ('FAIL', 'atomic'))
        self.assertEqual(list(p.glob('resume-*')), [])

    def test_what_cannot_be_split_is_refused_before_anybody_is_asked(self):
        p = self.failed({})
        (p / 'tasks/c/status').write_text('NEEDS_INPUT\n')
        before = self.calls()
        for args, code, said in (
                (('split', p, 'd', '--approved', '--reason', ' '), 2, 'needs --reason TEXT'),
                (('split', p, 'd', '--reason', 'x'), 2, '--approved'),
                (('split', p, '--reason', 'x', '--approved'), 2, 'needs a TASK'),
                (('split', p, 'd', '--stop'), 2, '--stop takes no task'),
                (('split', p, 'nobody', '--reason', 'x', '--approved'), 3, "no task 'nobody'"),
                (('split', p, 'd/../d', '--reason', 'x', '--approved'), 3, 'no task'),
                (('split', p, 'c', '--reason', 'x', '--approved'), 3, 'waits for an answer'),
                (('split', p, 'd', '--reason', 'x', '--approved'), 3, 'names no planner')):
            with self.subTest(said):
                refused = self.command('forge-run.py', *args)
                self.assertEqual(refused.returncode, code, refused.stderr)
                self.assertIn(said, refused.stderr)
        forge_decompose.ask(p, 'd', 'opus', os.getpid())        # a run with --auto-split, say
        refused = self.ask(p, 'd', '--planner', 'sol')
        self.assertIn('(opus) is asked about d already', refused.stderr)
        self.assertEqual((refused.returncode, json.loads(refused.stdout)['split']), (3, None))
        (p / 'tasks/d' / forge_decompose.ASKED).unlink()
        limits = json.loads((p / 'decomposition.json').read_text())
        (p / 'decomposition.json').write_text(json.dumps(dict(limits, limits=dict(limits['limits'], nodes=1))))
        refused = self.ask(p, 'd', '--planner', 'sol')
        self.assertEqual((refused.returncode, 'the limit is 1' in refused.stderr), (3, True), refused.stderr)
        self.assertEqual(self.calls(), before)
        self.assertFalse((p / forge_split.FILE).exists())

    def test_a_run_at_work_goes_on_meanwhile_and_does_not_end_before_the_planner_answered(self):
        p, run = self.at_work({'d.qa.2': says(*DONE_ALONE, sleep=3)})
        self.assertEqual(self.ask(p).returncode, 0)
        refused = self.ask(p)
        self.assertEqual(refused.returncode, 3)
        self.assertIn('at work on d: one task of a run is split at a time', refused.stderr)
        self.let_go()                   # b ends long before the planner does, and the run has nothing else to do
        told = self.ended(p)
        self.assertEqual(told['outcome'], 'split', self.log)
        said, _ = run.communicate(timeout=WAIT_S)
        self.assertEqual(run.returncode, 0, said)
        self.assertEqual([self.status(p, task) for task in 'db'], ['MERGED', 'MERGED'])
        self.assertEqual(list(p.glob('resume-*')), [])          # it never stopped

    def test_stop_now_ends_the_planner_too(self):
        p = self.failed({'d.qa.2': says(*HALVES, sleep=60)}, '--planner', 'sol')
        self.assertEqual(self.ask(p).returncode, 0)
        gentle = self.command('forge-control.py', 'stop', p)
        self.assertEqual(gentle.returncode, 3)
        self.assertIn('only the planner that is asked to split d (pid ', gentle.stderr)
        stopped = self.command('forge-control.py', 'stop', p, '--now', '--json')
        self.assertEqual((stopped.returncode, json.loads(stopped.stdout)), (0, dict(ok=True, stopped='split')), stopped.stderr)
        self.assertEqual(forge_split.read(p)['state'], 'stopped')
        self.assertIsNone(forge_decompose.asked_of(p, 'd'))
        self.assertEqual(self.status(p, 'd'), 'FAIL')
        self.assertEqual(list(p.glob('resume-*')), [])
        [last] = (p / 'control.log').read_text().splitlines()[-1:]
        self.assertEqual((json.loads(last)['action'], json.loads(last)['stopped']), ('stop', 'split'))

    def test_the_planner_alone_can_be_stopped_and_stop_now_ends_it_with_a_run_at_work(self):
        p, run = self.at_work({f'd.qa.{n}': says(*DONE_ALONE, sleep=60) for n in (2, 3)})
        self.assertEqual(self.ask(p).returncode, 0)
        stopped = self.command('forge-run.py', 'split', p, '--stop')
        self.assertEqual((stopped.returncode, json.loads(stopped.stdout)['split']['state']), (0, 'stopped'), stopped.stderr)
        self.assertEqual((forge_split.live(p), self.status(p, 'b')), (True, 'RUNNING'))
        again = self.command('forge-run.py', 'split', p, '--stop')
        self.assertEqual((again.returncode, 'no planner is asked' in again.stderr), (3, True), again.stderr)
        self.assertEqual(self.ask(p).returncode, 0)
        self.assertEqual(self.command('forge-control.py', 'stop', p, '--now').returncode, 0)
        self.assertEqual(forge_split.read(p)['state'], 'stopped')
        run.communicate(timeout=WAIT_S)
        self.assertEqual(self.status(p, 'b'), 'INTERRUPTED')

    def test_a_run_told_to_stop_keeps_the_parts_for_when_it_goes_on(self):
        p, run = self.at_work({'d.qa.2': says(*DONE_ALONE)})
        self.assertEqual(self.command('forge-control.py', 'stop', p).returncode, 0)
        self.assertEqual(self.ask(p).returncode, 0)
        self.until(lambda: (forge_split.read(p) or {}).get('waits') == 'run', 'the parts to wait for the run')
        with open(p / 'control.log', 'a') as log:       # told once more, after the planner was asked
            log.write(json.dumps(dict(action='stop', at=time.time())) + '\n')
        self.let_go()
        told = self.ended(p)
        self.assertEqual((told['outcome'], told.get('waits')), ('split', None), self.log)
        run.communicate(timeout=WAIT_S)
        self.assertTrue(forge_decompose.is_open(p, 'd'))
        self.assertEqual(list(p.glob('resume-*')), [])          # somebody stopped it: they say when it goes on

    def test_a_part_is_split_by_its_path(self):
        p = self.planned('--planner', 'sol', second=False)
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'},
                       **{f'a.dwarf.{n}': {'content': f'try {n}'} for n in range(1, 9)},
                       'a.qa.2': says(child('x', files=['a.txt']), child('y', ['x'], files=['a.txt']))})
        forge_decompose.split(p, 'd', dict(reason='', tasks=[child('a'), child('b')]))
        self.forge('run', p)
        sub = p / 'tasks/d/sub'
        self.assertEqual([self.status(sub, part) for part in 'ab'], ['FAIL', 'MERGED'])
        self.assertEqual(self.ask(p, 'd/a').returncode, 0)
        told = self.ended(p)
        self.assertEqual((told['task'], told['outcome'], told['parts']), ('d/a', 'split', 2), self.log)
        self.assertEqual(self.went_on(p), 0)
        self.assertEqual((self.status(sub, 'a'), self.status(p, 'd')), ('MERGED', 'MERGED'))


if __name__ == '__main__':
    unittest.main()
