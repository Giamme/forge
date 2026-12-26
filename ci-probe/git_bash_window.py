"""forge in the window of Git Bash (mintty) on Windows, as a person has it: npm's command `forge` typed at the prompt, the questions of
`forge setup`, `forge install` and `forge uninstall` answered with keys, runs, and Ctrl-C in the middle of what goes on.

    python ci-probe/git_bash_window.py [test_...]...     in a clone of forge, on Windows, with a desktop

NPM is the folder that `npm install --global --prefix` put forge into. MSYS=disable_pcon stands for the Git Bash of before October 2024
(Git for Windows 2.47): there a program of Windows' own sees a pair of pipes in this window, since then a console."""
import base64
import ctypes
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import unittest

CLONE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(CLONE / 'tests'), str(CLONE / 'scripts')]
import forge_proc  # noqa: E402
import test_harness_processes as whole  # noqa: E402

GIT = Path(shutil.which('git')).resolve().parents[1]
MINTTY = next((str(place / 'usr/bin/mintty.exe') for place in (GIT, *GIT.parents) if (place / 'usr/bin/mintty.exe').is_file()), None)
NPM = Path(os.environ.get('NPM', CLONE))
SCRIPTS = NPM / 'node_modules/@giamme/forge/scripts'
CHAR = 0x0102       # WM_CHAR
CLOSE = 0x0010      # WM_CLOSE
PROMPT = re.compile(r'@@(\d+)@ ')      # with the number of the command: a console draws old lines again
TRACED = r'''exec {forge_trace}>>"$FORGE_TRACES/$BASHPID.$RANDOM.txt"
BASH_XTRACEFD=$forge_trace
PS4='+$EPOCHREALTIME $BASHPID ${BASH_SOURCE##*/}:$LINENO: '
set -x
'''
# What may keep a stopped run from hanging: a change in a copy of forge's own scripts. ONLY=as_it_is,later names those to try.
BEGINS = "  trap '' HUP INT TERM      # a second signal must not cut the record short\n"
WAYS = {
    'as_it_is': (),
    'stdin_shut': (('forge-solo.sh', BEGINS, BEGINS + '  exec </dev/null\n'),),
    'later': (('forge-solo.sh', BEGINS, BEGINS + "  python3 -c 'import time; time.sleep(2)'\n"),),
    'no_console': (('forge-solo-lock.py', "HOLDER = 'pipeline.holder'\n",
                    "HOLDER = 'pipeline.holder'\nos.environ['MSYS'] = (os.environ.get('MSYS', '') + ' disable_pcon').strip()\n"),),
}
ESCAPES = re.compile(r'\x1b\[[0-9;?>]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[=>()][A-Z0-9]?')
FACTS = r'''
import ctypes, os, stat, sys
sys.path.insert(0, sys.argv[1])
import forge_posix, forge_proc
import msvcrt
class Name(ctypes.Structure):
    _fields_ = [('length', ctypes.c_ulong), ('text', ctypes.c_wchar * 260)]
for number, stream in enumerate((sys.stdin, sys.stdout, sys.stderr)):
    name = Name()
    ctypes.windll.kernel32.GetFileInformationByHandleEx(ctypes.c_void_p(msvcrt.get_osfhandle(number)), 2, ctypes.byref(name), ctypes.sizeof(name))
    known = getattr(forge_posix, 'in_git_bash_window', lambda number: '-')(number)
    print(f'{number}: pipe {stat.S_ISFIFO(os.fstat(number).st_mode)}, isatty {stream.isatty()}, is_terminal {forge_posix.is_terminal(stream)}, '
          f'in the window {known}, {stream.encoding}, {name.text[:name.length // 2]}')
'''


def posix(path) -> str:
    text = Path(path).as_posix()
    return f'/{text[0].lower()}{text[2:]}' if text[1:2] == ':' else text


class Shown:
    """A window of Git Bash, as its entry in the Start menu opens it."""

    def __init__(self, case):
        self.user = ctypes.WinDLL('user32', use_last_error=True)
        self.user.PostMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
        self.title = f'forge-{os.getpid()}-{time.time_ns()}'      # two that start together can read the same time
        self.log = case.root / f'{self.title}.window'
        # without LogFilter=0 its log lags behind by what came since the last escape sequence
        self.process = subprocess.Popen([MINTTY, '--nodaemon', '-T', self.title, '-s', '130,40', '-o', 'LogFilter=0', '-o', 'ConfirmExit=no', '-l', posix(self.log), '-e',
                                         '/usr/bin/bash', '--login', '-i'], cwd=case.repo, env=case.env)
        case.addCleanup(lambda: self.process.poll() is None and forge_proc.kill_tree(self.process.pid, force=True))
        if not whole.until(lambda: self.prompts() > 0, 60):
            case.fail(f'no prompt: {self.says()!r}')
        self.asked, self.window = 0, self.handle()
        if not self.window:
            case.fail('the window is not to be found')

    def handle(self):
        """mintty puts a row of blanks behind the title."""
        found = []

        def one(handle, _):
            title = ctypes.create_unicode_buffer(300)
            self.user.GetWindowTextW(ctypes.c_void_p(handle), title, 300)
            if title.value.startswith(self.title):
                found.append(handle)
            return True
        self.user.EnumWindows(ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)(one), None)
        return found[0] if found else None

    def says(self) -> str:
        try:
            return ESCAPES.sub('', self.log.read_bytes().decode('utf-8', 'replace')).replace('\r', '')
        except OSError:
            return ''

    def prompts(self) -> int:
        return max(map(int, PROMPT.findall(self.says())), default=0)

    def types(self, keys):
        for key in keys:
            self.user.PostMessageW(self.window, CHAR, ord(key), 0)
            time.sleep(0.01)

    def runs(self, line):
        self.asked, self.at = self.prompts(), len(self.says())
        self.types(line + '\r')

    def over(self) -> bool:
        return self.prompts() > self.asked or self.process.poll() is not None

    def until(self, words, seconds=90):
        return whole.until(lambda: words in self.says()[self.at:] or self.over(), seconds) and words in self.says()[self.at:]

    def closes(self):
        """The cross in its corner."""
        self.user.PostMessageW(self.window, CLOSE, 0, 0)
        whole.until(lambda: self.process.poll() is not None, 20)

    def code(self) -> str:
        """How the last command ended."""
        self.runs('echo "code <$?>"')
        whole.until(self.over, 20)
        found = re.search(r'code <(\d+)>', self.says()[self.at:])
        return found.group(1) if found else 'none'

    def enters(self, seconds=150) -> int:
        """Enter at every question: whenever nothing new has come for a while."""
        pressed, late, before, since = 0, time.monotonic() + seconds, '', time.monotonic()
        while not self.over() and time.monotonic() < late:
            now = self.says()
            if now != before:
                before, since = now, time.monotonic()
            elif time.monotonic() - since > 3:
                self.types('\r')
                pressed, since = pressed + 1, time.monotonic()
            time.sleep(0.2)
        return pressed

    def ctrl_c(self) -> float:
        """The seconds until the prompt is back."""
        began = time.monotonic()
        self.types('\x03')
        whole.until(self.over, 45)
        return time.monotonic() - began if self.over() else -1.0


@unittest.skipUnless(MINTTY, 'no Git for Windows here')
class Window(whole.HarnessCase):
    scripts = SCRIPTS

    def setUp(self):
        super().setUp()
        home = self.root / 'home'
        for name in ('.claude', '.codex'):
            (home / name / 'skills').mkdir(parents=True)
        (home / '.bash_profile').write_bytes(b"PS1='@@\\#@ '\n")
        self.env.update(HOME=str(home), USERPROFILE=str(home), XDG_STATE_HOME=str(self.root / 'state'), XDG_DATA_HOME=str(self.root / 'share'),
                        FORGE_UPDATE_CHECK='off', LOCALAPPDATA=str(self.root / 'local'), PATH=os.pathsep.join([str(NPM), self.env['PATH']]))
        for name in ('CI', 'FORGE_SETUP', 'PYTHONUNBUFFERED', 'PYTHONUTF8', 'PYTHONIOENCODING', 'GITHUB_ACTIONS'):
            self.env.pop(name, None)
        self.home = home
        self.keys = self.root / 'keys.txt'
        self.env['KEYS_LOG'] = str(self.keys)

    def tell(self, shown, last=40, *more):
        lines = [line for line in shown.says().split('\n') if line.strip()]
        if self.keys.exists():
            more = (*more, *('keys: ' + line for line in self.keys.read_text().splitlines()))
        print(f'\n===== {self.id().split(".")[-1]}: {len(lines)} lines', *('   | ' + line[:170] for line in lines[-last:]),
              *('   > ' + str(line) for line in more), sep='\n', flush=True)

    def left(self) -> list:
        """The programs that have this test's folder in their command line, other than the window's own."""
        said = subprocess.run(['powershell', '-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t'
                               '$($_.ParentProcessId)`t$($_.Name)`t$($_.CommandLine)" }'], capture_output=True, text=True, timeout=120).stdout
        name = self.root.name
        return [line[:200] for line in said.splitlines() if name in line and 'mintty' not in line and 'powershell' not in line]

    def traced(self):
        """Each bash of a script writes down what it does, in a file of its own."""
        (self.root / 'traces').mkdir()
        (self.root / 'traced.sh').write_bytes(TRACED.encode())
        self.env.update(BASH_ENV=posix(self.root / 'traced.sh'), FORGE_TRACES=posix(self.root / 'traces'))

    def where(self, lines=14):
        """Where each bash that is still there stands, and what stands around it."""
        said = subprocess.run([str(Path(MINTTY).with_name('ps.exe')), '-el'], capture_output=True, text=True, timeout=60).stdout
        print('\n'.join('   # ' + line[:170] for line in said.splitlines()), flush=True)
        said = subprocess.run(['powershell', '-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Sort-Object CreationDate | ForEach-Object { '
                               '"$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.CreationDate.ToString(\'HH:mm:ss.fff\'))`t$($_.Name)`t$($_.CommandLine)" }'],
                              capture_output=True, text=True, timeout=120).stdout.splitlines()
        print('\n'.join('   = ' + line[:190] for line in said[-45:]), flush=True)
        newest = sorted((self.root / 'traces').glob('*.txt'), key=lambda path: path.stat().st_mtime)[-6:]
        for path in newest:
            text = path.read_text('utf-8', 'replace').splitlines()
            print(f'   ~ {path.name}: {len(text)} lines', *('   ~ ' + line[:230] for line in text[-lines:]), sep='\n', flush=True)
        # Every program of Git Bash's own among what is left of the run and what that has started, with the locks that they share.
        rows = [line.split('\t') for line in said if line.count('\t') >= 4]
        chain = {line.split('\t')[0] for line in self.left()}
        for number, parent, *_ in rows:      # in the order of their beginnings
            if parent in chain:
                chain.add(number)
        for number, _, _, name, line, *_ in rows:
            if number in chain and name not in ('python.exe', 'python3.exe', 'conhost.exe', 'cdb.exe', 'powershell.exe'):
                print(f'   ! {number} {name} {line[:150]}', flush=True)
                self.stacks(number)
        for number, _, _, name, line, *_ in rows:
            if name == 'mintty.exe' and f'forge-{os.getpid()}-' in line:
                print(f'   ! {number} {name}, the window itself', flush=True)
                self.stacks(number)

    def stacks(self, number):
        """Where the threads of a program stand, by Windows' own debugger. It only looks, and lets the program go on."""
        cdb = next(iter(sorted(Path(r'C:\Program Files (x86)\Windows Kits\10\Debuggers').glob('x64/cdb.exe'))), None)
        if cdb is None:
            print('   ! there is no cdb', flush=True)
            return
        try:
            said = subprocess.run([str(cdb), '-pv', '-p', number, '-c', '.reload /f; ~*k 30; ~0 r; !handle 0 f Mutant; qd'],
                                  capture_output=True, text=True, timeout=90,
                                  stdin=subprocess.DEVNULL, env=dict(os.environ, _NT_SYMBOL_PATH='')).stdout
        except subprocess.TimeoutExpired as error:
            said = str(error.stdout)
        shown, *locks = re.split(r'(?m)^(?=(?:0:000> )?Handle [0-9a-f]+)', said)
        shown = [line for line in shown.splitlines() if line.strip() and 'NatVis' not in line and not re.match(r'\*|Response |Symbol |Executable ', line)]
        print(f'   ! stacks of {number}', *('   ! ' + line[:170] for line in shown), sep='\n', flush=True)
        for lock in locks:
            words = {key: re.search(rf'{key}\s+(\S[^\n]*)', lock) for key in ('Handle', 'Name', 'Mutex is', 'Mutant Owner')}
            print('   % ' + ', '.join(f'{key} {found.group(1).strip()}' for key, found in words.items() if found), flush=True)

    def picture(self):
        at = self.root / 'picture.jpg'
        subprocess.run(['powershell', '-NoProfile', '-Command', 'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; '
                        '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; '
                        f"[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left, $b.Top, 0, 0, $i.Size); $i.Save('{at}', "
                        '[System.Drawing.Imaging.ImageFormat]::Jpeg)'], timeout=120)
        if at.exists():
            text = base64.b64encode(at.read_bytes()).decode()
            for part in range(0, len(text), 4000):
                print(f'PICTURE {self.id().split(".")[-1]} {text[part:part + 4000]}', flush=True)

    def solo(self) -> tuple:
        run = self.root / 'alone'
        run.mkdir()
        (run / 'prompt.md').write_text('Add a file.\n')
        return run, f"'{posix(self.scripts / 'forge-solo.sh')}' '{posix(run)}' --repo '{posix(self.repo)}' --dwarf sonnet:low:claude --qa opus:low:claude"

    def planned(self) -> Path:
        (self.root / 'goal.md').write_text('Add a file.\n')
        return Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never', '--dwarf',
                               'sonnet:low:claude')['plan_dir'])

    def test_facts(self):
        (self.root / 'facts.py').write_text(FACTS)
        shown = Shown(self)
        shown.runs(f"tty; [ -t 1 ] && echo 'a terminal for bash'; '{posix(sys.executable)}' '{posix(self.root / 'facts.py')}' '{SCRIPTS.as_posix()}'; "
                   'git --version; uname -r; echo "MSYS: <$MSYS>"; type forge')
        whole.until(shown.over, 60)
        self.picture()
        self.tell(shown)
        self.assertEqual(shown.says().count('is_terminal True'), 3)

    def test_setup(self):
        shown = Shown(self)
        shown.runs('forge setup')
        pressed = shown.enters()
        code = shown.code()
        self.tell(shown, 60, f'Enter was pressed {pressed} times; exit code {code}')
        self.assertEqual(code, '0')
        self.assertGreater(pressed, 1)

    def test_ctrl_c_in_setup(self):
        shown = Shown(self)
        shown.runs('forge setup')
        whole.until(lambda: '?' in shown.says()[shown.at:] or shown.over(), 60)
        time.sleep(2)
        took = shown.ctrl_c()
        code = shown.code()
        self.tell(shown, 25, f'the prompt was back after {took:.1f} s; exit code {code}')
        self.assertGreaterEqual(took, 0)
        self.assertEqual(code, '130')
        self.assertNotIn('Traceback', shown.says())

    def test_install(self):
        shown = Shown(self)
        shown.runs('forge install')
        pressed = shown.enters()
        code = shown.code()
        self.tell(shown, 60, f'Enter was pressed {pressed} times; exit code {code}')
        self.assertEqual(code, '0')
        self.assertGreater(pressed, 1)

    def test_uninstall_says_no_and_yes(self):
        subprocess.run(forge_proc.bash_cmd(SCRIPTS.parent / 'forge', 'install'), env=dict(self.env, FORGE_SETUP='off'), cwd=self.repo,
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, check=True, timeout=120)
        link = self.home / '.claude/skills/forge'
        self.assertTrue(link.exists())
        shown = Shown(self)
        for key, there in (('n', True), ('y', False)):
            shown.runs('forge uninstall')
            whole.until(lambda: '?' in shown.says()[shown.at:] or shown.over(), 60)
            time.sleep(1)
            shown.types(key + '\r')
            whole.until(shown.over, 60)
            self.tell(shown, 20, f'answered {key}: the link is there: {link.exists()}')
            self.assertEqual(link.exists(), there, key)

    def test_a_run(self):
        self.does(works=['added.txt'], sleep=1)
        run, line = self.solo()
        shown = Shown(self)
        shown.runs(line)
        whole.until(shown.over, whole.A_RUN)
        code = shown.code()
        self.tell(shown, 14, f'exit code {code}')
        self.assertEqual((code, (run / 'status').read_text().strip()), ('0', 'PASS'))

    def stopped(self, shown, where, name='model') -> tuple:
        """What a Ctrl-C does to what goes on in the window, whose model is at work."""
        model = self.told_of(name)
        time.sleep(1)
        at = len(shown.says())
        took = shown.ctrl_c()
        if took < 0:
            self.where()
        gone = self.gone(model)
        print(f'\n===== {self.id().split(".")[-1]}, from Ctrl-C on:', *('   : ' + line[:170] for line in shown.says()[at:at + 2500].split('\n') if line.strip()),
              sep='\n', flush=True)
        code = shown.code() if took >= 0 else 'none'
        whole.until(lambda: not self.left(), 20)
        if took >= 0 and 'BASH_ENV' in self.env and self.left():
            self.where()
        words = {path.name if path.parent == where else f'{path.parent.name}/{path.name}': path.read_text().strip()
                 for path in [*where.glob('status'), *where.glob('tasks/*/status'), *where.glob('run-*.done'), *where.glob('plan.*done')]}
        self.tell(shown, 45, f'the prompt was back after {took:.1f} s; exit code {code}; the model has ended: {gone}; it says {words}',
                  *('left at work: ' + line for line in self.left()))
        return took, gone, words, code

    def test_ctrl_c_in_a_run(self):
        self.does(works=['added.txt'], sleep=60)
        run, line = self.solo()
        shown = Shown(self)
        shown.runs(line)
        took, gone, words, code = self.stopped(shown, run)
        self.assertGreaterEqual(took, 0)
        self.assertTrue(gone)
        self.assertNotEqual(words.get('status'), 'RUNNING')

    def once_more(self):
        if os.environ.get('TRACED'):
            self.traced()
        self.test_ctrl_c_in_a_run()

    def one_way(self, way):
        self.scripts = self.root / 'forge/scripts'
        shutil.copytree(SCRIPTS.parent, self.scripts.parent, ignore=shutil.ignore_patterns('node_modules', 'dash'))
        for name, was, now in WAYS[way]:
            text = (self.scripts / name).read_text('utf-8')
            self.assertEqual(text.count(was), 1, name)
            (self.scripts / name).write_text(text.replace(was, now), 'utf-8', newline='\n')
        self.once_more()

    def test_ctrl_c_in_a_run_of_tasks(self):
        self.does(works=['added.txt'], sleep=60)
        plan = self.planned()
        shown = Shown(self)
        shown.runs(f"'{posix(SCRIPTS / 'forge-parallel.sh')}' run '{posix(plan)}'")
        took, gone, words, code = self.stopped(shown, plan)
        self.assertGreaterEqual(took, 0)
        self.assertTrue(gone)
        self.assertNotIn('RUNNING', words.values())

    def retry(self) -> tuple:
        self.does(says='Something is wrong.\n\nFORGE_VERDICT: FAIL')
        plan = self.planned()
        subprocess.run(forge_proc.bash_cmd(SCRIPTS / 'forge-parallel.sh', 'run', str(plan)), env=self.env, cwd=self.repo, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300)
        (self.told / 'model').unlink()
        self.does(works=['added.txt'], sleep=60)
        return plan, f"'{posix(SCRIPTS / 'forge-parallel.sh')}' retry '{posix(plan)}' task"

    def test_ctrl_c_in_a_retry(self):
        plan, line = self.retry()
        shown = Shown(self)
        shown.runs(line)
        took, gone, words, code = self.stopped(shown, plan)
        self.assertGreaterEqual(took, 0)
        self.assertTrue(gone)
        self.assertEqual((code, words['task/status']), ('130', 'INTERRUPTED'))
        self.does(works=['added.txt'])
        shown.runs(line)
        whole.until(shown.over, whole.A_RUN)
        code = shown.code()
        self.tell(shown, 14, f'once more: exit code {code}')
        self.assertEqual(code, '0')

    def last_steps(self, since, lines=22):
        """What each bash that was at work then has done last."""
        for path in sorted((self.root / 'traces').glob('*.txt'), key=lambda path: path.stat().st_mtime):
            if path.stat().st_mtime > since:
                text = path.read_text('utf-8', 'replace').splitlines()
                print(f'   ~ {path.name}: {len(text)} lines, the last one {path.stat().st_mtime - since:.2f} s after the closing',
                      *('   ~ ' + line[:250] for line in text[-lines:]), sep='\n', flush=True)

    def merged(self, **does) -> Path:
        """The plan of a run that went well, and a model that takes its time from now on."""
        self.does(works=['added.txt'])
        plan = self.planned()
        subprocess.run(forge_proc.bash_cmd(SCRIPTS / 'forge-parallel.sh', 'run', str(plan)), env=self.env, cwd=self.repo, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300)
        (self.told / 'model').unlink()
        self.does(sleep=60)
        return plan

    def one_command(self, plan, words, name='model'):
        if os.environ.get('TRACED'):
            self.traced()
        shown = Shown(self)
        shown.runs(f"'{posix(SCRIPTS / 'forge-parallel.sh')}' {words}")
        took, gone, words, code = self.stopped(shown, plan, name)
        self.assertGreaterEqual(took, 0)
        self.assertTrue(gone)
        self.assertFalse(self.left())
        self.assertEqual(code, '130')

    def test_ctrl_c_in_a_review(self):
        plan = self.merged()
        self.one_command(plan, f"review '{posix(plan)}' --qa opus:low:claude")

    def test_ctrl_c_in_an_integrate(self):
        plan = self.merged()
        self.one_command(plan, f"integrate '{posix(plan)}' --approved --final-review opus:low:claude")

    def test_ctrl_c_in_a_verify(self):
        plan = self.merged()
        (plan / 'verify_cmd').write_text(self.waits('check'))
        self.one_command(plan, f"verify '{posix(plan)}'", 'check')

    def test_ctrl_c_in_an_auto(self):
        self.does(sleep=60)
        plan = self.root / 'byhand'
        plan.mkdir()
        (plan / 'request.md').write_text('Add a file and its test, in two parts.\n')
        self.one_command(plan, f"auto '{posix(plan)}' --repo '{posix(self.repo)}' --goal-file '{posix(plan / 'request.md')}' --plan always --planner sonnet:low:claude")

    def closed(self, shown, where):
        model = self.told_of('model')
        time.sleep(1)
        since = time.time()
        shown.closes()
        gone = self.gone(model)
        whole.until(lambda: not self.left(), 30)
        if 'BASH_ENV' in self.env:
            self.last_steps(since)
            print(*(f'   ; {path.relative_to(where)} {path.stat().st_mtime - since:+.2f} s {path.stat().st_size}' for path in sorted(where.rglob('*'))
                    if path.is_file() and path.stat().st_mtime > since - 3), sep='\n', flush=True)
        words = {f'{path.parent.name}/{path.name}': path.read_text().strip() for path in [*where.glob('status'), *where.glob('tasks/*/status')]}
        self.tell(shown, 20, f'the window is closed: {shown.process.poll()}; the model has ended: {gone}; it says {words}',
                  *('left at work: ' + line for line in self.left()))
        self.assertTrue(gone)
        self.assertFalse(self.left())
        return words

    def test_a_window_that_is_closed_on_a_run_of_tasks(self):
        if os.environ.get('TRACED'):
            self.traced()
        self.does(works=['added.txt'], sleep=60)
        plan = self.planned()
        shown = Shown(self)
        shown.runs(f"'{posix(SCRIPTS / 'forge-parallel.sh')}' run '{posix(plan)}'")
        self.closed(shown, plan)

    def test_a_window_that_is_closed_after_a_start(self):
        """A run that was started for itself goes on."""
        self.does(works=['added.txt'], sleep=15)
        plan = self.planned()
        shown = Shown(self)
        shown.runs(f"forge run start '{posix(plan)}'")
        whole.until(shown.over, 60)
        self.told_of('model')
        shown.closes()
        ended = self.over(plan)
        self.tell(shown, 20, f'the window is closed: {shown.process.poll()}; the run ended with {ended}')
        self.assertEqual((ended, (plan / 'tasks/task/status').read_text().strip()), ('0', 'PASS'))

    def test_a_window_that_is_closed_on_a_solo_run(self):
        if os.environ.get('TRACED'):
            self.traced()
        self.does(works=['added.txt'], sleep=60)
        run, line = self.solo()
        shown = Shown(self)
        shown.runs(line)
        self.closed(shown, run)

    def test_a_window_that_is_closed_on_a_retry(self):
        plan, line = self.retry()
        if os.environ.get('TRACED'):
            self.traced()
        shown = Shown(self)
        shown.runs(line)
        self.closed(shown, plan)

    def test_ctrl_c_in_planning(self, forge='forge'):
        self.does(sleep=60)
        (self.root / 'goal.md').write_text('Add a file and its test, in two parts.\n')
        shown = Shown(self)
        shown.runs(f"{forge} run plan --repo . --goal-file '{posix(self.root / 'goal.md')}' --plan always --planner sonnet:low:claude")
        took, gone, words, code = self.stopped(shown, self.root)
        self.assertGreaterEqual(took, 0)
        self.assertTrue(gone)
        self.assertEqual(code, '130')

    def test_ctrl_c_in_planning_without_npm(self):
        self.test_ctrl_c_in_planning(f"'{posix(SCRIPTS.parent / 'forge')}'")

    def test_ctrl_c_in_watch(self):
        self.does(works=['added.txt'], sleep=25)
        plan = self.planned()
        self.assertEqual(self.front('start', plan)['state'], 'started')
        shown = Shown(self)
        shown.runs(f"forge watch '{posix(plan)}' --no-notify")
        self.told_of('model')
        time.sleep(6)
        took = shown.ctrl_c()
        code = shown.code()
        ended = self.over(plan)
        self.tell(shown, 25, f'the prompt was back after {took:.1f} s; exit code {code}; the run ended with {ended}')
        self.assertGreaterEqual(took, 0)
        self.assertEqual(ended, '0', 'the run went with whoever watched it')
        self.assertNotIn('Traceback', shown.says())


for number in range(int(os.environ.get('AGAIN') or 0)):
    for name in ('a_run_of_tasks', 'planning', 'a_retry', 'a_review', 'an_integrate'):
        setattr(Window, f'test_ctrl_c_in_{name}_{number + 2}', getattr(Window, f'test_ctrl_c_in_{name}'))
    setattr(Window, f'test_ctrl_c_in_a_run_{number + 2}', Window.once_more)
    for way in WAYS:
        setattr(Window, f'test_{way}_{number + 1}', lambda self, way=way: self.one_way(way))


def side_by_side(names, at_once=3) -> int:
    """Each test in a process and a window of its own."""
    waiting, at_work, red = list(names), [], 0
    while waiting or at_work:
        while waiting and len(at_work) < at_once:
            name = waiting.pop(0)
            at_work.append((name, time.monotonic(), subprocess.Popen([sys.executable, '-W', 'ignore', __file__, name], stdout=subprocess.PIPE,
                                                                      stderr=subprocess.STDOUT, env=dict(os.environ, PYTHONUTF8='1'))))
        name, began, process = at_work.pop(0)
        said = process.communicate()[0].decode('utf-8', 'replace')
        red += process.returncode != 0
        print(f'\n########## {name}: {"red" if process.returncode else "ok"}, {time.monotonic() - began:.0f} s\n{said}', flush=True)
    return red


if __name__ == '__main__':
    if len(sys.argv) == 2:
        unittest.main(argv=[sys.argv[0], f'Window.{sys.argv[1]}'], verbosity=1)
    raise SystemExit(min(side_by_side(sys.argv[1:] or sorted(name for name in dir(Window) if name.startswith('test_'))), 1))
