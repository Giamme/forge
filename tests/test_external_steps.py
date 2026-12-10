"""External steps: a plan holds steps forge does not run, such as spikes, sign-offs and look checks (#227).

A tasks.tsv row whose dwarf cell is `external` is never dispatched and never reviewed. Once its deps have
merged it waits on its owner (status EXTERNAL), its dependents wait for it, and `forge control done <plan>
<id> --evidence ...` marks it MERGED with that evidence. Cases drive forge-parallel.sh with the fake agent
CLI from test_forge.py; the fake CLI's calls show which tasks dispatched a model.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
from pathlib import Path
import subprocess
import sys
import time
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'scripts' / 'forge-control.py'
GATE_PROMPT = ('Check the rendered chat lane against the design board.\n\n'
               'owner: user\ndone when: the lane matches board 3 at 375 and 1280 px\n')


class ExternalCase(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def make_plan(self, rows, prompts=None, name='plan', plan_ok=True, *flags):
        """rows: (id, deps, dwarf, files); a model row's prompt names TASK_<id>, an external row gets GATE_PROMPT."""
        p = self.root / name
        p.mkdir()
        lines = []
        for task, deps, dwarf, files in rows:
            lines.append('\t'.join([task, deps, 'low', files, dwarf, '-' if dwarf == 'external' else 'opus',
                                    task.upper()]))
            (p / 'tasks' / task).mkdir(parents=True)
            text = (prompts or {}).get(task) or (GATE_PROMPT if dwarf == 'external'
                                                 else 'Implement change. REQUIREMENT_SENTINEL TASK_' + task)
            (p / 'tasks' / task / 'prompt.md').write_text(text)
        (p / 'tasks.tsv').write_text('\n'.join(lines) + '\n')
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *flags)
        if plan_ok:
            self.assertEqual(r.returncode, 0, r.stdout)
        return p, r

    def three(self):
        """a (a model task) -> gate (external) -> b (a model task)."""
        return self.make_plan([('a', '-', 'sol', 'a.txt'), ('gate', 'a', 'external', '-'), ('b', 'gate', 'sol', 'b.txt')])[0]

    def status(self, p, task):
        root = p / 'tasks' / task
        if (root / 'merged').exists():
            return 'MERGED'
        return (root / 'status').read_text().strip() if (root / 'status').exists() else 'PENDING'

    def results(self, p):
        return {line.split('\t')[0]: line.split('\t')[1:] for line in (p / 'results.tsv').read_text().splitlines()}

    def done(self, p, task, *args):
        return subprocess.run([sys.executable, str(CONTROL), 'done', str(p), task, *args], env=self.env,
                              cwd=self.repo, text=True, capture_output=True)


class PlanTests(ExternalCase):
    def test_the_row_keeps_external_and_no_reviewer_and_the_table_names_its_owner(self):
        p, r = self.make_plan([('a', '-', 'sol', 'a.txt'), ('gate', 'a', 'external', '-')])
        row = next(line.split('\t') for line in (p / 'tasks.tsv').read_text().splitlines() if line.startswith('gate\t'))
        self.assertEqual(row[4:6], ['external', '-'])
        self.assertIn('external steps: 1', r.stdout)
        self.assertIn('gate  owner user: the lane matches board 3 at 375 and 1280 px', r.stdout)
        # one model task: one implementer and one review; the external step adds neither
        self.assertIn('tasks: 2', r.stdout)
        self.assertIn('estimated dispatches: 2 (1 dwarf + 1 qa', r.stdout)

    def test_a_step_without_owner_or_done_when_is_refused_before_anything_is_resolved(self):
        p, r = self.make_plan([('a', '-', '-', 'a.txt'), ('gate', 'a', 'external', '-')],
                              prompts={'gate': 'Look at it.\nowner: someone\n'}, plan_ok=False)
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn("needs an 'owner: user' or 'owner: agent' line (it says 'someone')", r.stdout)
        self.assertIn("needs a 'done when: ...' line", r.stdout)
        self.assertIn('a\t-\tlow\ta.txt\t-\topus', (p / 'tasks.tsv').read_text())   # nothing resolved

    def test_a_pool_cannot_name_external(self):
        p, r = self.make_plan([('a', '-', '-', 'a.txt')], None, 'plan', False, '--dwarf', 'external')
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn("names 'external', which is reserved", r.stdout)


class RunTests(ExternalCase):
    def test_the_step_holds_its_dependents_until_it_is_marked_done(self):
        p = self.three()
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        # a ran (one implementer, one review); the step dispatched nothing, and b waits for it
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        self.assertEqual((self.status(p, 'a'), self.status(p, 'gate'), self.status(p, 'b')), ('MERGED', 'EXTERNAL', 'PENDING'))
        self.assertIn('forge: needs you: gate EXTERNAL (owner user: the lane matches board 3', r.stdout)
        self.assertIn('waiting on a person', r.stdout)
        self.assertIn('forge control done %s gate --evidence' % p, r.stdout)
        self.assertNotIn('retry a failed task', r.stdout)
        self.assertFalse((p / 'tasks/gate/attempts.tsv').exists())
        self.assertEqual(self.results(p)['gate'], ['EXTERNAL', 'external'])
        self.assertTrue((p / 'tasks/gate/external.since').exists())

        # forge handoff and forge runs say what the run waits for: the step, its owner, since when.
        h = subprocess.run([sys.executable, str(ROOT / 'scripts/forge-handoff.py'), 'show', str(p), '--json'],
                           env=self.env, cwd=self.repo, text=True, capture_output=True)
        self.assertEqual(h.returncode, 0, h.stderr)
        report = json.loads(h.stdout)
        (need,) = report['needs_you']
        self.assertEqual((need['task'], need['kind'], need['owner'], need['done_when']),
                         ('gate', 'EXTERNAL', 'user', 'the lane matches board 3 at 375 and 1280 px'))
        self.assertIsInstance(need['since'], float)
        self.assertIn('forge control done %s gate --evidence' % p, ' '.join(step['command'] for step in report['next']))
        h = subprocess.run([sys.executable, str(ROOT / 'scripts/forge-handoff.py'), 'show', str(p)],
                           env=self.env, cwd=self.repo, text=True, capture_output=True)
        self.assertIn('gate: EXTERNAL, waiting on user since ', h.stdout)
        runs = subprocess.run([sys.executable, str(ROOT / 'scripts/forge-runs.py'), '--repo', str(self.repo)],
                              env=self.env, cwd=self.repo, text=True, capture_output=True)
        self.assertEqual(runs.returncode, 0, runs.stderr)
        self.assertIn('waiting on user: gate (', runs.stdout)

        # A second run while it still waits: nothing is dispatched, b stays PENDING, the wait is said again.
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        self.assertEqual(self.status(p, 'b'), 'PENDING')
        self.assertIn('forge: needs you: gate EXTERNAL', r.stdout)

        d = self.done(p, 'gate', '--evidence', 'https://example.test/look-check/3 matches', '--by', 'ayo')
        self.assertEqual(d.returncode, 0, d.stderr)
        self.assertIn('external step gate is done', d.stdout)
        record = json.loads((p / 'tasks/gate/external.json').read_text())
        self.assertEqual((record['evidence'], record['by'], record['owner']),
                         ('https://example.test/look-check/3 matches', 'ayo', 'user'))
        log = [json.loads(line) for line in (p / 'control.log').read_text().splitlines()]
        self.assertEqual((log[-1]['action'], log[-1]['task'], log[-1]['previous']), ('done', 'gate', 'EXTERNAL'))

        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])
        self.assertEqual(self.status(p, 'b'), 'MERGED')
        self.assertEqual(self.results(p)['gate'], ['MERGED', 'external: https://example.test/look-check/3 matches'])

    def test_a_step_marked_done_while_the_run_is_live_releases_its_dependents_in_that_run(self):
        # c keeps the run alive; the gate has no deps, so it waits from the start.
        p = self.make_plan([('c', '-', 'sol', 'c.txt'), ('gate', '-', 'external', '-'), ('b', 'gate', 'sol', 'b.txt')])[0]
        self.scenario({'c.dwarf.1': {'sleep': 4}})
        run = subprocess.Popen(['bash', str(ROOT / 'scripts/forge-parallel.sh'), 'run', str(p)], cwd=self.repo,
                               env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        try:
            deadline = time.time() + 60
            while self.status(p, 'gate') != 'EXTERNAL' and time.time() < deadline:
                time.sleep(0.1)
            self.assertEqual(self.status(p, 'gate'), 'EXTERNAL')
            d = self.done(p, 'gate', '--evidence', 'signed off in the design review')
            self.assertEqual(d.returncode, 0, d.stderr)
            out, _ = run.communicate(timeout=120)
        finally:
            if run.poll() is None:
                run.kill()
                run.communicate()
        self.assertEqual(run.returncode, 0, out)
        self.assertEqual(self.status(p, 'b'), 'MERGED')
        self.assertEqual(sorted(self.calls()), ['dwarf', 'dwarf', 'qa', 'qa'])

    def test_dependents_of_a_step_whose_own_deps_failed_are_blocked(self):
        p = self.three()
        self.env['FAIL_A'] = '1'
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual((self.status(p, 'gate'), self.status(p, 'b')), ('BLOCKED', 'BLOCKED'))
        self.assertNotIn('needs you: gate', r.stdout)

    def test_retry_of_an_external_step_is_refused(self):
        p = self.three()
        r = self.run_script('forge-parallel.sh', 'retry', p, 'gate')
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn("'gate' is an external step: forge never runs it", r.stdout)
        self.assertEqual(self.calls(), [])


class DoneTests(ExternalCase):
    def test_done_is_refused_before_the_steps_own_deps_merge(self):
        p = self.three()
        d = self.done(p, 'gate', '--evidence', 'too early')
        self.assertEqual(d.returncode, 3, d.stderr)
        self.assertIn('comes after a (PENDING)', d.stderr)
        self.assertFalse((p / 'tasks/gate/merged').exists())

    def test_done_is_refused_for_a_task_forge_runs_and_for_a_step_already_done(self):
        p = self.make_plan([('gate', '-', 'external', '-'), ('b', 'gate', 'sol', 'b.txt')])[0]
        d = self.done(p, 'b', '--evidence', 'x')
        self.assertEqual(d.returncode, 3, d.stderr)
        self.assertIn('is not an external step', d.stderr)
        self.assertEqual(self.done(p, 'gate', '--evidence', '').returncode, 2)
        # forge-parallel.sh done is the same command
        r = self.run_script('forge-parallel.sh', 'done', p, 'gate', '--evidence', 'spike note: notes/spike.md, go')
        self.assertEqual(r.returncode, 0, r.stdout)
        d = self.done(p, 'gate', '--evidence', 'again')
        self.assertEqual(d.returncode, 3, d.stderr)
        self.assertIn('already done (spike note: notes/spike.md, go)', d.stderr)


class ChainTests(ExternalCase):
    def test_a_plan_after_an_open_sign_off_is_refused_and_names_the_step_and_its_owner(self):
        first = self.make_plan([('a', '-', 'sol', 'a.txt'), ('signoff', 'a', 'external', '-')],
                               prompts={'signoff': 'owner: user\ndone when: you accept the spike result\n'})[0]
        self.assertEqual(self.run_script('forge-parallel.sh', 'run', first).returncode, 5)
        second = self.root / 'second'
        second.mkdir()
        (second / 'tasks' / 'b').mkdir(parents=True)
        (second / 'tasks' / 'b' / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_b')
        (second / 'tasks.tsv').write_text('b\t-\tlow\tb.txt\tsol\topus\tB\n')
        r = self.run_script('forge-parallel.sh', 'plan', second, '--repo', self.repo, '--no-memory', '--after', first)
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn('signoff (EXTERNAL, an external step: owner user, done when you accept the spike result', r.stdout)
        self.assertEqual(self.done(first, 'signoff', '--evidence', 'accepted').returncode, 0)
        r = self.run_script('forge-parallel.sh', 'plan', second, '--repo', self.repo, '--no-memory', '--after', first)
        self.assertEqual(r.returncode, 0, r.stdout)


if __name__ == '__main__':
    unittest.main()
