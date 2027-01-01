"""A run's whole way with a stand-in for claude, and what becomes of a model's process and of what it started: when its turn
is over, and when a person stops it.

None of test_forge's fixtures, so that this runs on native Windows too, where a process that has ended says nothing of what
it started: its number is given out again, and forge must not end a program that is not its own.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import ctypes
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_proc  # noqa: E402

# A program that starts another one and ends, as an installer or a tool that starts a server does. It prints its number.
LAUNCHER = '''import subprocess, sys
flags = dict(creationflags=0x208) if sys.platform == 'win32' else {}
print(subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, **flags).pid)'''
# A program of the user's that tells its number and goes on: waits.py FILE.
WAITS = '''import json, os, sys, time
sys.path.insert(0, %r)
import forge_proc
with open(sys.argv[1] + '.tmp', 'w') as out: json.dump([os.getpid(), forge_proc.process_identity(os.getpid())], out)
os.replace(sys.argv[1] + '.tmp', sys.argv[1])
time.sleep(100)
''' % str(SCRIPTS)
# What the stand-in does is in $STAND_IN: {told: the folder it names processes in, sleep: seconds until its answer,
# stay: seconds it stays open after it, leaves: a program that it runs first, says: its answer, works: the files that it
# writes as an implementer, and a reviewer finds nothing wrong, plans: its answer as a planner}.
CLAUDE = r'''
import json, os, subprocess, sys, time
sys.path.insert(0, %r)
import forge_proc
if '--help' in sys.argv:
    raise SystemExit(print('-p --add-dir --allowedTools --disallowed-tools --effort --include-partial-messages --input-format '
                           '--mcp-config --model --output-format --permission-mode --replay-user-messages --resume --settings '
                           '--strict-mcp-config --verbose --dangerously-skip-permissions'))
if '--version' in sys.argv:
    raise SystemExit(print('2.1.0 (Claude Code)'))
do = json.loads(os.environ['STAND_IN'])
def event(**what): print(json.dumps(dict(what, session_id='11111111-2222-4333-8444-555555555555')), flush=True)
def tell(name, pid):
    kept = os.path.join(do['told'], name)
    with open(kept + '.tmp', 'w') as out: json.dump([pid, forge_proc.process_identity(pid)], out)
    os.replace(kept + '.tmp', kept)
asked = sys.stdin.readline() if '--input-format' in sys.argv else sys.stdin.read()      # messages can come while it works
event(type='system', subtype='init')
tell('model', os.getpid())
if do.get('leaves'):
    tell('left', int(subprocess.run([sys.executable, '-c', do['leaves']], stdout=subprocess.PIPE).stdout))
time.sleep(do.get('sleep', 0))
answer = do.get('says', 'Done.')
if do.get('plans') and '```forge-plan' in asked:
    answer = do['plans']
elif do.get('works') and 'FORGE_VERDICT' in asked:
    answer = 'Nothing is wrong with it.\n\nFORGE_VERDICT: PASS'
else:
    for name in do.get('works', ()):
        with open(name, 'w') as out: out.write('here\n')
event(type='assistant', message=dict(role='assistant', content=[dict(type='text', text=answer)]))
event(type='result', subtype='success', is_error=False, result=answer)
time.sleep(do.get('stay', 0))
''' % str(SCRIPTS)


A_RUN = 300         # seconds that one may take on a busy machine


def until(check, seconds=60):
    late = time.monotonic() + seconds
    while not (said := check()) and time.monotonic() < late:
        time.sleep(0.05)
    return said


class UsersProgram:
    """A program whose launcher has ended, as most of a user's are."""

    def __init__(self):
        self.pid = int(subprocess.run([sys.executable, '-c', LAUNCHER], stdout=subprocess.PIPE, timeout=60, check=True).stdout)
        self.identity = forge_proc.process_identity(self.pid)
        # Its exit code says who ended it, and only a handle still tells that afterwards: 143 is Git Bash's kill, 15 and 1 are forge's.
        self.held = forge_proc._kernel32.OpenProcess(forge_proc._PROCESS_QUERY_LIMITED_INFORMATION, False, self.pid) if forge_proc.IS_WINDOWS else None

    def state(self) -> str:
        if self.identity and forge_proc.still_running(self.pid, self.identity):
            return 'runs'
        code = ctypes.c_ulong()
        if self.held:
            forge_proc._kernel32.GetExitCodeProcess(self.held, ctypes.byref(code))
        return f'ended with {code.value} ({code.value:#x})'

    def end(self):
        if self.state() == 'runs':
            forge_proc.signal_pid(self.pid, force=True)
        if self.held:
            forge_proc._kernel32.CloseHandle(self.held)


class HarnessCase(unittest.TestCase):
    def setUp(self):
        # Windows deletes no file that a process which was just ended has not let go of yet, and what a killed command left behind
        # goes on for a second to write down in the data folder how its attempt ended.
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        self.root = Path(folder).resolve()
        self.repo, self.told, own = self.root / 'repo', self.root / 'told', self.root / 'bin'
        for folder in (self.repo, self.told, own):
            folder.mkdir()
        (own / 'claude.py').write_text(CLAUDE)
        if forge_proc.IS_WINDOWS:
            (own / 'claude.cmd').write_text(f'@"{sys.executable}" "{own / "claude.py"}" %*\n')
        else:
            (own / 'claude').write_text(f'#!/bin/sh\nexec "{sys.executable}" "{own / "claude.py"}" "$@"\n')
            (own / 'claude').chmod(0o755)
        self.env = dict(os.environ, PATH=os.pathsep.join([str(own), *self.path()]), FORGE_DATA_HOME=str(self.root / 'data'),
                        XDG_CONFIG_HOME=str(self.root / 'config'), FORGE_CAPABILITY_CACHE=str(self.root / 'capabilities'),
                        FORGE_MEMORY='off', FORGE_RIPWIRE='off', FORGE_JEV='off', GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@test',
                        GIT_COMMITTER_NAME='test', GIT_COMMITTER_EMAIL='test@test', PYTHONUTF8='1')     # as `forge` starts its scripts on Windows
        subprocess.run(['git', 'init', '-q'], cwd=self.repo, check=True)
        (self.repo / 'base.txt').write_text('base\n')
        subprocess.run(['git', 'add', '.'], cwd=self.repo, check=True)
        subprocess.run(['git', 'commit', '-qm', 'first'], cwd=self.repo, env=self.env, check=True)

    def path(self):
        return [os.environ['PATH']]

    def does(self, **what):
        self.env['STAND_IN'] = json.dumps(dict(what, told=str(self.told)))

    def told_of(self, name) -> list:
        """[pid, identity] of a process that the stand-in told of."""
        def there():
            try:
                return json.loads((self.told / name).read_text())
            except OSError:         # not yet, or it is just being put there: Windows lets nobody read it in that moment
                return None
        told = until(there)
        if not told:
            self.fail(f'the stand-in told of no {name}: {self.log()}')
        return self.ends(*told)

    def ends(self, pid, identity) -> list:
        """It ends with the test, when it is still there."""
        self.addCleanup(lambda: forge_proc.still_running(pid, identity) and forge_proc.signal_pid(pid, force=True))
        return [pid, identity]

    def gone(self, process) -> bool:
        return until(lambda: not forge_proc.still_running(*process), 20)

    def log(self) -> str:
        return '\n'.join(f'{path}:\n{path.read_text(errors="replace")[-1500:]}' for path in self.root.rglob('*.log'))

    def begin(self, **env):
        (self.root / 'prompt.md').write_text('Do it.\n')
        run = self.root / 'run'
        dispatch = subprocess.Popen(forge_proc.bash_cmd(SCRIPTS / 'forge-dispatch.sh', 'dwarf', 'sonnet:low:claude', '--repo', self.repo,
                                                        '--run-dir', run, '--prompt-file', self.root / 'prompt.md'),
                                    cwd=self.repo, env=dict(self.env, **env), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, text=True, **forge_proc.popen_group_kwargs())
        self.addCleanup(lambda: dispatch.poll() is None and forge_proc.kill_tree(dispatch.pid, force=True))
        return run, dispatch

    def dispatch(self, **env):
        run, dispatch = self.begin(**env)
        said = dispatch.communicate(timeout=120)[0]
        self.assertEqual(dispatch.returncode, 0, said)
        return run, said

    def forge(self, script, *args, stdin=None) -> str:
        done = subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)], cwd=self.repo, env=self.env, input=stdin,
                              text=True, capture_output=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr + self.log())
        return done.stdout

    def front(self, *args, stdin=None):
        return json.loads(self.forge('forge-run.py', *args, stdin=stdin))

    def waits(self, name) -> str:
        """A command line that runs a shell script, which gives its place to a program that tells of itself and goes on: to
        Windows two processes, and nothing says that the second came of the first."""
        (self.root / 'waits.py').write_text(WAITS)
        script = self.root / f'{name}.sh'
        script.write_bytes(f'#!/bin/sh\nexec "{Path(sys.executable).as_posix()}" "{(self.root / "waits.py").as_posix()}" '
                           f'"{(self.told / name).as_posix()}"\n'.encode())
        return f'sh "{script.as_posix()}"'

    def started(self, *flags) -> Path:
        """The plan of a run that was just started, with one task."""
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                          '--dwarf', 'sonnet:low:claude')['plan_dir']
        self.assertEqual(self.front('start', plan, *flags)['state'], 'started')
        return Path(plan)

    def over(self, plan) -> str:
        """How the run ended, once it has."""
        self.assertTrue(until(lambda: list(plan.glob('run-*.done')), A_RUN), self.log())
        return next(plan.glob('run-*.done')).read_text().strip()


class HarnessTests(HarnessCase):
    def test_a_dispatch_knows_the_process_of_its_model(self):
        self.does(sleep=6)
        run, dispatch = self.begin()
        model, record = self.told_of('model')[0], run / 'dwarf.harness'
        self.assertTrue(until(record.exists), self.log())
        pid, _, started = record.read_text().strip().partition('\t')
        said = subprocess.run([sys.executable, str(SCRIPTS / 'forge-guard.py'), 'identity', pid], capture_output=True, text=True, timeout=30)
        self.assertEqual(said.stdout.strip(), started, 'its record names a process that is not there')
        if forge_proc.IS_WINDOWS:       # there a process of forge's stays beside it, with all of the model's in its hands
            self.assertIn(model, forge_proc.win_descendants(forge_proc.win_ps_table(), {int(pid)}))
            self.assertTrue(until(lambda: (run / 'dwarf.tracked').exists() and f'{model}\t' in (run / 'dwarf.tracked').read_text(), 10))
        else:
            self.assertEqual(int(pid), model)
        self.assertEqual(dispatch.wait(timeout=60), 0)
        dispatch.stdout.close()

    def test_what_a_model_leaves_running_ends_and_is_listed_and_no_other_program_does(self):
        users = UsersProgram()
        self.addCleanup(users.end)
        self.assertEqual(users.state(), 'runs')
        self.does(leaves=LAUNCHER, sleep=2.5)
        run, said = self.dispatch()
        left = self.told_of('left')
        self.assertTrue(self.gone(left), 'what the model left running still runs')
        self.assertEqual([str(left[0])], [line.split('\t')[0] for line in (run / 'dwarf.orphans').read_text().splitlines()])
        self.assertIn('left 1 process(es) running after it exited; killed', said)
        self.assertEqual(users.state(), 'runs', 'forge ended a program of the user')
        self.assertFalse((run / 'dwarf.harness').exists())

    def moves(self) -> bool:
        try:
            self.repo.rename(self.root / 'moved')
            return True
        except PermissionError:
            return False

    def test_a_model_that_leaves_nothing_is_said_to_leave_nothing(self):
        self.does()
        run, said = self.dispatch()
        self.assertNotIn('running after it exited', said)
        self.assertFalse((run / 'dwarf.orphans').exists(), said)
        if forge_proc.IS_WINDOWS:       # nor is one of forge's own helpers left: no folder can be moved there while a process is in it
            self.assertTrue(until(self.moves, 1), 'a process is still in the repository')

    def test_a_model_that_stays_open_after_its_answer_is_ended_and_the_answer_stands(self):
        self.does(stay=100)
        began = time.monotonic()
        run, said = self.dispatch(FORGE_RESULT_GRACE='1')
        self.assertLess(time.monotonic() - began, 60)
        self.assertTrue((run / 'dwarf.settled').exists(), said)
        self.assertEqual((run / 'dwarf.last').read_text().strip(), 'Done.')
        self.assertTrue(self.gone(self.told_of('model')), 'the model still runs')

    def test_stopping_an_answer_ends_its_model(self):
        self.does(sleep=100)
        chat = self.front('chat', 'new', '--repo', self.repo, '--model', 'sonnet:low:claude')['chat_dir']
        self.assertEqual(self.front('chat', 'say', chat, '--text-file', '-', '--detach', stdin='Which one?')['state'], 'replying')
        model = self.told_of('model')
        self.assertEqual(self.front('chat', 'stop', chat)['state'], 'idle')
        self.assertTrue(self.gone(model), 'the model goes on with an answer nobody waits for')

    def test_discarding_a_planning_ends_its_planner(self):
        self.does(sleep=100)
        (self.root / 'goal.md').write_text('Add a file and its test, in two parts.\n')
        plan = self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--detach', '--plan', 'always',
                          '--planner', 'sonnet:low:claude')['plan_dir']
        model = self.told_of('model')
        self.front('discard', plan)
        self.assertTrue(self.gone(model), 'the planner goes on with a plan nobody waits for')

    def test_stopping_a_run_ends_the_model_at_work(self):
        self.does(sleep=100)
        plan = self.started()
        model = self.told_of('model')
        self.forge('forge-control.py', 'stop', plan, '--now')
        self.assertTrue(self.gone(model), 'the model goes on with a task nobody waits for')
        self.assertEqual(self.over(plan), '130')
        self.assertEqual([one.read_text().strip() for one in plan.glob('tasks/*/status')], ['INTERRUPTED'])

    def test_stopping_a_run_at_its_set_up_ends_that(self):
        self.does()
        plan = self.started('--setup', self.waits('setup'))
        setup = self.told_of('setup')
        self.forge('forge-control.py', 'stop', plan, '--now')
        self.assertTrue(self.gone(setup), 'the set-up command goes on')
        self.assertNotEqual(self.over(plan), '0')

    def test_a_check_leaves_nothing_running(self):
        lanes = self.root / 'lanes'
        lanes.mkdir()
        (lanes / 'tests').write_text(f'{self.waits("server")} &\nwhile [ ! -e "{(self.told / "server").as_posix()}" ]; do sleep 0.1; done\n')
        self.forge('forge-verify.py', 'run', '--checkout', self.repo, '--out', self.root / 'out', '--lanes-dir', lanes)
        self.assertTrue(self.gone(self.told_of('server')), 'a server that a check started goes on')

    def test_a_number_that_went_to_another_program_is_neither_the_answer_nor_the_planning(self):
        """As when the computer was started again meanwhile: what forge asked for is over, and Stop leaves the program alone."""
        program = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'], stdin=subprocess.DEVNULL,
                                   **forge_proc.popen_group_kwargs(detached=True))
        self.addCleanup(program.wait)
        self.addCleanup(program.kill)
        self.does()
        chat = Path(self.front('chat', 'new', '--repo', self.repo, '--model', 'sonnet:low:claude')['chat_dir'])
        self.front('chat', 'say', chat, '--text-file', '-', stdin='Which one?')
        saved = json.loads((chat / 'chat.json').read_text())
        for ask, kind in (('show', 'error'), ('stop', 'stopped')):
            saved['turn'] = dict(n=1, kind='reply', model='sonnet:low:claude', started=1, pid=program.pid, id='an-earlier-boot:1')
            (chat / 'chat.json').write_text(json.dumps(saved))
            shown = self.front('chat', ask, chat)
            self.assertEqual((shown['state'], shown['messages'][-1]['kind']), ('idle', kind))
            self.assertIsNone(program.poll(), 'forge ended a program that is not its own')
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--dwarf', 'sonnet:low:claude')['plan_dir'])
        state = json.loads((plan / 'frontdoor.json').read_text())
        self.assertTrue(state['plan']['id'])
        for lost in ('tasks.tsv', 'plan.done'):
            (plan / lost).unlink()
        state['plan'].update(pid=program.pid, id='an-earlier-boot:1')
        (plan / 'frontdoor.json').write_text(json.dumps(state))
        self.assertEqual(self.front('show', plan)['state'], 'stopped')
        self.front('discard', plan)
        self.assertIsNone(program.poll(), 'forge ended a program that is not its own')


class WholeRunTests(HarnessCase):
    def git(self, *args, repo=None):
        return subprocess.run(['git', *args], cwd=repo or self.repo, env=self.env, text=True, capture_output=True, check=True).stdout.strip()

    def after(self, plan, verb, *flags, code=0):
        """What is done with a run that ended: started as the app does it, and waited for."""
        before = list(plan.glob(f'{verb}-*.done'))
        self.front(verb, plan, *flags)
        self.assertTrue(until(lambda: list(plan.glob(f'{verb}-*.done')) != before, A_RUN), self.log())
        self.assertEqual(self.front('show', plan)['after'][verb]['exit'], code, self.log())

    def test_a_run_goes_from_its_goal_into_main_and_is_deleted(self):
        """With a saved profile: its answers come to bash in several lines. With the prefixes that many people have git write. In a shell
        whose bash writes over no file, and that names one repository for every git, as those of yadm and vcsh do. With a set-up that
        links a folder of the project into each worktree, which git for Windows would empty. And with one file that another program
        holds open as the work is to go into main, where Windows lets nobody replace it."""
        self.git('config', 'diff.mnemonicPrefix', 'true')
        (self.root / 'habits').write_bytes(b'set -o noclobber\nshopt -s nullglob\n')
        self.env.update(BASH_ENV=(self.root / 'habits').as_posix(), GIT_DIR=str(self.repo / '.git'), GIT_WORK_TREE=str(self.repo))
        settings = self.root / 'config' / 'forge'
        settings.mkdir(parents=True)
        tiers = ('low', 'medium', 'high')
        (settings / 'decide.json').write_text(json.dumps(dict(version=1, profiles=dict(mine=dict(
            routing=dict(dwarf={tier: ['sonnet:low:claude'] for tier in tiers}, qa={tier: ['opus:low:claude'] for tier in tiers},
                         final_reviewer='opus:low:claude'),
            policy=dict(qa_threshold='P1', timeout=300, explore=0))))))
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge' / 'verify').write_bytes(b'#!/bin/sh\ntest -f added.txt && test -f shared/kept.txt\n')
        shared = self.repo / 'shared'
        shared.mkdir()
        (shared / 'kept.txt').write_text('mine')
        (self.repo / '.gitignore').write_text('shared\n')
        link = 'MSYS_NO_PATHCONV=1 cmd /c mklink /J shared "%s"' if forge_proc.IS_WINDOWS else 'ln -s "%s" shared'
        (self.repo / '.forge' / 'setup').write_bytes((link % shared).encode())
        self.git('add', '.')
        self.git('commit', '-qm', 'a check')
        self.does(works=['added.txt', 'base.txt'])
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--profile', 'mine')['plan_dir'])
        self.assertEqual(self.front('start', plan)['state'], 'started')
        self.assertEqual(self.over(plan), '0', self.log())
        self.assertEqual([one.read_text().strip() for one in plan.glob('tasks/*/status')], ['PASS'])
        self.after(plan, 'verify')
        self.after(plan, 'review')
        newest = plan / 'final-review'      # a link, also where Windows lets nobody make a symbolic one
        self.assertRegex(newest.resolve().name, r'^final-review-\d+-\d+$')
        self.assertFalse((self.repo / 'added.txt').exists())
        if forge_proc.IS_WINDOWS:
            with open(self.repo / 'base.txt'):
                self.after(plan, 'integrate', '--approved', code=6)
            self.assertEqual((self.git('status', '--porcelain'), (self.repo / 'base.txt').read_text()), ('', 'base\n'))
        self.after(plan, 'integrate', '--approved')
        self.assertRegex(newest.resolve().parent.name, r'^integrate-\d+-\d+$')
        self.assertEqual({(self.repo / name).read_text() for name in ('added.txt', 'base.txt')}, {'here\n'})
        self.assertEqual(self.git('status', '--porcelain'), '')
        worktrees = Path((plan / 'wt_root').read_text().strip())
        lists = list((settings / 'runs').glob('*.txt'))
        self.assertTrue(any(str(plan) in one.read_text() for one in lists), lists)
        self.forge('forge-runs-rm.py', plan, '--yes', '--worktrees', '--branches')
        self.assertFalse(plan.exists())
        self.assertFalse(any(str(plan) in one.read_text() for one in lists))
        self.assertEqual(self.git('worktree', 'list', '--porcelain').count('worktree '), 1)
        self.assertEqual(self.git('for-each-ref', '--format=%(refname)', 'refs/heads/forge'), '')
        self.assertEqual((shared / 'kept.txt').read_text(), 'mine')
        self.assertFalse(worktrees.exists(), list(worktrees.rglob('*')))

    def test_a_run_over_two_repositories_goes_into_both_and_is_deleted(self):
        """The page's task waits for the service's, the page's check finds the service beside it, and one review reads both."""
        page, service = self.repo, self.root / 'service'
        service.mkdir()
        self.git('init', '-q', repo=service)
        (service / 'base.txt').write_text('base\n')
        (page / '.forge').mkdir()
        (page / '.forge' / 'verify').write_bytes(b'#!/bin/sh\ntest -f added.txt && test -f ../service/added.txt\n')
        for repo in (page, service):
            self.git('add', '.', repo=repo)
            self.git('commit', '-qm', 'a check', repo=repo)
        criteria = '\n\n## Acceptance criteria\n- [ ] the file is there'
        tasks = [dict(id=task, repo=repo, deps=deps, difficulty='low', files=['added.txt'], title=f'The {task}', approach='', prompt='Add it.' + criteria)
                 for task, repo, deps in (('answer', 'service', []), ('show', 'repo', ['answer']))]
        self.does(works=['added.txt'], plans='The plan.\n```forge-plan\n%s\n```\n' % json.dumps(dict(tasks=tasks)))
        (self.root / 'goal.md').write_text('Add a file to the service and show it on the page.\n')
        plan = Path(self.front('plan', '--repo', page, '--repo', service, '--goal-file', self.root / 'goal.md', '--planner', 'sonnet:low:claude',
                               '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude', '--explore', '0')['plan_dir'])
        self.assertEqual(self.front('start', plan)['state'], 'started')
        self.assertEqual(self.over(plan), '0', self.log())
        self.after(plan, 'review')
        self.assertEqual((plan / 'final-review' / 'verdict').read_text().strip(), 'PASS', self.log())
        self.assertFalse(any((repo / 'added.txt').exists() for repo in (page, service)))
        self.after(plan, 'integrate', '--approved')
        for repo in (page, service):
            self.assertEqual(((repo / 'added.txt').read_text(), self.git('status', '--porcelain', repo=repo)), ('here\n', ''))
        worktrees = Path((plan / 'wt_root').read_text().strip())
        self.forge('forge-runs-rm.py', plan, '--yes', '--worktrees', '--branches')
        self.assertFalse(plan.exists())
        self.assertFalse(worktrees.exists(), list(worktrees.rglob('*')))
        for repo in (page, service):
            self.assertEqual(self.git('worktree', 'list', '--porcelain', repo=repo).count('worktree '), 1)
            self.assertEqual(self.git('for-each-ref', '--format=%(refname)', 'refs/heads/forge', repo=repo), '')


@unittest.skipUnless(forge_proc.IS_WINDOWS, 'only there forge has to make a python3')
class OwnPythonTests(HarnessTests):
    """The same where python3 is the small script forge makes, as after an installation from python.org: one more process
    between a dispatch and its harness, which ends at once."""

    def path(self):
        python = self.root / 'python'
        python.mkdir()
        (python / 'python.cmd').write_text(f'@"{sys.executable}" %*\n')
        (python / 'python').write_text(f'#!/bin/sh\nexec "{Path(sys.executable).as_posix()}" "$@"\n')
        others = [one for one in os.environ['PATH'].split(os.pathsep)
                  if one and not any((Path(one) / name).exists() for name in ('python3', 'python3.exe', 'python3.cmd'))]
        return [str(python), *others]

    def setUp(self):
        super().setUp()
        self.env['LOCALAPPDATA'] = str(self.root / 'local')

    def test_python3_is_the_script_that_forge_made(self):
        said = subprocess.run(forge_proc.bash_cmd('-c', '. "$1"; forge_ensure_python3; command -v python3', 'forge',
                                                  (SCRIPTS / 'forge-lib-env.sh').as_posix()),
                              env=self.env, capture_output=True, text=True, timeout=60)
        self.assertIn('/forge/bin/python3', said.stdout, said.stderr)


if __name__ == '__main__':
    unittest.main()
