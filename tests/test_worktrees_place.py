"""Where a run's worktrees stand: beside the project or, where this user cannot make a folder there, in forge's own data folder.
A dev container mounts the project in /workspaces, which belongs to root: no run started there. The rule is wt_root_to_use in
scripts/forge_worktrees.py; a whole run that goes by it is in test_script_run.PlaceTests."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import forge_registry  # noqa: E402
import forge_worktrees  # noqa: E402

EVERYWHERE = not hasattr(os, 'geteuid') or os.geteuid() == 0      # Windows does not go by the folder's mode


def close(case, folder):
    """No folder for worktrees can be made in `folder` from now on: it is somebody else's. Root can make one everywhere, so a file
    stands in its place there."""
    if EVERYWHERE:
        (folder / '.forge-worktrees').write_text('')
    else:
        folder.chmod(0o555)
        case.addCleanup(folder.chmod, 0o755)


class RuleTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.shop = self.project('work', 'the shop')

    def project(self, *names):
        folder = self.root.joinpath(*names)
        folder.mkdir(parents=True)
        return folder

    def places(self, repo, run='x'):
        return [Path(root) for root in forge_worktrees.wt_roots(str(repo), run)]

    def to_use(self, repo, run='x'):
        return Path(forge_worktrees.wt_root_to_use(str(repo), run))

    def test_a_run_goes_beside_its_project_and_into_forges_own_folder_only_where_it_may_not(self):
        beside, own = self.places(self.shop)
        self.assertEqual(beside, self.root / 'work' / '.forge-worktrees' / 'x')
        self.assertEqual(own.parent.parent.parent, forge_registry.data_home().resolve() / 'worktrees')
        self.assertRegex(own.parent.parent.name, r'^the-shop-[0-9a-f]{8}$')
        self.assertEqual(self.to_use(self.shop), beside)
        self.assertEqual(os.listdir(self.root / 'work'), ['the shop'])       # looking left nothing there
        close(self, self.root / 'work')
        self.assertEqual(self.to_use(self.shop), own)
        self.assertFalse(own.parent.parent.exists())

    def test_the_folder_beside_can_be_there_and_be_somebody_elses(self):
        (self.root / 'work' / '.forge-worktrees').mkdir()
        self.assertEqual(self.to_use(self.shop), self.places(self.shop)[0])
        with mock.patch.object(os, 'mkdir', side_effect=PermissionError(13, 'Permission denied')) as tried:
            self.assertEqual(self.to_use(self.shop), self.places(self.shop)[1])
        self.assertEqual(Path(tried.call_args[0][0]).parent, self.root / 'work' / '.forge-worktrees')
        with mock.patch.object(os, 'mkdir', side_effect=OSError(28, 'No space left on device')):
            self.assertEqual(self.to_use(self.shop), self.places(self.shop)[0])        # git says that better

    def test_a_run_stays_where_it_has_its_worktrees(self):
        beside, own = self.places(self.shop)
        own.mkdir(parents=True)
        self.addCleanup(own.rmdir)
        self.assertEqual((self.to_use(self.shop), forge_worktrees.wt_root(str(self.shop), 'x')), (own, str(own)))
        beside.mkdir(parents=True)           # a run of the project next to it, by the same name
        self.assertEqual(self.to_use(self.shop), own)
        old = self.places(self.shop, 'old')[0]
        old.mkdir()
        with mock.patch.object(forge_worktrees, '_takes_folders', return_value=False):
            self.assertEqual(self.to_use(self.shop, 'old'), old)

    def test_what_stands_in_either_place_is_the_runs_and_what_stands_in_another_projects_is_not(self):
        other = self.project('elsewhere', 'the shop')
        roots = forge_worktrees.wt_roots(str(self.shop), 'x')

        def owner(folder, branch='refs/heads/forge/x/a'):
            return forge_worktrees.owner(str(Path(folder) / 'a'), branch, 'x', ['a'], roots)
        self.assertEqual([owner(root) for root in roots], ['task', 'task'])
        self.assertEqual([owner(root) for root in forge_worktrees.wt_roots(str(other), 'x')], [None, None])
        self.assertIsNone(owner(roots[1], 'refs/heads/main'))
        self.assertIsNone(forge_worktrees.owner(roots[1], 'refs/heads/forge/x/a', 'x', ['a'], roots))


if __name__ == '__main__':
    unittest.main()
