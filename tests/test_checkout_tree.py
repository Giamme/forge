"""What forge reads of a checkout, and what a review's copy holds, in a repository of any size.

forge_tree starts from a copy of the checkout's own index, so that git reads only the files that changed: its result
must be the one of a full read, whatever state the checkout is in. forge_review_snapshot copies loose objects as the
files they are and packs the rest: the copy must hold both trees, whole, and nothing else."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc  # noqa: E402

BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'
ARTIFACT_SH = (ROOT / 'scripts' / 'forge-artifact.sh').as_posix()


class Checkout(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.repo = self.root / 'repo'; self.repo.mkdir()
        self.env = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t',
                        GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1', TMPDIR=self.root.as_posix())
        self.git('init', '-q')
        self.git('config', 'core.autocrlf', 'false')
        self.write({'.gitignore': '*.log\n', 'a.txt': 'one\n', 'b.txt': 'one\n', 'sub/c.txt': 'c\n', 'sub/deep/d.txt': 'd\n',
                    '.forge/memory.md': 'm\n', 'kept.txt': 'kept\n'})
        self.git('add', '-A', '-f'); self.git('commit', '-qm', 'base')

    def git(self, *args, at=None, **env):
        done = subprocess.run(['git', '-C', str(at or self.repo), *args], env=dict(self.env, **env), capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()

    def write(self, files, at=None):
        for name, text in files.items():
            path = (at or self.repo) / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode())

    def sh(self, code, *args, **env):
        done = subprocess.run([BASH, '-c', 'set -uo pipefail; . "$0"; ' + code, ARTIFACT_SH,
                               *(a.as_posix() if isinstance(a, Path) else a for a in args)],
                              env=dict(self.env, **env), capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.strip()


class TreeTests(Checkout):
    def full_read(self, tracked=False):
        """The tree of the checkout by the plain rule: HEAD read into an empty index, everything not ignored added, then
        the files that only the checkout's own index holds."""
        index = str(self.root / 'full.index')
        added = self.git('diff', '--cached', '--name-only', '--diff-filter=A', 'HEAD').splitlines()
        self.git('read-tree', 'HEAD', GIT_INDEX_FILE=index)
        self.git('add', '-u' if tracked else '-A', '--', '.', ':(exclude).forge', GIT_INDEX_FILE=index)
        for name in added:
            if (self.repo / name).exists() and not name.startswith('.forge'):
                self.git('add', '-f', '--', name, GIT_INDEX_FILE=index)
        tree = self.git('write-tree', GIT_INDEX_FILE=index)
        os.unlink(index)
        return tree

    def same(self, state):
        own = Path(self.git('rev-parse', '--absolute-git-dir')) / 'index'
        before = own.read_bytes()
        for args, tracked in (((), False), (('--tracked',), True)):
            with self.subTest(state, tracked=tracked):
                self.assertEqual(self.sh('forge_tree "$@"', self.repo, *args), self.full_read(tracked))
        self.assertEqual(own.read_bytes(), before, 'the checkout keeps its own index as it was')
        self.assertEqual(list(self.root.glob('forge-index.*')), [])
        return self.sh('forge_tree "$1"', self.repo)

    def test_a_checkout_as_it_was_committed(self):
        self.assertEqual(self.same('clean'), self.git('rev-parse', 'HEAD^{tree}'))

    def test_every_kind_of_change_counts(self):
        head = self.git('rev-parse', 'HEAD^{tree}')
        # The same length, in the same second as the commit: only the content tells.
        self.write({'a.txt': 'two\n'})
        self.assertNotEqual(self.same('changed, same size'), head)
        (self.repo / 'b.txt').unlink()
        self.same('deleted')
        self.write({'sub/new.txt': 'new\n', 'other/x.txt': 'x\n'})
        self.same('new files')
        self.write({'trace.log': 'ignored\n'})
        self.assertNotIn('trace.log', self.git('ls-tree', '-r', '--name-only', self.same('an ignored file')))
        self.git('add', '-f', 'trace.log')
        self.assertIn('trace.log', self.git('ls-tree', '-r', '--name-only', self.same('an ignored file, added all the same')))
        self.write({'trace.log': 'changed after it was added\n'})
        self.same('changed after it was added')
        self.git('add', 'a.txt'); self.write({'a.txt': 'six\n'})
        self.same('staged, then changed again')
        self.write({'.forge/memory.md': 'changed\n', '.forge/new': 'new\n'})
        self.same("forge's own files")

    def test_a_file_taken_out_of_the_index_and_ignored_is_still_the_commits(self):
        self.write({'.gitignore': '*.log\nkept.txt\n'})
        self.git('rm', '-q', '--cached', 'kept.txt')
        self.assertIn('kept.txt', self.git('ls-tree', '-r', '--name-only', self.same('no longer tracked')))

    def test_an_unfinished_merge(self):
        start = self.git('rev-parse', 'HEAD')
        self.write({'a.txt': 'ours\n'}); self.git('commit', '-qam', 'ours')
        self.git('checkout', '-q', '-b', 'side', start)
        self.write({'a.txt': 'theirs\n'}); self.git('commit', '-qam', 'theirs')
        subprocess.run(['git', '-C', str(self.repo), 'merge', '-q', '-'], env=self.env, capture_output=True)
        self.assertIn('UU a.txt', self.git('status', '--porcelain'))
        self.same('a conflict')

    def test_a_change_git_was_told_not_to_look_at_counts(self):
        for on, off in (('--assume-unchanged', '--no-assume-unchanged'), ('--skip-worktree', '--no-skip-worktree')):
            self.git('update-index', on, 'a.txt')
            self.write({'a.txt': 'hidden\n'})
            tree = self.same(on)
            self.assertEqual(self.git('cat-file', 'blob', tree + ':a.txt'), 'hidden')
            self.git('update-index', off, 'a.txt')

    def test_without_an_index_everything_is_read(self):
        (self.repo / '.git/index').unlink()
        self.write({'a.txt': 'two\n'})
        self.assertEqual(self.git('cat-file', 'blob', self.sh('forge_tree "$1"', self.repo) + ':a.txt'), 'two')

    def test_a_linked_worktree_has_an_index_of_its_own(self):
        wt = self.root / 'wt'
        self.git('worktree', 'add', '-q', '--detach', str(wt))
        self.write({'a.txt': 'there\n'}, at=wt)
        self.assertEqual(self.git('cat-file', 'blob', self.sh('forge_tree "$1"', wt) + ':a.txt'), 'there')
        self.assertEqual(self.sh('forge_tree "$1"', self.repo), self.git('rev-parse', 'HEAD^{tree}'))

    def test_files_that_did_not_change_are_not_read_again(self):
        # A clean filter runs for each file git reads: it leaves a line per file.
        seen = self.root / 'read'
        self.git('config', 'filter.count.clean', f'echo x >> "{seen.as_posix()}"; cat')
        self.write({'.gitattributes': '*.txt filter=count\n'})
        self.git('add', '-A'); self.git('commit', '-qm', 'filter')
        for path in self.repo.rglob('*.txt'):
            os.utime(path, (1700000000, 1700000000))        # long before the index was written
        self.git('update-index', '-q', '--refresh')
        self.write({'a.txt': 'changed\n'})
        os.utime(self.repo / 'a.txt', (1700000009, 1700000009))   # one from this second, git reads twice
        seen.write_bytes(b'')
        self.sh('forge_tree "$1"', self.repo)
        self.assertEqual(seen.read_text().split(), ['x'])


    def test_a_checkout_that_git_cannot_read_leaves_nothing_behind(self):
        stub = self.root / 'bin'; stub.mkdir()
        (stub / 'git').write_bytes(f'#!/bin/sh\ncase "$1" in write-tree) exit 128 ;; esac\nexec "{shutil.which("git")}" "$@"\n'.encode())
        (stub / 'git').chmod(0o755)
        self.sh('! forge_tree "$1"', self.repo, PATH=f'{stub}{os.pathsep}{os.environ["PATH"]}')
        self.assertEqual(list(self.root.glob('forge-index.*')), [])


class CopyTests(Checkout):
    NAMES = {'sub/a file': 'spaces\n', 'ünï.txt': 'not ASCII\n', **({} if os.name == 'nt' else {'tab\there': 'a tab\n', 'line\nbreak': 'a line break\n', '"q"': 'quotes\n'})}

    def setUp(self):
        super().setUp()
        self.write({**self.NAMES, 'same.txt': 'one\n'}); self.git('add', '-A'); self.git('commit', '-qm', 'more')
        # A submodule's commit is no object of this repository.
        self.git('update-index', '--add', '--cacheinfo', '160000,' + '1' * 40 + ',module'); self.git('commit', '-qm', 'module')
        self.base = self.git('rev-parse', 'HEAD')
        self.write({'a.txt': 'changed\n', 'fresh/new.txt': 'new\n'}); (self.repo / 'b.txt').unlink()
        self.git('add', '-A', '--', '.', ':(exclude)module'); self.git('commit', '-qm', 'attempt')
        self.reviewed = self.git('rev-parse', 'HEAD')

    def objects(self, *trees):
        """Every object the trees hold, themselves included."""
        found = set(trees)
        for tree in trees:
            for line in self.git('ls-tree', '-r', '-t', '-z', tree).split('\0'):
                if line and line.split()[1] != 'commit':
                    found.add(line.split()[2])
        return found

    def copied(self, source=None, **env):
        self.n = getattr(self, 'n', 0) + 1
        there = self.root / f'task{self.n}'; there.mkdir()
        copy = there / 'review-1-1'
        self.sh('forge_review_snapshot "$@"', source or self.repo, self.base, self.reviewed, copy, **env)
        self.git('fsck', '--strict', '--no-dangling', at=copy)
        base, head = (there / 'review.base').read_text().strip(), (there / 'review.head').read_text().strip()
        trees = [self.git('rev-parse', c + '^{tree}') for c in (self.base, self.reviewed)]
        self.assertEqual([self.git('rev-parse', c + '^{tree}', at=copy) for c in (base, head)], trees)
        held = self.git('cat-file', '--batch-all-objects', '--batch-check=%(objectname)', at=copy).split()
        self.assertEqual(set(held), self.objects(*trees) | {base, head})
        self.assertEqual(self.git('diff', '--name-status', base, head, at=copy), 'M\ta.txt\nD\tb.txt\nA\tfresh/new.txt')
        self.assertEqual(self.git('log', '--all', '--format=%s', at=copy), 'artifact\nbaseline')
        for name, text in {**self.NAMES, 'a.txt': 'changed\n'}.items():
            self.assertEqual((copy / name).read_bytes(), text.encode())
        self.assertEqual(list(self.root.glob('forge-objects.*')), [])
        return copy

    def loose(self, repo):
        return [p for p in (repo / '.git/objects').glob('[0-9a-f][0-9a-f]/*') if p.is_file()]

    def test_loose_objects_are_copied_as_they_are(self):
        copy = self.copied()
        self.assertEqual(list((copy / '.git/objects/pack').glob('*.pack')), [])
        for path in self.loose(copy):
            source = self.repo / '.git/objects' / path.relative_to(copy / '.git/objects')
            if source.exists():
                self.assertEqual(path.read_bytes(), source.read_bytes())
                self.assertFalse(os.path.samefile(path, source), 'a copy, not a link into the repository under review')

    def test_a_run_of_one_folder_copies_the_whole_repository(self):
        # The review sees all of it, and `git ls-tree` lists only the folder it stands in.
        self.copied(source=self.repo / 'sub')
        self.git('gc', '-q', '--prune=now')
        self.copied(source=self.repo / 'sub')

    def test_a_packed_repository(self):
        self.git('gc', '-q', '--prune=now')
        self.assertEqual(self.loose(self.repo), [])
        self.assertEqual(len(list((self.copied() / '.git/objects/pack').glob('*.pack'))), 1)

    def test_one_that_is_partly_packed_seen_from_a_worktree(self):
        self.git('gc', '-q', '--prune=now')
        wt = self.root / 'wt'
        self.git('worktree', 'add', '-q', '--detach', str(wt))
        self.write({'late.txt': 'late\n'}, at=wt); self.git('add', 'late.txt', at=wt); self.git('commit', '-qm', 'late', at=wt)
        self.write({'late.txt': 'later\n'}, at=wt); self.git('commit', '-qam', 'later', at=wt)
        self.git('rm', '-q', 'late.txt', at=wt); self.git('commit', '-qm', 'gone', at=wt)
        self.copied(wt)

    def test_objects_the_repository_borrows_from_another(self):
        borrower = self.root / 'borrower'
        self.git('clone', '-q', '--shared', str(self.repo), str(borrower))
        self.assertEqual(self.loose(borrower), [])
        self.copied(borrower)

    @unittest.skipIf(os.name == 'nt', 'stands a script in for tar')
    def test_it_packs_everything_when_the_files_cannot_be_copied(self):
        stub = self.root / 'bin'; stub.mkdir()
        (stub / 'tar').write_text('#!/bin/sh\nexit 2\n'); (stub / 'tar').chmod(0o755)
        copy = self.copied(PATH=f'{stub}{os.pathsep}{os.environ["PATH"]}')
        self.assertEqual(len(list((copy / '.git/objects/pack').glob('*.pack'))), 1)


if __name__ == '__main__':
    unittest.main()
