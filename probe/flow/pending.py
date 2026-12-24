"""pending.py I/N: the tests that Windows leaves out, run all the same, to see which pass by now (a slice of them).
Left out: what cannot be imported there (fcntl) and the lane that floods its log."""
import os
import subprocess
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
part, parts = (int(x) for x in sys.argv[1].split('/'))
names, section = [], ''
for line in open(os.path.join(ROOT, 'tests', 'windows-pending.txt'), encoding='utf-8'):
    line = line.strip()
    if line.startswith('#'):
        section = line
    elif line and 'imports fcntl' not in section and 'floods its log' not in section:
        names.append(line)
extra = [n for n in ('forge:test_registry', 'forge:test_side_triage', 'forge:test_storage', 'forge:test_runs_rm') if n in names]
ours = sorted(names)[part - 1::parts]
print(len(names), 'left out and importable;', len(ours), 'here:', *ours, flush=True)
patterns = [n if '.' in n else n + '.' for n in ours]


def alarm():
    time.sleep(12 * 60)
    print('ALARM: still running after 12 minutes', flush=True)
    os._exit(9)


threading.Thread(target=alarm, daemon=True).start()
sys.exit(subprocess.run([sys.executable, os.path.join(ROOT, 'tests', 'run_tests.py'), '-j', '4', '--run-pending', '--slowest', '0', *patterns]).returncode)
