"""A throwaway probe: which way of telling AppKit gives the Dock the projects of late in their order."""
import pathlib, plistlib, shutil, subprocess, sys, time
out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
app = pathlib.Path.home() / 'Applications' / 'Probe.app'
shutil.rmtree(app, ignore_errors=True); (app / 'Contents/MacOS').mkdir(parents=True)
shutil.copy(sys.argv[1], app / 'Contents/MacOS/Probe')
(app / 'Contents/Info.plist').write_bytes(plistlib.dumps(dict(CFBundleIdentifier='io.github.giamme.probe', CFBundleName='Probe', CFBundleExecutable='Probe', CFBundlePackageType='APPL', CFBundleVersion='1', NSPrincipalClass='NSApplication')))
subprocess.run(['codesign', '-s', '-', '-f', str(app)], capture_output=True)
code = pathlib.Path.home() / 'code'
F = {}
for name in 'ABCDEFGHIJ':
    F[name] = code / name; F[name].mkdir(parents=True, exist_ok=True)


def script(line): return subprocess.run(['osascript', '-e', line], capture_output=True, text=True, timeout=30)


def dock(picture=None):
    tile = '(first UI element of list 1 whose name is "Probe")'
    script(f'tell application "System Events" to tell process "Dock" to perform action "AXShowMenu" of {tile}'); time.sleep(0.8)
    got = script(f'tell application "System Events" to tell process "Dock" to get name of every menu item of menu 1 of {tile}').stdout.strip()
    if picture: subprocess.run(['screencapture', '-x', str(out / (picture + '.png'))])
    script('tell application "System Events" to key code 53'); time.sleep(0.4)
    return ' '.join(one for one in got.split(', ') if len(one) == 1)


class Probe:
    def __enter__(self):
        self.p = subprocess.Popen([str(app / 'Contents/MacOS/Probe')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); time.sleep(1.5); return self
    def __exit__(self, *_): self.p.stdin.close(); self.p.wait(10); time.sleep(0.7)
    def __call__(self, *lines):
        for line in lines:
            self.p.stdin.write(line + '\n'); self.p.stdin.flush(); said = self.p.stdout.readline().strip()
        return said


def note(name): return f'note {F[name]}'
def paced(names, ms, clear=True):
    lines = ['clear', f'wait {ms}'] if clear else []
    for name in reversed(names): lines += [note(name), f'wait {ms}']
    return lines


def told(what, probe, lines, picture=None):
    begun = time.time(); says = probe(*lines); took = time.time() - begun
    first = dock(); time.sleep(1.5)
    print(f'[recents] {what}: the program has "{says}", the Dock "{first}", and later "{dock(picture)}" ({took:.1f} s)', flush=True)


with Probe() as p:
    told('A B C, cleared and noted in one turn', p, ['; '.join(['clear', note('C'), note('B'), note('A')])], 'one-turn')
    for ms in (1, 50, 200, 500):
        told(f'A B C, a turn each, {ms} ms apart', p, paced('ABC', ms))
    told('then C comes to the front', p, [note('C')])
    told('and D is new', p, [note('D')], 'moved')
    told('B is taken out: D C A, 200 ms apart', p, paced('DCA', 200), 'taken-out')
    told('A B C noted newest first in one turn, cleared 500 ms before', p, ['clear', 'wait 500', '; '.join([note('A'), note('B'), note('C')])])
    told('ten, 200 ms apart', p, paced('ABCDEFGHIJ', 200), 'ten')
    told('ten, 50 ms apart', p, paced('ABCDEFGHIJ', 50))
print(f'[recents] once it has ended (the icon is gone, as it is not kept in the Dock): "{dock()}"')
with Probe() as p:
    print(f'[recents] started anew: the program has "{p("wait 10")}", the Dock "{dock()}"')
    told('A comes to the front', p, [note('A')])
    told('and E right after the start', p, [note('E')])
import base64
for path in sorted(out.glob('*.png')):
    small = path.with_name('small.' + path.name); subprocess.run(['sips', '-Z', '1200', str(path), '--out', str(small)], capture_output=True)
    data = base64.b64encode(small.read_bytes()).decode()
    for i in range(0, len(data), 4000): print(f'P:{path.stem}:{data[i:i + 4000]}')
    print(f'P:{path.stem}:end')
