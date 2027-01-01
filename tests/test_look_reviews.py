"""What the reviews see of a project's pages (scripts/forge-screenshots.py) when forge opens them itself.

ReviewTests replace the look at the page: they are about what is looked at, what the reviewer and the run are told, and
what is kept. RunTests open real pages: a run with fake models whose implementer writes a button that nobody can press.
What a project's own .forge/screenshots does is in test_screenshots.py, the look itself in test_look.py."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

from test_look import ALIVE, BROWSER, DEAD, needs_browser
try:
    import test_forge as fixtures
except ImportError:         # native Windows has no fcntl
    fixtures = None

ROOT = Path(__file__).resolve().parents[1]
PNG = b'\x89PNG\r\n\x1a\n'
DEAD_NOTE = 'A click on "Start night" does not reach it: it lands on <div id="scene">, because pointer-events is none on <div id="ui">.'


def load():
    spec = importlib.util.spec_from_file_location('forge_screenshots', ROOT / 'scripts/forge-screenshots.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ReviewTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.repo, self.plan = self.root / 'repo', self.root / 'plan'
        self.repo.mkdir()
        self.shots, self.looks, self.pages = load(), [], {}
        for patch in (mock.patch.object(self.shots, 'run_look', self.look), mock.patch.dict(os.environ, FORGE_BROWSER=sys.executable)):
            patch.start()
            self.addCleanup(patch.stop)
        self.git('init', '-q')
        self.base = self.commit({'index.html': '<p>one</p>', 'app.js': '1', 'README.md': 'x', 'server.py': 'x'})
        self.tasks({'a': 'Make it nicer.'})

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), '-c', 'user.name=t', '-c', 'user.email=t@t', *args], check=True,
                              capture_output=True, text=True).stdout.strip()

    def commit(self, files, picture=None, notes=(), **found):
        """A commit with these files, and what a look at it finds: a picture for each window."""
        for name, text in files.items():
            (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
            (self.repo / name).write_text(text)
        self.git('add', '-A')
        self.git('commit', '-qm', 'as it is', '--allow-empty')
        sha = self.git('rev-parse', 'HEAD')
        self.pages[sha] = dict(picture=picture or 'as before', notes=list(notes), found=found)
        return sha

    def tasks(self, prompts):
        for task, text in prompts.items():
            (self.plan / 'tasks' / task).mkdir(parents=True, exist_ok=True)
            (self.plan / 'tasks' / task / 'prompt.md').write_text(text)
        (self.plan / 'tasks.tsv').write_text(''.join(f'{task}\t-\tlow\tindex.html\tsol\topus\tA\n' for task in prompts))
        (self.plan / 'repo').write_text(str(self.repo) + '\n')
        (self.plan / 'wt_root').write_text(str(self.root / 'wt') + '\n')

    def look(self, way, repo, commit, files, dest, log, phase, name, run_dir, deps=(), extra_env=None):
        self.looks.append((way.by, way.start, way.screens, phase, name, commit))
        page = self.pages[commit]
        images = []
        for width in (1280, 390) if not page['found'].get('reason') else ():
            (dest / f'index-{width}.png').write_bytes(PNG + page['picture'].encode())
            images.append(dict(file=f'index-{width}.png', commit=commit, route='/', width=width, notes=page['notes']))
        loaded = dict(loaded=['app.js', 'index.html']) if way.by == 'files' else {}
        return dict(dict(status='ok', reason=None, images=images, **loaded), **page['found'])

    def shot(self, *args):
        """(what it prints for the prompt, the lines of the run's output)"""
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(self.shots.main([str(arg) for arg in args]), 0)
        return out.getvalue(), err.getvalue().splitlines()

    def review(self, commit, task='a', attempt='1', base=None):
        return self.shot('review', self.plan, task, base or self.base, commit, attempt)

    def index(self, folder='tasks/a/qa-screens'):
        return json.loads((self.plan / folder / 'index.json').read_text())

    def test_the_reviewer_gets_the_pictures_and_what_stands_out_on_them(self):
        old = 'Console error: noise'
        self.pages[self.base]['notes'] = [old]
        attempt = self.commit({'app.js': '2'}, 'another look', [DEAD_NOTE, old])
        text, said = self.review(attempt)
        dest = self.plan / 'tasks/a/qa-screens'
        self.assertEqual([look[:5] for look in self.looks], [('files', None, '', 'after', 'a'), ('files', None, '', 'before', 'a')])
        self.assertTrue(text.startswith('Screens: forge opened the project\'s page in a browser, outside your sandbox, from its files,\n'
                                        'with this attempt and without it: the start page, in a wide window and in a phone\'s.\n'), text)
        for line in (f'After this attempt (commit {attempt[:12]}):', f'  - {dest / "after" / "index-390.png"} — / at 390',
                     f'Before it (the task\'s base, {self.base[:12]}):', f'  - {DEAD_NOTE} (index-1280.png, index-390.png)',
                     f'  - {old} (index-1280.png, index-390.png; it was so before, too)'):
            self.assertIn(line + '\n', text)
        self.assertIn('evidence=seen, unless the brief means it so or it was so before', text)
        self.assertEqual((dest / 'prompt.txt').read_text(encoding='utf-8'), text)
        self.assertEqual(len((dest / 'images.list').read_text().splitlines()), 4)
        # The run's output repeats what is new.
        self.assertEqual([line for line in said if 'on the page' in line], [f'forge: a: on the page: {DEAD_NOTE}'])
        index = self.index()
        self.assertEqual((index['status'], index['by'], index['asked'], index['after']['images'][0]['notes']),
                         ('ok', 'files', False, [DEAD_NOTE, old]))

    def test_where_nothing_stands_out_the_reviewer_is_told_that_too(self):
        text, _said = self.review(self.commit({'app.js': '2'}, 'another look'))
        self.assertIn('a click reaches every button, link and field that forge tried', text)

    def test_what_cannot_be_seen_takes_no_room_in_the_prompt(self):
        script, page = self.commit({'app.js': '2'}), self.commit({'index.html': '<p>one</p><!-- -->'})
        self.assertEqual(self.review(script), ('', []))
        self.assertEqual((self.index()['status'], self.index()['after']), ('same', {}))
        self.assertFalse((self.plan / 'tasks/a/qa-screens/after').exists())
        text, _said = self.review(page, base=script)
        self.assertEqual(text, 'Screens: forge opened the project\'s start page from its files, with this attempt and without it,\n'
                               'in a wide window and in a phone\'s. It looks the same.\n')
        # A script that the start page does not load: one look is enough to know it.
        self.looks.clear()
        self.assertEqual(self.review(self.commit({'tool.js': '1'}, 'the hour has changed'), base=page), ('', []))
        self.assertEqual(len(self.looks), 1)

    def test_a_change_that_no_page_can_show_opens_none(self):
        (self.plan / 'tasks/a/qa-screens').mkdir()
        for files in ({'README.md': 'y'}, {'server.py': 'y'}, {'tests/app.test.js': '1'}, {'.github/x.html': '1'}):
            self.assertEqual(self.review(self.commit(files)), ('', []))
        self.assertEqual(self.looks, [])
        self.assertFalse((self.plan / 'tasks/a/qa-screens').exists())
        # With a server of the project's own, its code makes the page.
        self.git('config', 'forge.screens', 'python3 server.py')
        self.review(self.commit({'server.py': 'z'}, 'another look'))
        self.assertEqual([look[:2] for look in self.looks], [('server', 'python3 server.py')] * 2)

    def test_a_section_names_the_views_and_can_say_none(self):
        self.tasks({'a': 'x\n\n## Screens\n\n- /shop at 390, press "Buy"\n\n## Acceptance criteria\n\n- it sells\n', 'b': '## Screens\n\nnone\n'})
        attempt = self.commit({'app.js': '2'})
        text, _said = self.review(attempt)
        self.assertEqual({look[2] for look in self.looks}, {'- /shop at 390, press "Buy"'})
        self.assertIn(', for what the brief\'s ## Screens section asks:\n  | - /shop at 390, press "Buy"\n', text)
        self.assertEqual(self.review(attempt, 'b'), ('', []))

    def test_where_nobody_sees_the_page_the_reviewer_reads_for_it_and_the_run_says_it_once(self):
        attempt = self.commit({'index.html': '<p>two</p>'})
        self.tasks({'a': 'x', 'b': 'y'})
        with mock.patch.dict(os.environ, FORGE_BROWSER='nowhere'):
            for task in 'ab':
                text, said = self.review(attempt, task)
                self.assertIn('Screens: nobody has seen what this attempt looks like. Forge could not open the page: FORGE_BROWSER names '
                              'nowhere, which is not there.\n', text)
                self.assertIn('does a style around it turn clicks off (pointer-events)', text)
                self.assertEqual(len(said), 1 if task == 'a' else 0)
            # Code of which nobody expects to see anything is reviewed as ever.
            self.assertEqual(self.review(self.commit({'app.js': '3'}), base=attempt), ('', []))
        self.assertEqual(self.looks, [])
        self.assertEqual((self.index('tasks/b/qa-screens')['status'], (self.plan / 'tasks/b/qa-screens/images.list').read_text()), ('unseen', ''))
        self.git('config', 'forge.screens', 'off')
        self.assertEqual(self.review(attempt, 'b'), ('', []))

    def test_a_page_that_turns_out_to_need_a_server_is_told_with_the_command_that_allows_it(self):
        why = 'its pages need the project\'s own server (`npm start`), which nobody has allowed forge to start: /built.js did not load'
        attempt = self.commit({'index.html': '<p>two</p>', 'package.json': '{"scripts": {"start": "node ."}}'}, status='unseen', reason=why)
        text, said = self.review(attempt)
        self.assertIn(f'Forge could not open the page: {why}.', text)
        self.assertEqual(said, [f'forge: nobody sees the pages of this run in its reviews: {why}. `forge screens on` lets forge run '
                                '`npm start` for them, in a throwaway copy of the project'])
        self.assertEqual((self.index()['reason'], self.index()['offer'], len(self.looks)), (why, 'npm start', 1))
        # Once somebody allows it the same commits are looked at after all.
        self.git('config', 'forge.screens', 'npm start')
        self.pages[attempt]['found'] = {}
        self.assertIn('from its own server (`npm start`)', self.review(attempt)[0])

    def test_a_page_that_does_not_open_any_more_is_something_to_look_into(self):
        attempt = self.commit({'index.html': ''}, status='failed', reason='/ did not open: x')
        text, said = self.review(attempt)
        self.assertIn('Forge could not capture this attempt (/ did not open: x;', text)
        self.assertIn('Before it, the page did open: find out why it does not now.', text)
        self.assertIn('the review capture of attempt 1 failed: / did not open: x', said[0])

    def test_a_page_that_was_not_there_before_is_judged_on_its_own(self):
        self.pages[self.base]['found'] = dict(status='unseen', reason='it has no index.html')
        text, said = self.review(self.commit({'index.html': '<p>new</p>'}, 'a first look', [DEAD_NOTE]))
        self.assertIn('No capture of the base (it has no index.html): judge the after images on their own.', text)
        self.assertIn(f'  - {DEAD_NOTE} (index-1280.png, index-390.png)\n', text)
        self.assertEqual((self.index()['status'], len(said)), ('ok', 2))

    def test_what_npm_installed_for_a_part_of_the_project_is_there_for_the_look(self):
        for name in ('web/package.json', 'api/package.json', 'package.json'):
            (self.root / 'copy' / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / 'copy' / name).write_text('{}')
        for name in ('first/web/node_modules', 'second/web/node_modules', 'second/api/node_modules', 'second/node_modules'):
            (self.root / name).mkdir(parents=True)
            (self.root / name / name.split('/')[0]).write_text('x')
        self.shots.link_modules(self.root / 'copy', (self.root / 'first', self.root / 'second'))
        self.assertTrue((self.root / 'copy/web/node_modules/first').is_file())
        self.assertTrue((self.root / 'copy/api/node_modules/second').is_file())
        self.assertFalse((self.root / 'copy/node_modules').exists())        # the export has linked that one already

    # --- the frames of a design board beside the pages

    def board(self, frames, name='shop'):
        """A commit with a design board of [(frame's file, width, its source)]. The program that draws one is there, and notes
        what it was asked for."""
        listed = [dict(id=f'f{number}', title=f'Frame {number}', file=f'frames/{file}', x=0, y=0, width=width, height=800,
                       **(dict(source=source) if source else {})) for number, (file, width, source) in enumerate(frames, 1)]
        folder = f'design/boards/{name}'
        # A project may keep its designs out of what `git archive` packs.
        sha = self.commit({f'{folder}/board.json': json.dumps(dict(forge_design_board=1, name='Shop', frames=listed)),
                           **{f'{folder}/frames/{file}': file for file, _width, _source in frames},
                           'design/system/tokens.css': ':root {}', '.gitattributes': 'design/** export-ignore'})
        tool = self.root / 'forge-dash'
        tool.write_text(f"""#!{sys.executable}
import os, sys
assert sys.argv[1:3] == ['board', 'shot'], sys.argv
board, frame, out = sys.argv[3], sys.argv[4], sys.argv[sys.argv.index('--out') + 1]
assert os.path.isfile(board + '/board.json') and os.path.isfile(board + '/../../system/tokens.css')
print(frame, file=open({str(self.root / 'drawn.txt')!r}, 'a'))
if os.environ.get('NO_BROWSER'):
    sys.exit('error: no Chrome was found')
open(out, 'wb').write({PNG!r} + frame.encode())
""")
        tool.chmod(0o755)
        patch = mock.patch.dict(os.environ, FORGE_DASH_BIN=str(tool))
        patch.start()
        self.addCleanup(patch.stop)
        return sha

    def drawn(self):
        path = self.root / 'drawn.txt'
        return path.read_text().split() if path.exists() else []

    @unittest.skipIf(os.name == 'nt', 'the stand-in program is a script')
    def test_the_frame_that_a_brief_names_stands_beside_the_picture_of_its_page(self):
        base = self.board([('start.html', 1280, dict(route='/')), ('start.html', 390, dict(url='http://localhost:5173/')),
                           ('start.html', 1280, dict(route='/', state='empty')), ('bag.html', 1280, None)])
        self.tasks({'a': 'Build design/boards/shop/frames/start.html as it was drawn.'})
        text, _said = self.review(self.commit({'app.js': '2'}, 'another look'), base=base)
        self.assertEqual(self.drawn(), ['f1', 'f2', 'f3'])          # the wide window, the phone's, and what else it names
        folder = self.plan / 'tasks/a/qa-screens/reference'
        self.assertIn(f'  - {folder / "index-390.png"} — Frame 2 (design/boards/shop/frames/start.html), to compare with '
                      'index-390.png\n', text)
        self.assertIn('structure, words, spacing, and colours by the tokens', text)
        self.assertNotIn('Reference images the brief gives', text)
        self.assertEqual([(one['file'], one['of']) for one in self.index()['references']],
                         [('index-1280.png', ['index-1280.png']), ('index-390.png', ['index-390.png']), ('frame-3.png', [])])
        attached = (folder.parent / 'images.list').read_text().splitlines()
        self.assertEqual([Path(path).relative_to(folder.parent).as_posix() for path in attached[:3]],
                         ['after/index-1280.png', 'after/index-390.png', 'reference/index-1280.png'])

    @unittest.skipIf(os.name == 'nt', 'the stand-in program is a script')
    def test_of_a_board_that_only_the_goal_names_the_frame_of_the_page_is_shown(self):
        base = self.board([('home.html', 1280, None), ('bag.html', 1280, None)])
        (self.plan / 'goal.txt').write_text('Build design/boards/shop/frames/home.html and design/boards/shop/frames/bag.html.\n')
        self.review(self.commit({'app.js': '2'}, 'another look'), base=base)
        self.assertEqual(self.drawn(), ['f1'])

    @unittest.skipIf(os.name == 'nt', 'the stand-in program is a script')
    def test_without_the_program_or_its_browser_a_review_is_as_it_was(self):
        base = self.board([('home.html', 1280, None)])
        attempt = self.commit({'app.js': '2'}, 'another look')
        plain, _said = self.review(attempt, base=base)
        self.assertEqual(self.drawn(), [])                          # no brief and no goal names the board
        self.tasks({'a': 'Build design/boards/shop.', 'b': 'Build design/boards/shop.'})
        folders = [str(self.plan / f'tasks/{task}/qa-screens') for task in 'ab']
        with mock.patch.dict(os.environ, FORGE_DASH_BIN=str(self.root / 'none')):
            text, said = self.review(attempt, 'b', base=base)
        self.assertEqual((text.replace(folders[1], folders[0]), [line for line in said if 'board' in line]), (plain, []))
        other = self.commit({'app.js': '3'}, 'one more look')
        with mock.patch.dict(os.environ, NO_BROWSER='1'):
            text, said = self.review(other, base=base)
        self.assertNotIn('design board', text)
        self.assertIn('no Chrome was found', '\n'.join(said))

    def test_the_same_commits_again_reuse_the_pictures(self):
        attempt = self.commit({'app.js': '2'}, 'another look')
        first = self.review(attempt)[0]
        self.assertEqual((self.review(attempt, attempt='1')[0], len(self.looks)), (first, 2))
        self.review(self.commit({'app.js': '4'}, 'a third look'), attempt='2')
        self.assertEqual(len(self.looks), 4)

    def test_the_review_of_a_whole_run_sees_what_its_tasks_ask_for_together(self):
        self.tasks({'a': '## Screens\n\n- /shop at 390\n- reference: board.png — the board\n', 'b': 'no pages', 'c': '## Screens\n\n- /shop at 390\n- /legal\n'})
        (self.plan / 'tasks/a/board.png').write_bytes(PNG)
        tip, out = self.commit({'server.py': '2', 'app.js': '2'}, 'another look'), self.plan / 'final-review-1'
        out.mkdir()
        text, said = self.shot('final', self.plan, self.base, tip, out)
        self.assertEqual({look[2:5:2] for look in self.looks}, {('- /\n- /shop at 390\n- reference: board.png — the board\n- /legal', 'final')})
        for line in ('with the run\'s work and without it, for what the brief\'s ## Screens section asks:', f'After the run\'s work (commit {tip[:12]}):',
                     f'  - {out / "screens/reference/board.png"} — the board'):
            self.assertIn(line + '\n', text)
        self.assertTrue(any(line.startswith('forge: final: the review sees 2 captures') for line in said), said)
        self.assertEqual(self.index('final-review-1/screens')['status'], 'ok')

    def test_the_review_of_a_group_sees_its_members_of_this_round(self):
        self.tasks({'a': '## Screens\n\n- /a\n', 'b': '## Screens\n\n- /b\n', 'c': '## Screens\n\n- /c\n'})
        group = self.plan / 'groups/g1'
        group.mkdir(parents=True)
        (group / 'members.tsv').write_text('1\ta\tx\t1\n1\tb\tx\t1\n2\tb\tx\t2\n2\tc\tx\t1\n')
        text, _said = self.shot('group', self.plan, 'g1', self.base, self.commit({'app.js': '2'}, 'another look'))
        self.assertEqual({look[2:5:2] for look in self.looks}, {('- /\n- /b\n- /c', 'group-g1')})
        self.assertIn('with the group\'s work and without it', text)
        self.assertTrue((group / 'screens/after/index-390.png').is_file())

    def test_the_review_of_a_run_of_one_task_sees_the_page_too(self):
        run = self.root / 'solo'
        run.mkdir()
        (run / 'prompt.md').write_text('Make it blue.\n')
        tree = self.git('rev-parse', self.commit({'app.js': '2'}) + '^{tree}')
        self.pages[tree] = dict(picture='another look', notes=[DEAD_NOTE], found={})
        text, _said = self.shot('solo', self.repo, self.base, tree, run)
        self.assertIn('\nAfter this change:\n', text)           # what it names there is no commit
        self.assertIn('\nBefore it (where it started):\n', text)
        self.assertIn(DEAD_NOTE, text)

    def test_a_merged_task_keeps_its_pictures(self):
        folder = self.plan / 'tasks/a/screenshots'
        merged = self.commit({'index.html': '<p>two</p>'}, 'another look', [DEAD_NOTE])
        _text, said = self.shot('capture', self.plan, 'a', merged)
        self.assertEqual(said, [f'forge: screenshots for a: {folder} (2 images)'])
        index = json.loads((folder / 'index.json').read_text())
        self.assertEqual((index['by'], index['images'][0]['notes'], self.looks[0][3]), ('files', [DEAD_NOTE], 'merged'))
        self.shot('capture', self.plan, 'a', self.commit({'index.html': 'x'}, status='unseen', reason='needs its server'))
        self.assertFalse(folder.exists())

    def test_an_implementer_can_ask_to_see_its_work(self):
        self.tasks({'a': 'x\n\n## Screens\n\n- /\n', 'b': 'x'})
        self.assertIn('  FORGE_CAPTURE: </path> at <widths>, press "<the words on a button>"\n', self.shot('offer', self.plan, 'a')[0])
        self.assertEqual(self.shot('offer', self.plan, 'b')[0], '')
        last, snap = self.root / 'last', self.commit({'index.html': 'x'}, 'another look', [DEAD_NOTE])
        last.write_text('Done.\nFORGE_CAPTURE: / at 390, press "Start night"\n')
        with mock.patch.object(self.shots, 'snapshot_commit', return_value=snap):
            text, _said = self.shot('request', self.plan, 'a', self.repo, '1', '--last', last)
        self.assertEqual(self.looks[0][2:5], ('/ at 390, press "Start night"', 'request', 'a'))
        self.assertIn(f'  index-390.png: {DEAD_NOTE}\n', text)

    def test_each_task_of_a_run_in_several_repositories_is_seen_in_its_own(self):
        web, first = self.repo, self.base
        self.repo = self.root / 'api'
        self.repo.mkdir()
        self.git('init', '-q')
        base = self.commit({'admin.html': '<p>one</p>', 'index.html': '<p>one</p>'})
        self.tasks({'a': '## Screens\n\n- /shop\n', 'b': '## Screens\n\n- /admin.html\n'})
        (self.plan / 'repo').write_text(f'{web}\n')
        (self.plan / 'repos.tsv').write_text(f'web\t{web}\napi\t{self.repo}\n')
        (self.plan / 'repos/api').mkdir(parents=True)
        (self.plan / 'repos/api/repo').write_text(f'{self.repo}\n')
        (self.plan / 'repos/api/wt_root').write_text(f'{self.root / "wt/_repo-api"}\n')
        (self.plan / 'tasks/b/repo.name').write_text('api\n')
        seen, look = [], self.look

        def watch(way, repo, commit, files, dest, log, phase, name, run_dir, deps=(), extra_env=None):
            seen.append((repo, name, [tree.relative_to(self.root).as_posix() for tree in deps]))
            return look(way, repo, commit, files, dest, log, phase, name, run_dir, deps, extra_env)
        with mock.patch.object(self.shots, 'run_look', watch):
            tip = self.commit({'admin.html': '<p>two</p>'}, 'another look', [DEAD_NOTE])
            text, _said = self.review(tip, 'b', base=base)
            self.assertIn(DEAD_NOTE, text)
            self.assertEqual(seen, [(self.repo, 'b', ['wt/_repo-api/b', 'wt/_repo-api/_integration'])] * 2)
            # The review of the whole run looks at each by itself, for what its own tasks ask to see.
            seen.clear()
            out = self.plan / 'final-review-1'
            out.mkdir()
            text, said = self.shot('final', self.plan, base, tip, out, 'api')
            self.assertEqual((seen[0], self.looks[-1][2]), ((self.repo, 'final-api', ['wt/_repo-api/_integration']), '- /\n- /admin.html'))
            self.assertIn(str(out / 'repos/api/screens/after/index-390.png'), text)
            self.assertTrue(any(line.startswith('forge: final-api: the review sees 2 captures') for line in said), said)
            self.shot('capture', self.plan, 'b', tip)
            self.assertTrue((self.plan / 'tasks/b/screenshots/index-390.png').is_file())
        table = self.shot('table', self.plan)[0]
        for name, task in (('web', 'a'), ('api', 'b')):
            self.assertRegex(table, rf'(?m)^screens: .*{name}.* for the reviews of {task}$')
        # Each has its own setting, and what stands in the way is said of each.
        self.git('config', 'forge.screens', 'off')
        self.assertEqual(self.review(self.commit({'admin.html': '3'}), 'b', base=base), ('', []))
        self.repo = web
        with mock.patch.dict(os.environ, FORGE_BROWSER='nowhere'):
            _text, said = self.review(self.commit({'index.html': '<p>two</p>'}), base=first)
        self.assertIn('forge: nobody sees the pages of web in the reviews: FORGE_BROWSER names nowhere, which is not there', said)

    def test_the_plan_says_whose_page_the_reviews_see(self):
        self.tasks({'a': 'x', 'b': '## Screens\n\nnone\n'})
        self.assertEqual(self.shot('table', self.plan)[0],
                         'screens: forge opens the page, from its files, and tries its buttons for the reviews of a\n')
        with mock.patch.dict(os.environ, FORGE_BROWSER='nowhere'):
            self.assertIn('screens: nobody sees this project\'s pages in the reviews of a: FORGE_BROWSER names nowhere', self.shot('table', self.plan)[0])
        self.git('config', 'forge.screens', 'off')
        self.assertEqual(self.shot('table', self.plan)[0], '')


@needs_browser
@unittest.skipIf(fixtures is None, 'its fake models are for Linux and macOS (test_forge.py)')
class RunTests(unittest.TestCase):
    """From the implementer to the reviews, with real pages."""
    if fixtures:
        git = fixtures.ForgeTests.git
        run_script = fixtures.ForgeTests.run_script
        calls = fixtures.ForgeTests.calls
        scenario = fixtures.ForgeTests.scenario

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.env['FORGE_BROWSER'] = BROWSER
        self.env['PATH'] += os.pathsep + os.environ['PATH']         # a browser's own start script wants its tools
        (self.repo / 'index.html').write_text(ALIVE)
        self.git('add', '.')
        self.git('commit', '-qm', 'the page')

    def test_the_reviews_of_a_run_are_told_of_a_button_that_nobody_can_press(self):
        self.scenario({'a.dwarf.1': {'files': {'index.html': DEAD}}})
        p = self.root / 'plan'
        (p / 'tasks/a').mkdir(parents=True)
        (p / 'tasks/a/prompt.md').write_text('Implement change. TASK_a\n')
        (p / 'tasks.tsv').write_text('a\t-\tlow\tindex.html,a.txt\tsol\topus\tA\n')
        result = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertIn('screens: forge opens the page, from its files, and tries its buttons for the reviews of a', result.stdout)
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn(f'on the pages of the merged work (its reviewers were told):\n  a  {DEAD_NOTE}\n', result.stdout)
        t = p / 'tasks/a'
        self.assertIn(f'forge: a: on the page: {DEAD_NOTE}', (t / 'task.out').read_text(encoding='utf-8'))
        given = (t / 'qa.input').read_text(encoding='utf-8')
        self.assertIn(f'  - {DEAD_NOTE} (index-1280.png, index-390.png)\n', given)
        self.assertTrue((t / 'qa-screens/before/index-390.png').is_file())
        result = self.run_script('forge-parallel.sh', 'review', p, '--qa', 'opus')
        self.assertEqual(result.returncode, 0, result.stdout)
        final = next(p.glob('final-review-*/qa.input')).read_text(encoding='utf-8')
        self.assertIn(DEAD_NOTE, final)
        self.assertIn('with the run\'s work and without it', final)
        kept = t / 'screenshots/index.json'
        until = time.monotonic() + 60
        while time.monotonic() < until and not (kept.exists() and json.loads(kept.read_text())['status'] != 'running'):
            time.sleep(0.2)
        self.assertEqual(json.loads(kept.read_text())['status'], 'ok')

    def test_the_review_of_a_run_of_one_task_is_told_as_well(self):
        self.scenario({'change.dwarf.1': {'files': {'index.html': DEAD}}})
        result = fixtures.ForgeTests.solo(self, '--qa', 'opus')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn(DEAD_NOTE, (self.root / 'solo/qa.input').read_text(encoding='utf-8'))
        self.assertEqual(json.loads((self.root / 'solo/screens/index.json').read_text())['status'], 'ok')


if __name__ == '__main__':
    unittest.main()
