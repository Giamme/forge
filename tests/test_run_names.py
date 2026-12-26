"""A run has a name of its own. It comes from its plan's folder, and the run's branches and worktrees come from it: a second run of one
name went on from the first one's work, in its worktrees. Scripted tasks (tests/test_script_run.py), so that no implementer is needed.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
from pathlib import Path
import shutil
import subprocess

import test_script_run as scripted


class NameTests(scripted.ScriptRunCase):
    def plan(self, folder, repo, body, *flags):
        """A plan with one scripted task, `a`, that writes `file`. Returns what `plan` printed."""
        run = folder / 'tasks' / 'a' / 'run'
        run.parent.mkdir(parents=True)
        (folder / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tscript\topus\tA\n')
        (run.parent / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_a')
        run.write_text('#!/bin/sh\n' + body)
        run.chmod(0o755)
        planned = self.run_script('forge-parallel.sh', 'plan', folder, '--repo', repo, '--no-memory', *flags)
        self.assertEqual(planned.returncode, 0, planned.stdout)
        return planned.stdout

    def run_of(self, folder, ends=0):
        ran = self.run_script('forge-parallel.sh', 'run', folder)
        self.assertEqual(ran.returncode, ends, ran.stdout)
        return ran.stdout

    def name(self, folder):
        return (folder / 'run_id').read_text().strip()

    def of(self, repo, *words):
        return subprocess.run(['git', *words], cwd=repo, env=self.env, capture_output=True, text=True, check=True).stdout.strip()

    def files(self, repo, branch):
        return self.of(repo, 'ls-tree', '--name-only', branch).split()

    def test_a_plan_made_again_in_a_folder_of_the_same_name_begins_anew(self):
        """As in /tmp, which a restart empties, while the first run's branches and worktrees are still there."""
        plan = self.root / 'forge-auth'
        self.assertNotIn('an earlier run', self.plan(plan, self.repo, 'echo first > a.txt\nexit 3\n'))
        self.assertEqual(self.name(plan), 'auth')
        self.run_of(plan, ends=5)
        kept = Path((plan / 'wt_root').read_text().strip()) / 'a' / 'a.txt'
        before = self.of(self.repo, 'rev-parse', 'forge/auth-integration')
        shutil.rmtree(plan)
        (self.repo / 'later.txt').write_text('later\n')
        self.git('add', '.')
        self.git('commit', '-qm', 'later work of the user')

        self.assertIn('an earlier run is named auth: this one is auth-2', self.plan(plan, self.repo, 'echo second > a.txt\n'))
        self.run_of(plan)
        self.assertEqual(self.name(plan), 'auth-2')
        self.assertIn('later.txt', self.files(self.repo, 'forge/auth-2-integration'))
        self.assertEqual(self.of(self.repo, 'rev-parse', 'forge/auth-integration'), before)
        self.assertEqual(kept.read_text(), 'first\n')           # what the first run's failed task had left
        # The plan has run: it keeps its name, whatever happens to it next, also one that a forge of before October 2026 began.
        (plan / 'integration.base').unlink()
        self.run_script('forge-parallel.sh', 'plan', plan, '--no-memory')
        self.run_of(plan)
        self.assertEqual(self.name(plan), 'auth-2')

    def test_two_plans_of_one_name_in_projects_side_by_side_are_two_runs(self):
        """Their worktrees stand in one folder. Both plans are there before either runs, after a dry run as the guides have it."""
        other = self.root / 'other'
        subprocess.run(['git', 'clone', '-q', str(self.repo), str(other)], check=True, env=self.env, capture_output=True)
        plans = [self.root / where / 'forge-auth' for where in ('one', 'two')]
        for plan, repo, word in zip(plans, (self.repo, other), ('first', 'second')):
            self.plan(plan, repo, f'echo {word} > a.txt\n')
            self.assertEqual(self.run_script('forge-parallel.sh', 'run', plan, '--dry-run').returncode, 0)
        self.run_of(plans[0])
        tip = self.of(self.repo, 'rev-parse', 'forge/auth-integration')
        self.assertIn('an earlier run is named auth: this one is auth-2', self.run_of(plans[1]))
        self.assertEqual([self.name(plan) for plan in plans], ['auth', 'auth-2'])
        self.assertEqual(self.of(other, 'show', 'forge/auth-2-integration:a.txt'), 'second')
        self.assertEqual(self.of(self.repo, 'show', 'forge/auth-integration:a.txt'), 'first')
        self.assertEqual(self.of(self.repo, 'rev-parse', 'forge/auth-integration'), tip)

    def test_a_plan_after_another_one_takes_a_free_name_too(self):
        first, second = self.root / 'forge-one', self.root / 'forge-two'
        self.plan(first, self.repo, 'echo first > a.txt\n')
        self.run_of(first)
        self.git('branch', 'forge/two-integration')             # an earlier run's, somewhere else in the history
        self.plan(second, self.repo, 'echo second >> a.txt\n', '--after', first)
        self.assertEqual(self.name(second), 'two-2')
        self.run_of(second)
        self.assertEqual(self.of(self.repo, 'show', 'forge/two-2-integration:a.txt'), 'first\nsecond')


if __name__ == '__main__':
    import unittest
    unittest.main()
