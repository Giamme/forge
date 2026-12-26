"""A run with --ui on Windows and the dashboard app, from this checkout, whose dash/bin has the app and its window:

    python live_view_on_windows.py WORK

An agent there starts forge's script with Git's bash and reads what it prints: a program that kept that pipe open would hold the
agent up for as long as the app is open. The pictures go into WORK, and small ones into the log."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / 'tests'))
import test_harness_processes as h  # noqa: E402

work = Path(sys.argv[1])
own, repo = work / 'bin', work / 'shop'
for folder in (own, repo, work / 'home'):
    folder.mkdir(parents=True)
(own / 'claude.py').write_text(h.CLAUDE)
(own / 'claude.cmd').write_text(f'@"{sys.executable}" "{own / "claude.py"}" %*\n')
env = dict(os.environ, PATH=os.pathsep.join([str(own), os.environ['PATH']]),
           FORGE_DATA_HOME=str(work / 'data'), XDG_CONFIG_HOME=str(work / 'config'), XDG_STATE_HOME=str(work / 'state'),
           FORGE_CAPABILITY_CACHE=str(work / 'capabilities'), FORGE_MEMORY='off', FORGE_RIPWIRE='off', FORGE_SETUP='off', FORGE_JEV='off',
           GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@example.invalid', GIT_COMMITTER_NAME='test',
           GIT_COMMITTER_EMAIL='test@example.invalid', FORGE_DASH_CHROME=str(work / 'no-chrome'),
           STAND_IN=json.dumps(dict(told=str(own), sleep=2, works=['a.txt'])))
bad = []


def call(label, *words, wants=(), lines=4, seconds=120, **more):
    settings = {name: value for name, value in dict(env, **more).items() if value is not None}
    began = time.monotonic()
    try:
        done = subprocess.run([str(word) for word in words], cwd=repo, env=settings, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=seconds)
        code, said = done.returncode, done.stdout.decode('utf-8', 'replace')
    except subprocess.TimeoutExpired as late:
        code, said = 'LATE', (late.stdout or b'').decode('utf-8', 'replace')
    said = [re.sub(r'token=[\w-]+', 'token=...', line) for line in said.splitlines()]
    told = [line for line in said[:-lines] if line.startswith(('forge dash', 'forge-ui:', 'forge: the app'))] + said[-lines:]
    print(f'{label}: {code} after {time.monotonic() - began:.1f} s', *('    ' + line[:200] for line in told), sep='\n', flush=True)
    if code != 0 or not all(any(want in line for line in said) for want in wants):
        bad.append(label)


def picture(name):
    time.sleep(6)
    at = work / f'{name}.jpg'
    subprocess.run(['powershell', '-NoProfile', '-Command', 'Add-Type -AssemblyName System.Windows.Forms,System.Drawing; '
                    '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; '
                    f"[System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Left, $b.Top, 0, 0, $i.Size); $i.Save('{at}', "
                    '[System.Drawing.Imaging.ImageFormat]::Jpeg)'], timeout=120)
    if at.exists():
        text = base64.b64encode(at.read_bytes()).decode()
        for part in range(0, len(text), 4000):
            print(f'PICTURE {name} {text[part:part + 4000]}', flush=True)


bash = h.forge_proc.bash_cmd
forge = bash(root / 'forge')
runner, solo = bash(root / 'scripts/forge-parallel.sh'), bash(root / 'scripts/forge-solo.sh')
subprocess.run(['git', 'init', '-q', '-b', 'main'], cwd=repo, check=True)
(repo / 'base.txt').write_text('base\n')
subprocess.run(['git', 'add', '.'], cwd=repo, check=True)
subprocess.run(['git', 'commit', '-qm', 'first'], cwd=repo, env=env, check=True)


def plan(name):
    where = work / 'data' / 'plans' / name
    (where / 'tasks' / 'till').mkdir(parents=True)
    (where / 'tasks' / 'till' / 'prompt.md').write_text('Write a.txt.\n')
    (where / 'goal.txt').write_text(f'{name}\n')
    (where / 'tasks.tsv').write_text('till\t-\tlow\ta.txt\tsonnet:low:claude\topus:low:claude\tThe till\n', newline='\n')
    return where


OPEN = 'forge dash: the run is open in the app'
first = plan('the-shop')
call('a plan with --ui, the app does not run', *runner, 'plan', first, '--repo', repo, '--no-memory', '--ui', wants=[OPEN])
picture('plan')
call('the app', *forge, 'dash', 'status')
call('once more, the window is open', *runner, 'plan', first, '--repo', repo, '--no-memory', '--ui', wants=[OPEN])
call('in a terminal of the app', *runner, 'plan', first, '--repo', repo, '--no-memory', '--ui', TERM_PROGRAM='forge-dash', wants=['the run is in the app, under Runs'])
call('the run', *runner, 'run', first, lines=8, seconds=400)
alone = work / 'data' / 'plans' / 'rounding'
alone.mkdir(parents=True)
(alone / 'prompt.md').write_text('Write a.txt.\n')
call('a solo run with --ui', *solo, alone, '--repo', repo, '--dwarf', 'sonnet:low:claude', '--qa', 'opus:low:claude', '--ui', wants=[OPEN], seconds=400)
picture('solo')
call('forge-ui is wanted', *runner, 'plan', first, '--repo', repo, '--no-memory', '--ui', FORGE_UI='forge-ui', FORGE_UI_BROWSER='off', wants=['forge-ui: http://'])
call('forge ui stop', *forge, 'ui', 'stop')
call('forge dash stop', *forge, 'dash', 'stop')
print('BAD: ' + ', '.join(bad) if bad else 'all as it should be', flush=True)
raise SystemExit(bool(bad))
