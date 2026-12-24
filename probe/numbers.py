"""What Windows does with the numbers of processes, and what forge's guard makes of them.

  numbers.py chain W     the process with the number W and what comes from it, out of forge's own table
  numbers.py again       how many processes begin until a number is given out again
  numbers.py stranger [GUARD]   a program whose launcher has ended, and `reap` for a harness that had the launcher's number
"""
import os, subprocess, sys, tempfile, time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc

NOW = lambda: (time.time() + 11644473600) * 1e7
def row(table, pid):
    if pid not in table: return f'{pid} not there'
    ppid, start, exe = table[pid]
    age = (NOW() - int(start)) / 1e7 if start else -1
    return f'{pid} {exe} from {ppid} ({table[ppid][2] if ppid in table else "ended"}), {age:.2f} s old'

def chain(w):
    table = forge_proc.win_ps_table()
    print('   ', row(table, w))
    def below(pid, deep):
        for other, (ppid, _start, _exe) in sorted(table.items()):
            if ppid == pid and other != pid:
                print('    ' + '  ' * deep, row(table, other)); below(other, deep + 1)
    below(w, 1)

def again():
    first = subprocess.Popen([sys.executable, '-c', 'pass'], creationflags=0x08000000); first.wait()
    number = first.pid; del first
    began, seen = time.time(), []
    count = 0
    while time.time() - began < 50:
        batch = [subprocess.Popen(['cmd', '/c', 'exit'], creationflags=0x08000000) for _ in range(8)]
        for one in batch:
            count += 1; seen.append(one.pid)
            if one.pid == number:
                print(f'the number {number} came back after {count} processes, {time.time() - began:.1f} s; {len(set(seen))} different numbers')
                return
        for one in batch: one.wait()
        del batch, one
    print(f'the number {number} did not come back in {count} processes; {len(set(seen))} different numbers among them')

def stranger(guard):
    with tempfile.TemporaryDirectory() as tmp:
        said = Path(tmp) / 'app.pid'
        app = 'import os, sys, time; open(sys.argv[1], "w").write(str(os.getpid())); time.sleep(60)'
        launcher = ('import subprocess, sys; subprocess.Popen([sys.executable, "-c", %r, sys.argv[1]], stdin=subprocess.DEVNULL, '
                    'stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=0x208)' % app)
        begun = subprocess.Popen([sys.executable, '-c', launcher, str(said)]); begun.wait()
        while not said.exists() or not said.read_text(): time.sleep(0.05)
        pid = int(said.read_text())
        print('the program:', row(forge_proc.win_ps_table(), pid), '; its launcher had the number', begun.pid)
        orphans = Path(tmp) / 'orphans'
        done = subprocess.run([sys.executable, str(guard), 'reap', str(begun.pid), str(orphans)], capture_output=True, text=True)
        print('reap said', done.stdout.strip(), done.stderr.strip(), '; it wrote', orphans.read_text().strip() if orphans.exists() else 'nothing')
        time.sleep(0.5)
        print('the program is', 'STILL THERE' if forge_proc.pid_alive(pid) else 'GONE: forge ended it')
        subprocess.run(['taskkill', '/F', '/PID', str(pid)], capture_output=True)

what = sys.argv[1]
if what == 'chain': chain(int(sys.argv[2]))
elif what == 'again': again()
else: stranger(Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'scripts' / 'forge-guard.py')
