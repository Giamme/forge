"""cut.py MADE OUT: a computer that has Forge 0.50 from npm and from GitHub, as far as its programs can tell, brings 0.51 from the app,
and is cut off on the way. Nothing in the programs is changed: the names of the two places lead to a stand-in here."""
import base64, json, os, pathlib, re, shutil, signal, subprocess, sys, tempfile, threading, time, traceback, urllib.error, urllib.request

made, out = (pathlib.Path(a).resolve() for a in sys.argv[1:3])
probe = pathlib.Path(__file__).resolve().parent
mac, win = sys.platform == 'darwin', sys.platform == 'win32'
system = 'macOS' if mac else 'Windows' if win else 'Linux'
lab = bool(os.environ.get('LAB'))  # here everything is led there already
home, exe = pathlib.Path.home(), '.exe' if win else ''
state, config, data = home / '.local/state/forge/dash', home / '.config/forge/dash', home / '.local/share/forge/dash'
ctl, ca = out / 'ctl', out / 'ca'
for folder in (ctl, ca): folder.mkdir(parents=True, exist_ok=True)
os.chdir(tempfile.gettempdir())  # Windows would take the checkout's own forge.cmd for npm's
bundle = ca / 'bundle.pem'
env = {**{k: v for k, v in os.environ.items() if k != 'CI'}, 'FORGE_DASH_CHROME': str(out / 'no-chrome'), 'FORGE_DASH_BROWSER': '', 'PYTHONUTF8': '1'}
if not win: env['SSL_CERT_FILE'] = str(bundle)
results = []


def say(*words): print('[cut]', *words, flush=True)


def run(*argv, wait=120, quiet=False, **more):
    begun = time.time()
    done = subprocess.run([str(a) for a in argv], capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=wait, stdin=subprocess.DEVNULL, **{'env': env, **more})
    words = (done.stdout + done.stderr).strip()
    if not quiet: say('$', ' '.join(str(a) for a in argv)[:170], f'-> {done.returncode}, {int((time.time() - begun) * 1000)} ms', *(['\n' + words[:1200]] if words else []))
    return done


def holds(what, right, *more):
    results.append((what, bool(right)))
    say('RIGHT' if right else 'WRONG', what, *more)


def part(steps):
    say('=====', (steps.__doc__ or steps.__name__).strip())
    try: steps()
    except Exception:
        holds(steps.__name__, False, traceback.format_exc()[-1500:])


# ---------------------------------------------------------------- the two places

def certificates():
    ssl = shutil.which('openssl') or r'C:\Program Files\Git\usr\bin\openssl.exe'
    (ca / 'ca.cnf').write_text('[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=A trial\n[v3]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n')
    (ca / 'ext').write_text('subjectAltName=DNS:registry.npmjs.org,DNS:github.com,DNS:release-assets.githubusercontent.com\nextendedKeyUsage=serverAuth\nsubjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\nbasicConstraints=CA:FALSE\n')
    (ca / 'leaf.cnf').write_text('[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=registry.npmjs.org\n')
    for line in ('req -x509 -newkey rsa:2048 -sha256 -nodes -days 20 -config ca.cnf -keyout ca.key -out ca.pem', 'req -newkey rsa:2048 -nodes -config leaf.cnf -keyout leaf.key -out leaf.csr',
                 'x509 -req -sha256 -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 20 -extfile ext -out leaf.pem'):
        done = run(ssl, *line.split(), cwd=ca, quiet=True)
        if done.returncode: say('openssl', line, done.stderr[-500:])
    roots = next((p for p in ('/etc/ssl/certs/ca-certificates.crt', '/etc/ssl/cert.pem') if os.path.exists(p)), None)
    bundle.write_text((pathlib.Path(roots).read_text() if roots else '') + (ca / 'ca.pem').read_text())


def trusted():
    if lab: return
    if mac:
        run('sudo', 'security', 'authorizationdb', 'write', 'com.apple.trust-settings.admin', 'allow', quiet=True)
        run('sudo', 'security', 'add-trusted-cert', '-d', '-r', 'trustRoot', '-k', '/Library/Keychains/System.keychain', ca / 'ca.pem')
    elif win: run('powershell', '-NoProfile', '-Command', f"Import-Certificate -FilePath '{ca / 'ca.pem'}' -CertStoreLocation Cert:\\LocalMachine\\Root | Out-Null", quiet=True)
    else: run('sudo', 'cp', ca / 'ca.pem', '/usr/local/share/ca-certificates/trial.crt', quiet=True); run('sudo', 'update-ca-certificates', quiet=True)


hosts = pathlib.Path(r'C:\Windows\System32\drivers\etc\hosts' if win else '/etc/hosts')
were = hosts.read_text(encoding='utf-8', errors='replace')
NAMES = ('registry.npmjs.org', 'github.com', 'release-assets.githubusercontent.com')


def led(there):
    """whether the names lead to the stand-in"""
    if lab: return
    text = were.rstrip('\n') + '\n' + ''.join(f'127.0.0.1 {n}\n' for n in NAMES if there)
    if win: hosts.write_text(text, encoding='utf-8'); run('ipconfig', '/flushdns', quiet=True); return
    new = out / 'hosts'; new.write_text(text); run('sudo', 'cp', new, hosts, quiet=True)
    if mac: run('sudo', 'dscacheutil', '-flushcache', quiet=True); run('sudo', 'killall', '-HUP', 'mDNSResponder', quiet=True)


standing = None


def stand(up=True):
    """starts the stand-in, or ends it: then nothing answers under the names"""
    global standing
    if standing:
        run(*(() if win or lab else ('sudo',)), *(('taskkill', '/F', '/PID', standing.pid) if win else ('pkill', '-f', 'stand.py ' + str(made))), quiet=True)
        standing.wait(timeout=20); standing = None
    if up:
        standing = subprocess.Popen([*(() if win or lab else ('sudo',)), sys.executable, '-I', str(probe / 'stand.py'), str(made), str(ctl), str(ca)], stdout=open(out / 'stand.log', 'a'), stderr=subprocess.STDOUT)
        time.sleep(2)
        if standing.poll() is not None: raise SystemExit('the stand-in ended at once: ' + (out / 'stand.log').read_text()[-1500:])


def order(name, words=None):
    if words is None: (ctl / name).unlink(missing_ok=True)
    else: (ctl / name).write_text(str(words))


# ---------------------------------------------------------------- Forge on this computer

def npm(*argv, wait=300): return run(shutil.which('npm', path=env['PATH']), *argv, quiet=True, wait=wait)
def forge(*argv, wait=240, quiet=True): return run(shutil.which('forge', path=env['PATH']) or 'forge-is-not-there', *argv, wait=wait, quiet=quiet)


def programs():
    """what of Forge runs, as {pid: its line}: the app, its window, and what the app started"""
    if win:
        text = run('powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.Name) $($_.CommandLine)\" }", quiet=True).stdout
        wanted = re.compile(r'^\d+ (forge-dash(-window)?\.exe|(node|cmd|python\w*)\.exe .*(npm|forge))', re.I)
    else:
        text = run('ps', '-axo', 'pid=,command=', quiet=True).stdout
        wanted = re.compile(r'^\s*\d+ (.*/forge/dash/forge-dash|.*Forge\.app/Contents/MacOS|npm |.*/npm |.*/npm-cli|.*forge_ui)')
    found = {}
    for line in text.splitlines():
        if wanted.search(line) and 'cut.py' not in line and 'stand.py' not in line: pid, _, rest = line.strip().partition(' '); found[int(pid)] = rest[:120]
    return found


def end(pid):
    try: os.kill(pid, signal.SIGTERM if win else signal.SIGKILL)  # on Windows it is an end at once too
    except OSError: pass


def power():
    """everything ends at once, as when a computer loses its power"""
    for _ in range(3):
        for pid in (all := programs()): end(pid)
        if not all: return
        time.sleep(0.5)
    say('still there:', all)


def folder(): return npm_root / '@giamme'
def names(at): return sorted(p.name for p in at.iterdir()) if at.is_dir() else ['none']


def version_of(name):
    at = data / f'{name}{exe}'
    of = [v for v in ('0.50', '0.51') if at.exists() and at.read_bytes() == (made / f'releases/v{v}/{name}-{tail}').read_bytes()]
    return '/'.join(of) or 'none'  # the window of both can be the same to the byte


def places():
    """what lies where Forge is: npm's folder, forge's version, and those of the app and of its window"""
    file = folder() / 'forge/VERSION'
    got = names(folder()), file.read_text().strip() if file.exists() else 'none', version_of('forge-dash'), version_of('forge-dash-window'), [n for n in names(links) if 'forge' in n]
    say('   npm has', *got[0], '| forge', got[1], '| the app', got[2], '| its window', got[3], '| names', *got[4])
    return got


def all_is(version):
    got = places()
    return got[0] == ['forge'] and got[1] == version and all(version in one for one in got[2:4]) and not any(n.startswith('.') for n in got[4])


def link():
    """the app's place and its sign-in, which is printed nowhere"""
    said = forge('dash', 'open', '--no-browser', '--keep')
    found = re.search(r'http://127\.0\.0\.1:(\d+)/\?token=([\w-]+)', said.stdout)
    return found.groups() if found else ('', '')


signed = ('', '')


def ask(path, body=None):
    port, token = signed
    asked = urllib.request.Request(f'http://127.0.0.1:{port}{path}', None if body is None else json.dumps(body).encode(), {'Content-Type': 'application/json', 'X-Forge-Dash-Token': token})
    try: words = urllib.request.urlopen(asked, timeout=60).read().decode()
    except urllib.error.HTTPError as error: return {'http': error.code, 'said': error.read().decode()[:400]}
    return json.loads(words) if words.strip() else {}


def look():
    ask('/app/harnesses/check', {}); time.sleep(0.5)
    for _ in range(150):
        got = ask('/app/harnesses')
        if not got.get('checking'): break
        time.sleep(0.2)
    return {'self': got.get('self'), 'newest': got.get('newest', {}).get('forge'), 'update': got.get('update', {}).get('forge')}


def update(wait=True):
    """presses Update… and yes, and answers how it ended"""
    asked = ask('/app/commands', {'kind': 'harness.update', 'harness': 'forge'})
    if 'id' not in asked: say('it cannot:', asked); return asked
    say('   it runs', ' && '.join(asked.get('steps') or [asked['line']]))
    ask(f"/app/commands/{asked['id']}/run", {'wait': True})
    begun = time.time()
    while wait and time.time() - begun < 300:
        got = ask('/app/commands/' + asked['id'])
        if got.get('state') not in ('running', 'waiting'): break
        time.sleep(0.3)
    if not wait: return asked
    say(f"   {got.get('state')}, exit {got.get('exit')}, after {time.time() - begun:.1f} s; {got.get('detail') or 'no word more'}")
    for one in got.get('output', []):
        if got.get('state') != 'done': say('     ', one['stream'], '>', one['text'].strip()[-700:].replace('\n', '\n        '))
    return got


def aside(most=60):
    """waits until npm has given forge its other name"""
    begun = time.time()
    while not any(n.startswith('.forge-') for n in os.listdir(folder())):
        if time.time() - begun > most: return False
        time.sleep(0.001)
    return True


def windowed(): return [line for line in programs().values() if 'forge-dash-window' in line or 'Forge.app' in line]


def opened(by_icon=False):
    """opens the app as a person does, by its icon or with forge dash open, and signs in"""
    global signed
    if by_icon and mac: run('open', '/Applications/Forge.app')
    elif by_icon and win: os.startfile(next((home / 'AppData/Roaming/Microsoft/Windows/Start Menu/Programs').glob('**/Forge.lnk')))
    elif by_icon or not (mac or win): run(data / 'forge-dash', 'open', '--no-browser', '--keep', quiet=True, wait=60)
    else: forge('dash', 'open', wait=60)
    for _ in range(60):
        if (state / 'server.json').exists() and programs() and shutil.which('forge', path=env['PATH']): break
        time.sleep(0.5)
    time.sleep(1.5)
    signed = link()
    status = ask('/app/status') if signed[0] else {}
    found = status.get('forge') or {}
    say(f"   it is open: forge {found.get('version')} ({found.get('state')}), the app {status.get('version')}, window: {bool(windowed())}")
    return found.get('state') == 'found' and found.get('version'), status.get('version'), bool(windowed())


def fresh():
    """a computer with 0.50 on it, and 0.51 is out"""
    power(); order('newest', '0.50.0'); [order(one) for one in ('stall-npm', 'stall-app', 'no-app')]
    npm('uninstall', '-g', '@giamme/forge')
    for at in folder().glob('.forge-*'): shutil.rmtree(at, ignore_errors=True)
    for at in (data, state): shutil.rmtree(at, ignore_errors=True)
    npm('cache', 'clean', '--force')
    done = npm('install', '-g', '@giamme/forge')
    if done.returncode: say('npm:', done.stdout[-300:], done.stderr[-900:])
    config.mkdir(parents=True, exist_ok=True); (config / 'prefs.json').write_text('{"setup.done":true,"tour.seen":true,"app.close-noticed":true}')
    forge('install'); forge('setup', '--defaults')
    done = forge('dash', 'install', '--yes')
    if done.returncode: say('forge dash install:', done.stderr[-900:])
    order('newest', '0.51.0')


def picture(name, wide=1200):
    try:
        from PIL import ImageGrab
        image = ImageGrab.grab().convert('RGB')
    except Exception as why: say('no picture:', str(why)[:200]); return
    if image.width > wide: image = image.resize((wide, image.height * wide // image.width))
    image.save(out / f'{name}.jpg', quality=80)
    words = base64.b64encode((out / f'{name}.jpg').read_bytes()).decode()
    for i in range(0, len(words), 4000): print(f'P:{name}:{words[i:i + 4000]}')
    print(f'P:{name}:end', flush=True)


def told():
    """what the bell says"""
    return [(n['title'], n.get('meta')) for n in ask('/app/notifications').get('notes', [])]


# ---------------------------------------------------------------- what is tried

def the_update():
    """0.50 brings 0.51 while it is open"""
    fresh(); holds('0.50 is there', all_is('0.50'))
    holds('0.50 opens', opened()[:2] == ('0.50', '0.50'))
    got = look(); say('   ', json.dumps(got['newest']), json.dumps(got['update'])); holds('it knows of 0.51', (got['newest'] or {}).get('version') == '0.51')
    holds('the update ends well', update().get('state') == 'done'); holds('0.51 is there, with the app open', all_is('0.51'))
    time.sleep(2); got = ask('/app/harnesses').get('self') or {}; holds('the open app says that 0.51 comes next', got.get('next') == '0.51', json.dumps(got))
    ask('/app/shutdown', {}); time.sleep(3); power()
    holds('0.51 opens', opened(by_icon=True)[:2] == ('0.51', '0.51')); picture('1-updated')


def no_network():
    """nothing answers"""
    fresh(); opened(); look(); stand(False)
    begun = time.time(); got = update(); say(f'   that took {time.time() - begun:.0f} s')
    holds('it fails, and says that 0.50 is as it was', got.get('state') == 'failed' and got.get('detail') == '0.50 is as it was'); holds('0.50 is there', all_is('0.50'))
    stand(); power(); holds('0.50 opens', opened()[:2] == ('0.50', '0.50'))


def cut_in_the_download():
    """the power goes while the new forge comes"""
    fresh(); opened(); look(); order('stall-npm', 400000); update(wait=False); time.sleep(6 if win else 4)
    power(); order('stall-npm'); holds('0.50 is there', all_is('0.50')); holds('0.50 opens', opened(by_icon=True)[:2] == ('0.50', '0.50'))


def cut_in_the_replacing():
    """the power goes while npm has the old forge aside"""
    fresh(); opened(); look(); cut_when_aside(power)
    say('   as the computer went off:'); places()
    holds('0.50 opens, and is back', opened(by_icon=True)[:2] == ('0.50', '0.50') and all_is('0.50')); say('   the bell:', told()); picture('2-cut')
    holds('the bell says so', ('The update of Forge was cut off', '0.50 is back in its place') in told())
    look(); holds('the next try brings 0.51', update().get('state') == 'done' and all_is('0.51'))


def cut_when_aside(how):
    """npm finds nothing in its cache any more, and the second download stands still: the old one stays aside for as long as it takes"""
    order('stall-npm', 400000)  # what is asked for from now on stands still
    asked = {}

    def go(): asked.update(update(wait=False))
    order('stall-npm'); thread = threading.Thread(target=go); thread.start()
    for _ in range(3000):  # the first step is over
        got = ask('/app/commands/' + asked['id']) if asked.get('id') else {}
        if got.get('step', 0) >= 1 or got.get('state') not in (None, 'prepared', 'running', 'waiting'): break
        time.sleep(0.002)
    order('stall-npm', 400000); shutil.rmtree(cache / '_cacache/content-v2', ignore_errors=True)
    found = aside(30); time.sleep(0.4)
    say('   aside:', found, names(folder()) if folder().is_dir() else '')
    how(); thread.join(timeout=20); order('stall-npm')


def quit_in_the_replacing():
    """somebody quits while npm has the old forge aside"""
    fresh(); opened(); look()

    def leave():
        begun = time.time(); ask('/app/shutdown', {})
        while any('forge-dash' in line and 'window' not in line for line in programs().values()) and time.time() - begun < 30: time.sleep(0.3)
        say(f'   it had ended after {time.time() - begun:.1f} s')
    cut_when_aside(leave)
    holds('0.50 is back before the app is opened again', all_is('0.50')); power(); holds('0.50 opens', opened(by_icon=True)[:2] == ('0.50', '0.50'))
    say('   the last command:', (state / 'commands.jsonl').read_text().splitlines()[-1][:300])


def the_app_alone_ends():
    """the app is killed while npm goes on, as by Force Quit"""
    fresh(); opened(); look(); order('stall-npm'); update(wait=False)
    if aside(60): [end(pid) for pid, line in programs().items() if 'forge-dash' in line and 'npm' not in line and 'forge_ui' not in line]
    time.sleep(6); places(); got = opened(by_icon=True); holds('a forge opens', got[0] in ('0.50', '0.51'), got)
    look(); holds('and the next try brings 0.51 whole', update().get('state') == 'done' and all_is('0.51'))


def from_024():
    """somebody with 0.24, whose own dashboard runs, updates in a terminal"""
    fresh(); power(); npm('uninstall', '-g', '@giamme/forge'); shutil.rmtree(data, ignore_errors=True); shutil.rmtree(state, ignore_errors=True)
    done = npm('install', '-g', '@giamme/forge@0.24.0'); say('   0.24:', done.returncode, (done.stdout + done.stderr)[-300:])
    forge('install'); forge('ui', 'open', '--no-browser', quiet=False, wait=60)
    order('newest', '0.50.0'); done = npm('install', '-g', '@giamme/forge@latest'); say('   npm, with 0.24 at work:', done.returncode, (done.stdout + done.stderr).strip()[-900:])
    if done.returncode: forge('ui', 'stop', quiet=False, wait=60); done = npm('install', '-g', '@giamme/forge@latest'); say('   npm, once it is stopped:', done.returncode, (done.stdout + done.stderr).strip()[-600:])
    forge('install'); forge('dash', 'install', '--yes', quiet=False); holds('0.24 became 0.50', all_is('0.50'))
    holds('0.50 opens', opened()[:2] == ('0.50', '0.50')); forge('ui', 'stop', wait=60)


def with_a_password():
    """npm's folder is an administrator's"""
    if win: say('   not on Windows'); return
    fresh(); opened(); own = f'{os.getuid()}:{os.getgid()}'
    if os.getuid() == 0: say('   not as root'); return
    run('sudo', 'chown', '-R', 'root', npm_root, links, quiet=True); run('sudo', 'chmod', '-R', 'go-w', npm_root, links, quiet=True)
    try:
        got = look()['update'] or {}; manual = got.get('manual') or {}; say('   ', json.dumps(got))
        holds('the app runs nothing of it itself, and has the line for a terminal', 'sudo -H' in manual.get('copy', '') and not got.get('lines'))
        run('bash', '-c', manual.get('copy') or 'false'); holds('0.51 is there', all_is('0.51'))
        for _ in range(40):
            got = ask('/app/harnesses').get('self') or {}
            if got.get('next') == '0.51': break
            time.sleep(0.5)
        holds('the open app notices it', got.get('next') == '0.51', json.dumps(got))
    finally: run('sudo', 'chown', '-R', own, npm_root, links, quiet=True)


tail = {'darwin': 'darwin-arm64', 'win32': 'windows-amd64.exe'}.get(sys.platform, 'linux-amd64')
certificates()
(home / '.npmrc').write_text(f'cafile={bundle.as_posix()}\nfetch-retries=1\nfetch-retry-mintimeout=500\n')
trusted(); order('newest', '0.50.0'); led(True); stand()
try:
    npm_root = pathlib.Path(npm('root', '-g').stdout.strip()); prefix = pathlib.Path(npm('prefix', '-g').stdout.strip()); links = prefix if win else prefix / 'bin'
    cache = pathlib.Path(npm('config', 'get', 'cache').stdout.strip())
    say(system, '| npm', npm('--version').stdout.strip(), '| keeps packages in', npm_root, '| Python', sys.version.split()[0])
    if mac:
        for name in ('.zprofile', '.bash_profile'):  # what is opened by its icon has the environment of the person's shell
            with open(home / name, 'a') as file: file.write(f"\nexport SSL_CERT_FILE='{bundle}'\nexport PATH='{prefix}/bin':\"$PATH\"\n")
    wanted = sys.argv[3:]
    for steps in (the_update, no_network, cut_in_the_download, cut_in_the_replacing, quit_in_the_replacing, the_app_alone_ends, from_024, with_a_password):
        if not wanted or steps.__name__ in wanted: part(steps)
finally:
    power(); stand(False); led(False)
say('=====', sum(right for _, right in results), 'right,', sum(not right for _, right in results), 'wrong', *(f'\n   WRONG: {what}' for what, right in results if not right))
