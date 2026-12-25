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


begun = time.time()
run(program, 'open', env=env, quiet=True)
say(f'forge dash open, the first time: {int((time.time() - begun) * 1000)} ms;', 'windows', windows())
time.sleep(2)
say('programs:', *ours())

if mac:
    app = pathlib.Path('/Applications/Forge.app')
    pressed = ['open', app]

    def dock():
        """where the Dock says that Forge is"""
        kept = plistlib.loads(subprocess.run(['defaults', 'export', 'com.apple.dock', '-'], capture_output=True).stdout)
        return [(one['tile-data'].get('file-label'), one['tile-data']['file-data'].get('_CFURLString'), len(one['tile-data'].get('book', b''))) for one in kept.get('persistent-apps', []) if 'Forge' in str(one['tile-data'].get('file-data'))]

    def shown_in_dock():
        return run('osascript', '-e', 'tell application "System Events" to tell process "Dock" to get name of every UI element of list 1', quiet=True).stdout.strip()

    def click_dock():
        begun = time.time()
        said = run('osascript', '-e', 'tell application "System Events" to tell process "Dock" to click (first UI element of list 1 whose name contains "Forge")', quiet=True)
        while not windows() and time.time() - begun < 20: time.sleep(0.05)
        say(f'the Dock, pressed: a window after {int((time.time() - begun) * 1000)} ms', (said.stdout + said.stderr).strip()); time.sleep(2.5)
        say('   windows:', len(windows()), 'programs:', *ours())

    @part
    def the_dock():
        # The person keeps it in the Dock while it is still in the state folder, and the Dock makes its own mark of it.
        tile = f'<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://{state}/Forge.app/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict><key>tile-type</key><string>file-tile</string></dict>'
        run('defaults', 'write', 'com.apple.dock', 'persistent-apps', '-array', tile, quiet=True)
        run('killall', 'Dock', quiet=True); time.sleep(5)
        say('the Dock has', dock(), '| it shows', shown_in_dock())
        run(program, 'icon', env=env)
        run('ls', '-la', state)
        time.sleep(2)
        stop(); run('killall', 'Dock', quiet=True); time.sleep(5)
        say('Forge has moved, and the Dock began anew. It has', dock(), '| it shows', shown_in_dock()); picture('dock-moved')
        click_dock(); say('it has', dock(), '| it shows', shown_in_dock()); picture('dock-pressed')
        stop(); update(second); run(program, 'icon', '--once', env=env, quiet=True)
        run('killall', 'Dock', quiet=True); time.sleep(5)
        say('after an update and once more anew. It has', dock(), '| it shows', shown_in_dock())
        click_dock(); say('it shows', shown_in_dock()); picture('dock-updated')

    @part
    def the_times():
        stop(); press('nothing runs', *pressed)
        stop(); press('nothing runs, again', *pressed)
        leave(); press('the app runs, its window is closed', *pressed)
        stop(); press('pressed twice, 0.1 s apart', *pressed, twice=100)

    @part
    def in_front():
        run('open', '-a', 'TextEdit'); time.sleep(3); say('in front:', front())
        run(*pressed); time.sleep(1.2); say('pressed while its window is open. In front:', front(), 'windows:', len(windows()))
        run('open', '-a', 'TextEdit'); time.sleep(1.5); say('in front:', front())
        run(program, 'open', env=env); time.sleep(1.2); say('forge dash open. In front:', front(), 'windows:', len(windows()))
        run('osascript', '-e', 'tell application "System Events" to set value of attribute "AXMinimized" of window 1 of process "Forge" to true'); time.sleep(2); say('minimised, windows:', len(windows()))
        run(*pressed); time.sleep(1.5); say('pressed. windows:', len(windows()), 'in front:', front())

    @part
    def the_page():
        page_ends()
        stop(); press('after that', *pressed)

    @part
    def a_slow_shell():
        stop()
        shell = run('dscl', '.', '-read', f'/Users/{os.environ["USER"]}', 'UserShell', quiet=True).stdout.split()[-1]
        kept = {}
        for name in ('.bash_profile', '.zprofile'):
            path = home / name; kept[path] = path.read_bytes() if path.exists() else None
            with open(path, 'ab') as file: file.write(b'\nsleep 4\n')
        say('the shell is', shell, 'and takes 4 s now')
        begun = time.time(); start_icon(*pressed)
        while not windows() and time.time() - begun < 20: time.sleep(0.02)
        say(f'a window after {int((time.time() - begun) * 1000)} ms'); picture('opening-1'); time.sleep(1.6); picture('opening-2'); time.sleep(6); picture('opening-3')
        for path, had in kept.items(): path.write_bytes(had) if had is not None else path.unlink()

    @part
    def no_app():
        stop(); no_program()
        end, words = log(0); say('the log\n' + words[-3000:])

    @part
    def traces():
        stop(); update(third); run(program, 'icon', '--once', env=env, quiet=True)
        for n in range(4): press(f'traced {n}', *pressed); stop()
        press('traced, the app runs', *pressed); leave(); press('traced, the app runs, again', *pressed); leave()
        stop(); update(first); press('traced, an update came', *pressed)
        stop()

else:
    pressed = []
    at = json.loads(run(program, 'icon', '--json', env=env).stdout)['at']
    @part
    def the_times():
        stop(); press('nothing runs', shot='opening-1')
        stop(); press('nothing runs, again')
        leave(); press('the app runs, its window is closed')
        stop(); press('pressed twice, 0.1 s apart', twice=100)
        stop(); press('pressed twice, at once', twice=1)

    @part
    def in_front():
        subprocess.Popen(['notepad.exe']); time.sleep(3); say('in front:', front())
        by_start(); time.sleep(2); say('opened from the Start menu while its window is open. In front:', front(), 'windows:', len(windows())); picture('front')
        pads = handles(lambda name, of: of == 'notepad.exe')
        if pads: click_title(pads[0])
        say('in front:', front())
        console = subprocess.Popen(f'cmd /c "pause & "{program}" open"', env=env, creationflags=0x10); time.sleep(2)
        consoles = handles(lambda name, of: name in ('ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS'))
        say('consoles:', len(consoles), 'in front:', front())
        if consoles and front() not in ('conhost.exe', 'cmd.exe', 'windowsterminal.exe', 'openconsole.exe'): click_title(consoles[-1]); say('clicked. In front:', front())
        key(0x20); time.sleep(3); say('forge dash open in a console while the window is open. In front:', front(), 'windows:', len(windows()), 'it ended with', console.poll()); picture('front-console')
        ones = handles(lambda name, of: of == 'forge-dash-window.exe')
        if ones: u.ShowWindow(ones[0], 6); time.sleep(1); say('minimised:', bool(u.IsIconic(ones[0])), 'in front:', front())
        by_start(); time.sleep(2); say('opened from the Start menu. Minimised:', bool(ones and u.IsIconic(ones[0])), 'in front:', front())

    @part
    def the_page():
        page_ends()
        stop(); no_program()
        end, words = log(0); say('the log\n' + words[-3000:])

    @part
    def no_webview():
        stop(); empty = out / 'empty'; empty.mkdir(exist_ok=True)
        os.environ['WEBVIEW2_BROWSER_EXECUTABLE_FOLDER'] = str(empty)
        more = grown(state / 'window.log'); start_icon(); time.sleep(12); picture('no-webview'); say('without WebView2. In front:', front(), 'programs:', *ours()); say('the log\n' + more()[-1500:])
        del os.environ['WEBVIEW2_BROWSER_EXECUTABLE_FOLDER']

    @part
    def traces():
        stop(); update(third)
        for n in range(4): press(f'traced {n}'); stop()
        press('traced, the app runs'); leave(); press('traced, the app runs, again'); leave()
        stop(); run(program, 'icon', '--remove', env=env); say('it is there:', os.path.exists(at))

