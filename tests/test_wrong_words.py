"""A command that gets no project, or a folder that is none, answers in words of forge's own. An agent that hears nothing, or a line of
bash's or Python's, does not know what to do next."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / 'scripts') not in sys.path:
    sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc  # noqa: E402

COMMANDS = ('memory show X', 'memory where X', 'memory prune X', 'memory spend X', 'memory inject X dwarf', 'memory learnings X', 'findings show X',
            'findings triage-status X', 'summarize X', 'handoff show X', 'run show X', 'run start X', 'control show X', 'watch X', 'issues X --offline',
            'pr X', 'brief show X', 'group show X', 'runs rm X', 'skills list --repo X', 'agents list --repo X', 'du --repo X', 'ui open X', 'retro X')
STARTS = ('watch X', 'ui open X')   # with no run named these start: one follows them all, the other opens the viewer
ALONE = ('memory inject X dwarf',)  # what goes in front of a prompt: nothing is an answer
ROUGH = re.compile(r'Traceback|\[Errno|line \d+: |unbound variable')


class WrongWordsTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        for name in ('home', 'at', 'empty'):
            (self.root / name).mkdir()
        self.env = {name: value for name, value in os.environ.items() if not name.startswith(('FORGE_', 'XDG_', 'CLAUDE', 'CODEX'))}
        self.env.update(HOME=str(self.root / 'home'), USERPROFILE=str(self.root / 'home'), LOCALAPPDATA=str(self.root / 'home'), FORGE_UPDATE_CHECK='off')

    def answers(self, commands, word):
        """What each says that is not forge's own, or that it says nothing."""
        def one(command):
            words = [word if part == 'X' else part for part in command.split() if part != 'X' or word]
            done = subprocess.run(forge_proc.bash_cmd(ROOT / 'forge', *words), cwd=self.root / 'at', env=self.env, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace', timeout=120)
            return (' '.join(words), done.returncode, done.stdout) if not done.stdout.strip() or ROUGH.search(done.stdout) else None
        with ThreadPoolExecutor(4) as pool:
            return [answer for answer in pool.map(one, commands) if answer]

    def test_no_project_at_all(self):
        self.assertEqual(self.answers([one for one in COMMANDS if one not in STARTS], None), [])

    def test_a_folder_that_is_not_there(self):
        self.assertEqual(self.answers([one for one in COMMANDS if one not in ALONE], str(self.root / 'nowhere' / 'at all')), [])

    def test_a_folder_that_is_no_project(self):
        self.assertEqual(self.answers([one for one in COMMANDS if one not in ALONE], str(self.root / 'empty')), [])


if __name__ == '__main__':
    unittest.main()
