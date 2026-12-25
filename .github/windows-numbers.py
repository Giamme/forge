"""How long the number of a program that has ended stays its own on Windows after the one that started it has let go of it."""
import collections
import gc
import subprocess
import sys
import time
import unittest

sys.path[:0] = ['tests', 'scripts']
import forge_proc  # noqa: E402
import test_proc  # noqa: E402

NAME = 'test_it_is_the_launchers_only_while_the_number_is'
HOLDER = '''
import ctypes, sys, time
k = ctypes.WinDLL('kernel32', use_last_error=True)
k.OpenProcess.restype = ctypes.c_void_p
handle = k.OpenProcess(0x1000, False, int(sys.argv[1]))
print('holds' if handle else 'nothing to hold', flush=True)
time.sleep(1.5)
'''
new = test_proc.EndedNumberTests.forget


def old(self):
    number, self.launcher = self.launcher.pid, None
    gc.collect()
    return number


def held(way):
    def forget(self):
        holder = subprocess.Popen([sys.executable, '-c', HOLDER, str(self.launcher.pid)], stdout=subprocess.PIPE, text=True)
        self.addCleanup(holder.wait)
        said = holder.stdout.readline().strip()
        assert said == 'holds', said
        return way(self)
    return forget


def run(way, times):
    test_proc.EndedNumberTests.forget = way
    bad = 0
    for _ in range(times):
        done = unittest.TestResult()
        test_proc.EndedNumberTests(NAME).run(done)
        for _test, text in done.failures + done.errors:
            bad += 1
            if bad <= 2:
                print(text)
    return bad


def how_long(times):
    waits = []
    for _ in range(times):
        launcher = subprocess.Popen([sys.executable, '-c', 'pass'])
        launcher.wait()
        number, launched = launcher.pid, forge_proc._win_times(launcher.pid)[0]
        launcher = None
        gc.collect()
        began = time.perf_counter()
        while forge_proc._win_times(number)[0] == launched and time.perf_counter() - began < 20:
            time.sleep(0.001)
        waits.append((time.perf_counter() - began) * 1000)
    waits.sort()
    print(f'{times} programs: the number was free after (ms) median {waits[len(waits) // 2]:.1f}, 95 of 100 {waits[int(len(waits) * .95)]:.1f}, '
          f'99 of 100 {waits[int(len(waits) * .99)]:.1f}, the longest {waits[-1]:.1f}')
    print('how many took longer than 1, 5, 20, 100, 1000 ms:', [sum(w > n for w in waits) for n in (1, 5, 20, 100, 1000)])


how_long(400)
print('somebody holds it for a second and a half, the old way:', run(held(old), 5), 'of 5 failed')
print('somebody holds it for a second and a half, the new way:', run(held(new), 5), 'of 5 failed')
print('nobody on purpose, the old way:', run(old, 200), 'of 200 failed')
print('nobody on purpose, the new way:', run(new, 200), 'of 200 failed')
