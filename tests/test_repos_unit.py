"""scripts/forge_repos.py: which repositories a run works in, whose a task and a path are, and what their checks say together.

A run in several repositories from its plan to the branches is in test_repos_run.py.
"""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'forge_repos.py'
sys.path.insert(0, str(SCRIPT.parent))
import forge_repos as repos  # noqa: E402

ENV = {**{key: value for key, value in os.environ.items() if not key.startswith('GIT_')}, 'PYTHONDONTWRITEBYTECODE': '1',
       'GIT_AUTHOR_NAME': 'Test', 'GIT_AUTHOR_EMAIL': 'test@example.invalid',
       'GIT_COMMITTER_NAME': 'Test', 'GIT_COMMITTER_EMAIL': 'test@example.invalid'}


def git(folder, *words) -> str:
    return subprocess.run(['git', *words], cwd=folder, env=ENV, check=True, capture_output=True, text=True).stdout.strip()


def repository(folder, *words) -> Path:
    folder.mkdir(parents=True)
    git(folder, 'init', '-q', '-b', 'main', *words)
    commit(folder, 'base.txt', folder.name + '\n')
    return folder


def commit(folder, file, text) -> str:
    (folder / file).parent.mkdir(parents=True, exist_ok=True)
    (folder / file).write_text(text)
    git(folder, 'add', '.')
    git(folder, 'commit', '-qm', file)
    return git(folder, 'rev-parse', 'HEAD')


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.plan = self.root / 'plan'
        self.plan.mkdir()

    def write(self, name, text, plan=None) -> Path:
        file = (plan or self.plan) / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
        return file

    def several(self, *names) -> dict:
        """A plan in these repositories, which are folders alone: whoever asks git is a test of ChoiceTests."""
        folders = {name: self.root / 'shop' / name for name in names}
        for name, folder in folders.items():
            folder.mkdir(parents=True, exist_ok=True)
            home = '' if name == names[0] else f'repos/{name}/'
            self.write(home + 'repo', f'{folder}\n')
            self.write(home + 'wt_root', f'{repos.tree(self.root / "trees", name, name == names[0])}\n')
        self.write('repos.tsv', ''.join(f'{name}\t{folder}\n' for name, folder in folders.items()))
        return folders

    def cli(self, *words, text='') -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, words)], input=text, env=ENV, capture_output=True, text=True)


class ChoiceTests(Case):
    """Which repositories the folders of --repo are, and what the run calls each."""

    def names(self, *folders) -> list:
        return [name for name, _path in repos.choose(folders)[0]]

    def test_a_repository_is_called_what_its_folder_is_and_of_two_alike_the_folder_around_says_which(self):
        api, web, blog = (repository(self.root / name) for name in ('shop/api', 'shop/web', 'blog/API'))
        self.assertEqual(self.names(api, web), ['api', 'web'])
        self.assertEqual(self.names(api, web, blog), ['shop-api', 'web', 'blog-API'])
        other = repository(self.root / 'more/shop/api')
        self.assertEqual(self.names(api, other), ['shop-api', 'shop-api-2'])
        odd = repository(self.root / 'my site (v2)')
        self.assertEqual(self.names(api, odd), ['api', 'my-site-v2'])

    def test_folders_of_one_repository_are_one(self):
        api = repository(self.root / 'api')
        (api / 'src').mkdir()
        chosen, notes = repos.choose([api, api])
        self.assertEqual(([Path(path) for _name, path in chosen], notes), ([api], []))
        chosen, notes = repos.choose([api / 'src', api])
        self.assertEqual([Path(path) for _name, path in chosen], [api])
        self.assertIn('the run works in the whole of it', notes[0])

    def test_two_checkouts_of_one_repository_are_refused(self):
        api = repository(self.root / 'api')
        git(api, 'worktree', 'add', '-q', self.root / 'second')
        with self.assertRaisesRegex(repos.Refused, 'two checkouts of one repository'):
            repos.choose([api, self.root / 'second'])

    def test_what_is_no_repository_is_refused_and_so_are_too_many(self):
        api, web = repository(self.root / 'api'), repository(self.root / 'web')
        (self.root / 'plain').mkdir()
        with self.assertRaises(repos.NotOne):
            repos.choose([api, self.root / 'plain'])
        with self.assertRaisesRegex(repos.Refused, 'is not a directory'):
            repos.choose([api, self.root / 'nowhere'])
        with mock.patch.object(repos, 'MOST', 1), self.assertRaisesRegex(repos.Refused, 'in 1 repositories at most, and these are 2'):
            repos.choose([api, web])

    def test_repositories_that_name_their_commits_differently_are_refused(self):
        api = repository(self.root / 'api')
        try:
            long = repository(self.root / 'long', '--object-format=sha256')
        except subprocess.CalledProcessError:
            self.skipTest('this git makes no repository with SHA-256')
        with self.assertRaisesRegex(repos.Refused, 'sha1 and sha256'):
            repos.choose([api, long])

    def test_a_plan_takes_other_repositories_until_it_has_run(self):
        api, web, docs = (repository(self.root / name) for name in ('api', 'web', 'docs'))
        repos.store(self.plan, [api, web])
        self.write('repos/web/setup_cmd', 'make\n')
        repos.store(self.plan, [api, web])
        self.assertEqual((self.plan / 'repos/web/setup_cmd').read_text(), 'make\n')     # the same ones: all stays
        repos.store(self.plan, [api, docs])
        self.assertEqual([repo.name for repo in repos.all_of(self.plan)], ['api', 'docs'])
        self.assertFalse((self.plan / 'repos/web').exists())
        repos.store(self.plan, [web])
        self.assertEqual([(repo.name, Path(repo.path)) for repo in repos.all_of(self.plan)], [('', web)])
        self.assertEqual((list((self.plan / 'repos').iterdir()), (self.plan / 'repos.tsv').exists()), ([], False))
        repos.store(self.plan, [api, web])
        self.write('repos/web/accepted.integration', 'abc\n')
        with self.assertRaisesRegex(repos.Refused, 'has run already in'):
            repos.store(self.plan, [api, docs])
        repos.store(self.plan, [api, web])

    def test_the_shell_gets_the_names_and_the_reason(self):
        api, web = repository(self.root / 'api'), repository(self.root / 'web')
        done = self.cli('names', api, web)
        self.assertEqual((done.returncode, [line.split('\t')[0] for line in done.stdout.splitlines()]), (0, ['api', 'web']))
        done = self.cli('set', self.plan, api, self.root / 'nowhere')
        self.assertEqual((done.returncode, done.stdout), (2, ''))
        self.assertIn('is not a directory', done.stderr)
        self.assertEqual(list(self.plan.iterdir()), [])
        self.assertEqual(self.cli('set', self.plan, api, web).returncode, 0)
        self.assertEqual(self.cli('links', self.plan, 'web').stdout, 'api\tapi\n')


class TaskTests(Case):
    """Whose a task is, and that every task has one."""

    def test_a_plan_in_one_repository_knows_no_name(self):
        self.write('repo', f'{self.root}\n')
        self.write('tasks/a/repo.name', 'web\n')
        self.assertEqual(repos.all_of(self.plan), [repos.Repo('', str(self.root), self.plan, self.plan)])
        self.assertEqual((repos.several(self.plan), repos.shown(self.plan), repos.task_name(self.plan, 'a')), (False, [], ''))
        self.assertEqual(repos.files(self.plan, 'a', 'src/a.py,b.py'), 'src/a.py,b.py')
        self.assertEqual(repos.locate(self.plan, 'a', 'web/x.py'), ('', 'web/x.py'))

    def test_a_task_is_in_the_repository_that_it_names_or_in_the_first(self):
        self.several('api', 'web')
        self.write('tasks/page/repo.name', 'web\n')
        self.assertEqual([repos.task_name(self.plan, task) for task in ('page', 'other')], ['web', 'api'])
        self.assertEqual(repos.of_task(self.plan, 'page').home, self.plan / 'repos/web')
        self.assertEqual(repos.files(self.plan, 'page', 'src/a.js,./b.js, .'), 'web/src/a.js,web/b.js,web')
        self.assertEqual(repos.files(self.plan, 'page', '-'), '-')

    def test_a_list_of_repositories_is_read_as_far_as_it_makes_sense(self):
        self.assertEqual([name for name, _path in repos.parsed('api\t/a\nno tab\n../x\t/b\nAPI\t/c\nweb\t\n_all\t/d\ndocs\t/e\n')], ['api', 'docs'])

    def test_every_task_gets_a_repository_or_the_plan_is_refused(self):
        self.several('api', 'web')
        self.write('tasks.tsv', '# id\n' + ''.join(f'{task}\t-\tlow\tx\t-\t-\tT\n' for task in ('a', 'b')))
        self.write('tasks/b/repo.name', 'web\n')
        repos.check(self.plan)
        self.assertEqual((self.plan / 'tasks/a/repo.name').read_text(), 'api\n')
        self.write('tasks/b/repo.name', 'shop\n')
        done = self.cli('check', self.plan)
        self.assertEqual(done.returncode, 2)
        self.assertIn("task 'b' is for 'shop' (tasks/b/repo.name), which is no repository of this plan: api, web", done.stderr)

    def test_a_task_of_another_repository_is_refused_in_a_plan_of_one(self):
        self.write('repo', f'{self.root / "api"}\n')
        self.write('tasks.tsv', 'a\t-\tlow\tx\t-\t-\tT\n')
        self.write('tasks/a/repo.name', 'api\n')
        repos.check(self.plan)
        self.write('tasks/a/repo.name', 'web\n')
        with self.assertRaisesRegex(repos.Refused, 'plan with --repo for each of them'):
            repos.check(self.plan)

    def test_a_task_does_not_hide_a_repository_that_stands_beside_its_own(self):
        api, web = repository(self.root / 'api'), repository(self.root / 'web')
        repos.store(self.plan, [api, web])
        self.write('tasks.tsv', 'api\t-\tlow\tx\t-\t-\tT\n')
        self.write('tasks/api/repo.name', 'web\n')
        with self.assertRaisesRegex(repos.Refused, 'Give the task another id'):
            repos.check(self.plan)
        self.write('tasks/api/repo.name', 'api\n')      # in its own nobody looks for ../api
        repos.check(self.plan)


class PathTests(Case):
    """A path that an agent names is one of its own repository, or of another that it says."""

    def setUp(self):
        super().setUp()
        self.folders = self.several('api', 'web')
        self.write('tasks/page/repo.name', 'web\n')

    def test_a_path_is_its_tasks_own_unless_it_begins_with_the_name_of_another(self):
        self.assertEqual(repos.locate(self.plan, 'page', 'src/cart.js'), ('web', 'src/cart.js'))
        self.assertEqual(repos.locate(self.plan, 'page', './api/src/cart.py'), ('api', 'src/cart.py'))
        self.assertEqual(repos.locate(self.plan, 'page', 'api'), ('api', '.'))
        self.assertEqual(repos.told(self.plan, 'page', 'api/src/cart.py'), 'api/src/cart.py')
        self.assertEqual(repos.told(self.plan, 'page', 'web/src/cart.js'), 'src/cart.js')

    def test_a_folder_of_that_name_in_its_own_repository_is_what_it_means(self):
        (self.folders['web'] / 'api').mkdir()
        self.assertEqual(repos.locate(self.plan, 'page', 'api/client.js'), ('web', 'api/client.js'))
        self.assertEqual(repos.locate(self.plan, 'other', 'web/cart.js'), ('web', 'cart.js'))

    def test_the_whole_path_says_whose_it_is(self):
        kept = self.root / 'trees/_repo-web/_integration/src/a.js'
        self.assertEqual(repos.locate(self.plan, 'other', kept), ('web', 'src/a.js'))
        self.assertEqual(repos.locate(self.plan, 'page', self.folders['api'] / 'src/a.py'), ('api', 'src/a.py'))
        elsewhere = str(self.root / 'elsewhere/a.py')
        self.assertEqual(repos.locate(self.plan, 'page', elsewhere), ('web', elsewhere))

    def test_the_way_out_of_its_own_leads_to_the_one_beside_it(self):
        api, web = repository(self.root / 'src/api'), repository(self.root / 'src/web')
        repos.store(self.plan, [api, web])
        self.assertEqual(repos.locate(self.plan, 'page', '../api/base.txt'), ('api', 'base.txt'))
        self.assertEqual(repos.locate(self.plan, 'page', '../else/base.txt'), ('web', '../else/base.txt'))

    def test_the_subtasks_of_a_task_are_in_its_repository(self):
        sub = self.plan / 'tasks/page/sub'
        self.write('repo', f'{self.folders["web"]}\n', sub)
        self.assertEqual(repos.run_of(sub), (self.plan, 'web'))
        self.assertEqual(repos.run_of(sub / 'tasks/form/sub'), (self.plan, 'web'))
        self.assertEqual(repos.own(sub, 'form'), 'web')
        self.assertEqual(repos.locate(sub, 'form', 'api/src/cart.py'), ('api', 'src/cart.py'))
        self.assertEqual(repos.told(sub, 'form', 'src/cart.js'), 'src/cart.js')
        self.assertEqual(repos.paths(sub), [str(folder) for folder in self.folders.values()])

    def test_the_review_of_the_whole_names_each_file_with_its_repository(self):
        self.assertEqual(repos.placed(self.plan, 'web/src/cart.js'), ('web', 'src/cart.js'))
        self.assertEqual(repos.placed(self.plan, 'src/cart.py'), ('api', 'src/cart.py'))


class CheckTests(Case):
    """What the checks of all of them say together, and where the work is."""

    def said(self, name, word, folder='', **more):
        for part, text in dict(more, status=word).items():
            self.write(f'{folder}repos/{name}/verification.{part}', text + '\n')

    def test_the_run_is_what_its_worst_repository_is(self):
        self.several('api', 'web', 'docs')
        self.assertEqual(repos.join(self.plan), '')
        for words, whole in ((('PASS', 'PASS'), 'PASS'), (('PASS', 'UNVERIFIED'), 'UNVERIFIED'), (('UNVERIFIED', 'FAIL'), 'FAIL'),
                             (('INTERRUPTED', 'STALE'), 'INTERRUPTED')):
            with self.subTest(words=words):
                for name, word in zip(('api', 'web'), words):       # docs has none: nothing merged there
                    self.said(name, word)
                self.assertEqual(repos.join(self.plan), whole)
                self.assertEqual((self.plan / 'verification.status').read_text(), whole + '\n')

    def test_the_record_of_all_says_whose_each_part_is(self):
        self.several('api', 'web')
        self.said('api', 'PASS', log='all green', command='make test', exit='0', commit='abc')
        self.said('web', 'FAIL', log='one red', command='npm test', exit='1', commit='def', flaky='x')
        self.write('verification.stale', 'an older one\n')
        self.assertEqual(self.cli('join', self.plan).stdout, 'FAIL\n')
        self.assertEqual((self.plan / 'verification.log').read_text(), '== api: PASS ==\nall green\n\n== web: FAIL ==\none red\n\n')
        self.assertEqual((self.plan / 'verification.command').read_text(), 'api: make test\nweb: npm test\n')
        self.assertEqual([(self.plan / f'verification.{part}').read_text() for part in ('exit', 'commit', 'flaky')], ['1\n', 'abc\n', 'web: x\n'])
        self.assertFalse((self.plan / 'verification.stale').exists())

    def test_what_an_integrate_checked_is_told_in_its_own_folder(self):
        self.several('api', 'web')
        self.said('web', 'PASS', 'integrate-1/')
        self.assertEqual(self.cli('join', self.plan, self.plan / 'integrate-1').stdout, 'PASS\n')
        self.assertEqual((self.plan / 'integrate-1/verification.status').read_text(), 'PASS\n')
        self.assertFalse((self.plan / 'verification.status').exists())

    def test_a_run_has_landed_once_each_repository_with_work_has_it(self):
        self.several('api', 'web', 'docs')
        for name, home in (('api', ''), ('web', 'repos/web/'), ('docs', 'repos/docs/')):
            self.write(home + 'integration.base', 'base\n')
            self.write(home + 'accepted.integration', 'base\n' if name == 'docs' else f'{name}-tip\n')
        self.assertEqual([repo.name for repo in repos.all_of(self.plan) if repos.changed(repo)], ['api', 'web'])
        self.write('repos/api/integrated', 'target=api-tip\nbranch=main\n')
        self.assertEqual(repos.landed(self.plan), [])
        self.write('repos/web/integrated', 'target=an-earlier-tip\nbranch=main\n')       # more was accepted since
        self.assertEqual(repos.landed(self.plan), [])
        self.write('repos/web/integrated', 'target=web-tip\nbranch=main\n')
        self.assertEqual([(repo.name, record['target']) for repo, record in repos.landed(self.plan)], [('api', 'api-tip'), ('web', 'web-tip')])
        now, then = repos.reviewed(self.plan, {'integration.api': 'api-tip', 'integration.web': 'an-earlier-tip'})
        self.assertEqual((now, then), ('api=api-tip web=web-tip docs=base', 'api=api-tip web=an-earlier-tip docs='))


class WholeTests(Case):
    """All of them as one repository, for the review of the run."""

    def setUp(self):
        super().setUp()
        self.api, self.web = repository(self.root / 'api'), repository(self.root / 'web')
        repos.store(self.plan, [self.api, self.web])
        self.bases = [git(folder, 'rev-parse', 'HEAD') for folder in (self.api, self.web)]

    def whole(self, *tips):
        return repos.whole(self.plan, list(zip(('api', 'web'), self.bases, tips)))

    def test_one_diff_has_the_work_in_each_under_its_name(self):
        tips = commit(self.api, 'src/cart.py', 'x = 1\n'), commit(self.web, 'src/cart.js', 'x = 1\n')
        at, base, tip = self.whole(*tips)
        self.assertEqual(git(at, 'diff', '--name-status', base, tip).splitlines(), ['A\tapi/src/cart.py', 'A\tweb/src/cart.js'])
        self.assertEqual(git(at, 'show', f'{tip}:web/base.txt'), 'web')
        self.assertEqual(self.whole(*tips), (at, base, tip))        # the same work is the same review

    def test_a_later_review_can_show_what_came_since(self):
        first = commit(self.api, 'a.py', '1\n'), self.bases[1]
        at, base, before = self.whole(*first)
        at, again, after = self.whole(first[0], commit(self.web, 'a.js', '1\n'))
        self.assertEqual((base, git(at, 'diff', '--name-only', before, after)), (again, 'web/a.js'))
        self.assertIn(before, git(at, 'log', '-1', '--format=%P', after).split())
        git(self.api, 'reset', '-q', '--hard', self.bases[0])       # and one that went another way has no such line behind it
        at, _base, other = self.whole(commit(self.api, 'b.py', '1\n'), self.bases[1])
        self.assertNotIn(before, git(at, 'log', '-1', '--format=%P', other).split())

    def test_a_commit_that_is_not_there_is_said(self):
        done = self.cli('whole', self.plan, text=f'api\t{self.bases[0]}\t{"0" * 40}\nweb\t{self.bases[1]}\t{self.bases[1]}\n')
        self.assertEqual((done.returncode, done.stdout), (2, ''))
        self.assertIn('is not a commit in', done.stderr)


if __name__ == '__main__':
    unittest.main()
