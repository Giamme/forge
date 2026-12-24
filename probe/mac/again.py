"""again.py MINUTES WORKERS TEST...: the tests again and again, some at a time, for that long; what failed is said."""
import collections, concurrent.futures as cf, re, subprocess, sys, time
until, workers, tests = time.monotonic() + 60 * float(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
def one(n):
    if time.monotonic() > until: return None
    began = time.monotonic()
    done = subprocess.run([sys.executable, '-m', 'unittest', tests[n % len(tests)]], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace')
    why = [l.strip()[:300] for l in done.stdout.splitlines() if re.search(r'Error|could not|refused', l)]
    return tests[n % len(tests)], done.returncode, time.monotonic() - began, why[-4:], done.stdout
tally, first = collections.Counter(), {}
with cf.ThreadPoolExecutor(workers) as pool:
    for got in pool.map(one, range(100000)):
        if got is None: break
        name, rc, took, why, out = got
        tally[name.rsplit('.', 1)[-1], 'failed' if rc else 'ok'] += 1
        if rc:
            print('FAILED %s after %.1f s:\n    %s' % (name, took, '\n    '.join(why)), flush=True)
            first.setdefault(name, out)
    pool.shutdown(cancel_futures=True) if sys.version_info >= (3, 9) else None
for (name, how), n in sorted(tally.items()): print('TALLY %-6s %4d  %s' % (how, n, name))
for name, out in first.items(): print('--- the first failure of', name); print(out[-5000:])
sys.exit(any(how == 'failed' for _, how in tally))
