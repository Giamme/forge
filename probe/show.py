"""show.py PROGRAM WINDOW ROOT OUT: two fingers that pinch, the menu key, and what a folder shows that opens for the first time, on a
Mac or on Windows, on the real places of a machine that nobody lives on."""
import base64, json, os, pathlib, re, shutil, signal, subprocess, sys, tempfile, time, traceback, urllib.request

program, window, root, out = sys.argv[1], *(pathlib.Path(a) for a in sys.argv[2:5])
mac = sys.platform == 'darwin'
home = pathlib.Path.home()
state, config = home / '.local/state/forge/dash', home / '.config/forge/dash'
traced = home / 'forge-trace.log'
out.mkdir(parents=True, exist_ok=True)
env = {**{k: v for k, v in os.environ.items() if k != 'CI'}, 'FORGE_DASH_FORGE': str(root), 'FORGE_DASH_CHROME': str(out / 'no-chrome'), 'FORGE_DASH_BROWSER': '', 'FORGE_UPDATE_CHECK': 'off'}


def say(*words): print('[icon]', *words, flush=True)


def run(*argv, wait=60, quiet=False, **more):
    begun = time.time()
    done = subprocess.run([str(a) for a in argv], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=wait, **{'env': env, **more})
    words = (done.stdout + done.stderr).strip()
    if not quiet: say('$', ' '.join(str(a) for a in argv)[:150], f'-> {done.returncode}, {int((time.time() - begun) * 1000)} ms', *(['\n' + words[:1800]] if words else []))
    return done


if mac:
    hand = subprocess.Popen([os.environ['HAND']], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def tell(line):
        hand.stdin.write(line + '\n'); hand.stdin.flush()
        got = []
        while (answer := hand.stdout.readline().rstrip('\n')) != 'ok':
            if not answer and hand.poll() is not None: break
            got.append(answer)
        return got

    def windows():
        found = []
        for line in tell('windows'):
            owner, layer, x, y, w, h = line.rsplit(' ', 5)
            if owner.startswith('Forge') and int(layer) == 0 and int(w) > 500: found.append((int(x), int(y), int(w), int(h)))
        return found

    KNOWN = {'Dock', 'Window Server', 'SystemUIServer', 'Control Center', 'Control Centre', 'Spotlight', 'Finder', 'Notification Center', 'Notification Centre', 'WindowManager', 'TextInputMenuAgent', 'Wallpaper'}

    def on_screen():
        """every window that is Forge's, and any box that somebody else shows, the small ones too"""
        return [line for line in tell('windows') if line.rsplit(' ', 5)[0] not in KNOWN]

    def drag(at, by, steps=12):
        """a hand on the button takes what is there along"""
        tell(f'move {at[0]} {at[1]}'); time.sleep(0.15); tell('down 1'); time.sleep(0.1)
        for i in range(1, steps + 1): tell(f'move {at[0] + by[0] * i / steps} {at[1] + by[1] * i / steps}')
        time.sleep(0.15); tell('up 1'); time.sleep(0.9)

    def front():
        return run('osascript', '-e', 'tell application "System Events" to get name of first process whose frontmost is true', quiet=True).stdout.strip()

    def end_page():
        """ends the process that draws the page"""
        return run('pkill', '-KILL', '-f', 'com.apple.WebKit.WebContent', quiet=True).returncode

    def key(code, held=''): tell(f'key {code} {held}'.strip())
    ENTER = 36

    def full():
        """whether the system says that the window is in full screen"""
        return run('osascript', '-e', 'tell application "System Events" to tell process "Forge" to get value of attribute "AXFullScreen" of window 1', quiet=True).stdout.strip()

    def moved(x, y, w, h):
        run('osascript', '-e', f'tell application "System Events" to tell process "Forge" to set position of window 1 to {{{x}, {y}}}', '-e', f'tell application "System Events" to tell process "Forge" to set size of window 1 to {{{w}, {h}}}', quiet=True)
else:
    import ctypes, ctypes.wintypes as t
    u, k = ctypes.windll.user32, ctypes.windll.kernel32
    u.SetProcessDPIAware()

    def program_of(pid):
        h = k.OpenProcess(0x1000, False, pid)
        name, n = ctypes.create_unicode_buffer(500), t.DWORD(500)
        k.QueryFullProcessImageNameW(h, 0, name, ctypes.byref(n)); k.CloseHandle(h)
        return name.value.rsplit('\\', 1)[-1].lower()

    def windows():
        found = []

        def each(h, _):
            r, pid = t.RECT(), t.DWORD()
            if u.IsWindowVisible(h):
                u.GetWindowRect(h, ctypes.byref(r)); u.GetWindowThreadProcessId(h, ctypes.byref(pid))
                if r.right - r.left > 500 and r.bottom - r.top > 300 and program_of(pid.value) == 'forge-dash-window.exe':
                    found.append((r.left, r.top, r.right - r.left, r.bottom - r.top))
            return True
        u.EnumWindows(ctypes.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)(each), 0)
        return found

    def front():
        pid = t.DWORD()
        u.GetWindowThreadProcessId(u.GetForegroundWindow(), ctypes.byref(pid))
        return program_of(pid.value)

    def key(code): u.keybd_event(code, 0, 0, 0); u.keybd_event(code, 0, 2, 0); time.sleep(0.05)
    ENTER = 0x0D

    def end_page():
        """ends the processes that draw the window's page"""
        return run('powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='msedgewebview2.exe'\" | Where-Object { $_.CommandLine -match 'type=renderer' -and $_.CommandLine -match 'forge' } | ForEach-Object { Stop-Process -Force -Id $_.ProcessId; $_.ProcessId }", quiet=True).stdout.split()

    def by_start():
        """opens it as a person does: the Start menu, its name, Enter"""
        key(0x5B); time.sleep(2)
        for letter in 'FORGE': key(ord(letter)); time.sleep(0.1)
        for _ in range(5):  # the first search of a new machine takes its time
            time.sleep(2.5); key(ENTER); time.sleep(1.5)
            if windows() or front() != 'searchhost.exe': return
            say('the Start menu takes another Enter')

    def moved(x, y, w, h):
        for one in handles(lambda name, program: program == 'forge-dash-window.exe'): u.SetWindowPos(one, 0, x, y, w, h, 0x14)

    def handles(wanted):
        found = []

        def each(h, _):
            name = ctypes.create_unicode_buffer(200)
            u.GetClassNameW(h, name, 200)
            pid = t.DWORD()
            u.GetWindowThreadProcessId(h, ctypes.byref(pid))
            if u.IsWindowVisible(h) and wanted(name.value, program_of(pid.value)): found.append(h)
            return True
        u.EnumWindows(ctypes.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)(each), 0)
        return found

    def click_title(h):
        r = t.RECT(); u.GetWindowRect(h, ctypes.byref(r))
        u.SetCursorPos(r.left + 140, r.top + 14); time.sleep(0.1)
        u.mouse_event(2, 0, 0, 0, 0); u.mouse_event(4, 0, 0, 0, 0); time.sleep(0.4)

    def close():
        """what the window's own close button does"""
        def each(h, _):
            pid = t.DWORD()
            u.GetWindowThreadProcessId(h, ctypes.byref(pid))
            if u.IsWindowVisible(h) and program_of(pid.value) == 'forge-dash-window.exe': u.PostMessageW(h, 0x10, 0, 0)
            return True
        u.EnumWindows(ctypes.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)(each), 0)


def picture(name, wide=1500, image=None):
    from PIL import ImageGrab
    if image is None:
        time.sleep(0.2)
        image = ImageGrab.grab().convert('RGB')
    if image.width > wide: image = image.resize((wide, image.height * wide // image.width))
    image.save(out / f'{name}.jpg', quality=82)
    data = base64.b64encode((out / f'{name}.jpg').read_bytes()).decode()
    for i in range(0, len(data), 4000): print(f'P:{name}:{data[i:i + 4000]}')
    print(f'P:{name}:end', flush=True)


def film(name, seconds, does):
    """what the screen shows while does runs: the Dock each time that it changes, and the whole of it four times a second"""
    from PIL import Image, ImageChops, ImageDraw
    folder = out / name; folder.mkdir()
    shown = subprocess.Popen([os.environ['HAND'], 'film', str(folder), str(seconds), '960', '640'], stdout=subprocess.PIPE, text=True)
    time.sleep(0.4); does(); say('film', name, shown.communicate(timeout=60)[0].strip())
    frames = sorted(folder.glob('*.raw'), key=lambda f: int(f.name.split('-')[0]))
    begun, docks, wholes, last, late = int(frames[0].name.split('-')[0]), [], [], None, -9999
    for f in frames:
        at = int(f.name.split('-')[0]) - begun
        im = Image.frombytes('RGB', (960, 640), f.read_bytes(), 'raw', 'RGBX'); f.unlink()
        dock = im.crop((420, 585, 960, 640))
        if last is None or (ImageChops.difference(dock, last).convert('L').point(lambda v: 255 if v > 40 else 0).histogram()[255] > 25 and at - docks[-1][0] > 60): docks.append((at, dock)); last = dock
        if at - late >= 250: wholes.append((at, im.resize((480, 320)))); late = at
    for kind, all, columns in (('dock', docks[:36], 3), ('whole', wholes[:30], 5)):
        if not all: continue
        w, h = all[0][1].size
        sheet = Image.new('RGB', (columns * (w + 6), -(-len(all) // columns) * (h + 20)), (60, 60, 60)); d = ImageDraw.Draw(sheet)
        for i, (at, one) in enumerate(all):
            x, y = i % columns * (w + 6), i // columns * (h + 20)
            d.text((x + 3, y + 3), f'{at} ms', fill=(255, 255, 255)); sheet.paste(one, (x, y + 18))
        picture(f'{name}-{kind}', 2400, sheet)


def ours():
    """the window's programs that run now"""
    if mac:
        lines = run('ps', '-axo', 'pid=,command=', quiet=True).stdout.splitlines()
        return [line.strip()[:160] for line in lines if 'Forge.app/Contents/MacOS' in line or line.strip().endswith('forge-dash-window')]
    lines = run('powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='forge-dash-window.exe'\" | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }", quiet=True).stdout.splitlines()
    return [line[:200] for line in lines if line.strip()]


def grown(path):
    """what the file has more than now, whenever it is called"""
    had = path.stat().st_size if path.exists() else 0
    return lambda: path.read_bytes()[had:].decode(errors='replace') if path.exists() else ''


def ask_page(script, wait=12):
    """runs a script in the page, and answers what it says"""
    said = grown(traced)
    new = traced.with_name('forge-ask.new'); new.write_text('(async () => { const say = (what) => window._wails.invoke("trial:" + JSON.stringify(what)); try {' + script + '} catch (error) { say(String(error)) } })()')
    os.replace(new, traced.with_name('forge-ask.js'))
    begun = time.time()
    while time.time() - begun < wait:
        for line in said().splitlines():
            if ' trial:' in line: return json.loads(line.split(' trial:', 1)[1])
        time.sleep(0.05)
    return 'no answer'


def log(since):
    text = (state / 'window.log').read_text(errors='replace')[since:]
    return len(text) + since, '\n'.join(line for line in text.splitlines() if 'token' not in line)[-1500:]


def part(steps):
    try: steps()
    except Exception: say('FAILED', traceback.format_exc()[-1500:])


def script(*lines): return run('osascript', *(word for line in lines for word in ('-e', line)), quiet=True)


if mac:
    CODES = {'o': 31, 't': 17, 'n': 45, '1': 18, 'b': 11, 'w': 13, 'q': 12, ',': 43}

    def chord(letter): key(CODES[letter], 'c')

    def words(text): script('tell application "System Events" to keystroke "' + text.replace('\\', '\\\\').replace('"', '\\"') + '"')

    def dialogs():
        got = script('tell application "System Events" to tell process "Forge" to get count of sheets of window 1').stdout.strip()
        return int(got) if got.isdigit() else 0

    def inside():
        """the words of the dialog"""
        got = []
        for what in ('name of every button of sheet 1 of window 1', 'value of every static text of sheet 1 of window 1', 'name of every button of splitter group 1 of sheet 1 of window 1', 'value of every pop up button of splitter group 1 of sheet 1 of window 1'):
            answer = script(f'tell application "System Events" to tell process "Forge" to get {what}')
            got.append(answer.stdout.strip() or '-')
        return got

    def pick(path):
        """by its path, as a person does: / asks for it"""
        words('/'); time.sleep(1.2); words(str(path)[1:]); time.sleep(1.0); picture('typed'); key(ENTER); time.sleep(1.2); key(ENTER)
    ESCAPE = 53

    def night(on): script(f'tell application "System Events" to tell appearance preferences to set dark mode to {"true" if on else "false"}'); time.sleep(1.5)
else:
    class Key(ctypes.Structure): _fields_ = [('vk', t.WORD), ('scan', t.WORD), ('flags', t.DWORD), ('time', t.DWORD), ('extra', ctypes.c_size_t)]
    class Mouse(ctypes.Structure): _fields_ = [('dx', t.LONG), ('dy', t.LONG), ('data', t.DWORD), ('flags', t.DWORD), ('time', t.DWORD), ('extra', ctypes.c_size_t)]
    class Either(ctypes.Union): _fields_ = [('ki', Key), ('mi', Mouse)]
    class Input(ctypes.Structure): _fields_ = [('type', t.DWORD), ('u', Either)]

    def press(vk, up): u.keybd_event(vk, u.MapVirtualKeyW(vk, 0), 2 if up else 0, 0); time.sleep(0.03)

    def chord(letter):
        vk = 0xBC if letter == ',' else ord(letter.upper())
        press(0x11, False); press(vk, False); press(vk, True); press(0x11, True)

    def words(text):
        for letter in text:
            for up in (0, 2):
                one = Input(1, Either(ki=Key(0, ord(letter), 4 | up, 0, 0)))
                u.SendInput(1, ctypes.byref(one), ctypes.sizeof(one))
            time.sleep(0.01)

    def title_of(h):
        name = ctypes.create_unicode_buffer(300); u.GetWindowTextW(h, name, 300); return name.value

    def main_window(): return handles(lambda name, program: program == 'forge-dash-window.exe' and name != '#32770')[0]

    def dialogs(): return len(handles(lambda name, program: name == '#32770' and program == 'forge-dash-window.exe'))

    def inside():
        got = []
        for h in handles(lambda name, program: name == '#32770' and program == 'forge-dash-window.exe'):
            got.append(title_of(h))

            def each(child, _):
                kind = ctypes.create_unicode_buffer(100); u.GetClassNameW(child, kind, 100)
                if kind.value in ('Button', 'Static', 'Edit') and u.IsWindowVisible(child) and title_of(child): got.append(f'{kind.value} {title_of(child)}')
                return True
            u.EnumChildWindows(h, ctypes.WINFUNCTYPE(t.BOOL, t.HWND, t.LPARAM)(each), 0)
        return got

    def pick(path):
        """a whole path and Enter leads there, and the next Enter takes it"""
        words(str(path)); time.sleep(0.8); key(ENTER); time.sleep(1.2); picture('typed'); key(ENTER)
    ESCAPE = 0x1B

    def night(on):
        run('reg', 'add', r'HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize', '/v', 'AppsUseLightTheme', '/t', 'REG_DWORD', '/d', '0' if on else '1', '/f', quiet=True)
        got = ctypes.c_size_t(); u.SendMessageTimeoutW(0xFFFF, 0x1A, 0, 'ImmersiveColorSet', 2, 2000, ctypes.byref(got)); time.sleep(1.5)


WHERE = """const who = (at) => !at || at === document.body ? 'nobody' : [at.tagName.toLowerCase(), at.dataset.slot, at.getAttribute('role'), at.getAttribute('aria-label') || at.textContent.trim().slice(0, 40)].filter(Boolean).join(' ');
say({ at: location.hash, title: document.querySelector('[data-slot=page-header] h1, h1')?.textContent, keys: document.hasFocus(), on: who(document.activeElement), boxes: [...document.querySelectorAll('[role=dialog],[role=alertdialog]')].map((box) => box.textContent.slice(0, 200)), told: [...document.querySelectorAll('[data-slot=toast]')].map((one) => one.textContent), tabs: [...document.querySelectorAll('.dv-tab')].map((tab) => tab.textContent), sidebar: !!document.querySelector('[data-slot=sidebar]')?.offsetWidth })"""


def where(): return ask_page(WHERE)


def go(address): ask_page(f'location.hash = {json.dumps(address)}; say(1)'); time.sleep(2)


def link():
    """the app's address with its token, which is never said"""
    return re.search(r'http://127\.0\.0\.1:\d+/\?token=[\w-]+', run(program, 'open', '--no-browser', quiet=True).stdout).group(0)


def app_says(path, data=None, method=None):
    whole = link()
    want = urllib.request.Request(whole.split('?')[0] + path, json.dumps(data).encode() if data is not None else None, {'X-Forge-Dash-Token': whole.split('token=')[1], 'Content-Type': 'application/json'}, method=method)
    return json.loads(urllib.request.urlopen(want, timeout=20).read() or b'null')


def projects(): return [one['root'].replace(str(home), '~') for one in app_says('api/projects')['projects'] if one['opened']]


def until(there, most=15):
    begun = time.time()
    while time.time() - begun < most:
        if there(): return int((time.time() - begun) * 1000)
        time.sleep(0.03)
    return None


def asks(name=None, how=None):
    """the dialog is asked for, by the keys where nothing else does it"""
    if not mac and front() != 'forge-dash-window.exe':
        say('in front was', front()); u.keybd_event(0, 0, 0, 0); u.SetForegroundWindow(main_window()); time.sleep(0.5); say('in front is', front())
    (how or (lambda: chord('o')))()
    took = until(dialogs)
    time.sleep(1.2)
    say(f'{name or "the dialog"}: there after {took} ms, dialogs: {dialogs()}, in front: {front()}, it says', inside())
    if name: picture(name)
    return took is not None


def goes_back():
    for _ in range(4):
        if not dialogs(): break
        key(ESCAPE); time.sleep(1.0)
    say('went back. Dialogs:', dialogs(), where())


def theme(name): app_says('app/prefs/theme', name, 'PUT'); time.sleep(1.2)


config.mkdir(parents=True, exist_ok=True)
(config / 'prefs.json').write_text(json.dumps({'setup.done': True, 'app.close-noticed': True, 'theme': 'dark'}))
code = home / 'code'
for name in ('shop/src/api', 'blog', 'my notes', "it's 100% mine"): (code / name).mkdir(parents=True, exist_ok=True)
board = code / 'shop/design/boards/shop'
(board / 'frames').mkdir(parents=True)
(board / 'tokens.css').write_text(':root { --accent: #1f7a5c; }\n')
for name in ('home', 'tea', 'bag'): (board / f'frames/{name}.html').write_text(f'<!doctype html><html lang="en"><head><meta charset="utf-8"><title>{name}</title><link rel="stylesheet" href="../tokens.css"><style>body {{ font: 40px sans-serif; padding: 60px }} h1 {{ color: var(--accent) }}</style></head><body><h1>{name}</h1><p>A small tea shop.</p></body></html>')
(board / 'board.json').write_text(json.dumps({'forge_design_board': 1, 'name': 'Shop', 'about': 'A small tea shop.', 'tokens': 'tokens.css', 'start': 'home', 'frames': [{'id': name, 'title': name, 'file': f'frames/{name}.html', 'x': 1400 * i, 'y': 0, 'width': 1280, 'height': 860} for i, name in enumerate(('home', 'tea', 'bag'))]}, indent=2))
for piece in ('window', 'internal/launcher', 'internal/command', 'internal/term'):
    (code / 'shop' / piece).mkdir(parents=True)
    for one in (root / 'dash' / piece).glob('*.go'): shutil.copy2(one, code / 'shop' / piece)
run('git', 'init', '-q', code / 'shop', quiet=True); run('git', '-C', code / 'shop', 'add', '-A', quiet=True)
run('git', '-C', code / 'shop', '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'one', quiet=True)
installed = pathlib.Path(program).with_name('forge-dash-window' + ('' if mac else '.exe'))
shutil.copy2(window, installed)
run(program, 'open', quiet=True)
say('the window is there after', until(windows, 40), 'ms')
until(lambda: isinstance(where(), dict), 40)
time.sleep(2); say(where())


if mac:
    DOWN = 125

    def menu_key(): key(ENTER, '^')

    def manager_has():
        """what is picked in the Finder's front window"""
        return script('tell application "Finder"', 'set picked to selection', 'set said to ""', 'repeat with one in picked', 'set said to said & (POSIX path of (one as alias)) & linefeed', 'end repeat', 'return said', 'end tell').stdout.strip().splitlines()

    def no_manager(): script('tell application "Finder" to close every window')
    MANAGER = 'Finder'

    def forward(): script('tell application "System Events" to set frontmost of process "Forge" to true'); time.sleep(0.8)
    WORDS = 'Show in Finder'
else:
    DOWN = 0x28

    def key(code): u.keybd_event(code, u.MapVirtualKeyW(code, 0), 1 if 0x20 < code < 0x2F else 0, 0); u.keybd_event(code, u.MapVirtualKeyW(code, 0), 3 if 0x20 < code < 0x2F else 2, 0); time.sleep(0.05)

    def menu_key(): key(0x5D)

    def manager_has(): return run('powershell', '-NoProfile', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; (New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Document.SelectedItems() | ForEach-Object { $_.Path } }", quiet=True).stdout.strip().splitlines()

    def no_manager(): run('powershell', '-NoProfile', '-Command', "(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }", quiet=True)
    MANAGER = 'explorer.exe'

    def forward(): u.keybd_event(0, 0, 0, 0); u.SetForegroundWindow(main_window()); time.sleep(0.8)
    WORDS = 'Show in File Explorer'

MENU = """say([...document.querySelectorAll('[role=menuitem]')].map((one) => one.textContent + (one === document.activeElement ? ' <' : '')))"""
SIDE = """say([document.documentElement.dataset.theme || 'as the system', 'the page finds the system ' + (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), getComputedStyle(document.body).backgroundColor])"""


def corner(name, w, h, times):
    """the window's upper left corner, larger"""
    from PIL import ImageGrab
    x, y, *_ = windows()[0]
    picture(name, 1500, ImageGrab.grab().convert('RGB').crop((max(0, x - 6), max(0, y - 6), x - 6 + w, y - 6 + h)).resize((w * times, h * times), 0))


def shown(what, does, name=None):
    """has a file shown, and tells which one the file manager picked"""
    no_manager(); time.sleep(0.8); does()
    took = until(lambda: front().lower() == MANAGER.lower() and manager_has(), 20)
    say(f'{what}: {MANAGER} in front with it after {took} ms. In front: {front()}, picked:', manager_has())
    if name: time.sleep(0.8); picture(name)
    no_manager(); forward()


PRESS = """const key = [...document.querySelectorAll('button')].find((one) => one.getAttribute('aria-label')?.startsWith(%s)); key?.click(); say(key?.getAttribute('aria-label') ?? 'no such key')"""


def pressed(of=''): return lambda: say('pressed:', ask_page(PRESS % json.dumps(WORDS + ': ' + of)))


def told(): return where()['told']


@part
def begins():
    global opened
    opened = {name: app_says('app/projects/open', {'path': str(code / name)})['id'] for name in ('shop', 'my notes', "it's 100% mine")}
    for one in app_says('app/extensions')['extensions']:
        if one['id'] in ('architecture', 'design'): say(one['id'], app_says('app/extensions/allow', {'key': one['key'], 'digest': one['digest']}).get('state'))


SEEN = """if (!window.__heard) { window.__heard = []; for (const type of ['wheel', 'gesturestart', 'gesturechange', 'gestureend', 'scroll']) window.addEventListener(type, (event) => { const one = [type, event.ctrlKey, event.deltaY?.toFixed(1), event.scale?.toFixed(2), event.target.localName ?? 'page']; one.push(event.isTrusted ? 'real' : 'made'); window.__heard.push(one); setTimeout(() => one.push(event.defaultPrevented ? 'taken' : 'free'), 0) }, { capture: true, passive: true }) } """
HEARD = SEEN + """await new Promise((done) => setTimeout(done, 60)); const heard = window.__heard.splice(0); const kinds = {}; for (const one of heard) kinds[one[0]] = (kinds[one[0]] ?? 0) + 1; say({ kinds, heard: heard.slice(0, 7).concat(heard.slice(-2)).map((one) => one.join(' ')), scale: visualViewport.scale, wide: [innerWidth, document.documentElement.clientWidth], touch: [navigator.maxTouchPoints, document.documentElement.style.touchAction] })"""


def middle(of, across=0.5):
    """where the thing's middle is on the screen, or so far across it"""
    x, y, w, h = windows()[0]
    got = ask_page(f"""const box = document.querySelector({json.dumps(of)})?.getBoundingClientRect(); say(box ? [box.x + box.width * {across}, box.y + box.height / 2, innerWidth, innerHeight] : null)""")
    if not isinstance(got, list): say('nothing like', of, got); return x + w // 2, y + h // 2
    return int(x + got[0] * w / got[2]), int(y + got[1] * h / got[3])


if mac:
    MAP = ('architecture', '#/extensions/architecture/map', 'iframe[data-extension=architecture]', 9, 0.3)
    DESIGN = ('design', '#/extensions/design/design', 'iframe[data-extension=design]', 6, 0.5)
    PAGE = ('page', '#/projects/all', 'table', 1, 0.5)

    @part
    def pinch():
        go(f"#/projects/{opened['shop']}/runs"); time.sleep(1)
        for turn, (name, address, of, wait, across) in enumerate((MAP, DESIGN, PAGE, PAGE, DESIGN, PAGE, MAP, PAGE)):
            go(address); time.sleep(wait if turn < 2 else 2); x, y = middle(of, across); ask_page(HEARD)
            tell(f'move {x} {y}'); time.sleep(0.4); picture(f'{turn}-{name}-0')
            for i, (times, words) in enumerate(((2, 'twice as near'), (0.25, 'four times as far'), (2, 'twice as near again'))):
                tell(f'pinch {times} 12'); time.sleep(0.9); picture(f'{turn}-{name}-{i + 1}'); say(f'{turn} {name}, {words}:', ask_page(HEARD))

    FIELD = """const field = [...document.querySelectorAll('input')].find((one) => one.placeholder === 'Find by name or folder'); field?.focus(); """
    LISTEN = """if (!window.__said) { window.__said = []; for (const type of ['keydown', 'contextmenu']) for (const early of [true, false]) window.addEventListener(type, (event) => window.__said.push([type, event.key ?? event.button, early ? 'first' : 'last', event.target.localName, event.defaultPrevented ? 'taken' : 'free', event.isTrusted ? 'real' : 'made'].join(' ')), early) } """

    @part
    def over_a_text():
        """the system's menu over a field, by Control Return and by the right button"""
        go('#/projects/all')
        for system, app in ((False, 'dark'), (True, 'light')):
            night(system); theme(app); say('in:', ask_page(LISTEN + FIELD + "say(field?.placeholder ?? 'no field')"))
            words('shop'); time.sleep(0.3); tell('key 0 c'); time.sleep(0.2); ask_page('window.__said.length = 0; say(1)')
            menu_key(); time.sleep(0.5); say('by the key, windows:', on_screen()); time.sleep(0.6); picture(f'text-key-{app}'); key(ESCAPE); time.sleep(0.6)
            say('heard:', ask_page('say(window.__said.splice(0))'), where())
            x, y = middle('input[placeholder="Find by name or folder"]', 0.2); tell(f'move {x} {y}'); time.sleep(0.2); tell('down 3'); time.sleep(0.06); tell('up 3')
            time.sleep(0.6); say('by the right button, windows:', on_screen()); time.sleep(0.5); picture(f'text-press-{app}'); key(ESCAPE); time.sleep(0.6)
            say('heard:', ask_page('say(window.__said.splice(0))'), where())
            ask_page(FIELD + """field?.select(); document.execCommand('delete'); say(1)""")
        night(False); theme('dark')

    @part
    def in_safari():
        """the same key in the system's own browser, over a page that has nothing of ours"""
        import http.server, threading
        heard = []
        PAGE = b"""<!doctype html><title>Plain</title><body style="font:24px sans-serif;padding:90px"><input value="shop" style="font:24px sans-serif"><p tabindex="0">A paragraph<script>
        const field = document.querySelector('input'); field.focus(); field.select()
        for (const type of ['keydown', 'contextmenu']) addEventListener(type, (e) => fetch('/said?' + [type, e.key ?? e.button, e.ctrlKey, e.target.localName]), true)</script>"""

        class Plain(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path.startswith('/said'): heard.append(self.path[6:])
                self.send_response(200); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(PAGE)

            def log_message(self, *_): pass
        server = http.server.ThreadingHTTPServer(('127.0.0.1', 9911), Plain); threading.Thread(target=server.serve_forever, daemon=True).start()
        run('open', '-a', 'Safari', 'http://127.0.0.1:9911/', quiet=True); time.sleep(8); picture('safari-0'); say('in front:', front())
        menu_key(); time.sleep(1.1); picture('safari-field'); say('Safari, windows:', [line for line in on_screen() if 'Forge' not in line], heard); key(ESCAPE); time.sleep(0.5)
        run('pkill', '-x', 'Safari', quiet=True); time.sleep(1); forward()
else:
    def cdp(*words):
        got = run('node', root / 'probe/pinch.mjs', *words, quiet=True, wait=90)
        return (got.stdout.strip() or got.stderr.strip()[-700:])

    def wheel(x, y, notches, held=True):
        u.SetCursorPos(x, y); time.sleep(0.2)
        if held: press(0x11, False)
        for _ in range(abs(notches)): u.mouse_event(0x800, 0, 0, ctypes.c_ulong(120 if notches > 0 else -120 & 0xFFFFFFFF), 0); time.sleep(0.08)
        if held: press(0x11, True)
        time.sleep(0.5)

    class PointerInfo(ctypes.Structure): _fields_ = [('kind', t.DWORD), ('id', t.UINT), ('frame', t.UINT), ('flags', t.DWORD), ('device', t.HANDLE), ('window', t.HWND), ('at', t.POINT), ('fine', t.POINT), ('raw', t.POINT), ('fineraw', t.POINT), ('time', t.DWORD), ('history', t.UINT), ('data', ctypes.c_int32), ('keys', t.DWORD), ('count', ctypes.c_uint64), ('button', t.DWORD)]
    class TouchInfo(ctypes.Structure): _fields_ = [('info', PointerInfo), ('flags', t.DWORD), ('mask', t.DWORD), ('contact', t.RECT), ('raw', t.RECT), ('turned', t.UINT), ('pressure', t.UINT)]

    def fingers(x, y, begins, ends, steps=14):
        """two fingers on the glass, begins px apart, and at the end ends px"""
        def put(apart, flags):
            both = (TouchInfo * 2)()
            for i, side in enumerate((-1, 1)):
                one, at = both[i], (x + side * apart // 2, y)
                one.info.kind, one.info.id, one.info.flags, one.info.at = 2, i, flags, t.POINT(*at)
                one.mask, one.contact, one.turned, one.pressure = 7, t.RECT(at[0] - 4, at[1] - 4, at[0] + 4, at[1] + 4), 90, 32000
            return u.InjectTouchInput(2, both) or k.GetLastError()
        said = [put(begins, 0x10006)]
        for i in range(1, steps + 1): time.sleep(0.03); said.append(put(begins + (ends - begins) * i // steps, 0x20006))
        time.sleep(0.03); said.append(put(ends, 0x40000)); time.sleep(0.8)
        return sorted(set(said))

    @part
    def pinch():
        say('touches can be made:', u.InitializeTouchInjection(2, 1), 'the system has', u.GetSystemMetrics(95), 'fingers')
        go(f"#/projects/{opened['shop']}/runs"); time.sleep(1)
        for name, address, of, wait in (('architecture', '#/extensions/architecture/map', 'iframe[data-extension=architecture]', 9),):
            go(address); time.sleep(wait); x, y = middle(of, 0.29); say(name, 'at', x, y); picture(f'{name}-0')
            wheel(x, y, 1); picture(f'{name}-1')
            say(f'{name}, two fingers on the glass, twice as far apart:', fingers(x, y, 100, 200)); picture(f'{name}-2')
            say(f'{name}, and together:', fingers(x, y, 200, 50)); picture(f'{name}-3')

    @part
    def first_time():
        """a folder that the File Explorer has never shown: what is picked in it, moment by moment"""
        import pythoncom, win32com.client
        pythoncom.CoInitialize()
        shell, ole = ctypes.windll.shell32, ctypes.windll.ole32
        shell.SHParseDisplayName.argtypes = [t.LPCWSTR, ctypes.c_void_p, ctypes.POINTER(ctypes.c_void_p), t.ULONG, ctypes.c_void_p]
        shell.SHOpenFolderAndSelectItems.argtypes = [ctypes.c_void_p, t.UINT, ctypes.c_void_p, t.DWORD]

        def point(path):
            item = ctypes.c_void_p(); shell.SHParseDisplayName(str(path), None, ctypes.byref(item), 0, None)
            got = shell.SHOpenFolderAndSelectItems(item, 0, None, 0); ole.CoTaskMemFree(item); return got & 0xFFFFFFFF

        def seen():
            got = []
            for one in win32com.client.Dispatch('Shell.Application').Windows():
                try: got.append((one.LocationName, [item.Name for item in one.Document.SelectedItems()], one.Document.CurrentViewMode))
                except Exception as error: got.append(('?', type(error).__name__, 0))
            return got

        def folder(n, files=4):
            at = home / f'never/{n}/inside'; at.mkdir(parents=True)
            for i in range(files): (at / f'file {i}.txt').write_text('x')
            return at / f'file {files * 2 // 3}.txt'
        no_manager(); time.sleep(1)
        n = iter(range(100))
        def child(path):
            """the other way to ask: the folder, and beside it the thing in it"""
            folder, item = ctypes.c_void_p(), ctypes.c_void_p()
            shell.SHParseDisplayName(str(path.parent), None, ctypes.byref(folder), 0, None); shell.SHParseDisplayName(str(path), None, ctypes.byref(item), 0, None)
            shell.ILFindLastID.restype, shell.ILFindLastID.argtypes = ctypes.c_void_p, [ctypes.c_void_p]
            last = ctypes.c_void_p(shell.ILFindLastID(item))
            return shell.SHOpenFolderAndSelectItems(folder, 1, ctypes.byref(last), 0) & 0xFFFFFFFF

        def picked(path, waits, seconds=2.5, point=point):
            """asks for it, and once more after each of waits (ms after the first call's end): what is picked then, moment by moment"""
            begun = time.time(); point(path); took = int((time.time() - begun) * 1000); told, last = [], None
            for wait in waits:
                while (time.time() - begun) * 1000 < took + wait: time.sleep(0.002)
                before = int((time.time() - begun) * 1000); point(path); told.append(f'once more at {before}, for {int((time.time() - begun) * 1000) - before} ms')
            while (now := time.time() - begun) < seconds:
                if (got := [(one[0], one[1]) for one in seen()]) != last: told.append(f'{int(now * 1000)}: {got}'); last = got
                time.sleep(0.02)
            return took, told
        def look(begun, seconds):
            told, last = [], None
            while (now := time.time() - begun) < seconds:
                if (got := [(one[0], one[1]) for one in seen()]) != last: told.append(f'{int(now * 1000)}: {got}'); last = got
                time.sleep(0.02)
            return told
        say("asked by Forge's own window, each time a folder that was never shown")
        for i in range(6):
            name = f'thing {i}'; (home / f'new/{i}' / name).mkdir(parents=True)
            for j in range(3 if i < 4 else 2000): (home / f'new/{i}/file {j}.txt').write_text('x')
            at = app_says('app/projects/open', {'path': str(home / f'new/{i}' / name)})['id']
            go(f'#/projects/{at}/runs'); forward(); begun = time.time(); pressed(name)(); say(i, look(begun, 4)); say('   in front:', front(), 'told:', told())
            if i in (0, 5): picture(f'shown-{i}')
            no_manager(); time.sleep(0.8)
        go('#/projects/all')
        say('a folder and a thing in it, asked once: ', *(picked(folder(next(n)), (), 1.5, child) for _ in range(3))); no_manager(); time.sleep(0.8)
        for files in (4, 3000):
            for waits in ((), (100,), (150,), (150,), (300,), (300,), (150, 500), (150, 500)):
                at = folder(next(n), files); say(files, 'files, once more after', waits, picked(at, waits)); no_manager(); time.sleep(0.8)


words_of_log = (state / 'window.log').read_text(errors='replace')
say('the log\n' + '\n'.join(line for line in words_of_log.splitlines() if 'token' not in line)[-2500:])
run(program, 'stop', quiet=True); run(program, 'icon', '--remove', quiet=True)
