"""A checkout that git stopped bringing from one commit to another is at the first again (scripts/forge-put-back.py), and what the
person has there stays. This runs on every system: on Windows a program that holds one file open is enough to stop git."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
WINDOWS = os.name == 'nt'
LINES = ''.join('line %d of the file\n' % i for i in range(20000))


def full(cmd, room=100000, **how):
    """Runs a program that can write no file larger than `room`: the write fails, as on a disk that is full."""
    import resource
    return subprocess.run(cmd, restore_signals=False, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (room, room)), **how)


class PutBackTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name).resolve() / 'my repo'
        self.repo.mkdir()
        self.env = dict(os.environ, GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull)
        self.git('init', '-q', '-b', 'main')
        for name, value in (('user.name', 't'), ('user.email', 't@example.invalid'), ('commit.gpgsign', 'false'), ('core.autocrlf', 'false')):
            self.git('config', name, value)

    def git(self, *args, **how):
        return subprocess.run(['git', *args], cwd=self.repo, env=self.env, check=True, stdout=subprocess.PIPE, **how).stdout

    def commit(self, files):
        """A commit with these files and no others. A path in place of a text is a link to it."""
        gone = [name for name in self.git('ls-files', '-z').decode().split('\0') if name and name not in files]
        if gone:
            self.git('rm', '-q', '--', *gone)
        for name, text in files.items():
            at = self.repo / name
            at.parent.mkdir(parents=True, exist_ok=True)
            if isinstance(text, Path):
                at.symlink_to(text)
            else:
                at.write_bytes(text.encode())
        self.git('add', '-A')
        self.git('commit', '-qm', 'c')
        return self.git('rev-parse', 'HEAD').decode().strip()

    def two(self, before, after):
        """The two commits. The checkout is at the first."""
        start = self.commit(before)
        to = self.commit(after)
        self.git('reset', '-q', '--hard', start)
        return start, to

    def begun(self, to, *names, cut=None):
        """What git leaves when it has come to these files on its way to the commit and goes no further."""
        there = dict(cwd=self.repo, env=dict(self.env, GIT_INDEX_FILE=str(self.repo / '.git' / 'there')), check=True)
        subprocess.run(['git', 'read-tree', to], **there)
        its = self.git('ls-tree', '-r', '-z', '--name-only', to).decode().split('\0')
        for name in names:
            at = self.repo / name
            if name in its:
                subprocess.run(['git', 'checkout-index', '--force', '--', name], **there)
            else:
                at.unlink()
                if not any(at.parent.iterdir()):
                    at.parent.rmdir()
            if cut:
                os.truncate(at, cut)

    def put_back(self, start, to, at=None, run=subprocess.run):
        r = run([sys.executable, str(ROOT / 'scripts' / 'forge-put-back.py'), str(at or self.repo), start, to],
                env=self.env, capture_output=True, text=True)
        return r.returncode, r.stdout

    def status(self):
        return self.git('status', '--porcelain').decode()

    def test_what_git_wrote_goes_and_what_is_the_persons_stays(self):
        odd = 'sub/an odd ñame.txt' if WINDOWS else 'sub/an odd\nñame.txt'
        same = {'.gitignore': 'own.log\n', 'mine.txt': 'mine\n'}
        start, to = self.two(
            {**same, 'whole.txt': LINES, 'half.txt': LINES, 'gone.txt': 'gone\n', 'later.txt': 'later\n', 'edited.txt': 'one\n',
             'folder/file': 'in a folder\n', 'file': 'a file\n', odd: 'odd\n'},
            {**same, 'whole.txt': LINES.upper(), 'half.txt': LINES.upper(), 'later.txt': 'later on\n', 'edited.txt': 'two\n',
             'folder': 'now a file\n', 'file/inside': 'now a folder\n', odd: 'more odd\n', 'new/deep/file': 'new\n',
             'new/half': LINES, 'never': 'git did not come to it\n'})
        self.begun(to, 'whole.txt', 'gone.txt', 'folder/file', 'folder', 'file', 'file/inside', odd, 'new/deep/file')
        self.begun(to, 'half.txt', 'new/half', cut=5000)
        (self.repo / 'edited.txt').write_text('of the person\n')
        (self.repo / 'mine.txt').write_text('of the person\n')
        (self.repo / 'own.log').write_text('of the person\n')
        self.assertEqual(self.put_back(start, to, self.repo / 'sub'), (0, ''))
        self.assertEqual(self.status(), ' M edited.txt\n M mine.txt\n')
        self.assertEqual({(self.repo / name).read_text() for name in ('edited.txt', 'mine.txt', 'own.log')}, {'of the person\n'})
        self.assertFalse((self.repo / 'new').exists())

    def test_an_ignored_file_of_the_persons_where_the_commit_has_one(self):
        start, to = self.two({'.gitignore': '*.log\n', 'a.txt': 'one\n'}, {'.gitignore': '', 'a.txt': 'two\n', 'own.log': 'from the run\n'})
        (self.repo / 'own.log').write_text('of the person\n')
        self.begun(to, 'a.txt', '.gitignore')
        self.assertEqual(self.put_back(start, to), (0, ''))
        self.assertEqual((self.status(), (self.repo / 'own.log').read_text()), ('', 'of the person\n'))

    def test_it_had_come_as_far_as_the_index(self):
        start, to = self.two({'a.txt': 'one\n', 'gone.txt': 'gone\n', 'mine.txt': 'mine\n'},
                             {'a.txt': 'two\n', 'new/file': 'new\n', 'mine.txt': 'mine\n'})
        self.git('read-tree', '-m', '-u', start, to)
        (self.repo / 'mine.txt').write_text('of the person\n')
        self.assertEqual(self.status(), 'M  a.txt\nD  gone.txt\n M mine.txt\nA  new/file\n')
        self.assertEqual(self.put_back(start, to), (0, ''))
        self.assertEqual((self.status(), (self.repo / 'a.txt').read_text()), (' M mine.txt\n', 'one\n'))
        self.assertFalse((self.repo / 'new').exists())

    def test_line_ends_as_windows_has_them(self):
        self.git('config', 'core.autocrlf', 'true')
        lines = LINES.replace('\n', '\r\n')
        start, to = self.two({'a.txt': lines, 'b.txt': 'one\r\n'}, {'a.txt': lines.upper(), 'b.txt': 'two\r\n'})
        self.begun(to, 'b.txt')
        self.begun(to, 'a.txt', cut=5000)
        self.assertIn(b'\r\n', (self.repo / 'a.txt').read_bytes())
        self.assertEqual(self.put_back(start, to), (0, ''))
        self.assertEqual((self.status(), (self.repo / 'b.txt').read_bytes()), ('', b'one\r\n'))

    def test_a_git_that_was_stopped(self):
        names = ['a.txt', 'b.txt', 'c.txt']
        start, to = self.two(dict.fromkeys(names, 'one\n'), {'a.txt': 'two\n', 'b.txt': LINES, 'c.txt': 'two\n', 'new': 'new\n'})
        merge = dict(args=['git', 'merge', '-q', '--ff-only', to], cwd=self.repo, env=self.env, capture_output=True)
        if WINDOWS:
            with open(self.repo / 'b.txt'):
                r = subprocess.run(**merge)
        else:
            r = full(merge.pop('args'), **merge)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn(' M a.txt\n', self.status(), r.stderr)
        self.assertEqual(self.put_back(start, to), (0, ''))
        self.assertEqual(self.status(), '')
        self.assertEqual({(self.repo / name).read_text() for name in names}, {'one\n'})

    def test_what_cannot_be_put_back_is_named_and_the_rest_is_put_back(self):
        names = ['a.txt', 'large.txt', 'z.txt']
        start, to = self.two({'a.txt': 'one\n', 'large.txt': LINES, 'z.txt': 'one\n'}, dict.fromkeys(names, 'two\n'))
        self.begun(to, *names)
        if WINDOWS:
            with open(self.repo / 'large.txt'):
                said = self.put_back(start, to)
        else:
            said = self.put_back(start, to, run=full)
        self.assertEqual(said, (1, 'large.txt\n'))
        self.assertEqual([line[3:] for line in self.status().splitlines()], ['large.txt'])
        self.assertEqual((self.put_back(start, to), self.status()), ((0, ''), ''))

    def test_a_name_that_changed_between_small_and_large_letters(self):
        start, to = self.two({'readme.md': 'one\n', 'Docs/a.md': 'one\n', 'other.txt': 'one\n'},
                             {'README.md': 'one\n', 'docs/a.md': 'two\n', 'other.txt': 'two\n'})
        for came in ([], ['readme.md', 'Docs/a.md', 'README.md', 'docs/a.md']):
            self.begun(to, 'other.txt', *came)
            self.assertEqual((self.put_back(start, to), self.status()), ((0, ''), ''))
            self.assertEqual(sorted(os.listdir(self.repo)), ['.git', 'Docs', 'other.txt', 'readme.md'])

    @unittest.skipIf(WINDOWS, 'no such links there')
    def test_a_folder_in_the_place_of_a_link_and_a_link_in_that_of_a_folder(self):
        """What lies behind a link is no file of the commit's, though it reads the same."""
        shared = {'shared/a.md': 'the same\n', 'shared/b.md': 'the same\n'}
        link, folder = {**shared, 'docs': Path('shared')}, {**shared, 'docs/a.md': 'the same\n', 'docs/b.md': 'the same\n'}
        for before, after, came in ((link, folder, ['docs', 'docs/a.md']), (folder, link, ['docs/a.md', 'docs/b.md', 'docs'])):
            start, to = self.two({**before, 'other': 'one\n'}, {**after, 'other': 'two\n'})
            for names in ([], came):
                self.begun(to, 'other', *names)
                self.assertEqual((self.put_back(start, to), self.status()), ((0, ''), ''))

    def test_in_a_checkout_of_some_folders_only(self):
        start, to = self.two({'near/a.txt': 'one\n', 'far/a.txt': 'one\n'}, {'near/a.txt': 'two\n', 'far/a.txt': 'two\n', 'far/b.txt': 'new\n'})
        self.git('sparse-checkout', 'init', '--cone')
        self.git('sparse-checkout', 'set', 'near')
        for came in (lambda: self.begun(to, 'near/a.txt'), lambda: self.git('read-tree', '-m', '-u', start, to)):
            came()
            self.assertEqual((self.put_back(start, to), self.status()), ((0, ''), ''))
            self.assertEqual(sorted(os.listdir(self.repo)), ['.git', 'near'])

    @unittest.skipIf(WINDOWS, 'no such modes and links there')
    def test_modes_and_links(self):
        for name, text in (('run.sh', '#!/bin/sh\n'), ('one', '1'), ('two', '2')):
            (self.repo / name).write_text(text)
        (self.repo / 'link').symlink_to('one')
        self.git('add', '-A')
        self.git('commit', '-qm', 'c')
        start = self.git('rev-parse', 'HEAD').decode().strip()

        def go_on():
            (self.repo / 'run.sh').chmod(0o755)
            (self.repo / 'link').unlink()
            (self.repo / 'link').symlink_to('two')
            (self.repo / 'to nowhere').symlink_to('not there')
        go_on()
        self.git('add', '-A')
        self.git('commit', '-qm', 'c')
        to = self.git('rev-parse', 'HEAD').decode().strip()
        self.git('reset', '-q', '--hard', start)
        go_on()
        self.assertEqual(self.put_back(start, to), (0, ''))
        self.assertEqual((self.status(), os.readlink(self.repo / 'link')), ('', 'one'))


if __name__ == '__main__':
    unittest.main()
