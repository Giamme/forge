"""`forge dash build` (scripts/forge-dash-build.py): what the dashboard app's build needs, offered and
fetched from a local mirror laid out as go.dev/dl and nodejs.org/dist are, checked by SHA-256, then
the build itself.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import tarfile
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]


def load():
    spec = importlib.util.spec_from_file_location('forge_dash_build', ROOT / 'scripts' / 'forge-dash-build.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BUILD = load()


def tarball(path: Path, files: dict, links: dict = None):
    """A .tar.gz of files ({name: (text, executable)}) and symlinks ({name: target})."""
    with tarfile.open(path, 'w:gz') as tar:
        for name, (text, executable) in files.items():
            data = text.encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = 0o755 if executable else 0o644
            tar.addfile(info, io.BytesIO(data))
        for name, target in (links or {}).items():
            info = tarfile.TarInfo(name)
            info.type = tarfile.SYMTYPE
            info.linkname = target
            tar.addfile(info)
    return hashlib.sha256(path.read_bytes()).hexdigest()


FAKE_GO = '#!/bin/sh\n[ "$1 $2" = "env GOVERSION" ] && echo go1.27.5\n'
FAKE_NODE = '#!/bin/sh\necho v24.11.1\n'
FAKE_NPM = '#!/bin/sh\nexit 0\n'


def mirror(folder: Path) -> dict:
    """go/ and node/ as their sites lay them out, for linux amd64; returns the archives' checksums."""
    (folder / 'go').mkdir(parents=True)
    go_sum = tarball(folder / 'go' / 'go1.27.5.linux-amd64.tar.gz', {'go/bin/go': (FAKE_GO, True), 'go/VERSION': ('go1.27.5', False)})
    (folder / 'go' / 'index.json').write_text(json.dumps([
        {'version': 'go1.28rc1', 'stable': False, 'files': []},
        {'version': 'go1.27.5', 'stable': True, 'files': [
            {'filename': 'go1.27.5.src.tar.gz', 'os': '', 'arch': '', 'kind': 'source', 'sha256': '0' * 64},
            {'filename': 'go1.27.5.darwin-arm64.tar.gz', 'os': 'darwin', 'arch': 'arm64', 'kind': 'archive', 'sha256': '1' * 64, 'size': 70e6},
            {'filename': 'go1.27.5.linux-amd64.tar.gz', 'os': 'linux', 'arch': 'amd64', 'kind': 'archive', 'sha256': go_sum, 'size': 75e6},
        ]}]), encoding='utf-8')
    top = 'node-v24.11.1-linux-x64'
    (folder / 'node' / 'v24.11.1').mkdir(parents=True)
    node_sum = tarball(folder / 'node' / 'v24.11.1' / (top + '.tar.gz'),
                       {top + '/bin/node': (FAKE_NODE, True), top + '/lib/node_modules/npm/bin/npm-cli.js': (FAKE_NPM, True)},
                       {top + '/bin/npm': '../lib/node_modules/npm/bin/npm-cli.js'})
    (folder / 'node' / 'v24.11.1' / 'SHASUMS256.txt').write_text(
        '%s  %s.tar.gz\n%s  node-v24.11.1-darwin-arm64.tar.gz\n' % (node_sum, top, '2' * 64), encoding='utf-8')
    (folder / 'node' / 'index.json').write_text(json.dumps([
        {'version': 'v25.2.0', 'lts': False, 'files': ['linux-x64']},
        {'version': 'v24.11.1', 'lts': 'Krypton', 'files': ['linux-x64', 'osx-arm64-tar', 'win-x64-zip']},
        {'version': 'v20.19.0', 'lts': 'Iron', 'files': ['linux-x64']},
    ]), encoding='utf-8')
    return {'go': go_sum, 'node': node_sum}


@unittest.skipIf(os.name == 'nt', 'the fake Go and Node are shell scripts')
class BuildTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='forge-dash-build-'))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.sums = mirror(self.tmp / 'mirror')
        self.empty = self.tmp / 'empty-path'
        self.empty.mkdir()
        patch = mock.patch.dict(os.environ, {'XDG_DATA_HOME': str(self.tmp / 'data'), 'PATH': str(self.empty),
                                             'FORGE_DASH_TOOLCHAINS': str(self.tmp / 'mirror')})
        patch.start()
        self.addCleanup(patch.stop)
        # What is built here has no icon to add, least of all on the desktop of whoever runs this.
        icon = mock.patch.object(BUILD.INSTALL, 'add_icon')
        self.add_icon = icon.start()
        self.addCleanup(icon.stop)
        self.toolchains = self.tmp / 'data' / 'forge' / 'toolchains'

    def test_the_newest_stable_go_and_long_term_node_for_the_machine(self):
        go = BUILD.go_download('linux', 'amd64')
        self.assertEqual((go['version'], go['file'], go['sha256']), ('go1.27.5', 'go1.27.5.linux-amd64.tar.gz', self.sums['go']))
        node = BUILD.node_download('linux', 'amd64')
        self.assertEqual((node['version'], node['file'], node['sha256']), ('v24.11.1', 'node-v24.11.1-linux-x64.tar.gz', self.sums['node']))
        self.assertEqual(BUILD.node_download('darwin', 'arm64')['file'], 'node-v24.11.1-darwin-arm64.tar.gz')
        with self.assertRaises(BUILD.Refused):
            BUILD.go_download('linux', 'arm64')

    def test_fetched_tools_are_found_and_nothing_else_changes(self):
        self.assertIsNone(BUILD.find_go('linux'))
        self.assertIsNone(BUILD.find_node('linux'))
        BUILD.fetch(BUILD.go_download('linux', 'amd64'), 'go')
        BUILD.fetch(BUILD.node_download('linux', 'amd64'), 'node')
        self.assertEqual(BUILD.find_go('linux'), str(self.toolchains / 'go' / 'bin' / 'go'))
        self.assertEqual(BUILD.find_node('linux'), str(self.toolchains / 'node' / 'bin'))
        self.assertEqual(json.loads((self.toolchains / 'go.json').read_text())['version'], 'go1.27.5')
        self.assertEqual(sorted(p.name for p in self.toolchains.iterdir()), ['go', 'go.json', 'node', 'node.json'])
        self.assertEqual(os.environ['PATH'], str(self.empty))

    def test_a_wrong_checksum_installs_nothing(self):
        download = BUILD.go_download('linux', 'amd64')
        download['sha256'] = 'f' * 64
        with self.assertRaises(BUILD.Refused) as caught:
            BUILD.fetch(download, 'go')
        self.assertIn('does not match its checksum', str(caught.exception))
        self.assertEqual(list(self.toolchains.iterdir()), [])

    def test_an_archive_that_reaches_out_of_its_folder_is_refused(self):
        for name, files, links in [
            ('dotdot', {'go/../../evil': ('x', False)}, None),
            ('absolute', {'/tmp/evil': ('x', False)}, None),
            ('link', {}, {'go/bin/evil': '../../../../etc/passwd'}),
        ]:
            with self.subTest(name):
                archive = self.tmp / (name + '.tar.gz')
                tarball(archive, files, links)
                with self.assertRaises(BUILD.Refused):
                    BUILD.unpack(archive, self.tmp / ('out-' + name))
                self.assertFalse((self.tmp / 'evil').exists())

    def test_check_says_what_is_missing_and_changes_nothing(self):
        with mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            self.assertEqual(BUILD.main(['--check']), 1)
        self.assertIn('Go:   missing', said.getvalue())
        self.assertIn('Node: missing', said.getvalue())
        self.assertFalse(self.toolchains.exists())

    def test_off_a_terminal_it_asks_for_yes(self):
        with mock.patch.object(BUILD.INSTALL, 'interactive', return_value=False), \
                mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            self.assertEqual(BUILD.main([]), 2)
        self.assertIn('add --yes', said.getvalue())
        self.assertIn('Go go1.27.5', said.getvalue())
        self.assertIn('Node v24.11.1', said.getvalue())
        self.assertFalse(self.toolchains.exists())

    def test_a_no_on_the_terminal_gets_nothing(self):
        with mock.patch.object(BUILD.INSTALL, 'interactive', return_value=True), \
                mock.patch.object(BUILD.INSTALL, 'ask', return_value=False), \
                mock.patch('sys.stderr', new_callable=io.StringIO):
            self.assertEqual(BUILD.main([]), 1)
        self.assertFalse(self.toolchains.exists())

    def test_yes_fetches_what_is_missing_then_builds_with_it(self):
        built = []
        with mock.patch.object(BUILD.INSTALL, 'machine', return_value=('linux', 'amd64')), \
                mock.patch.object(BUILD, 'window_libraries_missing', return_value=[]), \
                mock.patch.object(BUILD, 'build', side_effect=lambda go, node, system, *_: built.append((go, node, system))), \
                mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            self.assertEqual(BUILD.main(['--yes']), 0, said.getvalue())
        self.assertEqual(built, [(str(self.toolchains / 'go' / 'bin' / 'go'), str(self.toolchains / 'node' / 'bin'), 'linux')])
        self.assertIn('forge dash open', said.getvalue())

    def test_a_build_on_a_terminal_gives_the_app_its_icon_and_a_script_that_builds_gets_none(self):
        for interactive in (True, False):
            self.add_icon.reset_mock()
            with self.subTest(interactive=interactive), \
                    mock.patch.object(BUILD.INSTALL, 'machine', return_value=('linux', 'amd64')), \
                    mock.patch.object(BUILD.INSTALL, 'interactive', return_value=interactive), \
                    mock.patch.object(BUILD, 'window_libraries_missing', return_value=[]), \
                    mock.patch.object(BUILD, 'build'), \
                    mock.patch('sys.stderr', new_callable=io.StringIO) as said:
                self.assertEqual(BUILD.main(['--yes']), 0, said.getvalue())
                self.assertEqual([call.args for call in self.add_icon.call_args_list],
                                 [(BUILD.DASH / 'bin' / 'forge-dash',)] if interactive else [])

    def test_the_build_runs_the_page_then_both_programs(self):
        calls = []

        def run(argv, cwd=None, env=None, **_):
            calls.append((argv, Path(cwd), env))
            return mock.Mock(returncode=0)

        (self.empty / 'npm').write_text(FAKE_NPM)
        (self.empty / 'npm').chmod(0o755)
        with mock.patch.object(BUILD.subprocess, 'run', side_effect=run), \
                mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            BUILD.build('/opt/go/bin/go', str(self.empty), 'linux')
        self.assertRegex(said.getvalue(), r'\[(3/3|4/4)\] Building its window \(go build\): done')
        steps = [(argv[1:3], cwd.name) for argv, cwd, _ in calls]
        self.assertIn((['run', 'build'], 'web'), steps)
        self.assertEqual(calls[-2][0][0], '/opt/go/bin/go')
        self.assertIn('-o', calls[-2][0])
        self.assertEqual(calls[-1][1].name, 'window')
        self.assertIn('purego production', calls[-1][0])
        env = calls[-1][2]
        self.assertTrue(env['PATH'].startswith('/opt/go/bin' + os.pathsep))
        self.assertEqual(env['CGO_ENABLED'], '0')
        self.assertNotIn('GOTOOLCHAIN', env)

    def test_every_build_of_the_window_names_the_same_mac(self):
        """The system that the window says it was made for decides what WebKit lets its pages do, and how it looks: a
        build by hand, by this command, by the release and by CI's try of it (smoke.sh) must not differ in it."""
        flags = {system: BUILD.build_steps('go', '', system)[-1][1] for system in ('darwin', 'linux')}
        self.assertIn('-s -w -macsdk=' + BUILD.MAC_SDK, flags['darwin'])
        self.assertIn('-s -w', flags['linux'])
        makefile = (BUILD.DASH / 'Makefile').read_text(encoding='utf-8')
        self.assertIn('\nMAC_SDK := %s\n' % BUILD.MAC_SDK, makefile)
        self.assertEqual(makefile.count('-macsdk=$(MAC_SDK)'), 2)  # `make` and `make release`
        self.assertIn('-macsdk=%s' % BUILD.MAC_SDK, (BUILD.DASH / 'window' / 'smoke.sh').read_text(encoding='utf-8'))
        go = re.search(r'(?m)^go 1\.(\d+)', (BUILD.DASH / 'window' / 'go.mod').read_text(encoding='utf-8'))
        self.assertGreaterEqual(int(go.group(1)), 27)  # the first linker with -macsdk

    def test_the_window_packages_for_each_package_manager(self):
        with mock.patch.object(BUILD.os, 'geteuid', return_value=1000):
            self.assertEqual(BUILD.package_command('apt-get'),
                             ['sudo', 'apt-get', 'install', '-y', 'libgtk-4-1', 'libwebkitgtk-6.0-4'])
        with mock.patch.object(BUILD.os, 'geteuid', return_value=0):
            self.assertEqual(BUILD.package_command('dnf')[:2], ['dnf', 'install'])


class Terminal(io.StringIO):
    """A stderr that says it is a terminal."""
    encoding = 'utf-8'

    def isatty(self):
        return True


class StatusTests(unittest.TestCase):
    """Each phase shows that it is alive: a slow go.dev, a long download or a quiet go build must never
    look stuck."""

    def setUp(self):
        patch = mock.patch.dict(os.environ, {'CI': ''})
        patch.start()
        self.addCleanup(patch.stop)

    def test_on_a_terminal_the_line_is_redrawn_with_the_time_and_ends_with_a_tick(self):
        screen = Terminal()
        with BUILD.Status('Looking up the newest Go at https://go.dev/dl', stream=screen) as status:
            deadline = time.monotonic() + 20    # a busy Mac draws fewer than the ten a second that it is asked for
            while screen.getvalue().count('\r') < 3 and time.monotonic() < deadline:
                time.sleep(0.02)
            self.assertGreaterEqual(screen.getvalue().count('\r'), 3, 'redrawn while it waits')
        drawn = screen.getvalue()
        self.assertRegex(drawn, r'Looking up the newest Go at https://go\.dev/dl \u00b7 \d+ s')
        self.assertTrue(drawn.rstrip().split('\r')[-1].startswith(status.marks[0] + ' '), drawn[-120:])
        self.assertTrue(drawn.endswith('\n'))

    def test_a_failed_phase_ends_with_a_cross(self):
        screen = Terminal()
        with self.assertRaises(BUILD.Refused):
            with BUILD.Status('Downloading Go go1.27.5', '1/4', stream=screen) as status:
                raise BUILD.Refused('cannot download')
        self.assertIn(status.marks[1] + ' [1/4] Downloading Go go1.27.5', screen.getvalue())

    def test_a_download_shows_a_bar(self):
        status = BUILD.Status('Downloading Go', stream=Terminal())
        status.bar(35_400_000, 71_000_000)
        self.assertEqual(status.detail, status.bar_full * 9 + status.bar_empty * 11 + ' 35 of 71 MB')
        status.bar(1_200_000, 0)
        self.assertEqual(status.detail, '1.2 MB')

    def test_off_a_terminal_a_line_at_the_start_and_one_at_the_end(self):
        with mock.patch('sys.stderr', new_callable=io.StringIO) as said:
            with BUILD.Status('Building forge-dash (go build)', '3/5', stream=io.StringIO()):
                pass
        self.assertEqual(said.getvalue().splitlines(), [
            'forge dash build: [3/5] Building forge-dash (go build)...',
            'forge dash build: [3/5] Building forge-dash (go build): done (0 s)'])

    @unittest.skipIf(os.name == 'nt', 'the step is a shell script')
    def test_a_quiet_step_shows_its_last_line_and_a_failed_one_prints_its_output(self):
        tmp = Path(tempfile.mkdtemp(prefix='forge-dash-step-'))
        self.addCleanup(shutil.rmtree, tmp, True)
        status = BUILD.Status('Building forge-dash (go build)', stream=Terminal())
        BUILD.run_step(['sh', '-c', 'echo "go: downloading golang.org/x/sys v0.40.0"; echo'], tmp, dict(os.environ), status)
        self.assertEqual(status.detail, 'go: downloading golang.org/x/sys v0.40.0')
        with mock.patch.dict(os.environ, {'XDG_DATA_HOME': str(tmp / 'data')}), \
                self.assertRaises(BUILD.Refused) as caught:
            BUILD.run_step(['sh', '-c', 'echo one; echo "main.go:3: undefined: x" >&2; exit 1'], tmp, dict(os.environ), status)
        self.assertIn('main.go:3: undefined: x', str(caught.exception))
        self.assertIn('one', (tmp / 'data' / 'forge' / 'dash-build.log').read_text())


class DialTests(unittest.TestCase):
    """go.dev and nodejs.org list IPv6 addresses first: where IPv6 goes nowhere, each one must be passed
    over after a short wait, and IPv4 tried next, not after every IPv6 address has used the read timeout."""

    def test_an_address_that_does_not_answer_is_passed_over_quickly_and_the_families_alternate(self):
        v6, v4 = BUILD.socket.AF_INET6, BUILD.socket.AF_INET
        infos = [(v6, 1, 6, '', ('2001:db8::%d' % n, 443, 0, 0)) for n in (1, 2, 3)] + \
                [(v4, 1, 6, '', ('192.0.2.%d' % n, 443)) for n in (1, 2)]
        tried = []

        class FakeSocket:
            def __init__(self, family, kind, proto):
                self.family, self.timeouts = family, []

            def settimeout(self, value):
                self.timeouts.append(value)

            def bind(self, at):
                pass

            def connect(self, at):
                tried.append((at[0], self.timeouts[-1]))
                if self.family == v6:
                    raise BUILD.socket.timeout('timed out')

            def close(self):
                pass

        with mock.patch.object(BUILD.socket, 'getaddrinfo', return_value=infos), \
                mock.patch.object(BUILD.socket, 'socket', FakeSocket):
            sock = BUILD.dial(('go.dev', 443), 60)
        self.assertEqual(tried, [('2001:db8::1', BUILD.CONNECT_S), ('192.0.2.1', BUILD.CONNECT_S)])
        self.assertEqual(sock.timeouts[-1], 60, 'once connected, reads wait the read timeout')

    def test_when_nothing_answers_the_last_error_is_raised(self):
        infos = [(BUILD.socket.AF_INET, 1, 6, '', ('192.0.2.1', 443))]

        class Refusing:
            def __init__(self, *args):
                pass

            def settimeout(self, value):
                pass

            def connect(self, at):
                raise ConnectionRefusedError('refused')

            def close(self):
                pass

        with mock.patch.object(BUILD.socket, 'getaddrinfo', return_value=infos), \
                mock.patch.object(BUILD.socket, 'socket', Refusing):
            with self.assertRaises(ConnectionRefusedError):
                BUILD.dial(('go.dev', 443), 60)

    def test_https_goes_through_the_dialer(self):
        self.assertIs(BUILD._Https._create_connection, BUILD.dial)


if __name__ == '__main__':
    unittest.main()
