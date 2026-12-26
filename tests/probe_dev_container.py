"""probe_dev_container.py PROJECT: a whole run in a project that a dev container mounts, with forge's stand-ins for the models.
It goes into tests/ of a throwaway branch."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

import test_script_run as scripted

PROJECT = Path(sys.argv.pop(1))


class Look(scripted.ScriptRunCase):
    def say(self, what, done, *words):
        print('== %s: %s' % (what, done.returncode))
        out = (done.stdout or '') + (getattr(done, 'stderr', '') or '')
        for line in out.splitlines():
            if not words or any(word in line for word in words):
                print('   ' + line[:260])
        return done

    def forge(self, *words, only=()):
        env = dict(self.env)
        return self.say('forge ' + ' '.join(map(str, words)), subprocess.run([str(scripted.ROOT / 'forge'), *map(str, words)], env=env, cwd=self.repo,
                                                                            capture_output=True, text=True), *only)

    def runTest(self):
        shutil.copytree(self.repo, PROJECT, dirs_exist_ok=True)
        self.repo = PROJECT
        print('beside it: %s, may be written: %s' % (sorted(os.listdir(PROJECT.parent))[:30], os.access(PROJECT.parent, os.W_OK)))
        self.git('status')
        plan = self.plan_of(scripted.WRITES_A, with_b=True)
        run = self.say('run', self.run_script('forge-parallel.sh', 'run', plan), 'MERGED', 'worktrees', 'rror', 'enied')
        self.assertEqual(run.returncode, 0, run.stdout)
        print('worktrees in', (plan / 'wt_root').read_text().strip())
        self.forge('worktrees', 'rm', (plan / 'wt_root').read_text().strip() + '/_integration', '--dry-run')
        self.assertEqual(self.say('integrate', self.run_script('forge-parallel.sh', 'integrate', plan, '--approved'), 'ntegrated').returncode, 0)
        self.forge('du')
        self.forge('worktrees', 'rm', (plan / 'wt_root').read_text().strip() + '/_integration', '--branches')
        self.assertEqual(self.forge('runs', 'rm', plan, '--worktrees', '--branches', '--yes').returncode, 0)
        print(self.git('worktree', 'list').decode(), self.git('branch', '-a').decode(), sorted(os.listdir(PROJECT)))


if __name__ == '__main__':
    unittest.main()
