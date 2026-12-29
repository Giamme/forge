"""A project of which only some folders are checked out (`git sparse-checkout`), as very large ones often are. The worktrees that forge
makes of it are like it, since git 2.36. There git passes over a change in a folder that is not checked out, and stops at a new file in
one: a task was merged without a part of its work, or ended as ERROR, and nobody was told why. Before 2.36 they are whole."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import test_script_run as scripted
from test_review_links import ARTIFACT_SH, BASH, ENV_SH

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
CHANGES = '''echo new > a.txt
mkdir -p docs other
git show HEAD:docs/guide.md > docs/guide.md
echo more >> docs/guide.md
echo new > other/new.txt
rm src/old.txt
'''
CHANGED = ['A\ta.txt', 'M\tdocs/guide.md', 'A\tother/new.txt', 'D\tsrc/old.txt']


def with_folders(repo, git):
    """Files in three folders, of which only `src` is checked out from here on."""
    for name in ('src/code.txt', 'src/old.txt', 'docs/guide.md', 'docs/kept.md', 'other/data.txt'):
        (repo / name).parent.mkdir(exist_ok=True)
        (repo / name).write_text('%s\n' % name)
    git('add', '-A')
    git('commit', '-qm', 'three folders')
    git('sparse-checkout', 'set', 'src')


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_') + '_for_sparse', SCRIPTS / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class RunTests(scripted.ScriptRunCase):
    def run_of(self, *rows):
        """A run of tasks (id, dependencies, files, script or model, the script); returns the plan and what the run said."""
        p = self.root / 'plan'
        for name, after, files, who, body in rows:
            (p / 'tasks' / name).mkdir(parents=True)
            (p / 'tasks' / name / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + name)
            if body:
                (p / 'tasks' / name / 'run').write_text('#!/bin/sh\n' + body)
                (p / 'tasks' / name / 'run').chmod(0o755)
        (p / 'tasks.tsv').write_text(''.join('%s\t%s\tlow\t%s\t%s\topus\t%s\n' % (name, after, files, who, name) for name, after, files, who, _ in rows))
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p, self.run_script('forge-parallel.sh', 'run', p)

    def test_a_tasks_work_counts_in_a_folder_that_is_not_checked_out_too(self):
        with_folders(self.repo, self.git)
        self.assertFalse((self.repo / 'docs').exists())
        p, r = self.run_of(('a', '-', 'a.txt,docs/guide.md,other/new.txt,src/old.txt', 'script', CHANGES + 'echo early > other/later.txt\n'),
                           ('b', 'a', 'b.txt,other/later.txt', 'sol', ''))                 # an edit of a later task's file is dropped
        self.assertEqual(r.returncode, 0, r.stdout)
        branch = 'forge/plan-integration'
        self.assertEqual(self.git('diff', '--name-status', 'HEAD', branch).decode().splitlines(), sorted(CHANGED + ['A\tb.txt'], key=lambda line: line[2:]))
        self.assertEqual(self.git('show', branch + ':docs/guide.md'), b'docs/guide.md\nmore\n')
        self.assertIn('+more', self.read(p, 'qa.input'))                     # the reviewer has seen it
        whole = self.git('-C', str(Path((p / 'wt_root').read_text().strip()) / '_integration'), 'ls-files', '-t', 'docs/kept.md').decode()[:1] == 'H'
        self.assertEqual('git sparse-checkout add FOLDER' in self.read(p, 'dwarf.input', 'b'), not whole)
        # The user's own checkout stays as it is: these folders are not checked out there, and nothing is changed.
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.git('status', '--porcelain'), (self.repo / 'docs').exists(), (self.repo / 'src' / 'old.txt').exists()), (b'', False, False))
        self.assertEqual(self.git('show', 'HEAD:other/new.txt'), b'new\n')

    def test_a_task_whose_changes_git_cannot_take_up_says_why(self):
        p, r = self.run_of(('a', '-', 'a.txt', 'script', 'echo new > a.txt\ngit init -q made\necho x > made/x\n'))
        self.assertEqual((r.returncode, self.status(p)), (5, 'ERROR'), r.stdout)
        self.assertEqual(self.read(p, 'task.out').splitlines()[-1], 'forge: a: git could not take up its changes — see %s' % (p / 'tasks' / 'a' / 'changes.out'))
        self.assertIn("'made/'", self.read(p, 'changes.out'))


class WholeTreeTests(unittest.TestCase):
    """forge_tree, the fingerprint of a check, the saved work of a stopped run and a capture each go by a copy of the index."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo, self.at = Path(tmp.name, 'repo'), Path(tmp.name, 'wt')
        self.git('init', '-q', str(self.repo), at=tmp.name)
        with_folders(self.repo, lambda *words: self.git(*words, at=self.repo))
        self.git('worktree', 'add', '-q', '--detach', str(self.at), at=self.repo)
        subprocess.run([BASH, '-c', CHANGES], cwd=self.at, check=True)

    def git(self, *words, at=None, env=None, **more):
        return subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@localhost', *words], cwd=at or self.at, check=True,
                              capture_output=True, text=True, env=env, **more).stdout

    def shell_tree(self):
        said = subprocess.run([BASH, '-c', '. "$1"; . "$2"; forge_tree "$3"', '_', ENV_SH, ARTIFACT_SH, str(self.at)], capture_output=True, text=True)
        self.assertEqual(said.returncode, 0, said.stderr)
        return said.stdout.strip()

    def changed(self, tree):
        return self.git('diff', '--name-status', 'HEAD', tree).splitlines()

    def test_all_of_a_worktree_is_taken_and_what_is_not_checked_out_is_no_deletion(self):
        self.assertEqual(self.changed(self.shell_tree()), CHANGED)
        self.assertEqual(self.changed(load('forge-verify').default_fingerprint(str(self.at)).split()[1]), CHANGED)
        self.assertEqual(self.changed(load('forge-screenshots').snapshot_commit(self.at)), CHANGED)
        patch = self.repo.parent / 'saved.diff'
        load('forge-handoff').save_diff(str(self.at), str(patch))
        self.assertEqual(sorted(line.split()[-1][2:] for line in patch.read_text().splitlines() if line.startswith('diff ')),
                         [line[2:] for line in CHANGED])
        self.assertEqual(self.git('diff', '--cached', '--name-only'), '')     # its own index was left alone

    def test_a_change_that_git_was_told_not_to_look_at_is_seen_all_the_same(self):
        (self.at / 'src' / 'code.txt').write_text('changed\n')
        self.git('update-index', '--assume-unchanged', 'src/code.txt')
        self.assertEqual(self.changed(self.shell_tree()), CHANGED[:3] + ['M\tsrc/code.txt'] + CHANGED[3:])


if __name__ == '__main__':
    unittest.main()
