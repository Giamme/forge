"""ended.py SCRIPTS: a program that keeps writing small files into a folder is ended as `forge run discard` ends a planner,
and the folder is removed at once: how often does the system say that it is not empty?"""
import collections, os, pathlib, subprocess, sys, tempfile, time
sys.path.insert(0, sys.argv[1])
import forge_proc
WRITER = ('import os, sys, subprocess, time\n'
          'if len(sys.argv) > 2:\n'
          '    kids = [subprocess.Popen([sys.executable, __file__, sys.argv[1]]) for _ in range(2)]\n'
          'n = 0\n'
          'while True:\n'
          '    n += 1\n'
          '    try: open(os.path.join(sys.argv[1], "%d-%d.txt" % (os.getpid(), n % 40)), "w").close()\n'
          '    except OSError: pass\n')
tally = collections.Counter(); until = time.monotonic() + float(sys.argv[2])
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp); (tmp / 'writer.py').write_text(WRITER)
    n = 0
    while time.monotonic() < until:
        n += 1; folder = tmp / str(n); folder.mkdir()
        p = subprocess.Popen([sys.executable, str(tmp / 'writer.py'), str(folder), 'with children'], stdin=subprocess.DEVNULL, **forge_proc.popen_group_kwargs())
        its = forge_proc.process_identity(p.pid)
        while len(list(folder.iterdir())) < 100: time.sleep(0.02)      # all three write
        forge_proc.end_group(p.pid, its)
        try: forge_proc.remove_tree(folder); tally['removed'] += 1
        except OSError as error: tally['%s %s %s' % (type(error).__name__, error.errno, getattr(error, 'winerror', ''))] += 1
        p.wait()
print(sys.argv[1], dict(tally), flush=True)
