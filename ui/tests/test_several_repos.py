"""A run that works in several repositories (scripts/forge_repos.py says how its folder looks): what the list, its page and the
lazy answers say of each one. `web` is the plan's first repository and `api` the other; both are real, and task `a` changed
a.txt in the api and `b` b.txt in the web."""
import http.client
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from forge_ui import export, landing, models, projects, reader, server, storage, worktrees
import run_fixture as F

ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1', GIT_AUTHOR_NAME='Ada', GIT_AUTHOR_EMAIL='ada@example.com',
           GIT_COMMITTER_NAME='Ada', GIT_COMMITTER_EMAIL='ada@example.com')
PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 16
REVIEW = 'final-review-1760602000-4242'
TRY = 'integrate-1760603000-4343'


class Several(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(os.path.realpath(temp.name))
        for known in (landing._SEEN.items, landing._LOOKED, landing._HEADS):
            known.clear()
        self.repos, self.began, self.ended = {}, {}, {}
        for name, task in (('web', 'b'), ('api', 'a')):
            repo = self.repos[name] = self.base / 'shop' / name
            repo.mkdir(parents=True)
            self.git(name, 'init', '-q', '-b', 'main')
            self.git(name, 'config', 'core.autocrlf', 'false')
            self.began[name] = self.commit(name, 'base.txt', name + '\n')
            self.git(name, 'checkout', '-q', '-b', 'forge/r1-integration')
            self.ended[name] = self.commit(name, task + '.txt', 'new\n')
            self.git(name, 'checkout', '-q', 'main')
        self.plan = self.base / 'plan'
        self.write({'run_id': 'r1', 'repo': self.repos['web'], 'goal.txt': 'Both sides',
                    'repos.tsv': f"web\t{self.repos['web']}\napi\t{self.repos['api']}",
                    'integration.base': self.began['web'], 'accepted.integration': self.ended['web'],
                    'repo.identity': {'root': str(self.repos['web']), 'worktree': None, 'branch': 'main'},
                    'repos/api/repo.identity': {'root': str(self.repos['api']), 'worktree': None, 'branch': 'main'},
                    'repos/api/repo': self.repos['api'], 'repos/api/run_id': 'r1',
                    'repos/api/integration.base': self.began['api'], 'repos/api/accepted.integration': self.ended['api'],
                    'tasks.tsv': 'a\t-\tlow\ta.txt\tluna\topus\tThe api\nb\ta\tlow\tb.txt\tluna\topus\tThe web'})
        for task, name in (('a', 'api'), ('b', 'web')):
            self.write({f'tasks/{task}/repo.name': name, f'tasks/{task}/status': 'MERGED', f'tasks/{task}/merged': '',
                        f'tasks/{task}/changes.diff': self.git(name, 'diff', self.began[name], self.ended[name])})
            os.utime(self.plan / 'tasks' / task / 'merged', (F.T0 + 100, F.T0 + 100))
        self.catalog = reader.Catalog(plans=[self.plan], registry=False)
        self.key = reader.run_key(self.plan)
        settle = patch.object(reader, '_SETTLE_S', -1)      # the list keeps what it read, however young the files are
        settle.start()
        self.addCleanup(settle.stop)

    def git(self, name, *args):
        return subprocess.run(['git', '-C', str(self.repos[name]), *args], check=True, capture_output=True, text=True, env=ENV).stdout.strip()

    def commit(self, name, file, text):
        (self.repos[name] / file).write_bytes(text.encode('utf-8'))
        self.git(name, 'add', '-A')
        self.git(name, 'commit', '-qm', file)
        return self.git(name, 'rev-parse', 'HEAD')

    def write(self, files, plan=None):
        for name, value in files.items():
            F.write((plan or self.plan) / name, value if isinstance(value, (dict, list)) else f'{value}\n')

    def merge(self, *names):
        for name in names:
            self.git(name, 'merge', '-q', '--no-ff', '-m', 'By hand', self.ended[name])

    def summary(self):
        return next(run for run in self.catalog.runs() if run['key'] == self.key)

    def detail(self):
        return self.catalog.get(self.key)

    def get(self, path):
        return server.api_get(self.catalog, f'/api/runs/{self.key}/{path}')

    def landed(self):
        """(of the run, {name: of each repository}), which the list and the page say alike."""
        found = []
        for run in (self.summary(), self.detail()):
            found.append((run.get('landed'), {repo['name']: repo.get('landed') for repo in run['repos']}))
        self.assertEqual(*found)
        return found[0]


class SummaryTests(Several):
    def test_it_names_each_repository_and_whose_each_task_is(self):
        run = self.summary()
        self.assertEqual([(repo['name'], repo['path'], repo['root'], repo['worktree'], repo['branch'], repo['changed']) for repo in run['repos']],
                         [(name, str(self.repos[name]), str(self.repos[name]), None, 'main', True) for name in ('web', 'api')])
        self.assertEqual((run['repo'], run['repo_root'], run['repo_branch']), (str(self.repos['web']), str(self.repos['web']), 'main'))
        self.assertEqual({task['id']: task['repo'] for task in run['task_statuses']}, {'a': 'api', 'b': 'web'})
        self.assertEqual({task['id']: task['repo'] for task in self.detail()['tasks']}, {'a': 'api', 'b': 'web'})

    def test_an_ordinary_run_says_nothing_of_it(self):
        plan = F.make_plan(self.base)
        catalog = reader.Catalog(plans=[plan], registry=False)
        run = catalog.get(reader.run_key(plan))
        self.assertNotIn('repos', run)
        self.assertFalse([task for task in run['tasks'] + run['task_statuses'] if 'repo' in task])
        self.assertFalse([one for one in run['final_reviews'] + run['integration']['integrations'] if 'repos' in one])
        self.assertNotIn('repos', catalog.landing(run['key']))

    def test_a_table_of_one_is_an_ordinary_run(self):
        self.write({'repos.tsv': f"web\t{self.repos['web']}"})
        self.assertNotIn('repos', self.summary())

    def test_it_has_landed_once_each_of_them_has_its_part(self):
        main = {'branch': 'main', 'at': None}
        self.assertEqual(self.landed(), (None, {'web': None, 'api': None}))
        self.merge('web')
        self.assertEqual(self.landed(), (None, {'web': main, 'api': None}))
        self.merge('api')
        self.assertEqual(self.landed(), (main, {'web': main, 'api': main}))

    def test_one_that_the_run_left_as_it_was_is_not_waited_for(self):
        self.write({'repos/api/accepted.integration': self.began['api']})
        self.merge('web')
        whole, each = self.landed()
        self.assertEqual((whole, each['api']), ({'branch': 'main', 'at': None}, None))
        self.assertEqual([repo['changed'] for repo in self.summary()['repos']], [True, False])

    def test_what_forge_wrote_down_as_it_took_it_in(self):
        for at, name in ((1760600100, 'web'), (1760600200, 'api')):
            self.write({f'repos/{name}/integrated': f'state=merged\nbranch=main\ntarget={self.ended[name]}\nat={at}'})
        self.assertEqual(self.landed(), ({'branch': 'main', 'at': 1760600200.0}, {'web': {'branch': 'main', 'at': 1760600100.0},
                                                                                 'api': {'branch': 'main', 'at': 1760600200.0}}))

    def try_it(self, **states):
        first = next(iter(states))
        stopped = next((name for name, state in states.items() if state not in ('trying', 'held')), first)
        self.write({f'{TRY}/integrate.result': f'state={states[stopped]}\nbranch=main\ntarget={self.ended[stopped]}\nat=1760603100\n'
                                               f"repos={' '.join(states)}\nrepo={stopped}"})
        for name, state in states.items():
            self.write({f'{TRY}/repos/{name}/integrate.result': f'state={state}\nbranch=main\ntarget={self.ended[name]}\nat=1760603100'})

    def test_a_try_that_one_of_them_stood_in_the_way_of(self):
        self.try_it(web='held', api='conflict')
        self.write({f'{TRY}/repos/api/conflict.files': 'a.txt'})
        run = self.detail()
        self.assertEqual(run['not_taken'], {'branch': 'main', 'state': 'conflict', 'at': 1760603100.0, 'repo': 'api',
                                            'branches': {'web': 'main', 'api': 'main'}})
        last = run['integration']['integrations'][0]
        self.assertEqual((last['state'], last['repo'], last['conflicts']), ('conflict', 'api', ['api/a.txt']))
        self.assertEqual([(repo['name'], repo['state'], repo['conflicts']) for repo in last['repos']],
                         [('web', 'held', []), ('api', 'conflict', ['a.txt'])])
        # What git said comes from the one that refused.
        self.try_it(web='held', api='refused')
        self.write({f'{TRY}/repos/api/merge.log': 'error: cannot lock ref'})
        self.assertIn('cannot lock ref', self.detail()['integration']['integrations'][0]['said'])
        # Each was brought there by hand since, one of them in a single commit: the try is over.
        self.merge('web')
        self.assertIn('not_taken', self.detail())
        self.commit('api', 'a.txt', 'new\n')
        self.assertNotIn('not_taken', self.detail())
        self.assertEqual(self.landed()[0], {'branch': 'main', 'at': None})

    def test_a_try_is_no_word_on_a_run_that_did_more_since(self):
        self.try_it(web='held', api='conflict')
        self.write({'repos/api/accepted.integration': self.git('api', 'commit-tree', self.ended['api'] + '^{tree}', '-p', self.ended['api'], '-m', 'More')})
        self.assertNotIn('not_taken', self.summary())

    def test_the_run_before_it_has_landed_with_it(self):
        """The next run works in the web alone: what this one did in the api waits for a merge of its own."""
        after = self.base / 'next'
        self.git('web', 'checkout', '-q', '-b', 'forge/r2-integration', self.ended['web'])
        ended = self.commit('web', 'c.txt', 'more\n')
        self.git('web', 'checkout', '-q', 'main')
        self.write({'run_id': 'r2', 'repo': self.repos['web'], 'after': self.plan, 'integration.base': self.ended['web'],
                    'accepted.integration': ended, 'tasks.tsv': 'c\t-\tlow\tc.txt\tluna\topus\tMore',
                    'tasks/c/status': 'MERGED', 'tasks/c/merged': '',
                    'integrated': f'state=merged\nbranch=main\ntarget={ended}\nat=1760600300'}, after)
        self.catalog = reader.Catalog(plans=[self.plan, after], registry=False)
        took = {'branch': 'main', 'at': 1760600300.0}
        self.assertEqual(self.landed(), (None, {'web': took, 'api': None}))
        self.merge('api')
        self.assertEqual(self.landed(), ({'branch': 'main', 'at': None}, {'web': took, 'api': {'branch': 'main', 'at': None}}))


class ReviewTests(Several):
    def setUp(self):
        super().setUp()
        self.write({f'{REVIEW}/verdict': 'PASS', f'{REVIEW}/review.meta': '\n'.join([
            'base=' + 'd' * 40, 'tip=' + 'e' * 40, 'source=/x', 'spec=opus', 'threshold=P2', 'integration=' + self.ended['web'],
            *(f'repo.{name}={self.began[name]} {self.ended[name]}' for name in ('web', 'api')),
            *(f'integration.{name}={self.ended[name]}' for name in ('web', 'api'))]),
            f'{REVIEW}/qa.last': '- [P1][CONFIRMED] api/a.txt:1 — both sides must agree on this.\n\nFORGE_VERDICT: PASS'})
        F.link_folder(REVIEW, str(self.plan / 'final-review'))

    def test_it_is_of_all_of_them_until_one_goes_on(self):
        self.assertIs(self.summary()['final_review_outdated'], False)
        review = self.detail()['final_reviews'][0]
        self.assertEqual((review['outdated'], review['merged_since']), (False, []))
        self.assertEqual(review['repos'][1], {'name': 'api', 'base': self.began['api'], 'tip': self.ended['api'], 'integration': self.ended['api']})
        # The first repository, which the run's own files are of, is as it was.
        self.write({'repos/api/accepted.integration': self.began['web'], 'tasks/a/merged': ''})
        self.assertIs(self.summary()['final_review_outdated'], True)
        review = self.detail()['final_reviews'][0]
        self.assertEqual((review['outdated'], review['merged_since']), (True, ['a']))
        self.assertIs(self.get('final-reviews/' + REVIEW)['outdated'], True)
        self.assertIs(self.get('findings')['final_reviews'][0]['outdated'], True)

    def test_its_findings_stand_in_the_diff_of_them_all(self):
        diff = self.get('diff')
        self.assertEqual([(file['new'], file['repo']) for file in diff['files']], [('web/b.txt', 'web'), ('api/a.txt', 'api')])
        self.assertEqual([(finding['location'], finding['pin']['file']) for finding in diff['findings']], [('api/a.txt:1', 1)])
        # A task's own diff has the paths of its repository, as its reviews do.
        self.assertEqual([file['new'] for file in self.get('tasks/a/diff')['files']], ['a.txt'])

    def test_what_it_saw_of_each(self):
        shot = {'file': 'shot.png', 'route': '/', 'width': 1280, 'title': 'Start page'}
        for name, more in (('web', {}), ('api', {'notes': ['The page is empty.']})):
            folder = self.plan / REVIEW / 'repos' / name / 'screens'
            self.write({'index.json': {'status': 'ok', 'started': F.T0 + 10, 'ended': F.T0 + 20, 'after': {'status': 'ok', 'images': [dict(shot, **more)]},
                                       'before': {'status': 'ok', 'images': [shot]}}}, folder)
            for side in ('after', 'before'):
                (folder / side).mkdir()
                (folder / side / 'shot.png').write_bytes(PNG + name.encode())
        screens = self.detail()['final_reviews'][0]['screens']
        self.assertEqual((screens['images'], screens['at'], screens['notes']), (2, F.T0 + 20, ['api: The page is empty.']))
        seen = self.get('final-reviews/' + REVIEW)['review_screens']
        self.assertEqual([(image['file'], image['repo']) for image in seen['after']['images']], [('web/shot.png', 'web'), ('api/shot.png', 'api')])
        self.assertEqual((seen['status'], len(seen['before']['images'])), ('ok', 2))
        serving = server.make_server(self.catalog, port=0, quiet=True)
        thread = threading.Thread(target=serving.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True)
        thread.start()
        self.addCleanup(lambda: (serving.shutdown(), serving.server_close(), thread.join()))
        for name, expected in (('api/shot.png', b'api'), ('web%2Fshot.png', b'web'), ('shot.png', None), ('none/shot.png', None),
                               ('..%2Fshot.png', None), ('api/before/shot.png', None)):
            with self.subTest(name):
                conn = http.client.HTTPConnection('127.0.0.1', serving.server_address[1], timeout=10)
                conn.request('GET', f'/api/runs/{self.key}/final-reviews/{REVIEW}/qa-screens/after/{name}')
                answer = conn.getresponse()
                self.assertEqual((answer.status, answer.read()) if expected else answer.status, (200, PNG + expected) if expected else 404)
                conn.close()


class ChecksTests(Several):
    def checked(self, folder='', **status):
        """What forge wrote of the checks in each repository, and of them all."""
        for at, (name, word) in enumerate(status.items()):
            self.write({f'{folder}repos/{name}/verification.{kind}': value for kind, value in
                        dict(status=word, command=f'test {name}', log=f'{name} says {word}', commit=self.ended[name],
                             **{'runs.tsv': f'1\tinitial\t{int(word != "PASS")}\t0\t2\tverification.run-1.log'}).items()})
            F.execution(self.plan / folder / 'repos' / name, 'verification-' + F.uid(70 + at), 300.0 + 10 * at, 305.0 + 10 * at)
        worst = 'FAIL' if 'FAIL' in status.values() else 'PASS'
        self.write({f'{folder}verification.{kind}': value for kind, value in dict(
            status=worst, command='\n'.join(f'{name}: test {name}' for name in status), log='\n'.join(f'== {name}: {word} ==' for name, word in status.items())).items()})

    def test_each_has_its_own_and_the_run_has_them_all(self):
        self.checked(web='PASS', api='FAIL')
        run = self.detail()
        self.assertEqual((run['verification_status'], run['verification']['status'], run['verification']['command']),
                         ('FAIL', 'FAIL', 'web: test web\napi: test api'))
        self.assertEqual([(one['repo'], one['exit']) for one in run['verification']['runs']], [('web', 0), ('api', 1)])
        self.assertEqual([(repo['name'], repo['verification']['status'], repo['verification']['command']) for repo in run['repos']],
                         [('web', 'PASS', 'test web'), ('api', 'FAIL', 'test api')])
        self.assertEqual([repo['accepted'] for repo in run['repos']], [self.ended['web'], self.ended['api']])
        listed = run['timeline']['verifications']
        self.assertEqual([item['repo'] for item in listed], ['web', 'api'])
        opened = self.get('executions/' + listed[1]['id'])
        self.assertEqual((opened['owner'], opened['repo'], opened['state']), ({'kind': 'run', 'id': None}, 'api', 'done'))

    def test_the_log_of_each(self):
        self.checked(web='PASS', api='FAIL')
        self.checked(TRY + '/', web='PASS', api='PASS')
        for path, expected in (('verification/log', '== web: PASS ==\n== api: FAIL ==\n'), ('repos/api/verification/log', 'api says FAIL\n'),
                               (f'integrations/{TRY}/repos/api/verification/log', 'api says PASS\n')):
            with self.subTest(path):
                self.assertEqual(self.get(path)['tail'].replace('\r\n', '\n'), expected)
        self.assertEqual(self.get('repos/api/verification/log/lines/1')['lines'], ['api says FAIL'])
        for path in ('repos/none/verification/log', 'repos/web/verification/retry/log'):
            self.assertIsNone(self.get(path))

    def test_the_checks_of_a_try_in_each(self):
        self.checked(TRY + '/', web='PASS', api='FAIL')
        self.write({f'{TRY}/integrate.result': f"state=checks\nbranch=main\ntarget={self.ended['api']}\nat=1760603100\nrepos=web api\nrepo=api"})
        last = self.detail()['integration']['integrations'][0]
        self.assertEqual((last['verification_status'], last['checks']['status'], last['repo']), ('FAIL', 'FAIL', 'api'))
        self.assertEqual([(repo['name'], repo['verification_status'], repo['checks']['status']) for repo in last['repos']],
                         [('web', 'PASS', 'PASS'), ('api', 'FAIL', 'FAIL')])
        self.assertEqual(last['ended'], F.T0 + 315)

    def test_while_they_run(self):
        """The web's have passed and the api's are on their way: nothing is said of them together before they end."""
        self.checked(web='PASS')
        for path in self.plan.glob('verification.*'):
            path.unlink()
        self.write({'schedule.holder': {'pid': os.getpid(), 'command': 'verify', 'at': F.T0 + 299}})
        with patch.object(reader, '_process', lambda _reader, name: {'command': 'verify', 'at': F.T0 + 299} if name == 'schedule.holder' else None):
            between = self.detail()['verification']
            self.assertEqual((between['status'], between['state'], between['live']), ('RUNNING', 'running', None))
            F.execution(self.plan / 'repos/api', 'verification-' + F.uid(90), 310.0, phase='verification')
            self.write({'repos/api/verification.log': 'test 3 of 10'})
            run = self.detail()
            self.assertEqual((run['verification']['status'], run['verification']['live']['repo'], run['verification']['live']['last_line']),
                             ('RUNNING', 'api', 'test 3 of 10'))
            self.assertEqual([repo['verification']['status'] for repo in run['repos']], ['PASS', 'RUNNING'])
        # Nothing works on the plan any more, and nobody wrote how they ended.
        with patch.object(reader, '_process', lambda _reader, _name: None):
            self.assertEqual(self.detail()['verification']['status'], 'INTERRUPTED')


class LandingTests(Several):
    def test_what_an_integrate_takes_into_which_branch(self):
        self.git('api', 'checkout', '-q', '-b', 'develop')
        found = self.get('landing')
        self.assertEqual([(repo['name'], repo['branch'], repo['has'], repo['change']) for repo in found['repos']],
                         [('web', 'main', False, {'files': 1, 'added': 1, 'removed': 0}), ('api', 'develop', False, {'files': 1, 'added': 1, 'removed': 0})])
        self.assertEqual((found['branch'], found['has'], found['gone'], found['change']), ('main', False, False, {'files': 2, 'added': 2, 'removed': 0}))
        (self.repos['api'] / 'base.txt').write_text('mine\n')
        self.assertEqual(self.get('landing')['dirty'], {'paths': ['api/base.txt'], 'total': 1})
        self.git('api', 'checkout', '-q', '--', 'base.txt')
        self.merge('web')
        found = self.get('landing')
        self.assertEqual(([repo['has'] for repo in found['repos']], found['has'], found['branch']), ([True, False], False, 'develop'))
        self.git('api', 'checkout', '-q', '--detach')
        self.assertIsNone(self.get('landing')['branch'])
        self.merge('api')
        self.assertIs(self.get('landing')['has'], True)
        shutil.rmtree(self.repos['api'], onerror=lambda remove, path, _: (os.chmod(path, 0o700), remove(path)))
        self.assertEqual((self.get('landing')['gone'], self.get('landing')['has']), (True, None))

    def test_one_that_the_run_did_not_change(self):
        """It is left out, unless a run before this one left work there."""
        self.write({'repos/api/integration.base': self.began['api'], 'repos/api/accepted.integration': self.began['api']})
        self.assertEqual([repo['name'] for repo in self.get('landing')['repos']], ['web'])
        self.assertEqual([file['new'] for file in self.get('diff')['files']], ['web/b.txt'])
        self.write({'after': self.base / 'before', 'repos/api/integration.base': self.ended['api'], 'repos/api/accepted.integration': self.ended['api']})
        self.assertEqual([(repo['name'], repo.get('before')) for repo in self.get('landing')['repos']], [('web', None), ('api', True)])
        self.merge('api')
        self.assertEqual([repo['name'] for repo in self.get('landing')['repos']], ['web'])


class RecordTests(Several):
    def test_the_files_of_a_task_are_those_of_its_repository(self):
        # Both name base.txt: another file in each.
        self.write({'tasks.tsv': 'a\t-\tlow\ta.txt,base.txt\tluna\topus\tThe api\nb\ta\tlow\t.\tluna\topus\tThe web',
                    'tasks/b/drift.txt': 'base.txt', 'tasks/a/conflict.files': 'base.txt'})
        found = self.get('files')
        self.assertEqual({file['path']: (file['planned_by'], file['touched_by'], file['drift_by'], file['conflict_by']) for file in found['files']},
                         {'api/a.txt': (['a'], ['a'], [], []), 'api/base.txt': (['a'], [], [], ['a']),
                          'web/b.txt': (['b'], ['b'], [], []), 'web/base.txt': (['b'], [], ['b'], [])})
        self.assertEqual([(task['id'], task['repo'], task['planned'], task['planned_all']) for task in found['tasks']],
                         [('a', 'api', ['api/a.txt', 'api/base.txt'], False), ('b', 'web', ['web'], True)])
        self.assertEqual(([one['path'] for one in found['planned_dirs']], found['overlaps']), (['web/'], []))

    def test_whose_the_findings_of_a_task_are(self):
        F.execution(self.plan / 'tasks/a', 'qa-' + F.uid(12), 10.0, 20.0, spec=('opus', None, 'claude'),
                    last='- [P2][CONFIRMED] a.txt:1 — wrong.\n\nFORGE_VERDICT: FAIL\n')
        self.assertEqual([(task['id'], task['repo']) for task in self.get('findings')['tasks']], [('a', 'api')])

    def test_what_was_adopted_asked_for_and_swept_says_where(self):
        self.write({'adoptions.tsv': f"1760600000\t{self.began['api']}\t{self.ended['api']}\tPASS\t0\topus\tadopt-1-2\tby hand\tapi",
                    'tasks/b/outside.json': [{'path': 'api/a.txt', 'owner': 'a', 'owner_status': 'MERGED', 'repo': 'api'}],
                    'tasks/b/status': 'NEEDS_DECISION', 'tasks/b/needs_decision': 'plan',
                    'sweep/plan.json': {'at': 1, 'severity': 'P2', 'dropped': [{'task': 'a', 'file': 'a.txt', 'line': 3, 'text': 'x', 'repo': 'api', 'reason': 'gone'}]}})
        (self.plan / 'tasks/b/merged').unlink()
        run = self.detail()
        self.assertEqual([(row['reason'], row['repo']) for row in run['adoptions']], [('by hand', 'api')])
        self.assertEqual(reader._outside(reader._Read(self.plan), 'tasks/b')[0]['repo'], 'api')
        self.assertEqual([(row['location'], row['repo']) for row in run['sweep']['dropped']], [('a.txt:3', 'api')])

    def test_an_issue_is_one_of_the_tasks_own_repository(self):
        for name in ('web', 'api'):
            self.git(name, 'remote', 'add', 'origin', f'https://github.com/shop/{name}.git')
        self.write({'tasks/a/prompt.md': 'Fixes #7', 'tasks/b/prompt.md': 'Fixes #7'})
        urls = {task['id']: [link['url'] for link in task['header']['links']] for task in self.detail()['tasks']}
        self.assertEqual(urls, {'a': ['https://github.com/shop/api/issues/7'], 'b': ['https://github.com/shop/web/issues/7']})


class ProjectTests(Several):
    """The run is one of the web's and one of the api's, and each has what is its own."""

    def setUp(self):
        super().setUp()
        self.ids = {name: projects.project_id(str(repo)) for name, repo in self.repos.items()}
        self.screen = projects.Screen()

    def reviewed(self):
        """Findings of both tasks and of the run's review: two in the web, and in the api one that a task on the web saw too."""
        for at, (task, last) in enumerate((('a', 'a.txt:1 — No unit.'), ('b', 'b.txt:1 — Lower case.\n- [P3][CONFIRMED] ../api/base.txt:2 — No version.'))):
            F.execution(self.plan / 'tasks' / task, 'qa-' + F.uid(20 + at), 10.0, 20.0, spec=('opus', None, 'claude'),
                        last=f'- [P2][CONFIRMED] {last}\n\nFORGE_VERDICT: FAIL\n')
        self.write({f'{REVIEW}/verdict': 'FAIL', f'{REVIEW}/review.meta': 'spec=opus',
                    f'{REVIEW}/qa.last': '- [P1][CONFIRMED] api/a.txt:4 — They do not agree.\n  The web says 3.\n'
                                         '- [P2][CONFIRMED] web/b.txt:5 — Not told.\n\nFORGE_VERDICT: FAIL'})

    def findings(self, name, history=None, issues=None):
        found = self.screen.findings(self.catalog, self.ids[name], lambda: history, lambda path: issues, refresh=True)
        return {(row['task'], row['location'], row['status']) for row in found['rows']}, found

    def test_each_lists_it_as_a_run_of_its_own(self):
        self.write({'repos/api/no_memory': ''})
        self.assertEqual({project['root']: (project['runs'], project['last'] is not None) for project in self.screen.listing(self.catalog)['projects']},
                         {str(repo): (1, True) for repo in self.repos.values()})
        for name, forgets in (('web', 0), ('api', 1)):
            detail = self.screen.detail(self.catalog, self.ids[name])
            [run] = detail['runs']
            self.assertEqual((run['key'], run['in_repo'], run['repo'], run['repo_root'], run['repo_branch']),
                             (self.key, name, str(self.repos[name]), str(self.repos[name]), 'main'))
            self.assertEqual((detail['memory_off_runs'], [checkout['path'] for checkout in detail['checkouts']]), (forgets, [str(self.repos[name])]))

    def test_a_finding_is_one_of_the_project_that_its_file_is_in(self):
        self.reviewed()
        self.assertEqual(self.findings('web')[0], {('b', 'b.txt:1', 'open'), (None, 'b.txt:5', 'open')})
        api, found = self.findings('api')
        self.assertEqual(api, {('a', 'a.txt:1', 'open'), ('b', 'base.txt:2', 'open'), (None, 'a.txt:4', 'open')})
        [whole] = [row for row in found['rows'] if row['task'] is None]
        self.assertEqual((whole['text'], whole['summary']), ('- [P1][CONFIRMED] a.txt:4 — They do not agree.\n  The web says 3.',
                                                             '- [P1][CONFIRMED] a.txt:4 — They do not agree.'))
        for patience in (None, 30):
            listed = projects.Screen().listing(self.catalog, patience=patience)['projects']
            self.assertEqual({project['name']: project['open_findings'] for project in listed}, {'web': 2, 'api': 3})
        # Their state is the one that `forge issues` tells of a finding of that repository.
        entry = dict(file='a.txt', text='They do not agree.', task=None, plan_dir=str(self.plan), repo='api', dismissed={'at': 't', 'reason': 'by design'})
        self.assertIn((None, 'a.txt:4', 'dismissed'), self.findings('api', issues=dict(findings=[entry]))[0])

    def test_a_run_whose_folder_is_gone(self):
        """The dataset has a run of three: what it says of the docs is in no project that is here."""
        said = lambda head: dict(head=f'- [P2][CONFIRMED] {head}', severity=2, status='CONFIRMED', line=1)
        folders = dict(self.repos, docs=self.base / 'shop/docs')
        history = dict(enabled=True, ledger=[], runs=[
            dict(run='gone', run_id='r0', mode='parallel', repo=name, repo_path=str(folder), base=None, first=1.0, last=2.0)
            for name, folder in folders.items()], findings=[
                dict(dict(run='gone', run_id='r0', attempt=1, role='qa', scope='task', reviewer='opus', verdict='FAIL', ts=1.5), **row) for row in (
                    dict(task='t', repo='api', findings=[said('a.txt:9 — One.'), said('web/b.txt:9 — Two.'), said('docs/c.md:9 — Three.')]),
                    dict(task=None, repo='web', scope='final_review', findings=[said('api/a.txt:8 — Four.'), said('b.txt:8 — Five.')]))],
            learnings=[dict(run='gone', run_id='r0', task='t', role='dwarf', model='luna', ts=1.5, category='trap', text='a.txt is made', repo='api')])
        self.assertEqual(self.findings('web', history)[0], {('t', 'b.txt:9', 'open'), (None, 'b.txt:8', 'open')})
        rows, found = self.findings('api', history)
        self.assertEqual((rows, found['dataset_runs']), ({('t', 'a.txt:9', 'open'), (None, 'a.txt:8', 'open')}, 1))
        learned = {name: [one['text'] for one in self.screen.memories(self.catalog, self.ids[name], lambda path: {'memory': []}, lambda: history)['learnings']]
                   for name in self.repos}
        self.assertEqual(learned, {'web': [], 'api': ['a.txt is made']})


class WorktreeTests(Several):
    """Those of the first repository stand in the run's folder, and those of the other one in a folder of that."""

    def setUp(self):
        super().setUp()
        config = patch.dict(os.environ, {'XDG_CONFIG_HOME': str(self.base / 'config'), 'FORGE_DATA_HOME': str(self.base / 'data')})
        config.start()
        self.addCleanup(config.stop)
        self.root = self.base / 'shop/.forge-worktrees/r1'
        self.trees = {'web': self.root, 'api': self.root / '_repo-api'}
        for name, task in (('web', 'b'), ('api', 'a')):
            self.git(name, 'worktree', 'add', '-q', str(self.trees[name] / '_integration'), 'forge/r1-integration')
            self.git(name, 'worktree', 'add', '-q', '-b', f'forge/r1/{task}', str(self.trees[name] / task), self.ended[name])

    def rows(self, history=None):
        found = worktrees.compute(self.catalog, history)
        return {(Path(row['repo']).name if row['repo'] else None, Path(row['path']).relative_to(self.root).as_posix()): row for row in found['rows']}, found

    def test_each_is_one_of_its_repository(self):
        self.write({'tasks/a/status': 'FAIL'})
        (self.plan / 'tasks/a/merged').unlink()
        (self.trees['api'] / 'left').mkdir()
        self.git('api', 'worktree', 'add', '-q', '--detach', str(self.trees['api'] / '_group-w1'))
        self.merge('web')
        rows, found = self.rows()
        self.assertEqual({at: (row['kind'], row['task'], row['status']) for at, row in rows.items()}, {
            ('web', '_integration'): ('integration', None, 'finished'), ('web', 'b'): ('task', 'b', 'finished'),
            ('api', '_repo-api/_integration'): ('integration', None, 'needed'), ('api', '_repo-api/a'): ('task', 'a', 'failed'),
            ('api', '_repo-api/_group-w1'): ('candidate', None, 'finished'), ('api', '_repo-api/left'): ('task', 'left', 'unknown')})
        self.assertEqual({row['run'] for row in rows.values()}, {self.key})
        self.assertEqual([(group['key'], group['repos']) for group in found['runs']], [(self.key, [str(self.repos['web']), str(self.repos['api'])])])
        self.assertEqual(found['repos'], sorted(str(repo) for repo in self.repos.values()))
        # What an integrate of the api took in is not needed any more.
        history = dict(enabled=True, since=1.0, repos=[], attempts=[], events=[], integrated=[dict(repo_path=str(self.repos['api']), run_id='r1')])
        self.assertEqual(self.rows(history)[0]['api', '_repo-api/_integration']['status'], 'finished')

    def test_those_that_are_gone_were_in_the_same_place(self):
        for name, task in (('web', 'b'), ('api', 'a')):
            self.git(name, 'worktree', 'remove', str(self.trees[name] / task))
        event = dict(name='worktree_created', ts=10.0, run='u', run_id='r1', task='a', path=str(self.trees['api'] / 'a'), branch='forge/r1/a',
                     kind='task', repo_path=str(self.repos['api']), by=None)
        for history in (None, dict(enabled=True, since=1.0, repos=[], attempts=[], integrated=[], events=[event])):
            rows = self.rows(history)[0]
            self.assertEqual({at: (row['task'], row['status'], row['derived'], row['run']) for at, row in rows.items() if row['status'] == 'removed'},
                             {('web', 'b'): ('b', 'removed', True, self.key), ('api', '_repo-api/a'): ('a', 'removed', history is None, self.key)})
        # The run's folder went, and the dataset still knows them: each repository is asked, and nothing stands in for a worktree.
        shutil.rmtree(self.plan)
        rows = self.rows(dict(history, repos=[dict(repo=name, path=str(repo)) for name, repo in self.repos.items()]))[0]
        self.assertEqual({at: (row['kind'], row['status']) for at, row in rows.items()}, {
            ('web', '_integration'): ('integration', 'finished'), ('api', '_repo-api/_integration'): ('integration', 'finished'),
            ('api', '_repo-api/a'): ('task', 'removed')})


class OtherPagesTests(Several):
    def test_the_statistics_count_each_task_for_its_repository(self):
        F.execution(self.plan / 'tasks/a', 'qa-' + F.uid(12), 10.0, 20.0, spec=('opus', None, 'claude'), last='FORGE_VERDICT: PASS\n')
        self.write({f'{REVIEW}/verdict': 'PASS', f'{REVIEW}/review.meta': 'spec=opus', f'{REVIEW}/qa.last': 'FORGE_VERDICT: PASS'})
        web, api = (str(self.repos[name]) for name in ('web', 'api'))
        told = models.collect(reader.discover(**self.catalog.options))
        self.assertEqual({row['task']: (row['repo'], row['repo_root']) for row in told['tasks']}, {'a': (api, api), 'b': (web, web)})
        self.assertEqual({row['task']: (row['repo_root'], row.get('repo_roots')) for row in told['reviews']}, {'a': (api, None), None: (web, [web, api])})

    def test_the_page_that_is_sent_to_somebody_names_no_folder(self):
        self.write({f'repos/{name}/verification.{kind}': value for name in ('web', 'api') for kind, value in
                    dict(status='PASS', command=f'cd {self.repos[name]} && make test', log='all good').items()})
        self.write({'verification.status': 'PASS', 'verification.command': f"web: ls {self.repos['web']}/src\napi: ls {self.repos['api']}/src"})
        for shown in (False, True):
            page = export.build(self.catalog, self.key, texts=shown, paths=shown)[1].decode('utf-8')
            told = json.loads(re.search(r'<script type="application/json" id="forge-snapshot">(.*?)</script>', page, re.S)[1])['api']
            self.assertEqual(str(self.base) in json.dumps(told).replace('\\\\', '\\'), shown)
        self.assertIn(f'/api/runs/{self.key}/repos/api/verification/log', told)
        self.assertEqual(told[f'/api/runs/{self.key}']['repos'][1]['path'], str(self.repos['api']))

    def test_the_disk_report_names_them_all(self):
        rules = storage.rules()
        with patch.object(rules, 'run_dirs', lambda repo: [(str(self.plan), str(self.repos['web']))]), \
                patch.dict(os.environ, {'XDG_CONFIG_HOME': str(self.base / 'config'), 'FORGE_DATA_HOME': str(self.base / 'data')}):
            [run] = rules.report()['runs']
        self.assertEqual((run['repo'], run['repos']), (str(self.repos['web']), [str(repo) for repo in self.repos.values()]))


if __name__ == '__main__':
    unittest.main()
