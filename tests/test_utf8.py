"""Letters on Windows (scripts/forge_utf8.py): forge's own Python goes by UTF-8, and what is the person's own does not notice."""
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_proc  # noqa: E402
import forge_utf8  # noqa: E402

NAMES = ('PYTHONUTF8', forge_utf8.MARK)
SHOW = 'printf "%s|%s\\n" "${PYTHONUTF8-none}" "${_FORGE_UTF8-none}"'


def environment(**wanted) -> dict:
    return {**{name: value for name, value in os.environ.items() if name not in NAMES}, **wanted}


class ShellTests(unittest.TestCase):
    def said(self, script: str, system: str = 'msys', **env) -> list:
        done = subprocess.run(forge_proc.bash_cmd('-c', f'OSTYPE={system}; . "$1"; {script}', 'forge', (SCRIPTS / 'forge-lib-env.sh').as_posix()),
                              capture_output=True, text=True, env=environment(**env))
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout.split()

    def test_what_forge_starts_on_windows_goes_by_utf_8_and_what_is_the_persons_as_they_have_it(self):
        self.assertEqual(self.said(f'forge_ensure_python3; {SHOW}; (forge_their_env; {SHOW}); {SHOW}'), ['1|1', 'none|none', '1|1'])
        # A script that forge started, and forge started by a harness in a run.
        self.assertEqual(self.said(f'forge_ensure_python3; {SHOW}; forge_their_env; {SHOW}', PYTHONUTF8='1', _FORGE_UTF8='1'), ['1|1', 'none|none'])

    def test_a_persons_own_setting_stands(self):
        for theirs in '01':
            self.assertEqual(self.said(f'forge_ensure_python3; {SHOW}; forge_their_env; {SHOW}', PYTHONUTF8=theirs), [f'{theirs}|none'] * 2)

    def test_elsewhere_nothing_changes(self):
        for system in ('linux-gnu', 'darwin25'):
            self.assertEqual(self.said(f'forge_ensure_python3; {SHOW}; forge_their_env; {SHOW}', system), ['none|none'] * 2)


class PythonTests(unittest.TestCase):
    def again(self, system: str = 'nt', utf8: int = 0, **env) -> list:
        """The commands that a script started with `prompt →` goes on as."""
        begun = []
        with mock.patch.object(forge_utf8, 'os', SimpleNamespace(name=system, environ=environment(**env))), \
                mock.patch.object(forge_utf8, 'sys', SimpleNamespace(flags=SimpleNamespace(utf8_mode=utf8), executable='py', argv=['it.py', '→'])), \
                mock.patch.object(forge_proc, 'exec_or_exit', lambda argv, env: begun.append((argv, {name: env.get(name) for name in NAMES}))):
            forge_utf8.again()
        return begun

    def test_a_command_that_a_harness_starts_goes_on_in_utf_8(self):
        self.assertEqual(self.again(), [(['py', 'it.py', '→'], {'PYTHONUTF8': '1', forge_utf8.MARK: '1'})])
        self.assertEqual([self.again(utf8=1), self.again(PYTHONUTF8='0'), self.again('posix')], [[], [], []])

    def test_every_command_that_the_references_have_a_harness_start_does_so(self):
        told = set()
        for page in (ROOT / 'SKILL.md', *sorted((ROOT / 'references').glob('*.md'))):
            told |= set(re.findall(r'python3 <skill_dir>/scripts/([\w-]+\.py)', page.read_text(encoding='utf-8')))
        self.assertIn('forge-planner.py', told)
        self.assertEqual([name for name in sorted(told) if '\n    forge_utf8.again()\n' not in (SCRIPTS / name).read_text(encoding='utf-8')], [])

    def test_a_harness_and_a_verify_command_have_the_persons_environment(self):
        with mock.patch.dict(os.environ, environment(PYTHONUTF8='1', _FORGE_UTF8='1', MINE='kept'), clear=True):
            theirs = forge_utf8.theirs()
        self.assertEqual([theirs.get(name) for name in (*NAMES, 'MINE')], [None, None, 'kept'])
        with mock.patch.dict(os.environ, environment(PYTHONUTF8='1'), clear=True):
            self.assertIsNone(forge_utf8.theirs())   # their own setting

    @unittest.skipUnless(os.name == 'nt', "the guard of Windows, which stays beside what it starts")
    def test_the_guard_gives_it_back(self):
        show = 'import os; print(os.environ.get("PYTHONUTF8"), os.environ.get("_FORGE_UTF8"))'
        for env, said in (({'PYTHONUTF8': '1', '_FORGE_UTF8': '1'}, 'None None'), ({'PYTHONUTF8': '0'}, '0 None')):
            done = subprocess.run([sys.executable, str(SCRIPTS / 'forge-guard.py'), 'session', '--', sys.executable, '-c', show],
                                  capture_output=True, text=True, env=environment(**env))
            self.assertEqual((done.returncode, done.stdout.strip()), (0, said), done.stderr)


if __name__ == '__main__':
    unittest.main()
