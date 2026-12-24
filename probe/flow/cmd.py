"""What arrives in a batch file, by the way it is started, from a folder with a space and letters in its name."""
import json, os, subprocess, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import forge_proc
L = Path(tempfile.mkdtemp(prefix='José 日本 ')).resolve()
(L / 'show.py').write_text('import json, sys\nprint(json.dumps(sys.argv[1:]))\n', encoding='utf-8')
(L / 'tool.cmd').write_bytes(f'@"{sys.executable}" -X utf8 "%~dp0show.py" %*\r\n'.encode())
tool = str(L / 'tool.cmd')
ARGS = {
    'plain': ['-p', '--model', 'sonnet'], 'a space': ['--say', 'a b'], 'two with spaces': ['a b', 'c d'], 'json': ['--settings', '{"hooks": {"Stop": []}}'],
    'json with a space in a value': ['--settings', '{"name": "Ada Byron", "n": 1}'], 'json with & in a value': ['{"name": "a & b"}'],
    'codex -c': ['exec', '-c', 'model_reasoning_effort="high"', '-'], 'Bash(git *)': ['--allowedTools', 'Bash(git *)', 'Read'], 'percent': ['100%', '%OS%'],
    'and': ['a&b', 'a & b'], 'pipe': ['a|b'], 'angle': ['<b>'], 'caret': ['a^b', 'a ^ b'], 'bang': ['hi!'], 'empty': ['', 'x'], 'letters': ['“é” – 日本'],
    'path of its own': [str(L), 'x'], 'backslash end': ['C:\\a b\\', 'x'], 'line break': ['a\nb', 'c'], 'equals': ['--a=b c'], 'comma': ['a,b;c'],
}
for name, args in ARGS.items():
    said = []
    for way, line in (('cmd /c', ['cmd.exe', '/c', tool, *args]), ('itself', [tool, *args]), ('forge', forge_proc.resolve_win_command([tool, *args])[1])):
        done = subprocess.run(line, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=20)
        try:
            got = json.loads(done.stdout)
            said.append(f'{way}: ok' if got == args else f'{way}: DIFFERS {got!r}')
        except ValueError:
            said.append(f'{way}: FAILED {done.returncode} {(done.stdout + done.stderr).strip()[:110]!r}')
    print(f'{name:30} {args!r:70} ' + ' | '.join(said), flush=True)
