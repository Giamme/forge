"""What each way to start a program says when Windows itself refuses it."""
import json
import os
import subprocess
import sys

program = sys.argv[1]
print('Windows', sys.getwindowsversion(), 'Python', sys.version.split()[0])
for name, ways in (('run', dict()), ('a session of its own', dict(creationflags=subprocess.CREATE_NEW_PROCESS_GROUP)), ('through a shell', dict(shell=True))):
    try:
        done = subprocess.run([program, 'open'], capture_output=True, text=True, timeout=60, **ways)
        print(f'python, {name}: exit {done.returncode}, {(done.stdout + done.stderr).strip()[:300]!r}')
    except OSError as error:
        print(f'python, {name}: {type(error).__name__}, errno {error.errno}, winerror {error.winerror}, {error.strerror!r}')
node = 'const r = require("child_process").spawnSync(process.argv[1], ["open"], {encoding: "utf8"}); console.log(JSON.stringify([r.status, r.stdout, r.stderr, r.error && [r.error.code, r.error.errno, r.error.message]]))'
print('node:', subprocess.run(['node', '-e', node, program], capture_output=True, text=True).stdout.strip()[:400])
for name, argv in (('cmd', ['cmd', '/d', '/c', program, 'open']), ('Windows PowerShell', ['powershell', '-NoProfile', '-Command', f'& "{program}" open; "exit $LASTEXITCODE"']),
                   ('PowerShell 7', ['pwsh', '-NoProfile', '-Command', f'& "{program}" open; "exit $LASTEXITCODE"']),
                   ('Git Bash', [r'C:\Program Files\Git\bin\bash.exe', '-c', 'p="$(cygpath "$1")"; "$p" open; echo "exit $?"; exec "$p" open', 'x', program])):
    done = subprocess.run(argv, capture_output=True, text=True, timeout=120)
    print(f'{name}: exit {done.returncode}, {json.dumps((done.stdout + done.stderr).strip()[:700])}')
