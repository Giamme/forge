"""Tests for cross-platform CLI entrypoints (`bin/forge.js` and `forge.cmd`)."""
from __future__ import annotations

import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
FORGE_JS = ROOT / 'bin' / 'forge.js'
FORGE_CMD = ROOT / 'forge.cmd'


class EntrypointTests(unittest.TestCase):
    def test_node_bin_forge_js_help_and_exit_code(self) -> None:
        node = shutil.which('node')
        if not node:
            self.skipTest('node not available')
        done = subprocess.run([node, str(FORGE_JS), '--help'], capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('usage: forge <command>', done.stdout)
        bad = subprocess.run([node, str(FORGE_JS), '__no_such_command__'], capture_output=True, text=True, timeout=60)
        self.assertEqual(bad.returncode, 2)

    def test_node_bin_forge_js_filters_windows_bash_stubs(self) -> None:
        node = shutil.which('node')
        if not node:
            self.skipTest('node not available')
        src = FORGE_JS.read_text(encoding='utf-8')
        check = (
            'const s = require("fs").readFileSync(process.argv[1], "utf8").replace(/^#!.*\\r?\\n/, "");'
            'const fn = new Function(s.replace(/const bash = findBash\\(\\);[\\s\\S]*/, "return {isWindowsBashStub};"));'
            'const {isWindowsBashStub} = fn();'
            'if (!isWindowsBashStub("C:\\\\Windows\\\\System32\\\\bash.exe")) process.exit(2);'
            'if (!isWindowsBashStub("C:\\\\Users\\\\x\\\\AppData\\\\Local\\\\Microsoft\\\\WindowsApps\\\\bash.exe")) process.exit(3);'
            'if (isWindowsBashStub("C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe")) process.exit(4);'
        )
        self.assertIn('isWindowsBashStub', src)
        done = subprocess.run([node, '-e', check, str(FORGE_JS)], capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_node_bin_forge_js_finds_git_bash_wherever_git_is_installed(self) -> None:
        """Git for Windows puts only its folder cmd on PATH, without a bash, and it can be on another drive."""
        node = shutil.which('node')
        if not node:
            self.skipTest('node not available')
        check = ('Object.defineProperty(process, "platform", {value: "win32"});'
                 'const s = require("fs").readFileSync(process.argv[1], "utf8").replace(/^#!.*\\r?\\n/, "");'
                 'const fn = new Function(s.replace(/const bash = findBash\\(\\);[\\s\\S]*/, "return findBash;"));'
                 'process.stdout.write(require("path").resolve(fn()()));')
        with tempfile.TemporaryDirectory() as folder:
            for git, bash in (('cmd/git.exe', 'bin/bash.exe'), ('mingw64/bin/git.exe', 'bin/bash.exe'), ('cmd/git.exe', 'usr/bin/bash.exe')):
                with self.subTest(git=git, bash=bash):
                    root = Path(folder).resolve() / ('Tools of %s %s' % (git.replace('/', ' '), bash.replace('/', ' '))) / 'Git'
                    for name in (git, bash):
                        (root / name).parent.mkdir(parents=True, exist_ok=True)
                        (root / name).touch()
                    env = {name: value for name, value in os.environ.items() if name.upper() not in ('PATH', 'BASH', 'FORGE_BASH')}
                    done = subprocess.run([node, '-e', check, str(FORGE_JS)], capture_output=True, text=True, timeout=60,
                                          env=dict(env, PATH=str((root / git).parent)))
                    self.assertEqual((done.returncode, done.stdout), (0, str(root / bash)), done.stderr)

    @unittest.skipUnless(os.name == 'nt', 'Windows CMD entrypoint test')
    def test_forge_cmd_help_and_exit_code_on_windows(self) -> None:
        done = subprocess.run(['cmd.exe', '/c', str(FORGE_CMD), '--help'], capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('usage: forge <command>', done.stdout)
        bad = subprocess.run(['cmd.exe', '/c', str(FORGE_CMD), '__no_such_command__'], capture_output=True, text=True, timeout=60)
        self.assertEqual(bad.returncode, 2)


if __name__ == '__main__':
    unittest.main()
