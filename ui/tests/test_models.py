import http.client
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from forge_ui import models, reader
from forge_ui.server import make_server
import run_fixture as F


PASS, FAIL = 'FORGE_VERDICT: PASS\n', '- [P2][CONFIRMED] a.py:1 — wrong.\n\nFORGE_VERDICT: FAIL\n'
# attempts.tsv epochs far from any execution's end, so attempt numbers come from dataset.json.
FAR = F.T0 + 90000
GIT_ENV = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t',
               GIT_COMMITTER_EMAIL='t@t', GIT_CONFIG_GLOBAL=os.environ.get("HOSTILE", os.devnull), GIT_CONFIG_SYSTEM=os.devnull)


def git(cwd, *args):
    done = subprocess.run(['git', '-C', str(cwd), *args], check=True, capture_output=True, text=True, env=GIT_ENV)
    return done.stdout.strip()


class Builder:
    """A plan whose tasks each get attempts.tsv rows and the executions of each attempt."""

    def __init__(self, base):
        self.plan = Path(base) / 'models-plan'
        self.rows, self.count, self.clock = [], 100, 0.0
        F.write(self.plan / 'repo', '/example/models-repo\n')

    def uid(self):
        self.count += 1
        return F.uid(self.count)

    def task(self, ident, dwarf='luna', status='FAIL', rows=(), attempts=()):
        self.rows.append(f'{ident}\t-\tmedium\tsrc/{ident}.py\t{dwarf}\topus\t{ident}\n')
        tdir = self.plan / 'tasks' / ident
        F.write(tdir / 'status', status + '\n')
        F.write(tdir / 'attempts.tsv', ''.join(f'{int(FAR) + n}\t' + '\t'.join(row) + '\n' for n, row in enumerate(rows)))
        for spec in attempts:
            self.attempt(tdir, **spec)
        return tdir

    def attempt(self, tdir, n, dwarf_exit=0, timed_out=False, review=None, spec=('luna', None, 'codex'), dwarf=True,
                resume=False):
        start, self.clock = self.clock, self.clock + 1000
        task = 'task-' + self.uid()
        F.execution(tdir, task, start, start + 900, attempt_start=n if resume else n - 1)
        if resume:  # dataset.json's `resume` keeps the attempt number
            path = tdir / 'attempts' / task / 'dataset.json'
            F.write(path, dict(json.loads(path.read_text()), resume='qa'))
        if dwarf:
            name = 'dwarf-' + self.uid()
            F.execution(tdir, name, start + 10, start + 400, exit_code=dwarf_exit, parent=task, spec=spec,
                        tokens=(100, 10, 5), last='done\n')
            if timed_out:
                F.write(tdir / 'attempts' / name / 'dwarf.timedout', '')
        if review is not None:
            F.execution(tdir, 'qa-' + self.uid(), start + 410, start + 800, parent=task, spec=('opus', None, 'claude'),
                        last=review)

    def done(self):
        F.write(self.plan / 'tasks.tsv', '# id deps difficulty files dwarf qa title\n' + ''.join(self.rows))
        F._settle(self.plan)
        return self.plan


class ModelsTests(unittest.TestCase):
    def test_a_moved_alias_names_its_old_model_by_the_versioned_alias(self):
        # terra moved to gpt-6.1-terra; a run recorded on gpt-5.6-terra is terra-5.6 on the leaderboard.
        self.assertEqual(models._named(dict(alias='terra', model='gpt-5.6-terra', harness='codex')), 'terra-5.6')
        self.assertEqual(models._named(dict(alias='terra', model='gpt-6.1-terra', harness='codex')), 'terra')
        self.assertEqual(models._named(dict(alias='sol', model='gpt-6.1-sol', harness='codex')), 'sol-6.1')
        self.assertEqual(models._named(dict(alias='astra', model='gpt-6-astra', harness='codex')), 'astra-6')
        self.assertEqual(models._named(dict(alias='opus', model='claude-opus-5-5', harness='claude')), 'opus-5.5')
        self.assertEqual(models._named(dict(alias='sonnet', model='claude-sonnet-5-6', harness='claude')), 'sonnet')
        self.assertEqual(models._named(dict(alias='opus', model='opus', harness='claude')), 'opus')
        self.assertIsNone(models._named(None))

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        env = patch.dict(os.environ, {'XDG_STATE_HOME': str(self.base / 'state'),
                                      'XDG_CONFIG_HOME': str(self.base / 'config')})
        env.start()
        self.addCleanup(env.stop)
        models._RUNS.clear()
        self.addCleanup(models._RUNS.clear)

    def facts(self, *runs):
        return reader.Catalog(plans=runs, registry=False).models()

    def tasks(self, data):
        return {row['task']: row for row in data['tasks']}

    def outcomes(self, row):
        return [(item['n'], item['outcome'], item['reason']) for item in row['attempts']]

    def test_outcomes(self):
        b = Builder(self.base)
        # Refunded rows (an infra class, or INFRA) are dropped, also when they are a number's last.
        b.task('refund', status='PASS', rows=[('1', 'FAIL', 'quota', 'luna'), ('1', 'INFRA', '-', 'luna'),
                                              ('1', 'PASS', '', 'luna'), ('2', 'FAIL', 'quota', 'luna'),
                                              ('3', 'INFRA', '-', 'luna')],
               attempts=[dict(n=1, review=PASS)])
        b.task('resume', status='PASS', rows=[('1', 'TIMEOUT', '', 'luna'), ('1', 'PASS', '', 'luna')],
               attempts=[dict(n=1, review=PASS)])
        b.task('exit7', status='TIMEOUT', rows=[('1', 'TIMEOUT', '', 'luna')], attempts=[dict(n=1, dwarf_exit=7)])
        b.task('marker', status='TIMEOUT', rows=[('1', 'TIMEOUT', '', 'luna')],
               attempts=[dict(n=1, dwarf_exit=1, timed_out=True)])
        b.task('crash', status='TIMEOUT', rows=[('1', 'TIMEOUT', '', 'luna'), ('2', 'ERROR', '', 'luna')],
               attempts=[dict(n=1, dwarf_exit=1), dict(n=2)])
        b.task('forge', status='TIMEOUT', rows=[('1', 'TIMEOUT', '', 'luna')], attempts=[dict(n=1, dwarf=False)])
        b.task('reviewer', status='ERROR', rows=[('1', 'TIMEOUT', '', 'luna'), ('2', 'ERROR', '', 'luna')],
               attempts=[dict(n=1, review='no verdict\n'), dict(n=2, review='no verdict\n')])
        b.task('other', status='NOCHANGES', rows=[('1', 'NOCHANGES', '', 'luna'), ('2', 'MERGED', '', 'luna')])
        rows = self.tasks(self.facts(b.done()))
        self.assertEqual(self.outcomes(rows['refund']), [(1, 'pass', None)])
        # A QA-only resume reuses the number: its last row holds the status.
        self.assertEqual(self.outcomes(rows['resume']), [(1, 'pass', None)])
        self.assertEqual(self.outcomes(rows['exit7']), [(1, 'fail', None)])
        self.assertEqual(self.outcomes(rows['marker']), [(1, 'fail', None)])
        self.assertTrue(rows['marker']['attempts'][0]['timed_out'])
        self.assertEqual(self.outcomes(rows['crash']), [(1, 'censored', 'dwarf_timeout'), (2, 'censored', 'forge_error')])
        self.assertEqual(self.outcomes(rows['forge']), [(1, 'censored', 'forge_timeout')])
        self.assertEqual(self.outcomes(rows['reviewer']), [(1, 'censored', 'reviewer_timeout'),
                                                           (2, 'censored', 'reviewer_error')])
        self.assertEqual(self.outcomes(rows['other']), [(1, 'censored', 'nochanges'), (2, 'pass', None)])

    def test_aliases_gate_and_acceptance(self):
        b = Builder(self.base)
        b.task('gate', status='PASS', rows=[('1', 'PASS', '', 'luna')], attempts=[dict(n=1, review=FAIL)])
        tdir = b.task('human', status='PASS', rows=[('1', 'FAIL', '', 'luna')], attempts=[dict(n=1, review=FAIL)])
        F.write(tdir / 'accepted.by', 'task=human\nstatus=PASS\nby=human\n')
        b.task('logged', dwarf='luna', rows=[('1', 'FAIL', '', 'sol:high'), ('2', 'FAIL')],
               attempts=[dict(n=1, dwarf=False), dict(n=2, dwarf=False)])
        b.task('planned', dwarf='luna:low', rows=[('1', 'FAIL'), ('2', 'FAIL', '')])
        rows = self.tasks(self.facts(b.done()))
        gate = rows['gate']['attempts'][0]
        self.assertEqual((gate['outcome'], gate['gate'], gate['alias'], gate['spec'], gate['source']),
                         ('pass', True, 'luna', 'luna', 'execution'))
        self.assertEqual((gate['model_s'], gate['duration_s'], gate['tokens']),
                         (387.0, 390.0, {'input': 100, 'cached': 10, 'output': 5}))
        self.assertEqual((rows['gate']['accepted'], rows['human']['accepted']), (False, True))
        self.assertEqual(rows['human']['attempts'][0]['gate'], False)
        self.assertFalse(gate['gate_fail'])
        self.assertEqual([(item['alias'], item['spec'], item['source']) for item in rows['logged']['attempts']],
                         [('sol', 'sol:high', 'attempts.tsv'), (None, None, None)])
        self.assertEqual([(item['alias'], item['spec'], item['source']) for item in rows['planned']['attempts']],
                         [('luna', 'luna:low', 'plan'), (None, None, None)])
        self.assertEqual(rows['planned']['attempts'][0]['tokens'], None)

    def test_a_scripted_task_has_no_implementer_attempts(self):
        b = Builder(self.base)
        b.task('gen', dwarf='script', status='PASS', rows=[('1', 'PASS', '', 'script')],
               attempts=[dict(n=1, dwarf=False, review=PASS)])
        b.task('model', status='PASS', rows=[('1', 'PASS', '', 'luna')], attempts=[dict(n=1, review=PASS)])
        rows = self.tasks(self.facts(b.done()))
        self.assertEqual(rows['gen']['attempts'], [])
        self.assertEqual([item['alias'] for item in rows['model']['attempts']], ['luna'])

    def test_fixture_plan_reviews_and_solo(self):
        plan, solo = F.make_plan(self.base), F.make_solo(self.base)
        # A side summary of the same task, with its own verdict and tokens. It is not an attempt.
        F.execution(plan / 'side' / 'summary' / 'reader' / '1', 'side-' + F.uid(90), 50.0, 80.0,
                    spec=('sol', 'low', 'codex'), tokens=(99999, 88888, 77777),
                    last='- [P0][CONFIRMED] ui/reader.py:1 — side\n\nFORGE_VERDICT: PASS\n',
                    diff='diff --git a/ui/reader.py b/ui/reader.py\n+side\n')
        sdir = plan / 'shadow/reader/1-0'
        F.write(sdir / 'shadow.json', dict(task='reader', attempt='1', primary='opus', spec='sol:xhigh'))
        F.write(sdir / 'shadow.status', 'error\n')  # only shadows that finished count
        data = self.facts(plan, solo)
        self.assertEqual((data['runs'], data['truncated'], data['warnings']), (2, False, []))
        rows = self.tasks(data)
        reader_row = rows['reader']
        self.assertEqual({key: reader_row[key] for key in reader_row if key != 'attempts'}, dict(
            run=reader.run_key(plan), task='reader', kind='plan', repo='/example/fixture-repo',
            repo_root='/example/fixture-repo', difficulty='high', created=reader_row['created'], explored=True,
            propensity=0.125, final_status='MERGED', accepted=True,
            escalations=[{'n': 1, 'from': 'luna', 'to': 'sol:xhigh'}]))
        self.assertEqual([(item['n'], item['alias'], item['outcome']) for item in reader_row['attempts']],
                         [(1, 'luna', 'fail'), (2, 'sol', 'pass')])
        self.assertEqual([item['tokens'] for item in reader_row['attempts']],
                         [{'input': 120000, 'cached': 90000, 'output': 8000},
                          {'input': 150000, 'cached': 100000, 'output': 9000}])
        self.assertEqual((rows['graph']['attempts'], rows['server']['attempts']), ([], []))
        self.assertEqual(rows['solo']['kind'], 'solo')
        self.assertEqual([(item['alias'], item['source'], item['outcome']) for item in rows['solo']['attempts']],
                         [('sol', 'execution', 'pass')])
        reviews = [(row['task'], row['n'], row['kind'], row['alias'], row['verdict'], row['agreement'],
                    row['primary_alias']) for row in data['reviews']]
        self.assertEqual(reviews, [
            ('reader', 1, 'primary', 'opus', 'FAIL', None, None), ('reader', 2, 'primary', 'opus', 'PASS', None, None),
            ('page', 1, 'primary', 'opus', 'PASS', None, None), ('page', 1, 'shadow', 'sol', 'FAIL', 'disagree', 'opus'),
            ('docs', 1, 'primary', 'opus', 'FAIL', None, None), (None, None, 'final', 'opus', 'FAIL', None, None),
            (None, None, 'final', 'opus', 'FAIL', None, None), ('solo', 1, 'primary', 'opus', 'PASS', None, None)])
        final = [row for row in data['reviews'] if row['kind'] == 'final'][0]
        self.assertEqual((final['duration_s'], final['findings']['P1']), (390.0, 1))
        self.assertEqual({row['repo_root'] for row in data['reviews']}, {'/example/fixture-repo', '/example/solo-repo'})
        json.dumps(data, allow_nan=False)

    def test_a_group_review_is_not_a_task_review(self):
        class Item(dict):
            def __init__(self, rel='', dataset=None, **kwargs):
                super().__init__(**kwargs)
                self.rel = rel
                self.dataset = dataset

        def review(verdict, **extra):
            return dict(role='qa', shadow=False, state='done', attempt=1, verdict=verdict, findings={},
                        duration_s=1.0, tokens=None, model={'alias': 'opus', 'spec': 'opus'}, **extra)

        primary = review('PASS')
        by_scope = review('FAIL', scope='group')
        by_dataset = Item(rel='tasks/t1/attempts/qa-1', dataset={'scope': 'group'}, **review('FAIL'))
        by_path = Item(rel='groups/g1/attempts/qa-1', dataset={}, **review('FAIL'))
        # A task whose id is groups lives under tasks/, so the directory name alone is not enough.
        named = Item(rel='tasks/groups/attempts/qa-1', dataset={}, **review('PASS'))
        self.assertTrue(models._primary_qa(primary))
        self.assertTrue(models._primary_qa(named))
        for item in (by_scope, by_dataset, by_path):
            self.assertFalse(models._primary_qa(item), item.get('scope') or getattr(item, 'rel', None))
        rows = models._reviews('run', 't1', [by_scope, by_dataset, by_path, named], [])
        self.assertEqual([(row['task'], row['kind'], row['verdict']) for row in rows],
                         [('t1', 'primary', 'PASS')])

    def test_cache_and_its_invalidation(self):
        plan, solo = F.make_plan(self.base), F.make_solo(self.base)
        calls = []
        original = models._facts

        def counted(path, *args):
            calls.append(Path(path).name)
            return original(path, *args)
        with patch('forge_ui.models._facts', counted):
            first = self.facts(plan, solo)
            self.assertEqual(sorted(calls), ['plan-rich', 'solo-rich'])
            again = self.facts(plan, solo)
            self.assertEqual(len(calls), 2)
            self.assertEqual({key: again[key] for key in again if key != 'generated'},
                             {key: first[key] for key in first if key != 'generated'})
            # A run that changed is read again; the other is not.
            F.write(plan / 'tasks/docs/status', 'PASS\n', F.T0 + 7000)
            self.assertEqual(self.tasks(self.facts(plan, solo))['docs']['final_status'], 'PASS')
            self.assertEqual(calls[2:], ['plan-rich'])
            # A running run (graph is RUNNING) is read again once its facts are 120 s old.
            now = models.time.time()
            with patch('forge_ui.models.time.time', return_value=now + 121):
                self.facts(plan, solo)
            self.assertEqual(calls[3:], ['plan-rich'])
        # Newest run first, until the next one does not fit.
        with patch('forge_ui.models._MAX_ROWS', 5):
            data = self.facts(plan, solo)
        self.assertEqual((data['truncated'], data['runs'], len(data['tasks'])), (True, 1, 5))

    def test_the_first_look_gives_way_to_other_pages_and_not_to_who_waits_for_it(self):
        plans = []
        for name in ('one', 'two', 'three'):
            b = Builder(self.base / name)
            b.task('a', status='PASS', rows=[('1', 'PASS', '', 'luna')], attempts=[dict(n=1, review=PASS)])
            plans.append(b.done())
        server = make_server(reader.Catalog(plans=plans, registry=False), quiet=True)
        self.addCleanup(server.server_close)
        waited = []

        def ask(others, known=False):
            """Whether the first look waits, while this many requests are in hand beside the one for the facts."""
            waited.clear()
            if not known:
                models._RUNS.clear()
            server.busy = 1 + others
            self.assertEqual(server.catalog.models()['runs'], 3)
            return bool(waited)

        with patch.object(time, 'sleep', waited.append):
            self.assertFalse(ask(0))
            self.assertTrue(ask(1))
            self.assertFalse(ask(1, known=True))          # what is known holds up nobody
            # another page that waits for the same facts is nobody to give way to
            with models._ASKED:
                models._WAITING[0] += 1
            self.addCleanup(models._WAITING.__setitem__, 0, 0)
            self.assertFalse(ask(1))
            self.assertTrue(ask(2))

    def test_a_root_that_appears_later_reaches_cached_rows(self):
        main, wt = Path(os.path.realpath(self.base / 'main')), self.base / 'wt'
        main.mkdir()
        git(main, 'init', '-q', '-b', 'main')
        (main / 'f').write_text('x')
        git(main, 'add', 'f')
        git(main, 'commit', '-q', '-m', 'init')
        sha = git(main, 'rev-parse', 'HEAD')
        git(main, 'worktree', 'add', '-q', '-b', 'w', str(wt))
        plan = F.make_plan(self.base / 'runs')
        F.write(plan / 'repo', f'{wt}\n')
        F.write(plan / 'integration.base', f'{sha}\n')
        git(main, 'worktree', 'remove', '--force', str(wt))
        # Alone, the run is grouped under the path its repo names: no checkout of it is known.
        self.assertEqual({row['repo_root'] for row in self.facts(plan)['tasks']}, {str(wt)})
        # A run in the main checkout makes it a known root, so the removed worktree's run moves under it
        # at once, though its facts were cached above.
        solo = F.make_solo(self.base / 'runs')
        F.write(solo / 'repo', f'{main}\n')
        data = self.facts(plan, solo)
        self.assertEqual({row['repo_root'] for row in data['tasks'] + data['reviews']}, {str(main)})

    def test_endpoint(self):
        plan = F.make_plan(self.base)
        catalog = reader.Catalog(plans=[plan], registry=False)
        server = make_server(catalog, port=0, quiet=True)
        thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

        def request(path, method='GET', headers=None):
            conn = http.client.HTTPConnection('127.0.0.1', server.server_address[1], timeout=10)
            try:
                conn.request(method, path, headers=headers or {})
                response = conn.getresponse()
                return response.status, response.read()
            finally:
                conn.close()
        status, body = request('/api/models')
        data, expected = json.loads(body), catalog.models()
        self.assertEqual(status, 200)
        self.assertEqual({key: data[key] for key in data if key != 'generated'},
                         {key: expected[key] for key in expected if key != 'generated'})
        self.assertEqual(request('/api/models/x')[0], 404)

    def test_recommended_from_the_builtin_profiles(self):
        self.assertEqual(models.collect([])['recommended'], {
            'profile': 'balanced',
            'source': 'the benchmark loop, 2026-12-22; docs/bench-loop.md',
            'dwarf': {'low': 'haiku:xhigh', 'medium': 'sonnet:low', 'high': 'opus:low'},
        })

    def test_recommended_is_the_first_spec_of_each_pool(self):
        # A temp file through the same lookup: the first spec wins, and a tier with none is left out.
        path = self.base / 'profiles.json'
        path.write_text(json.dumps({'profiles': {'balanced': {
            'source': 'bench',
            'routing': {'dwarf': {'low': ['haiku:xhigh', 'haiku:high'], 'medium': ['sonnet:medium'], 'high': []}},
        }}}))
        with patch.object(models, '_builtin_profiles_path', return_value=path):
            self.assertEqual(models.collect([])['recommended'], {
                'profile': 'balanced', 'source': 'bench',
                'dwarf': {'low': 'haiku:xhigh', 'medium': 'sonnet:medium'},
            })

    def test_recommended_is_null_when_the_file_cannot_be_read(self):
        # The same lookup production uses, pointed at a temp path. No extra seam.
        missing = self.base / 'builtin_profiles.json'
        with patch.object(models, '_builtin_profiles_path', return_value=missing):
            self.assertIsNone(models.collect([])['recommended'])
        blocked = self.base / 'unreadable.json'
        blocked.mkdir()
        with patch.object(models, '_builtin_profiles_path', return_value=blocked):
            self.assertIsNone(models.collect([])['recommended'])
        junk = self.base / 'not.json'
        junk.write_text('{')
        with patch.object(models, '_builtin_profiles_path', return_value=junk):
            self.assertIsNone(models.collect([])['recommended'])


if __name__ == '__main__':
    unittest.main()
