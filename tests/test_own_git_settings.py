"""A person's own git settings. What git prints is for forge here, for the page and for the agents, and a developer's settings are for
their own eyes: other prefixes in a patch, colours, a diff viewer, a line about each signature. forge goes by git's own defaults for
these (scripts/forge-lib-git.sh, scripts/forge_git.py). With `diff.mnemonicPrefix` alone no task of any run was accepted.

Whole runs with these settings: test_commit_hooks.py. All other tests of forge's run without any setting of a person's."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_git  # noqa: E402
import forge_proc  # noqa: E402

BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'
LIBRARY = (SCRIPTS / 'forge-lib-git.sh').as_posix()
VIEWER = '#!/bin/sh\necho "$1 as a viewer draws it"\n'
# It signs, and says so in gpg's two lines: a git of 2022 does not see the second one alone.
KEY = '''#!/bin/sh
cat >/dev/null
printf '%s\\n' '[GNUPG:] BEGIN_SIGNING H8' '[GNUPG:] SIG_CREATED D 1 8 00 1 X' >&2
printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nSIGNED\\n-----END PGP SIGNATURE-----\\n'
'''
SETTINGS = {
    'color.ui': 'always', 'diff.mnemonicPrefix': 'true', 'diff.context': '10', 'diff.renames': 'copies', 'diff.submodule': 'log',
    'log.showSignature': 'true', 'commit.gpgSign': 'true', 'gpg.format': 'openpgp', 'status.showUntrackedFiles': 'no',
    'merge.ff': 'only', 'merge.verifySignatures': 'true', 'submodule.recurse': 'true',
}


def settings_in(folder: Path, **more) -> Path:
    """The settings file of a person who has all of SETTINGS, and a viewer and a key of their own."""
    for name, text in (('viewer', VIEWER), ('key', KEY)):
        (folder / name).write_bytes(text.encode())
        (folder / name).chmod(0o755)
    mine = folder / 'gitconfig'
    chosen = {**SETTINGS, 'gpg.program': (folder / 'key').as_posix(), 'diff.external': (folder / 'viewer').as_posix(), **more}
    for key, value in chosen.items():
        subprocess.run(['git', 'config', '--file', str(mine), key, value], check=True)
    return mine


class DefaultsTests(unittest.TestCase):
    def test_the_shell_scripts_and_the_python_parts_go_by_one_list(self):
        said = subprocess.check_output([BASH, '-c', '. "$1"; printf "%s\\n" "${FORGE_GIT_DEFAULTS[@]}"', '_', LIBRARY], text=True)
        self.assertEqual(said.split(), list(forge_git.DEFAULTS))

    def test_the_command_is_found_behind_gits_own_options(self):
        command = forge_git.command('-C', 'diff', '-c', 'a.b=c', '--no-pager', 'diff', '--stat')
        self.assertEqual(command[-9:], ['-C', 'diff', '-c', 'a.b=c', '--no-pager', 'diff', '--no-ext-diff', '--no-textconv', '--stat'])
        self.assertEqual(forge_git.command('log', 'diff')[-2:], ['log', 'diff'])

    def test_git_says_the_same_with_them_as_without(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        repo = root / 'repo'
        repo.mkdir()
        nobodys = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t',
                       GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1')
        theirs = dict(nobodys, GIT_CONFIG_GLOBAL=str(settings_in(root, **{'diff.doc.textconv': 'cat -n'})))

        def says(command, env):
            return subprocess.check_output(command, cwd=repo, env=env, text=True)

        def save(message, **files):
            for name, text in files.items():
                (repo / name.replace('_', '.')).write_bytes(text.encode())
            says(['git', 'add', '-A'], theirs)
            says(['git', 'commit', '-qm', message], theirs)

        says(['git', 'init', '-q'], nobodys)
        (repo / '.gitattributes').write_bytes(b'*.doc diff=doc\n')
        save('one', words_doc='one\n', long_txt=''.join(f'{n}\n' for n in range(40)))
        base = says(['git', 'rev-parse', 'HEAD'], nobodys).strip()
        save('two', words_doc='two\n', long_txt=''.join(f'{n}\n' for n in range(40) if n != 20))
        self.assertIn('gpgsig', says(['git', 'cat-file', 'commit', 'HEAD'], nobodys))
        (repo / 'staged.txt').write_bytes(b'staged\n')
        says(['git', 'add', 'staged.txt'], nobodys)
        (repo / 'new.txt').write_bytes(b'new\n')
        for words in (['diff', '--cached', '--binary', base], ['diff', '--binary', base, 'HEAD'], ['diff', '--stat', base, 'HEAD'],
                      ['log', '--format=%H %s', base + '..HEAD'], ['status', '--porcelain']):
            plain = says(['git', *words], nobodys)
            shell = [BASH, '-c', '. "$1"; shift; git "$@"', '_', LIBRARY, *words]
            for way, command in (('git as it is', ['git', *words]), ('shell', shell), ('python', forge_git.command(*words))):
                with self.subTest(way, words=words[:2]):
                    (self.assertNotEqual if way == 'git as it is' else self.assertEqual)(says(command, theirs), plain)
        # Housekeeping that a commit begins in the background keeps the files open that forge has, the lock of its run among them.
        for way, command in (('git as it is', ['git']), ('shell', shell[:-len(words)]), ('python', forge_git.command())):
            with self.subTest(way, words=['commit']):
                trace = root / (way + '.trace')
                says([*command, 'commit', '-q', '--allow-empty', '-m', way], dict(theirs, GIT_TRACE=str(trace)))
                begun = 'maintenance run --auto' in trace.read_text() or 'gc --auto' in trace.read_text()
                self.assertEqual(begun, way == 'git as it is', trace.read_text())


if __name__ == '__main__':
    unittest.main()
