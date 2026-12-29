"""forge run: plan a run, look at its approval table and start it, with no agent session (#328).

Drives scripts/forge-run.py with test_forge's fake CLIs and test_auto's scripted planner: the planner is the
fake codex answering as a reviewer of the task `change` (see test_auto), so `calls()` is ['qa'] when the
planner was the only model called. A started run is followed to its end through its done file, so no test
leaves a run working in a folder it removes.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import test_auto as auto
from test_auto import reply, task

ROOT = Path(__file__).resolve().parents[1]
FRONT = ROOT / 'scripts' / 'forge-run.py'
PARALLEL = ROOT / 'scripts' / 'forge-parallel.sh'
PLAN_FLAGS = ('--planner', 'sol', '--plan', 'always', '--dwarf', 'sol', '--qa', 'opus', '--explore', '0', '--no-memory')
sys.path.insert(0, str(ROOT / 'scripts'))

import forge_proc  # noqa: E402
import forge_registry  # noqa: E402

_spec = importlib.util.spec_from_file_location('forge_run', FRONT)
front = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(front)


class FrontDoorCase(auto.AutoCase):
    def front(self, *args, stdin=None):
        return subprocess.run([sys.executable, str(FRONT), *map(str, args)], cwd=self.repo, env=self.env, input=stdin,
                              text=True, capture_output=True, timeout=300)

    def state(self, result):
        try:
            return json.loads(result.stdout)
        except ValueError:
            self.fail('not JSON on stdout (exit %d): %r\n%s' % (result.returncode, result.stdout, result.stderr))

    def show(self, plan, *args):
        result = self.front('show', plan, *args)
        self.assertEqual(result.returncode, 0, result.stderr)
        return self.state(result)

    def until(self, plan, check, what, timeout=120):
        deadline = time.time() + timeout
        while True:
            shown = self.show(plan)
            if check(shown):
                return shown
            if time.time() > deadline:
                self.fail('%s: still %s' % (what, json.dumps(shown, indent=1)))
            time.sleep(0.2)

    def planned(self, *tasks, args=(), run_args=('--max-parallel', '2')):
        self.planner_says(reply(*tasks))
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, *args,
                            *(('--', *run_args) if run_args else ()))
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual(shown['state'], 'waiting', shown)
        return Path(shown['plan_dir']), shown

    def head(self, ref='HEAD'):
        return self.git('rev-parse', '--verify', ref).decode().strip()

    def ended(self, plan):
        return self.until(plan, lambda s: s['state'] == 'started' and s['run'] and s['run']['exit'] is not None,
                          'the run did not end')


class PlanTests(FrontDoorCase):
    def test_plan_stops_at_the_approval_table_with_the_command_that_starts_it(self):
        plan, shown = self.planned(task('a'), task('b'))
        real = plan.resolve()   # macOS's /var is /private/var
        self.assertEqual(real.parent, Path(os.environ['FORGE_DATA_HOME']).resolve() / 'plans')
        self.assertTrue(plan.name.startswith('repo-'), plan)
        self.assertEqual(shown['repo'], str(self.repo.resolve()))
        self.assertEqual(shown['goal'], 'Add a limits section to the config.')
        self.assertEqual(shown['planner'], 'sol')
        self.assertTrue(shown['run_id'])
        self.assertEqual([(t['id'], t['deps'], t['files'], t['dwarf'], t['qa'], t['wave']) for t in shown['tasks']],
                         [('a', [], ['a.txt'], 'sol', 'opus', 1), ('b', [], ['b.txt'], 'sol', 'opus', 1)])
        self.assertEqual((shown['waves'], shown['groups'], shown['screens']), (1, [], None))
        self.assertEqual(shown['start']['argv'], ['forge', 'run', 'start', str(plan)])
        # Nobody watches the run it starts: it waits out a limit.
        self.assertEqual(shown['run_command']['argv'], [str(PARALLEL), 'run', str(plan), '--infra-retries', '5', '--max-parallel', '2'])
        # The planner was the only model called, and the request is kept verbatim.
        self.assertEqual(self.calls(), ['qa'])
        self.assertEqual((plan / 'request.md').read_text(), auto.SMALL_GOAL)
        self.assertEqual((plan / 'plan.done').read_text().strip(), '0')
        self.assertIn('auto: dispatching the planner', (plan / 'plan.log').read_text())
        # The plan is registered, as every plan is, so forge-ui lists it.
        self.assertIn(str(real), forge_registry.runs_registry(self.repo).read_text())

    def test_it_says_how_the_reviews_see_the_pages_of_the_project(self):
        (self.repo / 'App.tsx').write_text('x\n')
        (self.repo / 'package.json').write_text('{"scripts": {"dev": "vite"}}')
        self.git('add', '-A')
        self.git('commit', '-qm', 'pages')
        self.env['FORGE_BROWSER'] = sys.executable
        plan, shown = self.planned(task('a', files=['App.tsx']), task('b'))
        self.assertEqual({key: shown['screens'][key] for key in ('by', 'offer', 'tasks', 'unasked')},
                         dict(by=None, offer='npm run dev', tasks=['a'], unasked=[]))
        self.git('config', 'forge.screens', 'npm run dev')
        shown = self.state(self.front('show', plan))['screens']
        self.assertEqual((shown['by'], shown['start'], shown['tasks']), ('server', 'npm run dev', ['a']))

    def test_show_names_the_groups_of_a_plan(self):
        plan, shown = self.planned(task('a'), task('b'), args=('--groups', 'waves'))
        self.assertEqual(shown['groups'], [dict(id='w1', title='Wave 1', goal=None, members=['a', 'b'], review='task')])
        # A table forge cannot read is start's to refuse: show says what it can.
        (plan / 'groups.tsv').write_text('not a group\n')
        shown = self.state(self.front('show', plan))
        self.assertEqual((shown['state'], len(shown['tasks']), shown['groups']), ('waiting', 2, []))

    def test_a_plan_goes_on_from_the_work_of_a_run_that_is_not_taken_in(self):
        first, _ = self.planned(task('a'))
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        self.env['SEES'] = str(self.root / 'sees')
        before = self.git('worktree', 'list')
        # The path counts from where the person is, not from where forge works.
        plan, shown = self.planned(task('b'), args=('--after', os.path.relpath(first, self.repo)))
        self.assertEqual(shown['follows'], dict(plan_dir=str(first.resolve()), goal='Add a limits section to the config.', stage=None, at=None))
        self.assertEqual((plan / 'after').read_text().strip(), str(first.resolve()))
        # Its planner read that work, which the person's own checkout does not have, and nothing of that is left.
        self.assertEqual((self.root / 'sees').read_text().split(), ['qa', 'a.txt', 'base.txt'])
        self.assertFalse((self.repo / 'a.txt').exists())
        self.assertEqual((self.git('worktree', 'list'), (plan / 'planner.tree').exists()), (before, False))
        self.assertEqual(self.front('start', plan).returncode, 0)
        self.ended(plan)
        result = self.front('integrate', plan, '--approved')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.until(plan, lambda s: s['after'].get('integrate', {}).get('exit') == 0, 'the chain was not taken in')
        self.assertTrue((self.repo / 'a.txt').exists() and (self.repo / 'b.txt').exists())

    def test_a_plan_starts_at_the_commit_it_is_given(self):
        first, _ = self.planned(task('a'))
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        tip = (first / 'accepted.integration').read_text().strip()
        at = self.git('commit-tree', tip + '^{tree}', '-p', tip, '-m', 'on top of it').decode().strip()
        refused = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--at', at, *PLAN_FLAGS)
        self.assertEqual(refused.returncode, 2, refused.stderr)
        self.assertIn('--at goes with --after', refused.stderr)
        plan, shown = self.planned(task('b'), args=('--after', first, '--at', at))
        self.assertEqual((shown['follows']['at'], (plan / 'integration.base').read_text().strip()), (at, at))

    def test_a_run_with_work_left_is_not_gone_on_from_and_no_planner_is_called(self):
        first, _ = self.planned(task('a'))
        called = len(self.calls())
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--after', first, *PLAN_FLAGS)
        self.assertEqual(result.returncode, 2, result.stderr)
        shown = self.state(result)
        self.assertEqual((shown['state'], shown['failure']['text']), ('failed', 'forge could not start the planning.'))
        self.assertIn('not finished: not merged yet: a (PENDING)', shown['failure']['words'])
        self.assertEqual(shown['follows']['plan_dir'], str(first.resolve()))
        self.assertEqual(len(self.calls()), called)

    def test_next_plans_the_stage_that_follows(self):
        first, _ = self.planned(task('a'))
        result = self.front('next', first)
        self.assertEqual(result.returncode, 3)
        self.assertIn('has no later stage', self.state(result)['error'])
        stages = [dict(title='The second stage', goal='Add b on top of a.'), dict(title='The third', goal='Add c.')]
        (first / 'later.json').write_text(json.dumps(dict(later=stages)))
        self.assertEqual(self.show(first)['later'], stages)
        made = len(list(first.parent.iterdir()))
        result = self.front('next', first)
        self.assertEqual(result.returncode, 3)
        self.assertIn('1 task(s) have not: a', self.state(result)['error'])
        self.assertEqual(len(list(first.parent.iterdir())), made)       # refused at once, with no plan left behind
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        self.planner_says('No plan at all.')
        result = self.front('next', first)
        self.assertEqual(result.returncode, 4, result.stderr)
        failed = self.state(result)
        self.assertEqual((failed['state'], failed['failure']['cause'], failed['goal']), ('failed', 'no_plan', 'The second stage'))
        self.assertEqual(failed['follows'], dict(plan_dir=str(first.resolve()), goal='Add a limits section to the config.', stage=2, at=None))
        self.planner_says(reply(task('b')))
        result = self.front('next', first, '--replace', failed['plan_dir'], '--detach', '--', '--timeout', '900')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.until(self.state(result)['plan_dir'], lambda s: s['state'] != 'planning', 'the stage was not planned')
        self.assertEqual((shown['state'], shown['planner'], shown['later']), ('waiting', 'sol', stages[1:]))
        self.assertEqual(shown['run_command']['argv'][-4:], ['--max-parallel', '2', '--timeout', '900'])     # the first as the stage before it
        self.assertFalse(Path(failed['plan_dir']).exists())
        branches = self.git('branch', '--list', 'forge/*').decode()
        self.assertIn(shown['run_id'], branches)
        self.assertEqual(self.front('discard', shown['plan_dir']).returncode, 0)
        self.assertEqual(self.git('branch', '--list', 'forge/*').decode(), branches.replace(f'  forge/{shown["run_id"]}-integration\n', ''))

    def test_a_goal_taken_for_one_task_was_planned_by_nobody(self):
        plan, shown = self.planned(args=('--plan', 'never'))
        self.assertEqual([(t['id'], t['files']) for t in shown['tasks']], [('task', ['.'])])
        self.assertIsNone(shown['planner'])   # --planner named one, and it was not asked
        self.assertEqual(self.calls(), [])

    def test_the_goal_can_come_from_stdin_into_a_plan_dir_of_your_choice(self):
        self.planner_says(reply(task('a'), task('b')))
        mine = self.root / 'plans' / 'mine'
        result = self.front('plan', '--repo', self.repo, '--goal-file', '-', '--plan-dir', mine, *PLAN_FLAGS,
                            stdin='# Limits\n\nAdd a limits section.\n')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual((shown['state'], shown['plan_dir'], shown['goal']), ('waiting', str(mine.resolve()), 'Limits'))
        self.assertEqual((mine / 'request.md').read_text(), '# Limits\n\nAdd a limits section.\n')

    def test_a_detached_plan_answers_at_once_and_show_follows_it(self):
        self.scenario({'change.qa.*': {'findings': reply(task('a'), task('b')), 'verdict': 'none', 'sleep': 1}})
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, '--detach')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual(shown['state'], 'planning', shown)
        self.assertIsInstance(shown['plan']['pid'], int)
        plan = Path(shown['plan_dir'])
        # While it plans, show gives the end of plan.log and the planner's transcript as it comes.
        planning = self.show(plan)
        if planning['state'] == 'planning':
            self.assertIsInstance(planning['log'], list)
            self.assertIsInstance(planning['planner_events'], list)
        done = self.until(plan, lambda s: s['state'] == 'waiting', 'the plan did not finish')
        self.assertEqual([t['id'] for t in done['tasks']], ['a', 'b'])
        # The planner's transcript stays to read once it planned; --planner-events 0 leaves it out.
        self.assertIsInstance(done['planner_events'], list)
        self.assertEqual(self.show(plan, '--planner-events', '0')['planner_events'], [])

    def test_a_planner_reply_that_is_refused_ends_failed_with_the_reason(self):
        self.planner_says('There is no plan in this reply.')
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS)
        self.assertEqual(result.returncode, 4, result.stderr)
        shown = self.state(result)
        self.assertEqual((shown['state'], shown['plan']['exit']), ('failed', 4))
        self.assertTrue(any('refused' in line for line in shown['log']), shown['log'])
        # In a sentence for a person, with the planner's own words; and the whole goal, to plan it again.
        self.assertEqual({k: shown['failure'].get(k) for k in ('text', 'cause', 'code', 'harness', 'said')},
                         dict(text='Codex answered without a plan.', cause='no_plan', code=4, harness='codex',
                              said='There is no plan in this reply.'))
        self.assertEqual(shown['request'], auto.SMALL_GOAL)

    def test_a_plan_that_did_not_come_says_why(self):
        def failure(*args, repo=None):
            result = self.front('plan', '--repo', repo or self.repo, '--goal-file', self.goal(), '--plan', 'always',
                                '--explore', '0', '--no-memory', '--no-profile', *args)
            shown = self.state(result)
            self.assertEqual((shown['state'], result.returncode), ('failed', shown['plan']['exit']), result.stderr)
            return shown['failure']
        crew = ('--dwarf', 'sol', '--qa', 'opus')
        with self.subTest('a mistake in the plan'):
            # The planner is asked once more, with its first reply in the prompt: the fake finds TASK_a there and files
            # the second call under a.
            wrong = {'findings': reply(dict(task('a'), id='Not An Id')), 'verdict': 'none'}
            self.scenario({'change.qa.*': wrong, 'a.qa.*': wrong})
            why = failure('--planner', 'sol', *crew)
            self.assertEqual((why['text'], why['cause']), ('forge could not use the plan Codex wrote.', 'refused'))
            self.assertIn("id 'Not An Id' does not match", why['words'])
        with self.subTest('no model for its tasks'):
            self.planner_says(reply(task('a'), task('b')))
            why = failure('--planner', 'sol', '--qa', 'opus')
            self.assertEqual((why['text'], why['cause']), ('No model is set for 2 of the tasks Codex planned.', 'unassigned'))
        with self.subTest('a usage limit'):
            self.scenario({'change.qa.*': auto.USAGE_LIMIT})
            why = failure('--planner', 'sol', *crew)
            self.assertEqual((why['text'], why['cause']), ("Codex's usage limit is reached.", 'usage_limit'))
            self.assertIn('reset_at', why)
        with self.subTest('its command failed'):
            self.scenario({'change.qa.*': {'rc': 1, 'stderr': 'Error: the connection was closed'}})
            why = failure('--planner', 'opus', *crew)
            self.assertEqual((why['text'], why['words']), ('Claude stopped with an error.', 'The connection was closed'))
        # Before any model is called.
        with self.subTest('a model forge does not know'):
            why = failure('--planner', 'nosuch:high', *crew)
            self.assertEqual((why['text'], why['cause']), ('forge cannot use the model nosuch:high.', 'unknown_model'))
        with self.subTest('no planner'):
            self.assertEqual(failure(*crew)['cause'], 'no_planner')
        with self.subTest('not a repository'):
            plain = self.root / 'plain'
            plain.mkdir()
            self.assertEqual(failure('--planner', 'sol', *crew, repo=plain)['text'], 'plain is not a git repository.')
        # With no settings of git's: GitHub's computers allow every folder in the system's.
        with self.subTest('a repository of another user'), mock.patch.dict(
                self.env, GIT_TEST_ASSUME_DIFFERENT_OWNER='1', GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1'):
            why = failure('--planner', 'sol', *crew)
            self.assertEqual((why['text'], why['cause']), ('repo belongs to another user of this computer, so git leaves it alone.', 'not_yours'))
            self.assertRegex(why['words'], r"^git config --global --add safe\.directory .*/repo'?$")   # git puts signs where a name needs them
        with self.subTest('a repository with no commit'):
            new = self.root / 'new'
            subprocess.run(['git', 'init', '-q', str(new)], check=True)
            why = failure('--planner', 'sol', *crew, repo=new)
            self.assertEqual((why['text'], why['cause']), ('new has no commit yet.', 'no_commit'))
        with self.subTest('a flag plan does not take'):
            self.planner_says(reply(task('a')))
            why = failure('--planner', 'sol', *crew, '--no-such-flag')
            self.assertEqual((why['text'], why['words']), ('forge could not make a plan of what Codex answered.', "Plan: unknown option '--no-such-flag'"))

    def test_bad_command_lines_change_nothing(self):
        for args, why in [(('plan', '--goal-file', self.goal()), 'needs --repo'),
                          (('plan', '--repo', self.repo), 'needs --goal-file'),
                          (('plan', '--repo', self.root / 'missing', '--goal-file', self.goal()), 'not a directory'),
                          (('plan', '--repo', self.repo, '--goal-file', self.goal(), '--plan-dir', self.repo / 'p'), 'inside the repository'),
                          (('show', self.root), 'not a plan dir'),
                          (('start', self.root), 'not a plan dir'),
                          (('discard', self.root), 'was not made by forge run plan'),
                          (('again',), 'unknown command')]:
            result = self.front(*args)
            self.assertEqual(result.returncode, 2, (args, result.stdout, result.stderr))
            self.assertIn(why, result.stderr, args)
        empty = self.root / 'empty.md'
        empty.write_text('\n')
        self.assertEqual(self.front('plan', '--repo', self.repo, '--goal-file', empty).returncode, 2)
        busy = self.root / 'busy'
        busy.mkdir()
        (busy / 'notes').write_text('x')
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--plan-dir', busy)
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertFalse((self.repo / 'p').exists())
        self.assertEqual(self.calls(), [])


class StandTests(unittest.TestCase):
    """What is told of a process that ends just while it is looked at."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.plan = Path(tmp.name)
        self.done = self.plan / 'plan.done'

    def test_a_planning_did_not_fail(self):
        front.write_state(self.plan, dict(plan=dict(pid=os.getpid(), done=str(self.done), log=str(self.plan / 'plan.log'))))

        def ends(*_):
            (self.plan / 'tasks.tsv').write_text('a\t-\ta.txt\tsol\topus\n')
            self.done.write_text('0\n')
        with mock.patch.object(front, 'follows', ends):
            self.assertEqual(front.describe(self.plan)['state'], 'waiting')

    def test_a_command_has_its_exit_code(self):
        def ends(*_, **__):
            self.done.write_text('5\n')
            return False
        with mock.patch.object(front.forge_proc, 'record_runs', ends):
            told = front.launched(dict(pid=os.getpid(), done=str(self.done)))
        self.assertEqual((told['exit'], told['alive']), (5, False))


class StartTests(FrontDoorCase):
    def test_start_runs_the_approved_plan_detached_and_only_once(self):
        plan, _ = self.planned(task('a'), task('b'))
        result = self.front('start', plan)
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual(shown['state'], 'started')
        self.assertIsInstance(shown['run']['pid'], int)
        again = self.front('start', plan)
        self.assertEqual(again.returncode, 3)
        self.assertIn('error', self.state(again))
        end = self.ended(plan)
        self.assertEqual(end['run']['exit'], 0, Path(end['run']['log']).read_text())
        self.assertEqual(sorted(self.calls()), ['dwarf', 'dwarf', 'qa', 'qa', 'qa'])
        log = Path(end['run']['log']).read_text()
        self.assertIn('MERGED', log)
        # The run flags kept at planning went to the run.
        self.assertEqual(json.loads((plan / 'run.flags.json').read_text())['max_parallel'], 2)

    def test_start_refuses_a_plan_that_does_not_wait_for_approval(self):
        self.planner_says('There is no plan in this reply.')
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS)
        plan = Path(self.state(result)['plan_dir'])
        refused = self.front('start', plan)
        self.assertEqual(refused.returncode, 3)
        self.assertEqual(self.state(refused)['state'], 'failed')
        self.assertFalse((plan / 'run.start').exists())

    def test_nothing_starts_in_a_repository_that_was_moved(self):
        plan, _ = self.planned(task('a'))
        was, self.repo = self.repo, self.repo.rename(self.root / 'moved')
        refused = self.front('start', plan)
        self.assertEqual(refused.returncode, 3)
        self.assertIn(f'its repository {was.resolve()} is not there any more', self.state(refused)['error'])   # macOS's /var is /private/var
        self.assertFalse((plan / 'run.start').exists())
        self.assertEqual(self.show(plan)['state'], 'waiting')
        ran = self.run_script('forge-parallel.sh', 'run', plan)
        self.assertEqual((ran.returncode, 'is not there any more' in ran.stdout), (3, True), ran.stdout)
        self.repo = self.repo.rename(was)
        self.assertEqual(self.front('start', plan).returncode, 0)
        self.assertEqual(self.ended(plan)['run']['exit'], 0)

    def test_a_plan_run_some_other_way_shows_as_started(self):
        plan, _ = self.planned(task('a'), task('b'))
        ran = self.run_script('forge-parallel.sh', 'run', plan)
        self.assertEqual(ran.returncode, 0, ran.stdout)
        shown = self.show(plan)
        self.assertEqual((shown['state'], shown['run']), ('started', None))
        self.assertEqual(self.front('start', plan).returncode, 3)


class PlainNameTests(FrontDoorCase):
    def test_a_repository_of_any_name_can_be_planned_and_run(self):
        # The run's id, branches and worktrees are named after the plan's folder: git takes no space or colon there.
        self.repo = self.repo.rename(self.root / 'caff\u00e8 & cr\u00e8me (v2)')
        plan, shown = self.planned(task('a'), task('b'))
        self.assertTrue(plan.name.startswith('caffe-creme-v2-'), plan.name)
        self.assertEqual(self.front('start', plan).returncode, 0)
        end = self.ended(plan)
        self.assertEqual(end['run']['exit'], 0, Path(end['run']['log']).read_text())
        self.assertTrue(self.head(f'forge/{shown["run_id"]}-integration'))

    def test_a_plan_folder_git_cannot_name_is_refused_before_the_planner_is_called(self):
        self.planner_says(reply(task('a')))
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--plan-dir', self.root / 'my plan', *PLAN_FLAGS)
        self.assertEqual(result.returncode, 3, result.stderr)
        self.assertIn('cannot be part of a branch name', result.stderr)
        self.assertEqual(self.calls(), [])


class AfterTests(FrontDoorCase):
    """verify, review and integrate, on a run that is over."""

    def over(self):
        plan, _ = self.planned(task('a'), task('b'), run_args=('--max-parallel', '2', '--verify', 'true'))
        self.assertEqual(self.front('start', plan).returncode, 0)
        self.assertEqual(self.ended(plan)['run']['exit'], 0)
        return plan

    def after(self, plan, verb):
        """What the command came to: its exit code and what it printed."""
        end = self.until(plan, lambda s: s['after'][verb]['exit'] is not None, f'{verb} did not end')['after'][verb]
        self.assertFalse(end['alive'])
        return end['exit'], Path(end['log']).read_text()

    def test_review_reads_the_whole_run_and_integrate_takes_it_in(self):
        plan = self.over()
        before = self.head()
        result = self.front('review', plan, '--qa', 'opus')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(set(self.state(result)['after']), {'review'})
        code, log = self.after(plan, 'review')
        self.assertEqual(code, 0, log)
        self.assertEqual((plan / 'final-review.verdict').read_text().strip(), 'PASS')
        self.assertEqual(self.head(), before)

        result = self.front('integrate', plan, '--approved')
        self.assertEqual(result.returncode, 0, result.stderr)
        code, log = self.after(plan, 'integrate')
        self.assertEqual(code, 0, log)
        self.assertTrue((self.repo / 'a.txt').exists() and (self.repo / 'b.txt').exists())
        [kept] = plan.glob('integrate-*/integrate.result')
        record = dict(line.split('=', 1) for line in kept.read_text().splitlines())
        self.assertEqual((record['state'], record['parent'], record['commit']), ('merged', before, self.head()))
        self.assertEqual(record['branch'], self.git('rev-parse', '--abbrev-ref', 'HEAD').decode().strip())
        self.assertEqual(record['target'], (plan / 'accepted.integration').read_text().strip())
        self.assertEqual((plan / 'integrated').read_text(), kept.read_text())

    def test_verify_runs_the_checks_again(self):
        plan = self.over()
        (plan / 'verify_cmd').write_text('exit 9')
        self.assertEqual(self.front('verify', plan).returncode, 0)  # it did its work: that they fail is its answer
        code, log = self.after(plan, 'verify')
        self.assertEqual(code, 5, log)
        self.assertEqual((plan / 'verification.status').read_text().strip(), 'FAIL')

    def test_what_is_refused_at_once_says_why(self):
        plan = self.over()
        (self.repo / 'base.txt').write_text('not committed\n')
        refused = self.front('integrate', plan, '--approved')
        self.assertEqual(refused.returncode, 2, refused.stderr)
        self.assertIn('working tree is dirty', refused.stderr)
        self.assertIn('base.txt', refused.stderr)
        self.assertEqual(self.state(refused)['after']['integrate']['exit'], 2)

    def test_a_git_that_holds_the_repository_is_waited_for_and_named(self):
        plan, before = self.over(), self.head()
        lock = self.repo / '.git/index.lock'
        lock.touch()                                            # one that broke off: nobody takes it away
        self.assertEqual(self.front('integrate', plan, '--approved').returncode, 0)
        code, log = self.after(plan, 'integrate')
        self.assertEqual((code, self.head()), (6, before), log)
        [kept] = plan.glob('integrate-*/integrate.result')
        self.assertIn('state=refused', kept.read_text())
        self.assertRegex((kept.parent / 'merge.log').read_text().splitlines()[-1], r'when none runs, remove \S.*index\.lock$')

        def frees():                                            # one that is done in a moment
            while len(list(plan.glob('integrate-*/merging'))) < 2:
                time.sleep(0.05)
            time.sleep(0.7)
            lock.unlink()

        threading.Thread(target=frees, daemon=True).start()
        self.assertEqual(self.front('integrate', plan, '--approved').returncode, 0)
        code, log = self.after(plan, 'integrate')
        self.assertEqual(code, 0, log)
        self.assertNotEqual(self.head(), before)

    def test_a_git_that_lets_go_as_forge_is_turned_away_is_waited_for_too(self):
        plan, before = self.over(), self.head()
        lock, git = self.repo / '.git/index.lock', self.bin / 'git'
        lock.touch()
        git.unlink()                                            # a link to the real one
        git.write_text('#!/bin/sh\n%s "$@"; code=$?\ncase " $* " in *" merge --ff-only "*) rm -f %s ;; esac\nexit $code\n'
                       % (shlex.quote(shutil.which('git')), shlex.quote(str(lock))))
        git.chmod(0o755)
        self.assertEqual(self.front('integrate', plan, '--approved').returncode, 0)
        code, log = self.after(plan, 'integrate')
        self.assertEqual(code, 0, log)
        self.assertNotEqual(self.head(), before)

    def test_a_conflict_is_recorded_with_its_files(self):
        plan = self.over()
        (self.repo / 'a.txt').write_text('mine\n')
        self.git('add', 'a.txt')
        self.git('commit', '-qm', 'mine')
        self.assertEqual(self.front('integrate', plan, '--approved').returncode, 0)
        code, log = self.after(plan, 'integrate')
        self.assertEqual(code, 6, log)
        [kept] = plan.glob('integrate-*/integrate.result')
        self.assertIn('state=conflict', kept.read_text())
        self.assertEqual((kept.parent / 'conflict.files').read_text().split(), ['a.txt'])
        self.assertFalse((plan / 'integrated').exists())

    def test_a_plan_with_no_run_and_a_missing_approval_are_refused(self):
        plan, _ = self.planned(task('a'), task('b'))
        for verb in ('verify', 'review', 'integrate'):
            with self.subTest(verb):
                refused = self.front(verb, plan, *(('--approved',) if verb == 'integrate' else ()))
                self.assertEqual(refused.returncode, 3, refused.stderr)
                self.assertIn('no run to ' + verb, self.state(refused)['error'])
        refused = self.front('integrate', plan)
        self.assertEqual(refused.returncode, 2)
        self.assertIn('--approved', refused.stderr)
        self.assertFalse(list(plan.glob('integrate-*')))


class DiscardTests(FrontDoorCase):
    def test_discard_removes_a_plan_that_never_ran(self):
        plan, _ = self.planned(task('a'), task('b'))
        real = str(plan.resolve())   # what discard prints and the registry holds: macOS's /var is /private/var
        result = self.front('discard', plan)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state(result), {'plan_dir': real, 'state': 'discarded'})
        self.assertFalse(plan.exists())
        self.assertNotIn(real, forge_registry.runs_registry(self.repo).read_text())

    def test_discard_stops_a_planning_first(self):
        self.scenario({'change.qa.*': {'findings': reply(task('a')), 'verdict': 'none', 'sleep': 60}})
        result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, '--detach')
        shown = self.state(result)
        plan, pid = Path(shown['plan_dir']), shown['plan']['pid']
        self.until(plan, lambda s: (plan / 'planner.prompt').exists(), 'the planner did not start')
        started = time.time()
        gone = self.front('discard', plan)
        self.assertEqual(gone.returncode, 0, gone.stderr)
        self.assertLess(time.time() - started, 30)
        self.assertFalse(plan.exists())
        self.assertFalse(forge_proc.group_alive(pid))

    def test_discard_keeps_a_plan_that_ran(self):
        plan, _ = self.planned(task('a'), task('b'))
        self.assertEqual(self.front('start', plan).returncode, 0)
        self.ended(plan)
        plans = set(plan.parent.iterdir())
        # Neither discard nor a plan that would take its place removes it.
        for args in (('discard', plan), ('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, '--replace', plan)):
            refused = self.front(*args)
            self.assertEqual(refused.returncode, 3, args)
            self.assertIn('forge runs rm', self.state(refused)['error'])
        self.assertTrue((plan / 'tasks.tsv').exists())
        self.assertEqual(set(plan.parent.iterdir()), plans)       # and the one refused left no folder of its own

    def test_discard_stops_a_planner_that_reads_another_runs_work(self):
        first, _ = self.planned(task('a'))
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        before = self.git('worktree', 'list')
        self.scenario({'change.qa.*': {'sleep': 30, 'findings': reply(task('b')), 'verdict': 'none'}})
        plan = Path(self.state(self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--after', first, '--detach', *PLAN_FLAGS))['plan_dir'])
        self.until(plan, lambda s: (plan / 'planner.tree' / 'a.txt').exists(), 'the planner has nothing to read')
        self.assertEqual(self.front('discard', plan).returncode, 0)
        self.assertEqual((plan.exists(), self.git('worktree', 'list')), (False, before))

    def test_a_new_plan_takes_the_place_of_one_that_failed(self):
        self.planner_says('No plan here.')
        failed = Path(self.state(self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS))['plan_dir'])
        self.assertTrue(failed.is_dir())
        plan, _ = self.planned(task('a'), task('b'), args=('--replace', failed))
        self.assertFalse(failed.exists())
        self.assertTrue((plan / 'tasks.tsv').is_file())
        self.assertNotIn('--replace', (plan / 'plan.log').read_text())


class LauncherTests(FrontDoorCase):
    def test_forge_run_is_the_front_door(self):
        result = subprocess.run(['bash', str(ROOT / 'forge'), 'run', '--help'], cwd=self.repo, env=self.env,
                                text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('forge run plan --repo DIR', result.stdout)
        bare = subprocess.run(['bash', str(ROOT / 'forge'), 'run'], cwd=self.repo, env=self.env, text=True, capture_output=True)
        self.assertEqual((bare.returncode, bare.stdout), (2, ''))


if __name__ == '__main__':
    unittest.main()
