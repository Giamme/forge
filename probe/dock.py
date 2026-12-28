"""Does the browser that forge opens show itself to the person: in the Dock, or in front of what they work in?"""
import subprocess
import sys
import time

sys.path.insert(0, 'scripts')
from forge_browser import Browser, find_browser  # noqa: E402


def say(*command):
    return subprocess.run(command, capture_output=True, text=True).stdout.strip()


def shown(title):
    front = say('lsappinfo', 'info', '-only', 'name', say('lsappinfo', 'front'))
    print(f'== {title}: in front {front!r}, visible: {say("lsappinfo", "visibleProcessList")!r}')
    name = None
    for line in say('lsappinfo', 'list').splitlines():
        if line[:1].strip() or ' ASN:' in line:
            name = line.strip()
        if name and ('Chrome' in name or 'Edge' in name) and ('type=' in line or 'pid = ' in line or 'ApplicationType' in line):
            print('  ', name, '|', line.strip()[:200])


shown('before')
path = find_browser()
print(path)
browser = Browser(path)
for wait in (0.2, 1, 2):
    time.sleep(wait)
    shown(f'with forge\'s browser after {wait} s')
browser.close()
time.sleep(1)
shown('after')
plain = subprocess.Popen([path, '--user-data-dir=/tmp/plain-profile', '--no-first-run', '--use-mock-keychain', 'about:blank'],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(4)
shown('a usual one, to compare')
plain.terminate()
