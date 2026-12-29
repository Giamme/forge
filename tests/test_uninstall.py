"""forge uninstall: what goes, what stays, and when it says no (scripts/forge-uninstall.py)."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_locations  # noqa: E402
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402

spec = importlib.util.spec_from_file_location('forge_uninstall', ROOT / 'scripts' / 'forge-uninstall.py')
uninstall = importlib.util.module_from_spec(spec)
spec.loader.exec_module(uninstall)

APP = '''#!/usr/bin/env bash
echo "$*" >> "$APP_CALLS"
exit "${APP_ANSWERS:-0}"
'''

# A window of the app that does not end when it is asked to, as a Mac's whose page wants an answer from the person first.
WINDOW = '''
import hashlib, hmac, http.server, json, os, signal, socketserver, sys
signal.signal(signal.SIGTERM, lambda *_: open(sys.argv[2], 'a').write('asked '))

class Hello(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        nonce = json.loads(self.rfile.read(int(self.headers['Content-Length'])))['nonce']
        proof = hmac.new(self.headers['X-Forge-Window-Token'].encode(), nonce.encode(), hashlib.sha256).hexdigest()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps({'proof': proof}).encode())

    def log_message(self, *_):
        pass

class Server(http.server.HTTPServer):
    server_bind = socketserver.TCPServer.server_bind    # http.server looks up its own name first, which takes a Mac half a minute

server = Server(('127.0.0.1', 0), Hello)
with open(sys.argv[1] + '.new', 'w') as live:
    json.dump({'pid': os.getpid(), 'port': server.server_address[1], 'token': 'secret'}, live)
os.replace(sys.argv[1] + '.new', sys.argv[1])
server.serve_forever()
'''


class UninstallTests(unittest.TestCase):
    def setUp(self):
        folder = Path(tempfile.mkdtemp(prefix='forge-uninstall-')).resolve()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        self.home = folder / 'Ada'
        self.calls = self.home.parent / 'calls'
        for name in ('.claude/skills', '.codex/skills', '.openclaude/skills/forge', 'other/forge', 'bin'):
            (self.home / name).mkdir(parents=True)
        forge_posix.link_folder(ROOT, self.home / '.claude/skills/forge')
        forge_posix.link_folder(self.home / 'other/forge', self.home / '.codex/skills/forge')
        for name in ('.openclaude/skills/forge/mine.md', '.gemini/config/skills/forge/.forge-installed', '.gemini/config/skills/forge/SKILL.md',
                     '.local/share/forge/dash/forge-dash', '.local/share/forge/dash/models/voice.onnx', '.local/share/forge/toolchains/go/bin/go',
                     '.local/share/forge/dataset/dataset.sqlite', '.local/share/forge/plans/early/goal.md', '.config/forge/setup.json',
                     '.local/state/forge/dash/window/Default/Cookies', '.local/state/forge/dash/layouts.json'):
            path = self.home / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('x' * 5000)
        app = self.home / 'bin/forge-dash'
        app.write_bytes(APP.encode())
        app.chmod(0o755)
        self.env = {name: value for name, value in os.environ.items() if not name.startswith(('XDG_', 'FORGE_'))}
        self.env.update(HOME=str(self.home), USERPROFILE=str(self.home), LOCALAPPDATA=str(self.home / 'AppData/Local'),
                        FORGE_DASH_BIN=str(app), APP_CALLS=str(self.calls), PYTHONDONTWRITEBYTECODE='1')
        self.before = self.everything()

    def everything(self):
        """What is in the home folder, but for the python3 that forge makes itself on some Windows computers."""
        found = (path.relative_to(self.home) for path in files_and_links(self.home))
        return sorted(str(path) for path in found if path.parts[0] != 'AppData')

    def forge(self, *args, **env):
        done = subprocess.run(forge_proc.bash_cmd(ROOT / 'forge', 'uninstall', *args), env=dict(self.env, **env), stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, encoding='utf-8', timeout=120)
        return done.returncode, done.stdout, done.stderr

    def run_dir(self, path):
        """A run in ``path`` that forge lists."""
        path.mkdir(parents=True, exist_ok=True)
        (path / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        listed = self.home / '.config/forge/runs/0123456789abcdef.txt'
        listed.parent.mkdir(parents=True, exist_ok=True)
        with listed.open('a') as names:
            names.write(f'{path}\n')
        return path

    def test_what_can_be_had_again_goes_and_what_was_made_stays(self):
        code, out, err = self.forge('--yes')
        self.assertEqual((code, err), (0, ''))
        self.assertEqual(self.calls.read_text().split(), ['status', 'stop'])
        self.assertEqual(self.everything(), [str(Path(name)) for name in (
            '.codex/skills/forge', '.config/forge/setup.json', '.local/share/forge/dataset/dataset.sqlite', '.local/share/forge/plans/early/goal.md',
            '.local/state/forge/dash/layouts.json', '.openclaude/skills/forge/mine.md', 'bin/forge-dash')])
        self.assertTrue((ROOT / 'SKILL.md').is_file())      # what the link led to
        self.assertIn('the link for Claude Code: ~', out)
        self.assertIn('leads to another forge', out)
        self.assertIn('is a folder of its own', out)
        self.assertEqual(out.splitlines()[-1], f'Now forge itself: delete {ROOT}')
        again = self.forge('--yes')
        self.assertEqual(again[0], 0)
        self.assertIn('gone from here already', again[1])

    def test_to_look_changes_nothing(self):
        code, out, err = self.forge('--dry-run')
        self.assertEqual((code, err, self.everything(), self.calls.exists()), (0, '', self.before, False))
        self.assertIn('This stays, unless you add --all:', out)

    def test_what_forge_leaves_alone_is_named_before_the_question(self):
        shop, trees = self.home / 'src/shop', self.home / 'src/.forge-worktrees'
        for folder in (shop / '.forge/plans', trees / 'early/till', trees / 'early/stock', self.home / '.local/share/forge/worktrees/late/till'):
            folder.mkdir(parents=True)
        subprocess.run(['git', 'init', '-q', str(shop)], env=self.env, check=True)
        for name in ('own', 'late', '../src/shop/.forge/plans/inside', '../.local/share/forge/plans/early'):
            self.run_dir(self.home / 'plans' / name)
        with mock.patch.dict(os.environ, self.env, clear=True):
            for tree in (trees / 'early/till', trees / 'early/stock', self.home / '.local/share/forge/worktrees/late/till'):
                self.assertTrue(forge_locations.add_worktree(tree, shop))
        code, out, err = self.forge('--dry-run')
        self.assertEqual((code, err), (0, ''))
        self.assertIn('1 of the 4 runs themselves, the worktrees of 1 run: ~', out)
        short = lambda *names: os.path.join('~', *names)  # noqa: E731
        self.assertEqual(out.partition('This is left alone:\n')[2].splitlines(), ['  ' + line for line in (
            f'{short("src", "shop")}: .forge, 2 worktrees in {short("src", ".forge-worktrees")}, the branches that begin with forge/',
            f'{short("plans")}: 2 runs',
            f'{short(".openclaude", "skills", "forge")} is a folder of its own',
            f'{short(".codex", "skills", "forge")} leads to another forge, {short("other", "forge")}')])

    def test_without_a_yes_nothing_goes(self):
        code, out, err = self.forge()
        self.assertEqual((code, self.everything(), self.calls.exists()), (2, self.before, False))
        self.assertIn('nobody is here to be asked', err)

    def test_ctrl_c_is_a_no(self):
        for how in ({'side_effect': KeyboardInterrupt}, {'return_value': ''}):
            with mock.patch('sys.stdin') as typed, mock.patch('sys.stderr'):
                typed.readline = mock.Mock(**how)
                self.assertFalse(uninstall.yes('Take it away?'))

    @unittest.skipIf(os.name == 'nt', 'Windows ends a program without asking it')
    def test_a_window_that_asks_first_is_closed_all_the_same(self):
        live, asked = self.home / '.local/state/forge/dash/window.json', self.home / 'asked'
        window = subprocess.Popen([sys.executable, '-c', WINDOW, str(live), str(asked)])
        self.addCleanup(window.wait)
        self.addCleanup(window.kill)
        deadline = time.monotonic() + 20
        while not live.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        threading.Thread(target=window.wait, daemon=True).start()       # its number is given back as it ends
        with mock.patch.object(uninstall, 'PATIENCE', 0.5):
            uninstall.close_window(self.home / '.local/state/forge')
        self.assertEqual((window.wait(20), asked.read_text()), (-signal.SIGKILL, 'asked '))

    def test_where_the_app_was_never_installed_nothing_is_said_of_it(self):
        code, out, err = self.forge('--yes', FORGE_DASH_BIN=str(self.home / 'bin/none'))
        self.assertEqual((code, err), (0, ''))

    def test_an_app_that_does_not_stop_keeps_everything(self):
        code, out, err = self.forge('--yes', APP_ANSWERS='4')
        self.assertEqual((code, self.everything()), (3, self.before))
        self.assertIn('nothing was taken away', err)

    def test_not_while_a_run_is_at_work(self):
        run = self.run_dir(self.home / 'plans/late')
        (run / 'scheduler.live').write_text(json.dumps(forge_proc.named(os.getpid())))
        before = self.everything()
        code, out, err = self.forge('--yes', '--all')
        self.assertEqual((code, self.everything(), self.calls.exists()), (3, before, False))
        self.assertIn('a run is at work', err)
        (run / 'scheduler.live').unlink()
        self.assertEqual(self.forge('--yes')[0], 0)

    def test_all_deletes_the_runs_and_the_settings_too(self):
        self.run_dir(self.home / '.local/share/forge/plans/early')
        own = self.run_dir(self.home / 'plans/own')
        code, out, err = self.forge('--all', '--yes')
        self.assertEqual((code, err), (0, ''))
        self.assertIn('1 of the 2 runs themselves', out)
        self.assertEqual([name for name in self.everything() if '.local' in name or '.config' in name], [])
        self.assertTrue((own / 'tasks.tsv').is_file())

    def test_the_last_line_names_what_takes_forge_itself_away(self):
        package = self.home / 'lib/node_modules/@giamme/forge'
        package.mkdir(parents=True)
        with mock.patch.object(uninstall, 'SKILL', package):
            for windows, npm in ((False, 'npm'), (True, 'npm.cmd')):
                with mock.patch.object(uninstall.forge_posix, 'IS_WINDOWS', windows):
                    self.assertEqual(uninstall.itself(), f'Now forge itself: {npm} uninstall -g @giamme/forge')
            with mock.patch.object(uninstall.os, 'access', return_value=False), mock.patch.object(uninstall.forge_posix, 'IS_WINDOWS', False):
                self.assertEqual(uninstall.itself(), 'Now forge itself: sudo npm uninstall -g @giamme/forge')


def files_and_links(top):
    """Every file under ``top``, and every link to a folder, which is not gone into."""
    for path in Path(top).iterdir():
        if path.is_dir() and not forge_posix.is_link(path):
            yield from files_and_links(path)
        else:
            yield path


if __name__ == '__main__':
    unittest.main()
