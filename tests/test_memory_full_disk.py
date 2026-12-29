"""The project's memory on a disk that is full: what is there stays, and the next learning mends the rest."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import functools
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import test_put_back as fixtures

sys.path.insert(0, str(fixtures.ROOT / 'scripts'))
import forge_proc  # noqa: E402

MEMORY = fixtures.ROOT / 'scripts' / 'forge-memory.sh'
full = functools.partial(fixtures.full, room=150)


class MemoryFullDiskTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name).resolve()
        self.memory, self.ledger = self.repo / '.forge' / 'memory.md', self.repo / '.forge' / 'ledger.tsv'
        self.env = {name: value for name, value in os.environ.items() if not name.startswith(('FORGE_MEMORY', 'FORGE_JEV'))}
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)

    def forge(self, *args, run=subprocess.run):
        return run(forge_proc.bash_cmd(MEMORY, args[0], self.repo, *args[1:]), env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)

    def learn(self, text, run=subprocess.run):
        (self.repo / 'last').write_text('FORGE_LEARNING: trap | %s\n' % text)
        r = self.forge('record', '--last', str(self.repo / 'last'), '--role', 'dwarf', '--run-id', text[:5], run=run)
        self.assertEqual(r.returncode, 0, r.stdout)
        return r.stdout

    def facts(self):
        return [line[2:] for line in self.memory.read_text().splitlines() if line.startswith('- ')]

    @unittest.skipIf(fixtures.WINDOWS, 'no limit to the size of a file there')
    def test_a_memory_that_cannot_be_written_stays_as_it_is(self):
        self.learn('first fact of the project')
        before = self.memory.read_text()
        self.assertIn('stays as it is', self.learn('second fact of the project', run=full))
        r = self.forge('prune', run=full)
        self.assertEqual((r.returncode, self.memory.read_text()), (3, before), r.stdout)
        self.assertEqual(sorted(os.listdir(self.repo / '.forge')), ['ledger.tsv', 'memory.md'])
        self.learn('third fact of the project')
        # The second one is there where its row in the ledger was written whole: a Mac limits no file that is written at its end.
        self.assertEqual(sorted(set(self.facts()) - {'second fact of the project'}), ['first fact of the project', 'third fact of the project'])

    def test_a_row_that_was_cut_short_does_not_take_the_next_one_with_it(self):
        self.learn('first fact of the project')
        with open(self.ledger, 'a') as ledger:
            ledger.write('2026-12-26T07:00:00Z\tan earlier run\ta\tdw')
        self.learn('second fact of the project')
        self.assertEqual(sorted(self.facts()), ['first fact of the project', 'second fact of the project'])


if __name__ == '__main__':
    unittest.main()
