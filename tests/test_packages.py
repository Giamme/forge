"""What a project's server gets of the packages that are installed in a checkout (scripts/forge_packages.py): a folder of its
own in the throwaway copy, where the look would else have a link."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import errno
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_packages  # noqa: E402
import forge_posix  # noqa: E402


class PackagesTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.repo, self.copy = self.root / 'repo', self.root / 'copy'
        self.copy.mkdir()
        self.fill(self.repo, {'node_modules/react/index.js': 'react', 'node_modules/.package-lock.json': '{}',
                              'node_modules/.vite/deps/react.js': 'cache', 'node_modules/.prisma/client/index.js': 'generated'})

    def fill(self, folder, files):
        for name, text in files.items():
            (folder / name).parent.mkdir(parents=True, exist_ok=True)
            (folder / name).write_text(text, encoding='utf-8')

    def lend(self, *names, generated=()):
        for name in (*names, *generated):
            (self.copy / name).parent.mkdir(parents=True, exist_ok=True)
            forge_posix.link_folder(self.repo / name, self.copy / name)
        return forge_packages.lend(self.copy, [*names, *generated], generated)

    def same(self, name):
        """Whether the copy has the very file, by a hard link."""
        return os.path.samefile(self.repo / name, self.copy / name)

    def test_the_packages_are_a_folder_of_the_copy_and_what_the_server_writes_stays_there(self):
        self.assertEqual(self.lend('node_modules'), [])
        there = self.copy / 'node_modules'
        self.assertFalse(forge_posix.is_link(there))
        self.assertEqual(sorted(os.listdir(there)), ['.package-lock.json', '.prisma', 'react'])        # a cache is made anew
        self.assertTrue(self.same('node_modules/react/index.js'))
        self.assertFalse(self.same('node_modules/.prisma/client/index.js'))
        (there / '.prisma/client/index.js').write_text('another')
        (there / '.vite').mkdir()
        self.assertEqual((self.repo / 'node_modules/.prisma/client/index.js').read_text(), 'generated')
        self.assertEqual(os.listdir(self.repo / 'node_modules/.vite'), ['deps'])

    def test_a_package_of_the_project_itself_is_the_one_of_the_copy(self):
        package = json.dumps(dict(name='ui', main='dist/index.js', exports={'.': {'import': './dist/index.js'}, './x': ['./src/x.js']}))
        self.fill(self.repo, {'packages/ui/package.json': package, 'packages/ui/src/x.js': 'old', 'packages/ui/dist/index.js': 'built',
                              'packages/ui/notes/a.txt': 'x', '../elsewhere/tool/index.js': 'tool'})
        self.fill(self.copy, {'packages/ui/package.json': package, 'packages/ui/src/x.js': 'new'})
        for name, to in (('ui', '../packages/ui'), ('again', 'react'), ('tool', '../../elsewhere/tool')):
            forge_posix.link_folder(to, self.repo / 'node_modules' / name)
        self.assertEqual(self.lend('node_modules'), [])
        there = self.copy / 'node_modules'
        self.assertEqual((there / 'ui/src/x.js').read_text(), 'new')
        self.assertEqual((there / 'ui/dist/index.js').read_text(), 'built')       # no commit has it, and package.json names it
        self.assertFalse((there / 'ui/notes').exists())
        self.assertFalse(self.same('packages/ui/dist/index.js'))
        self.assertTrue(os.path.samefile(there / 'again', there / 'react'))
        self.assertEqual((there / 'tool/index.js').read_text(), 'tool')
        self.assertEqual(Path(os.path.realpath(there / 'tool')), self.root / 'elsewhere/tool')

    @unittest.skipIf(os.name == 'nt', 'npm writes programs there, no links')
    def test_the_programs_of_the_packages_are_there(self):
        self.fill(self.repo, {'node_modules/next/bin/next': 'x', 'web/node_modules/vite/bin.js': 'x'})
        (self.repo / 'node_modules/.bin').mkdir()
        (self.repo / 'node_modules/.bin/next').symlink_to('../next/bin/next')
        (self.repo / 'node_modules/.bin/whole').symlink_to(self.repo / 'node_modules/next/bin/next')
        (self.repo / 'node_modules/gone').symlink_to('nowhere')
        self.assertEqual(self.lend('node_modules', 'web/node_modules'), [])
        self.assertEqual(os.readlink(self.copy / 'node_modules/.bin/next'), '../next/bin/next')
        self.assertEqual(os.readlink(self.copy / 'node_modules/.bin/whole'), str(self.copy / 'node_modules/next/bin/next'))
        self.assertTrue((self.copy / 'web/node_modules/vite/bin.js').is_file())

    def test_what_a_setup_made_is_copied_and_other_folders_stay_links(self):
        self.fill(self.repo, {'src/generated/client.js': 'x', '.venv/pyvenv.cfg': 'x'})
        (self.copy / 'src').mkdir()
        self.assertEqual(self.lend('node_modules', '.venv', generated=['src/generated']), [])
        self.assertFalse(forge_posix.is_link(self.copy / 'src/generated'))
        self.assertFalse(self.same('src/generated/client.js'))
        self.assertTrue(forge_posix.is_link(self.copy / '.venv'))

    def test_files_are_copied_where_the_disk_has_no_hard_links(self):
        with mock.patch.object(os, 'link', side_effect=OSError(errno.EXDEV, 'another disk')) as tried:
            self.assertEqual(self.lend('node_modules'), [])
        self.assertEqual(tried.call_count, 1)
        self.assertFalse(self.same('node_modules/react/index.js'))
        self.assertEqual((self.copy / 'node_modules/react/index.js').read_text(), 'react')

    def test_the_link_stays_where_a_copy_would_take_too_long(self):
        with mock.patch.object(forge_packages, 'SECONDS', -1):
            told = self.lend('node_modules')
        self.assertEqual(told, [f'node_modules stays a link to {self.repo / "node_modules"}, since a copy of it did not work out: '
                                'it takes more than -1 s'])
        self.assertTrue(self.same('node_modules/react/index.js'))
        self.assertEqual(os.listdir(self.copy), ['node_modules'])


if __name__ == '__main__':
    unittest.main()
