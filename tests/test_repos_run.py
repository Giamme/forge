"""A run in several repositories, from the plan to the branches of the person (scripts/forge_repos.py).

Drives the real scripts with test_forge's stand-in CLIs, in `shop/api` and `shop/web`: task `a` writes a.txt in the api and `b`
b.txt in the web, wherever a test says nothing else. The parts that need no run are in test_repos_unit.py.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
CRITERIA = '\n\n## Acceptance criteria\n\n- the file exists'


def told(path) -> dict:
    """A file of key=value lines."""
    return dict(line.split('=', 1) for line in Path(path).read_text().splitlines() if '=' in line)


def word(path) -> str:
    return Path(path).read_text().strip()


class ReposCase(unittest.TestCase):
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.shop = self.root / 'shop'
        self.api, self.web = self.repository('api'), self.repository('web')

    def git(self, *args, repo=None):
        return subprocess.check_output(['git', *args], cwd=repo or self.repo, env=self.env, text=True, stderr=subprocess.STDOUT)

    def repository(self, name, folder=None):
        repo = (folder or self.shop) / name
        repo.mkdir(parents=True)
        self.git('init', '-q', '-b', 'main', repo=repo)
        (repo / 'base.txt').write_text(name + '\n')
        self.git('add', '.', repo=repo)
        self.git('commit', '-qm', 'initial', repo=repo)
        return repo

    def forge(self, command, plan, *args, code=0):
        done = self.run_script('forge-parallel.sh', command, plan, *args)
        self.assertEqual(done.returncode, code, done.stdout)
        return done.stdout

    def tasks(self, *rows, name='plan'):
        """rows: (id, deps, repository, files, prompt). The plan's directory, with nothing planned yet."""
        plan = self.root / name
        plan.mkdir()
        (plan / 'tasks.tsv').write_text(''.join(f'{tid}\t{deps}\tlow\t{files}\tsol\topus\t{tid.upper()}\n' for tid, deps, _, files, _ in rows))
        for tid, _deps, repo, _files, prompt in rows:
            (plan / 'tasks' / tid).mkdir(parents=True)
            (plan / 'tasks' / tid / 'prompt.md').write_text(prompt or f'Implement change. TASK_{tid}')
            (plan / 'tasks' / tid / 'repo.name').write_text(repo + '\n')
        return plan

    def two(self, deps='a', args=(), name='plan'):
        """Planned: `a` in the api, then `b` in the web, which is the plan's first repository."""
        plan = self.tasks(('a', '-', 'api', 'a.txt', ''), ('b', deps, 'web', 'b.txt', ''), name=name)
        self.said = self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', *args)
        return plan

    def head(self, repo, ref='HEAD'):
        return self.git('rev-parse', ref, repo=repo).strip()

    def files(self, repo, ref=None):
        """The names at the top of a checkout, or of a commit."""
        if ref:
            return self.git('ls-tree', '--name-only', ref, repo=repo).split()
        return sorted(path.name for path in repo.iterdir() if path.name != '.git')

    def commit(self, repo, name, text='mine\n', message='mine'):
        (repo / name).write_text(text)
        self.git('add', name, repo=repo)
        self.git('commit', '-qm', message, repo=repo)
        return self.head(repo)


class WorkTests(ReposCase):
    def test_each_task_works_in_its_repository_and_sees_what_the_run_did_in_the_other(self):
        plan = self.two()
        self.assertIn(f'2 repositories\n  web  {self.web}  (1 task)\n  api  {self.api}  (1 task)\n', self.said)
        self.assertNotIn('re-plan with --collapse-chains', self.said)      # one task changes one repository
        self.env['CWDS'] = str(self.root / 'cwds')
        said = self.forge('run', plan, '--verify', 'api=test -f a.txt', '--verify', 'web=test -f b.txt && test -f ../api/a.txt')
        # The branches of the run have one name in both, and the person's own have not moved.
        for repo, has in ((self.api, 'a.txt'), (self.web, 'b.txt')):
            self.assertEqual(self.files(repo), ['base.txt'])
            self.assertEqual(self.files(repo, 'forge/plan-integration'), [has, 'base.txt'])
        # Each implementer was in a worktree of its own repository, b beside what a had made in the other one by then.
        root = Path(word(plan / 'wt_root'))
        self.assertEqual(Path(word(plan / 'repos/api/wt_root')), root / '_repo-api')
        where = [Path(line).resolve() for line in (self.root / 'cwds').read_text().splitlines()]
        self.assertIn((root / '_repo-api' / 'a').resolve(), where)
        self.assertIn((root / 'b').resolve(), where)
        told_b = (plan / 'tasks/b/dwarf.input').read_text()
        self.assertIn('This task changes `web` alone', told_b)
        self.assertIn(f'- `api`: {root}/_repo-api/_integration has all that this run has merged there by now, and `../api` leads to it', told_b)
        self.assertIn('This task changes `api` alone', (plan / 'tasks/a/dwarf.input').read_text())
        self.assertIn('This task changes `web` alone: your working directory is a checkout of it.', (plan / 'tasks/b/qa.input').read_text())
        # Each repository's checks ran in it, and the plan's own word is of both.
        for name in ('api', 'web'):
            self.assertEqual(word(plan / 'repos' / name / 'verification.status'), 'PASS')
        self.assertEqual(word(plan / 'verification.status'), 'PASS')
        self.assertEqual((plan / 'verification.command').read_text(), 'web: test -f b.txt && test -f ../api/a.txt\napi: test -f a.txt\n')
        self.assertIn('MERGED', said)

    def test_a_check_that_fails_in_one_is_said_of_the_whole_run(self):
        plan = self.two()
        self.forge('run', plan, '--verify', 'api=test -f a.txt', '--verify', 'web=test -f nothing.txt', code=5)
        self.assertEqual(word(plan / 'repos/api/verification.status'), 'PASS')
        self.assertEqual(word(plan / 'repos/web/verification.status'), 'FAIL')
        self.assertEqual(word(plan / 'verification.status'), 'FAIL')
        self.assertIn('== web: FAIL ==', (plan / 'verification.log').read_text())
        # The one that failed is checked again, once its command is right.
        self.forge('run', plan, '--verify', 'web=test -f b.txt')
        self.assertEqual(word(plan / 'verification.status'), 'PASS')
        self.forge('verify', plan)
        self.assertEqual(word(plan / 'verification.command'), 'web: test -f b.txt\napi: test -f a.txt')

    def test_what_a_plan_in_several_refuses(self):
        plan = self.tasks(('a', '-', 'nowhere', 'a.txt', ''), ('b', '-', 'web', 'b.txt', ''))
        said = self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', code=2)
        self.assertIn("task 'a' is for 'nowhere'", said)
        (plan / 'tasks/a/repo.name').write_text('api\n')
        other = self.root / 'second'
        self.git('worktree', 'add', '-q', '-b', 'second', str(other), repo=self.api)
        said = self.forge('plan', plan, '--repo', self.api, '--repo', other, '--no-memory', code=2)
        self.assertIn('two checkouts of one repository', said)
        # A command has to say whose it is.
        self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory')
        said = self.forge('run', plan, '--verify', 'true', code=2)
        self.assertIn("--verify 'web=true'", said)
        # After its first run a plan stays where it is.
        self.forge('run', plan)
        third = self.repository('third')
        said = self.forge('plan', plan, '--repo', self.web, '--repo', third, code=2)
        self.assertIn('the repositories of a run stay as they are', said)


class PartsTests(ReposCase):
    """What joins a run and what comes apart in it, each in the repository that it is of."""

    def test_a_chain_is_one_task_as_far_as_it_stays_in_one(self):
        plan = self.tasks(('a', '-', 'api', 'a.txt', ''), ('b', 'a', 'api', 'b.txt', ''), ('c', 'b', 'web', 'c.txt', ''))
        said = self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', '--collapse-chains')
        self.assertNotIn('collapsed', said)
        self.assertEqual([line.split('\t')[0] for line in (plan / 'tasks.tsv').read_text().splitlines()][-3:], ['a', 'b', 'c'])
        self.assertFalse((plan / 'collapsed.json').exists())
        # The same three in one of them are one.
        plan = self.tasks(*((task, deps, 'api', f'{task}.txt', '') for task, deps in (('a', '-'), ('b', 'a'), ('c', 'b'))), name='one')
        self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', '--collapse-chains')
        self.assertEqual(word(plan / 'tasks/combined/repo.name'), 'api')
        self.scenario({'*.dwarf.1': {'files': {'b.txt': 'b', 'c.txt': 'c'}}})
        self.forge('run', plan)
        self.assertEqual(self.files(self.api, 'forge/one-integration'), ['a.txt', 'b.txt', 'base.txt', 'c.txt'])
        self.assertEqual(self.files(self.web, 'forge/one-integration'), ['base.txt'])

    def test_a_task_that_is_split_stays_in_its_repository_with_all_its_parts(self):
        plan = self.tasks(('d', '-', 'api', 'a.txt,b.txt,d.txt', ''), ('c', 'd', 'web', 'c.txt', ''))
        self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', '--dwarf-low', 'sol')
        (plan / 'converge_window').write_text('9\n')
        self.scenario({**{f'd.qa.{n}': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] d.txt:1 — broken'} for n in (1, 2, 3)},
                       **{f'd.dwarf.{n}': {'content': f'try {n}'} for n in range(1, 9)}})
        self.forge('run', plan, '--retry-failed', 5, code=5)
        parts = self.root / 'parts.md'
        parts.write_text('The split.\n```forge-plan\n%s\n```\n' % json.dumps({'reason': 'two halves', 'tasks': [
            {'id': part, 'deps': deps, 'difficulty': 'low', 'files': [part + '.txt'], 'title': 'Part ' + part, 'approach': '',
             'prompt': f'Do one part. TASK_{part}{CRITERIA}'} for part, deps in (('a', []), ('b', ['a']))]}))
        self.scenario({f'{task}.qa.*': {'reads': ['../web/base.txt']} for task in 'abd'})
        self.env['READS'] = str(self.root / 'reads')
        self.forge('retry', plan, 'd', '--decide', 'split', '--subtasks', parts, '--reason', 'two smaller pieces', '--approved')
        # Its parts are a plan of the api, and whoever reviews one of them finds the web beside it, as the reviewer of the whole does.
        sub = plan / 'tasks/d/sub'
        self.assertEqual((word(sub / 'repo'), (sub / 'repos.tsv').exists()), (word(plan / 'repos/api/repo'), False))
        self.assertEqual((self.root / 'reads').read_text(), 'web\n' * 3)
        for part in 'ab':
            told = (sub / 'tasks' / part / 'dwarf.input').read_text()
            self.assertIn('This task changes `api` alone', told)
            self.assertIn(f'- `web`: {word(plan / "wt_root")}/_integration has all that this run has merged there by now, and `../web` leads to it', told)
        self.assertTrue((plan / 'tasks/d/merged').exists())
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['a.txt', 'b.txt', 'base.txt', 'd.txt'])
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['base.txt'])
        self.forge('run', plan)
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['base.txt', 'c.txt'])
        self.forge('integrate', plan, '--approved')
        self.assertEqual((self.files(self.api), self.files(self.web)), (['a.txt', 'b.txt', 'base.txt', 'd.txt'], ['base.txt', 'c.txt']))

    def test_a_task_that_joins_a_live_run_works_in_the_one_it_names(self):
        plan, go = self.two(deps='-'), self.root / 'go'
        self.scenario({'b.dwarf.1': {'until': str(go)}})
        self.env['FORGE_CONTROL_DOCTOR'] = f'{sys.executable} -c pass'
        said = []
        runner = threading.Thread(target=lambda: said.append(self.run_script('forge-parallel.sh', 'run', plan)))
        runner.start()
        self.addCleanup(runner.join)
        self.addCleanup(go.touch)
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and not (plan / 'tasks/a/merged').exists():
            time.sleep(0.05)
        with open(plan / 'tasks.tsv', 'a') as rows:
            rows.write('c\ta\tlow\tc.txt\tsol\topus\tC\n')
        (plan / 'tasks/c').mkdir()
        (plan / 'tasks/c/prompt.md').write_text('Implement change. TASK_c')
        (plan / 'tasks/c/repo.name').write_text('shop\n')

        def add():
            return subprocess.run([sys.executable, str(ROOT / 'scripts/forge-control.py'), 'add', str(plan), 'c'], env=self.env, text=True,
                                  capture_output=True, timeout=60)
        refused = add()
        self.assertEqual(refused.returncode, 3, refused.stderr)
        self.assertIn("task 'c' is for 'shop' (tasks/c/repo.name), which is no repository of this plan: web, api", refused.stderr)
        (plan / 'tasks/c/repo.name').write_text('api\n')
        joined = add()
        self.assertEqual(joined.returncode, 0, joined.stderr)
        while time.monotonic() < deadline and not (plan / 'tasks/c/merged').exists():
            time.sleep(0.05)
        go.touch()
        runner.join(60)
        self.assertEqual(said[0].returncode, 0, said[0].stdout)
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['a.txt', 'base.txt', 'c.txt'])
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['b.txt', 'base.txt'])

    def test_a_second_reviewer_sees_the_others_too(self):
        plan = self.two(args=('--shadow-qa', 'opus,sol', '--shadow-rate', '1'))
        self.env.update(READS=str(self.root / 'reads'), FORGE_DATASET='on', FORGE_DATA_HOME=str(self.root / 'data'))
        self.scenario({'a.dwarf.1': {'content': 'of the api'}, 'b.qa.1': {'reads': ['../api/a.txt']}, 'b.shadow.*': {'reads': ['../api/a.txt']}})
        self.forge('run', plan)
        self.assertEqual((self.root / 'reads').read_text(), 'of the api\n' * 2)


class PlannerTests(ReposCase):
    def planner_says(self, *replies):
        # A prompt that has the refused reply in it names its tasks: the stand-in takes that call for one about `a`.
        self.scenario({key: {'findings': text, 'verdict': 'none'} for key, text in zip(('change.qa.1', 'a.qa.1'), replies)})

    def reply(self, *tasks):
        return 'The plan.\n```forge-plan\n%s\n```\n' % json.dumps({'tasks': [
            {'id': tid, 'repo': repo, 'deps': list(deps), 'difficulty': 'low', 'files': [files], 'title': 'Add ' + tid, 'approach': '',
             'prompt': f'Implement change. TASK_{tid}{CRITERIA}'} for tid, repo, deps, files in tasks]})

    def auto(self, *args, code=0):
        plan, goal = self.root / 'plan', self.root / 'goal.md'
        goal.write_text('Add a limit to the shop.\n\n- The service answers it.\n- The page shows it.\n')
        said = self.forge('auto', plan, '--repo', self.web, '--repo', self.api, '--goal-file', goal, '--planner', 'sol', '--dwarf', 'sol',
                          '--qa', 'opus', '--explore', '0', '--no-memory', *args, code=code)
        return plan, said

    def test_a_short_goal_is_divided_over_the_repositories_and_runs(self):
        self.planner_says(self.reply(('a', 'api', (), 'a.txt'), ('b', 'web', ('a',), 'b.txt')))
        plan, said = self.auto('--approved')
        # However short the goal is: one task changes one repository.
        self.assertEqual(json.loads((plan / 'plan-gate.json').read_text())['rule'], 'repositories')
        prompt = (plan / 'planner.input').read_text() if (plan / 'planner.input').exists() else (plan / 'planner.prompt').read_text()
        self.assertIn(f'- `web` at `{self.web}` (your working directory)', prompt)
        self.assertIn(f'- `api` at `{self.api}`\n', prompt)
        self.assertEqual([word(plan / 'tasks' / task / 'repo.name') for task in 'ab'], ['api', 'web'])
        # A chain over two repositories stays two tasks.
        self.assertFalse((plan / 'collapsed.json').exists())
        self.assertIn('MERGED', said)
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['a.txt', 'base.txt'])
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['b.txt', 'base.txt'])

    def test_a_reply_that_names_no_repository_of_the_plan_goes_back_once(self):
        (self.api / 'src').mkdir()
        self.commit(self.api, 'src/kept.txt')
        self.planner_says(self.reply(('a', 'shop', (), 'a.txt')), self.reply(('a', 'api', (), 'api/src/a.txt')))
        plan, said = self.auto(code=4)
        self.assertIn("`repo` is 'shop', and the repositories of this plan are web, api", (plan / 'planner.prompt').read_text())
        self.assertIn("api has no folder api/ but 'src': write 'src/a.txt'", said)
        self.assertFalse((plan / 'tasks.tsv').exists())

    def test_without_a_planner_there_is_nobody_to_divide_it(self):
        plan, said = self.auto('--plan', 'never', code=2)
        self.assertIn('needs a planner', said)
        self.assertEqual(self.calls(), [])


def finding(line, tag='', severity='P1'):
    return f'- [{severity}][CONFIRMED] {line} — needs a change elsewhere{" " + tag if tag else ""}'


class FindingTests(ReposCase):
    """The review of b, in the web, asks for a change in the api's a.txt, which is a's file."""

    def test_the_owner_in_the_other_repository_is_waited_for_and_then_the_same_work_is_reviewed_again(self):
        plan = self.two(deps='-')
        self.scenario({'b.qa.1': {'verdict': 'FAIL', 'findings': finding('api/a.txt:1', '{outside=api/a.txt}')},
                       'a.dwarf.1': {'until': str(plan / 'tasks/b/decision.md')}})
        said = self.forge('run', plan)
        self.assertIn('forge: needs you: b NEEDS_DECISION (plan)', said)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3), 'nobody implements b again')
        self.assertTrue((plan / 'tasks/b/merged').exists(), said)
        self.assertRegex((plan / 'tasks/b/qa.input').read_text(), r'\n  - api/a\.txt: changed by a \([0-9a-f]{12}\)\n')
        self.assertIn('put its name in front (`api/path/of/file`)', (plan / 'tasks/b/qa.input').read_text())

    def test_what_nobody_owns_there_is_no_file_for_this_task(self):
        plan = self.two(deps='-')
        # The way the reviewer got there is as good as the name.
        self.scenario({'b.qa.1': {'verdict': 'FAIL', 'findings': finding('../api/base.txt:1', '{outside=../api/base.txt}')}})
        self.forge('run', plan, code=5)
        [item] = json.loads((plan / 'tasks/b/outside.json').read_text())
        self.assertEqual((item['path'], item['owner'], item['repo']), ('api/base.txt', None, 'api'))
        decision = (plan / 'tasks/b/decision.md').read_text()
        self.assertIn('api/base.txt — declared by no task, and this task changes another repository than api', decision)
        self.assertIn('`api` in its tasks/<id>/repo.name', decision)
        self.assertNotIn('files+=', decision)
        # A file of its own repository that has the same name as one of the other's is another file, and nobody's.
        said = self.forge('retry', plan, 'b', '--decide', 'files+=api/base.txt', '--reason', 'r', '--approved', code=3)
        self.assertIn('api/base.txt is in api, and task b changes web', said)
        self.forge('retry', plan, 'b', '--decide', 'files+=a.txt', '--reason', 'r', '--approved')
        self.assertIn('\tb.txt,a.txt\t', (plan / 'tasks.tsv').read_text())


class AfterwardsTests(ReposCase):
    """What a person does with a run between its last task and its landing."""

    def test_a_commit_from_outside_goes_into_the_repository_that_has_it(self):
        plan = self.two()
        self.forge('run', plan, '--verify', 'api=test -f a.txt', '--verify', 'web=test -f b.txt')
        before = {name: word(home / 'accepted.integration') for name, home in (('web', plan), ('api', plan / 'repos/api'))}
        # Made by hand on a branch of the api: nothing says so, and it is a commit of that one alone.
        self.git('checkout', '-q', '-b', 'hand', repo=self.api)
        fix = self.commit(self.api, 'fix.txt', 'a fix\n')
        self.git('checkout', '-q', 'main', repo=self.api)
        said = self.forge('adopt', plan, fix, '--reason', 'a narrow bug')
        self.assertIn('api', said)
        self.assertEqual(word(plan / 'accepted.integration'), before['web'])
        self.assertNotEqual(word(plan / 'repos/api/accepted.integration'), before['api'])
        self.assertIn('fix.txt', self.files(self.api, 'forge/plan-integration'))
        [row] = [line.split('\t') for line in (plan / 'adoptions.tsv').read_text().splitlines()]
        self.assertEqual(row[1:4] + row[8:], [before['api'], word(plan / 'repos/api/accepted.integration'), 'PASS', 'api'])
        # The api's checks ran again on it, and the plan is as good as before.
        self.assertEqual(word(plan / 'verification.status'), 'PASS')
        # On the run's own branch of one of them, `--head` finds which by itself.
        tree = Path(word(plan / 'wt_root')) / '_integration'
        moved = self.commit(tree, 'more.txt', 'more\n')
        self.forge('adopt', plan, '--head', '--reason', 'and one more')
        self.assertEqual(word(plan / 'accepted.integration'), moved)
        # On both it is asked for.
        self.commit(tree, 'x.txt')
        self.commit(Path(word(plan / 'repos/api/wt_root')) / '_integration', 'y.txt')
        said = self.forge('adopt', plan, '--head', '--reason', 'which', code=2)
        self.assertIn('--repo', said)
        self.forge('adopt', plan, '--head', '--reason', 'the api', '--repo', 'api')
        self.forge('adopt', plan, '--head', '--reason', 'the web')
        final = self.forge('review', plan, '--qa', 'opus')
        self.assertIn('PASS', final)
        asked = (sorted(plan.glob('final-review-*'))[-1] / 'qa.input').read_text()
        for path in ('api/a.txt', 'api/fix.txt', 'web/b.txt', 'web/more.txt'):
            self.assertIn(f'+++ b/{path}', asked)
        self.assertIn('a narrow bug', asked)

    def test_work_that_failed_its_review_is_taken_in_its_repository(self):
        plan = self.two()
        self.scenario({'a.qa.*': {'verdict': 'FAIL', 'findings': '- [P1] a.txt:1 it is not enough'}})
        self.forge('run', plan, code=5)
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['base.txt'])
        said = self.forge('accept', plan, 'a', '--reason', 'it is enough', '--approved')
        self.assertIn('a accepted by a human and merged', said)
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['a.txt', 'base.txt'])
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['base.txt'])
        self.forge('run', plan)
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['b.txt', 'base.txt'])
        # Nobody is there to say so: the policy does it, in the repository of the task.
        plan = self.two(name='alone')
        said = self.forge('run', plan, '--on-decision', 'accept', code=5)
        self.assertIn('a: accepted by --on-decision accept', said)
        self.assertEqual(self.files(self.api, 'forge/alone-integration'), ['a.txt', 'base.txt'])

    def test_a_plan_in_several_is_not_put_together_with_another_nor_taken_apart(self):
        plan, other = self.two(), self.tasks(('c', '-', 'web', 'c.txt', ''), name='other')
        self.forge('plan', other, '--repo', self.web, '--no-memory')
        said = self.forge('combine', self.root / 'new', plan, other, code=3)
        self.assertIn('works in several repositories (web api)', said)
        self.assertIn('plan --after', said)
        said = self.forge('split', plan, self.root / 'new', '--tasks', 'b', code=3)
        self.assertIn('its tasks stay together', said)
        self.assertFalse((self.root / 'new').exists())

    def test_the_merge_that_broke_a_check_is_looked_for_in_its_repository(self):
        plan = self.tasks(('a', '-', 'api', 'a.txt', ''), ('b', 'a', 'api', 'b.txt', ''), ('c', 'a', 'web', 'c.txt', ''))
        self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory')
        self.forge('run', plan, '--verify', 'api=test ! -f b.txt', '--verify', 'web=test -f ../api/a.txt', code=5)
        said = self.forge('attribute', plan)
        self.assertIn('api: ', said)
        found = json.loads((plan / 'attribution.json').read_text())
        self.assertEqual((found['repo'], found['culprit'], [merge['id'] for merge in found['merges']]), ('api', 'b', ['a', 'b']))
        said = self.forge('attribute', plan, '--repo', 'web', code=2)
        self.assertIn('web: ', said)

    def test_a_group_is_reviewed_together_in_one_repository(self):
        plan = self.tasks(('a', '-', 'api', 'a.txt', ''), ('b', '-', 'api', 'b.txt', ''), ('c', '-', 'web', 'c.txt', ''),
                          ('d', '-', 'web', 'd.txt', ''))
        self.forge('plan', plan, '--repo', self.web, '--repo', self.api, '--no-memory', '--groups', 'waves', '--group-review')
        groups = [line.split('\t') for line in (plan / 'groups.tsv').read_text().splitlines() if line and not line.startswith('#')]
        self.assertEqual(sorted(row[3] for row in groups), ['a,b', 'c,d'])
        self.forge('run', plan)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (4, 2))
        self.assertEqual(self.files(self.api, 'forge/plan-integration'), ['a.txt', 'b.txt', 'base.txt'])
        self.assertEqual(self.files(self.web, 'forge/plan-integration'), ['base.txt', 'c.txt', 'd.txt'])
        # One written by hand cannot reach over two of them.
        other = self.tasks(('a', '-', 'api', 'a.txt', ''), ('c', '-', 'web', 'c.txt', ''), name='other')
        (other / 'groups.tsv').write_text('g\tgroup\t-\ta,c\tBoth\tBoth are there\n')
        said = self.forge('plan', other, '--repo', self.web, '--repo', self.api, '--no-memory', code=2)
        self.assertIn('member a works in api and member c in web', said)


class ChainTests(ReposCase):
    """A run that follows one in several repositories, and one that follows a run of one."""

    def plan_after(self, name, before, *repos, tasks=(('c', '-', 'web', 'c.txt', ''),), args=(), code=0):
        plan = self.tasks(*tasks, name=name)
        if len(repos) == 1:
            for task, *_ in tasks:
                (plan / 'tasks' / task / 'repo.name').unlink()
        given = [word for repo in repos for word in ('--repo', repo)]
        return plan, self.forge('plan', plan, *given, '--no-memory', '--after', before, *args, code=code)

    def test_what_both_work_in_starts_where_the_one_before_ended(self):
        first = self.two()
        self.forge('run', first)
        ends = {'web': word(first / 'accepted.integration'), 'api': word(first / 'repos/api/accepted.integration')}
        third = self.repository('jobs')
        # Another first repository, one that both have, and one that is new.
        plan, said = self.plan_after('next', first, self.api, self.web, third)
        self.assertIn(f'after: plan (api {ends["api"][:12]}, web {ends["web"][:12]})', said)
        self.assertEqual([word(plan / 'integration.base'), word(plan / 'repos/web/integration.base')], [ends['api'], ends['web']])
        self.forge('run', plan)
        self.assertEqual(self.files(self.web, 'forge/next-integration'), ['b.txt', 'base.txt', 'c.txt'])
        self.assertEqual(self.files(self.api, 'forge/next-integration'), ['a.txt', 'base.txt'])
        self.assertEqual(self.files(third, 'forge/next-integration'), ['base.txt'])
        # A run of one of them alone follows it as well, and what comes after that one goes on in both.
        one, _ = self.plan_after('one', plan, self.web, tasks=(('d', '-', 'web', 'd.txt', ''),))
        self.forge('run', one)
        self.assertEqual(self.files(self.web, 'forge/one-integration'), ['b.txt', 'base.txt', 'c.txt', 'd.txt'])
        self.assertFalse((one / 'repos.tsv').exists())
        last, said = self.plan_after('last', one, self.api, self.web)
        self.assertEqual(word(last / 'repos/web/integration.base'), word(one / 'accepted.integration'))
        self.assertFalse((last / 'integration.base').exists())      # the api: nothing of that run is there
        _plan, said = self.plan_after('none', one, third, code=2)
        self.assertIn('belongs to another repository', said)

    def test_an_integrate_brings_what_the_runs_before_it_left_in_each(self):
        first = self.two()
        self.forge('run', first)
        third = self.repository('jobs')
        plan, _ = self.plan_after('next', first, self.web, self.api, third)
        self.forge('run', plan)
        last, _ = self.plan_after('last', plan, self.web, self.api, third, tasks=(('d', '-', 'web', 'd.txt', ''),))
        self.forge('run', last)
        self.git('checkout', '-q', '--detach', repo=third)      # nothing of any of them is there: it is left alone as it is
        said = self.forge('integrate', last, '--approved')
        self.assertIn('plan \u2192 next \u2192 last', said)
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt', 'c.txt', 'd.txt']])
        self.assertIn('nothing to do', self.forge('integrate', plan, '--approved'))
        self.assertIn('nothing to do', self.forge('integrate', last, '--approved'))

    def test_a_fix_starts_from_a_commit_of_each(self):
        first = self.two()
        self.forge('run', first)
        at = {}
        for name, repo in (('web', self.web), ('api', self.api)):
            self.git('checkout', '-q', '-b', 'merged', repo=repo)
            self.commit(repo, 'mine.txt')
            self.git('merge', '-q', '--no-edit', 'forge/plan-integration', repo=repo)
            at[name] = self.head(repo)
            self.git('checkout', '-q', 'main', repo=repo)
        plan, _ = self.plan_after('fix', first, self.web, self.api, args=('--at', at['web'], '--at', f'api={at["api"]}'))
        self.assertEqual([word(plan / 'integration.base'), word(plan / 'repos/api/integration.base')], [at['web'], at['api']])
        self.assertEqual(word(plan / 'repos/api/after.accepted'), word(first / 'repos/api/accepted.integration'))
        self.forge('run', plan)
        self.assertEqual(self.files(self.web, 'forge/fix-integration'), ['b.txt', 'base.txt', 'c.txt', 'mine.txt'])
        _plan, said = self.plan_after('bad', first, self.web, self.api, args=('--at', self.head(self.api)), code=2)
        self.assertIn('does not have the work of plan plan in it', said)


class LandingTests(ReposCase):
    """The run's work goes into the branches that the person has checked out, in all repositories or in none."""

    def finished(self, deps='a'):
        plan = self.two(deps=deps)
        self.forge('run', plan, '--verify', 'api=test -f a.txt', '--verify', 'web=test -f b.txt && test -f ../api/a.txt')
        self.were = {repo: self.head(repo) for repo in (self.api, self.web)}
        return plan

    def assertNothingMoved(self):
        self.assertEqual({repo: self.head(repo) for repo in (self.api, self.web)}, self.were)

    def result(self, plan):
        return told(sorted(plan.glob('integrate-*'), key=os.path.getmtime)[-1] / 'integrate.result')

    def test_nothing_moves_until_all_of_them_can(self):
        plan = self.finished()
        self.forge('integrate', plan, code=2)                       # not approved
        (self.api / 'a.txt').write_text('mine\n')                   # a file of the person's in the way
        said = self.forge('integrate', plan, '--approved', code=2)
        self.assertIn('a.txt', said)
        (self.api / 'a.txt').unlink()
        for repo in (self.api, self.web):
            (repo / 'base.txt').write_text('changed\n')
        said = self.forge('integrate', plan, '--approved', code=2)
        self.assertIn('api: working tree is dirty', said)
        self.assertIn('web: working tree is dirty', said)           # told at once, not one after the other
        for repo in (self.api, self.web):
            self.git('checkout', '-q', 'base.txt', repo=repo)
        self.assertNothingMoved()
        self.forge('integrate', plan, '--approved')
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt']])
        self.assertEqual([told(plan / 'repos' / name / 'integrated')['state'] for name in ('api', 'web')], ['merged', 'merged'])
        said = self.forge('integrate', plan, '--approved')           # there is nothing left to do
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt']])

    def test_a_conflict_in_one_leaves_the_other_alone(self):
        plan = self.finished()
        self.commit(self.api, 'a.txt')
        self.were[self.api] = self.head(self.api)
        self.forge('integrate', plan, '--approved', code=6)
        self.assertNothingMoved()
        result = self.result(plan)
        self.assertEqual((result['state'], result['repo']), ('conflict', 'api'))
        self.assertEqual((self.git('status', '--porcelain', repo=self.api), self.git('status', '--porcelain', repo=self.web)), ('', ''))

    def test_the_checks_and_the_review_are_of_all_of_them_together(self):
        plan = self.finished()
        (plan / 'repos/api/verify_cmd').write_text('test ! -f a.txt')
        self.forge('integrate', plan, '--approved', code=5)
        self.assertNothingMoved()
        self.assertEqual((self.result(plan)['state'], self.result(plan)['repo']), ('checks', 'api'))
        # What is wrong may be in either: a plan that mends it starts from the two merges that were checked.
        tried = {name: told(next(plan.glob(f'integrate-*/repos/{name}/integrate.result'))) for name in ('api', 'web')}
        self.assertEqual([tried[name]['state'] for name in ('api', 'web')], ['checks', 'held'])
        fix = self.tasks(('c', '-', 'web', 'c.txt', ''), name='fix')
        self.forge('plan', fix, '--repo', self.web, '--repo', self.api, '--no-memory', '--after', plan,
                   *(word for name in tried for word in ('--at', f'{name}={tried[name]["commit"]}')))
        for name, repo, has in (('api', self.api, 'a.txt'), ('web', self.web, 'b.txt')):
            self.assertEqual(self.head(repo, 'forge/fix-integration'), tried[name]['commit'])
            self.assertIn(has, self.files(repo, tried[name]['commit']))
        (plan / 'repos/api/verify_cmd').write_text('test -f a.txt')
        self.env['VERDICT'] = 'FAIL'
        self.forge('integrate', plan, '--approved', '--final-review', 'opus', code=5)
        self.assertNothingMoved()
        self.assertEqual(self.result(plan)['state'], 'review')
        self.env['VERDICT'] = 'PASS'
        self.forge('integrate', plan, '--approved', '--final-review', 'opus')
        asked = max(plan.glob('integrate-*/**/qa.input'), key=os.path.getmtime).read_text()
        self.assertIn('+++ b/api/a.txt', asked)
        self.assertIn('+++ b/web/b.txt', asked)
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt']])

    def test_when_the_second_cannot_be_moved_the_first_goes_back(self):
        plan = self.finished()
        (self.api / '.git/index.lock').write_text('')
        self.forge('integrate', plan, '--approved', code=6)
        self.assertNothingMoved()
        self.assertEqual([self.files(self.api), self.files(self.web)], [['base.txt'], ['base.txt']])
        (self.api / '.git/index.lock').unlink()
        self.forge('integrate', plan, '--approved')
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt']])

    def test_a_landing_that_was_cut_off_goes_on_where_it_was(self):
        plan = self.finished()
        self.git('merge', '-q', '--ff-only', 'forge/plan-integration', repo=self.web)       # the first one has it, and nothing says so
        self.forge('integrate', plan, '--approved')
        self.assertEqual([self.files(self.api), self.files(self.web)], [['a.txt', 'base.txt'], ['b.txt', 'base.txt']])
        self.assertEqual([told(plan / 'repos' / name / 'integrated')['state'] for name in ('api', 'web')], ['merged', 'merged'])
        self.assertEqual(told(plan / 'integrated')['state'], 'merged')


if __name__ == '__main__':
    unittest.main()
