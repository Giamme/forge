"""Copilot CLI, Qwen Code and Mistral Vibe behind forge-dispatch.sh, through scripts/forge-stream.py.

The CLIs are the small fakes of test_pi_kimi.py, which print what the real ones print (copilot 1.0.129, qwen 0.35.1,
vibe 3.2.10), so nothing here reaches a provider, and this runs on native Windows too.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import unittest

import test_pi_kimi as fakes
import forge_skillset  # noqa: E402

sys.path.insert(0, str(fakes.ROOT / 'ui'))
from forge_ui import transcripts  # noqa: E402

SETTINGS = fakes.SCRIPTS / 'forge-qwen-settings.py'


def copilot(kind, when='2027-01-01T12:00:00.000Z', agent=None, **data):
    event = {'type': kind, 'data': data, 'timestamp': when}
    return dict(event, agentId=agent) if agent else event


COPILOT = [
    copilot('session.start', sessionId='s-1', selectedModel='claude-opus-5.6'),
    dict(copilot('assistant.message_delta', deltaContent='PIECE'), ephemeral=True),
    copilot('assistant.message', content='looking', reasoningText='hm', model='claude-opus-5.6', toolRequests=[
        {'toolCallId': 'c1', 'name': 'bash', 'arguments': {'command': 'make test'}}]),
    copilot('tool.execution_start', toolCallId='c1', toolName='bash'),
    dict(copilot('tool.execution_partial_result', partialOutput='PIECE'), ephemeral=True),
    copilot('tool.execution_complete', '2027-01-01T12:00:09.000Z', toolCallId='c1', success=True,
            result={'content': 'one failed\n<shellId: 0 completed with exit code 2>', 'detailedContent': 'PIECE'}),
    copilot('assistant.message', agent='a-1', content='SUBAGENT', toolRequests=[]),
    copilot('assistant.message', content='implemented', toolRequests=[]),
    {'type': 'result', 'sessionId': 's-1', 'exitCode': 0, 'usage': {'premiumRequests': 1}},
]
COPILOT_TOKENS = ['--usage-output-file', '', {'modelMetrics': {
    'claude-opus-5.6': {'usage': {'inputTokens': 20, 'cacheReadTokens': 15, 'cacheWriteTokens': 2, 'outputTokens': 5}},
    'gpt-6-luna': {'usage': {'inputTokens': 10, 'cacheReadTokens': 5, 'outputTokens': 3}}}}]


def qwen(content, role='assistant', usage=None, model='qwen3.8-max'):
    return {'type': role, 'session_id': 's-2', 'parent_tool_use_id': None,
            'message': {'role': role, 'model': model, 'content': content, **({'usage': usage} if usage else {})}}


def qwen_result(**more):
    return dict({'type': 'result', 'subtype': 'success', 'session_id': 's-2', 'is_error': False, 'result': 'implemented',
                 'usage': {'input_tokens': 30, 'cache_read_input_tokens': 20, 'output_tokens': 8, 'total_tokens': 38}}, **more)


QWEN_INIT = {'type': 'system', 'subtype': 'init', 'session_id': 's-2', 'model': 'qwen3.8-max'}
QWEN = [QWEN_INIT, {'type': 'stream_event', 'session_id': 's-2', 'event': {'type': 'goal_state'}},
        qwen([{'type': 'tool_use', 'id': 'c1', 'name': 'run_shell_command', 'input': {'command': 'make test'}}]),
        qwen([{'type': 'tool_result', 'tool_use_id': 'c1', 'is_error': True, 'content':
               'Directory: (root)\nOutput (stdout and stderr combined): one failed\nExecution Error: (none)\nExit Code: 2\nSignal: (none)'}], 'user'),
        qwen([{'type': 'text', 'text': 'implemented'}]), qwen_result()]


def vibe(kind, **more):
    return dict({'type': kind, 'id': kind, 'sessionId': 's-3', 'createdAt': 1798805454000, 'updatedAt': 1798805463000}, **more)


def effect(name, kind, asked, **state):
    return vibe('effect', detail={'toolName': name, 'kind': kind, 'input': asked}, state=dict({'status': 'completed'}, **state))


VIBE = [vibe('message', role='user', content=[{'type': 'text', 'text': 'THE PROMPT'}]), vibe('reasoning', text='hm'),
        effect('file_system.bash', 'shell', {'command': 'make test'}, outputText='one failed\n'),
        vibe('message', role='assistant', content=[{'type': 'text', 'text': 'implemented'}])]


def vibe_left(**more):
    return ['--output-dir', 'export.json', dict({
        'outcome': 'finished', 'stop_reason': None, 'error': None, 'exit_code': 0, 'config': {'secret': 'CONFIGURATION'},
        'usage': {'input_tokens': 30, 'cached_input_tokens': 20, 'output_tokens': 8, 'total_tokens': 38}}, **more)]


class Base(fakes.PiKimiBase):
    def setUp(self):
        super().setUp()
        for name in ('COPILOT_HOME', 'QWEN_HOME', 'VIBE_HOME'):
            self.env[name] = str(self.root / name.lower())

    def flag(self, name):
        args = self.argv()
        return [args[at + 1] for at, word in enumerate(args) if word == name]

    def events(self, role='dwarf'):
        return [json.loads(line) for line in self.read(f'{role}.log').splitlines() if line.startswith('{')]

    def shown(self, role='dwarf'):
        """What forge-ui shows of the log: (format, {kind: event})."""
        said = transcripts.transcript(self.run_dir / f'{role}.log')
        return said, {event['kind']: event for event in said['events']}

    def infra(self, spec, **what):
        self.play(rc=1, **what)
        result = self.dispatch('dwarf', spec)
        self.assertEqual(result.returncode, 8, result.stdout)
        return self.kv('dwarf.infra')['class']


class CopilotTests(Base):
    def test_a_dwarf_edits_and_its_answer_and_tokens_are_read(self):
        self.play(events=COPILOT, leaves=[COPILOT_TOKENS], writes='change.txt')
        result = self.dispatch('dwarf', 'opus:high:copilot')
        self.assertEqual(result.returncode, 0, result.stdout)
        args = self.argv()
        left = Path(args.pop(args.index('--usage-output-file') + 1))
        self.assertEqual(args, ['--model', 'claude-opus-5.6', '--output-format', 'json', '--no-ask-user', '--usage-output-file',
                                '--reasoning-effort', 'high', '--allow-all-tools', '--allow-all-paths'])
        self.assertFalse(left.exists())
        self.assertIn('REQUIREMENT_SENTINEL', self.seen()['stdin'])
        self.assertEqual(self.seen()['env']['COPILOT_AUTO_UPDATE'], 'false')
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
        self.assertEqual(self.tokens(), (30, 20, 8))
        for word in ('PIECE', 'SUBAGENT'):
            self.assertNotIn(word, self.read('dwarf.log'))

    def test_its_transcript_has_the_command_its_exit_code_and_its_time(self):
        self.play(events=COPILOT)
        self.assertEqual(self.dispatch('dwarf', 'opus:high:copilot').returncode, 0)
        said, by_kind = self.shown()
        self.assertEqual((said['format'], said['session'], said['model']), ('claude', 's-1', 'claude-opus-5.6'))
        command = by_kind['command']
        self.assertEqual((command['command'], command['output'], command['exit'], command['error']), ('make test', 'one failed', 2, True))
        self.assertEqual(command['ended'] - command['t'], 9)
        self.assertEqual((by_kind['reasoning']['text'], by_kind['message']['text']), ('hm', 'implemented'))

    def test_a_reviewer_has_no_edit_tools_unless_yolo(self):
        self.play(events=[copilot('assistant.message', content='FORGE_VERDICT: PASS')])
        self.assertEqual(self.dispatch('qa', 'opus:high:copilot').returncode, 0)
        self.assertEqual(self.argv()[-1], '--excluded-tools=create,edit,apply_patch')
        self.assertEqual(self.read('qa.last').strip(), 'FORGE_VERDICT: PASS')
        self.assertEqual(self.dispatch('qa', 'opus:high:copilot', '--yolo').returncode, 0)
        self.assertEqual(self.argv()[-1], '--allow-all')

    def test_what_ends_it_early_is_infrastructure(self):
        begins = [copilot('session.start', sessionId='s-1')]
        for error, name in (({'message': 'Authentication failed with provider', 'statusCode': 401}, 'auth'),
                            ({'message': '402 add more', 'statusCode': 402}, 'budget'),
                            ({'message': 'Could not connect to the model provider'}, 'network')):
            with self.subTest(name):
                self.assertEqual(self.infra('opus:high:copilot', events=begins + [copilot('session.error', **error)]), name)
        self.assertEqual(self.infra('opus:high:copilot', stderr=['Error: No authentication information found.', 'Run copilot']), 'auth')


class QwenTests(Base):
    def test_a_dwarf_edits_and_its_answer_and_tokens_are_read(self):
        self.play(events=QWEN, writes='change.txt')
        result = self.dispatch('dwarf', 'qwen')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.kv('dwarf.resolved')['harness'], 'qwen')
        args = self.argv()
        self.same(args.pop(args.index('--add-dir') + 1), self.run_dir)
        self.assertEqual(args, ['--model', 'qwen3.8-max', '--output-format', 'stream-json', '--add-dir', '--approval-mode', 'yolo'])
        self.assertIn('REQUIREMENT_SENTINEL', self.seen()['stdin'])
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
        self.assertEqual(self.tokens(), (30, 20, 8))
        command = self.shown()[1]['command']
        self.assertEqual((command['output'], command['exit'], command['error']), ('one failed', 2, True))

    def test_the_alias_still_runs_on_opencode_where_that_is_named(self):
        self.assertIn('opencode', self.forge('doctor', '--spec', 'qwen:high:opencode').stdout)

    def test_its_effort_is_in_settings_that_keep_the_computers_own(self):
        own = self.root / 'system.json'
        own.write_text('{\n  // the administrator\n  "model": {"maxSessionTurns": 9, "reasoningEffort": "low"},\n  "tools": {"x": 1},\n}\n')
        self.env['QWEN_CODE_SYSTEM_SETTINGS_PATH'] = str(own)
        self.play(events=QWEN)
        self.assertEqual(self.dispatch('dwarf', 'qwen:xhigh').returncode, 0)
        settings = json.loads(self.seen()['settings'])
        self.assertEqual(settings['model'], {'maxSessionTurns': 9, 'reasoningEffort': 'xhigh'})
        self.assertEqual(settings['tools'], {'x': 1})
        self.assertFalse(settings['memory']['enableManagedAutoMemory'])
        self.assertFalse(Path(self.seen()['env']['QWEN_CODE_SYSTEM_SETTINGS_PATH']).exists())

    def test_settings_that_cannot_be_read_stop_it(self):
        own, out = self.root / 'system.json', self.root / 'out.json'
        own.write_text('{"model": ')
        self.env['QWEN_CODE_SYSTEM_SETTINGS_PATH'] = str(own)
        self.assertEqual(self.dispatch('dwarf', 'qwen').returncode, 3)
        own.write_text('{"skills": {"disabled": ["a"]}}')
        (self.root / 'agent.json').write_text('{"skills": {"disabled": ["a", "b"]}}')
        subprocess.run([sys.executable, str(SETTINGS), str(out), '--with', str(self.root / 'agent.json')], env=self.env, check=True)
        self.assertEqual(json.loads(out.read_text())['skills'], {'disabled': ['a', 'b']})
        if os.name != 'nt':
            self.assertEqual(stat.S_IMODE(out.stat().st_mode), 0o600)

    def test_a_reviewer_has_no_edit_tools_unless_yolo(self):
        self.play(events=[QWEN_INIT, qwen_result(result='FORGE_VERDICT: PASS')])
        self.assertEqual(self.dispatch('qa', 'qwen:high').returncode, 0)
        self.assertEqual(self.flag('--exclude-tools'), ['edit,write_file,notebook_edit'])
        self.assertEqual(self.dispatch('qa', 'qwen:high', '--yolo').returncode, 0)
        self.assertEqual(self.flag('--exclude-tools'), [])

    def test_a_run_on_a_model_nobody_named_is_ended(self):
        self.play(events=QWEN, sleep=100)
        result = self.dispatch('dwarf', 'qwen9-max:high:qwen', timeout=90)
        self.assertEqual(result.returncode, 4, result.stdout)
        self.assertIn('qwen does not know the model qwen9-max and would run qwen3.8-max instead', self.read('dwarf.log'))
        self.assertTrue(self.gone(self.seen()['pid']))

    def test_what_ends_it_early_is_infrastructure(self):
        for message, name in (('[API Error: 401 bad key]', 'auth'), ('[API Error: 402 add more]', 'budget'),
                              ('[API Error: Connection error. (cause: none)]', 'network'),
                              ('No auth type is selected. Please configure an auth type', 'auth')):
            with self.subTest(message):
                failed = qwen_result(is_error=True, subtype='error_during_execution', error={'message': message})
                del failed['result']
                self.assertEqual(self.infra('qwen', events=[failed]), name)


class VibeTests(Base):
    def test_a_dwarf_edits_and_its_answer_and_tokens_are_read(self):
        self.play(events=VIBE, leaves=[vibe_left()], writes='change.txt')
        result = self.dispatch('dwarf', 'mistral:max')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.kv('dwarf.resolved')['clamped'], 'max -> high')
        args = self.argv()
        left, folder, prompt = (Path(args.pop(args.index(flag) + 1)) for flag in ('--output-dir', '--add-dir', '--prompt-file'))
        self.assertEqual(args, ['--model', 'mistral-large-4-0', '--output', 'streaming', '--output-dir', '--add-dir', '--thinking', 'high',
                                '--auto-approve', '--trust', '--prompt-file'])
        self.same(folder, self.run_dir)
        self.assertIn('REQUIREMENT_SENTINEL', prompt.read_text(encoding='utf-8'))
        self.assertFalse(left.exists())
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
        self.assertEqual(self.tokens(), (30, 20, 8))
        for word in ('CONFIGURATION', 'THE PROMPT'):
            self.assertNotIn(word, self.read('dwarf.log'))

    def test_its_transcript_does_not_say_how_a_command_ended(self):
        self.play(events=VIBE + [effect('file_system.write_file', 'file_write', {'filePath': 'a.txt', 'content': 'x\n'}, status='failed',
                                        error={'message': 'denied'})], leaves=[vibe_left()])
        self.assertEqual(self.dispatch('dwarf', 'mistral').returncode, 0)
        by_kind = self.shown()[1]
        command, edit = by_kind['command'], by_kind['edit']
        self.assertEqual((command['tool'], command['output'], command['ended'] - command['t']), ('bash', 'one failed\n', 9))
        self.assertFalse({'exit', 'error'} & set(command))
        self.assertEqual((edit['files'], edit['patch'], edit['output'], edit['error']), (['a.txt'], '+x', 'denied', True))

    def test_a_reviewer_has_no_edit_tools_unless_yolo(self):
        self.play(events=[vibe('message', role='assistant', content=[{'type': 'text', 'text': 'FORGE_VERDICT: PASS'}])])
        self.assertEqual(self.dispatch('qa', 'mistral').returncode, 0)
        self.assertEqual(self.flag('--disabled-tools'), ['edit', 'write_file'])
        self.assertEqual(self.dispatch('qa', 'mistral', '--yolo').returncode, 0)
        self.assertEqual(self.flag('--disabled-tools'), [])

    def test_what_ends_it_early_is_infrastructure(self):
        for error, name in (({'message': 'Invalid API key (from env var X)', 'code': 'invalid_api_key'}, 'auth'),
                            ({'message': 'add more', 'code': 'model_billing_denied'}, 'budget')):
            with self.subTest(name):
                self.assertEqual(self.infra('mistral', leaves=[vibe_left(error=error, outcome='config_error')]), name)
        said = ['Reading API keys from the system keyring', 'Error: Missing MISTRAL_API_KEY environment variable']
        self.assertEqual(self.infra('mistral', stderr=said), 'auth')

    def test_an_answer_cut_at_the_output_limit_says_so(self):
        self.play(events=VIBE[:1], leaves=[vibe_left(stop_reason='length')])
        self.assertEqual(self.dispatch('dwarf', 'mistral').returncode, 0)
        self.assertIn('output limit', self.read('dwarf.cutoff'))


class AgentTests(Base):
    """An agent's skills, its tools servers, and the one that only reads (forge_skillset.py)."""

    SERVER = {'name': 'ext', 'command': ['prog', '--serve'], 'env': {'A': 'b'}, 'tools': [{'name': 'greet'}]}

    def skill(self, name, root='skills'):
        folder = self.root / root / name
        folder.mkdir(parents=True)
        (folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: about {name}\n---\nSteps.\n')
        return {'name': name, 'id': name, 'path': str(folder), 'hash': 'h'}

    def prepare(self, harness, mode='additive', block=(), servers=(), reads=False):
        self.run_dir.mkdir(exist_ok=True)
        home = self.root / 'home'
        env = {'HOME': str(home), 'USERPROFILE': str(home)}
        spec = {'agent': {'name': 'ui', 'mode': mode, 'skills': [self.wanted]}, 'servers': list(servers), 'block': list(block)}
        if reads:
            spec['commands'] = 'read'
        return forge_skillset.prepare(spec, harness, 'qa', str(self.run_dir), str(self.repo), None, env=env)

    def setUp(self):
        super().setUp()
        self.wanted = self.skill('wanted')
        for folder in ('.copilot', '.qwen', '.vibe'):
            self.skill('own', f'home/{folder}/skills')
        self.stage = self.run_dir / 'qa.skillset'

    def test_skills_are_added_for_one_run(self):
        said = self.prepare('copilot')
        self.same(said['env_values']['COPILOT_SKILLS_DIRS'], self.stage / 'skills')
        self.assertTrue((self.stage / 'skills' / 'wanted' / 'SKILL.md').is_file())
        self.prepare('qwen')
        self.same(json.loads((self.stage / 'qwen.json').read_text())['skills']['directories'][0], self.stage / 'skills')
        self.same(json.loads(self.prepare('vibe')['env_values']['VIBE_SKILL_PATHS'])[0], self.stage / 'skills')

    def test_an_isolated_agent_has_no_others(self):
        self.prepare('qwen', 'isolated')
        told = json.loads((self.stage / 'qwen.json').read_text())['skills']
        self.assertEqual((told['disabled'], told['disabledLevels']), (['own'], ['bundled', 'extension']))
        self.assertEqual(json.loads(self.prepare('vibe', 'isolated')['env_values']['VIBE_ENABLED_SKILLS']), ['wanted', 'forge-no-other-skill'])
        self.assertEqual(json.loads(self.prepare('vibe', block=['own'])['env_values']['VIBE_DISABLED_SKILLS']), ['own'])
        with self.assertRaises(forge_skillset.Refused):
            self.prepare('copilot', 'isolated')

    def test_an_agents_settings_reach_qwen(self):
        spec = self.root / 'spec.json'
        spec.write_text(json.dumps({'agent': {'name': 'ui', 'mode': 'additive', 'skills': [self.wanted]}}))
        self.play(events=QWEN)
        self.assertEqual(self.dispatch('qa', 'qwen:high', '--agent-spec', spec).returncode, 0)
        settings = json.loads(self.seen()['settings'])
        self.same(settings['skills']['directories'][0], self.stage / 'skills')
        self.assertEqual(settings['model']['reasoningEffort'], 'high')

    def test_a_tools_server_is_given_to_each(self):
        for harness, flag in (('copilot', '--additional-mcp-config'), ('qwen', '--mcp-config')):
            args = self.prepare(harness, servers=[self.SERVER])['args']
            self.same(args[args.index(flag) + 1].lstrip('@'), self.stage / 'mcp.json')
            entry = json.loads((self.stage / 'mcp.json').read_text())['mcpServers']['ext']
            self.assertEqual((entry['command'], entry['args'], entry['env']), ('prog', ['--serve'], {'A': 'b'}))
        env = self.prepare('vibe', servers=[self.SERVER])['env_values']
        self.assertEqual(json.loads(env['VIBE_MCP_SERVERS'])[0]['command'], 'prog')
        self.assertEqual(json.loads(env['VIBE_TOOLS']), {'ext_greet': {'permission': 'always'}})

    def test_one_that_only_reads_is_given_what_reads_and_no_more(self):
        args = self.prepare('copilot', servers=[self.SERVER], reads=True)['args']
        self.assertIn('--available-tools=view,grep,glob,skill,ext-greet', args)
        self.assertIn('--allow-tool=ext', args)
        said = self.prepare('vibe', servers=[self.SERVER], reads=True)
        self.assertEqual([a for a in said['args'] if a in ('read_file', 'skill', 'ext_greet', 'bash')], ['read_file', 'skill', 'ext_greet'])
        self.assertEqual(said['env_values']['VIBE_OUTSIDE_WORKDIR'], 'deny')
        spec = self.root / 'spec.json'
        spec.write_text(json.dumps({'commands': 'read', 'agent': {'name': 'ui', 'mode': 'additive', 'skills': []}}))
        for model, events, never in (('opus:high:copilot', COPILOT, ('--allow-all-tools', '--allow-all-paths', '--allow-all')),
                                     ('qwen', QWEN, ('yolo',)), ('mistral', VIBE, ('--auto-approve', '--trust'))):
            with self.subTest(model):
                self.play(events=events)
                result = self.dispatch('qa', model, '--agent-spec', spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertFalse(set(never) & set(self.argv()))
        self.assertEqual(self.dispatch('qa', 'qwen', '--agent-spec', spec).returncode, 0)
        self.assertIn('run_shell_command', self.flag('--exclude-tools')[0].split(','))


if __name__ == '__main__':
    unittest.main()
