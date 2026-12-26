"""What forge does where Windows lets the person make no symbolic link. It says what it sees (LOOK) and judges nothing."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'tests'), str(ROOT / 'ui'), str(ROOT / 'scripts')]
import test_harness_processes as H  # noqa: E402
from forge_brief import proposals  # noqa: E402
from forge_ui import reader  # noqa: E402


def script(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), ROOT / 'scripts' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def look(what, ask):
    try:
        said = ask()
    except BaseException as error:
        said = 'FAILED: %s: %s' % (type(error).__name__, error)
        if not isinstance(error, OSError):
            traceback.print_exc()
    print('LOOK %s: %s' % (what, said), file=sys.stderr)


class Person(H.WholeRunTests):
    test_a_run_goes_from_its_goal_into_main_and_is_deleted = None

    def final(self, plan):
        def shown():
            link = plan / 'final-review'
            there = sorted(p.relative_to(plan).as_posix() for p in [*plan.glob('final-review-*'), *plan.glob('integrate-*/final-review')])
            leads = os.path.relpath(os.path.realpath(link), os.path.realpath(plan)) if os.path.lexists(link) else 'is not there'
            real = reader._published(reader._Read(plan))
            review = script('forge-issues').whole_run_review(plan)
            return 'reviews %s; final-review %s; the run\'s page takes %s; forge issues takes %s' % (
                there, leads, real and os.path.relpath(real, os.path.realpath(plan)), review and review.name)
        return shown

    def test_person(self):
        settings = self.root / 'config' / 'forge'
        settings.mkdir(parents=True)
        tiers = ('low', 'medium', 'high')
        (settings / 'decide.json').write_text(json.dumps(dict(version=1, profiles=dict(mine=dict(
            routing=dict(dwarf={tier: ['sonnet:low:claude'] for tier in tiers}, qa={tier: ['opus:low:claude'] for tier in tiers},
                         final_reviewer='opus:low:claude'),
            policy=dict(qa_threshold='P1', timeout=300, explore=0))))))
        self.does(works='added.txt')
        (self.root / 'goal.md').write_text('Add a file.\n')
        plan = Path(self.front('plan', '--repo', self.repo, '--goal-file', self.root / 'goal.md', '--plan', 'never',
                               '--profile', 'mine')['plan_dir'])
        self.front('start', plan)
        self.over(plan)
        self.after(plan, 'review')
        look('after the final review', self.final(plan))
        look('a change of the plan', lambda: proposals._validate_new(plan, (plan / 'tasks.tsv').read_text(), 6) or 'checked')
        self.after(plan, 'integrate', '--approved')
        look('after integrate, with a final review of its own', self.final(plan))

    def test_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            (tmp / 'from' / 'node_modules' / 'a').mkdir(parents=True)
            (tmp / 'to').mkdir()
            subprocess.run(['git', 'init', '-q', str(tmp / 'repo')], check=True)
            (tmp / 'repo' / 'f').write_text('x')
            for args in (['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x']):
                subprocess.run(['git', '-C', str(tmp / 'repo'), *args], check=True)
            first = script('forge-fail-first')
            look('fail-first', lambda: first.export(tmp / 'repo', 'HEAD', tmp / 'to', deps_from=tmp / 'from') or
                 'the tests %s the dependencies' % ('have' if (tmp / 'to' / 'node_modules' / 'a').is_dir() else 'do not have'))
            sub = script('forge-submodules')
            (tmp / 'sub').mkdir()
            subprocess.run(['git', 'init', '-q', str(tmp / 'lib')], check=True)
            blob = subprocess.run(['git', '-C', str(tmp / 'lib'), 'hash-object', '-w', '--stdin'], input=b'a.txt', capture_output=True, check=True)
            subprocess.run(['git', '-C', str(tmp / 'lib'), 'update-index', '--add', '--cacheinfo',
                            '120000,%s,link' % blob.stdout.decode().strip()], check=True)
            subprocess.run(['git', '-C', str(tmp / 'lib'), '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x'], check=True)
            look('a submodule with a link', lambda: sub.export(str(tmp / 'lib' / '.git'), 'HEAD', str(tmp / 'sub')) or
                 '%s' % [(p.name, p.is_symlink(), None if p.is_symlink() else p.read_text()) for p in (tmp / 'sub').iterdir()])
