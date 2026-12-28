"""The links that forge makes. Windows lets a person make a symbolic link only in Developer Mode or as an administrator, and
GitHub's Windows is both: there everything went through, and on people's own computers the final review was missing on its run's
page, `forge issues` found nothing of it, and no change of a running plan could be taken over. This runs on every system."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
sys.path[:0] = [str(SCRIPTS), str(ROOT / 'ui')]
import forge_groups  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_storage  # noqa: E402
from forge_brief import proposals  # noqa: E402
from forge_dataset import importer  # noqa: E402
from forge_ui import reader  # noqa: E402

REFUSED = OSError(22, 'A required privilege is not held by the client')


def script(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), SCRIPTS / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class FolderLinkCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.plan = self.root / 'plan'
        self.plan.mkdir()

    def folder(self, name, **files):
        path = self.plan / name
        path.mkdir(parents=True)
        for leaf, text in files.items():
            (path / leaf).write_text(text)
        return path

    def test_a_link_leads_to_the_newest_and_never_takes_a_folders_place(self):
        first, second, own = self.folder('first', file='1'), self.folder('second', file='2'), self.folder('own', file='mine')
        latest = self.plan / 'latest'
        with mock.patch.object(os, 'symlink', side_effect=REFUSED) if forge_posix.IS_WINDOWS else mock.MagicMock():
            forge_posix.link_folder('first', latest)
            self.assertEqual(((latest / 'file').read_text(), latest.resolve()), ('1', first))
            forge_posix.link_folder(second, latest)
            self.assertEqual(((latest / 'file').read_text(), latest.resolve()), ('2', second))
            with self.assertRaises(OSError):
                forge_posix.link_folder('first', own)
        self.assertEqual(((first / 'file').read_text(), (own / 'file').read_text()), ('1', 'mine'))
        self.assertEqual(sorted(p.name for p in self.plan.iterdir()), ['first', 'latest', 'own', 'second'])

    def test_the_newest_final_review_is_the_one_that_counts(self):
        issues = script('forge-issues')
        words = 'source "$1/forge-lib-env.sh"; source "$1/forge-lib-review.sh"; forge_ensure_python3; SKILL_DIR="$2"; review_publish_latest "$3" "$4"'
        self.assertIsNone(reader._published(reader._Read(self.plan)))
        for name, verdict in (('final-review-100-1', 'PASS'), ('integrate-200-2/final-review', 'FAIL'), ('final-review-300-3', 'PASS')):
            out = self.folder(name, **{'qa.input': 'look', 'qa.last': 'seen', 'verdict': verdict + '\n'})
            done = subprocess.run(forge_proc.bash_cmd('-c', words, 'forge', SCRIPTS.as_posix(), ROOT.as_posix(), self.plan.as_posix(),
                                                      out.as_posix()), capture_output=True, text=True, timeout=60)
            self.assertEqual((done.returncode, done.stderr), (0, ''))
            self.assertEqual(reader._published(reader._Read(self.plan)), str(out))
            self.assertEqual(issues.whole_run_review(self.plan), out)
            self.assertEqual((self.plan / 'final-review.verdict').read_text().strip(), verdict)

    def test_what_a_link_leads_to_is_there_once(self):
        """To Python a junction is a folder like any other: who goes into it counts a review's attempts and sizes twice, and
        a run that has one could not be deleted."""
        review = self.folder('final-review-1-1', **{'qa.last': 'seen', 'verdict': 'PASS'})
        attempt = self.folder('final-review-1-1/attempts/qa-1', **{'metrics.json': '{}', 'qa.log': 'x' * 5000})
        self.folder('tasks/a/attempts/dwarf-1', **{'metrics.json': '{}'})
        runs_rm = script('forge-runs-rm')

        def told():
            report = subprocess.run([sys.executable, SCRIPTS / 'forge-runtime.py', 'report', self.plan], capture_output=True, text=True)
            run = mock.Mock(path=str(self.plan))
            runs_rm.scan(run)
            return (forge_storage.scan(self.plan)['total'], forge_storage.tree_usage(self.plan), run.size, run.estimate,
                    importer.walk_attempts(self.plan), len(json.loads(report.stdout)['attempts']))

        before = told()
        self.assertEqual((before[4], before[5]), ([attempt, self.plan / 'tasks/a/attempts/dwarf-1'], 2))
        latest = self.plan / 'final-review'
        forge_posix.link_folder(review.name, latest)
        self.assertTrue(forge_posix.is_link(latest))
        self.assertFalse(forge_posix.is_link(review) or forge_posix.is_link(self.plan / 'nothing'))
        self.assertEqual(told()[4:], before[4:])
        if forge_posix.IS_WINDOWS:      # a symbolic link has a size of its own
            self.assertEqual(told(), before)
        packed = self.root / 'run.tar.gz'
        self.assertEqual(importer.archive_run(self.plan, packed)['excluded'], ['final-review'])
        with tarfile.open(packed) as tar:
            self.assertEqual([name for name in tar.getnames() if name.startswith('plan/final-review/')], [])
        forge_proc.remove_tree(latest)
        self.assertFalse(os.path.lexists(latest))
        self.assertEqual((review / 'qa.last').read_text(), 'seen')

    def test_the_dependencies_that_a_check_borrows_stay_in_the_project(self):
        fail_first, project = script('forge-fail-first'), self.folder('project', **{'.gitignore': 'node_modules\n'})
        git = lambda *args: subprocess.run(['git', '-c', 'user.name=a', '-c', 'user.email=a@example.invalid', *args], cwd=project,
                                           check=True, capture_output=True, text=True).stdout.strip()
        git('init', '-q')
        for text in ('before', 'after'):
            (project / 'tests').mkdir(exist_ok=True)
            (project / 'tests' / 'test_dep.py').write_text('# %s\nopen("node_modules/dep/index.js").close()\n' % text)
            git('add', '.')
            git('commit', '-qm', text)
        self.folder('project/node_modules/dep', **{'index.js': 'mine'})
        with mock.patch.object(os, 'symlink', side_effect=REFUSED) if forge_posix.IS_WINDOWS else mock.MagicMock():
            told = fail_first.evaluate(project, git('rev-parse', 'HEAD~1'), git('rev-parse', 'HEAD'), '"%s" {files}' % sys.executable, 60, project)
        self.assertEqual([one['with_change']['rc'] for one in told['tests']], [0], told)
        self.assertEqual((project / 'node_modules' / 'dep' / 'index.js').read_text(), 'mine')

    def test_a_folder_of_that_name_is_no_link_to_a_review(self):
        self.folder('final-review', **{'qa.last': 'seen'})
        self.assertIsNone(reader._published(reader._Read(self.plan)))

    def test_a_change_of_the_plan_is_looked_at_without_a_link(self):
        rows = ''.join('%s\t-\tlow\t%s.txt\tsol\topus\tTitle\n' % (task, task) for task in 'abc')
        self.folder('tasks/c', **{'sweep.json': '{}'})
        groups = 'g1\tgroup\t-\t%s\tStore\t-\n'
        with mock.patch.object(os, 'symlink', side_effect=REFUSED):
            proposals._validate_new(self.plan, rows, 6, groups % 'a,b')
            with self.assertRaisesRegex(forge_groups.GroupError, 'member c is a sweep task'):
                proposals._validate_new(self.plan, rows, 6, groups % 'a,c')

    def test_a_link_in_a_submodule_is_the_file_that_git_writes_on_windows(self):
        submodules = script('forge-submodules')
        with mock.patch.object(os, 'symlink', side_effect=REFUSED):
            with mock.patch.object(submodules.forge_posix, 'IS_WINDOWS', True):
                submodules.make_link('sub/a.txt', str(self.plan / 'link'))
            with mock.patch.object(submodules.forge_posix, 'IS_WINDOWS', False), self.assertRaises(OSError):
                submodules.make_link('sub/a.txt', str(self.plan / 'other'))
        self.assertEqual((self.plan / 'link').read_bytes(), b'sub/a.txt')
        self.assertFalse((self.plan / 'other').exists())

    def test_who_makes_a_symbolic_link_has_another_way_too(self):
        """The five that may: link_folder and make_link above, a skill's folder (then a junction, then a copy), Node's own archive for
        macOS and Linux, and the links among a server's packages (a junction or a copy on Windows). Anybody else takes
        forge_posix.link_folder."""
        may = {'forge_posix.py', 'forge-submodules.py', 'forge_skillset.py', 'forge-dash-build.py', 'forge_packages.py'}
        found = {path.name for folder in (SCRIPTS, ROOT / 'ui' / 'forge_ui') for path in folder.rglob('*')
                 if path.suffix in ('.py', '.sh') and re.search(r'\bos\.symlink\(|\.symlink_to\(', path.read_text(encoding='utf-8'))}
        self.assertEqual(found, may)


if __name__ == '__main__':
    unittest.main()
