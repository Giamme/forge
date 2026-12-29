"""`forge dash install`, and `forge dash open`'s offers (#299): the dashboard app's program for this
machine, from a release folder laid out as GitHub's release downloads are (<place>/v<VERSION>/<file>),
checked against the release's checksums file before anything is installed.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import select
import shutil
import subprocess
import tempfile
import textwrap
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
BUILDS = [('darwin', 'arm64'), ('darwin', 'amd64'), ('linux', 'amd64'), ('linux', 'arm64'), ('windows', 'amd64')]


def load():
    spec = importlib.util.spec_from_file_location('forge_dash_install', ROOT / 'scripts' / 'forge-dash-install.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


INSTALL = load()


def name_of(system, arch):
    return 'forge-dash-%s-%s%s' % (system, arch, '.exe' if system == 'windows' else '')


def release(folder: Path, version: str, programs: dict) -> Path:
    """A release as GitHub serves it: each program, and forge-dash-sha256.txt in sha256sum's format."""
    place = folder / ('v' + version)
    place.mkdir(parents=True)
    lines = []
    for name, data in programs.items():
        (place / name).write_bytes(data)
        lines.append('%s  %s\n' % (hashlib.sha256(data).hexdigest(), name))
    (place / 'forge-dash-sha256.txt').write_text(''.join(lines), encoding='utf-8')
    return place


class ChoiceTests(unittest.TestCase):
    def test_each_machine_gets_its_own_build(self):
        for system, arch in BUILDS:
            with self.subTest(system=system, arch=arch):
                self.assertEqual(INSTALL.asset(system, arch), name_of(system, arch))
        # Windows on Arm runs the x86_64 build: Windows emulates it.
        self.assertEqual(INSTALL.asset('windows', 'arm64'), 'forge-dash-windows-amd64.exe')

    def test_a_machine_with_no_build_is_refused(self):
        for system, arch in [('freebsd', 'amd64'), ('linux', 'riscv64'), ('linux', ''), ('', 'amd64')]:
            with self.subTest(system=system, arch=arch):
                with self.assertRaises(INSTALL.Refused) as caught:
                    INSTALL.asset(system, arch)
                self.assertIn('make -C dash', str(caught.exception))

    def test_this_machine_in_gos_words(self):
        cases = [('linux', 'x86_64', ('linux', 'amd64')), ('linux', 'aarch64', ('linux', 'arm64')),
                 ('darwin', 'arm64', ('darwin', 'arm64')), ('win32', 'AMD64', ('windows', 'amd64')),
                 ('win32', 'ARM64', ('windows', 'arm64')), ('msys', 'x86_64', ('windows', 'amd64')),
                 ('sunos5', 'i86pc', ('', ''))]
        for system, machine, want in cases:
            with self.subTest(system=system, machine=machine), \
                    mock.patch.object(INSTALL.sys, 'platform', system), \
                    mock.patch.object(INSTALL.platform, 'machine', return_value=machine), \
                    mock.patch.object(INSTALL, '_translated', return_value=False):
                self.assertEqual(INSTALL.machine(), want)

    def test_a_python_under_rosetta_gets_the_native_build(self):
        with mock.patch.object(INSTALL.sys, 'platform', 'darwin'), \
                mock.patch.object(INSTALL.platform, 'machine', return_value='x86_64'), \
                mock.patch.object(INSTALL, '_translated', return_value=True):
            self.assertEqual(INSTALL.machine(), ('darwin', 'arm64'))


class ReleaseTests(unittest.TestCase):
    def test_the_release_builds_what_install_asks_for(self):
        makefile = (ROOT / 'dash' / 'Makefile').read_text(encoding='utf-8')
        targets = re.search(r'^TARGETS := (.*)$', makefile, re.M).group(1).split()
        self.assertEqual({tuple(target.split('/')) for target in targets}, INSTALL.BUILDS)
        workflow = (ROOT / '.github' / 'workflows' / 'npm-publish.yml').read_text(encoding='utf-8')
        self.assertIn('make -C dash release', workflow)
        self.assertIn('dash/release/forge-dash-*', workflow)
        # the app's window, beside each program, under the name install asks for
        self.assertIn('window=forge-dash-window-$$os-$$arch', makefile)
        self.assertIn('forge-dash-window-*', makefile)
        for build in BUILDS:
            self.assertEqual(INSTALL.window_asset(*build), name_of(*build).replace('forge-dash-', 'forge-dash-window-', 1))

    def test_npm_gets_a_version_once_its_app_can_be_fetched(self):
        workflow = (ROOT / '.github' / 'workflows' / 'npm-publish.yml').read_text(encoding='utf-8')
        publish = workflow.split('\n  publish:\n', 1)[1]
        self.assertRegex(publish.split('\n    runs-on:', 1)[0], r'needs: \[release, dash\]\n(.*\n)*.*!cancelled\(\)')

    @unittest.skipIf(os.name == 'nt', "the release job runs on Linux")
    def test_notes_longer_than_github_takes_end_with_where_the_rest_is(self):
        workflow = (ROOT / '.github' / 'workflows' / 'npm-publish.yml').read_text(encoding='utf-8')
        steps = textwrap.dedent(workflow.split('        id: make\n', 1)[1].split('        run: |\n', 1)[1].split('\n\n', 1)[0])
        tmp = Path(tempfile.mkdtemp(prefix='forge-release-notes-'))
        self.addCleanup(shutil.rmtree, tmp, True)
        for name, does in (('git', 'exit 2'), ('gh', 'cp notes.md "$HOME/told.md"; echo "$@" > "$HOME/asked"')):
            (tmp / name).write_text('#!/bin/sh\n%s\n' % does, encoding='utf-8')
            (tmp / name).chmod(0o755)
        (tmp / 'VERSION').write_text('9.9\n', encoding='utf-8')
        env = dict(os.environ, HOME=str(tmp), PATH='%s:%s' % (tmp, os.environ['PATH']), GITHUB_SHA='abc',
                   GITHUB_OUTPUT=str(tmp / 'output'), GITHUB_REPOSITORY='acme/forge')
        for many in (3, 3000):
            notes = ['- Note %d says what is new, “in a line” of its own.' % n for n in range(many)]
            (tmp / 'CHANGELOG.md').write_text('# Changelog\n\n## [9.9] - 2026-12-25\n\n### Fixed\n\n%s\n\n## [9.8] - 2026-12-01\n\n- Old.\n'
                                              % '\n'.join(notes), encoding='utf-8')
            subprocess.run(['bash', '-e', '-c', steps], cwd=tmp, env=env, check=True, capture_output=True, timeout=60)
            told = (tmp / 'told.md').read_text(encoding='utf-8')
            with self.subTest(notes=many):
                self.assertIn('release create v9.9', (tmp / 'asked').read_text(encoding='utf-8'))
                self.assertTrue(told.startswith('\n### Fixed\n\n%s\n' % notes[0]), told[:200])
                self.assertNotIn('Old.', told)
                rest = 'The rest is in [CHANGELOG.md](https://github.com/acme/forge/blob/v9.9/CHANGELOG.md).'
                if many == 3:
                    self.assertTrue(told.rstrip().endswith(notes[-1]), told[-200:])
                else:
                    self.assertGreater(len('\n'.join(notes)), 125_000)
                    self.assertLess(len(told), 125_000)
                    *_, last, blank, end = told.splitlines()
                    self.assertEqual((last in notes, blank, end), (True, '', rest))

    def test_the_npm_package_carries_no_app(self):
        files = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))['files']
        self.assertEqual([f for f in files if f.lstrip('!').startswith('dash')], [])


def windows_said(number, words='An Application Control policy has blocked this file'):
    """What Python raises there for a program that Windows does not let start."""
    error = OSError(22, words)
    error.winerror = number
    return error


class InstallTests(unittest.TestCase):
    """install() against a local release folder, for every build the release carries."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='forge-dash-install-'))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.programs = {name_of(*build): ('program for %s %s\n' % build).encode() for build in BUILDS}
        self.place = release(self.tmp / 'releases', '9.9', self.programs)
        patch = mock.patch.dict(os.environ, {'XDG_DATA_HOME': str(self.tmp / 'data'),
                                             'FORGE_DASH_RELEASES': str(self.tmp / 'releases')})
        patch.start()
        self.addCleanup(patch.stop)
        self.home = self.tmp / 'data' / 'forge' / 'dash'

    def leftovers(self):
        return sorted(p.name for p in self.home.iterdir() if p.name.endswith('.download')) if self.home.exists() else []

    def test_each_machine_gets_its_program_with_a_note_of_its_version(self):
        for system, arch in BUILDS:
            with self.subTest(system=system, arch=arch):
                target, _ = INSTALL.install('9.9', (system, arch))
                self.assertEqual(target, self.home / ('forge-dash.exe' if system == 'windows' else 'forge-dash'))
                self.assertEqual(target.read_bytes(), self.programs[name_of(system, arch)])
                if os.name != 'nt':
                    self.assertTrue(os.access(target, os.X_OK))
                record = json.loads((self.home / 'install.json').read_text(encoding='utf-8'))
                self.assertEqual(record['version'], '9.9')
                self.assertEqual(record['file'], name_of(system, arch))
                self.assertEqual(record['sha256'], hashlib.sha256(self.programs[name_of(system, arch)]).hexdigest())
                self.assertEqual(INSTALL.installed_version(), '9.9')
                self.assertEqual(self.leftovers(), [])

    def test_the_window_goes_beside_the_program(self):
        windows = {INSTALL.window_asset(*build): ('window for %s %s\n' % build).encode() for build in BUILDS}
        release(self.tmp / 'with-window', '9.9', {**self.programs, **windows})
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'with-window')}):
            for system, arch in BUILDS:
                with self.subTest(system=system, arch=arch):
                    self.assertIsNone(INSTALL.install('9.9', (system, arch))[1])
                    window = self.home / ('forge-dash-window.exe' if system == 'windows' else 'forge-dash-window')
                    self.assertEqual(window.read_bytes(), windows[INSTALL.window_asset(system, arch)])
                    if os.name != 'nt':
                        self.assertTrue(os.access(window, os.X_OK))
                    self.assertEqual(self.leftovers(), [])

    def test_a_release_without_the_window_says_the_app_opens_in_chrome(self):
        _, note = INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertIn('carries no window of its own', note)
        self.assertFalse((self.home / 'forge-dash-window').exists())

    def test_a_window_that_does_not_come_whole_leaves_the_app_as_it_was(self):
        # The program and its window belong together: one of 10.0 beside one of 9.9 is an app of neither.
        name = INSTALL.window_asset('linux', 'amd64')
        release(self.tmp / 'whole', '9.9', {**self.programs, name: b'window of 9.9\n'})
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'whole')}):
            INSTALL.install('9.9', ('linux', 'amd64'))
        place = release(self.tmp / 'newer', '10.0', {'forge-dash-linux-amd64': b'program of 10.0\n', name: b'window\n'})
        for what, spoil, says in [('another file', lambda: (place / name).write_bytes(b'tampered\n'), 'does not match its checksum'),
                                  ('none at all', (place / name).unlink, 'could not be fetched')]:
            with self.subTest(what), mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'newer')}):
                spoil()
                with self.assertRaises(INSTALL.Refused) as caught:
                    INSTALL.install('10.0', ('linux', 'amd64'))
                self.assertIn(says, str(caught.exception))
                self.assertIn('othing was installed', str(caught.exception))
                self.assertEqual((self.home / 'forge-dash').read_bytes(), self.programs['forge-dash-linux-amd64'])
                self.assertEqual((self.home / 'forge-dash-window').read_bytes(), b'window of 9.9\n')
                self.assertEqual(INSTALL.installed_version(), '9.9')
                self.assertEqual(self.leftovers(), [])

    def test_what_an_install_that_was_cut_off_left_goes(self):
        self.home.mkdir(parents=True)
        long_ago, just_now = self.home / '.forge-dash-abc.download', self.home / '.forge-dash-def.download'
        for left in (long_ago, just_now):
            left.write_bytes(b'half a program')
        os.utime(long_ago, (1, 1))
        INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertEqual(self.leftovers(), [just_now.name])  # another install may be at that one

    def test_a_window_that_finds_no_room_is_said_and_the_program_is_there(self):
        name = INSTALL.window_asset('linux', 'amd64')
        release(self.tmp / 'whole', '9.9', {**self.programs, name: b'window\n'})
        real = os.replace

        def replace(fresh, there):
            if Path(there).name.startswith('forge-dash-window'):
                raise PermissionError(13, 'Access is denied', str(there))
            real(fresh, there)

        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'whole')}), \
                mock.patch.object(INSTALL.os, 'replace', replace):
            target, note = INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertIn('Chrome window', note)
        self.assertTrue(target.exists())
        self.assertEqual(INSTALL.installed_version(), '9.9')
        self.assertEqual(self.leftovers(), [])

    def test_a_wrong_checksum_installs_nothing_and_keeps_the_program_there_was(self):
        INSTALL.install('9.9', ('linux', 'amd64'))
        before = (self.home / 'forge-dash').read_bytes()
        (self.place / 'forge-dash-linux-amd64').write_bytes(b'something else\n')
        with self.assertRaises(INSTALL.Refused) as caught:
            INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertIn('does not match its checksum', str(caught.exception))
        self.assertIn('nothing was installed', str(caught.exception))
        self.assertEqual((self.home / 'forge-dash').read_bytes(), before)
        self.assertEqual(self.leftovers(), [])

    def test_an_update_that_windows_does_not_let_start_leaves_the_app_that_was_there(self):
        release(self.tmp / 'releases', '10.0', {name: data + b'new' for name, data in self.programs.items()})
        with mock.patch.object(INSTALL, 'start_error', return_value=windows_said(4551)) as tried:
            INSTALL.install('9.9', ('windows', 'amd64'))    # there is nothing to lose yet
            with self.assertRaises(INSTALL.Refused) as caught:
                INSTALL.install('10.0', ('windows', 'amd64'))
        tried.assert_called_once()
        self.assertIn('Windows does not let the app start', str(caught.exception))
        self.assertIn('The app that was there stays', str(caught.exception))
        self.assertEqual((self.home / 'forge-dash.exe').read_bytes(), self.programs['forge-dash-windows-amd64.exe'])
        self.assertEqual(INSTALL.installed_version(), '9.9')
        self.assertEqual(self.leftovers(), [])
        # Any other trouble with starting it, as a program for another system has here, does not keep an update out.
        INSTALL.install('10.0', ('windows', 'amd64'))
        self.assertEqual(INSTALL.installed_version(), '10.0')

    def test_a_window_that_windows_does_not_let_start_leaves_both_that_were_there(self):
        window = INSTALL.window_asset('windows', 'amd64')
        for version in ('9.9', '10.0'):
            release(self.tmp / 'both', version, {name: version.encode() for name in ('forge-dash-windows-amd64.exe', window)})
        said = iter([None, windows_said(4551)])     # of the program, of its window
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'both')}), \
                mock.patch.object(INSTALL, 'start_error', side_effect=lambda _program: next(said)):
            INSTALL.install('9.9', ('windows', 'amd64'))
            with self.assertRaisesRegex(INSTALL.Refused, 'The app that was there stays'):
                INSTALL.install('10.0', ('windows', 'amd64'))
        self.assertEqual([(self.home / name).read_text() for name in ('forge-dash.exe', 'forge-dash-window.exe')], ['9.9', '9.9'])
        self.assertEqual(self.leftovers(), [])

    def test_what_windows_has_against_the_app(self):
        program = self.home / 'forge-dash.exe'
        for number, smart, words in [
                (4551, True, ['Smart App Control is on', 'under App & browser control']),
                (4551, False, ['whoever manages this computer', 'forge-dash-window.exe in %s' % self.home]),
                (1260, False, ['whoever manages this computer']),
                (225, False, ['virus scanner', 'Protection history'])]:
            with self.subTest(number=number, smart=smart), mock.patch.object(INSTALL, 'smart_app_control', return_value=smart):
                said = INSTALL.windows_refuses(windows_said(number), program)
                for part in ['(An Application Control policy has blocked this file)', *words]:
                    self.assertIn(part, said)
        for other in (None, OSError(8, 'Exec format error'), windows_said(5, 'Access is denied'), subprocess.TimeoutExpired('x', 1)):
            self.assertEqual(INSTALL.windows_refuses(other, program), '')

    def test_a_wrong_checksum_on_a_fresh_machine_leaves_no_program(self):
        (self.place / 'forge-dash-darwin-arm64').write_bytes(b'tampered\n')
        with self.assertRaises(INSTALL.Refused):
            INSTALL.install('9.9', ('darwin', 'arm64'))
        self.assertFalse((self.home / 'forge-dash').exists())
        self.assertFalse((self.home / 'install.json').exists())
        self.assertEqual(self.leftovers(), [])

    def aside(self):
        return sorted(p.name for p in self.home.iterdir() if '.old-' in p.name)

    def test_a_program_that_runs_makes_room_for_the_new_one(self):
        # Windows refuses to replace a program that runs, and lets it have another name.
        INSTALL.install('9.9', ('windows', 'amd64'))
        target = self.home / 'forge-dash.exe'
        before = target.read_bytes()
        runs = {before}
        real = os.replace

        def replace(fresh, there):
            if Path(there).exists() and Path(there).read_bytes() in runs:
                raise PermissionError(13, 'Access is denied', str(there))
            real(fresh, there)

        release(self.tmp / 'newer', '10.0', {'forge-dash-windows-amd64.exe': b'the next one\n'})
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': str(self.tmp / 'newer')}):
            with mock.patch.object(INSTALL.os, 'replace', replace):
                INSTALL.install('10.0', ('windows', 'amd64'))
                self.assertEqual(target.read_bytes(), b'the next one\n')
                self.assertEqual(INSTALL.installed_version(), '10.0')
                self.assertEqual(len(self.aside()), 1)
                self.assertEqual((self.home / self.aside()[0]).read_bytes(), before)
                self.assertEqual(self.leftovers(), [])
            INSTALL.install('10.0', ('windows', 'amd64'))
        self.assertEqual(self.aside(), [])  # it had ended by then

    def test_a_program_that_makes_no_room_stays_and_the_way_on_is_said(self):
        INSTALL.install('9.9', ('windows', 'amd64'))
        target = self.home / 'forge-dash.exe'
        before = target.read_bytes()
        real = os.replace
        for what, refuses in [('it keeps its name', lambda fresh, there: Path(there).exists() or Path(fresh) == target),
                              ('nothing takes its place', lambda fresh, there: Path(there) == target and '.old-' not in str(fresh))]:

            def replace(fresh, there, refuses=refuses):
                if refuses(fresh, there):
                    raise PermissionError(13, 'Access is denied', str(there))
                real(fresh, there)

            with self.subTest(what), mock.patch.object(INSTALL.os, 'replace', replace):
                with self.assertRaises(INSTALL.Refused) as caught:
                    INSTALL.install('9.9', ('windows', 'amd64'))
                self.assertIn('`forge dash stop`, then try again', str(caught.exception))
                self.assertEqual(target.read_bytes(), before)
                self.assertEqual(self.leftovers() + self.aside(), [])

    @unittest.skipUnless(os.name == 'nt', 'only Windows holds on to a program that runs')
    def test_a_program_that_really_runs_makes_room(self):
        INSTALL.install('9.9', ('windows', 'amd64'))
        target = self.home / 'forge-dash.exe'
        shutil.copy2(Path(os.environ['SystemRoot'], 'System32', 'ping.exe'), target)
        runs = subprocess.Popen([str(target), '-n', '60', '127.0.0.1'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
        try:
            with self.assertRaises(PermissionError):
                os.replace(self.place / 'forge-dash-linux-amd64', target)
            INSTALL.install('9.9', ('windows', 'amd64'))
            self.assertEqual(target.read_bytes(), self.programs['forge-dash-windows-amd64.exe'])
            self.assertIsNone(runs.poll())
            INSTALL.install('9.9', ('windows', 'amd64'))
            self.assertEqual(len(self.aside()), 1)  # it runs on
        finally:
            runs.kill()
            runs.wait()
        INSTALL.install('9.9', ('windows', 'amd64'))
        self.assertEqual(self.aside(), [])

    def test_a_program_the_checksums_do_not_name_is_refused(self):
        sums = self.place / 'forge-dash-sha256.txt'
        sums.write_text(''.join(line + '\n' for line in sums.read_text(encoding='utf-8').splitlines()
                                if 'linux-arm64' not in line), encoding='utf-8')
        with self.assertRaises(INSTALL.Refused) as caught:
            INSTALL.install('9.9', ('linux', 'arm64'))
        self.assertIn('no checksum for forge-dash-linux-arm64', str(caught.exception))
        self.assertFalse((self.home / 'forge-dash').exists())

    def test_a_release_that_is_not_there_says_so(self):
        # 0.24 and older carry no app, and a new release has none for some minutes: the person is told what to do
        with self.assertRaises(INSTALL.Refused) as caught:
            INSTALL.install('0.0', ('linux', 'amd64'))
        for told in ('the forge 0.0 release carries no dashboard app', 'some minutes later: try again', '`forge dash build`'):
            self.assertIn(told, str(caught.exception))
        missing = INSTALL.urllib.error.HTTPError('https://example.invalid', 404, 'Not Found', None, None)
        offline = INSTALL.urllib.error.URLError('no route to host')
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': 'https://example.invalid/releases'}):
            with mock.patch.object(INSTALL.urllib.request, 'urlopen', side_effect=missing):
                with self.assertRaises(INSTALL.Refused) as caught:
                    INSTALL.install('0.24', ('linux', 'amd64'))
            self.assertIn('the forge 0.24 release carries no dashboard app', str(caught.exception))
            with mock.patch.object(INSTALL.urllib.request, 'urlopen', side_effect=offline) as asked:
                with self.assertRaises(INSTALL.Refused) as caught:
                    INSTALL.install('0.24', ('linux', 'amd64'))
            self.assertIn('the release of forge 0.24 could not be read: no route to host', str(caught.exception))
            self.assertLessEqual(asked.call_args.kwargs['timeout'], 20)   # nobody waits a minute to hear that

    def test_only_https_or_a_folder(self):
        with mock.patch.dict(os.environ, {'FORGE_DASH_RELEASES': 'http://127.0.0.1:9/releases'}), \
                mock.patch.object(INSTALL.urllib.request, 'urlopen', side_effect=AssertionError('no request')):
            with self.assertRaises(INSTALL.Refused) as caught:
                INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertIn('not an https:// address or a folder', str(caught.exception))

    def test_a_checksums_file_too_large_to_be_one_is_refused(self):
        (self.place / 'forge-dash-sha256.txt').write_bytes(b'0' * (INSTALL.MAX_CHECKSUMS + 1))
        with self.assertRaises(INSTALL.Refused) as caught:
            INSTALL.install('9.9', ('linux', 'amd64'))
        self.assertIn('too large', str(caught.exception))

    def test_a_relative_data_home_is_ignored(self):
        with mock.patch.dict(os.environ, {'XDG_DATA_HOME': 'relative/data'}):
            self.assertEqual(INSTALL.data_dir(), Path.home() / '.local' / 'share' / 'forge' / 'dash')


@unittest.skipIf(os.name == 'nt', 'drives forge through bash and a stand-in shell program')
class CommandTests(unittest.TestCase):
    """`forge dash install` and `forge dash open` from a copy of forge's launcher (so this checkout's own
    build, which comes first, is not in the way), with a release whose program for this machine is a
    stand-in that prints the forge it was given and its arguments."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='forge-dash-cmd-'))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = self.tmp / 'forge'
        (self.root / 'scripts').mkdir(parents=True)
        for name in ['forge', 'VERSION', 'scripts/forge-win.sh', 'scripts/forge-lib-env.sh', 'scripts/forge-lib-git.sh',
                     'scripts/forge-dash-install.py', 'scripts/forge_certs.py', 'scripts/forge_reach.py',
                     'scripts/forge_start.py', 'scripts/forge_posix.py']:
            shutil.copy2(ROOT / name, self.root / name)
        self.version = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
        self.name = INSTALL.asset(*INSTALL.machine())
        self.stand_in = b'#!/bin/sh\nprintf "%s\\n" "$FORGE_DASH_FORGE" "$@"\n'
        self.place = release(self.tmp / 'releases', self.version, {self.name: self.stand_in})
        self.data = self.tmp / 'data'
        self.state = self.tmp / 'state' / 'forge' / 'dash'
        self.env = dict(os.environ, XDG_DATA_HOME=str(self.data), FORGE_DASH_RELEASES=str(self.tmp / 'releases'),
                        XDG_STATE_HOME=str(self.tmp / 'state'), HOME=str(self.tmp / 'home'),
                        PATH=os.environ.get('PATH', ''))
        for name in ['FORGE_DASH_BIN', 'FORGE_DASH_FORGE', 'CI', 'DISPLAY', 'WAYLAND_DISPLAY']:
            self.env.pop(name, None)
        self.program = self.data / 'forge' / 'dash' / 'forge-dash'

    def forge(self, *args):
        return subprocess.run(['bash', str(self.root / 'forge'), 'dash', *args], env=self.env,
                              capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)

    def on_a_terminal(self, *args, answer: str, typed_ahead: bytes = b''):
        """forge dash on a pseudo-terminal, answering the question it asks with `answer`; typed_ahead is
        typed before the question shows."""
        import pty
        leader, follower = pty.openpty()
        try:
            if typed_ahead:
                os.write(leader, typed_ahead)
            proc = subprocess.Popen(['bash', str(self.root / 'forge'), 'dash', *args], env=self.env,
                                    stdin=follower, stdout=subprocess.PIPE, stderr=follower)
            self.addCleanup(lambda: proc.poll() is None and proc.kill())
            seen, answered, deadline = b'', False, time.time() + 90
            while True:
                ended = proc.poll() is not None or time.time() > deadline
                if select.select([leader], [], [], 0 if ended else 0.1)[0]:
                    seen += os.read(leader, 4096)
                    if b'?' in seen and not answered:
                        os.write(leader, answer.encode() + b'\n')
                        answered = True
                elif ended:
                    break
            out, _ = proc.communicate(timeout=10)
            return proc.returncode, out.decode(), seen.decode(errors='replace')
        finally:            # not before all is read: when the last one closes the follower, a Mac throws away what is unread
            os.close(follower)
            os.close(leader)

    def test_install_needs_a_yes_off_a_terminal(self):
        result = self.forge('install')
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn('add --yes', result.stderr)
        self.assertFalse(self.program.exists())

    def test_install_yes_fetches_checks_and_installs_the_program_open_then_runs(self):
        result = self.forge('install', '--yes')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Installed the dashboard app of forge %s' % self.version, result.stderr)
        self.assertNotIn('--once', result.stderr)  # an icon opens the app's own window, and this release has none
        self.assertEqual(self.program.read_bytes(), self.stand_in)
        opened = self.forge('open', '--no-browser')
        self.assertEqual(opened.returncode, 0, opened.stderr)
        self.assertEqual(opened.stdout.splitlines()[1:], ['open', '--no-browser'])
        self.assertEqual(opened.stderr, '')

    def test_with_its_window_the_app_gets_an_icon_once_and_the_question_says_where(self):
        release(self.tmp / 'whole', self.version, {
            self.name: self.stand_in, INSTALL.window_asset(*INSTALL.machine()): b'#!/bin/sh\n'})
        self.env.update(FORGE_DASH_RELEASES=str(self.tmp / 'whole'), DISPLAY=':0')
        asks = 'into %s, and put Forge %s? [y/N]' % (self.data / 'forge' / 'dash', INSTALL.ICON_WORDS[INSTALL.machine()[0]])
        code, _, said = self.on_a_terminal('install', answer='y')
        self.assertEqual(code, 0, said)
        self.assertIn(asks, said)
        lines = said.splitlines()
        self.assertEqual(lines[-2:], ['icon', '--once'])  # what the program was asked for,
        self.assertIn('forge', lines[-3])  # and which forge's app the icon is to open
        # Later it only brings up to date what is there, so nothing is said of it: the program keeps the note.
        self.state.mkdir(parents=True)
        (self.state / 'icon.json').write_text('{"added":"2026-12-25T10:00:00Z"}\n', encoding='utf-8')
        code, _, said = self.on_a_terminal('install', answer='y')
        self.assertEqual(code, 0, said)
        self.assertNotIn('and put Forge', said)
        self.assertEqual(said.splitlines()[-2:], ['icon', '--once'])

    def test_an_icon_that_could_not_be_added_does_not_break_the_install(self):
        with mock.patch.object(INSTALL.subprocess, 'run', side_effect=OSError('Exec format error')), \
                mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            INSTALL.add_icon(self.program)
        self.assertIn('Exec format error', said.getvalue())
        self.assertIn('`forge dash icon` adds it', said.getvalue())

    def test_an_app_that_windows_does_not_let_start_is_told_of_once(self):
        for opens, count in ((False, 1), (True, 0)):    # when it opens right after, that says so
            with self.subTest(opens=opens), mock.patch.object(INSTALL.subprocess, 'run', side_effect=windows_said(4551)), \
                    mock.patch('sys.stderr', new_callable=io.StringIO) as said:
                INSTALL.add_icon(self.program, opens)
            self.assertEqual(said.getvalue().count('Windows does not let the app start'), count, said.getvalue())
            self.assertNotIn('`forge dash icon`', said.getvalue())

    def test_a_program_that_does_not_start_says_why(self):
        self.assertEqual(self.forge('install', '--yes').returncode, 0)
        self.program.write_bytes(b'#!/no/such/interpreter\n')
        for args in (['open'], ['status'], []):
            with self.subTest(args=args):
                result = self.forge(*args)
                self.assertEqual(result.returncode, 126, result.stderr)
                self.assertIn('forge dash: the app does not start: ', result.stderr)
                self.assertIn('`forge ui` shows your runs in the browser', result.stderr)
        self.program.write_bytes(b'#!/bin/sh\necho "$*"; exit 3\n')   # and one that starts has the last word
        self.assertEqual([self.forge('open').returncode, self.forge('open').stderr], [3, ''])
        bare = self.forge()
        self.assertEqual([bare.returncode, bare.stderr], [2, '--help\n'])

    def test_a_linux_without_a_desktop_is_promised_no_icon(self):
        with mock.patch.dict(os.environ, {'XDG_STATE_HOME': str(self.tmp / 'state')}), \
                mock.patch.object(INSTALL, 'machine', return_value=('linux', 'amd64')):
            for name in ['DISPLAY', 'WAYLAND_DISPLAY']:
                os.environ.pop(name, None)
            self.assertEqual(INSTALL.icon_place(), '')
            os.environ['WAYLAND_DISPLAY'] = 'wayland-0'
            self.assertEqual(INSTALL.icon_place(), 'among your programs')

    def test_install_refuses_a_wrong_checksum(self):
        (self.place / self.name).write_bytes(b'#!/bin/sh\necho tampered\n')
        result = self.forge('install', '--yes')
        self.assertEqual(result.returncode, 1)
        self.assertIn('does not match its checksum', result.stderr)
        self.assertFalse(self.program.exists())

    def test_open_off_a_terminal_downloads_nothing_and_says_how(self):
        result = self.forge('open')
        self.assertEqual(result.returncode, 127)
        self.assertEqual(len(result.stderr.splitlines()), 1, result.stderr)
        self.assertIn('`forge dash install` downloads it', result.stderr)
        self.assertFalse((self.data / 'forge').exists())

    def test_open_on_a_terminal_asks_and_a_no_downloads_nothing(self):
        code, _, said = self.on_a_terminal('open', answer='n')
        self.assertEqual(code, 127)
        self.assertIn('The dashboard app is not installed. Download the dashboard app of forge %s' % self.version, said)
        self.assertIn('[y/N]', said)
        self.assertFalse(self.program.exists())

    def test_an_enter_pressed_before_the_question_is_not_its_answer(self):
        code, _, said = self.on_a_terminal('install', answer='y', typed_ahead=b'\n\n')
        self.assertEqual(code, 0, said)
        self.assertEqual(self.program.read_bytes(), self.stand_in)

    def test_open_on_a_terminal_asks_and_a_yes_installs_and_opens(self):
        code, out, said = self.on_a_terminal('open', '--no-browser', answer='y')
        self.assertEqual(code, 0, said)
        self.assertEqual(self.program.read_bytes(), self.stand_in)
        self.assertEqual(out.splitlines()[1:], ['open', '--no-browser'])

    def test_after_a_forge_update_open_offers_the_matching_program(self):
        self.assertEqual(self.forge('install', '--yes').returncode, 0)
        record = self.data / 'forge' / 'dash' / 'install.json'
        old = json.loads(record.read_text(encoding='utf-8'))
        record.write_text(json.dumps(dict(old, version='0.1')), encoding='utf-8')
        self.program.write_bytes(b'#!/bin/sh\necho old program\n')
        # Off a terminal: a note, and the old program runs.
        result = self.forge('open')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('the app is from forge 0.1 and this is forge %s' % self.version, result.stderr)
        self.assertEqual(result.stdout, 'old program\n')
        # On a terminal: asked, and a yes brings the matching one, which then opens.
        code, out, said = self.on_a_terminal('open', answer='y')
        self.assertIn('forge is now %s, and its dashboard app is from 0.1' % self.version, said)
        self.assertEqual(code, 0, said)
        self.assertEqual(self.program.read_bytes(), self.stand_in)
        self.assertEqual(out.splitlines()[1:], ['open'])
        self.assertEqual(json.loads(record.read_text(encoding='utf-8'))['version'], self.version)

    def test_help_names_install(self):
        result = self.forge('--help')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('install fetches it', result.stdout)
        self.assertIn('`forge dash install` downloads it', result.stdout)


if __name__ == '__main__':
    unittest.main()
