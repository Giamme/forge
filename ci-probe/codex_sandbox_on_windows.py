"""Forge's commands from inside the sandbox that Codex runs its agent's commands in on Windows, with Codex's real program and no
model: `codex sandbox -- COMMAND` runs one command as a tool call of its agent does.

    python codex_sandbox_on_windows.py MODE...        (unelevated, elevated, mxc)

Forge stands where a person has it: its data in the user's own folder, the project beside it."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time

own_settings = dict(os.environ)     # the tests' module below moves forge's folders into the temporary one, where a sandbox may write
root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / 'tests'))
import test_harness_processes as h  # noqa: E402

lab = Path.home() / 'lab'
own, shop = lab / 'bin', lab / 'shop'
for folder in (own, shop):
    folder.mkdir(parents=True)
(own / 'claude.py').write_text(h.CLAUDE)
(own / 'claude.cmd').write_text(f'@"{sys.executable}" "{own / "claude.py"}" %*\n')
(own / 'goal.md').write_text('Write a.txt.\n')
(own / 'signs.py').write_text(r'''
import ctypes, ctypes.wintypes as w, os
k, a = ctypes.WinDLL('kernel32', use_last_error=True), ctypes.WinDLL('advapi32', use_last_error=True)
k.GetCurrentProcess.restype = w.HANDLE
token = w.HANDLE()
a.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE)]
print('token open:', bool(a.OpenProcessToken(k.GetCurrentProcess(), 8, ctypes.byref(token))))
a.IsTokenRestricted.argtypes = [w.HANDLE]
print('restricted:', bool(a.IsTokenRestricted(token)))
flag, got = w.DWORD(), w.DWORD()
a.GetTokenInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD)]
print('app container:', bool(a.GetTokenInformation(token, 29, ctypes.byref(flag), 4, ctypes.byref(got))) and bool(flag.value))
name, size = ctypes.create_unicode_buffer(256), w.DWORD(256)
a.GetUserNameW(name, ctypes.byref(size))
print('account:', name.value)
job = w.BOOL()
k.IsProcessInJob.argtypes = [w.HANDLE, w.HANDLE, ctypes.POINTER(w.BOOL)]
k.IsProcessInJob(k.GetCurrentProcess(), None, ctypes.byref(job))
print('in a job:', bool(job.value))
for key in sorted(os.environ):
    if any(part in key.upper() for part in ('SBX', 'CODEX', 'SANDBOX', 'PROXY', 'GIT_CONFIG')) or key.upper() in ('USERNAME', 'USERPROFILE', 'TEMP', 'TMP', 'HOME'):
        print('  %s=%s' % (key, os.environ[key][:90]))
''')
(own / 'writes.py').write_text(r'''
import os, sys
for name in sys.argv[1:]:
    path = os.path.join(name, 'probe-%d' % os.getpid())
    try:
        os.mkdir(path); os.rmdir(path); print('may write in', name)
    except OSError as error:
        print('NOT in', name, '-', type(error).__name__, error.errno, getattr(error, 'winerror', None), error.strerror)
''')
env = dict(own_settings, PATH=os.pathsep.join([str(own), os.environ['PATH']]), GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@example.invalid',
           GIT_COMMITTER_NAME='test', GIT_COMMITTER_EMAIL='test@example.invalid', FORGE_SETUP='off', FORGE_JEV='off',
           STAND_IN=json.dumps(dict(told=str(own), sleep=1, works=['a.txt'])))
bash = h.forge_proc.bash_cmd
S = root / 'scripts'
data = Path.home() / '.local/share/forge'


def call(words, seconds=60, **more):
    began = time.monotonic()
    try:
        done = subprocess.run([str(word) for word in words], cwd=shop, env=dict(env, **more), stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=seconds)
        code, said = done.returncode, done.stdout
    except subprocess.TimeoutExpired as late:
        code, said = 'LATE', late.stdout or b''
    text = re.sub(r'token=[\w-]+', 'token=...', said.decode('utf-8', 'replace'))
    return code, [line for line in text.splitlines() if line.strip()], time.monotonic() - began


def told(label, answer, lines=12):
    code, said, took = answer
    if len(said) > lines:
        said = said[:lines // 2] + [f'... {len(said) - lines} lines ...'] + said[-(lines // 2):]
    print(f'== {label}: {code} after {took:.1f} s', *('    ' + line[:230] for line in said), sep='\n', flush=True)


def plan(name):
    where = data / 'plans' / name
    (where / 'tasks/till').mkdir(parents=True)
    (where / 'tasks/till/prompt.md').write_text('Write a.txt.\n')
    (where / 'goal.txt').write_text(f'{name}\n')
    (where / 'tasks.tsv').write_text('till\t-\tlow\ta.txt\tsonnet:low:claude\topus:low:claude\tThe till\n', newline='\n')
    return where


subprocess.run(['git', 'init', '-q', '-b', 'main'], cwd=shop, check=True)
(shop / 'base.txt').write_text('base\n')
subprocess.run(['git', 'add', '.'], cwd=shop, check=True)
subprocess.run(['git', 'commit', '-qm', 'first'], cwd=shop, env=env, check=True)
found = [path for path in Path(subprocess.run(['npm.cmd', 'root', '-g'], capture_output=True, text=True).stdout.strip()).rglob('codex.exe')]
print('codex:', *found, sep='\n  ')
codex = found[0]
print(subprocess.run([str(codex), '--version'], capture_output=True, text=True).stdout.strip(), flush=True)

for mode in sys.argv[1:]:
    print(f'\n######## {mode}', flush=True)
    cx = lab / f'cx-{mode}'
    cx.mkdir()
    windows = 'prefer_mxc = true' if mode == 'mxc' else f'sandbox = "{mode}"'
    (cx / 'config.toml').write_text(f'sandbox_mode = "workspace-write"\n[windows]\n{windows}\n[projects.{json.dumps(str(shop))}]\ntrust_level = "trusted"\n')

    def inside(*words, seconds=60):
        return call([codex, 'sandbox', '-c', 'sandbox_mode="workspace-write"', '--', *words], seconds, CODEX_HOME=str(cx))
    inside(sys.executable, '-c', 'print(1)', seconds=300)       # Codex gives its users the right to read in the background: the first time takes some seconds
    time.sleep(5)
    told('signs', inside(sys.executable, own / 'signs.py', seconds=300), 40)
    told('signs outside', call([sys.executable, own / 'signs.py']), 40)
    told('writes', inside(sys.executable, own / 'writes.py', shop, shop / '.git', shop.parent, Path.home(), data, os.environ['TEMP']), 14)
    told('git', inside('git', 'status', '--short', '--branch'))
    told('git bash', inside(*bash(own / 'x.sh')[:1], '-c', 'echo "bash runs"; uname -s; id -un; ls | head -3'))
    where, fresh = plan(f'the-shop-{mode}'), plan(f'not-planned-{mode}')
    told('plan, outside', call([*bash(S / 'forge-parallel.sh'), 'plan', where, '--repo', shop, '--no-memory']), 6)
    slow = dict(STAND_IN=json.dumps(dict(told=str(own), sleep=75, works=['a.txt'])))
    told('forge run start, outside', call([root / 'forge.cmd', 'run', 'start', where], **slow), 4)
    for _ in range(80):
        time.sleep(0.25)
        if 'RUNNING' in ''.join(path.read_text() for path in where.glob('tasks/*/status')):
            break
    if (root / 'dash/bin/forge-dash.exe').exists():
        told('forge dash open, outside', call([root / 'forge.cmd', 'dash', 'open', '--no-browser'], 90), 4)
    told('forge ui open, outside', call([root / 'forge.cmd', 'ui', 'open', '--no-browser'], 90), 4)
    print('at work:', {path.parent.name: path.read_text().strip() for path in where.glob('tasks/*/status')}, flush=True)
    forge = root / 'forge.cmd'
    for label, words, seconds in (
            ('forge version', ['cmd', '/c', forge, 'version'], 40),
            ('forge runs', ['cmd', '/c', forge, 'runs', '--all'], 40),
            ('forge runs, by npm\'s door', ['node', root / 'bin/forge.js', 'runs', '--all'], 40),
            ('forge runs, in PowerShell', ['powershell', '-NoProfile', '-Command', f"& '{forge}' runs --all"], 40),
            ('forge runs, of this project', ['cmd', '/c', forge, 'runs'], 40),
            ('forge handoff', ['cmd', '/c', forge, 'handoff'], 40),
            ('forge setup show', ['cmd', '/c', forge, 'setup', 'show'], 40),
            ('forge config show', ['cmd', '/c', forge, 'config', 'show'], 40),
            ('forge skills', ['cmd', '/c', forge, 'skills'], 40),
            ('forge watch', ['cmd', '/c', forge, 'watch', where], 15),
            ('forge control show', ['cmd', '/c', forge, 'control', 'show', where], 40),
            ('forge run show', ['cmd', '/c', forge, 'run', 'show', where], 40),
            ('forge control set', ['cmd', '/c', forge, 'control', 'set', where, 'max-parallel', '2'], 40),
            ('plan', [*bash(S / 'forge-parallel.sh'), 'plan', fresh, '--repo', shop, '--no-memory'], 40),
            ('run', [*bash(S / 'forge-parallel.sh'), 'run', where], 40),
            ('forge run start', ['cmd', '/c', forge, 'run', 'start', fresh], 40),
            ('solo', [*bash(S / 'forge-solo.sh'), '--repo', shop, '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude', '--request', own / 'goal.md'], 40),
            ('forge ui status', ['cmd', '/c', forge, 'ui', 'status'], 40),
            ('forge ui open', ['cmd', '/c', forge, 'ui', 'open', '--no-browser'], 40),
            ('forge ui stop', ['cmd', '/c', forge, 'ui', 'stop'], 40),
            ('forge dash status', ['cmd', '/c', forge, 'dash', 'status'], 40),
            ('forge dash show', ['cmd', '/c', forge, 'dash', 'show', where], 40),
            ('forge dash open', ['cmd', '/c', forge, 'dash', 'open', '--no-browser'], 40),
            ('forge dash stop', ['cmd', '/c', forge, 'dash', 'stop'], 40)):
        told(label, inside(*words, seconds=seconds))
    told('the app is still open, outside', call([forge, 'dash', 'status']), 4)
    told('forge-ui is still open, outside', call([forge, 'ui', 'status']), 4)
    told('forge runs, outside', call([forge, 'runs', '--all']), 8)
    told('forge control show, outside', call([forge, 'control', 'show', where]), 8)
    told('stopped, outside', call([forge, 'control', 'stop', where]), 4)
    told('forge watch, outside', call([forge, 'watch', where], 200), 4)
    told('the app stopped, outside', call([forge, 'dash', 'stop']), 4)
    told('forge-ui stopped, outside', call([forge, 'ui', 'stop']), 4)
shutil.rmtree(lab, ignore_errors=True)
