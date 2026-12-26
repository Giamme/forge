"""A whole run in a project whose .forge/setup links two folders of the project into each worktree, as people do with node_modules."""
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tests'))
import test_harness_processes as H  # noqa: E402

LINKED = ('node_modules', 'measurements')


class Look(H.WholeRunTests):
    def left(self) -> str:
        return ', '.join('%s has %d of 2 files' % (name, sum(p.is_file() for p in (self.repo / name).rglob('*'))) for name in LINKED)

    def test_junction(self):
        settings = self.root / 'config' / 'forge'
        settings.mkdir(parents=True)
        tiers = ('low', 'medium', 'high')
        (settings / 'decide.json').write_text(json.dumps(dict(version=1, profiles=dict(mine=dict(
            routing=dict(dwarf={tier: ['sonnet:low:claude'] for tier in tiers}, qa={tier: ['opus:low:claude'] for tier in tiers},
                         final_reviewer='opus:low:claude'),
            policy=dict(qa_threshold='P1', timeout=300, explore=0))))))
        (self.repo / '.gitignore').write_text(''.join(name + '/\n' for name in LINKED) if H.forge_proc.IS_WINDOWS
                                              else ''.join(name + '\n' for name in LINKED))
        for name in LINKED:
            (self.repo / name / 'deep').mkdir(parents=True)
            (self.repo / name / 'top.txt').write_text('mine')
            (self.repo / name / 'deep' / 'more.txt').write_text('mine')
        link = 'MSYS_NO_PATHCONV=1 cmd /c mklink /J %s "%s"\n' if H.forge_proc.IS_WINDOWS else 'ln -s "%.0s%s" .\n'
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge' / 'setup').write_bytes(''.join(link % (name, self.repo / name) for name in LINKED).encode())
        self.git('add', '.')
        self.git('commit', '-qm', 'the set-up')
        self.does(works='added.txt')
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--profile', 'mine')['plan_dir'])
        said = [subprocess.run(['git', '--version'], capture_output=True, text=True).stdout.strip(), 'before: ' + self.left()]
        self.front('start', plan)
        said.append('the run ended with %s: %s' % (self.over(plan), self.left()))
        said.append('set-up: ' + ' / '.join(one.read_text(errors='replace').strip().replace('\n', ' ')[:200] for one in plan.glob('tasks/*/setup.out')))
        self.after(plan, 'verify')
        self.after(plan, 'review')
        self.after(plan, 'integrate', '--approved')
        said.append('integrated: ' + self.left())
        root = Path((plan / 'wt_root').read_text().strip())
        self.forge('forge-runs-rm.py', plan, '--yes', '--worktrees', '--branches')
        said.append('deleted: ' + self.left() + '; its worktrees\' folder is ' + ('there: ' + ', '.join(
            sorted(p.relative_to(root).as_posix() for p in root.rglob('*'))[:8]) if root.exists() else 'gone'))
        print('\n'.join('LOOK ' + line for line in said), file=sys.stderr)
