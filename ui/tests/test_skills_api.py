"""The Skills, Marketplace and Agents routes (#239), and the controls a task's agent and skills take: the forge
CLI call each one makes, what it refuses before calling it, and how the CLI's answer comes back."""
import json
import os
from pathlib import Path

from forge_ui import control
from test_control_actions import ActionCase, FakeProjects
from test_control_endpoints import EndpointCase

CATALOGUE = {'version': 1, 'scanned_at': 1.0, 'repo': None, 'skills': []}
SEARCH = {'index': 'https://x/index.json', 'fetched': 1.0, 'cached': True, 'error': None, 'problems': [], 'skills': []}


class SkillsRouteTests(EndpointCase):
    refused_everywhere = ActionCase.refused_everywhere

    def test_the_reads_call_the_cli_and_name_the_home_folder(self):
        self.behave(stdout=json.dumps(CATALOGUE))
        status, body = self.get('/api/skills')
        self.assertEqual((status, self.last_argv()), (200, ['skills', 'list', '--json', '--as-saved']))
        self.assertEqual(body['home'], str(Path.home()))
        self.assertEqual(body['skills'], [])
        self.behave(stdout=json.dumps(SEARCH))
        self.assertEqual(self.get('/api/skills/market')[0], 200)
        self.assertEqual(self.last_argv(), ['skills', 'search', '--json'])
        self.assertEqual(self.get('/api/skills/market?refresh=1')[1]['home'], str(Path.home()))
        self.assertEqual(self.last_argv(), ['skills', 'search', '--json', '--refresh'])
        calls = len(self.calls())
        for path in ('/api/skills?x=1', '/api/skills/market?refresh=2', '/api/skills/market?terms=pdf'):
            self.assertEqual(self.get(path)[0], 400, path)
        self.assertEqual(len(self.calls()), calls)

    def test_a_marketplace_it_cannot_read_is_the_clis_refusal(self):
        self.behave(code=1, stderr='forge skills: cannot read the marketplace index (offline)\n')
        status, body = self.get('/api/skills/market')
        self.assertEqual((status, body['error']), (409, 'refused'))
        self.assertIn('cannot read the marketplace index', body['detail'])

    def test_each_write_builds_its_exact_argv(self):
        self.behave(stdout='{"ok": true}')
        cases = [
            ('/api/skills/scan', {}, ['skills', 'scan', '--json', '--as-saved']),
            ('/api/skills/install', {'name': 'pdf'}, ['skills', 'install', 'pdf', '--json', '--as-saved', '--yes']),
            ('/api/skills/install', {'name': 'pdf', 'harnesses': ['claude', 'codex'], 'dry_run': True},
             ['skills', 'install', 'pdf', '--harness', 'claude', '--harness', 'codex', '--json', '--as-saved', '--dry-run']),
            ('/api/skills/install', {'name': 'web-tools', 'harnesses': ['opencode'], 'force': True},
             ['skills', 'install', 'web-tools', '--harness', 'opencode', '--json', '--as-saved', '--yes', '--force']),
            ('/api/skills/update', {}, ['skills', 'update', '--json', '--as-saved']),
            ('/api/skills/update', {'names': ['pdf', 'tdd'], 'check': True, 'force': True},
             ['skills', 'update', 'pdf', 'tdd', '--json', '--as-saved', '--check', '--force']),
            ('/api/skills/remove', {'name': 'pdf'}, ['skills', 'remove', 'pdf', '--yes', '--json', '--as-saved']),
            ('/api/skills/remove', {'name': 'pdf', 'harnesses': ['grok'], 'force': True},
             ['skills', 'remove', 'pdf', '--harness', 'grok', '--yes', '--json', '--as-saved', '--force']),
        ]
        for path, body, argv in cases:
            status, answer = self.post(body, path)
            self.assertEqual((status, answer.get('ok'), self.last_argv()), (200, True, argv), (path, body))
            self.assertEqual(self.calls()[-1]['stdin'], '')

    def test_a_body_that_is_not_one_never_reaches_the_cli(self):
        bad = [
            ('/api/skills/install', {}), ('/api/skills/install', {'name': '-x'}), ('/api/skills/install', {'name': 'Pdf'}),
            ('/api/skills/install', {'name': 'a/b'}), ('/api/skills/install', {'name': 'pdf', 'harnesses': ['vim']}),
            ('/api/skills/install', {'name': 'pdf', 'harnesses': 'claude'}), ('/api/skills/install', {'name': 'pdf', 'force': 'yes'}),
            ('/api/skills/install', {'name': 'pdf', 'dry_run': 1}), ('/api/skills/install', {'name': 'pdf', 'repo': '/etc'}),
            ('/api/skills/update', {'names': 'pdf'}), ('/api/skills/update', {'names': ['pdf'] * 65}),
            ('/api/skills/update', {'names': ['--force']}), ('/api/skills/update', {'check': 'no'}),
            ('/api/skills/remove', {'name': 'pdf', 'yes': True}), ('/api/skills/remove', {'name': ['pdf']}),
            ('/api/skills/scan', {'repo': '/tmp'}),
        ]
        for path, body in bad:
            status, answer = self.post(body, path)
            self.assertEqual((status, answer['error']), (400, 'invalid'), (path, body))
            self.assertTrue(answer['detail'], (path, body))
        self.assertEqual(self.calls(), [])

    def test_exit_one_with_an_outcome_is_a_partial_success_and_without_one_a_refusal(self):
        outcome = {'done': ['/h/.claude/skills/pdf'], 'skipped': [{'folder': '/h/.codex/skills/pdf', 'why': 'holds a skill installed by hand'}]}
        self.behave(code=1, stdout=json.dumps(outcome))
        status, answer = self.post({'name': 'pdf'}, '/api/skills/install')
        self.assertEqual((status, answer['partial'], answer['skipped']), (200, True, outcome['skipped']))
        self.behave(code=1, stderr='forge skills: no skill named pdff in the marketplace (did you mean pdf?)\n')
        status, answer = self.post({'name': 'pdff'}, '/api/skills/install')
        self.assertEqual((status, answer['error']), (409, 'refused'))
        self.assertIn('did you mean pdf', answer['detail'])
        self.behave(code=2, stderr='forge skills: unknown harness\n')
        self.assertEqual(self.post({'name': 'pdf'}, '/api/skills/remove')[0], 400)

    def test_one_skills_write_at_a_time_but_a_dry_run_needs_no_turn(self):
        lock = control._server_lock(self.server, 'skills_lock')
        lock.acquire()
        try:
            for path, body in (('/api/skills/install', {'name': 'pdf'}), ('/api/skills/update', {}),
                               ('/api/skills/remove', {'name': 'pdf'}), ('/api/skills/scan', {})):
                self.assertEqual(self.post(body, path), (409, {'error': 'busy'}), path)
            self.assertEqual(self.calls(), [])
            self.assertEqual(self.post({'name': 'pdf', 'dry_run': True}, '/api/skills/install')[0], 200)
        finally:
            lock.release()

    def test_writes_need_the_token_and_a_writable_server(self):
        for path, body in (('/api/skills/install', {'name': 'pdf'}), ('/api/skills/remove', {'name': 'pdf'}),
                           ('/api/agents', {'action': 'remove', 'name': 'ui', 'level': 'user'})):
            self.refused_everywhere(path, body)

    def test_a_read_only_server_still_shows_the_skills_and_agents(self):
        ro = self.start(read_only=True)
        self.behave(stdout=json.dumps(CATALOGUE))
        status, _headers, data = self.send('GET', '/api/skills', server=ro)
        self.assertEqual((status, json.loads(data)['skills']), (200, []))
        self.behave(stdout='{"agents": [], "shadowed": [], "repo": null}')
        self.assertEqual(self.send('GET', '/api/agents', server=ro)[0], 200)


class AgentRouteTests(EndpointCase):
    PID = '0123abcd'

    def setUp(self):
        super().setUp()
        self.root = self.base / 'project'
        self.root.mkdir()
        self.server.project_screen = FakeProjects({self.PID: {'id': self.PID, 'root': str(self.root), 'name': 'project', 'runs': []}})
        self.behave(stdout='{"ok": true, "agents": [], "shadowed": [], "repo": null}')

    def test_the_list_names_the_repository_of_a_run_or_project_or_none(self):
        self.assertEqual(self.get('/api/agents')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'list', '--json', '--check', '--no-project'])
        self.assertEqual(self.get(f'/api/agents?run={self.key}')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'list', '--json', '--check', '--repo', self.rrepo])
        self.assertEqual(self.get(f'/api/agents?project={self.PID}')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'list', '--json', '--check', '--repo', str(self.root)])
        (self.plan / 'repo').write_text(str(self.base / 'gone') + '\n')
        self.assertEqual(self.get(f'/api/agents?run={self.key}')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'list', '--json', '--check', '--no-project'], 'its repository is gone: your agents')
        calls = len(self.calls())
        self.assertEqual(self.get('/api/agents?run=' + '0' * 12)[0], 404)
        self.assertEqual(self.get('/api/agents?project=ffffffff')[0], 404)
        for query in ('run=x', 'project=nope', f'run={self.key}&project={self.PID}', 'repo=/etc'):
            self.assertEqual(self.get('/api/agents?' + query)[0], 400, query)
        self.assertEqual(len(self.calls()), calls)

    def test_the_skills_can_be_those_of_a_projects_repository_too(self):
        self.behave(stdout=json.dumps(CATALOGUE))
        self.assertEqual(self.get(f'/api/skills?project={self.PID}')[0], 200)
        self.assertEqual(self.last_argv(), ['skills', 'list', '--json', '--as-saved', '--repo', str(self.root)])
        calls = len(self.calls())
        self.assertEqual(self.get('/api/skills?project=ffffffff')[0], 404)
        for query in ('project=nope', 'project=', 'repo=/etc'):
            self.assertEqual(self.get('/api/skills?' + query)[0], 400, query)
        self.assertEqual(len(self.calls()), calls)

    def test_a_save_replaces_the_agent_with_the_editors_fields_and_sends_the_instructions_on_stdin(self):
        body = {'action': 'save', 'name': 'ui', 'level': 'user', 'description': 'Front-end work', 'mode': 'additive',
                'fallback': 'additive', 'roles': ['dwarf'], 'skills': ['pdf', 'acme:lint', 'tdd#1a2b3c4d'],
                'instructions': 'Keep it small.\n--force is just text here.\n'}
        self.assertEqual(self.post(body, '/api/agents')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'create', 'ui', '--level', 'user', '--force', '--description=Front-end work',
                                            '--skill=pdf', '--skill=acme:lint', '--skill=tdd#1a2b3c4d', '--mode', 'additive',
                                            '--fallback', 'additive', '--role', 'dwarf', '--instructions-file', '-', '--json',
                                            '--no-project'])
        self.assertEqual(self.calls()[-1]['stdin'], body['instructions'])
        # a new agent is created, never replaced; a repository agent goes into the run's or the project's repository
        self.post({'action': 'save', 'name': 'ui', 'create': True}, '/api/agents')
        self.assertEqual(self.last_argv(), ['agents', 'create', 'ui', '--level', 'user', '--mode', 'isolated', '--fallback', 'refuse',
                                            '--instructions-file', '-', '--json', '--no-project'])
        self.post({'action': 'save', 'name': 'ui', 'level': 'repo', 'run': self.key}, '/api/agents')
        self.assertEqual(self.last_argv()[-2:], ['--repo', self.rrepo])
        self.post({'action': 'save', 'name': 'ui', 'level': 'repo', 'project': self.PID}, '/api/agents')
        self.assertEqual(self.last_argv()[-2:], ['--repo', str(self.root)])

    def test_a_remove_names_the_level(self):
        self.assertEqual(self.post({'action': 'remove', 'name': 'ui', 'level': 'user'}, '/api/agents')[0], 200)
        self.assertEqual(self.last_argv(), ['agents', 'remove', 'ui', '--level', 'user', '--json', '--no-project'])
        self.post({'action': 'remove', 'name': 'ui', 'level': 'repo', 'project': self.PID}, '/api/agents')
        self.assertEqual(self.last_argv(), ['agents', 'remove', 'ui', '--level', 'repo', '--json', '--repo', str(self.root)])

    def test_a_body_that_is_not_one_never_reaches_the_cli(self):
        bad = [{'action': 'rename', 'name': 'ui'}, {'action': 'save'}, {'action': 'save', 'name': 'UI'},
               {'action': 'save', 'name': '-ui'}, {'action': 'save', 'name': 'ui', 'level': 'global'},
               {'action': 'save', 'name': 'ui', 'level': 'repo'}, {'action': 'save', 'name': 'ui', 'mode': 'strict'},
               {'action': 'save', 'name': 'ui', 'fallback': 'maybe'}, {'action': 'save', 'name': 'ui', 'roles': ['lead']},
               {'action': 'save', 'name': 'ui', 'skills': ['-x']}, {'action': 'save', 'name': 'ui', 'skills': 'pdf'},
               {'action': 'save', 'name': 'ui', 'skills': ['a b']}, {'action': 'save', 'name': 'ui', 'description': 'a\nb'},
               {'action': 'save', 'name': 'ui', 'description': 'x' * 301}, {'action': 'save', 'name': 'ui', 'instructions': 'a\x00b'},
               {'action': 'save', 'name': 'ui', 'instructions': 'x' * 32001}, {'action': 'save', 'name': 'ui', 'path': '/etc/x.md'},
               {'action': 'save', 'name': 'ui', 'run': self.key, 'project': self.PID}, {'action': 'save', 'name': 'ui', 'create': 'yes'},
               {'action': 'remove', 'name': 'ui'}, {'action': 'remove', 'name': 'ui', 'level': 'user', 'force': True}]
        for body in bad:
            status, answer = self.post(body, '/api/agents')
            self.assertEqual((status, answer['error']), (400, 'invalid'), body)
        self.assertEqual(self.calls(), [])

    def test_a_refused_save_keeps_every_error_and_the_check(self):
        check = {'errors': ['unknown skill pdff (closest: pdf)', 'mode strict: isolated or additive'], 'warnings': ['no skills'], 'skills': []}
        self.behave(code=2, stdout=json.dumps({'ok': False, 'check': check}),
                    stderr='forge agents: ui not saved:\n  error: unknown skill pdff (closest: pdf)\n'
                           '  error: mode strict: isolated or additive\n  note: no skills\n')
        status, answer = self.post({'action': 'save', 'name': 'ui', 'skills': ['pdff']}, '/api/agents')
        self.assertEqual((status, answer['error']), (400, 'invalid'))
        self.assertIn('unknown skill pdff', answer['detail'])          # not only the last line (a note)
        self.assertEqual(answer['result']['check'], check)

    def test_one_agents_write_at_a_time(self):
        lock = control._server_lock(self.server, 'agents_lock')
        lock.acquire()
        try:
            self.assertEqual(self.post({'action': 'remove', 'name': 'ui', 'level': 'user'}, '/api/agents'), (409, {'error': 'busy'}))
        finally:
            lock.release()
        self.assertEqual(self.calls(), [])


class TaskAgentControlTests(ActionCase):
    """POST /api/runs/<key>/controls: a task's agent (`control agent`), a tier's (`control agents`), a task's skills."""

    def test_each_action_builds_its_exact_argv(self):
        plan = str(Path(os.path.realpath(self.plan)))
        cases = [
            ({'action': 'agent', 'task': 'page', 'agent': 'ui'}, ['control', 'agent', plan, 'page', 'ui', '--actor', 'ui', '--json']),
            ({'action': 'agent', 'task': 'page', 'agent': 'none', 'role': 'qa'},
             ['control', 'agent', plan, 'page', 'none', '--role', 'qa', '--actor', 'ui', '--json']),
            ({'action': 'agents', 'tier': 'low', 'dwarf': 'ui', 'qa': 'inherit'},
             ['control', 'agents', plan, 'low', '--dwarf', 'ui', '--qa', 'inherit', '--actor', 'ui', '--json']),
            ({'action': 'agents', 'tier': 'high', 'qa': 'none'}, ['control', 'agents', plan, 'high', '--qa', 'none', '--actor', 'ui', '--json']),
            ({'action': 'skills', 'task': 'page', 'force': ['pdf']}, ['control', 'skills', plan, 'page', '+pdf', '--actor', 'ui', '--json']),
            # +S and =S first: argparse takes no positional after an option such as --block
            ({'action': 'skills', 'task': 'page', 'block': ['docx'], 'force': ['pdf', 'acme:lint'], 'drop': ['tdd#1a2b3c4d'], 'role': 'dwarf'},
             ['control', 'skills', plan, 'page', '+pdf', '+acme:lint', '=tdd#1a2b3c4d', '--block=docx', '--role', 'dwarf',
              '--actor', 'ui', '--json']),
            ({'action': 'skills', 'task': 'page', 'clear': True, 'role': 'qa'},
             ['control', 'skills', plan, 'page', '--role', 'qa', '--clear', '--actor', 'ui', '--json']),
        ]
        for body, argv in cases:
            status, _answer = self.post(body)
            self.assertEqual((status, self.last_argv()), (200, argv), body)

    def test_a_body_that_is_not_one_never_reaches_the_cli(self):
        bad = [{'action': 'agent', 'task': 'page'}, {'action': 'agent', 'agent': 'ui'}, {'action': 'agent', 'task': 'page', 'agent': '-ui'},
               {'action': 'agent', 'task': 'page', 'agent': 'ui', 'role': 'lead'}, {'action': 'agent', 'task': 'page', 'agent': 'ui', 'tier': 'low'},
               {'action': 'agents', 'tier': 'low'}, {'action': 'agents', 'dwarf': 'ui'}, {'action': 'agents', 'tier': 'low', 'dwarf': '-x'},
               {'action': 'agents', 'tier': 'low', 'dwarf': 'ui', 'task': 'page'},
               {'action': 'skills', 'task': 'page'}, {'action': 'skills', 'task': 'page', 'force': 'pdf'},
               {'action': 'skills', 'task': 'page', 'force': ['-x']}, {'action': 'skills', 'task': 'page', 'block': ['a b']},
               {'action': 'skills', 'task': 'page', 'drop': [5]}, {'action': 'skills', 'task': 'page', 'force': ['pdf'] * 33},
               {'action': 'skills', 'task': 'page', 'force': ['pdf'], 'role': 'both'},
               {'action': 'skills', 'task': 'page', 'clear': 'yes'}, {'action': 'skills', 'force': ['pdf']}]
        for body in bad:
            status, answer = self.post(body)
            self.assertEqual((status, answer['error']), (400, 'invalid'), body)
        self.assertEqual(self.calls(), [])
