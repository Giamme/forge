"""Automated cross-platform guardrails for Windows, macOS, and Linux."""
from __future__ import annotations

import ast
import errno
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
import unittest.mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_posix  # noqa: E402

# Adapter modules that intentionally encapsulate platform-specific OS/POSIX primitives.
ADAPTER_MODULES = {'forge_flock.py', 'forge_posix.py', 'forge_proc.py'}

# Functions allowed to keep a POSIX-only fallback behind `if forge_proc.IS_WINDOWS:`.
EXEC_ALLOWLIST = {
    ('scripts/forge-guard.py', 'session'),
}


def _production_py_files() -> list[Path]:
    files: list[Path] = []
    for base in (SCRIPTS, ROOT / 'ui' / 'forge_ui'):
        for path in sorted(base.rglob('*.py')):
            if path.name in ADAPTER_MODULES:
                continue
            files.append(path)
    return files


def _enclosing_func(tree: ast.AST, target: ast.AST) -> str | None:
    parents: dict[int, ast.AST] = {}
    for parent in ast.walk(tree):
        for child in ast.iter_child_nodes(parent):
            parents[id(child)] = parent
    cur: ast.AST | None = target
    while cur is not None:
        if isinstance(cur, (ast.FunctionDef, ast.AsyncFunctionDef)):
            return cur.name
        cur = parents.get(id(cur))
    return None


class CrossPlatformGuardrailTests(unittest.TestCase):
    def test_no_crlf_in_adapter_and_modified_python_sources(self):
        candidates: list[Path] = [
            ROOT / 'forge',
            ROOT / 'bin' / 'forge.js',
            *sorted(SCRIPTS.rglob('*.py')),
            *sorted(SCRIPTS.glob('*.sh')),
            *sorted((ROOT / 'tests').glob('*.py')),
            *sorted((ROOT / 'tests').glob('*.sh')),
            *sorted((ROOT / 'ui' / 'forge_ui').rglob('*.py')),
            *sorted((ROOT / 'ui' / 'forge_ui' / 'static').glob('*.js')),
        ]
        crlf_files = [
            str(p.relative_to(ROOT)).replace('\\', '/')
            for p in candidates
            if p.is_file() and b'\r\n' in p.read_bytes()
        ]
        self.assertEqual(crlf_files, [], f'CRLF line endings found: {crlf_files}')
        forge_cmd = ROOT / 'forge.cmd'
        if forge_cmd.is_file():
            self.assertIn(b'\r\n', forge_cmd.read_bytes(), 'forge.cmd must keep CRLF line endings')

    def test_no_unguarded_posix_primitives_in_production_python(self):
        violations: list[str] = []
        forbidden_os = {'uname', 'execv', 'execve', 'execvp', 'execvpe',
                        'O_NOFOLLOW', 'O_NONBLOCK', 'O_CLOEXEC', 'O_DIRECTORY'}
        forbidden_sig = {'SIGKILL', 'SIGQUIT', 'SIGUSR1', 'SIGUSR2'}

        for path in _production_py_files():
            rel = str(path.relative_to(ROOT)).replace('\\', '/')
            source = path.read_text(encoding='utf-8')
            tree = ast.parse(source, filename=rel)
            if 'os.fchmod(' in source and 'import forge_posix' not in source:
                violations.append(f'{rel}: os.fchmod without forge_posix, which gives it to the Pythons that lack it on Windows')
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        if alias.name == 'fcntl':
                            violations.append(f'{rel}:{node.lineno}: direct import fcntl (use forge_flock)')
                elif isinstance(node, ast.ImportFrom):
                    if node.module == 'fcntl':
                        violations.append(f'{rel}:{node.lineno}: direct from fcntl import (use forge_flock)')
                elif isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
                    if node.value.id == 'os' and node.attr in forbidden_os:
                        fn = _enclosing_func(tree, node)
                        if node.attr.startswith('execv') and (rel, fn) in EXEC_ALLOWLIST:
                            continue
                        violations.append(f'{rel}:{node.lineno}: direct os.{node.attr}')
                    elif node.value.id == 'signal' and node.attr in forbidden_sig:
                        violations.append(f'{rel}:{node.lineno}: direct signal.{node.attr} (use forge_proc)')

        self.assertEqual(violations, [], '\n'.join(violations))

    def test_a_run_writes_its_files_with_a_python_that_has_no_fchmod(self):
        """Windows has os.fchmod since Python 3.13 only: with an older one every run ended as it began."""
        write = ('import os, sys\nfrom pathlib import Path\n'
                 'if hasattr(os, "fchmod"): del os.fchmod\n'
                 'sys.path.insert(0, sys.argv[1])\nimport forge_groups\nforge_groups._atomic(Path(sys.argv[2]), "one\\n")\n')
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / 'groups.tsv'
            done = subprocess.run([sys.executable, '-c', write, str(SCRIPTS), str(target)], capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertEqual(target.read_text(), 'one\n')

    def test_a_python_that_takes_no_settings_is_told_to_read_and_write_utf_8(self):
        """-I shuts PYTHONUTF8 out too. Up to Python 3.14 Windows then has its old alphabet, which lacks most letters."""
        wrong = []
        for path in (ROOT / 'forge', *sorted(SCRIPTS.rglob('*.sh')), *_production_py_files(), *sorted((SCRIPTS).glob('forge_proc.py'))):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                if re.search(r"python3 (?!-X utf8 )(-\w+ )*-I\b|sys\.executable, (?!'-X', 'utf8', )'-I'", line):
                    wrong.append(f'{path.relative_to(ROOT).as_posix()}:{number}: {line.strip()}')
        self.assertEqual(wrong, [], '\n'.join(wrong))

    @unittest.skipUnless(os.name == 'nt', 'only Windows has users that a sandbox makes for its commands')
    def test_who_runs_this_is_asked_of_windows_and_not_of_the_environment(self):
        import forge_sandbox
        with unittest.mock.patch.dict(os.environ, USERNAME='CodexSandboxOffline'):
            self.assertEqual(forge_sandbox._account(), subprocess.run(['whoami'], capture_output=True, text=True).stdout.strip().split('\\')[-1])
            self.assertIsNone(forge_sandbox.agents())

    def test_no_exit_trap_needs_a_name_of_its_function(self):
        """When `exit` ends a function, bash 3.2 has forgotten the function's own names before the EXIT trap runs."""
        wrong = []
        for path in (ROOT / 'forge', *sorted(SCRIPTS.rglob('*.sh'))):
            own: set = set()
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                if re.match(r'\s*[\w-]+\(\)\s*[({]', line):
                    own = set()
                if said := re.search(r'\blocal\s+([^#;]*)', line):
                    own |= set(re.findall(r'(?:^|\s)([A-Za-z_]\w*)(?==|\s|$)', said[1]))
                if re.search(r'\btrap\b.*\bEXIT\b', line) and (its := own & set(re.findall(r'\$\{?([A-Za-z_]\w*)', line))):
                    wrong.append(f'{path.relative_to(ROOT).as_posix()}:{number}: {", ".join(sorted(its))}')
        self.assertEqual(wrong, [], '\n'.join(wrong))

    def test_no_read_makes_its_text_while_an_ifs_of_its_own_holds(self):
        """In `IFS=, read -r a b <<< "$(names)"`, and with `< <(names)`, bash 3.2 has that IFS in force while `names` runs: a
        `for x in $list` in there gets one word for all of them. The text goes into a variable first. These two split nothing."""
        split_nothing = {'forge_groups_py', 'review_session_decide'}
        wrong = []
        for path in (ROOT / 'forge', *sorted(SCRIPTS.rglob('*.sh'))):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                for made in re.finditer(r'\bIFS=\S*\s+read\b[^;|]*?(?:<<<\s*"?\$\(|<\s*<\()\s*(\w+)', line):
                    if not line.lstrip().startswith('#') and made[1] not in split_nothing:
                        wrong.append(f'{path.relative_to(ROOT).as_posix()}:{number}: {line.strip()}')
        self.assertEqual(wrong, [], '\n'.join(wrong))

    def test_no_pipe_is_left_early_by_a_grep_that_only_answers(self):
        """`grep -q` ends at the first line it looks for. Who still writes into the pipe then is ended by SIGPIPE, and
        under pipefail the answer is no though the line is there: at times only, on a busy machine. A text in a variable
        goes in as `<<< "$text"`; what a program writes is read to its end, by awk for instance."""
        one_line = re.compile(r"""(printf '%s' "\$(\{2:-\}|value)"|head -(1|c 2) "[^"]+")\s*$""")
        wrong = []
        for path in (ROOT / 'forge', *sorted(SCRIPTS.rglob('*.sh'))):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                for pipe in re.finditer(r'(?<!\|)\|\s*[ef]?grep\s+(-\S+\s+)*(-\w*q|--quiet)', line):
                    if not line.lstrip().startswith('#') and not one_line.search(line[:pipe.start()]):
                        wrong.append(f'{path.relative_to(ROOT).as_posix()}:{number}: {line.strip()}')
        self.assertEqual(wrong, [], '\n'.join(wrong))

    def test_open_nofollow_enforces_symlink_and_reparse_protection(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            target_dir = root / 'real_dir'
            target_dir.mkdir()
            if os.name == 'nt':
                junction = root / 'dir_junction'
                mk = subprocess.run(['cmd', '/c', 'mklink', '/J', str(junction), str(target_dir)],
                                    capture_output=True, text=True)
                self.assertEqual(mk.returncode, 0, mk.stdout + mk.stderr)
                with self.assertRaises(OSError) as ctx:
                    forge_posix.open_dir(junction, nofollow=True)
                self.assertEqual(ctx.exception.errno, errno.ELOOP)
            target = root / 'target.txt'
            target.write_text('secret\n', encoding='utf-8')
            link = root / 'link.txt'
            try:
                link.symlink_to(target)
            except OSError:
                return
            with self.assertRaises(OSError) as ctx:
                # Even without O_NOFOLLOW in caller flags, open_nofollow enforces it.
                forge_posix.open_nofollow(link, os.O_RDONLY)
            self.assertEqual(ctx.exception.errno, errno.ELOOP)


if __name__ == '__main__':
    unittest.main()
