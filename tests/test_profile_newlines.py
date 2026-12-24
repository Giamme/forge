"""The profile lines bash reads end in a bare newline, also where Python would write CRLF.

Native Windows Python ends text lines in \\r\\n and bash's `read` keeps the \\r, so a planner
arrived as `sonnet:high\\r` and was refused. A sitecustomize forces CRLF stdout, so the tests
fail on every system without the fix.
"""
from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_proc  # noqa: E402

BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'


class ProfileNewlineTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.tmp = Path(temp.name)
        (self.tmp / 'sitecustomize.py').write_text(
            "import sys\nsys.stdout.reconfigure(newline='\\r\\n')\n", encoding='utf-8')
        self.env = dict(os.environ, HOME=str(self.tmp), USERPROFILE=str(self.tmp),
                        XDG_CONFIG_HOME=str(self.tmp / 'config'),
                        PYTHONPATH=os.pathsep.join([str(self.tmp), str(SCRIPTS)]))

    def run_bytes(self, argv):
        done = subprocess.run(argv, env=self.env, capture_output=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr.decode('utf-8', 'replace'))
        return done.stdout

    def test_the_profiles_command(self):
        out = self.run_bytes([sys.executable, '-m', 'forge_decide.profiles', 'decide',
                              str(self.tmp / 'absent.json')])
        self.assertEqual(out, b'\n')

    def test_the_auto_profile_lines(self):
        source = (SCRIPTS / 'forge-parallel.sh').read_text(encoding='utf-8')
        function = re.search(r'^forge_auto_profile\(\).*?^\}$', source, re.M | re.S).group(0)
        script = self.tmp / 'auto.sh'
        script.write_text('python3() { "$PY" "$@"; }\n%s\nforge_auto_profile "$1" "" "" 1\n' % function,
                          encoding='utf-8', newline='\n')
        self.env.update(PY=Path(sys.executable).as_posix(), SKILL_DIR=ROOT.as_posix())
        # A Windows PYTHONPATH is `;` separated, and the function appends to it with `:`.
        self.env['PYTHONPATH'] = str(self.tmp)
        if os.name == 'nt':
            script_text = script.read_text(encoding='utf-8').replace(
                '${PYTHONPATH:+:$PYTHONPATH}', '${PYTHONPATH:+;$PYTHONPATH}')
            script.write_text(script_text, encoding='utf-8', newline='\n')
        out = self.run_bytes([BASH, script.as_posix(), self.tmp.as_posix()])
        self.assertIn(b'action\t', out)
        self.assertNotIn(b'\r', out)


if __name__ == '__main__':
    unittest.main()
