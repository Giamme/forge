"""The retry of a CONFLICT task (#271): a task that passed review and only failed to merge is re-based on the
integration branch instead of being implemented and reviewed again. A clean re-base merges with no model; a
conflicted one sends the implementer to resolve it and the reviewer reviews only the resolution. On a live run
`forge control retry` applies it, and the re-merge waits while a running task works on a conflicted file.

Uses the fake agent CLI of test_forge.py, driven through SCENARIO, as test_plan_ops.py does."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'scripts/forge-control.py'


class ConflictRetryTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def plan_of(self, rows, prompts=None):
        """rows: (id, deps, files). The fake edits the file named by TASK_<x> in the prompt; `prompts`
        overrides that marker for a task id, so two tasks can edit one file."""
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text(''.join(f'{i}\t{d}\tlow\t{f}\tsol\topus\t{i.upper()}\n' for i, d, f in rows))
        for i, _d, _f in rows:
            t = p / 'tasks' / i; t.mkdir(parents=True)
            (t / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL ' + (prompts or {}).get(i, 'TASK_' + i))
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def forge(self, *args):
        r = self.run_script('forge-parallel.sh', *args)
        for broken in ('syntax error', 'unbound variable', 'command not found', 'Traceback'):
            self.assertNotIn(broken, r.stdout)
        return r

    def status(self, plan, task):
        if (plan / 'tasks' / task / 'merged').exists():
            return 'MERGED'
        return (plan / 'tasks' / task / 'status').read_text().strip()

    def integration(self, plan, name):
        return (Path((plan / 'wt_root').read_text().strip()) / '_integration' / name).read_text()

    def conflicted_pair(self, *extra):
        """Two tasks write a.txt from one base (e's undeclared): whichever merges second is CONFLICT."""
        p = self.plan_of([('a', '-', 'a.txt'), ('e', '-', 'z.txt')], prompts={'e': 'TASK_a'})
        self.scenario({'a.dwarf.1': {'content': 'one'}, 'a.dwarf.2': {'content': 'two'},
                       'a.dwarf.3': {'content': 'one and two'}})
        r = self.forge('run', p, '--max-parallel', 2, *extra)
        self.assertEqual(r.returncode, 5, r.stdout)
        conflicted = next(t for t in 'ae' if self.status(p, t) == 'CONFLICT')
        return p, conflicted, r

    def test_a_conflict_is_resolved_by_the_implementer_and_only_the_resolution_is_reviewed(self):
        p, task, run = self.conflicted_pair()
        tdir = p / 'tasks' / task
        self.assertIn('passed review, conflicted on merge', run.stdout)
        self.assertIn(f'forge control retry {p} {task}', run.stdout)
        self.assertEqual((tdir / 'conflict.files').read_text().split(), ['a.txt'])
        attempt, calls = (tdir / 'attempt').read_text(), self.calls()
        rows = (tdir / 'attempts.tsv').read_text()

        r = self.forge('retry', p, task)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.status(p, task), 'MERGED')
        self.assertEqual(self.calls(), calls + ['dwarf', 'qa'])          # one resolve, one review of it
        self.assertEqual(self.integration(p, 'a.txt'), 'one and two\n')
        self.assertEqual((tdir / 'attempt').read_text(), attempt)       # no attempt spent
        self.assertEqual((tdir / 'attempts.tsv').read_text(), rows)
        rd = tdir / 'remerge.d'
        resolve = (rd / 'dwarf.input').read_text()
        self.assertIn('make both hold', resolve)
        self.assertIn('  - a.txt', resolve)
        review = (rd / 'qa.input').read_text()
        self.assertIn('review of a merge resolution, not of the whole task', review)
        self.assertIn('## The resolution', review)
        self.assertIn('+one and two', (rd / 'resolution.diff').read_text())
        # The task's base is now the integration head it was merged with: its diff is its change over it.
        merged = (tdir / 'reviewed.commit').read_text().strip()
        self.assertEqual(self.git('rev-parse', merged + '^2').decode().strip(), (tdir / 'base_ref').read_text().strip())
        self.assertIn('+one and two', (tdir / 'committed.diff').read_text())

    def test_a_clean_rebase_merges_with_no_model_dispatched(self):
        # b failed its review; marked CONFLICT by hand, its re-base onto the branch where a merged is clean.
        p = self.plan_of([('a', '-', 'a.txt'), ('b', '-', 'b.txt')])
        self.scenario({'b.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] b.txt:1 — wrong (x)'}})
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual((self.status(p, 'a'), self.status(p, 'b')), ('MERGED', 'FAIL'))
        # What a CONFLICT leaves: the last attempt passed review, the merge conflicted.
        (p / 'tasks/b/status').write_text('CONFLICT\n')
        (p / 'tasks/b/conflict.files').write_text('b.txt\n')
        rows = (p / 'tasks/b/attempts.tsv').read_text().splitlines()
        last = rows[-1].split('\t'); self.assertEqual(last[2], 'FAIL'); last[2] = 'PASS'
        (p / 'tasks/b/attempts.tsv').write_text('\n'.join(rows[:-1] + ['\t'.join(last)]) + '\n')
        calls = self.calls()
        r = self.forge('retry', p, 'b')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('re-based cleanly on the integration branch — no model dispatched', r.stdout)
        self.assertEqual(self.status(p, 'b'), 'MERGED')
        self.assertEqual(self.calls(), calls)                         # no dispatch at all
        self.assertEqual(self.integration(p, 'b.txt'), 'implemented\n')
        self.assertEqual(self.integration(p, 'a.txt'), 'implemented\n')

    def test_a_resolve_that_leaves_markers_keeps_the_task_conflict_at_its_reviewed_commit(self):
        p, task, _ = self.conflicted_pair()
        tdir = p / 'tasks' / task
        reviewed = (tdir / 'reviewed.commit').read_text().strip()
        self.scenario({'a.dwarf.3': {'no_edit': True}})
        r = self.forge('retry', p, task)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertIn('the resolve left conflict markers in a.txt; it stays CONFLICT', r.stdout)
        self.assertEqual(self.status(p, task), 'CONFLICT')
        wt = Path((p / 'wt_root').read_text().strip()) / task
        self.assertEqual(subprocess.check_output(['git', '-C', str(wt), 'rev-parse', 'HEAD'], env=self.env).decode().strip(),
                         reviewed)
        self.assertEqual(subprocess.check_output(['git', '-C', str(wt), 'status', '--porcelain'], env=self.env).decode(), '')

    def test_a_rejected_resolution_is_a_fail_whose_retry_carries_the_findings(self):
        p, task, _ = self.conflicted_pair()
        self.scenario({'a.dwarf.3': {'content': 'one and two'},
                       'a.qa.3': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — dropped one side (x)'}})
        r = self.forge('retry', p, task)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.status(p, task), 'FAIL')
        self.assertIn('dropped one side', (p / 'tasks' / task / 'qa.last').read_text())

    def test_drift_onto_a_file_another_task_declares_is_named_at_review_time(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('e', 'a', 'z.txt')], prompts={'e': 'TASK_a'})
        self.scenario({'a.dwarf.2': {'content': 'two'}})
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('e: another task of this run declares some of them, so its merge may conflict: a.txt: declared by a',
                      (p / 'tasks/e/task.out').read_text())
        self.assertIn('  - a.txt: declared by a', (p / 'tasks/e/qa.input').read_text())


class LiveConflictRetryTests(unittest.TestCase):
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls
    plan_of = ConflictRetryTests.plan_of
    status = ConflictRetryTests.status
    integration = ConflictRetryTests.integration

    def setUp(self):
        fixtures.ForgeTests.setUp(self)

    def test_control_retry_of_a_conflict_on_a_live_run_resolves_and_merges(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('e', '-', 'z.txt'), ('b', '-', 'b.txt')], prompts={'e': 'TASK_a'})
        self.scenario({'a.dwarf.1': {'content': 'one'}, 'a.dwarf.2': {'content': 'two'},
                       'a.dwarf.3': {'content': 'one and two'}, 'b.dwarf.1': {'sleep': 10}})
        out = {}
        runner = threading.Thread(target=lambda: out.update(
            r=self.run_script('forge-parallel.sh', 'run', p, '--max-parallel', 3)))
        runner.start()
        deadline = time.monotonic() + 60
        task = None
        while time.monotonic() < deadline and task is None:
            for t in 'ae':
                f = p / 'tasks' / t / 'status'
                if f.exists() and f.read_text().strip() == 'CONFLICT':
                    task = t
            time.sleep(0.05)
        self.assertIsNotNone(task, 'no task went CONFLICT')
        time.sleep(0.3)
        result = subprocess.run([sys.executable, str(CONTROL), 'retry', str(p), task],
                                capture_output=True, text=True, env=self.env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        runner.join(180)
        self.assertEqual(out['r'].returncode, 0, out['r'].stdout)
        self.assertIn(f'forge: needs you: {task} CONFLICT (passed review; merging onto the integration branch '
                      'conflicted in a.txt', out['r'].stdout)
        self.assertIn(f'forge: control: retry {task} applied', out['r'].stdout)
        self.assertEqual([self.status(p, t) for t in 'aeb'], ['MERGED'] * 3)
        self.assertEqual(self.integration(p, 'a.txt'), 'one and two\n')
        self.assertIn('review of a merge resolution', (p / 'tasks' / task / 'remerge.d/qa.input').read_text())


WORKER = r'''#!/bin/bash
cmd="$1"; plan="$2"; name="$3"; t="$plan/tasks/$name"
waitfor() { for _ in $(seq 1 1500); do [ -e "$1" ] && return 0; sleep 0.02; done; return 1; }
case "$cmd" in
  _task)
    echo "$name start" >> "$plan/events.log"
    [ -f "$plan/hooks/$name" ] && . "$plan/hooks/$name"
    rm -f "$t/remerge"
    echo PASS > "$t/status"
    echo "$name end" >> "$plan/events.log"
    ;;
  _merge)
    [ "$(cat "$t/status" 2>/dev/null)" = PASS ] && touch "$t/merged"
    ;;
  _prepare_retry)
    echo "$name prepared" >> "$plan/events.log"
    [ "$(cat "$t/status")" = CONFLICT ] && touch "$t/remerge"
    rm -f "$t/status"
    ;;
esac
'''


class RemergeWaitTests(unittest.TestCase):
    """The scheduler's side, with a worker standing in for forge-parallel.sh as test_control_requests does."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve(); self.plan = self.root / 'plan'
        (self.plan / 'hooks').mkdir(parents=True)
        (self.plan / 'wt_root').write_text(str(self.root))
        self.worker = self.root / 'worker.sh'; self.worker.write_text(WORKER)
        self.env = dict(os.environ, FORGE_DATASET='off')
        rows = ['x\t-\tlow\tx.txt\tsol\topus\tX', 'o\t-\tlow\tshared.txt\tsol\topus\tO']
        (self.plan / 'tasks.tsv').write_text('\n'.join(rows) + '\n')
        for name in ('x', 'o'):
            root = self.plan / 'tasks' / name; root.mkdir(parents=True)
            (root / 'base_ref').write_text('base\n')
            (root / 'prompt.md').write_text('Do ' + name + '.\n')
        (self.plan / 'tasks/x/status').write_text('CONFLICT\n')
        (self.plan / 'tasks/x/conflict.files').write_text('shared.txt\n')

    def events(self):
        f = self.plan / 'events.log'
        return f.read_text().splitlines() if f.exists() else []

    def test_the_retry_is_applied_and_waits_for_the_task_on_a_conflicted_file(self):
        (self.plan / 'hooks/o').write_text('waitfor "$plan/release"\n')
        command = [sys.executable, str(ROOT / 'scripts/forge-schedule.py'), str(self.worker), str(self.plan), '3']
        proc = subprocess.Popen(command, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(lambda: proc.poll() is None and proc.kill())
        end = time.monotonic() + 20
        while time.monotonic() < end and 'o start' not in self.events():
            time.sleep(0.02)
        result = subprocess.run([sys.executable, str(CONTROL), 'retry', str(self.plan), 'x', '--json'],
                                capture_output=True, text=True, env=self.env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        end = time.monotonic() + 20
        while time.monotonic() < end and 'x prepared' not in self.events():
            time.sleep(0.02)
        time.sleep(0.5)
        self.assertNotIn('x start', self.events())                     # held while o works on shared.txt
        (self.plan / 'release').write_text('')
        _, err = proc.communicate(timeout=60)
        self.assertEqual(proc.returncode, 0, err)
        events = self.events()
        self.assertLess(events.index('o end'), events.index('x start'))
        self.assertIn('forge: x waits for o, which works on a file it conflicted on, before its re-merge', err)
        outcome = [json.loads(line) for line in (self.plan / 'control.log').read_text().splitlines()
                   if json.loads(line).get('actor') == 'scheduler']
        self.assertEqual([(e['task'], e['outcome']) for e in outcome], [('x', 'applied')])
        self.assertTrue((self.plan / 'tasks/x/merged').exists())


if __name__ == '__main__':
    unittest.main()
