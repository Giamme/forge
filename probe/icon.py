"""icon.py PROGRAM FIRST SECOND TRACED ROOT OUT: what a person meets who has Forge among the programs of a Mac or of Windows, on the real
places of a machine that nobody lives on. FIRST and SECOND are two builds of the app's window: the second one is an update."""
import base64, hashlib, json, os, pathlib, plistlib, re, shutil, signal, subprocess, sys, tempfile, time, traceback

program, first, second, third, root, out = sys.argv[1], *(pathlib.Path(a) for a in sys.argv[2:7])
mac = sys.platform == 'darwin'
home = pathlib.Path.home()
state, config = home / '.local/state/forge/dash', home / '.config/forge/dash'
traced = pathlib.Path(tempfile.gettempdir()) / 'forge-trace.log'
out.mkdir(parents=True, exist_ok=True)
env = {**os.environ, 'FORGE_DASH_FORGE': str(root), 'FORGE_DASH_CHROME': str(out / 'no-chrome'), 'FORGE_DASH_BROWSER': ''}
installed = pathlib.Path(program).with_name('forge-dash-window' + ('' if mac else '.exe'))


def say(*words): print('[icon]', *words, flush=True)


def run(*argv, wait=60, quiet=False, **more):
    begun = time.time()
    done = subprocess.run([str(a) for a in argv], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=wait, **more)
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

    def front():
        return run('osascript', '-e', 'tell application "System Events" to get name of first process whose frontmost is true', quiet=True).stdout.strip()

    def end_page():
        """ends the process that draws the page"""
        return run('pkill', '-KILL', '-f', 'com.apple.WebKit.WebContent', quiet=True).returncode

    def key(code): tell(f'key {code}')
    ENTER = 36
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
        time.sleep(2.5); key(ENTER)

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


def picture(name, wide=1500):
    from PIL import ImageGrab
    time.sleep(0.2)
    image = ImageGrab.grab().convert('RGB')
    if image.width > wide: image = image.resize((wide, image.height * wide // image.width))
    image.save(out / f'{name}.jpg', quality=82)
    data = base64.b64encode((out / f'{name}.jpg').read_bytes()).decode()
    for i in range(0, len(data), 4000): print(f'P:{name}:{data[i:i + 4000]}')
    print(f'P:{name}:end', flush=True)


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


def start_icon(*argv):
    if argv: return subprocess.Popen([str(a) for a in argv], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    os.startfile(at)


def press(what, *argv, shot=None, twice=None, most=40000):
    """presses the icon, and says when a window is there, and the app in it"""
    more, stages = grown(state / 'window.log'), grown(traced)
    begun = time.time()
    since = lambda: int((time.time() - begun) * 1000)
    started = start_icon(*argv)
    done = shown = up = None
    while since() < most and not (shown and up):
        if twice and since() > twice: start_icon(*argv); twice = None
        if started and done is None and started.poll() is not None: done = since()
        if not shown and windows():
            shown = since()
            if shot: picture(shot)
        if not up and 'the app is up at' in more(): up = since()
        time.sleep(0.01)
    said = started.communicate()[0].strip() if started and started.poll() is not None else ''
    say(f'{what}: the press answered after {done} ms, a window after {shown} ms, the app in it after {up} ms', said)
    for line in stages().splitlines():
        at_ms, word = line.split(' ', 1)
        say(f'      {int(at_ms) - int(begun * 1000):6} ms  {word}')
    time.sleep(1.2)
    say('   windows:', len(windows()), 'programs:', *ours())
    return shown


def leave():
    """ends the window"""
    try: pid = json.loads((state / 'window.json').read_text())['pid']
    except (OSError, ValueError): return
    if mac: os.kill(pid, signal.SIGTERM)
    else: close()
    for _ in range(100):
        if not (state / 'window.json').exists() and not ours(): return
        time.sleep(0.1)
    say('the window did not end, or left its place:', *ours())
    if not ours(): (state / 'window.json').unlink(missing_ok=True)


def stop():
    leave()
    run(program, 'stop', env=env, quiet=True)


def sha(path):
    try: return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()[:10]
    except OSError as error: return str(error)


def update(build):
    """another build of the window takes the place of the one that is installed"""
    fresh = installed.with_name('fresh')
    shutil.copy2(build, fresh)
    os.replace(fresh, installed)


def log(since):
    text = (state / 'window.log').read_text(errors='replace')[since:]
    return len(text) + since, '\n'.join(line for line in text.splitlines() if 'token' not in line)[-1500:]


config.mkdir(parents=True, exist_ok=True)
(config / 'prefs.json').write_text('{"setup.done":true,"app.close-noticed":true}')
made = subprocess.run([sys.executable, '-I', str(root / 'ui/tools/demo_runs.py'), str(out / 'runs'), '--runs', '4'], capture_output=True, text=True)
runs = home / '.config/forge/runs'
runs.mkdir(parents=True, exist_ok=True)
(runs / 'lab.txt').write_text(made.stdout)
update(first)


def part(steps):
    """goes through some steps, and on to the next ones when they fail"""
    try: steps()
    except Exception: say('FAILED', traceback.format_exc()[-1500:])


def page_ends():
    """the page's process ends, once and again: it comes back by itself, and then with the ways on"""
    time.sleep(2)
    for n in (1, 2):
        say(f'the page\'s process is ended, {n}:', end_page()); time.sleep(4); picture(f'ended-{n}')
    time.sleep(1)
    say('   windows:', len(windows()), 'programs:', *ours())


def no_program():
    """the app cannot start: the window says why, and tries again"""
    kept = json.loads((state / 'start.json').read_text())['program']
    away = kept + '.away'
    os.replace(kept, away)
    begun = time.time()
    start_icon(*pressed)
    while not windows() and time.time() - begun < 20: time.sleep(0.02)
    time.sleep(3.5); picture('not-started')
    os.replace(away, kept)
    more = grown(state / 'window.log'); begun = time.time(); key(ENTER)
    while 'the app is up at' not in more() and time.time() - begun < 30: time.sleep(0.02)
    say(f'Try again, by Enter: the app is there after {int((time.time() - begun) * 1000)} ms, in front: {front()}'); time.sleep(1.5); picture('tried-again')


def prefs(**more):
    (config / 'prefs.json').write_text(json.dumps({'setup.done': True, 'app.close-noticed': True, **more}))


def film(name, *argv, seconds=3.0, shows=12):
    """takes the screen again and again while the icon is pressed, and says what the window showed from its first moment on"""
    from PIL import Image, ImageDraw, ImageGrab, ImageStat
    whole = ImageGrab.grab().size
    wide, high = 960, 960 * whole[1] // whole[0]
    folder = pathlib.Path(tempfile.mkdtemp(prefix='film-'))
    taking = subprocess.Popen([os.environ['HAND'], 'film', str(folder), str(seconds), str(wide), str(high)], stdout=subprocess.PIPE, text=True)
    time.sleep(0.5)
    begun = int(time.time() * 1000)
    subprocess.run([str(a) for a in argv])
    said = taking.communicate()[0].strip()
    ones = windows()
    if not ones: say(f'film {name}: no window'); return
    x, y, w, h = (int(n * wide / whole[0]) for n in ones[0])
    say(f'film {name}: {said}; the window is at {ones[0]}')
    frames = sorted((int(f.stem.split('-')[0]) - begun, int(f.stem.split('-')[1]) - begun, f) for f in folder.glob('*.raw'))
    kept = []
    for at, after, f in frames:
        image = Image.frombytes('RGBX', (wide, high), f.read_bytes()).convert('RGB')
        part = image.crop((x + 4, y + 4, x + w - 4, y + h - 4))
        pixels = part.width * part.height
        bands = [band.histogram() for band in part.split()]
        white = min(sum(band[254:]) for band in bands) * 100 / pixels
        mean = tuple(int(v) for v in ImageStat.Stat(part).mean)
        middle = image.getpixel((x + w // 2, y + h * 3 // 4))
        if at >= -100: say(f'      {at:5} to {after:5} ms: white {white:5.1f} %, the mean {mean}, low in the middle {middle}')
        kept.append((at, image))
    kept = [one for one in kept if one[0] >= 0][:40]
    if len(kept) > shows: kept = kept[:shows]
    if not kept: return
    small = (480, 480 * high // wide)
    sheet = Image.new('RGB', (small[0] * 4, (small[1] + 16) * ((len(kept) + 3) // 4)), (90, 90, 120))
    draw = ImageDraw.Draw(sheet)
    for i, (at, image) in enumerate(kept):
        left, top = small[0] * (i % 4), (small[1] + 16) * (i // 4)
        draw.text((left + 4, top + 2), f'{at} ms', fill=(255, 255, 255)); sheet.paste(image.resize(small), (left, top + 16))
    sheet.save(out / f'film-{name}.jpg', quality=80)
    data = base64.b64encode((out / f'film-{name}.jpg').read_bytes()).decode()
    for i in range(0, len(data), 4000): print(f'P:film-{name}:{data[i:i + 4000]}')
    print(f'P:film-{name}:end', flush=True)
    shutil.rmtree(folder)


def link():
    """the app's address with its token, which is never said"""
    return re.search(r'http://127\.0\.0\.1:\d+/\?token=[\w-]+', run(program, 'open', '--no-browser', env=env, quiet=True).stdout).group(0)


def ask(url, data=None, **heads):
    import urllib.request
    want = urllib.request.Request(url, json.dumps(data).encode() if data is not None else None, {**heads, 'Content-Type': 'application/json'})
    return json.loads(urllib.request.urlopen(want, timeout=20).read() or b'null')


def go(address, wait=3.0):
    """another page in the window that is open"""
    live = json.loads((state / 'window.json').read_text())
    ask(f"http://127.0.0.1:{live['port']}/show", {'link': link() + address}, **{'X-Forge-Window-Token': live['token']})
    time.sleep(wait)


def projects():
    """the folders that are projects now"""
    whole = link()
    found = ask(whole.split('?')[0] + 'api/projects', **{'X-Forge-Dash-Token': whole.split('token=')[1]})
    return [one['root'].replace(str(home), '~') for one in found['projects'] if one['opened']]


code = home / 'code'
for name in ('shop', 'blog', 'my notes', "it's 100% mine", 'closed one'): (code / name).mkdir(parents=True, exist_ok=True)
run('git', 'init', '-q', code / 'shop', quiet=True)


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


def script(*lines): return run('osascript', *(word for line in lines for word in ('-e', line)), quiet=True)


def dock_menu(name, press=None):
    """the menu of Forge's icon in the Dock"""
    script('tell application "System Events" to tell process "Dock" to perform action "AXShowMenu" of (first UI element of list 1 whose name is "Forge")'); time.sleep(1.2)
    if name: picture(name)
    got = script('tell application "System Events" to tell process "Dock" to get name of every menu item of menu 1 of (first UI element of list 1 whose name is "Forge")')
    say('the menu of the icon in the Dock:', got.stdout.strip() or got.stderr.strip()[:200])
    if press: script(f'tell application "System Events" to tell process "Dock" to click menu item "{press}" of menu 1 of (first UI element of list 1 whose name is "Forge")')
    else: key(53)
    time.sleep(0.5)


RECENT = 'menu 1 of menu item "Open Recent" of menu 1 of menu bar item "File" of menu bar 1'


def file_menu(press=None):
    got = script(f'tell application "System Events" to tell process "Forge" to get name of every menu item of {RECENT}')
    on = script('tell application "System Events" to tell process "Forge" to get enabled of menu item "Open Recent" of menu 1 of menu bar item "File" of menu bar 1')
    say('File, Open Recent:', on.stdout.strip(), '|', got.stdout.strip() or got.stderr.strip()[:200])
    if press: say('picked', press, script(f'tell application "System Events" to tell process "Forge" to click menu item "{press}" of {RECENT}').stderr.strip()[:200])


def where(): return ask_page('say([location.hash, document.querySelector("[data-slot=page-header] h1, h1")?.textContent])')


FRAMES = """const frames = await new Promise((done) => { let n = 0; const from = performance.now(); const tick = () => { n++; performance.now() - from > 1000 ? done(n) : requestAnimationFrame(tick) }; requestAnimationFrame(tick); setTimeout(() => done(-n), 3000) });"""
LOOK = FRAMES + """
const all = [...document.querySelectorAll('canvas')].map((c) => { const r = c.getBoundingClientRect(), gl = c.getContext('webgl2'); return { name: c.className, size: [c.width, c.height], at: [r.x, r.y, r.width, r.height].map(Math.round), lost: gl && gl.isContextLost(), error: gl && gl.getError() } });
const gl = document.createElement('canvas').getContext('webgl2'), info = gl && gl.getExtension('WEBGL_debug_renderer_info');
const stage = document.querySelector('.stage-canvas'); let drawn = null;
if (stage) { const copy = new OffscreenCanvas(stage.width, stage.height).getContext('2d', { willReadFrequently: true }); drawn = 0;
  for (let i = 0; i < 40; i++) { window.dispatchEvent(new Event('forge-theme')); await new Promise((done) => requestAnimationFrame(() => { copy.drawImage(stage, 0, 0); done() }));
    const px = copy.getImageData(0, 0, stage.width, stage.height).data; let n = 0; for (let k = 0; k < px.length; k += 16) if (px[k + 3] && Math.abs(px[k] - px[0]) + Math.abs(px[k + 1] - px[1]) + Math.abs(px[k + 2] - px[2]) > 40) n++; drawn = Math.max(drawn, n) } }
say({ visible: document.visibilityState, focus: document.hasFocus(), frames, dots: devicePixelRatio, all, drawn, card: info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL), version: gl && gl.getParameter(gl.VERSION), stopped: document.querySelector('[data-slot=panel-error]')?.textContent, words: document.querySelector('[data-slot=stage]')?.innerText.slice(0, 160) })
"""
CANVASES = """
const kinds = [['webgl2', {}], ['webgl2', { antialias: false }], ['webgl2', { alpha: false }], ['webgl2', { preserveDrawingBuffer: true }], ['webgl', {}], ['2d', {}]];
const make = (into, top) => { const box = document.createElement('div'); box.className = 'trial'; box.style.cssText = 'position:fixed;left:120px;top:' + top + 'px;z-index:99999;display:flex;gap:8px'; into.append(box);
  for (const [kind, how] of kinds) { const c = document.createElement('canvas'); c.width = c.height = 90; box.append(c); const x = c.getContext(kind, how);
    const draw = () => { if (!c.isConnected) return; if (kind === '2d') { x.fillStyle = '#40a0ff'; x.fillRect(0, 0, 90, 90) } else { x.clearColor(1, .5, .1, 1); x.clear(x.COLOR_BUFFER_BIT) } requestAnimationFrame(draw) }; draw() } };
make(document.body, 120); if (document.querySelector('#root')) make(document.querySelector('#root'), 260); say(document.querySelectorAll('.trial canvas').length)
"""

run(program, 'open', env=env, quiet=True)
time.sleep(2)
app = pathlib.Path('/Applications/Forge.app')
pressed = ['open', app]
run(program, 'icon', env=env, quiet=True)
stop(); update(third); press('nothing runs', *pressed)


@part
def the_map():
    """does a run's 3D map show on the screen"""
    whole = link()
    found = ask(whole.split('?')[0] + 'api/runs', **{'X-Forge-Dash-Token': whole.split('token=')[1]})
    runs = [one.get('key') or one.get('id') for one in (found if isinstance(found, list) else found.get('runs', []))]
    for n, wait in ((1, 8), (2, 6)):
        go(f'#/runs/{runs[0]}/map', wait); picture(f'map-{n}'); say(f'the map, {n}:', ask_page(LOOK, 40))
        go(f'#/runs/{runs[0]}/tasks', 1)
    say('canvases put on the page:', ask_page(CANVASES)); time.sleep(2); picture('canvases'); ask_page('document.querySelectorAll(".trial").forEach((e) => e.remove()); say(1)')
    go('#/home', 1)


@part
def in_browsers():
    """the same canvases in Safari and in Chrome"""
    page = out / 'gl'; page.mkdir(exist_ok=True)
    (page / 'gl.html').write_text('<!doctype html><title>GL</title><body style="background:#222"><script>const say = (what) => { document.title = "GL " + what };' + CANVASES + '</script>')
    serving = subprocess.Popen([sys.executable, '-m', 'http.server', '9911', '--bind', '127.0.0.1', '--directory', str(page)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    for name in ('Safari', 'Google Chrome'):
        run('open', '-a', name, 'http://127.0.0.1:9911/gl.html', quiet=True); time.sleep(7); picture('gl-' + name.split()[-1].lower())
        script(f'tell application "{name}" to quit')
    serving.kill()


@part
def recents():
    """the projects of late, in the Dock and under File"""
    run('open', *(['-a', app]), code / 'shop', code / 'blog', quiet=True); time.sleep(3); run('open', '-a', app, code / 'my notes', quiet=True); time.sleep(4)
    file_menu(); say('the system knows:', script('use framework "Foundation"', 'return 1').returncode)
    dock_menu('dock-menu-running')
    file_menu('shop'); time.sleep(2); say('the page:', where()); picture('recent-by-menu')
    dock_menu(None, 'blog'); time.sleep(2.5); say('after a press on blog in the Dock:', where())
    stop(); time.sleep(1)
    dock_menu('dock-menu-closed')
    more = grown(state / 'window.log'); begun = time.time(); dock_menu(None, 'my notes')
    while 'the app is up at' not in more() and time.time() - begun < 30: time.sleep(0.02)
    say(f'opened by the Dock, not running before: up {int((time.time() - begun) * 1000)} ms after its menu was asked for'); time.sleep(2.5); picture('recent-by-dock'); say('the page:', where())
    whole = link()
    ask(whole.split('?')[0] + 'app/projects/close', {'root': str(code / 'blog')}, **{'X-Forge-Dash-Token': whole.split('token=')[1]})
    script('tell application "Finder" to activate'); time.sleep(1); script('tell application "Forge" to activate'); time.sleep(3)
    file_menu(); dock_menu('dock-menu-after')


@part
def dropped():
    """a folder from the desk, let go of at once on Forge in the Dock by a real pointer"""
    desk = home / 'Desktop' / 'garden'; desk.mkdir(parents=True, exist_ok=True); time.sleep(3)
    script('tell application "System Events" to tell process "Forge" to click (first button of window 1 whose subrole is "AXCloseButton")'); time.sleep(1.5)
    script('tell application "Finder" to activate'); time.sleep(1)
    at = script('tell application "Finder" to get desktop position of item "garden" of desktop').stdout
    tile = script('tell application "System Events" to tell process "Dock" to get {position, size} of (first UI element of list 1 whose name is "Forge")').stdout
    x, y = (int(n) for n in re.findall(r'-?\d+', at)[:2])
    left, top, w, h = (int(n) for n in re.findall(r'-?\d+', tile)[:4])
    to = (left + w // 2, top + h // 2)
    for order in (f'move {x} {y}', 'down 1'): tell(order); time.sleep(0.4)
    for n in range(1, 26): tell(f'move {x + (to[0] - x) * n // 25} {y + (to[1] - y) * n // 25}')
    for n in range(4): tell(f'move {to[0] + n % 2} {to[1]}'); time.sleep(0.05)
    tell('up 1'); time.sleep(4); picture('dock-dropped')
    say('windows:', len(windows()), 'in front:', front(), 'projects:', projects(), 'the page:', where())


end, words = log(0); say('the log\n' + words[-3000:])
stop()
