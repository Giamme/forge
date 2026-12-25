"""A profile that ladders one model by effort (sonnet:medium on the medium tier, sonnet:high on the high
one, as `lite` once did) escalates along that ladder.

Placed by its model alone, sonnet:medium counted as high-tier already, so a medium task that failed
twice on it stopped for a decision ("already in the highest tier ... (high)") instead of moving to the
high pool's sonnet:high. A spec is now placed by its arm (model and effort) first, a higher tier's same
model at another effort is the escalation when no higher tier has another model, and the failure streak
counts per effort where the profile ladders by effort, so the bump gets its own patience. Profiles with
one model per tier route as before.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ROUTE = ROOT / 'scripts' / 'forge-route.py'
spec = importlib.util.spec_from_file_location('forge_route', ROUTE)
route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(route)

LITE = {'low': ['haiku:xhigh'], 'medium': ['sonnet:medium'], 'high': ['sonnet:high']}
BALANCED = {'low': ['haiku:xhigh'], 'medium': ['sonnet:medium'], 'high': ['opus:high']}


class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.registry = route.registry_models()

    def test_a_spec_ranks_in_the_tier_that_holds_its_arm(self):
        self.assertEqual(route.TIERS[route.rank_of('sonnet:medium', LITE, self.registry)], 'medium')
        self.assertEqual(route.TIERS[route.rank_of('sonnet:high', LITE, self.registry)], 'high')
        # A spec whose arm no pool holds is placed by its model, as before: the highest pool running it.
        self.assertEqual(route.TIERS[route.rank_of('sonnet:xhigh', LITE, self.registry)], 'high')
        self.assertIsNone(route.rank_of('opus:high', LITE, self.registry))

    def test_the_higher_tiers_effort_is_the_escalation_when_no_other_model_is_above(self):
        self.assertEqual(route.stronger('sonnet:medium', LITE, self.registry), ('sonnet:high', None))
        target, why = route.stronger('sonnet:high', LITE, self.registry)
        self.assertIsNone(target)
        self.assertIn("already in the highest tier of this plan's pools (high)", why)

    def test_another_model_above_still_wins_over_the_same_model_at_another_effort(self):
        pools = {'medium': ['sonnet:medium'], 'high': ['sonnet:high', 'opus:high']}
        self.assertEqual(route.stronger('sonnet:medium', pools, self.registry), ('opus:high', None))

    def test_one_model_per_tier_routes_as_before(self):
        self.assertEqual(route.stronger('haiku:xhigh', BALANCED, self.registry), ('sonnet:medium', None))
        self.assertEqual(route.stronger('sonnet:medium', BALANCED, self.registry), ('opus:high', None))
        self.assertIsNone(route.stronger('opus:high', BALANCED, self.registry)[0])
        self.assertFalse(route.effort_laddered('sonnet:medium', BALANCED, self.registry))

    def test_a_model_the_pools_run_at_two_efforts_is_laddered_at_both(self):
        self.assertTrue(route.effort_laddered('sonnet:medium', LITE, self.registry))
        self.assertTrue(route.effort_laddered('sonnet:high', LITE, self.registry))   # its failures count on their own
        self.assertFalse(route.effort_laddered('haiku:xhigh', LITE, self.registry))
        # A bare spec in a pool names no effort: running the model at an effort of its own is no ladder.
        self.assertFalse(route.effort_laddered('sonnet:high', {'medium': ['sonnet'], 'high': ['opus']}, self.registry))

    def test_a_bare_spec_above_is_no_step_up(self):
        target, _why = route.stronger('sonnet:medium', {'medium': ['sonnet:medium'], 'high': ['sonnet']}, self.registry)
        self.assertIsNone(target)

    def test_exploration_looks_one_tier_away_and_no_further(self):
        two = {'low': ['haiku:xhigh'], 'medium': ['sonnet:low'], 'high': ['sonnet:low']}
        # The next tier runs the same spec: a hard task is not handed to the low tier by chance.
        self.assertEqual(route.neighbour('sonnet:low', 'high', two, self.registry), (None, None))
        self.assertEqual(route.neighbour('sonnet:low', 'medium', two, self.registry), ('haiku:xhigh', 'low'))
        self.assertEqual(route.neighbour('haiku:xhigh', 'low', two, self.registry), ('sonnet:low', 'medium'))
        # A tier the plan has no pool for is no tier of it.
        self.assertEqual(route.neighbour('opus:high', 'high', {'low': ['haiku:xhigh'], 'high': ['opus:high']}, self.registry),
                         ('haiku:xhigh', 'low'))

    def test_the_policys_climb_runs_in_the_tier_of_its_target(self):
        self.assertEqual(route.escalation_target('policy', 'sonnet:medium', 'sonnet:high', 'medium', LITE,
                                                 self.registry), 'high')
        # A person's `--dwarf` at another effort is not a tier move.
        self.assertEqual(route.escalation_target('pin', 'sonnet:medium', 'sonnet:high', 'medium', LITE,
                                                 self.registry), 'medium')

    def test_the_streak_restarts_at_the_new_effort(self):
        rows = [(1, 'FAIL', 'sonnet:medium'), (2, 'FAIL', 'sonnet:medium'), (3, 'FAIL', 'sonnet:high')]
        self.assertEqual(route.failed_streak(rows, 'sonnet:high', self.registry, by_effort=True), 1)
        self.assertEqual(route.failed_streak(rows, 'sonnet:high', self.registry), 3)   # by model, as before


class EscalationCheckTests(unittest.TestCase):
    """`escalation --check` on a medium task of a lite-shaped plan, escalate_after 2."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.plan = Path(os.path.realpath(tmp.name)) / 'plan'
        self.tdir = self.plan / 'tasks' / 'a'
        self.tdir.mkdir(parents=True)
        (self.plan / 'dwarf-routing.json').write_text(json.dumps(LITE))
        (self.plan / 'escalate_after').write_text('2\n')

    def attempts(self, *specs):
        (self.tdir / 'attempts.tsv').write_text(
            ''.join('17000000%02d\t%d\tFAIL\t\t%s\n' % (i, i, s) for i, s in enumerate(specs, 1)))
        (self.plan / 'tasks.tsv').write_text('a\t-\tmedium\ta.txt\t%s\tsonnet:high\tA\n' % specs[-1])

    def check(self):
        return subprocess.run([sys.executable, str(ROUTE), 'escalation', '--plan', str(self.plan), '--task', 'a',
                               '--check'], capture_output=True, text=True, timeout=30)

    def test_two_failures_on_the_medium_effort_move_the_task_up_the_ladder(self):
        self.attempts('sonnet:medium', 'sonnet:medium')
        result = self.check()
        self.assertEqual((result.returncode, result.stdout), (0, 'sonnet:high\n'), result.stderr)
        self.assertFalse((self.tdir / 'split.suggested').exists())

    def test_the_higher_effort_gets_its_own_patience_then_the_task_stops(self):
        self.attempts('sonnet:medium', 'sonnet:medium', 'sonnet:high')
        result = self.check()
        self.assertEqual((result.returncode, result.stdout), (0, ''), result.stderr)
        self.assertFalse((self.tdir / 'escalation.stop').exists())
        self.attempts('sonnet:medium', 'sonnet:medium', 'sonnet:high', 'sonnet:high')
        result = self.check()
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn("failed 2 attempts on sonnet:high, and it is already in the highest tier of this plan's "
                      "pools (high)", (self.tdir / 'split.suggested').read_text())


if __name__ == '__main__':
    unittest.main()
