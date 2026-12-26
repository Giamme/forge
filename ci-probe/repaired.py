"""A reviewer's repair in MSYS2 mode: is it taken, and does a stand-in for git in the test's own folder come in between?

    cd tests && python3 ../ci-probe/repaired.py"""
import os
import shlex
import shutil
import sys
import unittest

sys.path.insert(0, os.getcwd())
import test_solo_stop

MENDS = {'change.qa.1': {'writes': {'change.txt': 'fixed\n'}, 'verdict': 'PASS',
                         'findings': '- [P2][FIXED] change.txt:1 \u2014 it said implemented, now it says fixed {reach=main origin=new evidence=ran}'}}


class Repaired(test_solo_stop.StoppedSoloTests):
    def shows(self, what, run):
        print(f'== {what}: exit {run.returncode}\n{run.stdout[-2500:]}\nchange.txt: {(self.repo / "change.txt").read_text()!r}')
        for name in ('changes.diff', 'repair.out', 'review.out'):
            for one in (self.root / 'solo').rglob(name):
                print(f'-- {one.name}: {one.read_text()[-600:]}')
        print(sorted(str(one.relative_to(self.root / 'solo')) for one in (self.root / 'solo').rglob('*'))[:60], flush=True)

    def test_taken(self):
        self.scenario(MENDS)
        self.shows('with git as it is', self.solo('--review-fixes'))

    def test_taken_through_another_git(self):
        self.scenario(MENDS)
        git, real = self.bin / 'git', shutil.which('git')
        print('the bin folder before:', sorted(os.listdir(self.bin)), 'git is', real, os.path.islink(git), flush=True)
        git.unlink()
        git.write_text('#!/bin/sh\necho "$*" >> %s\nexec %s "$@"\n' % (shlex.quote(str(self.root / 'asked')), shlex.quote(real)))
        git.chmod(0o755)
        print('and after:', sorted(os.listdir(self.bin)), 'bash finds', os.popen(f'PATH={shlex.quote(self.env["PATH"])} bash -c "type git"').read(), flush=True)
        self.shows('with another git before it', self.solo('--review-fixes'))
        asked = (self.root / 'asked')
        print('asked:', len(asked.read_text().splitlines()) if asked.exists() else 'nothing',
              [line[:150] for line in asked.read_text().splitlines() if ' apply' in line][:5] if asked.exists() else '')


if __name__ == '__main__':
    only = unittest.TestSuite([Repaired('test_taken'), Repaired('test_taken_through_another_git')])
    sys.exit(not unittest.TextTestRunner(verbosity=2).run(only).wasSuccessful())
