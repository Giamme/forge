"""A person's own git settings. What git prints is for forge here, for the page and for the agents, and a developer's settings are for
their own eyes: other prefixes in a patch, colours, a diff viewer, a line about each signature. forge goes by git's own defaults for
these (scripts/forge-lib-git.sh, scripts/forge_git.py). With `diff.mnemonicPrefix` alone no task of any run was accepted.

The whole runs use the fake agent CLI of test_forge.py. All other tests of forge's run without any setting of a person's."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import os
from pathlib import Path
import subprocess
import sys
import unittest

import test_forge as fixtures

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))

import forge_git  # noqa: E402

VIEWER = '#!/bin/sh\necho "$1 as a viewer draws it"\n'
# It signs, and says of a signature that it is good.
KEY = '''#!/bin/sh
cat >/dev/null
echo "[GNUPG:] SIG_CREATED D 1 8 00 1 X" >&2
printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nSIGNED\\n-----END PGP SIGNATURE-----\\n'
'''
SETTINGS = {
    'color.ui': 'always', 'diff.mnemonicPrefix': 'true', 'diff.context': '10', 'diff.renames': 'copies', 'diff.submodule': 'log',
    'log.showSignature': 'true', 'commit.gpgSign': 'true', 'gpg.format': 'openpgp', 'status.showUntrackedFiles': 'no',
    'merge.ff': 'only', 'merge.verifySignatures': 'true', 'submodule.recurse': 'true',
}


class OwnSettings(unittest.TestCase):
    run_script = fixtures.ForgeTests.run_script
    solo = fixtures.ForgeTests.solo

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.mine = self.root / 'gitconfig'
        self.env.update(GIT_CONFIG_GLOBAL=str(self.mine), GIT_CONFIG_NOSYSTEM='1')

    def git(self, *args, **env):
        return subprocess.check_output(['git', *args], cwd=self.repo, env={**self.env, **env}, text=True)

    def choose(self, **more):
        """From here on the person has all of SETTINGS, and a viewer and a key of their own."""
        for name, text in (('viewer', VIEWER), ('key', KEY)):
            (self.root / name).write_bytes(text.encode())
            (self.root / name).chmod(0o755)
        chosen = {**SETTINGS, 'gpg.program': (self.root / 'key').as_posix(), 'diff.external': (self.root / 'viewer').as_posix(), **more}
        for key, value in chosen.items():
            self.git('config', '--file', self.mine, key, value)


class WordsTests(OwnSettings):
    def test_the_shell_scripts_and_the_python_parts_go_by_one_list(self):
        said = subprocess.check_output(['bash', '-c', '. "$1"; printf "%s\\n" "${FORGE_GIT_DEFAULTS[@]}"', '_',
                                        (SCRIPTS / 'forge-lib-git.sh').as_posix()], text=True)
        self.assertEqual(said.split(), list(forge_git.DEFAULTS))

    def test_the_command_is_found_behind_gits_own_options(self):
        command = forge_git.command('-C', 'diff', '-c', 'a.b=c', '--no-pager', 'diff', '--stat')
        self.assertEqual(command[-9:], ['-C', 'diff', '-c', 'a.b=c', '--no-pager', 'diff', '--no-ext-diff', '--no-textconv', '--stat'])
        self.assertEqual(forge_git.command('log', 'diff')[-2:], ['log', 'diff'])

    def test_git_says_the_same_with_them_as_without(self):
        (self.repo / '.gitattributes').write_text('*.doc diff=doc\n')
        (self.repo / 'words.doc').write_text('one\n')
        (self.repo / 'long.txt').write_text(''.join(f'{n}\n' for n in range(40)))
        self.git('add', '.'); self.git('commit', '-qm', 'two')
        base = self.git('rev-parse', 'HEAD').strip()
        self.choose(**{'diff.doc.textconv': 'cat -n'})
        (self.repo / 'words.doc').write_text('two\n')
        (self.repo / 'long.txt').write_text(''.join(f'{n}\n' for n in range(40) if n != 20))
        self.git('add', '.'); self.git('commit', '-qm', 'three')
        self.assertIn('gpgsig', self.git('cat-file', 'commit', 'HEAD'))
        (self.repo / 'base.txt').write_text('staged\n'); self.git('add', 'base.txt')
        (self.repo / 'new.txt').write_text('new\n')
        asked = [('diff', '--cached', '--binary', base), ('diff', '--binary', base, 'HEAD'), ('diff', '--stat', base, 'HEAD'),
                 ('log', '--format=%H %s', base + '..HEAD'), ('status', '--porcelain')]
        nobodys = {**self.env, 'GIT_CONFIG_GLOBAL': os.devnull}
        for words in asked:
            plain = subprocess.check_output(['git', *(('diff', '--no-textconv', *words[1:]) if words[0] == 'diff' else words)],
                                            cwd=self.repo, env=nobodys, text=True)
            shell = ['bash', '-c', '. "$1"; shift; git "$@"', '_', (SCRIPTS / 'forge-lib-git.sh').as_posix(), *words]
            for way, command in (('git as it is', ['git', *words]), ('shell', shell), ('python', forge_git.command(*words))):
                said = subprocess.check_output(command, cwd=self.repo, env=self.env, text=True)
                with self.subTest(way, words=words[:2]):
                    (self.assertNotEqual if way == 'git as it is' else self.assertEqual)(said, plain)


class RunTests(OwnSettings):
    def judged(self, folder):
        """What the reviewer of this work was shown, and what is kept of it."""
        return (folder / 'qa.input').read_text(), (folder / 'changes.diff').read_text()

    def test_a_run_is_accepted_and_goes_into_the_branch(self):
        self.choose()
        plan = fixtures.ForgeTests.plan(self)
        done = self.run_script('forge-parallel.sh', 'run', plan)
        self.assertEqual(done.returncode, 0, done.stdout)
        for task in ('a', 'b'):
            self.assertTrue((plan / 'tasks' / task / 'merged').exists())
            for text in self.judged(plan / 'tasks' / task):
                self.assertIn(f'diff --git a/{task}.txt b/{task}.txt\nnew file mode 100644\n', text)
                self.assertNotIn('\x1b[', text)
        # The last merge is theirs, on their own branch: it goes by their rule for merges, and is signed as their commits are.
        before = self.git('rev-parse', 'HEAD')
        done = self.run_script('forge-parallel.sh', 'integrate', plan, '--approved')
        self.assertEqual((done.returncode, self.git('rev-parse', 'HEAD')), (6, before), done.stdout)
        [log] = plan.glob('integrate-*/merge.log')
        self.assertIn('does not have a GPG signature', log.read_text())
        self.git('config', '--file', self.mine, 'merge.verifySignatures', 'false')
        done = self.run_script('forge-parallel.sh', 'integrate', plan, '--approved')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual((self.repo / 'b.txt').read_text(), 'implemented\n')
        self.assertIn('gpgsig', self.git('cat-file', 'commit', 'HEAD'))

    def test_a_solo_run_shows_its_reviewer_the_patch(self):
        self.choose(**{'diff.noprefix': 'true'})
        done = self.solo()
        self.assertEqual(done.returncode, 0, done.stdout)
        for text in self.judged(self.root / 'solo'):
            self.assertIn('diff --git a/change.txt b/change.txt\nnew file mode 100644\n', text)
            self.assertNotIn('\x1b[', text)


if __name__ == '__main__':
    unittest.main()
