"""show.py PROGRAM WINDOW ROOT OUT: a file shown where it lies, the menu key, and the system's own parts of the window in the theme's
side, on a Mac or on Windows, on the real places of a machine that nobody lives on."""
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
run('git', 'init', '-q', code / 'shop', quiet=True)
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
def from_a_row():
    global opened
    opened = {name: app_says('app/projects/open', {'path': str(code / name)})['id'] for name in ('shop', 'my notes', "it's 100% mine")}
    go('#/projects/all'); key(DOWN); time.sleep(0.4); say(where())
    menu_key(); time.sleep(1.0); say('the menu by the key:', ask_page(MENU)); picture('row-menu')

    def chosen():
        words('Show'); time.sleep(0.4); say('typed Show:', ask_page(MENU)); key(ENTER)
    shown('from the menu of a row', chosen, 'from-a-row')
    say('back in Forge:', where())
    menu_key(); time.sleep(0.8); say('the menu again:', ask_page(MENU)); key(ESCAPE); time.sleep(0.6); say('after Escape:', where())


@part
def from_a_page():
    for name, at in opened.items():
        go(f'#/projects/{at}/runs'); shown(f'{name}, by the key beside its path', pressed(), 'odd-name' if '%' in name else None)
    shutil.rmtree(code / 'my notes'); no_manager()
    go(f"#/projects/{opened['shop']}/runs"); go(f"#/projects/{opened['my notes']}/runs"); say('its folder is gone:', where(), ask_page(PRESS % json.dumps(WORDS)))


@part
def saved():
    go('#/settings/themes')
    say('pressed:', ask_page("""const key = [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Export'); key?.click(); await new Promise((done) => setTimeout(done, 1500)); say(!!key)"""))
    picture('saved'); say('it says:', told())
    shown('from the notice', lambda: say('pressed:', ask_page("""const key = [...document.querySelectorAll('[data-slot=toast] button')].find((one) => one.textContent.startsWith('Show')); key?.click(); say(key?.textContent ?? 'no such key')""")), 'from-the-notice')


@part
def the_icon():
    run(program, 'icon'); go('#/settings/about'); time.sleep(1); picture('about')
    shown('the icon, which is a program', pressed('the icon'), 'the-icon')
    shown('the settings file', pressed('the settings file'))
    say('and what runs of Forge:', ours())


@part
def sides():
    go('#/projects/all')
    for system, app in ((False, 'dark'), (True, 'light'), (True, 'dark'), (False, 'light'), (False, 'system'), (True, 'system')):
        night(system); theme(app); time.sleep(0.6)
        name = f'{app}-on-{"dark" if system else "light"}'
        say(name, ask_page(SIDE)); corner('corner-' + name, 110, 44, 5)
        asks(name)
        if mac: corner('under-' + name, 110, 44, 5)
        goes_back()
    say('as the system, which is dark:', ask_page(SIDE)); night(False); time.sleep(0.8); say('and turned light:', ask_page(SIDE)); picture('turned-light')
    theme('dark'); say('dark:', ask_page(SIDE)); theme('system'); say('and with the system again:', ask_page(SIDE)); picture('system-again')


@part
def over_a_text():
    """the menu of the system's over a field, by the key"""
    go('#/projects/all')
    for system, app in ((False, 'dark'), (True, 'light')):
        night(system); theme(app); say('in:', ask_page("""const field = document.querySelector('[data-slot=sidebar] input'); field?.focus(); say(field?.placeholder ?? 'no field')"""))
        words('shop'); time.sleep(0.3); chord('a') if not mac else tell('key 0 c'); time.sleep(0.2)
        menu_key(); time.sleep(1.2); picture(f'text-menu-{app}'); key(ESCAPE); time.sleep(0.6); say('after it:', where()); ask_page("""const field = document.querySelector('[data-slot=sidebar] input'); field?.select(); document.execCommand('delete'); say(1)""")
    night(False); theme('dark')


@part
def no_repository():
    go('#/new/chat')
    browse = """const at = [...document.querySelectorAll('button')].find((b) => /repository/i.test(b.textContent) || b.querySelector('.sr-only')?.textContent === 'Repository '); at?.click(); await new Promise((done) => setTimeout(done, 700));
      const key = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Browse folders…'); key?.click(); say([at?.textContent, key?.textContent])"""
    asks(None, lambda: say('pressed:', ask_page(browse))); pick(code / 'blog'); time.sleep(3); picture('run-no-git'); say('a folder without git:', where()); key(ESCAPE)


@part
def at_the_end():
    go('#/projects/all')
    if not mac: return
    chord('t'); time.sleep(4); words('sleep 600'); key(ENTER); time.sleep(1.5); picture('at-work'); say('a terminal:', where())
    go('#/projects/all'); asks(); chord('q'); time.sleep(2.5); picture('quit-asks'); say('Quit under the dialog, with a command at work:', dialogs(), where()); key(ESCAPE); time.sleep(1); say(where())
    for one in app_says('app/terminals')['sessions']: app_says('app/terminals/' + one['id'], method='DELETE')
    time.sleep(2); asks(); chord('q'); say('Quit, with nothing at work: over after', until(lambda: not ours(), 15), 'ms', ours())


words_of_log = (state / 'window.log').read_text(errors='replace')
say('the log\n' + '\n'.join(line for line in words_of_log.splitlines() if 'token' not in line)[-2500:])
run(program, 'stop', quiet=True); run(program, 'icon', '--remove', quiet=True)
