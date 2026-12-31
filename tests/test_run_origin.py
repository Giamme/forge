"""origin.json: the chat that started a run, noted once in the run's folder (scripts/forge_origin.py).

Uses the fake agent CLIs of test_forge and test_auto; their fixtures are borrowed rather than inherited, so their
tests do not run a second time here."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

import test_forge as fixtures
import test_plan_ops as ops
from test_auto import reply, task
from test_run_front_door import PLAN_FLAGS, FrontDoorCase

ROOT = fixtures.ROOT
SCRIPT = ROOT / 'scripts' / 'forge_origin.py'
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_origin  # noqa: E402

SESSION = '4f0d6a7e-6f0a-4a52-9f0b-3d6f3f6b1c11'
VARIABLES = (*forge_origin.SESSIONS, *forge_origin.MARKS, *forge_origin.HOMES.values(), *forge_origin.FILES.values(), forge_origin.TERMINAL)


def nobody(env):
    """The environment without what the agent that runs these tests put there."""
    return {name: value for name, value in env.items() if name not in VARIABLES}


def origin(folder):
    path = Path(folder) / 'origin.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else None


class AgentTests(unittest.TestCase):
    """Which agent, and which of its sessions, an environment names."""

    def agent(self, above=(), **env):
        return forge_origin.agent(env, lambda: list(above))

    def test_the_ones_that_say_their_session(self):
        for variable, harness in forge_origin.SESSIONS.items():
            self.assertEqual(self.agent(**{variable: SESSION}), (harness, SESSION))
        self.assertEqual(self.agent(CLAUDECODE='1', CLAUDE_CODE_SESSION_ID=SESSION), ('claude', SESSION))
        self.assertEqual(self.agent(CODEX_CI='1', CODEX_THREAD_ID=SESSION), ('codex', SESSION))

    def test_the_ones_that_only_say_who_they_are(self):
        self.assertEqual(self.agent(OPENCODE='1'), ('opencode', None))
        self.assertEqual(self.agent(GROK_AGENT='1'), ('grok', None))
        # openclaude says that it is Claude Code, as an older one of those does.
        self.assertEqual(self.agent(['bash', 'openclaude', 'zsh'], CLAUDECODE='1'), ('openclaude', None))
        self.assertEqual(self.agent(['bash', 'claude', 'zsh'], CLAUDECODE='1'), ('claude', None))
        self.assertEqual(self.agent(['bash'], CLAUDECODE='1'), ('claude', None))
        self.assertEqual(self.agent(['bash', 'agy', 'zsh']), ('antigravity', None))

    def test_a_person(self):
        self.assertEqual(self.agent(), (None, None))
        self.assertEqual(self.agent(['zsh', 'tmux']), (None, None))
        # An agent that started the app, or the terminal, does not start what a person does in it.
        self.assertEqual(self.agent(['zsh', 'forge-dash', 'agy']), (None, None))
        self.assertEqual(self.agent(['zsh', 'claude', 'agy']), (None, None))

    def test_an_agent_that_another_one_started_is_the_nearer(self):
        both = dict(CLAUDECODE='1', CLAUDE_CODE_SESSION_ID='outer', CODEX_CI='1', CODEX_THREAD_ID='inner')
        self.assertEqual(self.agent(['bash', 'codex', 'zsh', 'claude'], **both), ('codex', 'inner'))
        self.assertEqual(self.agent(['bash', 'claude', 'zsh', 'codex'], **both), ('claude', 'outer'))
        self.assertEqual(self.agent(['bash'], **both), ('codex', 'inner'))      # nothing tells: one of them it was
        # Codex's server keeps what it was started with, here in a shell of Claude Code's, for all the sessions to come.
        self.assertEqual(self.agent(['bash', forge_origin.SERVER, 'codex', 'bash', 'claude'], **both), ('codex', 'inner'))

    def test_what_codex_has_a_helper_do_is_the_persons_session(self):
        self.assertEqual(self.agent(CODEX_CI='1', CODEX_THREAD_ID='helper', CODEX_SESSION_ID='root'), ('codex', 'root'))

    def test_an_id_that_is_none(self):
        for value in ('', '--resume', '../../etc', 'a b', 'x' * 201):
            self.assertEqual(self.agent(CODEX_CI='1', CODEX_THREAD_ID=value), ('codex', None))

    def test_a_program_by_its_command(self):
        for words, name in ((['/opt/node22/bin/node', '/usr/local/bin/openclaude', '-p'], 'openclaude'), (['claude'], 'claude'),
                            (['node', '--max-old-space-size=8192', '/x/claude.js'], 'claude'), ([r'C:\Users\x\claude.exe'], 'claude'),
                            (['/x/bin/codex', 'app-server', '--listen', 'unix://', '--managed-daemon'], forge_origin.SERVER),
                            (['node', '/x/codex.js', 'app-server'], forge_origin.SERVER), (['codex', 'exec', 'app-server'], 'codex'),
                            (['-zsh'], ''), ([], ''), (['bash', '/home/x/.claude/skills/forge/scripts/forge-solo.sh'], 'bash')):
            self.assertEqual(forge_origin._program(words), name)


class NoteTests(unittest.TestCase):
    def setUp(self):
        held = tempfile.TemporaryDirectory()
        self.addCleanup(held.cleanup)
        self.root = Path(held.name).resolve()
        self.run_dir = self.root / 'run'
        self.run_dir.mkdir()
        self.env = nobody(os.environ)

    def note(self, *args, cwd=None, **env):
        result = subprocess.run([sys.executable, '-X', 'utf8', '-I', str(SCRIPT), 'note', *map(str, args)], cwd=cwd or self.root,
                                env=dict(self.env, **env), capture_output=True, text=True)
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, '', ''))

    def test_a_session_with_all_that_leads_back_to_it(self):
        before = time.time()
        self.note(self.run_dir, CLAUDE_CODE_SESSION_ID=SESSION, CLAUDECODE='1', CLAUDE_CONFIG_DIR=str(self.root / 'work'),
                  FORGE_DASH_TERMINAL='0f3a5b7c9d1e2f40')
        found = origin(self.run_dir)
        self.assertTrue(before - 1 <= found.pop('at') <= time.time() + 1)
        self.assertEqual(found, dict(v=1, kind='session', harness='claude', session=SESSION, home=str(self.root / 'work'),
                                     dir=str(self.root), terminal='0f3a5b7c9d1e2f40'))
        self.assertEqual(dict(forge_origin.read(self.run_dir), at=0), dict({k: v for k, v in found.items() if k != 'v'}, at=0))

    def test_a_session_of_pi_names_its_file(self):
        file, home = str(self.root / 'kept' / '2026-12-31T18-00-00-000Z_own.jsonl'), str(self.root / 'pi')
        self.note(self.run_dir, PI_CODING_AGENT='true', PI_SESSION_ID='own', PI_SESSION_FILE=file, PI_CODING_AGENT_DIR=home)
        found = origin(self.run_dir)
        self.assertEqual((found['harness'], found['session'], found['file'], found['home']), ('pi', 'own', file, home))
        self.assertEqual(forge_origin.read(self.run_dir)['file'], file)
        other = self.root / 'other'
        other.mkdir()
        self.note(other, PI_SESSION_FILE=file, CODEX_THREAD_ID='first')      # Codex, started in a shell of Pi's
        self.assertNotIn('file', origin(other))

    def test_a_person_in_a_terminal_of_the_app(self):
        self.note(self.run_dir, FORGE_DASH_TERMINAL='0f3a5b7c9d1e2f40')
        found = origin(self.run_dir)
        self.assertEqual((found['kind'], found['terminal']), ('hand', '0f3a5b7c9d1e2f40'))
        self.assertNotIn('dir', found)

    def test_no_terminal_is_told_by_the_server_of_codex(self):
        env = dict(CODEX_CI='1', CODEX_THREAD_ID=SESSION, FORGE_DASH_TERMINAL='0f3a5b7c9d1e2f40')
        self.assertEqual(forge_origin.here(env, lambda: ['bash', 'codex', 'forge-dash'])['terminal'], '0f3a5b7c9d1e2f40')
        found = forge_origin.here(env, lambda: ['bash', forge_origin.SERVER, 'codex', 'forge-dash'])
        self.assertEqual((found['harness'], found['session'], found.get('terminal')), ('codex', SESSION, None))

    def test_it_is_written_once_and_only_for_a_new_run(self):
        self.note(self.run_dir, CODEX_THREAD_ID='first')
        self.note(self.run_dir, CODEX_THREAD_ID='second')
        self.assertEqual(origin(self.run_dir)['session'], 'first')
        for name in ('run_id', 'status'):       # a run of an earlier forge that starts again: nobody knows any more
            older = self.root / name
            older.mkdir()
            (older / name).write_text('x\n')
            self.note(older, CODEX_THREAD_ID='second')
            self.assertIsNone(origin(older))

    def test_what_goes_on_with_a_run_has_its_origin(self):
        self.note(self.run_dir, CODEX_THREAD_ID='first')
        by_hand, by_agent, older, of_older = (self.root / name for name in ('hand', 'agent', 'older', 'of-older'))
        for folder in (by_hand, by_agent, older, of_older):
            folder.mkdir()
        self.note(by_hand, self.run_dir)
        self.assertEqual(origin(by_hand), origin(self.run_dir))     # when it was asked for, too
        self.note(by_agent, self.run_dir, CODEX_THREAD_ID='second')
        self.assertEqual(origin(by_agent)['session'], 'second')
        self.note(of_older, older)
        self.assertIsNone(origin(of_older))

    def test_nothing_goes_wrong_where_it_cannot_be_written(self):
        self.note(self.root / 'not-there', CODEX_THREAD_ID='x')
        self.assertFalse((self.root / 'not-there').exists())

    def test_what_has_not_its_shape_is_not_read(self):
        def read(value):
            (self.run_dir / 'origin.json').write_text(value if isinstance(value, str) else json.dumps(value))
            return forge_origin.read(self.run_dir)
        for value in ('', 'no json', '[]', '{}', dict(kind='chat'), dict(kind='chat', chat=3), dict(kind='session'),
                      dict(kind='session', harness='Not One'), dict(kind='else'), '[' * 100000):
            self.assertIsNone(read(value))
        self.assertEqual(read(dict(kind='session', harness='claude', session='-x', dir=['a'], home='', at='now', more=1)),
                         dict(kind='session', harness='claude'))
        self.assertEqual(read(dict(kind='chat', chat='/c', title=4, message='1', at=2)), dict(kind='chat', chat='/c', at=2))

    @unittest.skipIf(os.name == 'nt', 'a script is no program of its own there')
    def test_the_program_above_tells_openclaude_from_claude_code(self):
        for name in ('openclaude', 'claude', 'agy'):
            folder = self.root / name / 'run'
            folder.mkdir(parents=True)
            program = self.root / name / name
            program.write_text('#!%s\nimport subprocess, sys\nsubprocess.run(["bash", "-c", "\\"$@\\"; true", "bash", *sys.argv[1:]])\n' % sys.executable)
            program.chmod(0o755)
            subprocess.run([str(program), sys.executable, '-I', str(SCRIPT), 'note', str(folder)],
                           env=dict(self.env, **({} if name == 'agy' else {'CLAUDECODE': '1'})), check=True)
            self.assertEqual(origin(folder)['harness'], {'agy': 'antigravity'}.get(name, name))


class RunnerTests(unittest.TestCase):
    """The runners note it where they make a run's folder."""
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    calls = fixtures.ForgeTests.calls
    scenario = fixtures.ForgeTests.scenario
    plan_of, forge, text, status, split_fixture = (getattr(ops.PlanOpsTests, name) for name in ('plan_of', 'forge', 'text', 'status', 'split_fixture'))

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.env = dict(nobody(self.env), CODEX_THREAD_ID='asked', CODEX_CI='1')

    def test_a_run_of_one_task(self):
        run = self.root / 'solo'
        run.mkdir()
        (run / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL\n')
        solo = ('forge-solo.sh', run, '--repo', self.repo, '--dwarf', 'sol')
        self.assertEqual(self.run_script(*solo, '--dry-run').returncode, 0)
        self.assertIsNone(origin(run))
        self.assertEqual(self.run_script(*solo).returncode, 0)
        self.assertEqual((origin(run)['harness'], origin(run)['session']), ('codex', 'asked'))
        self.env['CODEX_THREAD_ID'] = 'again'
        self.run_script(*solo)
        self.assertEqual(origin(run)['session'], 'asked')

    def by_hand(self):
        for name in ('CODEX_THREAD_ID', 'CODEX_CI'):
            del self.env[name]

    def test_a_plan_split_off_another_one(self):
        plan = self.split_fixture()
        self.assertEqual(origin(plan)['session'], 'asked')
        self.by_hand()
        result = self.forge('split', plan, self.root / 'part', '--tasks', 'b,c')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(origin(self.root / 'part'), origin(plan))

    def test_a_plan_combined_of_two(self):
        one, two = self.plan_of([('a', '-', 'a.txt')], name='plan1'), self.plan_of([('b', '-', 'b.txt')], name='plan2')
        for plan in (one, two):
            self.assertEqual(self.forge('run', plan).returncode, 0)
        self.by_hand()
        result = self.forge('combine', self.root / 'both', one, two, '--verify', 'true')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(origin(self.root / 'both'), origin(one))


class FrontDoorOriginTests(FrontDoorCase):
    def setUp(self):
        super().setUp()
        self.env = nobody(self.env)
        self.chat = self.root / 'chats' / 'repo-20261231-184500'
        self.chat.mkdir(parents=True)
        (self.chat / 'chat.json').write_text(json.dumps(dict(v=1, title='A limits section', messages=[])))

    def test_the_chat_a_goal_comes_from(self):
        self.env['CODEX_THREAD_ID'] = 'not-this-one'
        plan, shown = self.planned(task('a'), args=('--chat', os.path.relpath(self.chat, self.repo), '--chat-goal', '4'))
        found = origin(plan)
        self.assertEqual(shown['origin'], dict(kind='chat', chat=str(self.chat.resolve()), title='A limits section', message=4, at=found['at']))
        self.assertNotIn('--chat', (plan / 'plan.log').read_text())

    def test_a_plan_with_no_chat(self):
        self.assertEqual(self.planned(task('a'))[1]['origin']['kind'], 'hand')
        self.env['CODEX_THREAD_ID'] = 'asked'
        plan, shown = self.planned(task('a'))
        self.assertEqual((shown['origin']['harness'], shown['origin']['session']), ('codex', 'asked'))
        (plan / 'origin.json').unlink()
        self.assertIsNone(self.show(plan)['origin'])

    def test_the_plan_that_takes_the_place_of_another_and_the_next_stage(self):
        self.planner_says('No plan here.')
        failed = self.state(self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), '--chat', self.chat, *PLAN_FLAGS))
        first, shown = self.planned(task('a'), args=('--replace', failed['plan_dir']))
        self.assertEqual(shown['origin'], failed['origin'])
        self.assertEqual(shown['origin']['chat'], str(self.chat.resolve()))
        (first / 'later.json').write_text(json.dumps(dict(later=[dict(title='The second stage', goal='Add b on top of a.')])))
        self.assertEqual(self.front('start', first).returncode, 0)
        self.ended(first)
        self.planner_says(reply(task('b')))
        shown = self.state(self.front('next', first))
        self.assertEqual((shown['state'], shown['origin']), ('waiting', failed['origin']))

    def test_what_is_no_chat_is_refused_before_anything_is_made(self):
        made = Path(os.environ['FORGE_DATA_HOME']) / 'plans'
        before = sorted(made.iterdir()) if made.is_dir() else []
        for args, said in ((('--chat', self.repo), 'is not a chat'), (('--chat', self.chat, '--chat-goal', 'two'), 'is not the number'),
                           (('--chat-goal', '2'), 'goes with --chat'), (('--chat', self.root / 'gone'), 'is not a directory')):
            result = self.front('plan', '--repo', self.repo, '--goal-file', self.goal(), *PLAN_FLAGS, *args)
            self.assertEqual(result.returncode, 2, args)
            self.assertIn(said, result.stderr)
        self.assertEqual(sorted(made.iterdir()) if made.is_dir() else [], before)


if __name__ == '__main__':
    unittest.main()
