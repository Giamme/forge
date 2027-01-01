"""Codex and Claude Code can run the commands of an agent in a sandbox: on Linux it has a list of processes of its own, and most of the
computer is read-only there. A run at work reads as one, and a command that cannot write says so in one line before it does anything.
On Windows Codex keeps forge's list of the runs from its agent too, which is not told as an empty one."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import errno
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import mock_open, patch

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
import forge_sandbox  # noqa: E402

VARIABLES = ('SANDBOX_RUNTIME', 'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED')
WAY_OUT = "This command runs in Codex's sandbox. "
# In a sandbox made here: its first program has the name of the one that makes such sandboxes on Linux.
ANY_WAY_OUT = 'This command runs in a sandbox. '

# What `run` leaves in a plan's folder while it is at work, until its input ends.
AT_WORK = '''import json, os, sys, time
sys.path.insert(0, sys.argv[1])
import forge_flock, forge_proc
os.chdir(sys.argv[2])
lock = open('schedule.lock', 'a')
forge_flock.take(lock)
for name, more in (('scheduler.live', dict(started=time.time())), ('schedule.holder', dict(command='run', at=time.time()))):
    with open(name, 'w') as kept:
        json.dump(dict(forge_proc.named(os.getpid()), **more), kept)
print('at work', flush=True)
sys.stdin.read()
'''


class WordsTests(unittest.TestCase):
    def whose(self, first='/sbin/init', system='linux', tell=forge_sandbox.whose, **said):
        with patch.dict(os.environ, said), patch('builtins.open', mock_open(read_data=first.encode() + b'\0--more\0')), \
                patch.object(sys, 'platform', system):
            for name in VARIABLES:
                if name not in said:
                    os.environ.pop(name, None)
            return tell()

    def test_the_sandbox_of_an_agent_is_told_by_what_it_sets_or_by_its_first_program(self):
        self.assertIsNone(self.whose())
        self.assertEqual(self.whose('codex-linux-sandbox'), "Codex's sandbox")  # with the network on it sets nothing
        self.assertIsNone(self.whose('/usr/local/bin/codex'))                   # a container that was started for Codex itself
        self.assertIsNone(self.whose(CODEX_SANDBOX_NETWORK_DISABLED='1'))       # the user let this command out of it
        self.assertEqual(self.whose('/usr/bin/bwrap', SANDBOX_RUNTIME='1'), "Claude Code's sandbox")
        self.assertEqual(self.whose('bwrap'), 'a sandbox')
        self.assertIsNone(self.whose('bwrap', tell=forge_sandbox.agents))       # around a whole session: what starts in there stays
        self.assertIsNone(self.whose(system='darwin'))
        self.assertEqual(self.whose(system='darwin', CODEX_SANDBOX='seatbelt'), "Codex's sandbox")
        self.assertEqual(self.whose(system='darwin', SANDBOX_RUNTIME='1'), "Claude Code's sandbox")
        for user, sandbox in (('ada', None), ('CodexSandboxOffline', "Codex's sandbox"), ('CodexSandboxOnline', "Codex's sandbox")):
            with patch.object(forge_sandbox, '_account', lambda: user):
                self.assertEqual(self.whose(system='win32', SANDBOX_RUNTIME='1'), sandbox)

    def test_an_error_says_what_to_do_only_where_a_sandbox_is_what_refuses(self):
        def line(number, name='/x/plan/control.lock', folder=None):
            return forge_sandbox.refusal(OSError(number, os.strerror(number), name), folder)
        with patch.object(forge_sandbox, 'whose', lambda: None):
            self.assertEqual(line(errno.EROFS), 'cannot write to /x/plan/control.lock: ' + os.strerror(errno.EROFS))
            self.assertEqual(line(errno.EACCES, 'control.lock', '/x/plan'),
                             'cannot use /x/plan/control.lock: ' + os.strerror(errno.EACCES))
        with patch.object(forge_sandbox, 'whose', lambda: "Codex's sandbox"):
            self.assertIn(WAY_OUT, line(errno.EROFS))
            self.assertEqual(line(errno.ENOSPC), 'cannot write to /x/plan/control.lock: ' + os.strerror(errno.ENOSPC))
            self.assertIsNone(line(errno.ENOENT))       # a fault of forge's own keeps its traceback

    def test_only_what_is_kept_from_this_user_is_told_as_unreadable(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertIsNone(forge_sandbox.unreadable(folder))
            self.assertIsNone(forge_sandbox.unreadable(Path(folder, 'nothing')))
            Path(folder, 'list.txt').write_text('')
            self.assertIsNone(forge_sandbox.unreadable(Path(folder, 'list.txt')))
        with patch('builtins.open', side_effect=PermissionError(errno.EACCES, 'Access is denied', 'list.txt')):
            for sandbox, more in ((None, ''), ("Codex's sandbox", ". This command runs in Codex's sandbox, which keeps this from it: "
                                                                  'run it again outside of the sandbox.')):
                with patch.object(forge_sandbox, 'whose', lambda: sandbox):
                    self.assertEqual(forge_sandbox.unreadable('list.txt'), 'cannot read list.txt: Access is denied' + more)


@unittest.skipIf(os.name == 'nt', 'neither agent has such a sandbox on Windows')
class Base(unittest.TestCase):
    git = fixtures.ForgeTests.git
    calls = fixtures.ForgeTests.calls
    run_script = fixtures.ForgeTests.run_script
    plan = fixtures.ForgeTests.plan

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.way_out = ''
        for name in VARIABLES:
            self.env.pop(name, None)

    def closed(self, folder, *inner):
        """Keeps every program from writing in this folder, as the sandbox of an agent does. What it gives goes before a command, and
        self.way_out is what forge says of the sandbox. ``inner`` are the folders in it that have to be closed one by one where only
        their permissions can do that."""
        unshare, mount, first = shutil.which('unshare'), shutil.which('mount'), self.root / 'bwrap'
        if unshare and mount:
            first.symlink_to('/bin/sh')
            before = [unshare, *(['--user', '--map-root-user'] if os.geteuid() else []), '--mount', '--pid', '--fork', str(first), '-c',
                      f'{mount} -t proc proc /proc && {mount} --bind "$0" "$0" && {mount} -o remount,bind,ro "$0" && "$@"; exit $?', str(folder)]
            if subprocess.run([*before, 'cat', '/dev/null'], env=self.env, capture_output=True).returncode == 0:
                self.way_out = ANY_WAY_OUT
                return before
        if not os.geteuid():
            self.skipTest('root writes everywhere, and may not mount here')
        for path in (folder, *inner):
            os.chmod(path, 0o500)
            self.addCleanup(os.chmod, path, 0o755)
        if sys.platform == 'darwin':
            self.env['CODEX_SANDBOX'], self.way_out = 'seatbelt', WAY_OUT
        return []

    def forge(self, *command, before=(), stdin=''):
        script, *words = command
        path = ROOT / script if script == 'forge' else SCRIPTS / script
        return subprocess.run([*before, 'bash', str(path), *map(str, words)], cwd=self.repo, env=self.env, input=stdin, text=True,
                              capture_output=True, timeout=120)


class ClosedTests(Base):
    def one_line(self, code, *command, before, stdin=''):
        done = self.forge(*command, before=before, stdin=stdin)
        self.assertEqual((done.returncode, done.stdout), (code, ''), (command, done.stderr))
        self.assertEqual(done.stderr.count('\n'), 1, (command, done.stderr))
        self.assertIn(self.way_out, done.stderr)
        self.assertEqual('sandbox' in done.stderr, bool(self.way_out), done.stderr)
        return done.stderr

    def test_a_plan_that_cannot_be_written_is_refused_in_one_line(self):
        plan = self.plan()
        before = self.closed(plan)
        for words in (['plan', plan, '--repo', self.repo], ['run', plan], ['retry', plan, 'a'], ['integrate', plan, '--approved'],
                      ['verify', plan], ['review', plan, '--qa', 'opus']):
            with self.subTest(words[0]):
                self.assertIn(str(plan), self.one_line(3, 'forge-parallel.sh', *words, before=before))
        for words in (['run', 'start', plan], ['handoff', 'resume', plan, '--harness', 'codex'], ['control', 'set', plan, 'max-parallel', '2']):
            with self.subTest(' '.join(words[:2])):
                self.assertIn(str(plan), self.one_line(1, 'forge', *words, before=before))
        self.assertEqual(self.calls(), [])

    def test_no_model_is_asked_where_the_projects_git_is_closed(self):
        """Codex keeps .git from its agent, also in a project that is open to it. A plan can stand in /tmp, which is open too."""
        plan = self.plan()
        solo, auto = self.root / 'solo', self.root / 'auto'
        before = self.closed(self.repo / '.git')
        goal = self.root / 'goal.md'
        goal.write_text('Implement change.\n')
        for command in (['forge-parallel.sh', 'run', plan], ['forge-parallel.sh', 'retry', plan, 'a'],
                        ['forge-parallel.sh', 'auto', auto, '--repo', self.repo, '--goal-file', goal, '--planner', 'opus', '--dwarf', 'sol'],
                        ['forge-solo.sh', solo, '--repo', self.repo, '--dwarf', 'sol', '--request', goal]):
            with self.subTest(' '.join(map(str, command[:2]))):
                self.assertIn(f"cannot write in {self.repo / '.git'}: ", self.one_line(3, *command, before=before))
        self.assertEqual((self.calls(), solo.exists(), auto.exists()), ([], False, False))
        self.assertEqual(self.git('for-each-ref', 'refs/heads/forge'), b'')
        done = self.forge('forge-parallel.sh', 'run', plan, '--dry-run', before=before)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_the_dataset_is_read_where_its_folder_takes_no_files(self):
        data = self.root / 'data'
        self.env['FORGE_DATA_HOME'] = str(data)
        self.plan()                     # with what it planned an event in there
        before = self.closed(data, data / 'dataset')
        asked = [['dump'], ['status', '--json'], ['routing'], ['history'], ['outcomes', '--dry-run']]
        outside = [self.forge('forge', 'dataset', *words) for words in asked]
        self.assertIn('"kind": "plan"', outside[0].stdout, outside[0].stderr)
        for words, was in zip(asked, outside):
            with self.subTest(words[0]):
                done = self.forge('forge', 'dataset', *words, before=before)
                self.assertEqual((done.returncode, done.stdout, done.stderr), (0, was.stdout, was.stderr))
        for words in (['import', '--registry'], ['outcomes'], ['export']):
            with self.subTest(words[0]):
                self.assertIn(str(data), self.one_line(1, 'forge', 'dataset', *words, before=before))

    def test_a_dataset_that_somebody_has_open_is_read_whole(self):
        """What was written last is not in the file yet then, but in one beside it."""
        data = self.root / 'data'
        self.env['FORGE_DATA_HOME'] = str(data)
        self.plan()
        db = sqlite3.connect(data / 'dataset/dataset.sqlite', isolation_level=None)
        self.addCleanup(db.close)
        db.execute("INSERT INTO meta(key, value) VALUES ('last', 'written')")
        self.assertTrue((data / 'dataset/dataset.sqlite-wal').stat().st_size)
        script = ('import sys; sys.path.insert(0, sys.argv[1]); import forge_dataset as f; '
                  "print(f.connect().execute(\"SELECT value FROM meta WHERE key = 'last'\").fetchone())")
        done = subprocess.run([*self.closed(data, data / 'dataset'), sys.executable, '-c', script, str(SCRIPTS)], env=self.env, capture_output=True, text=True)
        self.assertEqual(done.stdout, "('written',)\n", done.stderr)

    def test_a_sandbox_that_lets_forge_write_is_none_of_its_business(self):
        plan, before = self.plan(), self.closed(self.root / 'bin')
        done = self.forge('forge-parallel.sh', 'run', plan, before=before)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertNotIn('sandbox', done.stderr)
        self.assertEqual([path.name for path in self.repo.joinpath('.git').glob('.forge-*')], [])

    def test_a_new_folder_goes_by_the_one_that_it_would_be_made_in(self):
        before = self.closed(self.root / 'bin')
        script = f'. "{SCRIPTS}/forge-lib-env.sh"; forge_need_writing "$1/not/there" "$2/not/there"; echo went on'
        done = subprocess.run([*before, 'bash', '-c', script, 'sh', str(self.repo), str(self.root / 'bin')], env=self.env, text=True,
                              capture_output=True)
        self.assertEqual((done.returncode, done.stdout), (3, ''))
        self.assertTrue(done.stderr.startswith(f"forge: cannot write in {self.root / 'bin'}: "), done.stderr)
        self.assertIn(self.way_out, done.stderr)


    def test_a_run_in_several_repositories_is_refused_for_the_one_that_is_closed(self):
        plan, web = self.root / 'several', self.root / 'web'
        (plan / 'repos/web').mkdir(parents=True)
        self.git('init', '-q', str(web))
        (plan / 'repo').write_text(f'{self.repo}\n')
        (plan / 'repos/web/repo').write_text(f'{web}\n')
        before = self.closed(web / '.git')
        script = f'. "{SCRIPTS}/forge-lib-env.sh"; forge_need_writing_for "$1"; echo went on'
        done = subprocess.run([*before, 'bash', '-c', script, 'sh', str(plan)], env=self.env, text=True, capture_output=True)
        self.assertEqual((done.returncode, done.stdout), (3, ''))
        self.assertTrue(done.stderr.startswith(f"forge: cannot write in {web / '.git'}: "), done.stderr)


class KeptFromReadingTests(Base):
    @unittest.skipUnless(getattr(os, 'geteuid', int)(), 'root reads everything')
    def test_what_may_not_be_read_is_not_told_as_nothing(self):
        kept = self.root / 'config/forge'
        (kept / 'runs').mkdir(parents=True)
        (kept / 'setup.json').write_text('{}')
        self.env['XDG_CONFIG_HOME'] = str(self.root / 'config')
        os.chmod(kept, 0)
        self.addCleanup(os.chmod, kept, 0o700)
        for words in (['runs'], ['runs', '--all', '--json'], ['watch'], ['handoff'], ['pr'], ['setup', 'show'], ['setup', 'export']):
            with self.subTest(' '.join(words)):
                done = self.forge('forge', *words)
                self.assertNotEqual(done.returncode, 0)
                self.assertEqual((done.stdout, done.stderr.count('\n')), ('', 1), done.stderr)
                self.assertTrue(done.stderr.startswith(f'forge {words[0]}: cannot read {kept}{os.sep}'), done.stderr)


class ListOfItsOwnTests(Base):
    def inside(self):
        """What starts a command in a list of processes of its own."""
        before = [str(shutil.which('unshare')), *(['--user', '--map-root-user'] if os.geteuid() else []), '--pid', '--fork', '--mount-proc']
        if not shutil.which('unshare') or subprocess.run([*before, 'true'], capture_output=True).returncode:
            self.skipTest('no list of processes of its own can be made here')
        return before

    def test_a_run_at_work_is_told_as_one_and_an_ended_one_is_not(self):
        plan, inside = self.plan(), self.inside()
        (plan / 'tasks/a/status').write_text('RUNNING\n')
        run = subprocess.Popen([sys.executable, '-c', AT_WORK, str(SCRIPTS), str(plan)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.addCleanup(run.wait)
        self.addCleanup(run.stdout.close)
        self.addCleanup(run.stdin.close)
        self.assertEqual(run.stdout.readline(), 'at work\n')
        for at_work in (True, False):
            for before in ([], inside):
                with self.subTest(at_work=at_work, inside=bool(before)):
                    shown = self.forge('forge', 'control', 'show', plan, '--json', before=before)
                    self.assertEqual(json.loads(shown.stdout)['live'], at_work, shown.stderr)
                    shown = self.forge('forge', 'handoff', 'show', plan, '--json', before=before)
                    self.assertEqual(json.loads(shown.stdout)['scheduler']['live'], at_work, shown.stderr)
            run.stdin.close()
            run.wait(timeout=30)


if __name__ == '__main__':
    unittest.main()
