"""origin.json: the runners and `forge run plan` note the chat that started a run (scripts/forge_origin.py; how it is told is
in test_origin.py).

Uses the fake agent CLIs of test_forge and test_auto; their fixtures are borrowed rather than inherited, so their
tests do not run a second time here."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import unittest

import test_forge as fixtures
import test_plan_ops as ops
from test_auto import reply, task
from test_origin import nobody, origin
from test_run_front_door import PLAN_FLAGS, FrontDoorCase


class RunnerTests(unittest.TestCase):
    """The runners note it where they make a run's folder."""
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    calls = fixtures.ForgeTests.calls
    scenario = fixtures.ForgeTests.scenario
    plan_of, forge, text, status, split_fixture = (getattr(ops.PlanOpsTests, name) for name in ('plan_of', 'forge', 'text', 'status', 'split_fixture'))

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.env = dict(nobody(self.env), CODEX_THREAD_ID='asked', CODEX_CI='1')

    def test_a_run_of_one_task(self):
        run = self.root / 'solo'
        run.mkdir()
        (run / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL\n')
        solo = ('forge-solo.sh', run, '--repo', self.repo, '--dwarf', 'sol')
        self.assertEqual(self.run_script(*solo, '--dry-run').returncode, 0)
        self.assertIsNone(origin(run))
        self.assertEqual(self.run_script(*solo).returncode, 0)
        self.assertEqual((origin(run)['harness'], origin(run)['session']), ('codex', 'asked'))
        self.env['CODEX_THREAD_ID'] = 'again'
        self.run_script(*solo)
        self.assertEqual(origin(run)['session'], 'asked')

    def by_hand(self):
        for name in ('CODEX_THREAD_ID', 'CODEX_CI'):
            del self.env[name]

    def test_a_plan_split_off_another_one(self):
        plan = self.split_fixture()
        self.assertEqual(origin(plan)['session'], 'asked')
        self.by_hand()
        result = self.forge('split', plan, self.root / 'part', '--tasks', 'b,c')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(origin(self.root / 'part'), origin(plan))

    def test_a_plan_combined_of_two(self):
        one, two = self.plan_of([('a', '-', 'a.txt')], name='plan1'), self.plan_of([('b', '-', 'b.txt')], name='plan2')
        for plan in (one, two):
            self.assertEqual(self.forge('run', plan).returncode, 0)
        self.by_hand()
        result = self.forge('combine', self.root / 'both', one, two, '--verify', 'true')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(origin(self.root / 'both'), origin(one))


class FrontDoorOriginTests(FrontDoorCase):
    def setUp(self):
        super().setUp()
        self.env = nobody(self.env)
        self.chat = self.root / 'chats' / 'repo-20261231-184500'
        self.chat.mkdir(parents=True)
        (self.chat / 'chat.json').write_text(json.dumps(dict(v=1, title='A limits section', messages=[])))

    def test_the_chat_a_goal_comes_from(self):
        self.env['CODEX_THREAD_ID'] = 'not-this-one'
        plan, shown = self.planned(task('a'), args=('--chat', os.path.relpath(self.chat, self.repo), '--chat-goal', '4'))
        found = origin(plan)
        self.assertEqual(shown['origin'], dict(kind='chat', chat=str(self.chat.resolve()), title='A limits section', message=4, at=found['at']))
        self.assertNotIn('--chat', (plan / 'plan.log').read_text())

    def test_a_plan_with_no_chat(self):
        self.assertEqual(self.planned(task('a'))[1]['origin']['kind'], 'hand')
        self.env['CODEX_THREAD_ID'] = 'asked'
        plan, shown = self.planned(task('a'))
        self.assertEqual((shown['origin']['harness'], shown['origin']['session']), ('codex', 'asked'))
        (plan / 'origin.json').unlink()
        self.assertIsNone(self.show(plan)['origin'])

    def test_the_plan_that_takes_the_place_of_another_and_the_next_stage(self):
        self.planner_says('No plan here.')
        failed = self.state(self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--chat', self.chat, *PLAN_FLAGS))
        first, shown = self.planned(task('a'), args=('--replace', failed['plan_dir']))
        self.assertEqual(shown['origin'], failed['origin'])
        self.assertEqual(shown['origin']['chat'], str(self.chat.resolve()))
        (first / 'later.json').write_text(json.dumps(dict(later=[dict(title='The second stage', goal='Add b on top of a.')])))
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        self.planner_says(reply(task('b')))
        shown = self.state(self.front('next', first))
        self.assertEqual((shown['state'], shown['origin']), ('waiting', failed['origin']))

    def test_what_is_no_chat_is_refused_before_anything_is_made(self):
        made = Path(os.environ['FORGE_DATA_HOME']) / 'plans'
        before = sorted(made.iterdir()) if made.is_dir() else []
        for args, said in ((('--chat', self.repo), 'is not a chat'), (('--chat', self.chat, '--chat-goal', 'two'), 'is not the number'),
                           (('--chat-goal', '2'), 'goes with --chat'), (('--chat', self.root / 'gone'), 'is not a directory')):
            result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, *args)
            self.assertEqual(result.returncode, 2, args)
            self.assertIn(said, result.stderr)
        self.assertEqual(sorted(made.iterdir()) if made.is_dir() else [], before)


if __name__ == '__main__':
    unittest.main()
