"""What the extensions of a plan are found by (scripts/forge_extensions.py): the paths a goal names, the list in a task's folder.

Without test_forge's stand-in CLIs, so that they run on native Windows too. Runs are in test_extensions_run.py.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import forge_extensions as fx  # noqa: E402

DATA = {'extensions': {'design': {'folders': ['design/boards', 'design/system']}, 'svg': {'folders': ['art/svg', 'voice']}}}


class NamesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.repo = Path(folder.name)
        board = self.repo / 'design' / 'boards' / 'shop'
        board.mkdir(parents=True)
        (board / 'page.html').write_text('<main>\n')

    def test_a_board_is_its_whole_folder_and_brings_the_system_along(self):
        (self.repo / 'design' / 'system').mkdir()
        for text in ('Build design/boards/shop.', 'Build `design/boards/shop/page.html`, as drawn.', 'See design\\boards\\shop\\page.html'):
            self.assertEqual(fx.named_paths(DATA, text, self.repo), ['design/boards/shop', 'design/system'], text)

    def test_only_what_is_there_and_named_as_a_path(self):
        (self.repo / 'voice').mkdir()
        for text in ('Draw a board of the shop', 'design/boards/gone', 'my-design/boards/shop', 'Give it a voice', 'xdesign/boards/shop'):
            self.assertEqual(fx.named_paths(DATA, text, self.repo), [], text)

    def test_a_folder_in_a_folder_is_named_once(self):
        self.assertEqual(fx.named_paths(DATA, 'design/boards/shop, then all of design/boards', self.repo), ['design/boards'])

    def test_a_task_file_is_read_with_care(self):
        (self.repo / 'tasks' / 'a').mkdir(parents=True)
        (self.repo / 'tasks' / 'a' / 'extensions').write_text(''.join(one + '\n' for one in ('design', 'design', '../x', 'svg', 'c1', 'c2', 'c3')))
        self.assertEqual(fx.task_uses(self.repo, 'a'), ['design', 'svg', 'c1', 'c2'])
        self.assertEqual(fx.task_uses(self.repo, 'gone'), [])


if __name__ == '__main__':
    unittest.main()
