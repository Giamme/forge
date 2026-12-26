"""On native Windows forge runs Python in UTF-8 mode: cp1252 lost a planner's reply."""
from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_proc  # noqa: E402
import forge_utf8  # noqa: E402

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


class StartedByAnAgentTests(unittest.TestCase):
    """`python3 <skill_dir>/scripts/...`: no shell script of forge's came before, so the command sees to it itself."""

    def again(self, system='nt', utf8=0, **env):
        """The command that a script started with `prompt →` goes on as; none where it stays as it is."""
        begun = []
        with mock.patch.object(forge_utf8, 'os', SimpleNamespace(name=system, environ=dict(MINE='kept', **env))), \
                mock.patch.object(forge_utf8, 'sys', SimpleNamespace(flags=SimpleNamespace(utf8_mode=utf8), executable='py', argv=['it.py', 'prompt', '→'])), \
                mock.patch.object(forge_proc, 'exec_or_exit', lambda argv, env: begun.append((argv, env))):
            forge_utf8.again()
        return begun

    def test_it_goes_on_in_utf_8(self):
        self.assertEqual(self.again(), [(['py', 'it.py', 'prompt', '→'], {'MINE': 'kept', 'PYTHONUTF8': '1'})])

    def test_it_stays_where_nothing_is_to_be_done(self):
        self.assertEqual([self.again(utf8=1), self.again(PYTHONUTF8='0'), self.again('posix')], [[], [], []])

    def test_every_command_of_the_references_does_so(self):
        told = set()
        for page in (ROOT / 'SKILL.md', *sorted((ROOT / 'references').glob('*.md'))):
            told |= set(re.findall(r'python3 <skill_dir>/scripts/([\w-]+\.py)', page.read_text(encoding='utf-8')))
        self.assertIn('forge-planner.py', told)
        self.assertEqual([name for name in sorted(told) if '\n    forge_utf8.again()\n' not in (SCRIPTS / name).read_text(encoding='utf-8')], [])


if __name__ == '__main__':
    unittest.main()
