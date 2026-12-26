"""What becomes of a command when whoever reads its words goes away: an agent that cuts them short (`2>&1 | head -20`), a program
that ended, a terminal that was closed. And of one that gets a Ctrl-C.

A run's work is worth more than the line on it, so it goes on; a command that only had more to say ends without a word on it. This runs
on native Windows too, where a pipe that nobody reads says so in another way."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import unittest

import test_harness_processes as whole

ROOT, SCRIPTS = whole.ROOT, whole.SCRIPTS
import forge_flock  # noqa: E402
import forge_proc  # noqa: E402

POSIX = os.name != 'nt'
# A script takes the place of a small Python program as a run takes that of the program that has its lock.
STARTS = '''import os, sys
sys.path.insert(0, sys.argv[1])
import forge_proc
lock = open(sys.argv[2], 'a')
os.set_inheritable(lock.fileno(), True)
import forge_flock
forge_flock.take(lock)
forge_proc.exec_or_exit(forge_proc.bash_cmd('-c', *sys.argv[3:]), env=dict(os.environ), inherit_fds=True)
'''


class RunTests(whole.HarnessCase):
    def leaves(self, *command, after=1, **how):
        """The command's end when its reader leaves after so many lines, and what that one had read."""
        process = subprocess.Popen(forge_proc.bash_cmd(*command), cwd=self.repo, env=self.env, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=how.get('stderr', subprocess.STDOUT))
        self.addCleanup(lambda: process.poll() is None and forge_proc.kill_tree(process.pid, force=True))
        read = b''.join(process.stdout.readline() for _ in range(after)).decode()
        process.stdout.close()
        return process.wait(whole.A_RUN), read

    def alone(self) -> Path:
        self.does(works=['added.txt'])
        run = self.root / 'alone'
        run.mkdir()
        (run / 'prompt.md').write_text('Add a file.\n')
        return run

    def test_a_solo_run_is_reviewed_though_nobody_reads_on(self):
        run = self.alone()
        code, read = self.leaves(SCRIPTS / 'forge-solo.sh', run, '--repo', self.repo, '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude')
        self.assertTrue(read.strip(), 'it had said nothing yet')
        self.assertEqual((code, (run / 'status').read_text().strip()), (0, 'PASS'), self.log())

    def test_a_planner_is_not_paid_for_nothing(self):
        """The reader leaves at the first line, long before the planner has answered."""
        tasks = [dict(id=word, deps=[], difficulty='low', files=[f'{word}.txt'], title=f'Add {word}', approach='',
                      prompt=f'Add {word}.txt.\n\n## Acceptance criteria\n\n- the file exists') for word in ('one', 'two')]
        self.does(says='The plan.\n```forge-plan\n%s\n```\n' % json.dumps(dict(tasks=tasks)))
        (self.root / 'goal.md').write_text('Add two files.\n')
        plan = self.root / 'plan'
        code, read = self.leaves(SCRIPTS / 'forge-parallel.sh', 'auto', plan, '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'always',
                                 '--planner', 'opus:low:claude', '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude')
        self.assertTrue(read.strip(), 'it had said nothing yet')
        self.assertEqual(code, 0, self.log())
        self.assertEqual([line.split('\t')[0] for line in (plan / 'tasks.tsv').read_text().splitlines() if line[:1] not in ('', '#')], ['one', 'two'])

    def test_a_plan_runs_and_goes_into_main_though_nobody_reads_on(self):
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge' / 'verify').write_bytes(b'#!/bin/sh\ntest -f added.txt\n')
        subprocess.run(['git', 'add', '.'], cwd=self.repo, check=True)
        subprocess.run(['git', 'commit', '-qm', 'a check'], cwd=self.repo, env=self.env, check=True)
        self.does(works=['added.txt'])
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude')['plan_dir'])
        runner = SCRIPTS / 'forge-parallel.sh'
        self.assertEqual(self.leaves(runner, 'run', plan)[0], 0, self.log())
        self.assertEqual([one.read_text().strip() for one in plan.glob('tasks/*/status')], ['PASS'])
        self.assertEqual((plan / 'verification.status').read_text().strip(), 'PASS')
        self.assertEqual(self.leaves(runner, 'integrate', plan, '--approved', after=0)[0], 0, self.log())
        self.assertEqual((self.repo / 'added.txt').read_text(), 'here\n')
        worktrees = subprocess.run(['git', 'worktree', 'list', '--porcelain'], cwd=self.repo, capture_output=True, text=True).stdout
        self.assertEqual(worktrees.count('_candidate'), 0, worktrees)

    @unittest.skipUnless(POSIX, 'a terminal of Windows cannot be closed under a program')
    def test_a_run_goes_on_when_its_terminal_is_gone(self):
        """After `disown`, or where a program had set it up: a signal would end it, and none comes."""
        import pty
        run = self.alone()
        near, far = pty.openpty()
        process = subprocess.Popen(forge_proc.bash_cmd(SCRIPTS / 'forge-solo.sh', run, '--repo', self.repo, '--dwarf', 'sonnet:low:claude',
                                                       '--qa', 'opus:low:claude'),
                                   cwd=self.repo, env=self.env, stdin=subprocess.DEVNULL, stdout=far, stderr=far, start_new_session=True)
        self.addCleanup(lambda: process.poll() is None and forge_proc.kill_tree(process.pid, force=True))
        os.close(far)
        os.read(near, 1)
        os.close(near)
        self.assertEqual(process.wait(whole.A_RUN), 0, self.log())
        self.assertEqual((run / 'status').read_text().strip(), 'PASS')

    @unittest.skipUnless(os.path.exists('/dev/full'), 'needs a file on which nothing can be written')
    def test_a_run_goes_on_when_its_log_is_on_a_full_disk(self):
        self.does(works=['added.txt'])
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude')['plan_dir'])
        with open('/dev/full', 'w') as full:
            for command in (('run', plan), ('integrate', plan, '--approved')):
                done = subprocess.run(forge_proc.bash_cmd(SCRIPTS / 'forge-parallel.sh', *command), cwd=self.repo, env=self.env,
                                      stdin=subprocess.DEVNULL, stdout=full, stderr=full, timeout=whole.A_RUN)
                self.assertEqual(done.returncode, 0, (command, self.log()))
        self.assertEqual((self.repo / 'added.txt').read_text(), 'here\n')


class WordsTests(whole.HarnessCase):
    """What a run says goes through a process of its own."""

    def start(self, script, *args, **how):
        self.lock = self.root / 'lock'
        process = subprocess.Popen([sys.executable, '-c', STARTS, str(SCRIPTS), str(self.lock), script, 'bash', *map(str, args)],
                                   env=self.env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                   **dict(dict(stderr=subprocess.PIPE), **how))
        self.addCleanup(lambda: process.poll() is None and forge_proc.kill_tree(process.pid, force=True))
        return process

    def test_a_reader_gets_every_word_and_the_two_streams_apart(self):
        said, errors = self.start('for n in $(seq 3000); do echo "line $n"; echo "error $n" >&2; done; exit 7').communicate(timeout=60)
        self.assertEqual(said.decode().split('\n')[:-1], [f'line {n}' for n in range(1, 3001)])
        self.assertEqual(errors.decode().split('\n')[:-1], [f'error {n}' for n in range(1, 3001)])

    def test_the_two_as_one_stay_in_order_and_the_exit_code_is_the_scripts(self):
        process = self.start('for n in $(seq 300); do echo "line $n"; echo "error $n" >&2; done; exit 7', stderr=subprocess.STDOUT)
        said = process.communicate(timeout=60)[0]
        self.assertEqual(said.decode().split('\n')[:-1], [f'{kind} {n}' for n in range(1, 301) for kind in ('line', 'error')])
        self.assertEqual(process.returncode, 7)

    def test_a_word_without_the_end_of_its_line_comes_at_once(self):
        process = self.start('printf "Are you sure? "; read -r answer < "$1"', self.root / 'base.txt')
        self.assertEqual(os.read(process.stdout.fileno(), 100), b'Are you sure? ')

    def test_a_slow_reader_gets_every_word(self):
        """`| more`, which waits for a key at each page: on Windows the program that passes the words on stays for it."""
        process = self.start('head -c 9000 /dev/zero | tr "\\0" x')     # more than one pipe of Windows takes, less than two
        time.sleep(2.5)
        self.assertEqual(len(process.stdout.read()), 9000)

    def test_it_does_not_wait_for_a_program_that_was_left_at_work(self):
        process = self.start('sleep 25 & echo over')
        self.assertEqual((process.stdout.readline(), process.wait(20)), (b'over\n', 0))

    @unittest.skipUnless(POSIX, 'Windows has no such folder')
    def test_it_does_without_dev_fd(self):
        """It is a link into /proc, which not every sandbox and chroot has."""
        away = ('def away(path=".", real=os.listdir):\n    if path == "/dev/fd":\n        raise FileNotFoundError(path)\n    return real(path)\n'
                'os.listdir = away\n')
        first, rest = STARTS.split('\n', 1)
        process = subprocess.Popen([sys.executable, '-c', f'{first}\n{away}{rest}', str(SCRIPTS), str(self.root / 'lock'), 'echo one; echo two'],
                                   env=self.env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE)
        self.assertEqual((process.communicate(timeout=60)[0], process.returncode), (b'one\ntwo\n', 0))

    @unittest.skipUnless(POSIX, 'on Windows the program that has the lock stays, and lets go of it at its end')
    def test_the_lock_goes_with_the_run_though_its_words_still_wait(self):
        process = self.start('head -c 100000 /dev/zero | tr "\\0" x')
        process.wait(60)
        with open(self.lock, 'a') as lock:
            forge_flock.take(lock)      # BlockingIOError, had what waits for the reader kept it
        self.assertEqual(len(process.stdout.read()), 100000)

    @unittest.skipUnless(POSIX, 'needs signals')
    def test_the_last_words_of_a_run_that_is_stopped_arrive(self):
        for number in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            process = self.start('trap "sleep 0.3; echo stopped; exit 3" INT TERM HUP; echo ready; while :; do sleep 0.1; done',
                                 start_new_session=True)
            self.assertEqual(process.stdout.readline(), b'ready\n')
            os.killpg(process.pid, number)
            self.assertEqual((process.stdout.read(), process.wait(60)), (b'stopped\n', 3), number)

    @unittest.skipUnless(POSIX, 'a terminal of Windows cannot be closed under a program')
    def test_a_line_that_is_lost_is_in_nothing_else(self):
        """A Mac's bash keeps what it could not write, and puts it in front of whatever it writes next."""
        import pty
        near, far = pty.openpty()
        os.close(near)
        self.addCleanup(os.close, far)
        out = self.root / 'out'
        script = '. "$1"; echo lost; name="$(echo claude)"; printf "lost\\n"; echo PASS > "$2"; echo lost >&2; printf "%s\\n" "$name" >> "$2"'
        subprocess.run(forge_proc.bash_cmd('-c', script, 'bash', SCRIPTS / 'forge-lib-env.sh', out), env=self.env, stdin=subprocess.DEVNULL,
                       stdout=far, stderr=far, start_new_session=True, timeout=60)
        self.assertEqual(out.read_text(), 'PASS\nclaude\n')

    def test_nothing_of_it_is_left_running(self):
        """Its words go nowhere from the first one on, and it ends with the script all the same."""
        process = self.start('echo "$FORGE_HEARD_BY" > "$1"; for n in 1 2 3; do echo "$n"; done; echo over >> "$1"', (self.root / 'told.txt').as_posix())
        process.stdout.close()
        process.wait(60)
        relay, over = (self.root / 'told.txt').read_text().split('\n')[:2]
        self.assertEqual(over, 'over')
        if POSIX:
            self.assertTrue(whole.until(lambda: not forge_proc.pid_alive(int(relay)), 20), relay)


class CommandTests(whole.HarnessCase):
    """Those of the front door, which start in one way (scripts/forge_start.py)."""

    def setUp(self):
        super().setUp()
        self.home = self.root / 'home'
        for name in ('.claude', '.codex', '.openclaude'):
            (self.home / name / 'skills').mkdir(parents=True)
        self.env.update(HOME=str(self.home), USERPROFILE=str(self.home), FORGE_SETUP='off', FORGE_UPDATE_CHECK='off')

    def unread(self, *words, script=ROOT / 'forge', **env):
        process = subprocess.Popen(forge_proc.bash_cmd(script, *words), cwd=self.repo, env=dict(self.env, **env),
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        process.stdout.close()
        errors = process.stderr.read().decode(errors='replace')
        process.stderr.close()
        return process.wait(120), errors

    def test_an_install_makes_every_link(self):
        """By `forge`, and by the script itself, as from a checkout."""
        for how in (dict(script=SCRIPTS / 'forge-install.sh'), dict()):
            code, errors = self.unread(*([] if how else ['install']), **how)
            links = [path for path in self.home.glob('.*/skills/forge') if (path / 'SKILL.md').is_file()]
            self.assertEqual((sorted(path.parent.parent.name for path in links), code), (['.claude', '.codex', '.openclaude'], 0), errors)
            for path in links:
                path.rmdir() if not POSIX else path.unlink()

    def test_what_only_had_more_to_say_ends_without_a_word_on_it(self):
        """With Python's words kept until its end, and with each going out at once, as in many a container."""
        for unbuffered in ('', '1'):
            for words in (('version',), ('skills', 'list'), ('config', 'profile', 'list'), ('config', 'show'), ('models',)):
                with self.subTest(words=words, unbuffered=unbuffered):
                    self.assertEqual(self.unread(*words, PYTHONUNBUFFERED=unbuffered), (0, ''))

    def test_words_that_cannot_be_written_for_another_reason_are_told(self):
        if not os.path.exists('/dev/full'):
            self.skipTest('needs a file on which nothing can be written')
        with open('/dev/full', 'w') as full:
            done = subprocess.run(forge_proc.bash_cmd(ROOT / 'forge', 'config', 'show', '--json'), cwd=self.repo, env=self.env,
                                  stdin=subprocess.DEVNULL, stdout=full, stderr=subprocess.PIPE, text=True, timeout=60)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn('No space left', done.stderr)

    @unittest.skipUnless(POSIX, 'needs signals')
    def test_a_ctrl_c_ends_a_command_without_a_page_of_python(self):
        """Wherever it is, at its first lines too; one that answers it itself still does."""
        script = self.root / 'waits.py'
        # Not with print: a Ctrl-C that comes while a line is on its way out can have it written twice.
        for text, code, last in (('import os, time\nos.write(1, b"ready\\n")\ntime.sleep(60)', -signal.SIGINT, ''),
                                 ('import os, sys, time\ntry:\n    os.write(1, b"ready\\n")\n    time.sleep(60)\n'
                                  'except KeyboardInterrupt:\n    print("stopped")\n    sys.exit(3)', 3, 'stopped\n')):
            script.write_text(text)
            process = subprocess.Popen([sys.executable, str(SCRIPTS / 'forge_start.py'), str(script)], env=self.env,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            self.assertEqual(process.stdout.readline(), 'ready\n')
            process.send_signal(signal.SIGINT)
            self.assertEqual((*process.communicate(timeout=60), process.returncode), (last, '', code))

    def test_a_script_sees_itself_as_python_would_start_it(self):
        script = self.root / 'tells.py'
        script.write_text('import json, sys\nprint(json.dumps([__name__, __file__, sys.argv, sys.modules["__main__"].__file__]))\n'
                          'sys.exit(4)\n')
        for start in ([], [str(SCRIPTS / 'forge_start.py')]):
            done = subprocess.run([sys.executable, *start, str(script), 'a b', '--c'], env=self.env, capture_output=True, text=True, timeout=60)
            self.assertEqual((json.loads(done.stdout), done.returncode, done.stderr),
                             (['__main__', str(script), [str(script), 'a b', '--c'], str(script)], 4, ''))


if __name__ == '__main__':
    unittest.main()
