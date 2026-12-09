"""What the inspector shows of agents and skills (#239): ExecutionDetail.skills, one attempt's record, and
TaskDetail.agents, a task's agent per role and its own forced and blocked skills (forge_ui/skillsets.py)."""
import json

from forge_ui.reader import execution_detail, task_detail
import run_fixture as F
from test_executions import FixtureCase

RECORD = {
    'version': 1, 'role': 'dwarf', 'harness': 'claude', 'task': 'reader', 'agent': 'ui', 'agent_level': 'user',
    'agent_from': 'high', 'asked_mode': 'isolated', 'mode': 'isolated',
    'skills': [{'name': 'impeccable', 'id': 'impeccable#1a2b3c4d', 'path': '/home/u/.claude/skills/impeccable', 'hash': 'sha256:x',
                'how': 'native', 'as': 'impeccable', 'why': 'agent'},
               {'name': 'pdf', 'id': 'pdf#5e6f7a8b', 'path': '/home/u/skills/pdf', 'hash': 'sha256:y', 'how': 'staged',
                'as': 'pdf--5e6f7a8b', 'why': 'forced', 'linked': 'link'}],
    'forced': ['pdf'], 'blocked': ['docx'], 'hidden': ['docx', 'bundled skills'], 'instructions': True,
    'notes': ['claude hides docx with skillOverrides'], 'stage': '/run/tasks/reader/dwarf.skillset',
    'args': ['--add-dir', '/run/tasks/reader/dwarf.skillset', '--settings', '/x/claude-settings.json'],
    'env': ['OPENCODE_CONFIG_CONTENT'], 'loaded': ['impeccable', 'pdf--5e6f7a8b', 'doctor'], 'unexpected': ['doctor'],
}
SHOWN = {
    'agent': 'ui', 'agent_level': 'user', 'agent_from': 'high', 'asked_mode': 'isolated', 'mode': 'isolated', 'harness': 'claude',
    'skills': [{'name': 'impeccable', 'id': 'impeccable#1a2b3c4d', 'how': 'native', 'as': 'impeccable', 'why': 'agent'},
               {'name': 'pdf', 'id': 'pdf#5e6f7a8b', 'how': 'staged', 'as': 'pdf--5e6f7a8b', 'why': 'forced'}],
    'forced': ['pdf'], 'blocked': ['docx'], 'hidden': ['docx', 'bundled skills'], 'notes': ['claude hides docx with skillOverrides'],
    'instructions': True, 'loaded': ['impeccable', 'pdf--5e6f7a8b', 'doctor'], 'unexpected': ['doctor'],
}


def frozen(name, mode='isolated', skills=()):
    return {'name': name, 'description': f'the {name} agent', 'mode': mode, 'roles': [], 'fallback': 'refuse',
            'instructions': 'secret instructions', 'level': 'user', 'path': f'/home/u/.forge/agents/{name}.md',
            'skills': [{'name': s, 'id': s + '#00000000', 'path': '/p/' + s, 'hash': 'h'} for s in skills]}


class AttemptRecordTests(FixtureCase):
    def test_an_attempt_shows_its_agent_and_skills_and_never_its_stage_argv_or_paths(self):
        attempt = self.plan / 'tasks/reader/attempts' / F.READER_DWARF2
        self.write(attempt / 'dwarf.skills', RECORD)
        shown = execution_detail(self.plan, F.READER_DWARF2)['skills']
        self.assertEqual(shown, SHOWN)
        text = json.dumps(shown)
        for secret in ('skillset', 'claude-settings', '/home/u', 'OPENCODE_CONFIG_CONTENT', 'sha256'):
            self.assertNotIn(secret, text)

    def test_a_running_attempt_reads_the_record_its_dispatch_is_writing(self):
        self.write(self.plan / 'tasks/graph/qa.skills', dict(RECORD, role='qa', agent=None, asked_mode=None, mode='additive',
                                                              skills=[], forced=[], blocked=['docx'], loaded=None))
        shown = execution_detail(self.plan, F.GRAPH_QA)['skills']
        self.assertEqual((shown['agent'], shown['mode'], shown['blocked'], shown['loaded']), (None, 'additive', ['docx'], None))

    def test_no_record_or_an_unreadable_one_is_none(self):
        self.assertIsNone(execution_detail(self.plan, F.READER_DWARF1)['skills'])
        self.assertIsNone(execution_detail(self.plan, F.READER_TASK1)['skills'])          # a task execution has none
        attempt = self.plan / 'tasks/reader/attempts' / F.READER_QA2
        for broken in ('{"agent": ', '[1, 2]', 'null'):
            self.write(attempt / 'qa.skills', broken)
            self.assertIsNone(execution_detail(self.plan, F.READER_QA2)['skills'], broken)
        # odd fields are dropped, not passed on
        self.write(attempt / 'qa.skills', {'agent': 5, 'skills': ['pdf', {'name': 7}, {'name': 'ok', 'how': ['x']}], 'blocked': 'docx',
                                           'notes': [1, None, 'n'], 'loaded': 'all'})
        shown = execution_detail(self.plan, F.READER_QA2)['skills']
        self.assertEqual((shown['agent'], shown['skills'], shown['blocked'], shown['notes'], shown['loaded']),
                         (None, [{'name': 'ok'}], [], ['1', 'n'], None))


class TaskAgentsTests(FixtureCase):
    def plan_agents(self):
        self.write(self.plan / 'agents.json', {
            'version': 1, 'roles': {'dwarf': {'any': 'base', 'high': 'ui'}, 'qa': {'any': '-'}},
            'agents': {'ui': frozen('ui', skills=['impeccable']), 'base': frozen('base', 'additive'), 'rev': frozen('rev')},
            'skills': {}})

    def test_a_task_shows_each_roles_agent_where_it_comes_from_and_its_own_skills(self):
        self.plan_agents()
        self.write(self.plan / 'tasks/reader/skills', '+pdf\nqa:-docx  # not for the review\n-pdf\nnot a line\n')
        agents = task_detail(self.plan, 'reader')['agents']
        self.assertEqual(agents['dwarf'], {'agent': 'ui', 'from': 'high', 'forced': [], 'blocked': ['pdf']})   # a block beats a force
        self.assertEqual(agents['qa'], {'agent': None, 'from': None, 'forced': [], 'blocked': ['docx', 'pdf']})
        self.assertEqual(agents['skills'], ['+pdf', 'qa:-docx', '-pdf'])
        self.assertEqual(agents['agents'], {'ui': {'mode': 'isolated', 'fallback': 'refuse', 'roles': [], 'level': 'user',
                                                   'description': 'the ui agent', 'skills': ['impeccable']}})
        self.assertNotIn('secret instructions', json.dumps(agents))
        # its own agent wins over the plan's; `-` runs a role without one
        self.write(self.plan / 'tasks/page/agent', 'qa=rev\ndwarf=-\n')
        page = task_detail(self.plan, 'page')['agents']
        self.assertEqual((page['dwarf']['agent'], page['dwarf']['from'], page['qa']['agent'], page['qa']['from']),
                         (None, 'task', 'rev', 'task'))
        self.write(self.plan / 'tasks/page/agent', '')
        page = task_detail(self.plan, 'page')['agents']                                 # medium: the role's agent
        self.assertEqual((page['dwarf']['agent'], page['dwarf']['from']), ('base', 'role'))
        self.assertEqual(sorted(page['agents']), ['base'])

    def test_a_task_of_a_plan_that_names_no_agent_or_skill_has_none(self):
        self.assertIsNone(task_detail(self.plan, 'graph')['agents'])
        self.assertIsNone(task_detail(self.solo, 'solo')['agents'])
        # a task's own skills alone are enough
        self.write(self.plan / 'tasks/graph/skills', 'dwarf:+pdf\n')
        agents = task_detail(self.plan, 'graph')['agents']
        self.assertEqual((agents['dwarf']['forced'], agents['qa']['forced'], agents['agents']), (['pdf'], [], {}))
