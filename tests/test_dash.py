"""`forge dash`: the optional dashboard app's command, with and without the app's program.

Without the program, `forge dash` says in one line how to get it and exits 127; every other
command is unchanged. With one (a stand-in here), it runs it with the forge it belongs to. When a
built `dash/bin/forge-dash` is around (or FORGE_DASH_TEST_BIN names one), the real app is also
opened, reused, checked and stopped.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
FORGE = str(ROOT / 'forge')


def alive(pid):
    try:
        os.kill(pid, 0)
    except (ProcessLookupError, OverflowError, PermissionError):
        return False
    return True


class DashCommandTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='forge-dash-test-'))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.env = dict(os.environ, XDG_STATE_HOME=str(self.tmp / 'state'), XDG_DATA_HOME=str(self.tmp / 'data'),
                        XDG_CONFIG_HOME=str(self.tmp / 'config'), FORGE_DASH_BROWSER='off')
        self.env.pop('FORGE_DASH_FORGE', None)

    def dash(self, *args, **env):
        return subprocess.run(['bash', FORGE, 'dash', *args], env=dict(self.env, **env),
                              capture_output=True, text=True, timeout=60)

    def stand_in(self, exit_code=0):
        """A forge-dash that prints the forge it was given and its arguments."""
        path = self.tmp / 'bin' / 'forge-dash'
        path.parent.mkdir()
        path.write_text('#!/bin/sh\nprintf "%%s\\n" "$FORGE_DASH_FORGE" "$@"\nexit %d\n' % exit_code)
        path.chmod(path.stat().st_mode | stat.S_IXUSR)
        return path

    def test_without_the_program_it_says_how_to_get_it(self):
        missing = self.tmp / 'nowhere' / 'forge-dash'
        result = self.dash('open', FORGE_DASH_BIN=str(missing))
        self.assertEqual(result.returncode, 127, result.stderr)
        self.assertEqual(result.stdout, '')
        lines = result.stderr.splitlines()
        self.assertEqual(len(lines), 1, result.stderr)
        self.assertIn('the dashboard app is not installed', lines[0])
        self.assertIn(str(missing), lines[0])
        self.assertIn('forge dash build', lines[0])

    def test_its_help_does_not_need_it(self):
        for flag in ('--help', '-h', 'help'):
            with self.subTest(flag):
                result = self.dash(flag, FORGE_DASH_BIN=str(self.tmp / 'none'))
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(result.stdout.startswith('usage: forge dash '), result.stdout)
                self.assertIn('It is not installed', result.stdout)
                self.assertIn('forge dash build', result.stdout)

    def test_other_commands_do_not_need_it(self):
        result = subprocess.run(['bash', FORGE, '--help'], env=dict(self.env, FORGE_DASH_BIN=str(self.tmp / 'none')),
                                capture_output=True, text=True, timeout=60)
        self.assertIn('  dash      the dashboard app', result.stdout + result.stderr)

    def test_with_the_program_it_runs_it_for_this_forge(self):
        program = self.stand_in(exit_code=3)
        result = self.dash('open', '--no-browser', str(self.tmp), FORGE_DASH_BIN=str(program))
        self.assertEqual(result.returncode, 3, result.stderr)  # the program's own exit code
        forge, *args = result.stdout.splitlines()
        self.assertEqual(os.path.normcase(os.path.realpath(forge)), os.path.normcase(os.path.realpath(ROOT)))
        self.assertEqual(args, ['open', '--no-browser', str(self.tmp)])

    def test_a_forge_named_by_the_caller_is_kept(self):
        program = self.stand_in()
        result = self.dash('status', FORGE_DASH_BIN=str(program), FORGE_DASH_FORGE='/elsewhere/forge')
        self.assertEqual(result.stdout.splitlines(), ['/elsewhere/forge', 'status'])

    def test_on_windows_the_letters_stay_as_the_person_has_them(self):
        """forge's own Python goes by UTF-8 there; the terminals that open in the app are the person's."""
        program = self.stand_in()
        program.write_text('#!/bin/sh\necho "${PYTHONUTF8-unset}"\n')
        self.env.pop('PYTHONUTF8', None)
        self.assertEqual(self.dash('status', FORGE_DASH_BIN=str(program), OSTYPE='msys').stdout, 'unset\n')
        self.assertEqual(self.dash('status', FORGE_DASH_BIN=str(program), OSTYPE='msys', PYTHONUTF8='1').stdout, '1\n')

    def test_bare_it_prints_the_program_help(self):
        program = self.stand_in()
        result = self.dash(FORGE_DASH_BIN=str(program))
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, '')
        self.assertEqual(result.stderr.splitlines()[1:], ['--help'])

    def test_it_finds_a_downloaded_copy(self):
        data = self.tmp / 'data' / 'forge' / 'dash'
        data.mkdir(parents=True)
        program = self.stand_in()
        shutil.move(str(program), str(data / 'forge-dash'))
        if (ROOT / 'dash' / 'bin').exists():
            self.skipTest("this checkout's own build comes first")
        result = self.dash('status', FORGE_DASH_BIN='')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.splitlines()[1:], ['status'])


def real_program():
    named = os.environ.get('FORGE_DASH_TEST_BIN')
    if named:
        return named
    built = ROOT / 'dash' / 'bin' / ('forge-dash.exe' if os.name == 'nt' else 'forge-dash')
    return str(built) if built.is_file() else None


@unittest.skipUnless(real_program(), 'no built forge-dash (make -C dash builds one)')
class DashAppTests(unittest.TestCase):
    """The real app: open, a second open, status, stop. Its data server needs nothing here: an
    empty registry is a desk with no runs."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='forge-dash-app-'))
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.env = dict(os.environ, XDG_STATE_HOME=str(self.tmp / 'state'), XDG_CONFIG_HOME=str(self.tmp / 'config'),
                        XDG_DATA_HOME=str(self.tmp / 'data'), FORGE_DASH_BROWSER='off', FORGE_DASH_PORT='0',
                        FORGE_DASH_BIN=real_program())
        self.env.pop('FORGE_DASH_FORGE', None)
        # No update checks from a test: they would ask npm and GitHub about the harnesses found here.
        settings = self.tmp / 'config' / 'forge' / 'dash'
        settings.mkdir(parents=True)
        (settings / 'prefs.json').write_text(json.dumps({'harnesses.checks': 'off'}), encoding='utf-8')
        self.addCleanup(self.dash, 'stop')

    def dash(self, *args):
        return subprocess.run(['bash', FORGE, 'dash', *args], env=self.env, capture_output=True, text=True, timeout=60)

    def test_open_reuses_and_stop_leaves_nothing(self):
        first = self.dash('open', '--no-browser')
        self.assertEqual(first.returncode, 0, first.stderr)
        link = first.stdout.strip().splitlines()[-1]
        self.assertRegex(link, r'http://127\.0\.0\.1:\d+/\?token=')
        second = self.dash('open', '--no-browser')
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(second.stdout.strip().splitlines()[-1], link)

        status = self.dash('status', '--json')
        self.assertEqual(status.returncode, 0, status.stderr)
        info = json.loads(status.stdout)
        self.assertTrue(info['running'])
        self.assertEqual(os.path.normcase(os.path.realpath(info['forge'])), os.path.normcase(os.path.realpath(ROOT)))

        stopped = self.dash('stop')
        self.assertEqual(stopped.returncode, 0, stopped.stderr)
        deadline = time.monotonic() + 10
        while alive(info['pid']) and time.monotonic() < deadline:
            time.sleep(0.1)
        self.assertFalse(alive(info['pid']), 'the app is still running after stop')
        self.assertEqual(self.dash('status').returncode, 1)
        self.assertEqual(self.dash('stop').returncode, 0)  # nothing running: still 0

    def test_the_token_stays_out_of_logs_and_process_lists_and_the_data_server_wants_its_own(self):
        opened = self.dash('open', '--no-browser')
        self.assertEqual(opened.returncode, 0, opened.stderr)
        link = urllib.parse.urlsplit(re.search(r'http://\S+', opened.stdout).group(0))
        token = urllib.parse.parse_qs(link.query)['token'][0]
        log = (self.tmp / 'state' / 'forge' / 'dash' / 'server.log').read_text(encoding='utf-8', errors='replace')
        self.assertIn('forge-dash on http://127.0.0.1:', log)
        self.assertNotIn(token, log)
        if shutil.which('ps'):
            listed = subprocess.run(['ps', '-eo', 'args'], capture_output=True, text=True).stdout
            self.assertNotIn(token, listed, 'a process shows the token in its arguments')

        base = '%s://%s' % (link.scheme, link.netloc)
        status = {}
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            request = urllib.request.Request(base + '/app/status', headers={'X-Forge-Dash-Token': token})
            with urllib.request.urlopen(request, timeout=10) as response:
                status = json.loads(response.read())
            if status['data_server']['state'] in ('up', 'down', 'no-forge', 'no-python'):
                break
            time.sleep(0.2)
        if status['data_server']['state'] != 'up':
            self.skipTest('the data server is not up here: %s' % status['data_server'])
        data = 'http://127.0.0.1:%d' % status['data_server']['port']
        # Another user of the machine can reach a loopback port: forge-ui answers it nothing but its health.
        for path in ('/api/runs', '/'):
            with self.assertRaises(urllib.error.HTTPError) as refused:
                urllib.request.urlopen(data + path, timeout=10)
            self.assertEqual(refused.exception.code, 403, path)
        with urllib.request.urlopen(data + '/api/health', timeout=10) as response:
            self.assertFalse(json.loads(response.read())['controls'])  # and it takes no write at all
        # The page still reads through the app.
        request = urllib.request.Request(base + '/api/runs', headers={'X-Forge-Dash-Token': token})
        with urllib.request.urlopen(request, timeout=10) as response:
            self.assertIn('runs', json.loads(response.read()))

    def test_the_read_only_setting_reaches_every_change(self):
        opened = self.dash('open', '--no-browser')
        self.assertEqual(opened.returncode, 0, opened.stderr)
        link = urllib.parse.urlsplit(re.search(r'http://\S+', opened.stdout).group(0))
        base = '%s://%s' % (link.scheme, link.netloc)
        token = urllib.parse.parse_qs(link.query)['token'][0]

        def call(method, path, body=None):
            data = None if body is None else json.dumps(body).encode()
            request = urllib.request.Request(base + path, data=data, method=method, headers={
                'X-Forge-Dash-Token': token, 'Content-Type': 'application/json'})
            try:
                with urllib.request.urlopen(request, timeout=10) as response:
                    return response.status, json.loads(response.read() or b'null')
            except urllib.error.HTTPError as error:
                return error.code, None

        status, info = call('GET', '/app/status')
        self.assertEqual(status, 200)
        self.assertFalse(info['read_only'])
        self.assertFalse(info['read_only_flag'])
        self.assertTrue(info['settings'].endswith('prefs.json'), info['settings'])

        self.assertEqual(call('PUT', '/app/prefs/app.read-only', True)[0], 200)
        status, info = call('GET', '/app/status')
        self.assertTrue(info['read_only'])
        self.assertFalse(info['read_only_flag'])
        self.assertEqual(call('POST', '/app/terminals', {})[0], 403)
        status, terminals = call('GET', '/app/terminals')
        self.assertTrue(terminals['read_only'])

        self.assertEqual(call('PUT', '/app/prefs/app.read-only', False)[0], 200)
        status, info = call('GET', '/app/status')
        self.assertFalse(info['read_only'])


if __name__ == '__main__':
    unittest.main()
