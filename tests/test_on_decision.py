"""What a decision stop does when nobody is there to decide: run --on-decision (#263).

An unattended `auto --approved` that stopped for a decision shipped nothing: on the E3 SusVibes run,
forge one-task's pandas-ai and superset stopped on `split` after two FAILs on the top tier, and the
superset attempt it threw away passed both test suites. `--on-decision` says what happens instead:
`stop` (wait, as before), `split` (the planner splits the task, as --auto-split does), `accept` (the
last reviewed attempt is merged with its reviewer's findings as known issues), or `split,accept`. It
also covers a FAIL with no retry left. It is kept for the plan, a profile can set it
(policy.on_decision), sub-plans inherit it, and `auto --approved` defaults to `split,accept`.

Drives forge-parallel.sh with the fake agent CLI from test_forge.py, through the split fixture of
test_decompose_run.py (task d owns a.txt, b.txt and d.txt; c depends on d).
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import sys
import unittest
from pathlib import Path

import test_decompose_run as split_fixtures
from test_decompose_run import SAME, block, child

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_decompose  # noqa: E402
from forge_decide import profiles  # noqa: E402


class PolicyCase(split_fixtures.SplitCase):
    def text(self, p, task, name):
        f = p / 'tasks' / task / name
        return f.read_text() if f.exists() else ''

    def task_out(self, p, task):
        return self.text(p, task, 'task.out')

    def with_tests(self, dwarfs, run_flags):
        """The repository has a per-file test command (.forge/verify-subset), as for --pre-review-tests."""
        (self.repo / '.forge').mkdir(exist_ok=True)
        (self.repo / '.forge/verify-subset').write_text('for f in {files}; do python3 "$f" || exit 1; done\n')
        return self.stopped(more=dwarfs, run_flags=run_flags)


class AcceptTests(PolicyCase):
    def test_a_decision_stop_is_accepted_merged_and_reported_apart(self):
        p, r = self.stopped(run_flags=('--on-decision', 'accept'))
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertEqual(self.status(p, 'c'), 'MERGED')                # its dependent ran after it
        self.assertEqual(self.calls().count('qa'), 4)                  # d's three reviews and c's: no planner
        known = self.text(p, 'd', 'known_issues.md')
        self.assertIn("Accepted by forge's unattended policy (--on-decision accept), not by a person", known)
        self.assertIn(SAME, known)
        by = self.text(p, 'd', 'accepted.by').splitlines()
        self.assertIn('by=forge', by)
        self.assertIn('policy=on-decision', by)
        self.assertFalse((p / 'tasks/d/decision.md').exists())
        self.assertIn('accepted by --on-decision accept', r.stdout)
        self.assertNotIn('known issues accepted (findings below the QA threshold', r.stdout)
        self.assertEqual(self.text(p, 'd', '../../on_decision').strip(), 'accept')

    def test_stop_and_a_plan_without_a_policy_still_wait_for_you(self):
        for flags in ((), ('--on-decision', 'stop')):
            with self.subTest(flags=flags):
                for path in self.root.glob('plan*'):
                    import shutil
                    shutil.rmtree(path)
                for path in self.root.glob('scenario.json*'):
                    path.unlink()
                p, r = self.stopped(run_flags=flags)
                self.assertEqual(r.returncode, 5, r.stdout)
                self.assertEqual(self.status(p, 'd'), 'NEEDS_DECISION')
                self.assertFalse((p / 'tasks/d/accepted.by').exists())

    def test_split_then_accept_with_no_planner_to_ask_accepts(self):
        p, r = self.stopped(run_flags=('--on-decision', 'split,accept'))
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertIn('no planner to split it', self.task_out(p, 'd'))
        self.assertIn('by=forge', self.text(p, 'd', 'accepted.by'))

    def test_a_fail_with_no_retry_left_is_accepted_by_the_scheduler(self):
        p = self.planned('--dwarf-low', 'sol')
        self.scenario({'d.qa.*': {'verdict': 'FAIL', 'findings': SAME}, 'd.dwarf.2': {'content': 'try 2'}})
        r = self.forge('run', p, '--retry-failed', 1, '--on-decision', 'accept')
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertIn('failed review with no automatic retry left', self.text(p, 'd', 'known_issues.md'))
        self.assertIn('accepted by --on-decision accept', r.stdout)

    def test_work_whose_retries_changed_nothing_is_accepted_with_the_review_it_has(self):
        # The last retry leaves no verdict of its own (`The retry changed nothing`): the review it answered counts.
        p = self.planned('--dwarf-low', 'sol')
        self.scenario({'d.qa.*': {'verdict': 'FAIL', 'findings': SAME}, 'd.dwarf.2': {'no_edit': True}, 'd.dwarf.3': {'no_edit': True}})
        r = self.forge('run', p, '--retry-failed', 5, '--on-decision', 'accept')
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertEqual(self.text(p, 'd', 'attempt').strip(), '3')
        known = self.text(p, 'd', 'known_issues.md')
        self.assertIn('Earlier review of the same work', known)
        self.assertIn(SAME, known)

    def test_work_changed_since_its_review_is_not_accepted(self):
        p, r = self.stopped()
        self.assertEqual(self.status(p, 'd'), 'NEEDS_DECISION')
        (p / 'on_decision').write_text('accept\n')
        wt = Path((p / 'wt_root').read_text().strip()) / 'd'
        (wt / 'd.txt').write_text('edited after the review\n')
        r = self.forge('_policy_accept', p, 'd')
        self.assertNotEqual(r.returncode, 0, r.stdout)
        self.assertIn('changed since its last review', r.stdout)
        self.assertEqual(self.status(p, 'd'), 'NEEDS_DECISION')
        self.assertFalse((p / 'tasks/d/accepted.by').exists())

    def test_an_attempt_that_breaks_the_tests_it_affects_is_not_accepted(self):
        # balqa's pandas-ai: the last attempt broke an existing test, and an unattended accept would
        # have shipped it. With .forge/verify-subset, forge runs the tests the attempt affects first.
        broken = {'d.dwarf.%d' % n: {'content': 'try %d' % n, 'files': {'tests/test_d.py': "raise SystemExit('d is broken')\n"}}
                  for n in range(1, 9)}
        p, r = self.with_tests(broken, ('--on-decision', 'accept'))
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.status(p, 'd'), 'NEEDS_DECISION')           # waits for a person, as before
        self.assertEqual(self.status(p, 'c'), 'BLOCKED')           # its dependent still waits on it
        self.assertFalse((p / 'tasks/d/accepted.by').exists())
        self.assertIn('the tests this attempt affects fail on it and pass on its base', r.stdout + self.task_out(p, 'd'))
        report = self.text(p, 'd', 'accept.tests.md')
        self.assertIn('so forge did not accept it', report)
        self.assertIn('tests/test_d.py', report)
        self.assertIn('d is broken', report)
        self.assertIn('## Not accepted unattended', self.text(p, 'd', 'decision.md'))
        self.assertEqual(self.text(p, 'd', 'decision.md').splitlines()[0], 'reasons: split')

    def test_an_attempt_whose_affected_tests_pass_is_accepted(self):
        green = {'d.dwarf.%d' % n: {'content': 'try %d' % n, 'files': {'tests/test_d.py': 'pass\n'}} for n in range(1, 9)}
        p, r = self.with_tests(green, ('--on-decision', 'accept'))
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertIn('by=forge', self.text(p, 'd', 'accepted.by'))
        import json
        self.assertEqual(json.loads(self.text(p, 'd', 'accept.tests.json'))['status'], 'passed')
        self.assertFalse((p / 'tasks/d/accept.tests.md').exists())

    def test_a_bad_value_is_refused_before_anything_runs(self):
        p = self.planned()
        r = self.forge('run', p, '--on-decision', 'maybe')
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn('--on-decision must be stop, split, accept or split,accept', r.stdout)
        self.assertEqual(self.calls(), [])


class SplitTests(PolicyCase):
    def test_split_asks_the_planner_and_runs_the_subtasks(self):
        p, r = self.stopped(more={'d.qa.4': {'findings': block(child('a'), child('b')), 'verdict': 'none'}},
                            run_flags=('--on-decision', 'split', '--split-planner', 'sol'))
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertEqual((self.node(p, 'd')['decision'], self.node(p, 'd')['by']), ('split', 'auto'))
        self.assertFalse((p / 'tasks/d/accepted.by').exists())          # reviewed whole and passed
        self.assertEqual((p / 'tasks/d/sub/on_decision').read_text().strip(), 'split')   # inherited

    def test_a_planner_that_keeps_it_whole_then_accept(self):
        one = block(child('a', files=['a.txt', 'b.txt', 'd.txt']), reason='one change')
        p, r = self.stopped(more={'d.qa.4': {'findings': one, 'verdict': 'none'}},
                            run_flags=('--on-decision', 'split,accept', '--split-planner', 'sol'))
        self.assertEqual(r.returncode, 5, r.stdout)                 # merged, but not a clean pass
        self.assertEqual(self.status(p, 'd'), 'MERGED')
        self.assertEqual(self.node(p, 'd')['decision'], 'atomic')
        self.assertIn('by=forge', self.text(p, 'd', 'accepted.by'))

    def test_the_split_planner_falls_back_to_the_frozen_profiles(self):
        # A one-task plan (auto --plan never) has no planner file: its profile's routing.planner splits.
        import subprocess
        p = self.planned('--profile', 'balanced')
        probe = ('SKILL_DIR="$1"; forge_profile_py() { PYTHONPATH="$SKILL_DIR/scripts" python3 -m forge_decide.profiles "$@"; }; '
                 'source "$SKILL_DIR/scripts/forge-lib-decompose.sh"; forge_split_planner "$2"')
        def ask():
            return subprocess.run(['bash', '-c', probe, 'probe', str(ROOT), str(p)], env=self.env, text=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT).stdout.strip()
        (p / 'planner').unlink(missing_ok=True)
        self.assertEqual(ask(), 'sonnet:high')
        (p / 'planner').write_text('opus:high\n')
        self.assertEqual(ask(), 'opus:high')                          # the plan's own planner comes first
        (p / 'split_planner').write_text('sol\n')
        self.assertEqual(ask(), 'sol')                                # and --split-planner before both


class DefaultsTests(PolicyCase):
    def test_an_unattended_run_defaults_to_split_then_accept_and_says_so(self):
        p = self.planned()
        self.scenario({'*.qa.*': {'verdict': 'PASS'}})
        env = dict(self.env)
        self.env['FORGE_UNATTENDED'] = '1'
        try:
            r = self.forge('run', p)
        finally:
            self.env = env
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((p / 'on_decision').read_text().strip(), 'split,accept')
        self.assertIn('unattended run: a task that stops for a decision is handled by --on-decision split,accept', r.stdout)

    def test_a_run_by_hand_keeps_waiting_and_a_kept_policy_wins_over_the_default(self):
        p = self.planned()
        self.scenario({'*.qa.*': {'verdict': 'PASS'}})
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertFalse((p / 'on_decision').exists())
        (p / 'on_decision').write_text('stop\n')
        self.env['FORGE_UNATTENDED'] = '1'
        self.forge('run', p)
        self.assertEqual((p / 'on_decision').read_text().strip(), 'stop')

    def test_the_plan_table_says_what_a_split_stop_will_do(self):
        p = self.plan_dir()
        r = self.forge('plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('auto --approved does by default', r.stdout)
        q = self.plan_dir(name='kept')
        (q / 'on_decision').write_text('split,accept\n')
        r = self.forge('plan', q, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('--on-decision split,accept: a task that stops for a decision is split by the planner', r.stdout)

    def test_sub_plans_and_profiles_carry_it(self):
        self.assertIn('on_decision', forge_decompose.OPTION_FILES)
        self.assertEqual(profiles.ON_DECISION, ('stop', 'split', 'accept', 'split,accept'))
        out = []
        profiles._validate_policy({'on_decision': 'maybe'}, out)
        self.assertTrue(any('policy.on_decision' in line for line in out), out)
        out = []
        profiles._validate_policy({'on_decision': 'split,accept'}, out)
        self.assertEqual(out, [])


if __name__ == '__main__':
    unittest.main()
