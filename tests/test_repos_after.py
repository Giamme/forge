"""What forge does with a run in several repositories beside its work: hand it over and go on with it, copy it, compare the two,
delete one, and take what its reviews left open to where it belongs. Each of them in every repository of the run.

Real runs with test_forge's stand-in CLIs, in the shop of test_repos_run: `a` works in the api and `b` in the web."""
import contextlib
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import unittest

import test_repos_run as repos
from test_repos_run import word

ROOT = Path(__file__).resolve().parents[1]


class AfterCase(repos.ReposCase):
    def setUp(self):
        super().setUp()
        self.env.update(XDG_STATE_HOME=str(self.root / 'state'))

    def command(self, *args, code=0, stderr=subprocess.STDOUT, **env):
        """`forge <args>`, from a folder that is no repository."""
        done = subprocess.run([str(ROOT / 'forge'), *map(str, args)], cwd=self.root, env={**self.env, **env}, text=True, encoding='utf-8',
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=stderr)
        self.assertEqual(done.returncode, code, done.stdout + (done.stderr or ''))
        return done.stdout

    def asked(self, *args, **env):
        return json.loads(self.command(*args, '--json', stderr=subprocess.PIPE, **env))

    def branches(self, repo, run):
        return sorted(self.git('for-each-ref', '--format=%(refname:short)', f'refs/heads/forge/{run}', f'refs/heads/forge/{run}-integration',
                               repo=repo).split())


class RunTests(AfterCase):
    def at_work(self, plan):
        """The worktree of `a`, as it is while somebody works there: a task that has merged has none."""
        tree = Path(word(plan / 'repos/api/wt_root')) / 'a'
        self.git('worktree', 'add', '-q', str(tree), f'forge/{word(plan / "run_id")}/a', repo=self.api)
        return tree

    def test_a_run_is_handed_over_copied_compared_and_deleted_in_all_its_repositories(self):
        plan = self.two(deps='-')
        self.forge('run', plan, '--verify', 'api=test -f a.txt', '--verify', 'web=test -f b.txt')
        root = Path(word(plan / 'wt_root'))

        # The next session is told of each repository, and of each task the one that it is in.
        report = self.asked('handoff', plan)
        self.assertEqual([(repo['name'], repo['path'], repo['worktree_root'], repo['landed']) for repo in report['run']['repos']],
                         [('web', str(self.web), str(root), None), ('api', str(self.api), str(root / '_repo-api'), None)])
        self.assertEqual(report['run']['repos'][1]['accepted_integration'], self.head(self.api, 'forge/plan-integration'))
        self.assertEqual([(task['id'], task['repo']) for task in report['tasks']], [('a', 'api'), ('b', 'web')])
        self.assertIsNone(report['run']['landed'])
        self.assertIn('integrate', report['next'][-1]['command'])
        text = self.command('handoff', plan)
        self.assertIn(f'  repo api     {self.api}\n    worktrees  {root}/_repo-api\n', text)
        self.assertIn('MERGED          sol  repo api\n', text)

        # One that was at work in the api as its scheduler died is put back there, with what it had written kept.
        tree = self.at_work(plan)
        (plan / 'tasks/a/merged').rename(plan / 'merged.kept')
        (plan / 'tasks/a/status').write_text('RUNNING\n')
        (tree / 'half.txt').write_text('half\n')
        went_on = self.asked('handoff', 'resume', plan, '--harness', 'codex', '--session', 's', FORGE_HANDOFF_NO_START='1')
        self.assertEqual([(row['task'], row['reset']) for row in went_on['recovered']], [('a', True)])
        self.assertIn('half.txt', Path(went_on['recovered'][0]['diff']).read_text())
        self.assertFalse((tree / 'half.txt').exists())
        (plan / 'merged.kept').rename(plan / 'tasks/a/merged')
        (plan / 'tasks/a/status').write_text('PASS\n')

        # A copy with another implementer starts in both from where this one did, whatever came since.
        starts = {repo: self.head(repo) for repo in (self.api, self.web)}
        self.commit(self.api, 'later.txt')
        said = self.command('runs', 'rerun', plan, '--dwarf', 'opus')
        copy = plan.with_name('plan-opus')
        self.assertIn(f'repositories: web ({self.web}), api ({self.api})', said)
        self.assertEqual({repo: self.head(repo, 'forge/plan-opus-integration') for repo in starts}, starts)
        self.assertEqual([word(copy / 'tasks' / task / 'repo.name') for task in 'ab'], ['api', 'web'])
        self.assertEqual(word(copy / 'repos/api/verify_cmd'), 'test -f a.txt')
        self.forge('run', copy)
        self.assertEqual(self.files(self.api, 'forge/plan-opus-integration'), ['a.txt', 'base.txt'])

        # The two side by side: each task's change is measured in its own repository.
        both = self.asked('runs', 'compare', plan, copy)
        self.assertEqual({task: side['tasks'][task]['diff'] for side in (both['a'], both['b']) for task in 'ab'}, {'a': [1, 0], 'b': [1, 0]})
        self.assertEqual(both['summary']['both_merged'], ['a', 'b'])
        self.assertNotIn('different commits', self.command('runs', 'compare', plan, copy))
        alone = self.root / 'alone'
        alone.mkdir()
        for name in ('tasks.tsv', 'run_id', 'integration.base'):
            (alone / name).write_text((copy / name).read_text())
        (alone / 'repo').write_text(f'{self.web}\n')
        self.assertIn('different repositories', self.command('runs', 'compare', plan, alone, code=3))

        # Deleting one takes its worktrees and branches out of both, and leaves the other run's.
        self.at_work(copy)
        gone = self.command('runs', 'rm', copy, '--dry-run', '--worktrees', '--branches', '--no-archive')
        self.assertIn('api:forge/plan-opus/a', gone)
        self.assertTrue(copy.is_dir())
        there = Path(word(copy / 'wt_root'))
        self.assertTrue((there / 'api').exists(), 'the link to the api beside the worktrees of the web')
        done = self.asked('runs', 'rm', copy, '--yes', '--worktrees', '--branches', '--no-archive')
        self.assertEqual({(branch['repo'], branch['name'], branch['deleted']) for branch in done['branches']},
                         {('api', 'forge/plan-opus/a', True), ('api', 'forge/plan-opus-integration', True),
                          ('web', 'forge/plan-opus/b', True), ('web', 'forge/plan-opus-integration', True)})
        self.assertEqual({(tree['repo'], Path(tree['path']).name, tree['removed']) for tree in done['worktrees']},
                         {('api', 'a', True), ('api', '_integration', True), ('web', '_integration', True)})
        self.assertFalse(copy.exists() or there.exists())
        for repo, task in ((self.api, 'a'), (self.web, 'b')):
            self.assertEqual(self.branches(repo, 'plan-opus'), [])
            self.assertEqual(self.branches(repo, 'plan'), ['forge/plan-integration', f'forge/plan/{task}'])
        self.assertTrue((tree / 'a.txt').exists() and (self.api / 'later.txt').exists())

        # Once both branches have it, the next session is told that too.
        self.forge('integrate', plan, '--approved')
        report = self.asked('handoff', plan)['run']
        self.assertEqual([repo['landed']['branch'] for repo in report['repos']], ['main', 'main'])
        self.assertEqual(report['landed'], report['repos'][0]['landed'])
        self.assertIn('    landed in  main, commit ', self.command('handoff', plan))


class RecordTests(AfterCase):
    def events(self, home):
        """{event id: (its repository, kind, name or role or scope, task)} of a store."""
        with contextlib.closing(sqlite3.connect(home / 'dataset' / 'dataset.sqlite')) as db:
            repos = {key: Path(path).name for key, path in db.execute('SELECT repo, path FROM repos')}
            rows = db.execute('SELECT rid, repo, kind, task, data FROM events').fetchall()
        self.data = {rid: json.loads(data) for rid, *_rest, data in rows}
        return {rid: (repos.get(repo), kind, next((self.data[rid][key] for key in ('name', 'role', 'scope') if self.data[rid].get(key)), None), task)
                for rid, repo, kind, task, _data in rows}

    def test_the_records_and_the_space_of_a_run_are_told_apart_by_repository(self):
        home = self.root / 'data'
        self.env.update(FORGE_DATA_HOME=str(home), FORGE_DATASET='on', FORGE_OUTCOMES='off')
        plan = self.two(deps='-')
        self.forge('run', plan, '--verify-lane', 'api=unit=test -f a.txt', '--verify-lane', 'web=unit[retries=1]=test -f b.txt',
                   '--verify-lane', 'web=beside=test -f ../api/base.txt')
        # A lane is a check of its own repository.
        self.assertEqual({path.name for path in (plan / 'verify.d').iterdir()}, {'unit', 'beside'})
        self.assertEqual((plan / 'repos/api/verify.d/unit').read_text(), 'test -f a.txt\n')
        self.assertEqual((word(plan / 'repos/web/verification.status'), word(plan / 'verification.status')), ('PASS', 'PASS'))
        self.assertIn('api: unit: test -f a.txt', word(plan / 'verification.command'))
        self.forge('integrate', plan, '--approved')

        events = self.events(home)
        for repo, task in (('api', 'a'), ('web', 'b')):
            own = {entry[1:] for entry in events.values() if entry[0] == repo}
            for entry in (('attempt', None, task), ('event', 'merge', task), ('dispatch', 'dwarf', task), ('dispatch', 'qa', task),
                          ('verification', 'run', None), ('verification', 'integrate', None), ('event', 'integrate_advanced', None)):
                self.assertIn(entry, own, repo)
            self.assertNotIn({'a': 'b', 'b': 'a'}[task], {entry[2] for entry in own})
        [made] = [self.data[rid] for rid, entry in events.items() if entry[1] == 'plan']
        self.assertEqual({task: row['repo'] for task, row in made['tasks'].items()}, {'a': 'api', 'b': 'web'})
        self.assertEqual(set(made['repos']), {'api', 'web'})
        self.assertEqual({self.data[rid]['command_source'] for rid, entry in events.items() if entry[1] == 'verification'}, {'lanes:plan'})

        # Read back from the files later, the same facts have the same ids.
        self.command('dataset', 'import', plan, '--include-temp', FORGE_DATA_HOME=str(self.root / 'second'))
        again = self.events(self.root / 'second')
        self.assertEqual({rid: entry for rid, entry in again.items() if events.get(rid) != entry}, {})
        self.assertEqual({entry[0] for entry in again.values() if entry[1] == 'attempt'}, {'api', 'web'})
        # What became of the lines, in both branches.
        found = self.command('dataset', 'outcomes', '--horizon-days', '0', '--include-temp', '--repo', self.api, '--repo', self.web)
        self.assertIn('recorded 2 survival outcome(s)', found)
        self.assertIn('ok                2', found)
        # The project of each repository has the run, with what is that one's (forge-ui's Projects asks for this).
        told = self.asked('dataset', 'history')
        self.assertEqual({(Path(row['repo_path']).name, row['repo'], row['run_id'] == word(plan / 'run_id')) for row in told['runs']},
                         {('api', 'api', True), ('web', 'web', True)})
        # Where each worktree was is what its own event says, never guessed from an attempt.
        told = self.asked('dataset', 'worktrees')
        self.assertEqual(told['attempts'], [])
        folder = Path(word(plan / 'wt_root'))
        self.assertEqual({(re.sub(r'(_candidate-)\d+$', r'\1N', Path(row['path']).relative_to(folder).as_posix()), Path(row['repo_path']).name)
                          for row in told['events']},
                         {('b', 'web'), ('_integration', 'web'), ('_candidate-N', 'web'),
                          ('_repo-api/a', 'api'), ('_repo-api/_integration', 'api'), ('_repo-api/_candidate-N', 'api')})

        # Its folder of worktrees counts once, and the part of the api when that one is asked for.
        folder = Path(word(plan / 'wt_root')).resolve()
        for args, where in ((('--all',), [folder]), (('--repo', self.web), [folder]), (('--repo', self.api), [folder / '_repo-api'])):
            told = self.asked('du', *args)
            self.assertEqual([Path(entry['path']).resolve() for entry in told['worktrees']], where)
            self.assertEqual([Path(run['path']).resolve() for run in told['runs']], [plan.resolve()])
            self.assertEqual({Path(path).name for path in told['runs'][0]['repos']}, {'api', 'web'})
        # Its worktrees are found again, each with its own repository, where forge's list of places is lost.
        def places(*args):
            return subprocess.run([sys.executable, str(ROOT / 'scripts/forge_locations.py'), *args], env=self.env, text=True, check=True,
                                  stdout=subprocess.PIPE).stdout
        def trees():  # noqa: E306
            return {(Path(place['path']).name, Path(place['checkout']).name) for place in json.loads(places('list', '--json'))
                    if place['kind'] == 'worktree'}
        both = {('_integration', 'web'), ('_integration', 'api')}
        self.assertEqual(trees(), both)
        (Path(self.env['XDG_CONFIG_HOME']) / 'forge/locations.jsonl').unlink()
        places('import', '--force')
        self.assertEqual(trees(), both)


class FindingTests(AfterCase):
    """Both reviews let small things go: a's in the api, and b's one in its own web and one in the api."""

    def setUp(self):
        super().setUp()
        for repo in (self.api, self.web):
            self.git('remote', 'add', 'origin', f'git@github.com:shop/{repo.name}.git', repo=repo)
        self.scenario({'a.qa.1': {'findings': '- [P3][CONFIRMED] a.txt:1 — The limit has no unit.', 'verdict': 'FAIL'},
                       'b.qa.1': {'findings': '- [P3][CONFIRMED] b.txt:1 — The label is lower case.\n'
                                              '- [P3][CONFIRMED] api/base.txt:1 — The api does not say its version.', 'verdict': 'FAIL'},
                       'change.qa.*': {'findings': '- S1: FIXED', 'verdict': 'PASS'}})

    def test_what_a_review_left_open_belongs_to_the_repository_that_it_is_in(self):
        plan = self.two(deps='-')
        self.forge('run', plan, '--qa-threshold', 'P2')
        listed = self.asked('issues', plan, '--offline')
        self.assertEqual([(repo['name'], repo['repo']) for repo in listed['repos']], [('web', 'shop/web'), ('api', 'shop/api')])
        found = {(item['repo'], item['file'], item['task']): item for item in listed['findings']}
        self.assertEqual(set(found), {('web', 'b.txt', 'b'), ('api', 'base.txt', 'b'), ('api', 'a.txt', 'a')})
        self.assertEqual(sorted(draft['repo'] for draft in listed['drafts']), ['api', 'api', 'web'])
        # As the api's own repository lists it, with the same fingerprints.
        own = self.asked('issues', self.api, '--all-runs', '--offline')
        self.assertEqual({item['fp'] for item in own['findings']}, {item['fp'] for (repo, *_), item in found.items() if repo == 'api'})
        self.assertEqual(own['repo'], 'shop/api')
        # One task alone, and one finding alone: nothing says that another repository misses it.
        self.assertEqual({item['repo'] for item in self.asked('issues', plan / 'tasks/a', '--offline')['findings']}, {'api'})
        label = found['web', 'b.txt', 'b']['fp']
        only = self.asked('issues', plan, '--offline', '--only', label)
        self.assertEqual(([item['fp'] for item in only['findings']], only['notes']), ([label], []))
        # A mark is kept where the finding is.
        self.command('issues', plan, '--dismiss', found['api', 'base.txt', 'b']['fp'], '--reason', 'known')
        self.assertEqual([item['file'] for item in self.asked('issues', self.api, '--all-runs', '--offline')['findings'] if item['dismissed']], ['base.txt'])
        self.assertEqual(self.asked('issues', self.web, '--all-runs', '--offline')['summary']['dismissed'], 0)

    def test_a_sweep_mends_each_in_its_own_repository(self):
        plan = self.two(deps='-')
        said = self.forge('run', plan, '--qa-threshold', 'P2', '--sweep', 'P3')
        swept = [line.split('\t') for line in (plan / 'tasks.tsv').read_text().splitlines() if line.startswith('sweep-')]
        self.assertEqual(sorted((word(plan / 'tasks' / row[0] / 'repo.name'), row[3]) for row in swept),
                         [('api', 'a.txt'), ('api', 'base.txt'), ('web', 'b.txt')])
        self.assertIn('api/base.txt (implementer sol', said)
        self.assertIn('3 fix task(s), 3 of 3 finding(s) fixed; 0 left for forge issues', said)
        self.assertEqual(self.asked('issues', plan, '--offline')['drafts'], [])
        merged = [line for line in self.git('log', '--format=%s', 'forge/plan-integration', repo=self.api).splitlines() if 'merge sweep-' in line]
        self.assertEqual(len(merged), 2)


if __name__ == '__main__':
    unittest.main()
