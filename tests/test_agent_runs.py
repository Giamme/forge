"""Agents and per-task skills in real runs (#238, #234): forge-dispatch.sh --agent-spec, a plan's agent
flags, approval table and refusal, forge control agent and skills, and what an attempt records.

The agent CLIs are the fake codex and claude from test_forge.py; skills live in a throwaway home, so
nothing here reads the developer's own skills or reaches a provider."""
import json
import os
import re
from pathlib import Path
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

import test_forge as fixtures
from test_dispatch import DispatchBase

ROOT = fixtures.ROOT
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_agents  # noqa: E402
import forge_skills  # noqa: E402
import forge_skillset  # noqa: E402

CONTROL = ROOT / 'scripts' / 'forge-control.py'
# claude's real help lists --settings; the shared fake's does not, and preflight checks every flag.
# This fake also lists its skills in the init event, as claude 2.1.337 does.
FAKE_CLAUDE = (fixtures.FAKE.replace("--always-approve'", "--always-approve --settings'")
               .replace("'model':'fake'}", "'model':'fake','skills':['loose','impeccable','doctor']}"))


def skill(folder: Path, name, description='does a thing'):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: {description}\n---\nUse it.\n', encoding='utf-8')


class AgentRunBase(DispatchBase):
    run_script = fixtures.ForgeTests.run_script

    def setUp(self):
        super().setUp()
        self.home = self.root / 'home'
        self.config = self.root / 'config'
        self.home.mkdir()
        self.config.mkdir()
        for key in [k for k in self.env if k.startswith(('OPENCODE_', 'CODEX_', 'CLAUDE_', 'GROK_'))]:
            del self.env[key]
        self.env.update(HOME=str(self.home), XDG_CONFIG_HOME=str(self.config))
        skill(self.home / '.claude' / 'skills' / 'impeccable', 'impeccable')
        skill(self.home / '.claude' / 'skills' / 'docx', 'docx')
        skill(self.home / '.gemini' / 'skills' / 'loose', 'loose')
        patcher = mock.patch.dict(os.environ, HOME=str(self.home), XDG_CONFIG_HOME=str(self.config))
        patcher.start()
        self.addCleanup(patcher.stop)

    def agent(self, name='ui', skills=('impeccable', 'loose'), mode='isolated', fallback='refuse',
              instructions='Be careful.', roles=()):
        made = forge_agents.new(name, skills=skills, mode=mode, fallback=fallback, instructions=instructions,
                                roles=roles)
        forge_agents.write(made, forge_agents.user_dir())
        return made

    def spec_file(self, **fields):
        made = self.agent(**fields)
        checked = forge_agents.check(made, forge_skills.scan(env=self.env, home=self.home), rescan=False)
        self.assertEqual(checked['errors'], [])
        path = self.root / 'spec.json'
        path.write_text(json.dumps({'version': 1, 'task': 'a', 'role': 'dwarf',
                                    'agent': forge_agents.frozen(made, checked), 'agent_from': 'role',
                                    'force': [], 'force_missing': [], 'block': []}))
        return path


class DispatchTests(AgentRunBase):
    def test_without_an_agent_spec_nothing_changes(self):
        done = self.dispatch('dwarf', 'opus', '--dry-run')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.read('dwarf.delivered'), 'Implement change. REQUIREMENT_SENTINEL\n')
        self.assertNotIn('--settings', self.read('dwarf.cmd'))
        self.assertNotIn('skills=', self.read('dwarf.resolved'))
        self.assertFalse((self.run_dir / 'dwarf.skills').exists())
        self.assertFalse((self.run_dir / 'dwarf.skillset').exists())

    def test_an_agent_with_a_skill_the_cli_already_has_changes_only_the_tools(self):
        files = ('dwarf.cmd', 'dwarf.delivered')
        spec = self.spec_file(skills=['impeccable'], mode='additive', instructions='')
        for tools in ('full', 'lean'):
            with self.subTest(tools=tools):
                self.env['FORGE_SESSION_TOOLS'] = tools
                self.assertEqual(self.dispatch('dwarf', 'opus', '--dry-run').returncode, 0)
                before = {name: self.read(name) for name in files}
                # A lean session cannot load a skill, so an agent's session keeps the CLI's whole tool set.
                before['dwarf.cmd'], lean = re.subn(r' --tools \S+', '', before['dwarf.cmd'])
                self.assertEqual(lean, 1 if tools == 'lean' else 0)
                done = self.dispatch('dwarf', 'opus', '--dry-run', '--agent-spec', spec)
                self.assertEqual(done.returncode, 0, done.stdout)
                self.assertEqual({name: self.read(name) for name in files}, before)
                self.assertEqual(json.loads(self.read('dwarf.skills'))['skills'][0]['how'], 'native')

    def test_an_isolated_claude_agent_gets_its_folder_settings_and_instructions(self):
        done = self.dispatch('dwarf', 'opus', '--dry-run', '--agent-spec', self.spec_file())
        self.assertEqual(done.returncode, 0, done.stdout)
        stage = self.run_dir / 'dwarf.skillset'
        cmd = self.read('dwarf.cmd')
        self.assertIn(f'--add-dir {stage} --settings {stage}/claude-settings.json', cmd)
        delivered = self.read('dwarf.delivered')
        self.assertTrue(delivered.startswith('<forge-agent name="ui">\nBe careful.\n</forge-agent>\n'), delivered)
        self.assertIn('REQUIREMENT_SENTINEL', delivered)
        self.assertEqual(self.kv('dwarf.resolved')['skills'], 'dwarf.skills')
        record = json.loads(self.read('dwarf.skills'))
        self.assertEqual({s['name']: s['how'] for s in record['skills']}, {'impeccable': 'native', 'loose': 'staged'})

    def test_a_codex_agent_inlines_its_skills_and_turns_codex_own_off(self):
        done = self.dispatch('dwarf', 'sol', '--dry-run', '--agent-spec', self.spec_file())
        self.assertEqual(done.returncode, 0, done.stdout)
        cmd = self.read('dwarf.cmd').split()
        self.assertEqual(cmd[-3:], ['-c', 'skills.bundled.enabled=false', '-'])
        delivered = self.read('dwarf.delivered')
        self.assertIn('<forge-skills>', delivered)
        self.assertIn('<skill name="loose"', delivered)

    def test_a_harness_that_cannot_honour_the_agent_starts_nothing(self):
        done = self.dispatch('dwarf', 'sol:high:openclaude', '--dry-run', '--agent-spec', self.spec_file())
        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('openclaude cannot hide its own skills', done.stdout)
        self.assertFalse((self.run_dir / 'dwarf.cmd').exists())

    def reads_file(self):
        path = self.spec_file(mode='additive', instructions='Be careful.')
        path.write_text(json.dumps(dict(json.loads(path.read_text()), role='side', commands='read')))
        return path

    def test_an_agent_that_only_reads_is_allowed_no_other_command(self):
        for name in ('openclaude', 'grok'):
            shutil.copy(self.bin / 'claude', self.bin / name)
        for spec in ('opus', 'sol:high:openclaude'):
            with self.subTest(spec=spec):
                self.assertEqual(self.dispatch('side', spec, '--dry-run').returncode, 0)
                self.assertIn('--permission-mode acceptEdits --allowedTools Bash', self.read('side.cmd'))
                done = self.dispatch('side', spec, '--dry-run', '--agent-spec', self.reads_file())
                self.assertEqual(done.returncode, 0, done.stdout)
                cmd = ' '.join(shlex.split(self.read('side.cmd')))
                self.assertIn('--permission-mode default --disallowed-tools Edit,Write,NotebookEdit', cmd)
                self.assertNotIn('Bash', cmd)
        done = self.dispatch('side', 'grok:high', '--dry-run', '--agent-spec', self.reads_file())
        self.assertEqual(done.returncode, 0, done.stdout)
        cmd = shlex.split(self.read('side.cmd'))
        held = '--permission-mode dontAsk --deny Edit --deny Write --allow Bash(echo *)'
        self.assertIn('--permission-mode acceptEdits --allow Bash' if forge_skillset.WINDOWS else held, ' '.join(cmd))
        self.assertIs('Bash' in cmd, forge_skillset.WINDOWS)

    @unittest.skipIf(forge_skillset.WINDOWS, 'codex is not held to the project there')
    def test_codex_holds_an_agent_that_only_reads_to_the_project_where_it_can(self):
        fake = self.bin / 'codex-of-the-tests'
        (self.bin / 'codex').rename(fake)
        for ends, held in ((0, True), (1, False)):      # what a command comes to in a sandbox that reads the project alone
            with self.subTest(held=held):
                (self.bin / 'codex').write_text(f'#!/bin/sh\n[ "$1" = sandbox ] || exec "{fake}" "$@"\n'
                                                f'case "$*" in *\'"/"="read"\'*) exit 0;; *) exit {ends};; esac\n')
                (self.bin / 'codex').chmod(0o755)
                done = self.dispatch('side', 'sol', '--dry-run', '--agent-spec', self.reads_file())
                self.assertEqual(done.returncode, 0, done.stdout)
                cmd = shlex.split(self.read('side.cmd'))
                self.assertIn('sandbox_mode="read-only"', cmd)
                [profile] = [a for a in cmd if a.startswith('default_permissions=')]
                [table] = [a for a in cmd if a.startswith('permissions.')]
                self.assertIs(profile.startswith('default_permissions="forge-reads-'), held)
                self.assertIs('"/"="read"' in table, not held)
                self.assertIs('":workspace_roots"="read"' in table, held)
        # A reviewer keeps what it had: it runs the tests, with whatever those read.
        self.assertEqual(self.dispatch('side', 'sol', '--dry-run').returncode, 0)
        self.assertIn('default_permissions="forge-read-only"', shlex.split(self.read('side.cmd')))

    def test_an_agent_that_only_reads_neither_implements_nor_runs_without_asking(self):
        for role, more in (('dwarf', []), ('side', ['--yolo'])):
            with self.subTest(role=role):
                done = self.dispatch(role, 'opus', '--dry-run', *more, '--agent-spec', self.reads_file())
                self.assertEqual(done.returncode, 3, done.stdout)
                self.assertIn('only reads', done.stdout)

    def test_native_review_sends_no_prompt_so_it_takes_no_agent(self):
        done = self.dispatch('qa', 'sol', '--dry-run', '--native-review', '--review-base', 'HEAD',
                             '--agent-spec', self.spec_file())
        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('--native-review sends none', done.stdout)

    def test_an_attempt_records_what_claude_loaded(self):
        (self.bin / 'claude').write_text(FAKE_CLAUDE)
        done = self.dispatch('dwarf', 'opus', '--agent-spec', self.spec_file())
        self.assertEqual(done.returncode, 0, done.stdout)
        record = json.loads((self.attempt('dwarf') / 'dwarf.skills').read_text())
        self.assertEqual(record['loaded'], ['loose', 'impeccable', 'doctor'])
        self.assertEqual(record['unexpected'], ['doctor'])


class PlanTests(AgentRunBase):
    def make_plan(self, dwarfs=('sol', 'sol'), *flags):
        plan = self.root / 'plan'
        plan.mkdir()
        (plan / 'tasks.tsv').write_text(f'a\t-\tlow\ta.txt\t{dwarfs[0]}\topus\tA\n'
                                        f'b\t-\tlow\tb.txt\t{dwarfs[1]}\topus\tB\n')
        for task in ('a', 'b'):
            (plan / 'tasks' / task).mkdir(parents=True)
            (plan / 'tasks' / task / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + task)
        done = self.run_script('forge-parallel.sh', 'plan', plan, '--repo', self.repo, '--no-memory', *flags)
        return plan, done

    def test_the_plan_keeps_its_agents_shows_them_and_each_attempt_runs_with_its_own(self):
        self.agent(roles=['dwarf'])
        (self.bin / 'claude').write_text(FAKE_CLAUDE)
        plan, done = self.make_plan(('sol', 'sol'), '--dwarf-agent', 'ui', '--task-skills', 'b=qa:-docx')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertIn('agents and skills:', done.stdout)
        self.assertIn('  dwarf: ui', done.stdout)
        self.assertIn('  task b: qa:-docx', done.stdout)
        self.assertEqual(json.loads((plan / 'agents.json').read_text())['roles'], {'dwarf': {'any': 'ui'}})
        run = self.run_script('forge-parallel.sh', 'run', plan)
        self.assertEqual(run.returncode, 0, run.stdout)
        dwarf = json.loads(next((plan / 'tasks' / 'a' / 'attempts').glob('dwarf-*/dwarf.skills')).read_text())
        self.assertEqual((dwarf['agent'], dwarf['harness'], dwarf['mode']), ('ui', 'codex', 'isolated'))
        self.assertTrue((plan / 'tasks' / 'a' / 'dwarf.skillset').is_dir())
        diff = (plan / 'tasks' / 'a' / 'changes.diff').read_text()
        self.assertIn('a.txt', diff)
        self.assertNotIn('skillset', diff)
        self.assertNotIn('SKILL.md', diff)
        self.assertEqual(list((plan / 'tasks' / 'a' / 'attempts').glob('qa-*/qa.skills')), [])
        qa = json.loads(next((plan / 'tasks' / 'b' / 'attempts').glob('qa-*/qa.skills')).read_text())
        self.assertEqual((qa['agent'], qa['blocked'], qa['hidden']), (None, ['docx'], ['docx']))

    def test_a_control_change_reaches_that_tasks_next_attempt_only(self):
        (self.bin / 'claude').write_text(FAKE_CLAUDE)
        plan, done = self.make_plan()
        self.assertEqual(done.returncode, 0, done.stdout)
        changed = subprocess.run([sys.executable, str(CONTROL), 'skills', str(plan), 'b', '+loose', '-docx',
                                  '--role', 'qa'], env=self.env, capture_output=True, text=True, timeout=120)
        self.assertEqual(changed.returncode, 0, changed.stderr)
        self.assertEqual(self.run_script('forge-parallel.sh', 'run', plan).returncode, 0)
        self.assertEqual(list((plan / 'tasks' / 'a' / 'attempts').glob('*/*.skills')), [])
        self.assertEqual(list((plan / 'tasks' / 'b' / 'attempts').glob('dwarf-*/dwarf.skills')), [])
        qa = json.loads(next((plan / 'tasks' / 'b' / 'attempts').glob('qa-*/qa.skills')).read_text())
        self.assertEqual(({s['name']: s['how'] for s in qa['skills']}, qa['blocked']), ({'loose': 'staged'}, ['docx']))
        log = [json.loads(line) for line in (plan / 'control.log').read_text().splitlines()]
        self.assertEqual([(e['action'], e['task']) for e in log], [('skills', 'b')])

    def test_a_plan_whose_agent_a_planned_harness_cannot_honour_is_refused(self):
        self.agent()
        plan, done = self.make_plan(('sol', 'sol:high:openclaude'), '--dwarf-agent', 'ui')
        self.assertEqual(done.returncode, 3, done.stdout)
        self.assertIn('b dwarf on openclaude', done.stdout)
        self.assertIn('change the agent', done.stdout)

    def test_an_unknown_agent_fails_the_plan(self):
        _plan, done = self.make_plan(('sol', 'sol'), '--dwarf-agent', 'ghost')
        self.assertEqual(done.returncode, 2, done.stdout)
        self.assertIn('no agent named ghost', done.stdout)


class ControlTests(AgentRunBase):
    def setUp(self):
        super().setUp()
        self.plan = self.root / 'plan'
        (self.plan / 'tasks' / 'a').mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\tsrc\tsol\topus\tFirst\n')
        (self.plan / 'repo').write_text(str(self.repo) + '\n')
        self.env.update(FORGE_DATASET='off')

    def control(self, *args):
        return subprocess.run([sys.executable, str(CONTROL), *map(str, args)], env=self.env, capture_output=True,
                              text=True, timeout=120)

    def test_agent_sets_none_and_inherit(self):
        self.agent()
        done = self.control('agent', self.plan, 'a', 'ui')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual((self.plan / 'tasks' / 'a' / 'agent').read_text(), 'dwarf=ui\n')
        self.assertIn('ui', json.loads((self.plan / 'agents.json').read_text())['agents'])
        self.assertEqual(self.control('agent', self.plan, 'a', 'none', '--role', 'qa').returncode, 0)
        self.assertEqual((self.plan / 'tasks' / 'a' / 'agent').read_text(), 'dwarf=ui\nqa=-\n')
        self.assertEqual(self.control('agent', self.plan, 'a', 'inherit').returncode, 0)
        self.assertEqual((self.plan / 'tasks' / 'a' / 'agent').read_text(), 'qa=-\n')
        refused = self.control('agent', self.plan, 'a', 'ghost')
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn('no agent named ghost', refused.stderr)

    def test_skills_force_block_and_drop(self):
        done = self.control('skills', self.plan, 'a', '+loose', '-docx', '--role', 'dwarf')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual((self.plan / 'tasks' / 'a' / 'skills').read_text(), 'dwarf:+loose\ndwarf:-docx\n')
        self.assertEqual(json.loads((self.plan / 'agents.json').read_text())['skills']['loose']['name'], 'loose')
        self.assertEqual(self.control('skills', self.plan, 'a', '=docx', '--role', 'dwarf').returncode, 0)
        self.assertEqual((self.plan / 'tasks' / 'a' / 'skills').read_text(), 'dwarf:+loose\n')
        shown = json.loads(self.control('show', self.plan, '--json').stdout)
        self.assertEqual(shown['agents']['tasks']['a']['dwarf']['forced'], ['loose'])
        self.assertEqual(self.control('skills', self.plan, 'a', '--clear', '--role', 'dwarf').returncode, 0)
        self.assertFalse((self.plan / 'tasks' / 'a' / 'skills').exists())
        bad = self.control('skills', self.plan, 'a', '+no-such-skill')
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn('unknown skill no-such-skill', bad.stderr)

    def test_agents_for_a_tier_change_only_the_tasks_not_started(self):
        self.agent()
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\tsrc\tsol\topus\tFirst\n'
                                             'b\t-\tlow\tsrc\tsol\topus\tSecond\n'
                                             'c\t-\thigh\tsrc\tsol\topus\tThird\n')
        for task in ('b', 'c'):
            (self.plan / 'tasks' / task).mkdir(parents=True)
        (self.plan / 'tasks' / 'b' / 'status').write_text('RUNNING\n')
        done = self.control('agents', self.plan, 'low', '--dwarf', 'ui', '--qa', 'none', '--json')
        self.assertEqual(done.returncode, 0, done.stderr)
        answer = json.loads(done.stdout)
        self.assertEqual(answer['tasks'], [{'task': 'a', 'dwarf': [None, 'ui'], 'qa': [None, '-']}])
        self.assertEqual(answer['kept'], {'b': 'RUNNING'})
        self.assertEqual((self.plan / 'tasks' / 'a' / 'agent').read_text(), 'dwarf=ui\nqa=-\n')
        self.assertFalse((self.plan / 'tasks' / 'b' / 'agent').exists())     # started: keeps what it had
        self.assertFalse((self.plan / 'tasks' / 'c' / 'agent').exists())     # another tier
        self.assertEqual(answer['controls']['agents']['tasks']['a']['dwarf'], {'agent': 'ui', 'from': 'task',
                                                                             'forced': [], 'blocked': []})
        self.assertIn('ui', json.loads((self.plan / 'agents.json').read_text())['agents'])
        # the tier's not-started tasks (only a): what the page's tier row shows
        self.assertEqual(answer['controls']['tiers']['low']['agents'], {'dwarf': ['ui'], 'qa': ['none']})
        self.assertEqual(answer['controls']['tiers']['high']['agents'], {'dwarf': ['none'], 'qa': ['none']})
        log = [json.loads(line) for line in (self.plan / 'control.log').read_text().splitlines()]
        self.assertEqual((log[-1]['action'], log[-1]['key'], log[-1]['tasks']), ('agents', 'low', ['a']))
        self.assertEqual(self.control('agents', self.plan, 'low', '--dwarf', 'inherit', '--qa', 'inherit').returncode, 0)
        self.assertFalse((self.plan / 'tasks' / 'a' / 'agent').exists())
        bad = self.control('agents', self.plan, 'low', '--dwarf', 'ghost')
        self.assertEqual(bad.returncode, 2, bad.stdout)
        self.assertIn('no agent named ghost', bad.stderr)
        self.assertEqual(self.control('agents', self.plan, 'huge', '--dwarf', 'ui').returncode, 2)

    def test_agents_for_a_tier_reach_the_subtasks_of_a_split_task(self):
        self.agent()
        sub = self.plan / 'tasks/a/sub'
        (sub / 'tasks/one').mkdir(parents=True)
        (sub / 'parent.json').write_text(json.dumps({'task': 'a'}))
        (sub / 'repo').write_text(str(self.repo) + '\n')
        (sub / 'tasks.tsv').write_text('one\t-\tlow\tsrc\tsol\topus\tFirst\n')
        done = self.control('agents', self.plan, 'low', '--dwarf', 'ui', '--json')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual([task['task'] for task in json.loads(done.stdout)['tasks']], ['a', 'a/one'])
        self.assertEqual((sub / 'tasks/one/agent').read_text(), 'dwarf=ui\n')
        self.assertIn('ui', json.loads((sub / 'agents.json').read_text())['agents'])   # frozen in the plan that runs it
        self.assertEqual(json.loads((self.plan / 'control.log').read_text())['tasks'], ['a', 'a/one'])

    def test_show_has_no_agents_for_a_plan_without_them(self):
        shown = json.loads(self.control('show', self.plan, '--json').stdout)
        self.assertIsNone(shown['agents'])


@unittest.skipUnless(os.environ.get('FORGE_TEST_CLAUDE'), 'set FORGE_TEST_CLAUDE to a real claude binary to probe it '
                     '(offline: its API address is a closed port, so no model is called)')
class RealClaudeTests(unittest.TestCase):
    """#238's acceptance check against the real CLI: what claude lists in its init event is what it loaded."""

    def setUp(self):
        self.claude = shutil.which(os.environ['FORGE_TEST_CLAUDE']) or os.environ['FORGE_TEST_CLAUDE']
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root / 'home'
        self.repo = self.root / 'repo'
        self.run_dir = self.root / 'run'
        for folder in (self.home, self.repo, self.run_dir):
            folder.mkdir()
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        skill(self.home / '.claude' / 'skills' / 'impeccable', 'impeccable')
        skill(self.home / '.claude' / 'skills' / 'docx', 'docx')
        skill(self.home / '.gemini' / 'skills' / 'probe', 'probe', 'the probe skill: only an agent brings it')
        self.env = {'HOME': str(self.home), 'TERM': 'dumb', 'ANTHROPIC_BASE_URL': 'http://127.0.0.1:9',
                    'ANTHROPIC_API_KEY': 'probe-not-a-key', 'DISABLE_AUTOUPDATER': '1',
                    'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC': '1', 'XDG_CONFIG_HOME': str(self.root / 'config'),
                    'PATH': os.pathsep.join([os.path.dirname(self.claude), '/usr/local/bin', '/usr/bin', '/bin'])}

    def loaded(self, mode):
        cat = forge_skills.scan(env=self.env, home=self.home)
        made = forge_agents.new('ui', skills=['impeccable', 'probe'], mode=mode)
        checked = forge_agents.check(made, cat, rescan=False)
        spec = {'version': 1, 'task': 'a', 'role': 'dwarf', 'agent': forge_agents.frozen(made, checked),
                'force': [], 'force_missing': [], 'block': []}
        record = forge_skillset.prepare(spec, 'claude', 'dwarf', str(self.run_dir), str(self.repo), None, env=self.env)
        # The init event comes first; after it claude keeps retrying the closed port, so it is stopped there.
        proc = subprocess.Popen([self.claude, '-p', '--output-format', 'stream-json', '--verbose', *record['args']],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                                cwd=str(self.repo), env=self.env)
        watchdog = threading.Timer(90, proc.kill)
        watchdog.start()
        try:
            proc.stdin.write('hi')
            proc.stdin.close()
            for line in proc.stdout:
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if isinstance(event, dict) and event.get('type') == 'system' and event.get('subtype') == 'init':
                    return set(event.get('skills') or [])
        finally:
            watchdog.cancel()
            proc.kill()
            proc.wait()
            proc.stdout.close()
        self.fail('claude printed no init event')

    def test_an_isolated_agent_sees_its_skills_and_none_of_the_users_others(self):
        self.assertEqual(self.loaded('isolated'), {'impeccable', 'probe'})

    def test_an_additive_agent_keeps_the_users_skills(self):
        self.assertLessEqual({'impeccable', 'probe', 'docx'}, self.loaded('additive'))


if __name__ == '__main__':
    unittest.main()
