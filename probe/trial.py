"""trial.py KIND PROGRAM ROOT OUT: what a hand meets in Forge's own window, on a Mac, on Windows and on Linux.
Real presses of a real pointer; the page (page.js) tells where things are and what it heard; the system tells which windows there are."""
import contextlib, json, os, pathlib, shutil, subprocess, sys, time, urllib.request

kind, program, root, out = sys.argv[1], sys.argv[2], pathlib.Path(sys.argv[3]), pathlib.Path(sys.argv[4])
here = pathlib.Path(__file__).parent
mac, win = sys.platform == 'darwin', sys.platform == 'win32'
out.mkdir(parents=True, exist_ok=True)


def say(*words):
    print(f'[{kind}]', *words, flush=True)


# ---- the pointer, the keys, the windows
class Mac:
    def __init__(self):
        self.p = subprocess.Popen([os.environ['HAND']], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def tell(self, line):
        self.p.stdin.write(line + '\n')
        self.p.stdin.flush()
        got = []
        while True:
            answer = self.p.stdout.readline().rstrip('\n')
            if answer == 'ok' or not answer and self.p.poll() is not None:
                return got
            got.append(answer)

    def move(self, x, y): self.tell(f'move {x} {y}')
    def down(self, button=1, held=''): self.tell(f'down {button} {held}')
    def up(self, button=1, held=''): self.tell(f'up {button} {held}')
    def cursor(self): return ' '.join(self.tell('cursor'))
    def escape(self): self.tell('key 53')
    def windows(self):
        found = set()
        for line in self.tell('windows'):
            owner, layer, x, y, w, h = line.rsplit(' ', 5)
            if owner.startswith('Forge') or int(layer) == 101: found.add((owner, int(layer), int(x), int(y), int(w), int(h)))
        return found


class Windows:
    def __init__(self):
        import ctypes, ctypes.wintypes as t
        self.c, self.t, self.u = ctypes, t, ctypes.windll.user32
        self.u.SetProcessDPIAware()
        self.w, self.h = self.u.GetSystemMetrics(0), self.u.GetSystemMetrics(1)
        self.looks = {self.u.LoadCursorW(None, n): name for n, name in ((32512, 'arrow'), (32513, 'text'), (32649, 'hand'), (32516, 'up'), (32514, 'wait'), (32650, 'starting'))}

    def move(self, x, y):
        self.u.SetCursorPos(int(x), int(y))
        self.u.mouse_event(0x8001, int(x * 65535 / (self.w - 1)), int(y * 65535 / (self.h - 1)), 0, 0)
        time.sleep(0.02)

    def down(self, button=1, held=''):
        if held: self.u.keybd_event(0x11, 0x1D, 0, 0)
        self.u.mouse_event({1: 2, 2: 0x20, 3: 8}[button], 0, 0, 0, 0)

    def up(self, button=1, held=''):
        self.u.mouse_event({1: 4, 2: 0x40, 3: 0x10}[button], 0, 0, 0, 0)
        if held:
            time.sleep(0.05)
            self.u.keybd_event(0x11, 0x1D, 2, 0)

    def cursor(self):
        c, t = self.c, self.t

        class Info(c.Structure): _fields_ = [('size', t.DWORD), ('flags', t.DWORD), ('cursor', t.HANDLE), ('at', t.POINT)]
        info = Info(c.sizeof(Info))
        self.u.GetCursorInfo(c.byref(info))
        return self.looks.get(info.cursor, f'other {info.cursor}')

    def escape(self):
        self.u.keybd_event(0x1B, 1, 0, 0)
        self.u.keybd_event(0x1B, 1, 2, 0)

    def windows(self):
        c, t, found = self.c, self.t, set()

        def each(h, _):
            if not self.u.IsWindowVisible(h): return True
            name, r, pid = c.create_unicode_buffer(200), t.RECT(), t.DWORD()
            self.u.GetClassNameW(h, name, 200)
            self.u.GetWindowRect(h, c.byref(r))
            self.u.GetWindowThreadProcessId(h, c.byref(pid))
            if r.right - r.left > 20 and r.bottom - r.top > 20 and self.program(pid.value) in ('forge-dash-window.exe', 'msedgewebview2.exe'):
                found.add((name.value, 0, r.left, r.top, r.right - r.left, r.bottom - r.top))
            return True
        self.u.EnumWindows(c.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)(each), 0)
        return found

    def program(self, pid):
        k = self.c.windll.kernel32
        h = k.OpenProcess(0x1000, False, pid)
        name, n = self.c.create_unicode_buffer(500), self.t.DWORD(500)
        k.QueryFullProcessImageNameW(h, 0, name, self.c.byref(n))
        k.CloseHandle(h)
        return name.value.rsplit('\\', 1)[-1].lower()


class Linux:
    def do(self, *words): return subprocess.run(['xdotool', *map(str, words)], capture_output=True, text=True).stdout
    def move(self, x, y): self.do('mousemove', int(x), int(y)); time.sleep(0.03)
    def down(self, button=1, held=''): self.do(*(['keydown', 'ctrl'] if held else []), 'mousedown', button)
    def up(self, button=1, held=''): self.do('mouseup', button, *(['keyup', 'ctrl'] if held else []))
    def cursor(self): return '-'
    def escape(self): self.do('key', 'Escape')
    def windows(self):
        found = set()
        ours = self.do('search', '--onlyvisible', '--name', '^Forge').split()
        for one in self.do('search', '--onlyvisible', '--name', '').split():
            at = dict(line.split('=') for line in self.do('getwindowgeometry', '--shell', one).split() if '=' in line)
            if 'X' in at and int(at['WIDTH']) > 20 and int(at['HEIGHT']) > 20: found.add(('Forge' if one in ours else 'other', 0, int(at['X']), int(at['Y']), int(at['WIDTH']), int(at['HEIGHT'])))
        return found


hand = Mac() if mac else Windows() if win else Linux()


def picture(name, box=None):
    from PIL import ImageGrab
    image = ImageGrab.grab(**({} if mac or win else {'xdisplay': ''})).convert('RGB')
    if box:
        x, y, w, h = box
        image = image.crop((max(0, x), max(0, y), min(image.width, x + w), min(image.height, y + h)))
    image.save(out / f'{kind}-{name}.png')
    if os.environ.get('PRINT'):
        import base64
        data = base64.b64encode((out / f'{kind}-{name}.png').read_bytes()).decode()
        for i in range(0, len(data), 4000): print(f'P:{kind}-{name}:{data[i:i + 4000]}')
        print(f'P:{kind}-{name}:end', flush=True)


# ---- the app
places = {n: str(out / kind / n.lower()) for n in ('STATE', 'CONFIG', 'DATA', 'CACHE')}
env = {**os.environ, **{f'XDG_{n}_HOME': p for n, p in places.items()}, 'FORGE_DASH_FORGE': str(root), 'FORGE_DASH_CHROME': str(out / 'no-chrome'), 'FORGE_DASH_BROWSER': ''}
state, config = (pathlib.Path(places[n]) / 'forge' / 'dash' for n in ('STATE', 'CONFIG'))
for folder in (state, config): folder.mkdir(parents=True, exist_ok=True)
(config / 'prefs.json').write_text('{"setup.done":true}')
# Runs that were made up, so that there is something to look at. Nothing runs.
made = subprocess.run([sys.executable, '-I', str(root / 'ui' / 'tools' / 'demo_runs.py'), str(out / kind / 'runs'), '--runs', '4'], capture_output=True, text=True)
runs = pathlib.Path(places['CONFIG']) / 'forge' / 'runs'
runs.mkdir(parents=True, exist_ok=True)
(runs / 'lab.txt').write_text(made.stdout)
env['FORGE_RUN_REGISTRY'] = 'on'
wide, high = 1000, 680
(state / 'window-size.json').write_text(json.dumps({'width': wide, 'height': high}))


def api(method, path, body=None):
    server = json.loads((state / 'server.json').read_text())
    asked = urllib.request.Request(f"http://127.0.0.1:{server['port']}{path}", method=method, data=None if body is None else json.dumps(body).encode(),
                                   headers={'X-Forge-Dash-Token': server['token'], 'Content-Type': 'application/json'})
    with urllib.request.urlopen(asked, timeout=20) as answer: return json.loads(answer.read() or b'null')


asks = int(time.time() * 1000) % 100000000


def ask(**what):
    """asks the page, and gives its answer"""
    global asks
    asks += 1
    api('PUT', '/app/prefs/probe.ask', {'id': asks, **what})
    for _ in range(120):
        said = api('GET', '/app/prefs').get('probe.said')
        if said and said['id'] == asks: return said
        time.sleep(0.1)
    raise SystemExit(f'the page does not answer: {what}')


def heard(answer, only=None):
    lines = [line for line in answer['lines'] if not only or any(word in line for word in only)]
    return '; '.join(lines) or 'nothing'


subprocess.run([program, 'open'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
for _ in range(120):
    ours = [w for w in hand.windows() if w[4] > 500 and w[5] > 400 and w[0] != 'other']
    if ours: break
    time.sleep(0.25)
if not ours: raise SystemExit('no window came')
time.sleep(3)
window = max((w for w in hand.windows() if w[4] > 500 and w[5] > 400 and w[0] != 'other'), key=lambda w: w[4] * w[5])[2:]
say('the window is at', window)
api('POST', '/app/projects/open', {'path': str(root)})
for one in api('GET', '/app/extensions')['extensions']:
    if one['key'] in ('built-in:svg', 'built-in:design', 'built-in:github', 'built-in:ci', 'built-in:architecture') and one['state'] != 'on':
        api('POST', '/app/extensions/allow', {'key': one['key'], 'digest': one['digest'], 'project': ''})
hand.move(window[0] + window[2] - 200, window[1] + 14)
time.sleep(0.3)
first = ask()
say('the page:', {k: first[k] for k in ('hash', 'webview', 'webkit', 'desktop', 'own', 'wide', 'high', 'focus')})


main = None # how a place in the app's own page lies on the screen


def lay(frame):
    """how a place on the page (in the page's own numbers) lies on the screen, by moving the pointer to two places"""
    seen = []
    x, y, w, h = window
    if frame:
        left, top, wide, high = ask(frame=True)['box']
        (x, y), (r, b) = main(left, top), main(left + wide, top + high)
        w, h = r - x, b - y
    for fx, fy in ((0.3, 0.3), (0.7, 0.7)):
        at = (int(x + w * fx), int(y + h * fy))
        hand.move(at[0] - 3, at[1]); hand.move(*at); time.sleep(0.35)
        answer = ask(frame=frame)
        found = (answer['frame'] or {}).get('pointer') if frame else answer['pointer']
        if not found: raise LookupError(f'the pointer is not seen in the {"frame" if frame else "page"}: {answer}')
        seen.append((at, found))
    (a, pa), (b, pb) = seen
    sx, sy = (b[0] - a[0]) / (pb['x'] - pa['x']), (b[1] - a[1]) / (pb['y'] - pa['y'])
    return lambda px, py: (round(a[0] + (px - pa['x']) * sx), round(a[1] + (py - pa['y']) * sy)), (round(sx, 3), round(sy, 3))


class Doc:
    """a page of the app, or the page of an extension in it"""

    def __init__(self, name, address, frame, parts, wait=1500):
        self.name, self.frame, self.address, self.parts = name, frame, address, parts
        global main
        self.open(wait)
        # A press on the ground of the last bar: WebKit on a Mac hears no end of a press that opened a menu, and gives a frame
        # no pointer until the next one.
        x, y, w, h = window
        hand.move(x + w // 2, y + h - 10); hand.down(); time.sleep(0.05); hand.up(); time.sleep(0.2)
        scale = 'as before'
        for _ in range(20):
            if not frame and main: self.on = main; break # the window stands where it stood; over an extension the page hears no pointer
            try: self.on, scale = lay(frame); break
            except (LookupError, ZeroDivisionError, TypeError):
                if _ == 19: raise
                time.sleep(1)
        if not frame: main = self.on
        answer = self.ask()
        about = answer['frame'] if frame else answer
        say(f'== {name}: scale {scale}, webview {about["webview"]}, webkit {about["webkit"]}, data-desktop {about["desktop"]!r}, ground {about["ground"]}')

    def open(self, wait=900):
        ask(hash=self.address, wait=wait, frame=self.frame)
        was = None
        for _ in range(30): # until all is there and stands still
            now = self.places()
            if now and now == was and (all(now.values()) or _ > 12): break
            was = now
            time.sleep(0.4)

    def ask(self, **what): return ask(frame=self.frame, where=self.parts, **what)

    def places(self):
        answer = self.ask()
        return (answer['frame'] or {}).get('where', {}) if self.frame else answer['where']

    def of(self, name):
        place = self.places().get(name)
        if not place: say(f'{self.name}: no {name} here'); return None
        return place, self.on(place['x'], place['y'])

    def press(self, name):
        found = self.of(name)
        if not found: return
        hand.move(*found[1]); time.sleep(0.25); hand.down(); time.sleep(0.06); hand.up(); time.sleep(0.9)
        return found[1]

    def opens(self, name, box, shot):
        """a press on a key, and how far from it what it opens stands"""
        at = self.press(name)
        if not at: return
        place = self.places().get(box)
        picture(f'{self.name}-{shot}', window)
        if place:
            x, y = self.on(place['x'] - min(place['w'] / 2, 30), place['y'] - place['h'] / 2)
            say(f'{self.name}: {name} pressed at {at}, what it opens begins at {(x, y)}: {x - at[0]} across, {y - at[1]} down')
        else: say(f'{self.name}: {name} pressed at {at}: {box} is not to be seen')
        hand.escape(); time.sleep(0.4)

    def marked(self, answer): return (answer['frame'] or {}).get('marked', '') if self.frame else answer['marked']

    def right(self, name, at=None, show=False, what=''):
        """a right click: what the page hears, whether the system's menu opens, and what is marked after it"""
        if at is None:
            found = self.of(name)
            if not found: return
            place, at = found
            what = f'{place["what"]} "{place["text"][:24]}"'
        hand.move(at[0] - 2, at[1]); hand.move(*at); time.sleep(0.35)
        look = hand.cursor()
        before = hand.windows()
        hand.down(3); time.sleep(0.06); hand.up(3)
        menus = []
        for _ in range(12): # the first one of a program takes its time
            time.sleep(0.2)
            menus = [w for w in hand.windows() - before if w[2:] != window]
            if menus: time.sleep(0.4); break
        menus = [w for w in hand.windows() - before if w[2:] != window]
        if menus and show:
            x, y, w, h = max(menus, key=lambda m: m[4] * m[5])[2:]
            left, top = min(x, at[0]) - 60, min(y, at[1]) - 40
            picture(f'{self.name}-{name}', (left, top, max(x + w, at[0]) - left + 60, max(y + h, at[1]) - top + 30))
        elif show == 'always': picture(f'{self.name}-{name}', window)
        hand.escape(); time.sleep(0.35)
        if menus and hand.windows() - before: hand.escape(); time.sleep(0.3)
        answer = self.ask()
        say(f'{self.name}: right click on {name} {what}: pointer {look}; {"THE SYSTEM MENU " + str(sorted(m[4:] for m in menus)) if menus else "no menu of the system"}; marked {self.marked(answer)!r}; heard: {heard(answer, ("mousedown", "selectstart", "contextmenu"))}')
        return at

    def pull(self, start, end, button=1, held='', shot=''):
        hand.move(*start); time.sleep(0.3); hand.down(button, held); time.sleep(0.12)
        steps = max(2, int(max(abs(end[0] - start[0]), abs(end[1] - start[1])) / 8))
        for i in range(1, steps + 1):
            hand.move(start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps); time.sleep(0.025)
        time.sleep(0.25)
        if shot: picture(f'{self.name}-{shot}', window)
        hand.up(button, held); time.sleep(0.5)

    def mark(self, name, show=False):
        """marks words of a sentence, and right clicks on them and beside them"""
        found = self.of(name)
        if not found: return
        place, at = found
        self.ask(unmark=True)
        self.pull((at[0] - 24, at[1]), (at[0] + 90, at[1]))
        answer = self.ask()
        say(f'{self.name}: a pull over the words of {name} marks {self.marked(answer)!r}; heard: {heard(answer, ("selectstart", "dragstart"))}')
        self.right(name + '-marked', (at[0] + 20, at[1]), show, 'on the marked words')
        self.ask(unmark=True)

    def beside(self, name):
        """a press beside a title, by a hand that is not quite still"""
        found = self.of(name)
        if not found: return
        place, at = found
        self.ask(unmark=True)
        x = self.on(place['x'] + place['w'] + 40, place['y'])[0]
        self.pull((x, at[1]), (x + 6, at[1] + 3))
        say(f'{self.name}: a press beside {name} that moves 6 px marks {self.marked(self.ask())!r}')
        self.ask(unmark=True)

    def row(self, name):
        """a row that leads somewhere: a shaky press, a long pull, a middle click, a click with a key held"""
        for how in ('a shaky press', 'a long pull', 'a middle click', 'a click with ' + ('Cmd' if mac else 'Ctrl')):
            self.open()
            found = self.of(name)
            if not found: return
            place, at = found
            was, before = ask()['hash'], hand.windows()
            if how == 'a shaky press': self.pull(at, (at[0] + 5, at[1] + 2))
            elif how == 'a long pull': self.pull(at, (at[0] + 110, at[1] + 60))
            else:
                button, held = (2, '') if 'middle' in how else (1, 'cmd' if mac else 'ctrl')
                hand.move(*at); time.sleep(0.3); hand.down(button, held); time.sleep(0.06); hand.up(button, held); time.sleep(0.4)
            time.sleep(1.2)
            new = [w for w in hand.windows() - before]
            if new: picture(f'{self.name}-{name}-{how.split()[1]}')
            answer = self.ask()
            went = answer['hash']
            say(f'{self.name}: {how} on {name} "{place["text"][:24]}": {"went to " + went if went != was else "stays"}; marked {self.marked(answer)!r}; new windows {[w for w in new]}; heard: {heard(answer, ("dragstart", "click", "selectstart"))}')
            if new: hand.escape(); time.sleep(0.3)


def tried(what, *args, **named):
    try: return what(*args, **named)
    except (LookupError, urllib.error.URLError, OSError, KeyError, TypeError, ZeroDivisionError) as error: say('TROUBLE', what, args, repr(error)[:400])


exec(pathlib.Path(os.environ.get('STEPS') or here / 'steps.py').read_text())
picture('last', window)
with contextlib.suppress(OSError):
    for line in (state / 'window.log').read_text(errors='replace').splitlines()[-80:]:
        if 'token=' not in line: say('log:', line[:200])
subprocess.run([program, 'stop'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
