"""Recursive decomposition in forge-ui's reader (#153): a split task's subtasks are a plan of their own
under it, `<plan>/tasks/<id>/sub`. The run JSON carries the tree on the task, the sub-plan is a run
that is addressed by its key and never listed, and a plan with no decomposition record reads as before.

The plan dirs are made with forge's own module (scripts/forge_decompose.py), so what the reader is
given is what forge writes.
"""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

from forge_ui import worktrees
from forge_ui.reader import Catalog, detail, run_key, sub_plans, summarize

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_decompose  # noqa: E402
import forge_proc  # noqa: E402
import forge_split  # noqa: E402


def child(tid, files, deps=(), **more):
    return dict({'id': tid, 'deps': list(deps), 'difficulty': 'low', 'files': files, 'title': 'Part ' + tid,
                 'prompt': 'Do part %s.' % tid}, **more)


class Case(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(os.path.realpath(temp.name))
        self.repo = self.base / 'repo'
        self.repo.mkdir()

    def plan(self, name='plan'):
        """d (owns src/ and docs/) and c, which depends on d. No decomposition record yet."""
        plan = self.base / name
        (plan / 'tasks').mkdir(parents=True)
        (plan / 'tasks.tsv').write_text('d\t-\thigh\tsrc/,docs/\tsol\topus\tThe whole of D\n'
                                        'c\td\tlow\tc.txt\tsol\topus\tC\n')
        for task in 'dc':
            (plan / 'tasks' / task).mkdir()
            (plan / 'tasks' / task / 'prompt.md').write_text('Do %s.\n' % task)
        (plan / 'run_id').write_text(name + '\n')
        (plan / 'repo').write_text(str(self.repo) + '\n')
        (plan / 'goal.txt').write_text('Build D and C\n')
        return plan

    def split(self, plan, nested=True):
        """d is split into a (split again into one and two) and b."""
        first = child('a', ['src/a/'])
        if nested:
            first['split'] = {'reason': 'two steps', 'tasks': [child('one', ['src/a/one.py']),
                                                              child('two', ['src/a/two.py'], deps=['one'])]}
        sub = forge_decompose.split(plan, 'd', {'reason': 'two halves', 'tasks': [first, child('b', ['docs/'])]},
                                    by='planner')
        forge_decompose.settle(plan, by='planner')
        return sub

    def status(self, plan, task, value):
        (plan / 'tasks' / task).mkdir(parents=True, exist_ok=True)
        (plan / 'tasks' / task / 'status').write_text(value + '\n')


class SummaryTests(Case):
    def test_a_plan_with_no_record_gains_no_key(self):
        plan = self.plan()
        summary = summarize(plan)
        self.assertNotIn('decomposition', summary)
        self.assertNotIn('parent', summary)
        data = detail(plan)
        self.assertNotIn('later', data)
        self.assertTrue(all('decomposition' not in task for task in data['tasks']))
        self.assertEqual(list(sub_plans(plan)), [])

    def test_a_plan_with_a_record_and_no_split_has_its_limits(self):
        plan = self.plan()
        forge_decompose.set_limits(plan, depth=3)
        forge_decompose.settle(plan)
        self.assertEqual(summarize(plan)['decomposition'],
                         {'limits': {'depth': 3, 'children': 6, 'nodes': 24, 'frozen': False}, 'split': 0, 'subtasks': 0,
                          'statuses': []})
        task = detail(plan)['tasks'][0]['decomposition']
        self.assertEqual((task['decision'], task['by'], task['sub'], task['nodes']), ('atomic', 'default', None, []))

    def test_a_split_run_counts_its_subtasks_and_lists_their_statuses(self):
        plan = self.plan()
        sub = self.split(plan)
        forge_decompose.freeze(plan)
        self.status(sub, 'b', 'FAIL')
        self.status(sub / 'tasks/a/sub', 'one', 'RUNNING')
        tree = summarize(plan)['decomposition']
        self.assertEqual((tree['split'], tree['subtasks'], tree['limits']['frozen']), (1, 4, True))
        self.assertEqual([(node['id'], node['status'], node['title']) for node in tree['statuses']],
                         [('d/a', 'PENDING', 'Part a'), ('d/a/one', 'RUNNING', 'Part one'),
                          ('d/a/two', 'PENDING', 'Part two'), ('d/b', 'FAIL', 'Part b')])

    def test_work_in_a_sub_plan_moves_the_runs_updated_time(self):
        plan = self.plan()
        sub = self.split(plan, nested=False)
        before = summarize(plan)['updated']
        self.status(sub, 'a', 'RUNNING')
        later = before + 500
        os.utime(sub / 'tasks/a/status', (later, later))
        self.assertEqual(summarize(plan)['updated'], later)
        self.assertEqual(detail(plan)['updated'], later)

    def test_a_sub_plan_names_the_task_it_belongs_to_and_takes_the_runs_limits(self):
        plan = self.plan()
        forge_decompose.set_limits(plan, depth=4)
        sub = self.split(plan)
        summary = summarize(sub)
        self.assertEqual(summary['parent'], {'key': run_key(plan), 'task': 'd', 'run_id': 'plan', 'path': str(plan)})
        self.assertEqual(summary['run_id'], 'plan--d')
        self.assertEqual(summary['decomposition']['limits']['depth'], 4)
        inner = summarize(sub / 'tasks/a/sub')
        self.assertEqual((inner['parent']['key'], inner['parent']['task']), (run_key(sub), 'a'))
        self.assertEqual(inner['decomposition']['limits']['depth'], 4)


class SplittingTests(Case):
    """A planner is asked to split a task now: by `forge run split`, which says so in the run's split.json, or by a run
    or a retry, which say so in the task's own split.asked."""
    HERE = dict(pid=os.getpid(), id=forge_proc.process_identity(os.getpid()))
    GONE = dict(pid=2 ** 22 + 1, id='another')

    def asked(self, plan, **told):
        (plan / 'split.json').write_text(json.dumps(dict(dict(task='d', planner='sol:high', at=1000.5, asked=dict(reason='r')), **told)))

    def seen(self, plan):
        data = detail(plan)
        return summarize(plan), data, {task['id']: task for task in data['tasks']}

    def test_a_task_a_planner_reads_waits_for_nobody_and_works_the_run(self):
        plan = self.plan()
        self.status(plan, 'd', 'NEEDS_DECISION')
        (plan / 'tasks/d/decision.md').write_text('reasons: split\nSplit it?\n')
        self.asked(plan, **self.HERE)
        summary, data, tasks = self.seen(plan)
        self.assertEqual(summary['at_work'], dict(command='split', at=1000.5))
        self.assertEqual(summary['split'], dict(task='d', planner='sol:high', at=1000.5, state='working', waits=None, ended=None,
                                                parts=None, text=None, words=None, failure=None))
        self.assertEqual((summary['counts'], summary['task_statuses'][0]['status']), (dict(SPLITTING=1, PENDING=1), 'SPLITTING'))
        self.assertEqual((tasks['d']['status'], tasks['d']['decision']), ('SPLITTING', None))
        self.assertEqual(tasks['d']['splitting'], dict(planner='sol:high', at=1000.5, waits=None))
        self.assertNotIn('splitting', tasks['c'])
        self.assertEqual((data['split'], data['at_work']), (summary['split'], summary['at_work']))

    def test_what_came_of_it_stays_and_the_task_is_as_it_was(self):
        plan = self.plan()
        self.status(plan, 'd', 'FAIL')
        failure = dict(code=4, text='Claude stopped with an error.', words='The pipe broke')
        for state, told in (('whole', dict(outcome='whole', text='one change', ended=1060)), ('stopped', {}),
                            ('failed', dict(outcome='failed', text=failure['text'], failure=failure, ended=1060))):
            self.asked(plan, **self.GONE, **told)
            summary, _data, tasks = self.seen(plan)
            self.assertNotIn('at_work', summary)
            self.assertEqual({key: summary['split'][key] for key in ('state', 'text', 'ended', 'failure')},
                             dict(state=state, text=told.get('text'), ended=told.get('ended'), failure=told.get('failure')))
            self.assertEqual(tasks['d']['status'], 'FAIL')
            self.assertNotIn('splitting', tasks['d'])

    def test_one_that_ends_while_it_is_looked_at_did_not_stop(self):
        plan, said, looks = self.plan(), [], []

        def runs(pid, _identity=None):
            if pid != os.getpid():
                return False
            looks.append(pid)
            if len(looks) == last:
                self.asked(plan, outcome='split', parts=2, **self.HERE)
            return len(looks) < last
        for last in range(1, 7):            # it is gone at the first look, at the second, ...
            self.asked(plan, **self.HERE)
            looks.clear()
            with mock.patch.object(forge_proc, 'still_running', runs):
                said.append(summarize(plan)['split']['state'])
        self.assertEqual(sorted(set(said)), ['split', 'working'], said)

    def test_a_subtask_is_named_by_its_path(self):
        plan = self.plan()
        sub = self.split(plan)
        self.status(sub, 'b', 'FAIL')
        self.asked(plan, task='d/b', **self.HERE)
        summary, _data, tasks = self.seen(plan)
        part = {one['id']: one for one in tasks['d']['decomposition']['tasks']}['b']
        self.assertEqual((part['status'], part['splitting']['planner']), ('SPLITTING', 'sol:high'))
        self.assertEqual({one['id']: one['status'] for one in summary['decomposition']['statuses']}['d/b'], 'SPLITTING')
        self.assertEqual(tasks['d']['status'], 'PENDING')
        own = summarize(sub)        # the sub-plan's own answer: the record is its run's
        self.assertNotIn('split', own)
        self.assertEqual(own['counts']['SPLITTING'], 1)

    def test_a_run_that_splits_its_own_tasks_says_so_on_the_task(self):
        plan = self.plan()
        self.status(plan, 'd', 'NEEDS_DECISION')
        mark = plan / 'tasks/d/split.asked'
        mark.write_text(json.dumps(dict(planner='opus', at=1000, **self.HERE)))
        summary, _data, tasks = self.seen(plan)
        self.assertEqual((tasks['d']['status'], tasks['d']['splitting']), ('SPLITTING', dict(planner='opus', at=1000, waits=None)))
        self.assertNotIn('split', summary)
        mark.write_text(json.dumps(dict(planner='opus', at=1000, **self.GONE)))
        self.assertEqual(self.seen(plan)[2]['d']['status'], 'NEEDS_DECISION')

    def test_the_settings_name_the_planner_that_is_asked_when_nobody_names_another(self):
        plan = self.plan()
        self.assertIsNone(detail(plan)['settings']['planner'])
        profile = dict(name='mine', level='user', body=dict(routing=dict(planner='opus:high')), overridden=[])
        for name, text, planner in (('profile.json', json.dumps(profile), 'opus:high'), ('planner', 'sol:high\n', 'sol:high'),
                                    ('split_planner', 'sonnet\n', 'sonnet')):
            (plan / name).write_text(text)
            self.assertEqual(detail(plan)['settings']['planner'], planner)
            self.assertEqual(forge_split.planner_of(plan), planner, 'forge asks the same')

    def test_a_task_that_an_agent_took_up_meanwhile_runs(self):
        plan = self.plan()
        self.asked(plan, **self.HERE)
        for status in ('RUNNING', 'MERGED'):
            self.status(plan, 'd', status)
            if status == 'MERGED':
                (plan / 'tasks/d/merged').write_text('')
            self.assertEqual(self.seen(plan)[2]['d']['status'], status)

    def test_a_record_that_makes_no_sense_is_left_out(self):
        plan = self.plan()
        for text in ('', '[]', '{"task": "d"}', '{"task": ["d"], "at": 1}', '{"task": "d", "at": NaN, "pid": "x"}'):
            (plan / 'split.json').write_text(text)
            summary, _data, tasks = self.seen(plan)
            self.assertNotIn('at_work', summary, text)
            self.assertEqual(tasks['d']['status'], 'PENDING')


class DetailTests(Case):
    def test_the_split_task_carries_every_node_below_it_in_tree_order(self):
        plan = self.plan()
        sub = self.split(plan)
        self.status(sub, 'b', 'PASS')
        (sub / 'tasks/b/merged').write_text('')
        (sub / 'tasks/b/changes.diff').write_text('diff --git a/docs/x b/docs/x\n')
        data = detail(plan)
        d, c = data['tasks']
        tree = d['decomposition']
        self.assertEqual((tree['decision'], tree['by'], tree['reason']), ('split', 'planner', 'two halves'))
        self.assertEqual(tree['sub'], {'key': run_key(sub), 'run_id': 'plan--d', 'path': str(sub)})
        self.assertEqual((tree['merged'], tree['waiting'], tree['start'], tree['kept']), (False, None, 'keep', None))
        self.assertEqual([(n['id'], n['parent'], n['level'], n['task'], n['status'], n['decision']) for n in tree['nodes']],
                         [('d/a', 'd', 1, 'a', 'PENDING', 'split'), ('d/a/one', 'd/a', 2, 'one', 'PENDING', 'atomic'),
                          ('d/a/two', 'd/a', 2, 'two', 'PENDING', 'atomic'), ('d/b', 'd', 1, 'b', 'MERGED', 'atomic')])
        a, one, _two, b = tree['nodes']
        self.assertEqual((a['run'], one['run']), (run_key(sub), run_key(sub / 'tasks/a/sub')))
        self.assertEqual((a['reason'], a['by'], a['title'], a['model'], a['difficulty']),
                         ('two steps', 'planner', 'Part a', 'sol', 'low'))
        self.assertEqual((b['has_diff'], a['has_diff'], b['tokens'], b['attempts']), (True, False, None, 0))
        self.assertEqual(c['decomposition']['decision'], 'atomic')
        self.assertEqual(c['decomposition']['nodes'], [])

    def test_a_split_task_has_its_subtasks_as_the_tasks_of_a_run(self):
        plan = self.plan()
        sub = self.split(plan)
        self.status(sub, 'b', 'NEEDS_INPUT')
        (sub / 'tasks/b/needs_input.md').write_text('Which names?\n')
        (sub / 'tasks/b/attempts.tsv').write_text('1\tNEEDS_INPUT\t-\t-\t0\t100\t160\n')
        (sub / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': 1}))
        (sub / 'drain').write_text('')
        split = detail(plan)['tasks'][0]['decomposition']
        a, b = split['tasks']
        self.assertEqual((a['id'], b['id'], b['status'], b['needs_input']), ('a', 'b', 'NEEDS_INPUT', 'Which names?\n'))
        self.assertEqual((split['scheduler']['live'], split['scheduler']['drained']), (True, True))
        self.assertEqual(a['waiting'], {'kind': 'drained'})
        # All of it is what the sub-plan's own answer says, and so a level further down.
        own = detail(sub)
        self.assertEqual(split['tasks'], own['tasks'])
        self.assertEqual(split['scheduler'], own['scheduler'])
        inner = a['decomposition']
        self.assertEqual([task['id'] for task in inner['tasks']], ['one', 'two'])
        self.assertEqual(inner['tasks'], detail(sub / 'tasks/a/sub')['tasks'])
        self.assertNotIn('tasks', b['decomposition'])

    def test_a_run_that_is_held_or_stopping_holds_its_subtasks_too(self):
        plan = self.plan()
        sub = self.split(plan)
        inner = sub / 'tasks/a/sub'
        for path in (plan, sub, inner):
            (path / 'scheduler.live').write_text(json.dumps({'pid': os.getpid(), 'started': 1}))
        for name, text, kind in (('drain', '', {'kind': 'drained'}), ('stop', 'graceful\n', {'kind': 'stopping', 'mode': 'graceful'})):
            with self.subTest(name):
                (plan / name).write_text(text)
                _a, b = detail(plan)['tasks'][0]['decomposition']['tasks']
                self.assertEqual(b['waiting'], kind)
                self.assertEqual(detail(inner)['tasks'][0]['waiting'], kind)
        self.assertEqual((detail(sub)['scheduler']['drained'], detail(sub)['scheduler']['stopping']), (True, 'graceful'))
        # A scheduler that was killed could not take its files away: nothing reads them.
        (plan / 'scheduler.live').write_text(json.dumps({'pid': 0, 'started': 1}))
        _a, b = detail(plan)['tasks'][0]['decomposition']['tasks']
        self.assertEqual(b['waiting'], {'kind': 'next'})

    def test_a_file_of_a_subtask_moves_the_runs_updated_time(self):
        plan = self.plan()
        sub = self.split(plan)
        note = sub / 'tasks/a/sub/tasks/one/needs_input.md'
        note.write_text('Which names?\n')
        later = detail(plan)['updated'] + 500
        os.utime(note, (later, later))
        self.assertEqual(detail(plan)['updated'], later)

    def test_merged_waiting_and_a_fresh_start_are_read_from_the_task(self):
        plan = self.plan()
        sub = forge_decompose.split(plan, 'd', {'tasks': [child('a', ['src/']), child('b', ['docs/'])]},
                                    reason='stuck', by='user', start='fresh')
        (plan / 'tasks/d/sub.waiting').write_text('a FAIL\nb NEEDS_DECISION\n')
        (plan / 'tasks/d/sub.kept').write_text('abc123\n')
        tree = detail(plan)['tasks'][0]['decomposition']
        self.assertEqual((tree['merged'], tree['waiting'], tree['start'], tree['kept'], tree['by']),
                         (False, ['a FAIL', 'b NEEDS_DECISION'], 'fresh', 'abc123', 'user'))
        (plan / 'tasks/d/sub.merged').write_text('abc\n')
        self.assertTrue(detail(plan)['tasks'][0]['decomposition']['merged'])
        self.assertTrue(sub.is_dir())

    def test_a_node_reports_the_tokens_its_executions_spent(self):
        plan = self.plan()
        sub = self.split(plan, nested=False)
        import run_fixture as F
        F.execution(sub / 'tasks/a', 'dwarf-' + F.uid(1), 100, 160, tokens=(1000, 200, 50))
        F.execution(sub / 'tasks/a', 'qa-' + F.uid(2), 170, 200, tokens=(500, 0, 25))
        node = detail(plan)['tasks'][0]['decomposition']['nodes'][0]
        self.assertEqual(node['tokens'], {'input': 1500, 'cached': 200, 'output': 75})

    def test_a_bounded_task_and_one_kept_whole_keep_their_reason(self):
        plan = self.plan()
        forge_decompose.set_limits(plan, depth=0)
        with self.assertRaises(forge_decompose.Bounded):
            forge_decompose.split(plan, 'd', {'reason': 'two halves', 'tasks': [child('a', ['src/']), child('b', ['docs/'])]})
        with self.assertRaises(forge_decompose.Atomic):
            forge_decompose.split(plan, 'c', {'reason': 'one file', 'tasks': [child('a', ['c.txt'])]}, by='planner')
        d, c = detail(plan)['tasks']
        self.assertEqual((d['decomposition']['decision'], d['decomposition']['sub']), ('bounded', None))
        self.assertIn('depth', d['decomposition']['reason'])
        self.assertEqual((c['decomposition']['decision'], c['decomposition']['reason'], c['decomposition']['by']),
                         ('atomic', 'one file', 'planner'))

    def test_a_damaged_record_reads_as_what_is_on_disk(self):
        plan = self.plan()
        self.split(plan, nested=False)
        (plan / 'decomposition.json').write_text('{not json')
        data = detail(plan)
        tree = data['tasks'][0]['decomposition']
        self.assertEqual((tree['decision'], tree['by'], len(tree['nodes'])), ('split', 'default', 2))
        self.assertTrue(any('decomposition.json' in warning for warning in data['warnings']))
        (plan / 'decomposition.json').write_text(json.dumps({'nodes': {'d': {'decision': 'nonsense', 'by': 7, 'reason': 3}},
                                                             'limits': {'depth': 'x'}}))
        tree = detail(plan)['tasks'][0]['decomposition']
        self.assertEqual((tree['decision'], tree['by'], tree['reason']), ('split', 'default', None))
        self.assertEqual(summarize(plan)['decomposition']['limits'], {'depth': 2, 'children': 6, 'nodes': 24, 'frozen': False})

    def test_later_stages_and_the_place_in_a_chain(self):
        plan = self.plan()
        (plan / 'later.json').write_text(json.dumps({'later': [{'title': 'Second', 'goal': 'More.'}, {'title': ' '}, 'bad']}))
        self.assertEqual(detail(plan)['later'], {'stages': [{'title': 'Second', 'goal': 'More.'}], 'stage': None, 'first': None})
        nxt = self.plan('plan-2')
        (nxt / 'chain.json').write_text(json.dumps({'first': str(plan), 'stage': 2, 'previous': str(plan), 'remaining': []}))
        self.assertEqual(detail(nxt)['later'], {'stages': [], 'stage': 2, 'first': {'key': run_key(plan), 'path': str(plan)}})


class CatalogTests(Case):
    def test_a_sub_plan_is_never_listed_and_is_found_by_its_key(self):
        plan = self.plan()
        sub = self.split(plan)
        inner = sub / 'tasks/a/sub'
        catalog = Catalog(plans=[plan], registry=False)
        self.assertEqual([run['key'] for run in catalog.runs()], [run_key(plan)])
        self.assertEqual(catalog.keys(), {run_key(plan)})
        for path in (sub, inner):
            with self.subTest(path.relative_to(plan)):
                got = catalog.get(run_key(path))
                self.assertEqual((got['path'], got['source'], got['run_id']),
                                 (str(path), 'sub', (path / 'run_id').read_text().strip()))
                self.assertEqual(got['repo_root'], str(self.repo))
                self.assertEqual(catalog.locate(run_key(path)), (str(path), 'plan'))
                self.assertIsNotNone(catalog.identity(run_key(path)))
        task = catalog.task(run_key(sub), 'b')
        self.assertEqual(task['id'], 'b')
        self.assertIsNone(catalog.get('0' * 12))
        self.assertIsNone(catalog.locate('0' * 12))

    def test_a_listed_run_wins_over_a_sub_plan_with_the_same_key(self):
        plan = self.plan()
        sub = self.split(plan, nested=False)
        catalog = Catalog(plans=[plan, sub], registry=False)
        self.assertEqual(catalog.get(run_key(sub))['source'], 'plan')

    def test_the_worktrees_screen_knows_the_runs_of_sub_plans(self):
        plan = self.plan()
        sub = self.split(plan)
        self.status(sub, 'b', 'RUNNING')
        runs = worktrees._runs(Catalog(plans=[plan], registry=False), worktrees.rules())
        self.assertEqual([(run['run_id'], run['key']) for run in runs],
                         [('plan', run_key(plan)), ('plan--d', run_key(sub)), ('plan--d--a', run_key(sub / 'tasks/a/sub'))])
        self.assertEqual(runs[1]['tasks'], {'a': 'PENDING', 'b': 'RUNNING'})
        self.assertTrue(runs[1]['live'])


if __name__ == '__main__':
    unittest.main()
