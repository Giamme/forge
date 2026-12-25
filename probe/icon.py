"""icon.py PROGRAM FIRST SECOND ROOT OUT: what a person meets who has Forge among the programs of a Mac or of Windows, on the real
places of a machine that nobody lives on. FIRST and SECOND are two builds of the app's window: the second one is an update."""
import base64, hashlib, json, os, pathlib, plistlib, shutil, signal, subprocess, sys, time

program, first, second, root, out = sys.argv[1], *(pathlib.Path(a) for a in sys.argv[2:6])
mac = sys.platform == 'darwin'
home = pathlib.Path.home()
state, config = home / '.local/state/forge/dash', home / '.config/forge/dash'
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


def press(what, *argv):
    """presses the icon, and says when a window is there, and its page"""
    begun = time.time()
    since = lambda: int((time.time() - begun) * 1000)
    if argv: started = subprocess.Popen([str(a) for a in argv], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    else: started = None; os.startfile(at)
    done = shown = up = None
    while since() < 40000 and not (shown and up):
        if started and done is None and started.poll() is not None: done = since()
        if not shown and windows(): shown = since()
        if not up and (state / 'window.json').exists(): up = since()
        time.sleep(0.01)
    said = started.communicate()[0].strip() if started and started.poll() is not None else ''
    say(f'{what}: the press answered after {done} ms, a window after {shown} ms, its page after {up} ms', said)
    time.sleep(1.5)
    say('   programs:', *ours())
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
run(program, 'icon', env=env) if os.environ.get('FIRST') else None
begun = time.time()
run(program, 'open', env=env, quiet=True)
say(f'forge dash open, the first time: {int((time.time() - begun) * 1000)} ms;', 'windows', windows())
time.sleep(2)
say('programs:', *ours())

if mac:
    app = pathlib.Path('/Applications/Forge.app')

    def dock():
        """where the Dock says that Forge is"""
        kept = plistlib.loads(subprocess.run(['defaults', 'export', 'com.apple.dock', '-'], capture_output=True).stdout)
        return [(one['tile-data'].get('file-label'), one['tile-data']['file-data'].get('_CFURLString'), len(one['tile-data'].get('book', b''))) for one in kept.get('persistent-apps', []) if 'Forge' in str(one['tile-data'].get('file-data'))]

    run('ls', '-ld', '/Applications'); run('id', '-Gn')
    # The person keeps it in the Dock while it is still in the state folder.
    tile = f'<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://{state}/Forge.app/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict><key>tile-type</key><string>file-tile</string></dict>'
    run('defaults', 'write', 'com.apple.dock', 'persistent-apps', '-array', tile, quiet=True)
    run('killall', 'Dock', quiet=True); time.sleep(5)
    say('the Dock has', dock())
    where = run(program, 'icon', env=env)
    run('ls', '-la', '/Applications/Forge.app/Contents/MacOS', state)
    run('codesign', '-dv', app); run('xattr', '-lr', app)
    time.sleep(3)
    say('the Dock has', dock())
    press('pressed while a window is open', 'open', app)
    picture('open')
    say('the Dock, clicked:', run('osascript', '-e', 'tell application "System Events" to tell process "Dock" to click UI element "Forge" of list 1', quiet=True))
    stop()
    press('nothing runs', 'open', app)
    stop()
    press('nothing runs, by its name', 'open', '-a', 'Forge')
    leave()
    press('the app runs, its window is closed', 'open', app)
    end, words = log(0)
    say('the log so far\n' + words)
    # what one sees of it
    run('open', '-R', app); time.sleep(3); picture('finder')
    run('osascript', '-e', 'tell application "Finder" to close every window', quiet=True)
    if run('open', '-a', 'Apps', quiet=True).returncode: run('open', '-a', 'Launchpad')
    time.sleep(4); picture('apps')
    for code in (3, 31, 15, 5, 14): tell(f'key {code}')
    time.sleep(3); picture('apps-forge')
    tell('key 53'); time.sleep(0.5); tell('key 53'); time.sleep(1)
    # updates
    inside = app / 'Contents/MacOS/Forge'
    stop(); say('the bundle has', sha(inside)); update(second)
    press('an update came, and the icon is pressed', 'open', app); say('the bundle has', sha(inside))
    end, words = log(end); say('the log\n' + words)
    stop(); update(first)
    begun = time.time(); run(program, 'open', env=env, quiet=True); say(f'an update came, and forge dash open: {int((time.time() - begun) * 1000)} ms; the bundle has', sha(inside)); time.sleep(1.5); say('programs:', *ours())
    update(second); run(program, 'icon', '--once', env=env); say('an update came while a window is open, and forge dash icon --once: the bundle has', sha(inside))
    end, words = log(end); say('the log\n' + words)
    # the icon in the Dock, after the Dock began anew
    stop(); run('killall', 'Dock', quiet=True); time.sleep(5); say('the Dock has', dock())
    begun = time.time()
    run('osascript', '-e', 'tell application "System Events" to tell process "Dock" to click UI element "Forge" of list 1')
    while not windows() and time.time() - begun < 30: time.sleep(0.05)
    say(f'the Dock, pressed with nothing running: a window after {int((time.time() - begun) * 1000)} ms'); time.sleep(2); picture('dock')
    # out again
    run(program, 'icon', '--remove', env=env); run('ls', '-la', state); say('the Dock has', dock())
    leave(); press('taken out, the app runs, opened by its name', 'open', '-a', 'Forge')
    run(program, 'icon', '--json', env=env); stop()
    run('/bin/bash', '-c', "sudo log show --last 12m --style compact --predicate '(subsystem == \"com.apple.TCC\" AND (eventMessage CONTAINS \"AppBundles\" OR eventMessage CONTAINS \"giamme\")) OR (process == \"syspolicyd\" AND eventMessage CONTAINS \"Forge\")' | cut -c1-420 | tail -40", wait=120)
else:
    at = json.loads(run(program, 'icon', '--json', env=env).stdout)['at']
    run('powershell', '-NoProfile', '-Command', f"$s = (New-Object -ComObject WScript.Shell).CreateShortcut('{at}'); $s | Format-List TargetPath, Arguments, IconLocation, Description, WorkingDirectory")
    press('pressed while a window is open'); picture('open')
    stop(); press('nothing runs')
    stop(); press('nothing runs, again')
    leave(); press('the app runs, its window is closed')
    end, words = log(0); say('the log so far\n' + words)
    leave()
    u.keybd_event(0x5B, 0, 0, 0); u.keybd_event(0x5B, 0, 2, 0); time.sleep(4); picture('start')
    for letter in 'FORGE': u.keybd_event(ord(letter), 0, 0, 0); u.keybd_event(ord(letter), 0, 2, 0); time.sleep(0.1)
    time.sleep(4); picture('start-forge')
    u.keybd_event(0x1B, 0, 0, 0); u.keybd_event(0x1B, 0, 2, 0); time.sleep(1)
    subprocess.Popen(['explorer.exe', 'shell:AppsFolder']); time.sleep(5); picture('programs')
    stop(); update(second); press('an update came, and the icon is pressed')
    run(program, 'icon', '--once', env=env)
    run(program, 'icon', '--remove', env=env); say('it is there:', os.path.exists(at))
    stop()
