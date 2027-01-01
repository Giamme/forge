"""Tests for cross-platform shell helpers, Windows entrypoints/shims, and MSYS path preservation."""
from __future__ import annotations

import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
ENV_LIB = SCRIPTS / 'forge-lib-env.sh'

if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))
import forge_posix  # noqa: E402
import forge_proc  # noqa: E402
import forge_registry  # noqa: E402


def _find_bash() -> str | None:
    if os.name != 'nt':
        return shutil.which('bash')
    return forge_proc.bash_executable()


class WindowsEnvTests(unittest.TestCase):
    """forge-lib-env.sh, MSYS path normalization, and Windows installer helpers."""

    def setUp(self) -> None:
        self.bash = _find_bash()
        if not self.bash:
            self.skipTest('Git Bash not available')
        self.dir = tempfile.TemporaryDirectory()
        self.tmp = Path(self.dir.name)

    def tearDown(self) -> None:
        self.dir.cleanup()

    def _to_bash_path(self, path: Path) -> str:
        text = str(path)
        if os.name != 'nt':
            return text
        if len(text) >= 2 and text[1] == ':':
            drive = text[0].lower()
            rest = text[2:].replace('\\', '/')
            return f'/{drive}{rest}'
        return text.replace('\\', '/')

    @unittest.skipUnless(os.name == 'nt', 'Windows python3 shim creation test')
    def test_replaces_windowsapps_python3_stub_with_per_user_shim(self) -> None:
        stub_dir = self.tmp / 'WindowsApps'
        real_dir = self.tmp / 'realbin'
        localappdata = self.tmp / 'localappdata'
        stub_dir.mkdir()
        real_dir.mkdir()
        localappdata.mkdir()

        stub = stub_dir / 'python3'
        stub.write_text('#!/usr/bin/env bash\necho "store stub" >&2\nexit 49\n', encoding='utf-8')
        os.chmod(stub, 0o755)

        real_py = real_dir / 'python'
        real_py.write_text(f'#!/usr/bin/env bash\nexec "{self._to_bash_path(Path(sys.executable))}" "$@"\n', encoding='utf-8')
        os.chmod(real_py, 0o755)

        env_lib = self._to_bash_path(ENV_LIB)
        stub_b = self._to_bash_path(stub_dir)
        real_b = self._to_bash_path(real_dir)
        sys_b = '/usr/bin:/bin'

        env = dict(os.environ, LOCALAPPDATA=str(localappdata), PATH=f'{stub_dir}{os.pathsep}{real_dir}')
        cmd = (
            f'export PATH="{stub_b}:{real_b}:{sys_b}"; '
            f'source "{env_lib}"; '
            'forge_ensure_python3; '
            'python3 -c "import sys; print(sys.version_info[0])"'
        )
        done = subprocess.run([self.bash, '-c', cmd], capture_output=True, text=True, env=env)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip(), '3')
        self.assertTrue((localappdata / 'forge' / 'bin' / 'python3').is_file())
        self.assertTrue((localappdata / 'forge' / 'bin' / 'python3.cmd').is_file())

    def test_the_install_managers_python_is_taken_and_none_is_fetched_unseen(self) -> None:
        """Python's own site offers its install manager: `python3`, `python` and `py` are in WindowsApps then, where a missing Python
        has its stand-ins, and `py` fetches a Python by itself where there is none yet."""
        apps, home, fetched = self.tmp / 'WindowsApps', self.tmp / 'localappdata', self.tmp / 'fetched'
        apps.mkdir()
        python = self._to_bash_path(Path(sys.executable))
        for name, does in (('python3', 'exit 49'), ('python', 'exit 49'),
                           ('py', f'[ "$PYTHON_MANAGER_AUTOMATIC_INSTALL" = false ] || : > "{self._to_bash_path(fetched)}"\n'
                                  f'[ -n "$INSTALLED" ] || exit 1\nshift\nexec "{python}" "$@"')):
            (apps / name).write_bytes(f'#!/usr/bin/env bash\n{does}\n'.encode())
            os.chmod(apps / name, 0o755)
        cmd = (f'OSTYPE=msys; export PATH="{self._to_bash_path(apps)}:/usr/bin:/bin"; source "{self._to_bash_path(ENV_LIB)}"; '
               'forge_ensure_python3; python3 -c "import sys; print(sys.version_info[0])"')
        for installed, answer in (('', (49, '')), ('yes', (0, '3'))):
            with self.subTest(installed=installed):
                done = subprocess.run([self.bash, '-c', cmd], capture_output=True, text=True,
                                      env=dict(os.environ, LOCALAPPDATA=str(home), INSTALLED=installed))
                self.assertEqual((done.returncode, done.stdout.strip()), answer, done.stderr)
                self.assertFalse(fetched.exists(), 'a Python was fetched, and nobody was told')
                self.assertEqual((home / 'forge' / 'bin' / 'python3').is_file(), bool(installed))

    def test_posix_ensure_python3_runs_zero_external_commands(self) -> None:
        env_lib = self._to_bash_path(ENV_LIB)
        done = subprocess.run(
            [self.bash, '-c', f'OSTYPE=linux-gnu; PATH=/nonexistent; source "{env_lib}"; forge_ensure_python3'],
            capture_output=True, text=True,
        )
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_forge_is_windows_follows_ostype_and_stands_aside_in_msys2_mode(self) -> None:
        env_lib = self._to_bash_path(ENV_LIB)
        cases = (('linux-gnu', '', 1), ('darwin23', '', 1), ('msys', '', 0), ('msys', 'native', 0),
                 ('cygwin', '', 0), ('msys', 'msys2', 1), ('cygwin', 'msys2', 1))
        for ostype, mode, expected in cases:
            with self.subTest(ostype=ostype, mode=mode):
                done = subprocess.run(
                    [self.bash, '-c', f'OSTYPE={ostype}; FORGE_WIN_MODE={mode}; source "{env_lib}"; forge_is_windows'],
                    capture_output=True, text=True,
                )
                self.assertEqual(done.returncode, expected, done.stderr)

    def test_install_links_claude_codex_and_antigravity_skills_idempotently(self) -> None:
        home = self.tmp / 'home'
        claude_skills = home / '.claude' / 'skills'
        codex_skills = home / '.codex' / 'skills'
        agy_skills = home / '.gemini' / 'config' / 'skills'
        for p in (claude_skills, codex_skills, agy_skills):
            p.mkdir(parents=True)

        env = dict(os.environ, HOME=self._to_bash_path(home), FORGE_RIPWIRE='off')
        if os.name == 'nt':
            env['USERPROFILE'] = str(home)
        else:
            env['PATH'] = '/usr/local/bin:/usr/bin:/bin'
        installer = self._to_bash_path(ROOT / 'scripts' / 'forge-install.sh')

        first = subprocess.run([self.bash, '-c', f'"{installer}" < /dev/null'], capture_output=True, text=True, env=env)
        self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
        self.assertTrue((claude_skills / 'forge' / 'SKILL.md').is_file(), first.stdout)
        self.assertTrue((codex_skills / 'forge' / 'SKILL.md').is_file(), first.stdout)
        agy_forge = agy_skills / 'forge'
        if os.name == 'nt':
            # Windows: a real copy in Antigravity's skills directory, which it reads without a plugin.
            self.assertTrue((agy_forge / 'SKILL.md').is_file(), first.stdout)
            self.assertFalse(agy_forge.is_symlink())
            if hasattr(agy_forge, 'is_junction'):
                self.assertFalse(agy_forge.is_junction())
        else:
            # macOS/Linux: Antigravity loads skills only from plugins, and agy is not on this PATH.
            self.assertFalse(os.path.lexists(agy_forge), first.stdout)
            self.assertIn('antigravity: skipped (agy not on PATH)', first.stdout)

        second = subprocess.run([self.bash, '-c', f'"{installer}" < /dev/null'], capture_output=True, text=True, env=env)
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        self.assertIn('already linked', second.stdout)
        self.assertEqual((agy_forge / 'SKILL.md').is_file(), os.name == 'nt', second.stdout)

    def test_install_junction_under_temp_is_idempotent_and_copy_preserves_checkout(self) -> None:
        checkout = self.tmp / 'checkout'
        (checkout / 'scripts').mkdir(parents=True)
        for name in ('forge-install.sh', 'forge-lib-env.sh', 'forge-lib-git.sh', 'forge_start.py', 'forge_proc.py', 'forge_posix.py'):
            shutil.copy2(SCRIPTS / name, checkout / 'scripts' / name)
        (checkout / 'SKILL.md').write_text('# Forge\n', encoding='utf-8')
        sentinel = checkout / 'SENTINEL.txt'
        sentinel.write_text('keep checkout intact\n', encoding='utf-8')

        home = self.tmp / 'home_tmp'
        claude_skills = home / '.claude' / 'skills'
        agy_skills = home / '.gemini' / 'config' / 'skills'
        claude_skills.mkdir(parents=True)
        agy_skills.mkdir(parents=True)

        installer = self._to_bash_path(checkout / 'scripts' / 'forge-install.sh')
        env = dict(os.environ, HOME=self._to_bash_path(home), FORGE_RIPWIRE='off')
        if os.name == 'nt':
            env['USERPROFILE'] = str(home)
            # Pre-seed Antigravity with a junction pointing at the checkout, and Claude with a junction
            # created via /tmp/<name> (mirroring Git Bash /tmp mount aliases resolved by readlink).
            checkout_sub = '/tmp/' + Path(self.dir.name).name + '/checkout'
            seed = subprocess.run(
                [self.bash, '-c',
                 f'source "{self._to_bash_path(checkout / "scripts" / "forge-lib-env.sh")}"; '
                 f'forge_link_dir "{installer.rsplit("/scripts/", 1)[0]}" "{self._to_bash_path(agy_skills / "forge")}"; '
                 f'if [ -d "{checkout_sub}" ]; then forge_link_dir "{checkout_sub}" "{self._to_bash_path(claude_skills / "forge")}"; fi'],
                capture_output=True, text=True, env=env,
            )
            self.assertEqual(seed.returncode, 0, seed.stdout + seed.stderr)
        else:
            env['PATH'] = '/usr/local/bin:/usr/bin:/bin'
            (claude_skills / 'forge').symlink_to(os.path.relpath(checkout, claude_skills))

        first = subprocess.run([self.bash, '-c', f'"{installer}" < /dev/null'], capture_output=True, text=True, env=env)
        self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
        self.assertTrue(sentinel.is_file(), 'checkout sentinel must survive copy_skill_dir removing prior junction')
        self.assertEqual(sentinel.read_text(encoding='utf-8'), 'keep checkout intact\n')
        self.assertIn('claude    : already linked', first.stdout)
        if os.name == 'nt':
            self.assertTrue((agy_skills / 'forge' / '.forge-installed').is_file(), first.stdout)
            self.assertFalse((agy_skills / 'forge').is_symlink())

        second = subprocess.run([self.bash, '-c', f'"{installer}" < /dev/null'], capture_output=True, text=True, env=env)
        self.assertEqual(second.returncode, 0, second.stdout + second.stderr)
        self.assertIn('claude    : already linked', second.stdout)
        self.assertNotIn('linked (junction)', second.stdout)

    def test_doctor_win_fallbacks_and_msys_pathconv_preservation(self) -> None:
        dispatch = self._to_bash_path(SCRIPTS / 'forge-dispatch.sh')
        repo = self.tmp / 'repo'
        repo.mkdir()
        run_dir = self.tmp / 'run'
        run_dir.mkdir()
        prompt = run_dir / 'prompt.md'
        # Leading slash and --flag=/path must stay literal under Windows MSYS Git Bash.
        prompt.write_text('/slash-command --flag=/literal/path\n', encoding='utf-8')
        fake_bin = self.tmp / 'bin'
        fake_bin.mkdir()
        captured = run_dir / 'captured.txt'
        help_line = '--model --print --print-timeout --effort --add-dir --mode --dangerously-skip-permissions'

        if os.name == 'nt':
            local = self.tmp / 'local'
            oc_exe = local / 'Programs' / '@opencode-aidesktop' / 'resources' / 'opencode-cli.exe'
            oc_exe.parent.mkdir(parents=True)
            oc_exe.write_bytes(b'')
            appdata = self.tmp / 'roaming'
            oc_cmd = appdata / 'npm' / 'openclaude.cmd'
            oc_cmd.parent.mkdir(parents=True)
            oc_cmd.write_text('@echo off\r\nexit /b 0\r\n', encoding='utf-8')

            sys32 = os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32')
            git_root = Path(self.bash).resolve().parent.parent
            clean_path = ';'.join([
                os.path.dirname(sys.executable),
                os.path.dirname(self.bash),
                str(git_root / 'usr' / 'bin'),
                str(git_root / 'cmd'),
                sys32,
            ])
            doc_env = dict(
                os.environ,
                LOCALAPPDATA=str(local),
                APPDATA=str(appdata),
                PATH=clean_path,
                FORGE_DATASET='off',
                FORGE_RIPWIRE='off',
                FORGE_JEV='off',
                FORGE_RUN_REGISTRY='off',
            )
            doc = subprocess.run([self.bash, dispatch, 'doctor'], capture_output=True, text=True, env=doc_env)
            self.assertIn('opencode-cli.exe', doc.stdout + doc.stderr)
            self.assertIn('openclaude.cmd', doc.stdout + doc.stderr)

            agy_stub = fake_bin / 'agy.cmd'
            agy_stub.write_text(
                '@echo off\r\n'
                'if "%~1"=="--help" (\r\n'
                f'  echo {help_line}\r\n'
                '  exit /b 0\r\n'
                ')\r\n'
                f'"{sys.executable}" -c "import json, pathlib, sys; '
                f'pathlib.Path(r\'{captured}\').write_text(json.dumps(sys.argv[1:]))" %*\r\n'
                'echo AGY_OK\r\n',
                encoding='utf-8',
            )
            env = dict(doc_env, PATH=f'{fake_bin};{doc_env["PATH"]}')
        else:
            agy_stub = fake_bin / 'agy'
            agy_stub.write_text(
                '#!/usr/bin/env bash\n'
                'if [ "${1:-}" = --help ]; then\n'
                f'  echo "{help_line}"\n'
                '  exit 0\n'
                'fi\n'
                f'"{sys.executable}" -c "import json, pathlib, sys; '
                f'pathlib.Path(\'{captured}\').write_text(json.dumps(sys.argv[1:]))" "$@"\n'
                'echo AGY_OK\n',
                encoding='utf-8',
            )
            agy_stub.chmod(0o755)
            env = dict(
                os.environ,
                PATH=f'{fake_bin}:{os.environ["PATH"]}',
                FORGE_DATASET='off',
                FORGE_RIPWIRE='off',
                FORGE_JEV='off',
                FORGE_RUN_REGISTRY='off',
            )

        done = subprocess.run(
            [self.bash, dispatch, 'dwarf', 'gemini-3-flash:low:antigravity',
             '--repo', self._to_bash_path(repo),
             '--run-dir', self._to_bash_path(run_dir),
             '--prompt-file', self._to_bash_path(prompt)],
            capture_output=True, text=True, env=env,
        )
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        argv = json.loads(captured.read_text(encoding='utf-8'))
        print_args = [a for a in argv if a.startswith('--print=')]
        self.assertTrue(print_args, argv)
        self.assertIn('/slash-command', print_args[0])
        self.assertIn('--flag=/literal/path', print_args[0])
        if os.name == 'nt':
            add_dirs = [argv[i + 1] for i, a in enumerate(argv) if a == '--add-dir' and i + 1 < len(argv)]
            self.assertEqual(len(add_dirs), 2, argv)
            for d in add_dirs:
                self.assertRegex(d, r'^[A-Za-z]:[/\\]', argv)

    def test_host_path_and_registry_msys_repo(self) -> None:
        if os.name == 'nt':
            self.assertEqual(forge_posix.host_path('/c/Users/dev/repo'), 'C:/Users/dev/repo')
            run_dir = self.tmp / 'run_reg'
            run_dir.mkdir()
            (run_dir / 'repo').write_text('/c/Users/dev/repo\n', encoding='utf-8')
            self.assertEqual(forge_registry._repo_of(run_dir), Path('C:/Users/dev/repo'))
        else:
            self.assertEqual(forge_posix.host_path('/tmp/repo'), '/tmp/repo')

    def test_a_path_is_found_in_a_text_however_it_is_written(self) -> None:
        place = forge_posix.path_pattern('C:\\Users\\Ann Lee\\my.app')
        for text, want in (
                ('cd C:\\Users\\Ann Lee\\my.app\\src', 'cd APP\\src'),
                ("npm test --prefix 'c:/users/ann lee/my.app/src'", "npm test --prefix 'APP/src'"),
                ('bash /c/Users/Ann\\ Lee/my.app/check.sh', 'bash APP/check.sh'),
                ('{"cwd": "C:\\\\Users\\\\Ann Lee\\\\my.app\\\\src"}', '{"cwd": "APP\\\\src"}'),
                ('D:/Users/Ann Lee/my.app and C:/Users/Ann Lee/my-app', None)):
            self.assertEqual(place.sub('APP', text), want or text)
        home = forge_posix.path_pattern('/home/ann lee')
        self.assertEqual(home.sub('~', "/home/ann lee/a '/home/ann\\ lee/b' /HOME/ann lee"), "~/a '~/b' /HOME/ann lee")

    def test_a_file_that_is_just_being_replaced_is_read_a_moment_later(self) -> None:
        kept = self.tmp / 'status'
        kept.write_text('PASS\n', encoding='utf-8')
        real, refusals = open, iter((True, True, False))

        def refuses(path, *more, **how):
            if next(refusals, True):
                raise PermissionError(13, 'Permission denied', str(path))
            return real(path, *more, **how)

        with mock.patch('builtins.open', refuses), mock.patch.object(forge_posix, 'IS_WINDOWS', True):
            with forge_posix.open_read(kept, encoding='utf-8') as told:
                self.assertEqual(told.read(), 'PASS\n')
            with self.assertRaises(PermissionError):        # one that nobody lets go of
                forge_posix.open_read(kept, wait=0.02)
        with mock.patch('builtins.open', refuses), mock.patch.object(forge_posix, 'IS_WINDOWS', False):
            began = time.monotonic()
            with self.assertRaises(PermissionError):
                forge_posix.open_read(kept, wait=5)
            self.assertLess(time.monotonic() - began, 2)

    def test_a_control_that_is_just_being_taken_away_counts_as_gone(self) -> None:
        """`forge control stop --now` reads all controls again once the stop is made, while the scheduler ends and takes its
        own away: it failed with "Permission denied" then."""
        spec = importlib.util.spec_from_file_location('forge_control_on_windows', SCRIPTS / 'forge-control.py')
        control = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(control)
        budget = self.tmp / 'infra_budget'
        budget.write_text('3', encoding='utf-8')
        real, tried = os.open, []

        def going(path, flags, *more, **how):
            if os.fspath(path) != str(budget):
                return real(path, flags, *more, **how)
            tried.append(flags)
            if len(tried) < 3:
                raise PermissionError(13, 'Permission denied', str(path))
            if budget.exists():
                budget.unlink()
            return real(path, flags, *more, **how)

        with mock.patch('os.open', going), mock.patch.object(forge_posix, 'IS_WINDOWS', True), \
                mock.patch.object(forge_posix, 'SUPPORTS_DIR_FD', False):
            self.assertIsNone(control.read_file(str(self.tmp), 'infra_budget'))
            self.assertEqual(len(tried), 3)
            # What is to be written is not waited for here: who writes has a way of their own (replace).
            tried.clear()
            with self.assertRaises(PermissionError):
                forge_posix.open_nofollow(budget, os.O_WRONLY | os.O_CREAT)
            self.assertEqual(len(tried), 1)
        with mock.patch('os.open', going), mock.patch.object(forge_posix, 'IS_WINDOWS', False), \
                mock.patch.object(forge_posix, 'SUPPORTS_DIR_FD', False):
            tried.clear()
            with self.assertRaises(PermissionError):
                control.read_file(str(self.tmp), 'infra_budget')
            self.assertEqual(len(tried), 1)

    def test_every_worktree_is_removed_one_way(self) -> None:
        """git for Windows goes into the links to other folders that a worktree holds, so forge takes them out first. And no script
        prunes: that forgets a person's worktree too, where its disk is not plugged in."""
        found = []
        for kind, call in (('*.sh', r'^[^#]*\bgit\b.* worktree (remove|prune) '), ('*.py', "'worktree', '(remove|prune)'")):
            for path in sorted(SCRIPTS.glob(kind)):
                found += [path.name for line in path.read_text(encoding='utf-8').splitlines() if re.search(call, line)]
        self.assertEqual(found, ['forge-artifact.sh', 'forge-run.py', 'forge-runs-rm.py'])     # each after unlink_junctions

    @unittest.skipUnless(os.name == 'nt', 'only Windows has short names')
    def test_a_path_is_found_by_its_short_names_too(self) -> None:
        long = self.tmp / 'a folder with a long name' / 'the project in it'
        long.mkdir(parents=True)
        names = forge_posix._other_names(str(long))
        self.assertEqual(len(names), 2)
        for name in names:
            self.assertEqual(forge_posix.path_pattern(long).sub('APP', name + '/src'), 'APP/src', name)
            self.assertEqual(forge_posix.path_pattern(name).sub('APP', f'{long}/src'), 'APP/src', name)


@unittest.skipUnless(_find_bash(), 'bash is required')
class OwnShellTests(unittest.TestCase):
    """What a person's shell hands to every program is not forge's."""

    def says(self, words: str, **env: str) -> str:
        done = subprocess.run([_find_bash(), '-c', f'. "$1"; {words}', 'forge', ENV_LIB.as_posix()], env=dict(os.environ, **env),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual((done.returncode, done.stderr), (0, ''))
        return done.stdout

    def test_the_habits_of_ones_own_bash_stay_there(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            habits, file = Path(tmp) / 'habits', Path(tmp) / 'file'
            habits.write_bytes(b'set -o noclobber\nshopt -s nullglob dotglob nocaseglob\n')
            file.write_text('before')
            said = self.says(f'cd {shlex.quote(Path(tmp).as_posix())}; echo after > file; touch .hidden; echo *.none *H* *i*',
                             BASH_ENV=habits.as_posix())
            self.assertEqual((file.read_text(), said), ('after\n', '*.none *H* file habits\n'))

    def test_a_repository_named_for_every_git_is_not_the_one_forge_means(self) -> None:
        named = ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE', 'GIT_PREFIX')
        said = self.says('env', GIT_EDITOR='mine', **{name: '/elsewhere' for name in named})
        self.assertEqual([line for line in said.splitlines() if line.split('=')[0] in named], [])
        self.assertIn('GIT_EDITOR=mine', said.splitlines())     # what a person chose for their own stays

    def test_forges_commands_keep_their_usage_text(self) -> None:
        self.assertEqual(self.says("""python3 -c 'def command(): "usage"
print(command.__doc__)'""", PYTHONOPTIMIZE='2'), 'usage\n')


@unittest.skipIf(os.name == 'nt', 'pyenv, asdf and mise put no python3 of theirs there')
class PythonStarterTests(unittest.TestCase):
    """python3 as pyenv, asdf and mise start it: the Python that the folder pins, or a message where the computer lacks it."""

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.home, self.shims, self.others = self.root / 'home', self.root / 'Jane Doe' / 'shims', self.root / 'others'
        # A pin is the word that its Python says for itself, or `missing`. Without one it is the Python of everywhere else.
        self.program(self.shims / 'python3', '''pin=everywhere at="$PWD"
while [ -n "$at" ]; do [ ! -f "$at/.python-version" ] || { read -r pin < "$at/.python-version"; break; }; at="${at%/*}"; done
[ "$pin" != missing ] || { echo "pyenv: version 3.12.99 is not installed (set by $at/.python-version)" >&2; exit 1; }
export PYTHON_IS="$pin"
exec ''' + shlex.quote(sys.executable) + ' "$@"')
        self.program(self.others / 'python3', 'exec ' + shlex.quote(sys.executable) + ' "$@"')
        self.home.mkdir()
        for name in ('missing', 'pinned'):
            (self.root / name).mkdir()
            (self.root / name / '.python-version').write_text(name + '\n')
        self.wrapper = self.home / '.local' / 'state' / 'forge' / 'bin' / 'python3'

    def program(self, path: Path, text: str) -> None:
        path.parent.mkdir(parents=True)
        path.write_text('#!/bin/sh\n' + text + '\n')
        path.chmod(0o755)

    def says(self, *args: object, start: Path, folder: Path | None = None, before: str = '') -> str:
        """Which Python python3 is in a folder, once a script of forge's has started in another with these arguments."""
        done = subprocess.run(
            ['bash', '-c', 'cd "$1"; . "$2"; ' + before + ' folder="$3"; shift 3; forge_ensure_python3 "$@"; cd "$folder" && '
             'python3 -c \'import os, sys; print(os.environ.get("PYTHON_IS", "another"), *sys.argv[1:])\' "a b"',
             'forge', str(start), str(ENV_LIB), str(folder or start), *map(str, args)],
            env=dict(HOME=str(self.home), PATH=os.pathsep.join([str(self.shims), str(self.others), '/usr/bin', '/bin'])),
            capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stderr, '')
        said = done.stdout.split()
        self.assertEqual(said[1:], ['a', 'b'])
        return said[0]

    def test_a_project_that_pins_a_python_the_computer_lacks(self) -> None:
        missing, pinned, plan = self.root / 'missing', self.root / 'pinned', self.root / 'plan'
        plan.mkdir()
        (plan / 'repo').write_text(str(missing) + '\n')
        with self.subTest('a project whose Python is here goes by it, and nothing is put on PATH'):
            self.assertEqual(self.says('run', 'plan', '--repo', pinned, start=pinned), 'pinned')
            self.assertFalse(self.wrapper.exists())
        with self.subTest('forge started in the project'):
            self.assertEqual(self.says(start=missing), 'another')
        with self.subTest('forge started elsewhere, with the project or with a plan of it'):
            self.assertEqual(self.says('plan', '--repo', missing, start=self.root, folder=missing), 'another')
            self.assertEqual(self.says('run', plan, '--max-parallel', 2, start=self.root, folder=missing), 'another')
        with self.subTest('a plan in several repositories, of which it is the second'):
            self.wrapper.unlink()
            several = self.root / 'several'
            (several / 'repos' / 'missing').mkdir(parents=True)
            (several / 'repo').write_text(str(pinned) + '\n')
            (several / 'repos' / 'missing' / 'repo').write_text(str(missing) + '\n')
            self.assertEqual(self.says('run', several, start=self.root, folder=missing), 'another')
        with self.subTest('the app was started there, and has other projects open too'):
            self.assertEqual(self.says(start=missing, folder=pinned), 'pinned')
            self.assertEqual(self.says(start=missing, folder=self.root), 'everywhere')
        with self.subTest('a login shell of an agent puts the starters first again'):
            again = f'PATH={shlex.quote(str(self.shims))}:{shlex.quote(str(self.wrapper.parent))}:$PATH;'
            self.assertEqual(self.says(start=missing, before=again), 'another')
        with self.subTest('none for everywhere else either: the next one on PATH'):
            (self.home / '.python-version').write_text('missing\n')
            self.assertEqual(self.says(start=missing), 'another')



if __name__ == '__main__':
    unittest.main()
