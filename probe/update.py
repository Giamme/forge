"""update.py WORK ROOT OUT: Forge is updated from its own window, on the real places of a machine that nobody lives on. WORK has three
versions of the app and of its window. npm is the real one, with a stand-in registry; the releases are a folder."""
import base64, hashlib, http.server, io, json, os, pathlib, re, shutil, signal, subprocess, sys, tarfile, tempfile, threading, time, traceback

work, root, out = (pathlib.Path(a) for a in sys.argv[1:4])
mac = sys.platform == 'darwin'
exe = '' if mac else '.exe'
home = pathlib.Path.home()
state, config = home / '.local/state/forge/dash', home / '.config/forge/dash'
data = home / '.local/share/forge/dash'
traced = home / 'forge-trace.log'
out.mkdir(parents=True, exist_ok=True)
os.chdir(tempfile.gettempdir())  # Windows would take the checkout's own forge.cmd for npm's
env = {**{k: v for k, v in os.environ.items() if k != 'CI'}, 'FORGE_DASH_RELEASES': str(work / 'releases'), 'FORGE_DASH_CHROME': str(out / 'no-chrome'), 'FORGE_DASH_BROWSER': ''}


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


# ---------------------------------------------------------------- npm's registry and the releases

VERSIONS = ('0.24', '0.25', '0.26')
newest = '0.24'
packed = {}


def pack():
    """what npm has: this checkout under three versions"""
    whole = subprocess.run(['git', '-C', str(root), 'archive', '--format=tar', 'HEAD', 'forge', 'forge.cmd', 'bin', 'SKILL.md', 'VERSION', 'CHANGELOG.md', 'README.md', 'docs', 'LICENSE', 'registry.tsv', 'references', 'scripts', 'ui', 'package.json'], capture_output=True, check=True).stdout
    for version in VERSIONS:
        made = io.BytesIO()
        with tarfile.open(fileobj=io.BytesIO(whole)) as source, tarfile.open(fileobj=made, mode='w:gz') as target:
            for one in source:
                if not one.isfile() or one.name.startswith(('ui/tests', 'ui/tools')): continue
                words = source.extractfile(one).read()
                if one.name == 'VERSION': words = (version + '\n').encode()
                if one.name == 'package.json': words = json.dumps({**json.loads(words), 'version': version + '.0'}).encode(); manifest = json.loads(words)
                one.name, one.size = 'package/' + one.name, len(words)
                target.addfile(one, io.BytesIO(words))
        words = made.getvalue()
        manifest['dist'] = {'tarball': f'http://127.0.0.1:9911/forge-{version}.tgz', 'shasum': hashlib.sha1(words).hexdigest(), 'integrity': 'sha512-' + base64.b64encode(hashlib.sha512(words).digest()).decode()}
        packed[version] = (words, manifest)


class Registry(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.lower().split('?')[0]
        words, kind, code = b'{}', 'application/json', 200
        if match := re.fullmatch(r'/forge-([\d.]+)\.tgz', path): words, kind = packed[match.group(1)][0], 'application/octet-stream'
        elif path.endswith('forge/latest'): words = json.dumps({'version': newest + '.0'}).encode()
        elif path.endswith('forge'): words = json.dumps({'name': '@giamme/forge', 'dist-tags': {'latest': newest + '.0'}, 'versions': {v + '.0': m for v, (_, m) in packed.items()}}).encode()
        else: code = 404
        self.send_response(code); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(words))); self.end_headers(); self.wfile.write(words)

    def do_POST(self): self.send_response(404); self.send_header('Content-Length', '0'); self.end_headers()
    def log_message(self, *_): pass


def releases():
    system, arch = ('darwin', 'arm64') if mac else ('windows', 'amd64')
    for version in VERSIONS:
        at = work / 'releases' / f'v{version}'; at.mkdir(parents=True)
        names = f'forge-dash-{system}-{arch}{exe}', f'forge-dash-window-{system}-{arch}{exe}'
        shutil.copy2(work / f'forge-dash-{version}{exe}', at / names[0]); shutil.copy2(work / f'window-{version}{exe}', at / names[1])
        (at / 'forge-dash-sha256.txt').write_text(''.join(f'{hashlib.sha256((at / n).read_bytes()).hexdigest()}  {n}\n' for n in names))


def forge(*argv, wait=180, quiet=False):
    return run(shutil.which('forge', path=env['PATH']), *argv, wait=wait, quiet=quiet)


# ---------------------------------------------------------------- what the page shows

ROW = """const row = document.querySelector('[data-slot=forge-version]'), asks = [...document.querySelectorAll('[role=alertdialog]')].at(-1), at = document.activeElement;
say({ row: row?.innerText.replace(/\\s+/g, ' '), asks: asks?.innerText.replace(/\\s+/g, ' ').slice(0, 500), keys: at?.innerText?.slice(0, 40) || at?.tagName, hash: location.hash, bar: document.querySelector('footer')?.innerText.replace(/\\s+/g, ' ') })"""


def shows(what, most=60, script=ROW):
    """waits until the page shows it, and answers what the page shows then"""
    begun, last = time.time(), None
    while time.time() - begun < most:
        got = ask_page(script, wait=2)
        if got != 'no answer':
            last = got
            if what(got): return {**got, 'after': round(time.time() - begun, 1)}
        time.sleep(0.15)
    say('it never came; the page has', last)
    return last or {}


def press_enter(what, on):
    """Enter, where the keys are. When they are not on it, the press is made for them, and that is said."""
    got = shows(lambda it: it['keys'].startswith(on), 6)
    if got.get('keys', '').startswith(on): key(ENTER); return
    say(f'{what}: the keys are on {got.get("keys")!r}, not on {on!r}; in front: {front()}')
    ask_page(f"const key = [...document.querySelectorAll('button')].findLast((one) => one.innerText.trim() === {json.dumps(on)}); key?.click(); say(!!key)")


def places():
    """what lies where Forge is"""
    prefix = pathlib.Path(npm_root) / '@giamme'
    def names(at): return sorted(p.name for p in at.iterdir()) if at.is_dir() else 'none'
    say('   the app\'s folder:', *names(data)); say('   npm\'s folder:', *names(prefix))
    say('   programs:', *ours())
    say('   forge', (prefix / 'forge/VERSION').read_text().strip(), '| app and window as in', *(next((v for v in VERSIONS if at.exists() and sha(at) == sha(work / f'{name}-{v}{exe}')), 'none') for at, name in ((data / f'forge-dash{exe}', 'forge-dash'), (data / f'forge-dash-window{exe}', 'window'))))


def sha(path): return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()[:10]


def go(address): ask_page(f'location.hash = {json.dumps(address)}; say(1)')
def is_npm(name): return run(shutil.which('npm', path=env['PATH']), *name, quiet=True, wait=240)


pack(); releases()
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', 9911), Registry).serve_forever, daemon=True).start()
is_npm(['config', 'set', 'registry', 'http://127.0.0.1:9911/', '--location=user'])
npm_root = is_npm(['root', '-g']).stdout.strip()
done = is_npm(['install', '-g', '@giamme/forge@0.24.0']); say('npm brought it:', done.returncode, (done.stdout + done.stderr)[-300:].strip(), '| in', npm_root)
config.mkdir(parents=True, exist_ok=True)
(config / 'prefs.json').write_text('{"setup.done":true,"tour.seen":true,"app.close-noticed":true}')
# What is opened by its icon has the environment of the person's shell, and on Windows that of the desktop.
if mac:
    for name in ('.zprofile', '.bash_profile'):
        with open(home / name, 'a') as file: file.write(f"\nexport FORGE_DASH_RELEASES='{work / 'releases'}'\n")
else: run('setx', 'FORGE_DASH_RELEASES', work / 'releases', quiet=True)
forge('install', quiet=True); forge('setup', '--defaults', quiet=True); forge('dash', 'install', '--yes')
places()


def gone():
    """nothing of Forge runs any more"""
    forge('dash', 'stop', quiet=True); time.sleep(1)
    for line in ours(): run(*(('kill', line.split()[0]) if mac else ('taskkill', '/F', '/PID', line.split()[0])), quiet=True)
    time.sleep(1.5)


def by_icon():
    if mac: run('open', '/Applications/Forge.app', quiet=True)
    else: by_start()


def link():
    """the app's place and its sign-in, which is printed nowhere"""
    said = forge('dash', 'open', '--no-browser', '--keep', quiet=True)
    found = re.search(r'http://127\.0\.0\.1:(\d+)/\?token=([\w-]+)', said.stdout)
    return found.groups() if found else ('', '')


def terminal(words, name):
    """has a program run in one of Forge's terminals, and answers the file that has what it said"""
    import urllib.request
    port, token = link()
    at = pathlib.Path(tempfile.gettempdir()) / f'rights-{name}.txt'; at.unlink(missing_ok=True)
    body = {'command': ['/bin/sh', '-c', f'({words}) > {at} 2>&1; echo "ended with $?" >> {at}; sleep 3'], 'dir': str(home), 'title': name, 'cols': 80, 'rows': 24}
    asked = urllib.request.Request(f'http://127.0.0.1:{port}/app/terminals', json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Forge-Dash-Token': token})
    try: urllib.request.urlopen(asked, timeout=10).read()
    except Exception as why: say('no terminal:', why, getattr(why, 'read', lambda: b'')()[:200])
    return at


def boxes():
    """the system's own questions on the screen: what they say, and where they are"""
    said = run('osascript', '-e', '''tell application "System Events"
  set all to ""
  repeat with one in (every process whose background only is true or name is "UserNotificationCenter")
    if name of one is in {"UserNotificationCenter", "CoreServicesUIAgent", "universalAccessAuthWarn", "SecurityAgent"} then
      repeat with w in windows of one
        set all to all & name of one & ": "
        repeat with t in static texts of w
          set all to all & (value of t as text) & " / "
        end repeat
        repeat with b in buttons of w
          set all to all & "[" & (name of b as text) & "] "
        end repeat
      end repeat
    end if
  end repeat
  return all
end tell''', quiet=True)
    return (said.stdout + said.stderr).strip()[:700]


def allow():
    """says yes to the system's question, as a person does: with the pointer on the key at the right"""
    clicked = run('osascript', '-e', 'tell application "System Events" to tell process "UserNotificationCenter" to click button "Allow" of window 1', quiet=True)
    if clicked.returncode == 0: return 'by its name'
    for line in tell('windows'):
        owner, layer, x, y, w, h = line.rsplit(' ', 5)
        if owner == 'UserNotificationCenter' and int(w) > 200:
            tell(f'move {int(x) + int(w) * 0.72} {int(y) + int(h) - 32}'); tell('down 1'); tell('up 1')
            return f'with the pointer, in {w} x {h}; {clicked.stderr.strip()[-160:]}'
    return 'there is nothing to press: ' + clicked.stderr.strip()[-200:]


def attributed(seconds):
    """in whose name the system asks, by its own log"""
    text = run('log', 'show', '--last', f'{seconds}s', '--info', '--debug', '--style', 'compact', '--predicate', 'subsystem == "com.apple.TCC" AND (eventMessage CONTAINS "AUTHREQ_ATTRIBUTION" OR eventMessage CONTAINS "AUTHREQ_PROMPTING" OR eventMessage CONTAINS "AUTHREQ_RESULT" OR eventMessage CONTAINS "Refusing" OR eventMessage CONTAINS "refusing" OR eventMessage CONTAINS "Failed to match")', quiet=True, wait=100).stdout
    lines = [re.sub(r'^\S+ \S+ +\S+ +tccd\S* +', '', line)[:420] for line in text.splitlines() if 'orge' in line or 'efusing' in line]
    return list(dict.fromkeys(lines))[-8:]


def wants(words, name, most=6):
    """a program in a terminal wants something of the system's: is there a question, in whose name, and what became of it"""
    begun = time.time()
    at = terminal(words, name)
    said = lambda: at.read_text(errors='replace').strip().replace('\n', ' | ')[:300] if at.exists() else ''
    while 'ended with' not in said() and time.time() - begun < most: time.sleep(0.2)
    if 'ended with' in said():
        say(f'{name}: no question, after {time.time() - begun:.1f} s:', said()); return
    say(f'{name}: the system asks:', boxes()); picture(f'{name}-asks', 1100)
    say(f'{name}: allowed', allow())
    begun = time.time()
    while 'ended with' not in said() and time.time() - begun < 12: time.sleep(0.2)
    say(f'{name}: then:', said() or 'nothing')
    for line in attributed(25): say(f'{name}:    ', line)


def who():
    """whom the system holds to account for each of our programs"""
    if not mac: return
    names = {}
    for line in run('ps', '-axo', 'pid=,command=', quiet=True).stdout.splitlines():
        pid, _, command = line.strip().partition(' ')
        names[pid] = command
    for pid, command in names.items():
        if 'forge-dash' in command.split(' ')[0] or 'Forge.app/Contents/MacOS' in command:
            at = (tell(f'answers {pid}') or ['?'])[0]
            say('   answers for', pid, command.split(' --')[0][-60:], '->', at, names.get(at, 'which is gone')[:70])


@part
def by_the_icon():
    """0.24 is opened by its icon"""
    by_icon()
    say('0.24 by its icon:', shows(lambda it: 'Live' in (it.get('bar') or ''), 60)); time.sleep(1.5); say('on the screen:', *on_screen())


@part
def from_its_window():
    """0.25 comes while the window is open: by the keys, from the row in About to the new one, where a hand had put the old one"""
    global newest
    newest = '0.25'
    go('#/settings/about?setting=updates-of-forge'); time.sleep(1)
    if '0.25 is out' not in (shows(lambda it: True).get('row') or ''): press_enter('Check for updates', 'Check for updates')
    say('the row:', shows(lambda it: '0.25 is out' in (it.get('row') or ''), 40))
    press_enter('Update…', 'Update…'); say('it asks:', shows(lambda it: 'forge dash install' in (it.get('asks') or ''), 15))
    press_enter('Update', 'Update')
    got = shows(lambda it: any(word in (it.get('asks') or '') for word in ('is here', 'Failed')), 240); say('it is done:', got); picture('4-done')
    if 'Failed' in (got.get('asks') or ''): return
    key(53); time.sleep(0.6)  # Escape: the question goes, and the window can be taken by its header
    x, y, w, h = windows()[0]; say('it stands at:', *windows())
    drag((x + w - 3, y + h - 3), (-150, -90)); say('made smaller:', *windows())
    drag((x + 400, y + 18), (44, 57)); say('moved:', *windows())
    say('the page:', shows(lambda it: True))
    press_enter('Start again…', 'Start again…'); say('it asks:', shows(lambda it: 'is here' in (it.get('asks') or ''), 10))
    begun = time.time(); film('starts', 7, lambda: press_enter('Start again', 'Start again'))
    say('the new one:', shows(lambda it: 'Forge 0.25' in (it.get('row') or '') and 'Live' in (it.get('bar') or ''), 60), f'{time.time() - begun:.1f} s after the press'); time.sleep(2); picture('6-new'); say('it stands at:', *windows())
    say('on the screen:', *on_screen()); places(); say('in front:', front()); who()


@part
def with_a_password():
    """0.26 comes where npm's folder is an administrator's: the row offers a terminal, which has the line typed in"""
    global newest
    newest = '0.26'
    owned = [npm_root, str(pathlib.Path(npm_root).parents[1] / 'bin')]
    # what sudo keeps of a person's, and where the administrator's npm asks
    for how in ((), ('-H',)): say('sudo', *how, 'has', run('sudo', *how, 'sh', '-c', 'echo "HOME=$HOME PATH=$PATH"; command -v node npm', quiet=True).stdout.strip().replace('\n', ' | ')[:600])
    say('a terminal finds', run(os.environ.get('SHELL', '/bin/zsh'), '-lic', 'type -a node npm forge', quiet=True).stdout.strip().replace('\n', ' | ')[:600])
    run('sudo', '-H', 'env', 'PATH=' + env['PATH'], 'npm', 'config', 'set', 'registry', 'http://127.0.0.1:9911/', '--location=user', quiet=True)
    run('sudo', 'chown', '-R', 'root:wheel', *owned, quiet=True); say('npm\'s folder is now of', run('stat', '-f', '%Su %Sp', npm_root, quiet=True).stdout.strip())
    run('open', '-a', '/Applications/Forge.app', quiet=True); time.sleep(0.5)
    press_enter('Check for updates', 'Check for updates')
    say('the row:', shows(lambda it: '0.26 is out' in (it.get('row') or ''), 40)); picture('7-row')
    say('its line:', ask_page("say([...document.querySelectorAll('[data-slot=forge-version] code')].map((one) => one.innerText).join(' || '))"))
    press_enter('Open a terminal', 'Open a terminal'); time.sleep(3); picture('7-typed'); say('the keys are in:', shows(lambda it: True).get('keys')); say('version before Enter:', (pathlib.Path(npm_root) / '@giamme/forge/VERSION').read_text().strip())
    key(ENTER); say('the page:', shows(lambda it: '0.26 is here' in (it.get('row') or ''), 120)); time.sleep(1); picture('7-ran'); places()
    say('npm\'s folder is still of', run('stat', '-f', '%Su %Sp', npm_root + '/@giamme/forge', quiet=True).stdout.strip(), '| the app\'s folder of', run('stat', '-f', '%Su %Sp', str(data / 'forge-dash'), quiet=True).stdout.strip())
    stood = windows(); key(3, '^c'); time.sleep(3); say('it stood at', *stood, 'and is in full screen now:', full(), *windows()); picture('8-full')
    press_enter('Start again…', 'Start again…'); say('it asks:', shows(lambda it: 'is here' in (it.get('asks') or ''), 10))
    film('full', 9, lambda: press_enter('Start again', 'Start again'))
    say('the new one:', shows(lambda it: 'Forge 0.26' in (it.get('row') or '') and 'Live' in (it.get('bar') or ''), 60)); time.sleep(3); picture('8-new')
    say('in full screen:', full(), *windows()); say('on the screen:', *on_screen()); places(); say('in front:', front())
    # as the green button does it, which Wails does not know of
    run('osascript', '-e', 'tell application "System Events" to tell process "Forge" to set value of attribute "AXFullScreen" of window 1 to false', quiet=True); time.sleep(3)
    say('out of it:', full(), *windows())
    x, y, w, h = windows()[0]; drag((x + w - 3, y + h - 3), (-(w - 200), -(h - 150))); say('as small as it goes:', *windows()); picture('8-small', 1100)
    moved(*stood[0]); say('and back:', *windows())


@part
def a_harness():
    """codex, where npm needs a password: what its page offers, and that it is there by itself once it has come in a terminal"""
    page = "say({ is: document.querySelector('[data-slot=harness]')?.innerText.replace(/\\s+/g, ' ').slice(0, 520) })"
    go('#/library/harnesses'); time.sleep(1.5)
    row = "[...document.querySelectorAll('button, [role=row], tr')].find((one) => one.innerText.trim().startsWith('codex'))"
    got = shows(lambda it: it['row'], 15, f"say({{ row: {row}?.tagName ?? '', page: document.querySelector('main')?.innerText.replace(/\\s+/g, ' ').slice(0, 300) ?? '' }})"); say('its row:', got)
    if not got.get('row'): picture('9-no-row')
    ask_page(f"{row}?.click(); say(1)"); time.sleep(1)
    ask_page("const by = [...document.querySelectorAll('[data-slot=harness] button')].find((one) => one.innerText.trim() === 'npm'); by?.click(); say(!!by)"); time.sleep(0.6)
    say('codex:', ask_page(page)); picture('9-codex')
    made = pathlib.Path(tempfile.mkdtemp()) / 'codex'; (made / 'bin').mkdir(parents=True)
    (made / 'package.json').write_text('{"name":"@openai/codex","version":"0.180.0"}'); (made / 'bin/codex.js').write_text('#!/bin/sh\necho "codex-cli 0.180.0"\n'); (made / 'bin/codex.js').chmod(0o755)
    run('sudo', 'mkdir', '-p', npm_root + '/@openai', quiet=True); run('sudo', 'cp', '-R', made, npm_root + '/@openai/codex', quiet=True)
    run('sudo', 'ln', '-s', '../lib/node_modules/@openai/codex/bin/codex.js', str(pathlib.Path(npm_root).parents[1] / 'bin/codex'), quiet=True)
    say('codex came:', shows(lambda it: 'codex 0.180.0' in (it.get('is') or ''), 30, page))
    run('sudo', 'rm', '-rf', npm_root + '/@openai/codex', str(pathlib.Path(npm_root).parents[1] / 'bin/codex'), quiet=True)
    say('codex went:', shows(lambda it: 'Not installed' in (it.get('is') or ''), 30, page))


@part
def by_its_icon():
    """a folder on the icon of the new one; the window is told to end, and the icon brings it back; then both end, and it brings them"""
    at = home / 'harbour'; at.mkdir(exist_ok=True); (at / 'plan.md').write_text('a plan\n'); run('git', '-C', at, 'init', '-q', quiet=True)
    run('open', '-a', '/Applications/Forge.app', at, quiet=True)
    say('a folder on the icon:', shows(lambda it: 'project' in (it.get('hash') or ''), 20)); picture('9-folder'); say('on the screen:', *on_screen())
    had = ours(); pid = had[0].split()[0]; begun = time.time(); run('kill', pid, quiet=True)
    while any(line.split()[0] == pid for line in ours()) and time.time() - begun < 6: time.sleep(0.05)
    say(f'told to end: {pid} is', 'STILL THERE' if any(line.split()[0] == pid for line in ours()) else 'gone', f'after {time.time() - begun:.1f} s;', forge('dash', 'status', quiet=True).stdout.strip()[:60])
    by_icon(); say('by its icon:', shows(lambda it: 'Live' in (it.get('bar') or ''), 40)); places()
    gone(); say('nothing runs:', *ours()); by_icon()
    say('and from nothing:', shows(lambda it: 'Live' in (it.get('bar') or ''), 60)); time.sleep(1); picture('10-icon'); say('on the screen:', *on_screen()); places(); who()


end, words = log(0); say('the log\n' + words[-3000:])
gone(); picture('11-over', 1100); say('on the screen:', *on_screen())
