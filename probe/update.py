"""update.py WORK ROOT OUT: Forge is updated from its own window, on the real places of a machine that nobody lives on. WORK has three
versions of the app and of its window. npm is the real one, with a stand-in registry; the releases are a folder."""
import base64, hashlib, http.server, io, json, os, pathlib, re, shutil, signal, subprocess, sys, tarfile, tempfile, threading, time, traceback

work, root, out = (pathlib.Path(a) for a in sys.argv[1:4])
mac = sys.platform == 'darwin'
exe = '' if mac else '.exe'
home = pathlib.Path.home()
state, config = home / '.local/state/forge/dash', home / '.config/forge/dash'
data = home / '.local/share/forge/dash'
traced = pathlib.Path(tempfile.gettempdir()) / 'forge-trace.log'
out.mkdir(parents=True, exist_ok=True)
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
forge('install', quiet=True); forge('dash', 'install', '--yes')
places()


@part
def from_its_window():
    """0.25 comes while the window is open: by the keys, from the row in About to the new one"""
    global newest
    newest = '0.25'
    begun = time.time()
    done = forge('dash', 'open', quiet=True); say('open:', done.returncode, (done.stdout + done.stderr).split('http')[0].strip()[-200:])
    shows(lambda it: True, 60); time.sleep(2)
    go('#/settings/about?setting=updates-of-forge')
    say('the row:', shows(lambda it: '0.25 is out' in (it.get('row') or ''), 40))
    time.sleep(1); picture('1-out')
    press_enter('Update…', 'Update…'); say('it asks:', shows(lambda it: 'forge dash install' in (it.get('asks') or ''), 15)); picture('2-asks')
    press_enter('Update', 'Update'); time.sleep(1.5); picture('3-runs')
    got = shows(lambda it: any(word in (it.get('asks') or '') for word in ('is here', 'Failed')), 240); say('it is done:', got); picture('4-done')
    if 'Failed' in (got.get('asks') or ''): return
    places()
    more = grown(traced); begun = time.time()
    press_enter('Start again', 'Start again')
    time.sleep(0.6); picture('5-goes')
    say('the new one:', shows(lambda it: 'Forge 0.25' in (it.get('row') or ''), 60), f'{time.time() - begun:.1f} s after the press'); time.sleep(2); picture('6-new')
    places(); say('in front:', front())
    say(forge('dash', 'status', quiet=True).stdout.strip()[:300])


@part
def from_a_terminal():
    """0.26 comes in a terminal while the window of 0.25 is open, and then `forge dash open`"""
    global newest
    newest = '0.26'
    time.sleep(3)
    done = is_npm(['install', '-g', '@giamme/forge@latest']); say('npm in a terminal:', done.returncode, (done.stdout + done.stderr)[-300:].strip())
    forge('dash', 'install', '--yes')
    places()
    say('the page:', shows(lambda it: '0.26' in (it.get('row') or ''), 25)); picture('7-page')
    done = forge('dash', 'open', quiet=True); say('open:', done.returncode, (done.stdout + done.stderr).split('http')[0].strip()[-300:])
    say('the new one:', shows(lambda it: 'Forge 0.26' in (it.get('row') or ''), 60)); time.sleep(2); picture('8-new')
    places(); say('in front:', front())


@part
def by_its_icon():
    """the window and the app end, and the icon opens the newest one"""
    forge('dash', 'stop', quiet=True); time.sleep(3); say('after the end:', *ours())
    if mac:
        app = pathlib.Path('/Applications/Forge.app')
        run('codesign', '--verify', '--strict', '--verbose', app); run('open', app, quiet=True)
    else: by_start()
    say('by its icon:', shows(lambda it: True, 60)); time.sleep(1); picture('9-icon'); places()


end, words = log(0); say('the log\n' + words[-3000:])
forge('dash', 'stop', quiet=True); time.sleep(1)

if mac:
    page = out / 'gl.html'
    page.write_text('''<!doctype html><title>GL</title><body style="background:#222;color:#ddd;font:14px system-ui"><p>five WebGL canvases and a plain one</p><script>
const kinds = [['webgl2', {}], ['webgl2', { antialias: false }], ['webgl2', { alpha: false }], ['webgl2', { preserveDrawingBuffer: true }], ['webgl', {}], ['2d', {}]], all = [];
for (const [kind, how] of kinds) { const c = document.createElement('canvas'); c.width = c.height = 120; c.style.margin = '6px'; document.body.append(c); const x = c.getContext(kind, how); all.push([kind, c, x]);
  const draw = () => { if (kind === '2d') { x.fillStyle = '#40a0ff'; x.fillRect(0, 0, 120, 120) } else { x.clearColor(1, .5, .1, 1); x.clear(x.COLOR_BUFFER_BIT) } requestAnimationFrame(draw) }; draw() }
window.seen = () => { const copy = document.createElement('canvas'); copy.width = copy.height = 120; const to = copy.getContext('2d'); return document.visibilityState + ' ' + all.map(([kind, c, x]) => { if (kind !== '2d') { x.clearColor(1, .5, .1, 1); x.clear(x.COLOR_BUFFER_BIT) } to.clearRect(0, 0, 120, 120); to.drawImage(c, 0, 0); return kind + ' ' + [...to.getImageData(60, 60, 1, 1).data] }).join(' | ') }
</script>''')

    @part
    def the_canvases():
        """a plain window of Apple's own web view, in five ways"""
        for name, tree, more in (('plain', 'YES', []), ('older-drawing', 'NO', []), ('clear', 'YES', ['clear']), ('in-the-page', 'YES', ['inpage'])):
            shown = subprocess.Popen([os.environ['GL'], str(page), '7', *more, '-WebKit2UseRemoteLayerTreeDrawingArea', tree], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            time.sleep(4.5); picture(f'gl-{name}'); say(f'gl {name}:', shown.communicate(timeout=30)[0].strip()[:600])
