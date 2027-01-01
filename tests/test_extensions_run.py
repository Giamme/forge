"""The extensions of the dashboard app inside a run (scripts/forge_extensions.py), from the planner's prompt to the attempt.

The app is a stand-in: a program that says which extensions are on, whether it is open and nothing else. What it says is in
app.json. Runs go through test_forge's stand-in CLIs, in which the prompt with TASK_a writes a.txt.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_extensions as fx  # noqa: E402

CRITERIA = '\n\n## Acceptance criteria\n\n- the file exists'
APP = '''#!/usr/bin/env python3
import json, pathlib, sys
here = pathlib.Path(__file__).resolve().parent
said = json.loads((here / 'app.json').read_text())
with open(here / 'asked', 'a') as f: f.write(' '.join(sys.argv[1:]) + '\\n')
if sys.argv[1] == 'status': print(json.dumps({'running': said['open']})); sys.exit(0 if said['open'] else 3)
if '--for-tasks' in sys.argv and not said.get('old'): print(json.dumps({'version': 1, 'extensions': said['extensions']})); sys.exit()
sys.exit(2)
'''


class ExtensionsCase(unittest.TestCase):
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        claude = self.root / 'bin' / 'claude'       # one that takes tools servers, as the real one does
        claude.write_text(claude.read_text().replace("print('--resume -p", "print('--mcp-config --resume -p"))
        self.app = self.root / 'app'
        self.app.mkdir()
        self.skills = {}
        for name in ('forge-design', 'forge-svg'):
            folder = self.app / 'skills' / name
            folder.mkdir(parents=True)
            (folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: How to draw.\n---\n\nDraw with care.\n')
            self.skills[name] = {'name': name, 'path': str(folder)}
        program = self.app / 'forge-dash'
        program.write_text(APP)
        program.chmod(0o755)
        self.env.update(FORGE_DASH_BIN=str(program), FORGE_EXTENSIONS='on')
        self.says()
        before = {name: os.environ.get(name) for name in ('FORGE_DASH_BIN', 'FORGE_EXTENSIONS')}
        os.environ.update({name: self.env[name] for name in before})
        self.addCleanup(lambda: [os.environ.pop(name) if value is None else os.environ.__setitem__(name, value) for name, value in before.items()])

    def says(self, extensions=None, is_open=True, **more):
        tool = {'name': 'design__board', 'title': 'A board', 'description': 'Makes a board.', 'input': {'type': 'object'}}
        design = {'id': 'design', 'name': 'Design', 'about': 'Draws the screens of an app', 'when': 'A screen has to look right',
                  'folders': ['design/boards', 'design/system'], 'skill': self.skills['forge-design'], 'tools': [tool]}
        svg = {'id': 'svg', 'name': 'SVG Studio', 'about': 'Draws icons', 'when': '', 'folders': ['art/svg', 'voice'], 'skill': self.skills['forge-svg'],
               'tools': [dict(tool, name='svg__draw')]}
        (self.app / 'app.json').write_text(json.dumps(dict(open=is_open, extensions=[design, svg] if extensions is None else extensions, **more)))

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo, env=self.env, text=True, stderr=subprocess.STDOUT)

    def board(self, name='shop', file='page.html', text='<main>\n'):
        folder = self.repo / 'design' / 'boards' / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / file).write_text(text)
        return f'design/boards/{name}'

    def forge(self, command, plan, *args, code=0):
        done = self.run_script('forge-parallel.sh', command, plan, *args)
        self.assertEqual(done.returncode, code, done.stdout)
        return done.stdout

    def python(self, script, *args, code=0):
        done = subprocess.run([sys.executable, str(ROOT / 'scripts' / script), *map(str, args)], cwd=self.repo, env=self.env, text=True, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE)
        self.assertEqual(done.returncode, code, done.stdout + done.stderr)
        return done.stdout if code == 0 else done.stderr

    def tasks(self, *rows, name='plan'):
        """rows: (id, files, the extensions it works with)."""
        plan = self.root / name
        plan.mkdir()
        (plan / 'tasks.tsv').write_text(''.join(f'{tid}\t-\tlow\t{files}\topus\tsol\t{tid.upper()}\n' for tid, files, _uses in rows))
        for tid, _files, uses in rows:
            (plan / 'tasks' / tid).mkdir(parents=True)
            (plan / 'tasks' / tid / 'prompt.md').write_text(f'Implement change. TASK_{tid}')
            if uses:
                (plan / 'tasks' / tid / 'extensions').write_text(''.join(one + '\n' for one in uses))
        return plan

    def planned(self, *rows, args=(), **more):
        plan = self.tasks(*(rows or (('a', 'a.txt', ['design']), ('b', 'b.txt', []))), **more)
        self.said = self.forge('plan', plan, '--repo', self.repo, '--no-memory', *args)
        return plan

    def auto(self, goal, *args, code=0):
        plan, path = self.root / 'plan', self.root / 'goal.md'
        path.write_text(goal)
        return plan, self.forge('auto', plan, '--repo', self.repo, '--goal-file', path, '--planner', 'sol', '--dwarf', 'sol', '--qa', 'opus', '--explore', '0',
                                '--no-memory', *args, code=code)


class NamesTests(ExtensionsCase):
    def data(self):
        return {'extensions': {'design': {'folders': ['design/boards', 'design/system']}, 'svg': {'folders': ['art/svg', 'voice']}}}

    def test_a_board_is_its_whole_folder_and_brings_the_system_along(self):
        self.board()
        (self.repo / 'design' / 'system').mkdir()
        for text in ('Build design/boards/shop.', 'Build `design/boards/shop/page.html`, as drawn.', 'See design\\boards\\shop\\page.html'):
            self.assertEqual(fx.named_paths(self.data(), text, self.repo), ['design/boards/shop', 'design/system'], text)

    def test_only_what_is_there_and_named_as_a_path(self):
        self.board()
        (self.repo / 'voice').mkdir()
        for text in ('Draw a board of the shop', 'design/boards/gone', 'my-design/boards/shop', 'Give it a voice', 'xdesign/boards/shop'):
            self.assertEqual(fx.named_paths(self.data(), text, self.repo), [], text)

    def test_a_folder_in_a_folder_is_named_once(self):
        self.board()
        self.assertEqual(fx.named_paths(self.data(), 'design/boards/shop, then all of design/boards', self.repo), ['design/boards'])

    def test_a_task_file_is_read_with_care(self):
        plan = self.tasks(('a', 'a.txt', ['design', 'design', '../x', 'svg', 'c1', 'c2', 'c3']))
        self.assertEqual(fx.task_uses(plan, 'a'), ['design', 'svg', 'c1', 'c2'])
        self.assertEqual(fx.task_uses(plan, 'gone'), [])


class PlanTests(ExtensionsCase):
    def reply(self, *tasks):
        return 'The plan.\n```forge-plan\n%s\n```\n' % json.dumps({'tasks': [dict(
            {'id': tid, 'deps': [], 'difficulty': 'low', 'files': [f'{tid}.txt'], 'title': 'Add ' + tid, 'approach': '',
             'prompt': f'Implement change. TASK_{tid}{CRITERIA}'}, **more) for tid, more in tasks]})

    def test_the_planner_hears_what_there_is_and_a_task_names_it(self):
        self.scenario({'change.qa.1': {'findings': self.reply(('a', {'extensions': ['design', 'gone', 'design']}), ('b', {})), 'verdict': 'none'}})
        plan, said = self.auto('Add a shop.\n', '--plan', 'always')
        prompt = (plan / 'planner.prompt').read_text()
        self.assertIn('- `design` (Design): Draws the screens of an app. A screen has to look right.\n   - `svg` (SVG Studio): Draws icons.\n', prompt)
        self.assertIn('- `extensions`: optional.', prompt)
        self.assertEqual((plan / 'tasks/a/extensions').read_text(), 'design\n')
        self.assertFalse((plan / 'tasks/b/extensions').exists())
        self.assertIn("names 'gone', which is no extension of this plan: left out", said)
        self.assertIn('  task a: Design\n', said)
        self.assertNotIn('task b:', said)
        # The skill is the plan's own copy.
        kept = json.loads((plan / 'extensions.json').read_text())['extensions']['design']
        self.assertEqual(Path(kept['skill']['path']), plan / 'extensions/design/forge-design')
        self.assertTrue((plan / 'extensions/design/forge-design/SKILL.md').is_file())
        self.assertEqual(kept['tools'], ['design__board'])

    def test_a_wrong_type_goes_back(self):
        bad = self.reply(('a', {'extensions': 'design'}))
        self.scenario({'change.qa.1': {'findings': bad, 'verdict': 'none'}, 'a.qa.1': {'findings': bad, 'verdict': 'none'}})
        _plan, said = self.auto('Add a shop.\n', '--plan', 'always', code=4)
        self.assertIn('`extensions` is not a list of names', said)

    def test_subtasks_have_their_own_or_their_tasks(self):
        part = {'deps': [], 'difficulty': 'low', 'approach': '', 'prompt': 'Implement change.' + CRITERIA}
        parts = [dict(part, id='one', title='One', files=['a/one.txt'], extensions=['svg']), dict(part, id='two', title='Two', files=['a/two.txt'])]
        self.scenario({'change.qa.1': {'findings': self.reply(('a', {'files': ['a'], 'extensions': ['design'], 'subtasks': parts})), 'verdict': 'none'}})
        plan, _said = self.auto('Add a shop.\n', '--plan', 'always')
        sub = plan / 'tasks/a/sub'
        self.assertEqual([fx.task_uses(sub, one) for one in ('one', 'two')], [['svg'], ['design']])
        self.assertEqual(list(fx.offered(sub)), ['design', 'svg'])
        self.assertEqual(fx.view(plan)['tasks'], {'a': ['design'], 'a/one': ['svg'], 'a/two': ['design']})

    def test_a_goal_of_one_task_gets_the_extension_whose_files_it_names(self):
        self.board()
        plan, said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        self.assertEqual((plan / 'tasks/task/extensions').read_text(), 'design\n')
        self.assertIn('committed first: design/boards/shop (1 file that no commit has;', said)
        self.assertNotIn('uncommitted changes', said)
        # Nothing is done before the run starts.
        self.assertIn('?? design/', self.git('status', '--short'))

    def test_the_warning_stays_for_everything_else(self):
        self.board()
        (self.repo / 'base.txt').write_text('mine\n')
        _plan, said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        self.assertIn('has uncommitted changes', said)

    def test_a_plan_is_what_it_was_without_the_app(self):
        def made(name, **env):
            self.env.update(env)
            folder = self.root / name
            folder.mkdir()
            (folder / 'goal.md').write_text('Build the page of design/boards/shop.\n')
            self.python('forge_extensions.py', 'ask', folder, self.repo)
            self.python('forge-planner.py', 'prompt', '--plan', folder, '--goal-file', folder / 'goal.md', '--repo', self.repo)
            return (folder / 'planner.prompt').read_bytes(), (folder / 'extensions.json').exists()
        self.assertTrue(made('with')[1])
        off = made('off', FORGE_EXTENSIONS='off')
        self.assertFalse(off[1])
        self.assertNotIn(b'xtension', off[0])
        self.assertEqual(made('gone', FORGE_EXTENSIONS='on', FORGE_DASH_BIN=str(self.root / 'none')), off)
        self.env['FORGE_DASH_BIN'] = str(self.app / 'forge-dash')
        self.says(old=True)     # an app that does not know --for-tasks
        self.assertEqual(made('old'), off)
        self.says(extensions=[])
        self.assertEqual(made('none'), off)

    def test_a_plan_by_hand_is_checked(self):
        plan = self.planned()
        self.assertIn('  task a: Design\n', self.said)
        self.assertTrue((plan / 'extensions.json').is_file())
        wrong = self.tasks(('a', 'a.txt', ['figma']), name='wrong')
        said = self.forge('plan', wrong, '--repo', self.repo, '--no-memory', code=3)
        self.assertIn('task a uses the extension figma, and there is design and svg here', said)
        self.env['FORGE_DASH_BIN'] = str(self.root / 'none')
        alone = self.tasks(('a', 'a.txt', ['design']), name='alone')
        self.assertIn('the dashboard app is not here or has none turned on', self.forge('plan', alone, '--repo', self.repo, '--no-memory', code=3))

    def test_nobody_is_asked_for_a_plan_by_hand_that_names_none(self):
        self.planned(('a', 'a.txt', []))
        self.assertFalse((self.app / 'asked').exists())

    def test_one_is_taken_away_and_given_back(self):
        plan = self.planned()
        said = self.python('forge-control.py', 'extensions', plan, 'a', '-design')
        self.assertIn('task a works without an extension (was design)', said)
        self.assertFalse((plan / 'tasks/a/extensions').exists())
        said = json.loads(self.python('forge-control.py', 'extensions', plan, 'b', '+svg', '+design', '--json'))
        self.assertEqual(said['changed'], {'action': 'extensions', 'task': 'b', 'key': 'extensions', 'value': 'svg design', 'previous': None})
        self.assertEqual(said['controls']['extensions']['tasks'], {'b': ['svg', 'design']})
        self.assertEqual(fx.task_uses(plan, 'b'), ['svg', 'design'])
        self.assertIn('figma: no extension that this plan can use. It has design, svg', self.python('forge-control.py', 'extensions', plan, 'b', '+figma', code=2))
        self.python('forge-control.py', 'extensions', plan, 'b', '--clear', '+svg')
        self.assertEqual(fx.task_uses(plan, 'b'), ['svg'])
        self.assertIn('  task b: SVG Studio\n', self.python('forge_extensions.py', 'table', plan))

    def test_the_front_door_shows_them(self):
        self.board()
        plan, _said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        shown = json.loads(self.python('forge-run.py', 'show', plan))['extensions']
        self.assertEqual(shown, {
            'extensions': [{'id': 'design', 'name': 'Design', 'about': 'Draws the screens of an app', 'skill': 'forge-design', 'tools': 1},
                           {'id': 'svg', 'name': 'SVG Studio', 'about': 'Draws icons', 'skill': 'forge-svg', 'tools': 1}],
            'tasks': {'task': ['design']}, 'first': [{'repo': '', 'path': 'design/boards/shop', 'files': 1}]})


class FirstTests(ExtensionsCase):
    def started(self, *args, code=0):
        plan, _said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        return plan, self.forge('run', plan, *args, code=code)

    def test_the_board_is_committed_alone_and_the_run_starts_from_it(self):
        self.board()
        (self.repo / 'base.txt').write_text('staged\n')
        self.git('add', 'base.txt')
        (self.repo / 'notes.txt').write_text('mine\n')
        plan, said = self.started()
        self.assertIn('committed design/boards/shop to ', said)
        self.assertEqual(self.git('show', '--stat', '--format=%s', 'HEAD').split('\n')[0], 'Add design/boards/shop')
        self.assertEqual(self.git('show', '--name-only', '--format=', 'HEAD').split(), ['design/boards/shop/page.html'])
        # What was staged and what was new stays as it was.
        self.assertEqual(self.git('status', '--short').splitlines(), ['M  base.txt', '?? notes.txt'])
        self.assertIn('design/boards/shop/page.html', self.git('ls-tree', '-r', '--name-only', 'forge/plan-integration'))
        kept = json.loads((plan / 'extensions.json').read_text())['first']
        self.assertEqual(kept[0]['commit'], self.git('rev-parse', 'HEAD').strip())
        # What is changed there later is not the run's any more.
        self.board(text='<main>later\n')
        self.assertEqual(fx.waits(plan), [])

    def test_what_changed_since_the_plan_goes_along(self):
        self.board()
        self.git('add', 'design')
        self.git('commit', '-qm', 'board')
        self.board(text='<main>new\n')
        plan, _said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        self.board(file='second.html')
        self.forge('run', plan)
        self.assertEqual(self.git('show', '--name-only', '--format=%s', 'HEAD').split('\n')[:4],
                         ['Update design/boards/shop', '', 'design/boards/shop/page.html', 'design/boards/shop/second.html'])

    def test_one_that_the_person_committed_meanwhile_is_left_alone(self):
        self.board()
        plan, _said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        self.git('add', 'design')
        self.git('commit', '-qm', 'mine')
        self.forge('run', plan)
        self.assertEqual(self.git('log', '-1', '--format=%s').strip(), 'mine')

    def test_hooks_are_off_unless_they_are_wanted(self):
        self.board()
        hook = self.repo / '.git/hooks/pre-commit'
        hook.parent.mkdir(exist_ok=True)
        hook.write_text('#!/bin/sh\necho "no boards here" >&2\nexit 1\n')
        hook.chmod(0o755)
        plan, _said = self.auto('Build the page of design/boards/shop.\n', '--plan', 'never')
        self.env['FORGE_COMMIT_HOOKS'] = 'on'
        before = self.git('rev-parse', 'HEAD')
        said = self.forge('run', plan, code=3)
        self.assertIn('design/boards/shop in repo could not be committed, and the run starts from the last commit: no boards here. Commit it, then start', said)
        self.assertEqual(self.git('rev-parse', 'HEAD'), before)
        self.assertEqual(self.git('status', '--short').splitlines(), ['?? design/'])
        self.assertEqual(self.calls(), [])
        del self.env['FORGE_COMMIT_HOOKS']
        self.forge('run', plan)
        self.assertEqual(self.git('log', '-1', '--format=%s').strip(), 'Add design/boards/shop')


class AttemptTests(ExtensionsCase):
    def record(self, plan, task='a'):
        return json.loads((plan / 'tasks' / task / 'dwarf.skills').read_text())

    def test_the_implementer_has_the_skill_and_the_tools_and_the_reviewer_the_files(self):
        plan = self.planned()
        self.forge('run', plan)
        record = self.record(plan)
        self.assertEqual([(one['name'], one['why']) for one in record['skills']], [('forge-design', 'extension')])
        self.assertEqual(record['servers'], [{'name': 'forge', 'how': 'mcp', 'tools': ['design__board']}])
        # The tools write into the worktree of the attempt, not into the person's checkout.
        config = json.loads(Path(record['args'][record['args'].index('--mcp-config') + 1]).read_text())
        args = config['mcpServers']['forge']['args']
        worktree = args[args.index('--project') + 1]
        self.assertNotEqual(os.path.realpath(worktree), os.path.realpath(self.repo))
        self.assertTrue(worktree.endswith('/a'), worktree)
        self.assertEqual(args[:3], ['mcp', '--tools', 'design__board'])
        self.assertEqual(args[args.index('--by') + 1], "the run's task a")
        said = (plan / 'tasks/a/dwarf.input').read_text()
        self.assertIn('- **Design**: Draws the screens of an app. Its skill is `forge-design`: read it before you begin. Its tools have names that begin with '
                      '`design__`. Its files are in `design/boards` and `design/system`.', said)
        review = (plan / 'tasks/a/qa.input').read_text()
        self.assertIn('- Design keeps its files in `design/boards` and `design/system`.', review)
        self.assertNotIn('forge-design', review)
        for name in ('dwarf.input', 'qa.input'):
            self.assertNotIn('Extensions', (plan / 'tasks/b' / name).read_text())
        self.assertFalse((plan / 'tasks/b/dwarf.skills').exists())

    def test_with_the_app_closed_it_goes_by_files_and_skill(self):
        plan = self.planned()
        self.says(is_open=False)
        self.forge('run', plan)
        record = self.record(plan)
        self.assertEqual([one['name'] for one in record['skills']], ['forge-design'])
        self.assertNotIn('servers', record)
        self.assertIn('the app is not open, so the tools of Design are not there: the task goes by files and skill', record['notes'])

    def test_one_that_was_turned_off_meanwhile_gives_no_tools(self):
        plan = self.planned()
        self.says(extensions=[])
        self.forge('run', plan)
        record = self.record(plan)
        self.assertEqual([one['name'] for one in record['skills']], ['forge-design'])
        self.assertIn('Design is not on in the app any more: the task goes by files and skill', record['notes'])


if __name__ == '__main__':
    unittest.main()
