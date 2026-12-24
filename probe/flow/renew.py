"""How often does a reader on this system meet a file that is just being renewed? renew.py ROOT"""
import os, subprocess, sys, tempfile, threading, time
from pathlib import Path
sys.path.insert(0, sys.argv[1] + '/scripts')
if len(sys.argv) > 2:                       # the writer: renew.py ROOT FILE PAUSE
    import forge_posix
    target, pause, n, worst = sys.argv[2], float(sys.argv[3]), 0, 0.0
    late = time.monotonic() + 8
    while time.monotonic() < late:
        with open(target + '.tmp', 'w') as out: out.write('x' * 2000)
        began = time.monotonic(); forge_posix.replace(target + '.tmp', target); worst = max(worst, time.monotonic() - began)
        n += 1; time.sleep(pause)
    raise SystemExit(print(f'    renewed {n} times, the longest took {worst * 1000:.0f} ms'))
for pause in (0.0, 0.02, 0.2):
    target = Path(tempfile.mkdtemp()) / 'state.json'
    target.write_text('x' * 2000)
    writer = subprocess.Popen([sys.executable, __file__, sys.argv[1], str(target), str(pause)])
    reads, bad, runs, worst = 0, {}, 0, 0.0
    while writer.poll() is None:
        began, failed = time.monotonic(), False
        while True:
            try:
                with open(target) as f: whole = len(f.read()) == 2000
                if not whole: bad['cut'] = bad.get('cut', 0) + 1
                break
            except OSError as error:
                key = f'{type(error).__name__} {getattr(error, "winerror", None)} {error.errno}'
                bad[key] = bad.get(key, 0) + 1; failed = True
        reads += 1
        if failed: runs += 1; worst = max(worst, time.monotonic() - began)
        time.sleep(0.001)
    print(f'renewed every {pause} s: {reads} reads, {runs} did not get it at once ({100 * runs / max(reads, 1):.2f} %), the longest wait {worst * 1000:.1f} ms; {bad}', flush=True)
