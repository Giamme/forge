"""A git that is killed while it makes a worktree leaves one that looks whole and is not: forge_worktree_half tells it from
the others, and forge_worktree_add makes it anew. The runs that go on after such a kill are in test_group_schedule."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from test_review_links import ARTIFACT_SH, BASH, ENV_SH, _to_bash_path as to_bash


class HalfMadeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.repo = self.root / 'repo'
        self.git('init', '-q', str(self.repo), cwd=self.root)
        (self.repo / 'kept.txt').write_text('kept\n')
        self.git('add', '-A')
        self.git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-qm', 'one file')

    def git(self, *args, cwd=None):
        return subprocess.run(['git', *args], cwd=cwd or self.repo, check=True, capture_output=True, text=True).stdout

    def bash(self, call):
        return subprocess.run([BASH, '-c', 'source "%s"; source "%s"; %s' % (to_bash(ENV_SH), to_bash(ARTIFACT_SH), call)],
                              cwd=self.root, capture_output=True, text=True)

    def half(self, wt):
        done = self.bash('forge_worktree_half "%s" "%s"' % (to_bash(self.repo), to_bash(wt)))
        self.assertIn(done.returncode, (0, 1), done.stderr)
        return done.returncode == 0

    def worktree(self, wt):
        """A whole worktree; returns the folder in which git keeps what it knows of it."""
        self.git('worktree', 'add', '-q', '--detach', str(wt))
        return (wt / (wt / '.git').read_text().split('gitdir: ', 1)[1].strip()).resolve()

    def cut_short(self, wt):
        """What a `git worktree add` leaves that was killed in the middle of its checkout."""
        admin = self.worktree(wt)
        (admin / 'index').rename(admin / 'index.lock')
        (admin / 'locked').write_text('initializing\n')       # in the user's language
        (wt / 'kept.txt').unlink()
        return admin

    def test_a_whole_one_is_never_taken_for_half_made_not_even_when_it_is_locked_or_its_folder_is_gone(self):
        wt = self.root / 'run' / 'a'
        self.assertFalse(self.half(wt))                       # nothing there yet
        self.worktree(wt)
        self.assertFalse(self.half(wt))
        self.git('worktree', 'lock', '--reason', 'on a usb disk', str(wt))
        self.assertFalse(self.half(wt))
        shutil.rmtree(wt)
        self.assertFalse(self.half(wt))

    def test_a_half_made_one_is_made_anew_and_the_task_of_the_same_name_in_another_run_is_left_alone(self):
        wt, other = self.root / 'run' / 'a', self.root / 'other' / 'a'
        self.worktree(other)
        self.git('worktree', 'lock', str(other))
        admin = self.cut_short(wt)
        self.assertEqual((self.half(wt), self.half(other)), (True, False))
        gitdir = (admin / 'gitdir').read_bytes()
        (admin / 'gitdir').write_bytes(Path(os.path.relpath(wt / '.git', admin)).as_posix().encode() + b'\n')   # worktree.useRelativePaths
        self.assertEqual((self.half(wt), self.half(other)), (True, False))
        for lost in (b'', b'\0' * 60):                        # the power went before what git had written was on the disk
            (wt / '.git').unlink()                            # git hides it on Windows, and no hidden file is written over there
            (wt / '.git').write_bytes(lost)
            (admin / 'gitdir').write_bytes(lost)
            self.assertTrue(self.half(wt))
        (admin / 'gitdir').write_bytes(gitdir)
        shutil.rmtree(wt)                                     # cleared away by hand: git keeps the place
        wt.parent.mkdir(exist_ok=True)
        self.assertTrue(self.half(wt))
        made = self.bash('forge_worktree_add "%s" "%s" --detach HEAD' % (to_bash(self.repo), to_bash(wt)))
        self.assertEqual(made.returncode, 0, made.stderr)
        self.assertFalse(self.half(wt))
        self.assertEqual((wt / 'kept.txt').read_text(), 'kept\n')
        self.assertEqual(self.git('status', '--porcelain', cwd=wt), '')
        self.assertTrue((other / 'kept.txt').exists())

    def test_git_forgets_the_one_that_is_named_and_no_other_whose_folder_is_out_of_sight(self):
        """A person's worktree on a disk that is not plugged in, or on the computer around a container, is there again tomorrow."""
        mine, ours = self.root / 'mine', self.root / 'run' / 'a'
        kept, admin = self.worktree(mine), self.worktree(ours)
        mine.rename(self.root / 'away')
        call = 'forge_worktree_forget "%s" "%s"' % (to_bash(self.repo), to_bash(ours))
        self.assertEqual(self.bash(call).returncode, 0)
        self.assertTrue(admin.exists() and (ours / 'kept.txt').exists())        # it is there, so it stays
        shutil.rmtree(ours)
        (admin / 'locked').write_text('kept by hand\n')
        self.assertEqual((self.bash(call).returncode, admin.exists()), (0, True))
        (admin / 'locked').unlink()
        self.assertEqual(self.bash(call).returncode, 0)
        self.assertEqual((admin.exists(), kept.exists()), (False, True))
        (self.root / 'away').rename(mine)
        self.assertEqual(self.git('status', '--porcelain', cwd=mine), '')


if __name__ == '__main__':
    unittest.main()
