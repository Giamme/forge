"""speed.py FOLDER: how long a folder of its own of these packages takes, by hard links and with 1, 4 and 8 threads"""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

source, where = Path(sys.argv[1]).resolve(), Path(tempfile.mkdtemp(prefix='probe-speed-'))


def tree(folder, at, files, folders):
    os.mkdir(at)
    folders.append(at)
    with os.scandir(folder) as entries:
        for entry in entries:
            if entry.is_symlink():
                continue
            to = os.path.join(at, entry.name)
            if entry.is_dir():
                tree(entry.path, to, files, folders)
            else:
                files.append((entry.path, to))


def link(some):
    for a, b in some:
        os.link(a, b)


def unlink(some):
    for _a, b in some:
        os.unlink(b)


for threads in (1, 4, 8, 1):
    files, folders, at = [], [], str(where / 'node_modules')
    t0 = time.monotonic()
    tree(str(source), at, files, folders)
    t1 = time.monotonic()
    parts = [files[i:i + 64] for i in range(0, len(files), 64)]
    with ThreadPoolExecutor(threads) as pool:
        list(pool.map(link, parts))
        t2 = time.monotonic()
        list(pool.map(unlink, parts))
    for folder in reversed(folders):
        os.rmdir(folder)
    t3 = time.monotonic()
    print(f'{threads} threads: {len(folders)} folders {t1 - t0:.1f} s, {len(files)} links {t2 - t1:.1f} s, gone again {t3 - t2:.1f} s', flush=True)
at = where / 'node_modules'
if sys.platform == 'darwin':
    t0 = time.monotonic()
    subprocess.run(['cp', '-Rc', str(source), str(at)], check=True)
    print(f'cp -Rc (clones): {time.monotonic() - t0:.1f} s')
t0 = time.monotonic()
shutil.rmtree(where)
print(f'rmtree: {time.monotonic() - t0:.1f} s')
