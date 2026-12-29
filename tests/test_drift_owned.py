"""Drift into a file a later task owns is dropped before the merge (#276).

Two page tasks ran the build and each committed its partial index.html, a file the assemble task that depends on
both declares. The second merge conflicted and the plan stopped. Now the edit is restored to the task's base before
the diff is captured, recorded in drift.dropped, named in the review prompt and in the run summary.

Run cases drive forge-parallel.sh with the fake agent CLI from test_forge.py, as test_prompt_drift.py does."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import subprocess
import unittest
from pathlib import Path

import test_forge as fixtures


class DriftIntoOwnedFileTests(unittest.TestCase):
    def setUp(self):
        fixtures.ForgeTests.setUp(self)

    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario

    def plan_of(self, rows):
        """rows: (id, deps, files). Each prompt names TASK_<id>, so the fake implementer writes <id>.txt."""
        p = self.root / 'plan'
        p.mkdir()
        (p / 'tasks.tsv').write_text(''.join(f'{i}\t{d}\tlow\t{f}\tsol\topus\t{i.upper()}\n' for i, d, f in rows))
        for i, _, _ in rows:
            t = p / 'tasks' / i
            t.mkdir(parents=True)
            (t / 'prompt.md').write_text(f'Implement change. TASK_{i}\n`node build.js` writes index.html; run it to test.\n')
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def integration(self, p, name):
        wt = Path((p / 'wt_root').read_text().strip()) / '_integration'
        return subprocess.run(['git', 'show', 'HEAD:' + name], cwd=wt, env=self.env, text=True,
                              capture_output=True).stdout

    def summary_line(self, out, task):
        return next(x for x in out.splitlines() if x.strip().startswith(task + ' ') and 'index.html' in x)

    def test_two_siblings_that_commit_the_assemble_file_both_merge(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('b', '-', 'b.txt'), ('c', 'a,b', 'c.txt,index.html')])
        self.scenario({'a.dwarf.1': {'files': {'index.html': 'core + a\n'}},
                       'b.dwarf.1': {'files': {'index.html': 'core + b\n'}},
                       'c.dwarf.1': {'files': {'index.html': 'core + a + b\n'}}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        for t in ('a', 'b', 'c'):
            self.assertTrue((p / 'tasks' / t / 'merged').exists(), t + '\n' + r.stdout)
        self.assertEqual(self.integration(p, 'index.html'), 'core + a + b\n')
        for t in ('a', 'b'):
            tdir = p / 'tasks' / t
            self.assertEqual((tdir / 'drift.dropped').read_text(), 'index.html\tc\n')
            self.assertFalse((tdir / 'drift.txt').exists())             # nothing undeclared is left in the diff
            self.assertNotIn('index.html', (tdir / 'committed.diff').read_text())
            qa = (tdir / 'qa.input').read_text()
            self.assertIn('Dropped from this diff', qa)
            self.assertIn('index.html (owned by c)', qa)
            self.assertIn('dropped its edit of file(s) a later task owns: index.html (owned by c)',
                          (tdir / 'task.out').read_text())
            line = self.summary_line(r.stdout, t)
            self.assertIn('index.html (dropped: owned by c)', line)
            self.assertNotIn('named in the brief', line)
        self.assertFalse((p / 'tasks/c/drift.dropped').exists())

    def test_a_transitive_owner_counts_and_a_file_in_the_base_is_restored(self):
        (self.repo / 'index.html').write_text('shipped\n')
        self.git('add', 'index.html')
        self.git('commit', '-qm', 'page')
        p = self.plan_of([('a', '-', 'a.txt'), ('b', 'a', 'b.txt'), ('c', 'b', 'c.txt,./index.html')])
        self.scenario({'a.dwarf.1': {'files': {'index.html': 'partial\n', 'notes.md': 'mine\n'}}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'drift.dropped').read_text(), 'index.html\tc\n')
        self.assertEqual((tdir / 'drift.txt').read_text(), 'notes.md\n')   # nobody owns it: ordinary drift
        self.assertNotIn('index.html', (tdir / 'committed.diff').read_text())   # back to the base, not deleted
        self.assertEqual(self.integration(p, 'index.html'), 'shipped\n')
        line = self.summary_line(r.stdout, 'a')
        self.assertIn('notes.md', line)
        self.assertIn('index.html (dropped: owned by c)', line)

    def test_a_dependency_or_a_directory_owner_leaves_ordinary_drift(self):
        # b depends on a, so a's file is not b's to drop; c declares only the directory docs.
        p = self.plan_of([('a', '-', 'a.txt,shared.txt'), ('b', 'a', 'b.txt'), ('c', 'b', 'c.txt,docs')])
        self.scenario({'b.dwarf.1': {'files': {'shared.txt': 'b too\n', 'docs/b.md': 'b\n'}}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'b'
        self.assertFalse((tdir / 'drift.dropped').exists())
        self.assertEqual(sorted((tdir / 'drift.txt').read_text().split()), ['docs/b.md', 'shared.txt'])
        self.assertIn('docs/b.md', (tdir / 'committed.diff').read_text())
        self.assertNotIn('Dropped from this diff', (tdir / 'qa.input').read_text())

    def test_the_whole_repository_declared_leaves_nothing_undeclared(self):
        # A one-task run declares `.`: listing every file it touched as undeclared made each review argue scope.
        p = self.plan_of([('a', '-', '.')])
        self.scenario({'a.dwarf.1': {'files': {'src/new.txt': 'a\n', 'notes.md': 'a\n'}}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertFalse((tdir / 'drift.txt').exists())
        self.assertNotIn('Scope note', (tdir / 'qa.input').read_text())
        self.assertNotIn('undeclared', r.stdout)

    def test_a_directory_declared_with_a_trailing_slash_covers_its_files(self):
        p = self.plan_of([('a', '-', 'src/')])
        self.scenario({'a.dwarf.1': {'files': {'src/new.txt': 'a\n', 'notes.md': 'a\n'}}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        # The fake implementer also writes its usual change file at the root, as undeclared as notes.md.
        drift = (p / 'tasks' / 'a' / 'drift.txt').read_text().split()
        self.assertIn('notes.md', drift)
        self.assertNotIn('src/new.txt', drift)


if __name__ == '__main__':
    unittest.main()
