"""A run in several repositories, from `forge run`: planned, started, landed, thrown away and talked over before it is planned.

Drives scripts/forge-run.py as the dashboard app does, in the two repositories of test_repos_run.ReposCase.
"""
import json
from pathlib import Path
import subprocess
import sys
import time

import test_repos_run as repos

ROOT = Path(__file__).resolve().parents[1]
FRONT = ROOT / 'scripts' / 'forge-run.py'
FLAGS = ('--planner', 'sol', '--dwarf', 'sol', '--qa', 'opus', '--explore', '0', '--no-memory')


class FrontCase(repos.ReposCase):
    def setUp(self):
        super().setUp()
        self.env['FORGE_DATA_HOME'] = str(self.root / 'data')      # each test its own plans and chats
        self.both = ('--repo', self.web, '--repo', self.api)

    def front(self, *args, code=0, stdin=None):
        done = subprocess.run([sys.executable, str(FRONT), *map(str, args)], cwd=self.repo, env=self.env, input=stdin, text=True,
                              capture_output=True, timeout=300)
        self.assertEqual(done.returncode, code, done.stderr + done.stdout)
        self.said = done.stderr
        return json.loads(done.stdout) if done.stdout.strip() else None

    def answers(self, *texts):
        """What the model says to one call after another; one text answers every call."""
        self.scenario({f'change.qa.{n if len(texts) > 1 else "*"}': {'findings': text, 'verdict': 'none'} for n, text in enumerate(texts, 1)})

    def goal(self):
        path = self.root / 'goal.md'
        path.write_text('Add a limit to the shop.\n\n- The service answers it.\n- The page shows it.\n')
        return path

    def planned(self, *args, code=0, tasks=(('a', 'api', (), 'a.txt'), ('b', 'web', ('a',), 'b.txt'))):
        self.answers(repos.PlannerTests.reply(self, *tasks))
        return self.front('plan', *self.both, '--goal-file', self.goal(), *FLAGS, *args, code=code)

    def ended(self, plan, of=lambda shown: shown['run']):
        deadline = time.time() + 180
        while True:
            shown = self.front('show', plan)
            entry = of(shown)
            if entry and entry['exit'] is not None:
                return shown
            self.assertLess(time.time(), deadline, shown)
            time.sleep(0.2)

    def folder(self, repo):
        return str(repo.resolve())

    def names(self, shown):
        return [(repo['name'], repo['path']) for repo in shown['repos']]


class PlanTests(FrontCase):
    def test_from_the_goal_to_the_branches_of_both(self):
        shown = self.planned()
        self.assertEqual((shown['state'], shown['repo']), ('waiting', self.folder(self.web)))
        self.assertEqual(self.names(shown), [('web', self.folder(self.web)), ('api', self.folder(self.api))])
        self.assertEqual([(task['id'], task['repo'], task['wave']) for task in shown['tasks']], [('a', 'api', 1), ('b', 'web', 2)])
        plan = Path(shown['plan_dir'])
        self.assertRegex(plan.name, r'^web-api-\d{8}-\d{6}$')       # its branches carry this name in both
        self.assertEqual(self.front('start', plan)['state'], 'started')
        self.assertEqual(self.ended(plan)['run']['exit'], 0, (plan / 'plan.log').read_text())
        done = self.front('integrate', plan, '--approved')
        self.assertEqual(self.names(done), self.names(shown))
        self.ended(plan, lambda shown: shown['after'].get('integrate'))
        self.assertEqual((self.files(self.api), self.files(self.web)), (['a.txt', 'base.txt'], ['b.txt', 'base.txt']))

    def test_the_next_stage_works_in_the_same_ones(self):
        first = Path(self.planned()['plan_dir'])
        self.front('start', first)
        self.ended(first)
        stages = [dict(title='The second stage', goal='Show the limit on the bill too.')]
        (first / 'later.json').write_text(json.dumps(dict(later=stages)))
        # The planner reads both as the first stage left them.
        self.env['SEES'] = str(self.root / 'sees')
        self.answers(repos.PlannerTests.reply(self, ('c', 'web', (), 'c.txt')))
        shown = self.front('next', first)
        self.assertEqual((shown['state'], self.names(shown)[1]), ('waiting', ('api', self.folder(self.api))))
        self.assertEqual(shown['follows']['plan_dir'], str(first.resolve()))
        self.assertIn('b.txt', (self.root / 'sees').read_text())
        plan = Path(shown['plan_dir'])
        for repo, has in ((self.api, 'a.txt'), (self.web, 'b.txt')):
            self.assertIn(has, self.files(repo, f'forge/{plan.name}-integration'))
        # Thrown away, it leaves no branch in either.
        self.front('discard', plan)
        self.assertFalse(plan.exists())
        for repo in (self.api, self.web):
            self.assertEqual(self.git('branch', '--list', f'forge/{plan.name}*', repo=repo), '')

    def test_what_cannot_be_planned_together_is_told_before_a_model_is_asked(self):
        goal, plans = self.goal(), self.root / 'data' / 'plans'
        with self.subTest('two checkouts of one repository'):
            other = self.shop / 'api-2'
            self.git('worktree', 'add', '-q', str(other), repo=self.api)
            self.front('plan', '--repo', self.api, '--repo', other, '--goal-file', goal, *FLAGS, code=2)
            self.assertIn('two checkouts of one repository', self.said)
            self.assertFalse(plans.exists())
        with self.subTest('one that is none'):
            (self.shop / 'notes').mkdir()
            shown = self.front('plan', '--repo', self.web, '--repo', self.shop / 'notes', '--goal-file', goal, *FLAGS, code=3)
            why = shown['failure']
            self.assertEqual((shown['state'], why['cause'], why['repo']), ('failed', 'not_git', self.folder(self.shop / 'notes')))
            self.assertEqual([repo['name'] for repo in shown['repos']], ['web', 'notes'])
        with self.subTest('a plan inside one of them'):
            self.front('plan', *self.both, '--goal-file', goal, '--plan-dir', self.api / 'plan', *FLAGS, code=2)
            self.assertIn('would see its own files as changes', self.said)
            self.assertFalse((self.api / 'plan').exists())
        with self.subTest('one twice is one'):
            self.answers(repos.PlannerTests.reply(self, ('a', 'api', (), 'a.txt')).replace('"repo": "api", ', ''))
            shown = self.front('plan', '--repo', self.api, '--repo', self.api, '--goal-file', goal, '--plan', 'always', *FLAGS)
            self.assertEqual((shown['repo'], shown['repos'], shown['tasks'][0]['repo']), (self.folder(self.api), [], None))
        self.assertEqual(self.calls(), ['qa'])


class ChatTests(FrontCase):
    def chat(self, *args, **more):
        return self.front('chat', *args, **more)

    def test_the_model_reads_them_all_and_drafts_a_goal_that_names_them(self):
        self.answers('Which one keeps the limit?', '# A limit\n\nIn `api`: answer it. In `web`: show it.')
        shown = self.chat('new', *self.both, '--model', 'opus')
        self.assertEqual(self.names(shown), [('web', self.folder(self.web)), ('api', self.folder(self.api))])
        chat = Path(shown['chat_dir'])
        self.chat('say', chat, '--text-file', '-', stdin='The shop needs a limit.')
        prompt = (chat / 'turns/1/prompt.txt').read_text()
        self.assertIn(f'- `web` at {self.folder(self.web)}\n- `api` at {self.folder(self.api)}\n`web` is your working directory.', prompt)
        asked = (chat / 'turns/1/side.cmd').read_text().split()
        self.assertEqual(asked[asked.index('--add-dir') + 2], self.folder(self.api))      # after the folder of the turn
        self.assertNotIn(self.folder(self.web), asked)
        shown = self.chat('goal', chat)
        self.assertEqual(shown['messages'][-1]['kind'], 'goal')
        self.assertIn('The run works in several repositories, `web`, `api`, and', (chat / 'turns/2/prompt.txt').read_text())

    def test_a_talk_about_one_becomes_one_about_two(self):
        self.answers('One.', 'Two.', 'Three.')
        chat = Path(self.chat('new', '--repo', self.web, '--model', 'opus')['chat_dir'])
        self.assertEqual(self.chat('say', chat, '--text-file', '-', stdin='A limit on the page.')['repos'], [])
        shown = self.chat('say', chat, '--text-file', '-', *self.both, stdin='The service has to answer it.')
        self.assertEqual([repo['name'] for repo in shown['repos']], ['web', 'api'])
        # A session was told where it is once and for all: this message begins another one, with the whole talk in it.
        self.assertIn('A limit on the page.', (chat / 'turns/2/prompt.txt').read_text())
        self.assertIn('several repositories', (chat / 'turns/2/prompt.txt').read_text())
        # From then on that one goes on.
        self.chat('say', chat, '--text-file', '-', stdin='Good.')
        self.assertEqual((chat / 'turns/3/prompt.txt').read_text(), 'Good.\n')

    def test_a_message_points_at_a_folder_elsewhere_which_stays_open_to_read(self):
        self.answers('It has one.', 'Fine.', '# A limit')
        chat = Path(self.chat('new', '--repo', self.web, '--model', 'opus')['chat_dir'])
        api = self.folder(self.api)
        shown = self.chat('say', chat, '--text-file', '-', '--read', f'api={self.api}', stdin='Is there a limit in @api/server.js?')
        self.assertEqual((shown['repos'], shown['messages'][0]['reads']), ([], [{'name': 'api', 'path': api}]))
        self.assertIn(f'@api/server.js?\n\nFolders that this message points at, for you to read:\n- `api` is {api}', (chat / 'turns/1/prompt.txt').read_text())
        self.chat('say', chat, '--text-file', '-', stdin='Good.')
        self.assertEqual((chat / 'turns/2/prompt.txt').read_text(), 'Good.\n')      # the same session, which was told
        self.chat('goal', chat)
        self.assertIn(f'points at folders outside of where the run works: `api` at {api}.', (chat / 'turns/3/prompt.txt').read_text())
        for turn in '123':
            asked = (chat / 'turns' / turn / 'side.cmd').read_text().split()
            self.assertEqual(asked[asked.index('--add-dir') + 2], api)
        with self.subTest('what is none, and one that keeps its text to itself'):
            self.chat('say', chat, '--text-file', '-', '--read', str(self.api), stdin='x', code=2)
            self.chat('say', chat, '--text-file', '-', '--read', f'gone={self.api}/gone', stdin='x', code=2)
            (self.api / '.forge').mkdir()
            (self.api / '.forge/decide.json').write_text('{"privacy": "never-send"}')
            shown = self.chat('say', chat, '--text-file', '-', '--read', f'api={self.api}', stdin='x', code=3)
            self.assertIn("api's .forge/decide.json says never-send", shown['error'])

    def test_one_that_keeps_its_text_to_itself_keeps_the_talk(self):
        (self.api / '.forge').mkdir()
        (self.api / '.forge/decide.json').write_text('{"privacy": "never-send"}')
        chat = Path(self.chat('new', *self.both, '--model', 'opus')['chat_dir'])
        shown = self.chat('say', chat, '--text-file', '-', stdin='A limit.', code=3)
        self.assertIn("api's .forge/decide.json says never-send", shown['error'])
        self.assertEqual(self.calls(), [])
