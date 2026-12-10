"""forge-ui's view of an external step (#227): a tasks.tsv row forge never runs, waiting on its owner.

The reader gives such a task an `external` field (owner, done_when, since, done) and no branch, keeps the field
off every other task, and lists the steps waiting now in the run summary's `waiting_on`.
"""
import json
from pathlib import Path
import shutil
import tempfile
import unittest

from forge_ui.reader import detail, status_class, summarize

FIXTURE = Path(__file__).parent / 'fixtures' / 'plan-full'


class ExternalViewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.plan = Path(shutil.copytree(FIXTURE, Path(temp.name) / 'plan'))
        text = (self.plan / 'tasks.tsv').read_text().replace('graph\treader,page\tlow\t-\tluna\t\t',
                                                             'graph\treader,page\tlow\t-\texternal\t-\t')
        (self.plan / 'tasks.tsv').write_text(text)
        root = self.plan / 'tasks' / 'graph'
        root.mkdir(parents=True, exist_ok=True)
        (root / 'prompt.md').write_text('Check the graph by eye.\n\nowner: user\ndone when: it matches board 2\n')
        (root / 'status').write_text('EXTERNAL\n')
        (root / 'external.since').write_text('1760620000\n')

    def tasks(self):
        return {task['id']: task for task in detail(self.plan)['tasks']}

    def test_a_waiting_step_shows_its_owner_what_counts_as_done_and_since_when(self):
        tasks = self.tasks()
        self.assertEqual(tasks['graph']['status'], 'EXTERNAL')
        self.assertEqual(tasks['graph']['external'], dict(owner='user', done_when='it matches board 2',
                                                          since=1760620000.0, done=None))
        self.assertIsNone(tasks['graph']['branch'])
        self.assertEqual(tasks['graph']['dwarf'], 'external')
        self.assertNotIn('external', tasks['reader'])
        self.assertEqual(status_class('EXTERNAL'), 'waiting')
        summary = summarize(self.plan)
        self.assertEqual(summary['waiting_on'], [dict(id='graph', owner='user', done_when='it matches board 2',
                                                      since=1760620000.0)])
        self.assertNotIn('external', summary['models'])

    def test_a_done_step_shows_its_evidence_and_is_no_longer_waiting(self):
        root = self.plan / 'tasks' / 'graph'
        (root / 'external.json').write_text(json.dumps(dict(evidence='https://example.test/board-2', by='ayo',
                                                             at=1760621000.0)))
        (root / 'merged').write_text('')
        (self.plan / 'results.tsv').write_text('reader\tMERGED\tforge/custom/reader\n'
                                               'graph\tMERGED\texternal: https://example.test/board-2\n')
        graph = self.tasks()['graph']
        self.assertEqual(graph['status'], 'MERGED')
        self.assertIsNone(graph['branch'])
        self.assertEqual(graph['external']['done'], dict(evidence='https://example.test/board-2', by='ayo',
                                                         at=1760621000.0))
        self.assertNotIn('waiting_on', summarize(self.plan))


if __name__ == '__main__':
    unittest.main()
