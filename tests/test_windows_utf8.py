"""On native Windows forge runs Python in UTF-8 mode: cp1252 lost a planner's reply."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_proc  # noqa: E402

BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'


class Utf8ModeTests(unittest.TestCase):
    def value(self, windows, **extra):
        # A python3 function makes the helper return before it looks for an interpreter.
        script = ('source scripts/forge-lib-env.sh; python3() { :; }; forge_is_windows() { return %d; }; '
                  'forge_ensure_python3; printf %%s "${PYTHONUTF8-unset}"') % (0 if windows else 1)
        env = {k: v for k, v in os.environ.items() if k != 'PYTHONUTF8'}
        done = subprocess.run([BASH, '-c', script], cwd=ROOT, env=dict(env, **extra),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout

    def test_windows_turns_it_on(self):
        self.assertEqual(self.value(True), '1')

    def test_the_users_choice_stays(self):
        self.assertEqual(self.value(True, PYTHONUTF8='0'), '0')

    def test_other_systems_are_left_alone(self):
        self.assertEqual(self.value(False), 'unset')


if __name__ == '__main__':
    unittest.main()
