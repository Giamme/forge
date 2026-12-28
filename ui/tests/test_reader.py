import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from forge_ui import export, reader
from forge_ui.reader import Catalog, detail, discover, run_key, summarize
import run_fixture as F


FIXTURE = Path(__file__).parent / 'fixtures' / 'plan-full'
SOLO = Path(__file__).parent / 'fixtures' / 'solo-full'
LEGACY = Path(__file__).parent / 'fixtures' / 'solo-legacy'
NEW_SETTINGS = dict(max_parallel=None, qa_threshold='P2', qa_threshold_source='default', escalate_after=None, verify_retries=None, final_qa=None, profile=None, planner=None)
SOLO_SETTINGS = dict(explore=None, shadow_rate=None, shadow_qa=None, timeout=None, **NEW_SETTINGS)
# A reply with verdict lines and no finding blocks.
NO_FINDINGS = dict(P0=0, P1=0, P2=0, P3=0, unlabelled=0, plausible=0, decision=0, confirmed=0, worst=None)
SHADOW_EXTRA = dict(execution=None, findings=NO_FINDINGS, primary_verdict=None, agreement='unknown',
                    ended=None, duration_s=None)


class ReaderTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)

    def copy_plan(self, name='plan'):
        return Path(shutil.copytree(FIXTURE, self.base / name))

    def write(self, path, value):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value, encoding='utf-8')

    def test_rich_detail_and_summary(self):
        data = detail(FIXTURE)
        reader, page, graph = data['tasks']
        self.assertEqual(reader, {
            'id': 'reader', 'title': 'Read plan dirs', 'deps': [], 'difficulty': 'high',
            'files': ['forge_ui/reader.py', 'tests/test_reader.py'], 'dwarf': 'astra', 'qa': 'opus',
            'header': {'title': 'Read plan dirs', 'goal': 'Use standard Python.', 'criteria': None, 'links': []},
            'trail': [
                {'attempt': 1, 'dwarf': None, 'verdict': None, 'findings': None, 'worst': None,
                 'reason': 'first', 'executions': [], 'steered': []},
                {'attempt': 2, 'dwarf': None, 'verdict': None, 'findings': None, 'worst': None,
                 'reason': 'unknown', 'executions': [], 'steered': []},
                {'attempt': 2, 'dwarf': None, 'verdict': None, 'findings': None, 'worst': None,
                 'reason': 'unknown', 'executions': [], 'steered': []}],
            'wave': 1, 'status': 'MERGED', 'branch': 'forge/custom/reader', 'attempt': 2,
            'attempts': [
                {'at': 1760620000.0, 'attempt': 1, 'status': 'FAIL', 'infra': None},
                {'at': 1760621000.0, 'attempt': 2, 'status': 'PASS', 'infra': None},
                {'at': 1760621100.0, 'attempt': 2, 'status': 'MERGED', 'infra': None}],
            'escalations': [{'at': 1760620500.0, 'attempt': 2, 'from': 'luna', 'to': 'sol', 'source': 'policy'}],
            'verdict': 'PASS', 'accepted_by': 'User: accepted the tradeoff.\n',
            'accepted': True, 'accepted_attempt': None, 'accepted_over': None, 'explored': True,
            'route': [{'at': 1760619000.0, 'task': 'reader', 'tier': 'high', 'epsilon': 0.5,
                       'candidates': ['astra', 'opus'], 'default': 'opus', 'chosen': 'astra',
                       'explored': False, 'propensity': 0.25, 'inputs': {},
                       'decision': '9c1e4b7a0d2f3e58', 'future_field': {'keep': True}}],
            'shadow': [
                {'attempt': 1, 'k': 2, 'spec': 'sol:xhigh', 'primary': 'opus', 'started': 1760620100.0,
                 'status': 'PASS', 'verdict': 'FAIL', 'reviewed': True, 'pick': 2, **SHADOW_EXTRA},
                {'attempt': 2, 'k': 0, 'spec': 'sol:xhigh', 'primary': 'opus', 'started': 1760620100.0,
                 'status': 'FAIL', 'verdict': 'PASS', 'reviewed': True, 'pick': 0, **SHADOW_EXTRA}],
            'prompt': 'Read the plan.\n', 'approach': 'Use standard Python.\n',
            'retry_findings': 'Handle missing files.\n',
            'qa_tail': 'FORGE_VERDICT: FAIL\nFixed now.\nFORGE_VERDICT: PASS\n',
            'dwarf_tail': None, 'executions': [],
            'merged_at': (FIXTURE / 'tasks/reader/merged').stat().st_mtime, 'findings': NO_FINDINGS,
            'gate': None, 'known_issues': False, 'needs_input': None, 'fail_first': None, 'pre_review': None, 'now': None, 'waiting': None, 'sweep': None, 'swept': [],
            'infra': None, 'lateral': [], 'ledger': [], 'decision': None, 'decisions': [], 'attempts_total': 2, 'attempt_cap': 8,
            'summary': None, 'summaries_override': None, 'brief': None, 'steer_waiting': [],
            'steer_live': None, 'steer_sending': [],
        })
        self.assertEqual((page['accepted'], page['accepted_attempt'], page['accepted_over']), (False, None, None))
        self.assertEqual(page['status'], 'RUNNING')
        self.assertEqual(page['branch'], 'forge/20261016-153012-ab12/page')
        self.assertEqual(page['attempt'], 3)
        self.assertEqual(page['attempts'][0]['infra'], 'rate_limit')
        self.assertEqual(page['attempts_total'], 0)  # its one attempt was an infrastructure stop
        self.assertIsNone(page['infra'])
        self.assertTrue(page['explored'])
        self.assertIsNone(page['dwarf'])
        self.assertIsNone(page['qa'])
        self.assertEqual(graph['status'], 'PENDING')
        self.assertEqual(graph['deps'], ['reader', 'page'])
        self.assertEqual(graph['files'], [])
        self.assertFalse(graph['accepted'])
        for field in ('branch', 'attempt', 'verdict', 'accepted_by', 'accepted_attempt', 'accepted_over',
                      'prompt', 'approach', 'retry_findings', 'needs_input', 'qa_tail', 'qa', 'infra', 'decision'):
            self.assertIsNone(graph[field], field)
        self.assertNotIn('clef', graph)
        for field in ('attempts', 'escalations', 'route', 'shadow', 'lateral', 'ledger', 'decisions'):
            self.assertEqual(graph[field], [])
        self.assertEqual((graph['attempts_total'], graph['attempt_cap']), (0, 8))
        self.assertFalse(graph['explored'])
        self.assertEqual(data['waves'], [['reader'], ['page', 'graph']])
        self.assertEqual(page['executions'], [])
        self.assertIsNone(page['merged_at'])
        self.assertIsNone(graph['findings'])
        self.assertEqual(data['settings'], {'explore': 0.5, 'shadow_rate': 0.25,
                                           'shadow_qa': ['opus', 'sol:xhigh'], 'timeout': 3600, **NEW_SETTINGS})
        self.assertEqual(data['verification'], {'status': 'PASS', 'command': 'python3 -m unittest',
                                               'log_tail': 'All tests passed.\n', 'runs': [], 'commit': None,
                                               'state': None, 'mode': 'single', 'live': None, 'lanes': None, 'failing': [], 'mutated': False})
        self.assertEqual(data['timeline'], {'started': None, 'ended': None, 'runs': [], 'verifications': []})
        self.assertIsNotNone(data['integration'])  # the merged marker
        self.assertEqual(data['integration']['merged'], [{'id': 'reader', 'at': reader['merged_at']}])
        for field, value in (('final_review', None), ('final_reviews', []), ('deferrals', []), ('findings_available', True),
                             ('removed', None)):
            self.assertEqual(data[field], value, field)
        self.assertEqual(data['request'], 'A read-only run viewer.\n')
        self.assertIsNone(data['brief'])
        self.assertEqual(data['warnings'], [])
        self.assertEqual(data['truncated'], [])
        summary = summarize(FIXTURE, 'root')
        self.assertEqual(summary['source'], 'root')
        self.assertEqual(summary['goal'], 'Build forge UI')
        self.assertEqual(summary['repo'], '/example/forge-ui')
        self.assertEqual(summary['decompose_level'], 'medium')
        self.assertEqual(summary['verification_status'], 'PASS')
        self.assertEqual(summary['task_count'], 3)
        self.assertEqual(summary['counts'], {'MERGED': 1, 'RUNNING': 1, 'PENDING': 1})
        self.assertEqual([{k: t[k] for k in ('id', 'status')} for t in summary['task_statuses']], [{'id': 'reader', 'status': 'MERGED'},
                                                    {'id': 'page', 'status': 'RUNNING'},
                                                    {'id': 'graph', 'status': 'PENDING'}])
        self.assertEqual(summary['models'], ['astra', 'luna', 'opus'])
        self.assertIsNone(summary['final_review'])
        self.assertIsNone(summary['final_review_outdated'])
        self.assertIsNone(data['final_review_outdated'])
        statuses = {task['id']: task for task in summary['task_statuses']}
        self.assertTrue(statuses['reader']['accepted'])  # prose accepted.by still counts
        self.assertFalse(statuses['page']['accepted'])
        self.assertFalse(statuses['graph']['accepted'])
        for value in (summary, data):
            json.dumps(value, allow_nan=False)

    def test_threshold_reads_as_effective_level_with_source(self):
        plan = self.copy_plan()
        solo = Path(shutil.copytree(SOLO, self.base / 'solo'))
        for run in (plan, solo):
            (run / 'qa_threshold').unlink(missing_ok=True)
        for text, want in ((None, ('P2', 'default')), ('P1\n', ('P1', 'set')), ('none\n', ('P3', 'set')),
                           ('garbage\n', ('P2', 'default')), ('P9\n', ('P2', 'default'))):
            for run in (plan, solo):
                if text is not None:
                    self.write(run / 'qa_threshold', text)
                settings = detail(run)['settings']
                self.assertEqual((settings['qa_threshold'], settings['qa_threshold_source']), want, (run.name, text))

    def test_an_old_fractal_run_still_reads_and_says_what_removed_it(self):
        # The fixture of a run made with Fractal, which forge 0.23 removed: plan and solo alike.
        plan, solo = F.make_plan(self.base / 'p'), F.make_solo(self.base / 's')
        for run in (plan, solo):
            self.assertIsNone(summarize(run)['removed'], run.name)
            self.assertIsNone(detail(run)['removed'], run.name)
            tasks = [task['id'] for task in detail(run)['tasks']]
            F.make_old_fractal(run)
            for read in (summarize, detail):
                removed = read(run)['removed']
                self.assertEqual((removed['name'], removed['since']), ('Fractal', '0.23'), run.name)
                self.assertIn('made with Fractal, which forge 0.23 removed', removed['note'])
            self.assertNotIn('fractal', detail(run))
            self.assertEqual([task['id'] for task in detail(run)['tasks']], tasks)   # every task still reads
            # a selection that said no was an ordinary run; one that cannot be parsed counts as Fractal
            self.write(run / 'fractal-selection.json', '{"enabled": false}')
            self.assertIsNone(summarize(run)['removed'])
            for text in ('{not json', '[' * 100_000):   # the second is a RecursionError, which is no ValueError
                self.write(run / 'fractal-selection.json', text)
                self.assertEqual(summarize(run)['removed']['name'], 'Fractal')

    def test_settings_profile_is_the_frozen_profile_or_null(self):
        plan = F.make_plan(self.base)
        frozen = dict({key: F.FROZEN_PROFILE[key] for key in ('name', 'level', 'overridden')}, final_reviewer=None)
        data = detail(plan)
        self.assertEqual(data['settings']['profile'], frozen)
        self.assertFalse(any(item.startswith('profile.json') for item in data['warnings']))
        (plan / 'profile.json').unlink()
        data = detail(plan)
        self.assertIsNone(data['settings']['profile'])
        self.assertFalse(any(item.startswith('profile.json') for item in data['warnings']))
        self.write(plan / 'profile.json', '{')
        data = detail(plan)
        self.assertIsNone(data['settings']['profile'])
        self.assertIn('profile.json: not a JSON object', data['warnings'])
        self.write(plan / 'profile.json', json.dumps({'name': 'balanced', 'level': 'user', 'body': {}}))
        data = detail(plan)
        self.assertIsNone(data['settings']['profile'])
        self.assertIn('profile.json: not a profile', data['warnings'])

        solo = Path(shutil.copytree(SOLO, self.base / 'solo-profile'))
        self.assertIsNone(detail(solo)['settings']['profile'])
        self.write(solo / 'profile.json', json.dumps({
            'name': 'lite', 'level': 'repo', 'body': {'policy': {'timeout': 1}},
            'shadowed': [], 'frozen_at': '2025-10-16T07:33:20Z', 'overridden': ['policy.timeout']}))
        data = detail(solo)
        self.assertEqual(data['settings']['profile'],
                         {'name': 'lite', 'level': 'repo', 'overridden': ['policy.timeout'], 'final_reviewer': None})
        self.assertFalse(any(item.startswith('profile.json') for item in data['warnings']))

    def test_the_profile_forge_freezes_reads_with_its_overridden_keys(self):
        # The record as forge writes it (forge_decide.profiles), not a copy of its shape made by hand.
        sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
        from forge_decide import profiles
        chosen = {'name': 'balanced', 'level': 'builtin', 'shadowed': [],
                  'body': {'routing': {'qa': {'any': ['opus']}, 'final_reviewer': 'opus:high'}, 'policy': {'timeout': 5}}}
        plan = F.make_plan(self.base)
        self.write(plan / 'profile.json', json.dumps(profiles._record(chosen, {'routing.qa.any'})))
        data = detail(plan)
        self.assertEqual(data['settings']['profile'],
                         {'name': 'balanced', 'level': 'builtin', 'overridden': ['routing.qa.any'], 'final_reviewer': 'opus:high'})
        self.assertFalse(any(item.startswith('profile.json') for item in data['warnings']))

    def test_missing_optional_files(self):
        self.write(self.base / 'tasks.tsv', 'one\t-\tlow\t-\t\t-\tTask\n')
        data = detail(self.base)
        self.assertIsNone(data['verification'])
        self.assertIsNone(data['request'])
        self.assertEqual(data['settings'], {'explore': None, 'shadow_rate': None, 'shadow_qa': [], 'timeout': None,
                                            **NEW_SETTINGS})
        self.assertIsNone(data['integration'])
        self.assertEqual(data['waves'], [])
        self.assertEqual(data['warnings'], [])
        self.assertIsNone(data['tasks'][0]['wave'])
        self.assertIsNone(data['tasks'][0]['branch'])

    def test_old_clef_files_are_not_read(self):
        # runs from before #35 keep clef.first_pass and clef.retry_pass.<n> in the task dir
        self.assertTrue((FIXTURE / 'tasks/reader/clef.first_pass').exists())
        self.assertTrue((FIXTURE / 'tasks/reader/clef.retry_pass.2').exists())
        data = detail(FIXTURE)
        for task in data['tasks']:
            self.assertNotIn('clef', task)
        self.assertFalse(any('clef' in w for w in data['warnings']))
        plan = self.copy_plan()
        self.write(plan / 'tasks/reader/clef.first_pass', 'not JSON')
        self.write(plan / 'tasks/reader/clef.retry_pass.x', '[]')
        self.assertEqual(detail(plan)['warnings'], data['warnings'])

    def test_invalid_json_objects_and_unreadable_file(self):
        plan = self.copy_plan()
        for value in ('', 'null', '[]', '{"p":NaN}', '{"p":Infinity}', '{"p":1e9999}'):
            with self.subTest(value=value):
                self.write(plan / 'shadow/reader/1-2/shadow.json', value)
                data = detail(plan)
                self.assertIsNone(data['tasks'][0]['shadow'][0]['spec'])
                self.assertTrue(any('shadow.json' in w for w in data['warnings']))
                json.dumps(data, allow_nan=False)
        original = reader._open
        def deny_request(path):
            if os.path.basename(path) == 'request.md':
                raise PermissionError('denied')
            return original(path)
        with patch.object(reader, '_open', deny_request):
            data = detail(plan)
        self.assertIsNone(data['request'])
        self.assertTrue(any('request.md' in w for w in data['warnings']))

    def test_log_read_is_bounded_and_utf8_tail_is_clean(self):
        plan = self.copy_plan()
        self.write(plan / 'verification.log', '尾' * 100000)
        original = reader._open
        bytes_read = []
        class CheckedStream:
            def __init__(self, stream):
                self.stream = stream
            def __enter__(self):
                return self
            def __exit__(self, *args):
                self.stream.close()
            def __getattr__(self, name):
                return getattr(self.stream, name)
            def read(self, size=-1):
                value = self.stream.read(size)
                bytes_read.append(len(value))
                return value
        def checked_open(path):
            stream = original(path)
            return CheckedStream(stream) if os.path.basename(path) == 'verification.log' else stream
        with patch.object(reader, '_open', checked_open):
            data = detail(plan)
        self.assertEqual(sum(bytes_read), 65536)
        self.assertEqual(data['verification']['log_tail'], '…' + '尾' * 4000)
        self.assertEqual(data['warnings'], [])

    def test_sparse_waves_and_shadow_numeric_order(self):
        plan = self.copy_plan()
        self.write(plan / 'waves.tsv', '3\treader\n')
        for name in ('2-10', '2-2'):
            (plan / 'shadow/reader' / name).mkdir()
        data = detail(plan)
        self.assertEqual(data['waves'], [[], [], ['reader']])
        self.assertEqual(data['tasks'][0]['wave'], 3)
        self.assertEqual([(s['attempt'], s['k']) for s in data['tasks'][0]['shadow']],
                         [(1, 2), (2, 0), (2, 2), (2, 10)])
        self.assertEqual(data['tasks'][0]['shadow'][-1],
                         {'attempt': 2, 'k': 10, 'spec': None, 'primary': None, 'started': None, 'status': None,
                          'verdict': None, 'reviewed': None, 'pick': None, **SHADOW_EXTRA, 'findings': None})
        self.assertEqual(data['warnings'], [])

    def test_verdict_is_the_one_forge_records(self):
        # forge (forge_verdict in scripts/forge-artifact.sh) trusts only the reply's last non-blank line;
        # a reply forge recorded as UNKNOWN, which blocks, must not show as PASS or FAIL here.
        plan = self.copy_plan()
        artifact = Path(__file__).resolve().parents[2] / 'scripts' / 'forge-artifact.sh'
        cases = [('', 'PASS'), ('   — no confirmed correctness bug', 'PASS'), (' – explanation', 'PASS'),
                 (' - explanation', 'PASS'), ('', 'FAIL'), (' - explanation', 'FAIL')]
        replies = [(f'FORGE_VERDICT: {"FAIL" if v == "PASS" else "PASS"}\nQuoted FORGE_VERDICT: FAIL\n'
                    f'FORGE_VERDICT: {v}{suffix}\r\n\n  \n', v) for suffix, v in cases]
        replies += [
            ('FORGE_VERDICT: PASS\nPostscript.\n', None),  # more text after the verdict
            ('Quoted FORGE_VERDICT: PASS\n', None),
            ('FORGE_VERDICT: PASS extra\n', None),
            ('FORGE_VERDICT: PASS—no space before the dash\n', None),
            ('FORGE_VERDICT:PASS\n', None),
            ('  FORGE_VERDICT: PASS\n', None),
            ('FORGE_VERDICT:\nPASS\n', None),
            ('FORGE_VERDICT: pass\n', None),
        ]
        for review, expected in replies:
            with self.subTest(review=review):
                for name in ('tasks/reader/qa.last', 'shadow/reader/1-2/qa.last'):
                    self.write(plan / name, review)
                task = detail(plan)['tasks'][0]
                self.assertEqual(task['verdict'], expected)
                self.assertEqual(task['shadow'][0]['verdict'], expected)
                forge = subprocess.run(['bash', '-c', 'source "$1"; forge_verdict "$2"', 'x', str(artifact),
                                        str(plan / 'tasks/reader/qa.last')], capture_output=True, text=True)
                self.assertEqual(forge.stdout.strip(), expected or 'UNKNOWN', forge.stderr)

    def test_fail_first_evidence_is_shown_beside_the_findings(self):
        # forge-fail-first.py writes failfirst.json next to qa.last (opt-in --fail-first).
        evidence = {'version': 1, 'status': 'ran', 'command': 'pytest -q {files}', 'tests': [
            {'path': 'tests/test_a.py', 'result': 'proven',
             'with_change': {'rc': 0, 'tail': 'ok'}, 'without_change': {'rc': 1, 'tail': 'AssertionError'}},
            {'path': 'tests/test_b.py', 'result': 'passes_without_change',
             'with_change': {'rc': 0, 'tail': 'ok'}, 'without_change': {'rc': 0, 'tail': 'ok'}},
            {'path': 'tests/test_c.py', 'result': 'made-up'},  # dropped: not a known result
        ]}
        expected = {'status': 'ran', 'reason': None, 'command': 'pytest -q {files}', 'tests': [
            {'path': 'tests/test_a.py', 'result': 'proven', 'with_change': {'rc': 0, 'tail': 'ok'},
             'without_change': {'rc': 1, 'tail': 'AssertionError'}},
            {'path': 'tests/test_b.py', 'result': 'passes_without_change', 'with_change': {'rc': 0, 'tail': 'ok'},
             'without_change': {'rc': 0, 'tail': 'ok'}}],
            'counts': {'proven': 1, 'passes_without_change': 1, 'inconclusive': 0, 'error': 0}}
        plan = self.copy_plan()
        solo = Path(shutil.copytree(SOLO, self.base / 'solo'))
        for name, root, rel in (('plan task', plan, 'tasks/reader/failfirst.json'), ('solo', solo, 'failfirst.json')):
            with self.subTest(name):
                self.write(root / rel, json.dumps(evidence))
                data = detail(root)
                self.assertEqual(data['tasks'][0]['fail_first'], expected)
                self.assertEqual(data['warnings'], [])
                self.write(root / rel, '{"status": "maybe"}')
                data = detail(root)
                self.assertIsNone(data['tasks'][0]['fail_first'])
                self.assertEqual(len(data['warnings']), 1)

    def test_pre_review_tests_are_shown_beside_the_findings(self):
        # forge-pre-review.py writes prereview.json next to qa.last (opt-in plan --pre-review-tests, #85).
        result = {'version': 1, 'status': 'failed', 'reason': None, 'command': 'pytest -q {files}',
                  'selected': ['tests/test_a.py', 'tests/test_b.py', 7], 'why': {'tests/test_a.py': 'changed'},
                  'failing': ['tests/test_a.py'], 'preexisting': ['tests/test_b.py'], 'flaky': [],
                  'runs': [{'kind': 'all', 'rc': 1, 'seconds': 2.5, 'tail': 'E   assert 2 == 3'}], 'seconds': 4.25}
        expected = {'status': 'failed', 'reason': None, 'command': 'pytest -q {files}',
                    'selected': ['tests/test_a.py', 'tests/test_b.py'], 'failing': ['tests/test_a.py'],
                    'preexisting': ['tests/test_b.py'], 'flaky': [], 'seconds': 4.25, 'tail': 'E   assert 2 == 3'}
        plan = self.copy_plan()
        self.write(plan / 'tasks/reader/prereview.json', json.dumps(result))
        data = detail(plan)
        self.assertEqual(data['tasks'][0]['pre_review'], expected)
        self.assertEqual(data['warnings'], [])
        self.write(plan / 'tasks/reader/prereview.json', '{"status": "maybe"}')
        data = detail(plan)
        self.assertIsNone(data['tasks'][0]['pre_review'])
        self.assertEqual(len(data['warnings']), 1)

    def test_wave_numbers_are_bounded(self):
        plan = self.copy_plan()
        # Preserve sparse indexing at the limit; reject oversized input before
        # allocating a list proportional to it.
        for wave in (10000, 10001, 3000000, 10000000000):
            with self.subTest(wave=wave):
                self.write(plan / 'waves.tsv', f'1\tpage\n{wave}\treader\n')
                data = detail(plan)
                if wave == 10000:
                    self.assertEqual(len(data['waves']), 10000)
                    self.assertEqual(data['waves'][-1], ['reader'])
                    self.assertEqual(data['tasks'][0]['wave'], 10000)
                    self.assertEqual(data['warnings'], [])
                else:
                    self.assertEqual(data['waves'], [['page']])
                    self.assertIsNone(data['tasks'][0]['wave'])
                    self.assertEqual(len(data['warnings']), 1)
                    self.assertIn('waves.tsv line 2', data['warnings'][0])
                json.dumps(data)

    def test_literal_replacement_character_is_valid_utf8(self):
        plan = self.copy_plan()
        for raw, expected, warning in ((b'literal \xef\xbf\xbd char', 'literal \ufffd char', False),
                                       (b'invalid \xff char', 'invalid \ufffd char', True)):
            with self.subTest(raw=raw):
                (plan / 'tasks/reader/retry_findings.md').write_bytes(raw)
                data = detail(plan)
                self.assertEqual(data['tasks'][0]['retry_findings'], expected)
                self.assertEqual(len(data['warnings']), int(warning))
                if warning:
                    self.assertIn('retry_findings.md', data['warnings'][0])

    def test_verification_dangling_symlink_warns_once(self):
        self.write(self.base / 'tasks.tsv', '')
        (self.base / 'verification.command').symlink_to(self.base / 'missing')
        data = detail(self.base)
        self.assertIsNone(data['verification'])
        self.assertEqual(len(data['warnings']), 1)
        self.assertIn('verification.command', data['warnings'][0])
        # An existing but empty file still makes verification present.
        self.write(self.base / 'verification.log', '')
        data = detail(self.base)
        self.assertEqual(data['verification'], {'status': None, 'command': None, 'log_tail': '', 'runs': [],
                                                'commit': None, 'state': None, 'mode': 'single', 'live': None, 'lanes': None, 'failing': [], 'mutated': False})
        self.assertEqual(len(data['warnings']), 1)

    def test_text_caps_and_the_verdict_of_a_capped_reply(self):
        plan = self.copy_plan()
        for count in (20000, 20001):
            with self.subTest(count=count):
                for filename in ('request.md', 'tasks/reader/prompt.md', 'tasks/reader/approach.md', 'tasks/reader/retry_findings.md'):
                    self.write(plan / filename, 'é' * count)
                for filename in ('tasks/reader/qa.last', 'verification.log'):
                    self.write(plan / filename, '尾' * 4000)
                data = detail(plan)
                expected = 'é' * 20000 + ('…' if count > 20000 else '')
                self.assertEqual(data['request'], expected)
                for field in ('prompt', 'approach', 'retry_findings'):
                    self.assertEqual(data['tasks'][0][field], expected)
                self.assertEqual(data['tasks'][0]['qa_tail'], '尾' * 4000)
                self.assertEqual(data['verification']['log_tail'], '尾' * 4000)
                self.assertEqual(set(data['truncated']),
                                 {'request', 'tasks/reader/prompt', 'tasks/reader/approach', 'tasks/reader/retry_findings',
                                  'tasks/reader/goal'} if count > 20000 else {'tasks/reader/goal'})
        self.write(plan / 'tasks/reader/qa.last', 'FORGE_VERDICT: PASS\n' + 'z' * 5000 + '\nFORGE_VERDICT: FAIL\n')
        self.write(plan / 'verification.log', 'x' * 200000 + '尾' * 4000)
        data = detail(plan)
        self.assertEqual(data['tasks'][0]['verdict'], 'FAIL')
        self.assertEqual(data['tasks'][0]['qa_tail'], '…' + 'z' * 3979 + '\nFORGE_VERDICT: FAIL\n')
        self.assertEqual(data['verification']['log_tail'], '…' + '尾' * 4000)
        self.assertIn('tasks/reader/qa_tail', data['truncated'])
        self.assertIn('verification.log_tail', data['truncated'])

    def test_escalation_source_is_the_fifth_column(self):
        plan = self.copy_plan()
        rows = '1760620500\t2\tluna\tsol\n1760620600\t3\tsol\tsol:xhigh\tpin\n1760620700\t4\tsol:xhigh\topus\tretry\n1760620800\t5\ta\tb\t\n'
        self.write(plan / 'tasks/reader/escalations.tsv', rows)
        self.assertEqual([(e['to'], e['source']) for e in detail(plan)['tasks'][0]['escalations']],
                         [('sol', 'policy'), ('sol:xhigh', 'pin'), ('opus', 'retry'), ('b', 'policy')])

    def test_locate_finds_a_run_by_key_only(self):
        solo = self.base / 'solo'
        shutil.copytree(SOLO, solo)
        catalog = Catalog(plans=[FIXTURE, solo], registry=False)
        self.assertEqual(catalog.locate(run_key(FIXTURE)), (os.path.realpath(FIXTURE), 'plan'))
        self.assertEqual(catalog.locate(run_key(solo)), (os.path.realpath(solo), 'solo'))
        for key in (str(FIXTURE), '../plan-full', '', 'f' * 12):
            self.assertIsNone(catalog.locate(key), key)
        shutil.rmtree(solo)
        self.assertIsNone(catalog.locate(run_key(solo)))

    def test_malformed_files_are_isolated(self):
        cases = {
            'tasks.tsv': ('broken\trow\n', lambda d: self.assertEqual(d['tasks'], [])),
            'tasks/reader/attempt': ('oops', lambda d: self.assertEqual(d['tasks'][0]['attempt'], 2)),
            'tasks/reader/attempts.tsv': ('bad\t1\tFAIL\n1\tbad\tPASS\n', lambda d: self.assertEqual(d['tasks'][0]['attempts'], [])),
            'tasks/reader/escalations.tsv': ('bad\t2\tluna\tsol', lambda d: self.assertEqual(d['tasks'][0]['escalations'], [])),
            'tasks/reader/route.jsonl': ('{"chosen":"sol"}\n{"chosen":', lambda d: self.assertEqual(d['tasks'][0]['route'], [{'chosen': 'sol'}])),
            'waves.tsv': ('oops\treader\n0\tpage', lambda d: self.assertEqual(d['waves'], [])),
            'results.tsv': ('reader\tMERGED', lambda d: self.assertEqual(d['tasks'][0]['branch'], 'forge/20261016-153012-ab12/reader')),
            'explore': ('NaN', lambda d: self.assertIsNone(d['settings']['explore'])),
            'shadow_rate': ('', lambda d: self.assertIsNone(d['settings']['shadow_rate'])),
            'timeout': ('1.5', lambda d: self.assertIsNone(d['settings']['timeout'])),
            'shadow/reader/1-2/shadow.json': ('{', lambda d: self.assertIsNone(d['tasks'][0]['shadow'][0]['spec'])),
        }
        for index, (name, (value, check)) in enumerate(cases.items()):
            with self.subTest(file=name):
                plan = self.copy_plan(str(index))
                self.write(plan / name, value)
                data = detail(plan)
                check(data)
                self.assertTrue(any(name in warning for warning in data['warnings']))
                json.dumps(data, allow_nan=False)
                json.dumps(summarize(plan), allow_nan=False)
        plan = self.copy_plan('binary')
        (plan / 'request.md').write_bytes(b'\xff\x00')
        (plan / 'tasks/reader/prompt.md').unlink()
        (plan / 'tasks/reader/prompt.md').symlink_to(plan / 'absent')
        (plan / 'tasks/reader/approach.md').unlink()
        (plan / 'tasks/reader/approach.md').mkdir()
        data = detail(plan)
        self.assertEqual(data['request'], '\ufffd\x00')
        self.assertIsNone(data['tasks'][0]['prompt'])
        self.assertIsNone(data['tasks'][0]['approach'])
        for name in ('request.md', 'prompt.md', 'approach.md'):
            self.assertTrue(any(name in warning for warning in data['warnings']))

    def test_discovery_depth_sources_and_realpaths(self):
        root = self.base / 'root'
        for relative in ('one', 'group/two', 'group/deep/three', '.hidden/hide', 'one/tasks/nested'):
            self.write(root / relative / 'tasks.tsv', '')
        external = self.copy_plan('external')
        (root / 'linked').symlink_to(external, target_is_directory=True)
        alias = self.base / 'alias'
        alias.symlink_to(root / 'one', target_is_directory=True)
        registry = self.base / 'registry'
        self.write(registry / 'runs.txt', f'# forge registry\n{self.base / "missing"}\n{alias}\n{external}\n{external}\n')
        result = discover(plans=[alias], roots=[root], registry_dir=registry)
        self.assertEqual(result, [(Path(os.path.realpath(root / 'one')), 'plan'),
                                  (Path(os.path.realpath(root / 'group/two')), 'root'),
                                  (external.resolve(), 'registry')])
        self.assertEqual(discover(roots=[root / 'one'], registry=False), [(root.resolve() / 'one', 'root')])
        self.assertEqual(run_key(alias), hashlib.sha1(os.fsencode(os.path.realpath(root / 'one'))).hexdigest()[:12])
        config = self.base / 'config'
        shutil.copytree(registry, config / 'forge/runs')
        with patch.dict(os.environ, {'XDG_CONFIG_HOME': str(config)}):
            self.assertEqual(discover(), [(root.resolve() / 'one', 'registry'), (external.resolve(), 'registry')])

    @unittest.skipUnless(hasattr(os, 'mkfifo'), 'no pipes here')
    def test_a_registry_entry_that_is_no_file_is_passed_over(self):
        """A pipe would hold the read for ever, and with it the whole run list."""
        plan, registry = self.copy_plan(), self.base / 'registry'
        (registry / 'a.txt').mkdir(parents=True)
        os.mkfifo(registry / 'b.txt')
        self.write(registry / 'c.txt', f'{plan}\n')
        found = []
        look = threading.Thread(target=lambda: found.extend(discover(registry_dir=registry)), daemon=True)
        look.start()
        look.join(10)
        self.assertEqual(found, [(plan.resolve(), 'registry')])

    def test_default_registry_resolves_xdg_config_home_like_forge_writes_it(self):
        # forge_registry.registry_dir() expands ~ and treats a relative config home as unset.
        external, default = self.copy_plan('external'), self.copy_plan('default')
        self.write(self.base / 'home/cfg/forge/runs/repo.txt', f'{external}\n')
        self.write(self.base / 'cwd/cfg/forge/runs/repo.txt', f'{external}\n')
        self.write(self.base / 'home/.config/forge/runs/repo.txt', f'{default}\n')
        cases = (('~ expanded', '~/cfg', [(external.resolve(), 'registry')]),
                 ('relative counts as unset', 'cfg', [(default.resolve(), 'registry')]))
        previous = os.getcwd()
        os.chdir(self.base / 'cwd')
        try:
            for name, value, expected in cases:
                with self.subTest(name), patch.dict(os.environ, {'HOME': str(self.base / 'home'),
                                                                 'XDG_CONFIG_HOME': value}):
                    self.assertEqual(discover(), expected)
        finally:
            os.chdir(previous)

    def test_catalog_refresh_order_and_disappearance(self):
        older, newer = self.copy_plan('old'), self.copy_plan('new')
        # Normalize fixture mtimes so only the deliberately selected file wins.
        for plan in (older, newer):
            for path in [plan, *plan.rglob('*')]:
                os.utime(path, (100, 100))
        os.utime(newer / 'tasks/page/status', (200, 200))
        catalog = Catalog(plans=[older, newer], registry=False)
        self.assertEqual([r['path'] for r in catalog.runs()], [str(newer.resolve()), str(older.resolve())])
        self.assertEqual(catalog.runs()[0]['updated'], 200.0)
        self.assertIsNone(catalog.get('unknown'))
        self.assertEqual(catalog.get(run_key(older))['task_count'], 3)
        self.write(older / 'tasks/page/status', 'PASS')
        self.assertEqual(catalog.get(run_key(older))['counts'], {'MERGED': 1, 'PASS': 1, 'PENDING': 1})
        shutil.rmtree(newer)
        # Model the race after discovery without adding a production seam.
        with patch('forge_ui.reader.discover', return_value=[(newer, 'plan')]):
            self.assertEqual(catalog.runs(), [])
            self.assertIsNone(catalog.get(run_key(newer)))

    def test_read_only_and_summary_does_not_read_details(self):
        plan = self.copy_plan()
        solo = Path(shutil.copytree(SOLO, self.base / 'solo'))
        def snapshot(root):
            return {str(p.relative_to(root)): p.stat().st_mtime_ns for p in [root, *root.rglob('*')]}
        before_plan, before_solo = snapshot(plan), snapshot(solo)
        detail(plan)
        summarize(plan)
        detail(solo)
        summarize(solo)
        self.assertEqual(snapshot(plan), before_plan)
        self.assertEqual(snapshot(solo), before_solo)
        original = reader._open
        def guard(allowed):
            reader._SUMMARIES.items.clear()
            def wrapped(path):
                self.assertIn(os.path.basename(path), allowed)
                return original(path)
            return wrapped
        with patch.object(reader, '_open', guard(
                {'run_id', 'repo', 'goal.txt', 'decompose_level', 'verification.status', 'tasks.tsv', 'status',
                 'final-review.verdict'})):
            self.assertEqual(summarize(plan)['task_count'], 3)
        os.utime(plan / 'tasks/reader/prompt.md', (4000000000, 4000000000))
        self.assertEqual(detail(plan)['updated'], 4000000000.0)
        self.assertLess(summarize(plan)['updated'], 4000000000.0)
        for path in [solo, *solo.rglob('*')]:
            os.utime(path, (100, 100))
        with self.subTest('solo log mtime'):
            # Logs are stat'd, not read, so a model appending to one moves `updated`.
            os.utime(solo / 'dwarf.log', (300, 300))
            self.assertEqual(summarize(solo)['updated'], 300.0)
            os.utime(solo / 'qa.log', (400, 400))
            self.assertEqual(summarize(solo)['updated'], 400.0)
            os.utime(solo / 'prompt.md', (500, 500))
            self.assertEqual(summarize(solo)['updated'], 400.0)
        with self.subTest('solo summary reads'):
            with patch.object(reader, '_open', guard({'repo', 'goal.txt', 'status', 'verdict', 'dwarf.spec', 'qa.spec',
                                                   'dwarf.resolved', 'qa.resolved'})):
                summary = summarize(solo)
            self.assertEqual(summary['task_count'], 1)
            self.assertEqual(summary['counts'], {'RUNNING': 1})

    def test_solo_summary_and_detail(self):
        data = detail(SOLO)
        self.assertEqual(data['tasks'], [{
            'id': 'solo', 'title': 'Ship the solo reader', 'deps': [], 'difficulty': None, 'files': [],
            'dwarf': 'sol:high', 'qa': 'opus', 'wave': 1, 'status': 'RUNNING', 'branch': None, 'attempt': 2,
            'header': {'title': 'Ship the solo reader', 'goal': 'Implement the reader.', 'criteria': None, 'links': []},
            'trail': [
                {'attempt': 1, 'dwarf': 'luna:low', 'verdict': None, 'findings': None, 'worst': None,
                 'reason': 'first', 'executions': [], 'steered': []},
                {'attempt': 2, 'dwarf': 'sol:high', 'verdict': None, 'findings': None, 'worst': None,
                 'reason': 'unknown', 'executions': [], 'steered': []}],
            'attempts': [
                {'at': 1760620000.0, 'attempt': 1, 'status': 'FAIL', 'infra': None},
                {'at': 1760621000.0, 'attempt': 2, 'status': 'RUNNING', 'infra': None}],
            'escalations': [], 'verdict': 'FAIL', 'accepted_by': None,
            'accepted': False, 'accepted_attempt': None, 'accepted_over': None,
            'explored': False, 'route': [],
            'shadow': [],
            'prompt': 'Implement the reader.\n', 'approach': None, 'retry_findings': None,
            'qa_tail': 'Looked at the diff.\nFORGE_VERDICT: FAIL\n', 'dwarf_tail': 'Still working.\n',
            'executions': [], 'merged_at': None, 'findings': NO_FINDINGS, 'gate': None, 'known_issues': False,
            'needs_input': None, 'fail_first': None, 'pre_review': None, 'now': None, 'waiting': None, 'sweep': None, 'swept': [],
            'infra': None, 'lateral': [], 'ledger': [], 'decision': None, 'decisions': [], 'attempts_total': 2, 'attempt_cap': None,
            'summary': None, 'summaries_override': None, 'brief': None, 'steer_waiting': [],
            'steer_live': None, 'steer_sending': [],
        }])
        self.assertEqual(data['kind'], 'solo')
        self.assertIsNone(data['brief'])
        self.assertEqual(data['run_id'], 'solo-full')
        self.assertEqual(data['repo'], '/example/solo-repo')
        self.assertEqual(data['goal'], 'Ship the solo reader')
        self.assertIsNone(data['decompose_level'])
        self.assertIsNone(data['verification_status'])
        self.assertEqual(data['task_count'], 1)
        self.assertEqual(data['counts'], {'RUNNING': 1})
        self.assertEqual(data['waves'], [['solo']])
        self.assertIsNone(data['verification'])
        self.assertEqual(data['settings'], SOLO_SETTINGS)
        self.assertEqual(data['request'], 'Watch a solo run while it works.\n')
        self.assertEqual(data['warnings'], [])
        self.assertEqual(data['truncated'], [])
        self.assertEqual(data['key'], run_key(SOLO))
        self.assertEqual(data['path'], str(Path(os.path.realpath(SOLO))))
        summary = summarize(SOLO, 'registry')
        for field in ('kind', 'run_id', 'repo', 'goal', 'decompose_level', 'verification_status', 'task_count', 'counts',
                      'task_statuses', 'models'):
            self.assertEqual(summary[field], data[field], field)
        self.assertEqual([{k: t[k] for k in ('id', 'status')} for t in summary['task_statuses']], [{'id': 'solo', 'status': 'RUNNING'}])
        self.assertEqual(summary['models'], ['opus', 'sol:high'])
        self.assertIsNone(summary['final_review'])
        self.assertIsNone(summary['final_review_outdated'])
        self.assertIsNone(data['final_review_outdated'])
        for field, value in (('timeline', {'started': None, 'ended': None, 'runs': [], 'verifications': []}),
                             ('integration', None), ('final_review', None), ('final_reviews', []), ('deferrals', [])):
            self.assertEqual(data[field], value, field)
        self.assertEqual(summary['source'], 'registry')
        for value in (summary, data):
            json.dumps(value, allow_nan=False)

    def test_legacy_verdict_and_missing_status(self):
        data = detail(LEGACY)
        self.assertEqual(data['kind'], 'solo')
        self.assertIsNone(data['brief'])
        self.assertEqual(data['run_id'], 'solo-legacy')
        self.assertEqual(data['repo'], '/example/legacy')
        self.assertIsNone(data['goal'])
        self.assertIsNone(data['decompose_level'])
        self.assertIsNone(data['verification_status'])
        self.assertEqual(data['task_count'], 1)
        self.assertEqual(data['counts'], {'NOCHANGES': 1})
        self.assertEqual(data['waves'], [['solo']])
        self.assertIsNone(data['verification'])
        self.assertIsNone(data['request'])
        self.assertEqual(data['settings'], SOLO_SETTINGS)
        self.assertEqual(data['warnings'], [])
        self.assertEqual(data['tasks'], [{
            'id': 'solo', 'title': 'Solo run', 'deps': [], 'difficulty': None, 'files': [],
            'dwarf': None, 'qa': None, 'wave': 1, 'status': 'NOCHANGES', 'branch': None, 'attempt': None,
            'header': {'title': 'Solo run', 'goal': 'Old prompt.', 'criteria': None, 'links': []},
            'trail': [],
            'attempts': [], 'escalations': [], 'verdict': None, 'accepted_by': None,
            'accepted': False, 'accepted_attempt': None, 'accepted_over': None, 'explored': False,
            'route': [], 'shadow': [],
            'prompt': 'Old prompt.\n', 'approach': None, 'retry_findings': None,
            'qa_tail': None, 'dwarf_tail': None, 'executions': [], 'merged_at': None, 'findings': None,
            'gate': None, 'known_issues': False, 'needs_input': None, 'fail_first': None, 'pre_review': None, 'now': None, 'waiting': None, 'sweep': None, 'swept': [],
            'infra': None, 'lateral': [], 'ledger': [], 'decision': None, 'decisions': [], 'attempts_total': 0, 'attempt_cap': None,
            'stopped': {'why': 'empty', 'said': None},
            'summary': None, 'summaries_override': None, 'brief': None, 'steer_waiting': [],
            'steer_live': None, 'steer_sending': [],
        }])
        json.dumps(data, allow_nan=False)
        run = self.base / 'neither'
        self.write(run / 'prompt.md', 'Nothing yet.\n')
        self.write(run / 'repo', '/example/empty\n')
        data = detail(run)
        self.assertEqual(data['counts'], {'UNKNOWN': 1})
        self.assertEqual(data['task_count'], 1)
        self.assertIsNone(data['goal'])
        self.assertEqual(data['tasks'][0]['status'], 'UNKNOWN')
        self.assertEqual(data['tasks'][0]['title'], 'Solo run')
        self.assertIsNone(data['tasks'][0]['verdict'])
        self.assertEqual(summarize(run)['counts'], {'UNKNOWN': 1})

    def test_solo_spec_falls_back_to_resolved(self):
        run = Path(shutil.copytree(SOLO, self.base / 'resolved'))
        # Spec wins over the contradictory resolved file shipped in the fixture.
        self.assertEqual(detail(run)['tasks'][0]['dwarf'], 'sol:high')
        self.assertEqual(detail(run)['tasks'][0]['qa'], 'opus')
        (run / 'dwarf.spec').unlink()
        (run / 'qa.spec').unlink()
        task = detail(run)['tasks'][0]
        self.assertEqual(task['dwarf'], 'luna:low')
        self.assertEqual(task['qa'], 'ignored:max')
        self.write(run / 'dwarf.resolved', 'role=dwarf\nalias=sol\nharness=codex\n')
        self.write(run / 'qa.resolved', 'alias=opus\neffort=<harness default>\n')
        task = detail(run)['tasks'][0]
        self.assertEqual(task['dwarf'], 'sol')
        self.assertEqual(task['qa'], 'opus')

    def test_root_scan_ignores_solo_dirs(self):
        root = self.base / 'root'
        solo = Path(shutil.copytree(SOLO, root / 'solo-run'))
        plan = root / 'plan-run'
        self.write(plan / 'tasks.tsv', '')
        # Solo markers on a plan dir do not change its kind, so root still finds it.
        self.write(plan / 'prompt.md', 'plan prompt\n')
        self.write(plan / 'repo', '/example/plan\n')
        stray = root / 'notes'
        self.write(stray / 'prompt.md', 'just notes\n')
        registry = self.base / 'registry'
        self.write(registry / 'runs.txt', f'# forge registry\n{solo}\n{stray}\n')
        solo_real, plan_real = Path(os.path.realpath(solo)), Path(os.path.realpath(plan))
        with self.subTest('root'):
            self.assertEqual(discover(roots=[root], registry=False), [(plan_real, 'root')])
            self.assertEqual([r['path'] for r in Catalog(roots=[root], registry=False).runs()], [str(plan_real)])
        with self.subTest('plan'):
            self.assertEqual(discover(plans=[solo, stray], registry=False), [(solo_real, 'plan')])
            runs = Catalog(plans=[solo], registry=False).runs()
            self.assertEqual([r['kind'] for r in runs], ['solo'])
            self.assertEqual(runs[0]['run_id'], 'solo-run')
            self.assertEqual(Catalog(plans=[solo], registry=False).get(run_key(solo))['tasks'][0]['id'], 'solo')
            self.assertIsNone(Catalog(plans=[stray], registry=False).get(run_key(stray)))
        with self.subTest('registry'):
            self.assertEqual(discover(registry_dir=registry), [(solo_real, 'registry')])
            self.assertEqual(Catalog(registry_dir=registry).runs()[0]['source'], 'registry')

    def test_plan_kind_and_dwarf_tail(self):
        data = detail(FIXTURE)
        with self.subTest('kind'):
            self.assertEqual(data.get('kind'), 'plan')
            self.assertEqual(summarize(FIXTURE).get('kind'), 'plan')
        with self.subTest('missing'):
            self.assertIn('dwarf_tail', data['tasks'][0])
            self.assertIsNone(data['tasks'][0]['dwarf_tail'])
        plan = self.copy_plan()
        solo = Path(shutil.copytree(SOLO, self.base / 'solo-tail'))
        body = 'note\n' + '尾' * 4000
        self.write(plan / 'tasks/reader/dwarf.last', body)
        self.write(solo / 'dwarf.last', body)
        for path, field in ((plan, 'tasks/reader/dwarf_tail'), (solo, 'tasks/solo/dwarf_tail')):
            with self.subTest(path=path.name):
                data = detail(path)
                self.assertEqual(data['tasks'][0]['dwarf_tail'], '…' + '尾' * 4000)
                self.assertNotIn('note', data['tasks'][0]['dwarf_tail'])
                self.assertIn(field, data['truncated'])
                if path == plan:
                    self.assertIsNone(data['tasks'][1]['dwarf_tail'])
                    self.assertIsNone(data['tasks'][2]['dwarf_tail'])

    def test_needs_input_quotes_the_question_and_is_capped(self):
        plan = self.copy_plan()
        self.write(plan / 'tasks/page/status', 'NEEDS_INPUT\n')
        self.write(plan / 'tasks/page/needs_input.md', 'The implementer asked: which database?\n')
        self.write(plan / 'tasks/graph/needs_input.md', 'x' * 30000)
        data = detail(plan)
        tasks = {task['id']: task for task in data['tasks']}
        self.assertEqual(tasks['page']['status'], 'NEEDS_INPUT')
        self.assertEqual(tasks['page']['needs_input'], 'The implementer asked: which database?\n')
        self.assertEqual(tasks['graph']['needs_input'], 'x' * 20000 + '…')
        self.assertIn('tasks/graph/needs_input', data['truncated'])
        self.assertIsNone(tasks['reader']['needs_input'])

    def test_bounced_and_incomplete_attempts_keep_their_statuses(self):
        plan = self.copy_plan()
        self.write(plan / 'tasks/page/attempts.tsv',
                   '1760620000\t3\tINFRA\trate_limit\n'
                   '1760622000\t4\tBOUNCED\t\n'
                   '1760622100\t5\tINCOMPLETE\t\n')
        data = detail(plan)
        page = next(task for task in data['tasks'] if task['id'] == 'page')
        self.assertEqual(page['attempts'], [
            {'at': 1760620000.0, 'attempt': 3, 'status': 'INFRA', 'infra': 'rate_limit'},
            {'at': 1760622000.0, 'attempt': 4, 'status': 'BOUNCED', 'infra': None},
            {'at': 1760622100.0, 'attempt': 5, 'status': 'INCOMPLETE', 'infra': None}])
        self.assertEqual(page['attempt'], 5)
        self.assertEqual(data['warnings'], [])

    def test_attribution_is_read_from_the_plan_or_null(self):
        plan = self.copy_plan()
        with self.subTest('missing'):
            data = detail(plan)
            self.assertIsNone(data['attribution'])
            self.assertEqual(data['warnings'], [])
        found = {'culprit': 'page', 'base_fails': False, 'inconclusive': None,
                 'merges': [{'id': 'reader', 'commit': 'a1'}, {'id': 'page', 'commit': 'b2'}],
                 'steps': [{'prefix': 0, 'commit': 'a0', 'status': 'PASS', 'seconds': 4, 'source': 'search'}],
                 'verification_runs': 3,
                 'gate': {'mode': 'on', 'ranking': [{'id': 'page', 'p': 0.9}], 'tried': 1, 'outcome': 'confirmed'}}
        with self.subTest('culprit'):
            self.write(plan / 'attribution.json', json.dumps(found))
            self.assertEqual(detail(plan)['attribution'], dict(
                culprit='page', base_fails=False, inconclusive=None, verification_runs=3, gate_outcome='confirmed'))
        with self.subTest('inconclusive'):
            self.write(plan / 'attribution.json', json.dumps(dict(found, culprit=None, verification_runs=2,
                                                                  inconclusive='step 2 UNVERIFIED', gate=None)))
            self.assertEqual(detail(plan)['attribution'], dict(
                culprit=None, base_fails=False, inconclusive='step 2 UNVERIFIED', verification_runs=2, gate_outcome=None))
        with self.subTest('base fails'):
            self.write(plan / 'attribution.json', json.dumps(dict(found, culprit=None, base_fails=True, verification_runs=1,
                                                                  gate=None)))
            self.assertEqual(detail(plan)['attribution'], dict(
                culprit=None, base_fails=True, inconclusive=None, verification_runs=1, gate_outcome=None))
        with self.subTest('malformed'):
            for text in ('{"culprit": "page", "base_fails": fa', '[]', json.dumps({'culprit': 'page'})):
                self.write(plan / 'attribution.json', text)
                data = detail(plan)
                self.assertIsNone(data['attribution'], text)
                self.assertTrue(any(warning.startswith('attribution.json') for warning in data['warnings']), text)
        with self.subTest('wrong types'):
            wrong = [dict(found, base_fails='true', culprit=None, gate=None),
                     dict(found, verification_runs='3'), dict(found, verification_runs=True),
                     dict(found, culprit=7), dict(found, inconclusive=['step 2']), dict(found, gate=[]),
                     dict(found, gate={'outcome': 3})]
            for obj in wrong:
                self.write(plan / 'attribution.json', json.dumps(obj))
                data = detail(plan)
                self.assertIsNone(data['attribution'], obj)
                self.assertTrue(any(warning.startswith('attribution.json') for warning in data['warnings']), obj)

    def test_retro_report_and_note_counts_are_read_from_the_run(self):
        plan = self.copy_plan()
        F.make_retro(plan)
        data = detail(plan)
        self.assertEqual(data['retro'], dict(text=F.RETRO_REPORT, notes=6, user=2, forge=2, unsure=1,
                                             verified=3, claimed=3, blocking=3))
        self.assertIn('retro/notes.jsonl: 2 malformed lines skipped', data['warnings'])
        self.assertNotIn('retro', data['truncated'])

    def test_retro_is_null_without_either_file_and_each_file_reads_alone(self):
        plan = self.copy_plan()
        self.assertIsNone(detail(plan)['retro'])
        empty = dict(notes=0, user=0, forge=0, unsure=0, verified=0, claimed=0, blocking=0)
        with self.subTest('report only'):
            self.write(plan / 'retro.md', 'Only the report.\n')
            self.assertEqual(detail(plan)['retro'], dict(text='Only the report.\n', **empty))
        with self.subTest('notes only'):
            (plan / 'retro.md').unlink()
            self.write(plan / 'retro/notes.jsonl', '{"fixable_by": "forge", "check": "claimed"}\n')
            self.assertEqual(detail(plan)['retro'], dict(text=None, **dict(empty, notes=1, forge=1, claimed=1)))

    def test_retro_text_is_capped_like_the_request(self):
        plan = self.copy_plan()
        self.write(plan / 'retro.md', 'x' * 20001)
        data = detail(plan)
        self.assertEqual(data['retro']['text'], 'x' * 20000 + '…')
        self.assertIn('retro', data['truncated'])

    def test_a_solo_run_reads_the_same_retro_field(self):
        run = self.base / 'solo'
        shutil.copytree(SOLO, run)
        self.assertIsNone(detail(run)['retro'])
        F.make_retro(run)
        self.assertEqual(detail(run)['retro'], dict(text=F.RETRO_REPORT, notes=6, user=2, forge=2, unsure=1,
                                                    verified=3, claimed=3, blocking=3))

    def test_handoff_reads_the_driver_and_the_notes_newest_first(self):
        plan = self.copy_plan()
        self.assertIsNone(detail(plan)['handoff'])
        now = time.time()
        self.write(plan / 'handoff.driver.json', json.dumps(
            dict(harness='claude-code', session='s-1', since=now - 600, last_seen=now - 60)))
        self.write(plan / 'handoff.notes.jsonl',
                   json.dumps(dict(at=now - 500, actor='cli', text='first')) + '\n'
                   + 'not json\n\n'
                   + json.dumps(dict(at='later', actor=7, text='second')) + '\n'
                   + json.dumps(dict(at=now - 100, actor='cli', text='')) + '\n')
        data = detail(plan)
        handoff = data['handoff']
        self.assertEqual(handoff['driver'], dict(harness='claude-code', session='s-1', since=now - 600,
                                                 last_seen=now - 60, stale=False))
        self.assertEqual(handoff['notes'], [dict(at=None, actor=None, text='second'),
                                            dict(at=now - 500, actor='cli', text='first')])
        self.assertEqual(handoff['notes_total'], 2)
        self.assertIn('handoff.notes.jsonl: 2 malformed lines skipped', data['warnings'])

    def test_handoff_driver_is_stale_after_twelve_hours_and_null_when_malformed(self):
        plan = self.copy_plan()
        now = time.time()
        self.write(plan / 'handoff.driver.json', json.dumps(
            dict(harness='codex', session=None, since=now - 50000, last_seen=now - 12 * 3600 - 5)))
        self.assertEqual(detail(plan)['handoff'], dict(
            driver=dict(harness='codex', session=None, since=now - 50000, last_seen=now - 12 * 3600 - 5, stale=True),
            notes=[], notes_total=0))
        for bad in (dict(harness='', since=1.0, last_seen=1.0), dict(harness='x', since=True, last_seen=1.0),
                    dict(harness='x', session=' ' * 0, since=1.0, last_seen=1.0), [1]):
            with self.subTest(bad=bad):
                self.write(plan / 'handoff.driver.json', json.dumps(bad))
                data = detail(plan)
                self.assertIsNone(data['handoff']['driver'])
                self.assertTrue(any(w.startswith('handoff.driver.json') for w in data['warnings']))

    def test_handoff_keeps_the_newest_fifty_notes_and_cuts_long_ones(self):
        plan = self.copy_plan()
        lines = [json.dumps(dict(at=float(i), actor='cli', text=f'n{i}')) for i in range(60)]
        lines.append(json.dumps(dict(at=60.0, actor='cli', text='x' * 2001)))
        self.write(plan / 'handoff.notes.jsonl', '\n'.join(lines) + '\n')
        handoff = detail(plan)['handoff']
        self.assertIsNone(handoff['driver'])
        self.assertEqual(handoff['notes_total'], 61)
        self.assertEqual(len(handoff['notes']), 50)
        self.assertEqual(handoff['notes'][0]['text'], 'x' * 2000 + '…')
        self.assertEqual([n['text'] for n in handoff['notes'][1:3]], ['n59', 'n58'])

    def test_the_export_leaves_the_question_out_unless_texts_are_chosen(self):
        plan = self.copy_plan()
        self.write(plan / 'tasks/page/status', 'NEEDS_INPUT\n')
        self.write(plan / 'tasks/page/needs_input.md', 'Which token should I use?\n')
        catalog = Catalog(plans=[plan], registry=False)
        key = run_key(plan)
        for texts, expected in ((False, None), (True, 'Which token should I use?\n')):
            with self.subTest(texts=texts):
                _, body = export.build(catalog, key, texts=texts)
                snapshot = re.search(r'<script type="application/json" id="forge-snapshot">(.*?)</script>',
                                     body.decode('utf-8'), re.DOTALL).group(1)
                tasks = json.loads(snapshot)['api'][f'/api/runs/{key}']['tasks']
                page = next(task for task in tasks if task['id'] == 'page')
                self.assertEqual(page['needs_input'], expected)

    def test_task_header_goal_criteria_and_links(self):
        plan = F.make_plan(self.base)
        repo = self.base / 'widgets'
        self.write(repo / '.git' / 'config', '[remote "origin"]\n\turl = git@github.com:acme/widgets.git\n')
        self.write(plan / 'repo', str(repo) + '\n')
        self.write(plan / 'request.md', 'Track #133. Context: https://github.com/acme/widgets.\n')
        self.write(plan / 'tasks/reader/approach.md',
                   '# A heading, not the task title\n\n'
                   'Show the goal\n'
                   'of the reader task.\n\n'
                   'A later paragraph is not the goal.\n'
                   'Also https://github.com/acme/widgets/issues/133?utm=1\n')
        self.write(plan / 'tasks/reader/prompt.md',
                   '# Prompt title\n\n'
                   'Fallback prose that is not the goal.\n\n'
                   'See #133 and https://github.com/acme/widgets/pull/9.\n'
                   'Ignore `https://github.com/acme/widgets/issues/8` in a span.\n\n'
                   '## Acceptance criteria\n\n'
                   'The header is present.\n\n'
                   '### Nested\n\n'
                   'Still criteria.\n\n'
                   '```\n'
                   '## Not a heading\n'
                   '```\n\n'
                   '## Notes\n\n'
                   'After the section.\n')
        data = detail(plan)
        reader = next(task for task in data['tasks'] if task['id'] == 'reader')
        self.assertEqual(reader['header']['title'], 'Read run dirs')
        self.assertEqual(reader['header']['goal'], 'Show the goal of the reader task.')
        self.assertEqual(reader['header']['criteria'],
                         'The header is present.\n\n'
                         '### Nested\n\n'
                         'Still criteria.\n\n'
                         '```\n'
                         '## Not a heading\n'
                         '```')
        self.assertEqual(reader['header']['links'], [
            {'kind': 'issue', 'number': 133, 'url': 'https://github.com/acme/widgets/issues/133', 'source': 'prompt.md'},
            {'kind': 'pr', 'number': 9, 'url': 'https://github.com/acme/widgets/pull/9', 'source': 'prompt.md'},
            {'kind': 'url', 'number': None, 'url': 'https://github.com/acme/widgets', 'source': 'request.md'},
        ])
        self.assertEqual(data['warnings'], [])

        self.write(plan / 'tasks/page/approach.md', '# Build\n')
        self.write(plan / 'tasks/page/prompt.md',
                   '# Build the page\n\n'
                   'Page goal prose.\n\n'
                   '## Acceptance criteria:\n\n'
                   'Ships.\n\n'
                   '## Later\n\n'
                   'No.\n')
        page = next(task for task in detail(plan)['tasks'] if task['id'] == 'page')
        self.assertEqual(page['header']['goal'], 'Page goal prose.')
        self.assertEqual(page['header']['criteria'], 'Ships.')
        self.assertEqual(page['header']['title'], 'Build the page')

        self.write(plan / 'tasks/graph/approach.md', '# Draw\n')
        self.write(plan / 'tasks/graph/prompt.md', '# Draw\n')
        graph = next(task for task in detail(plan)['tasks'] if task['id'] == 'graph')
        self.assertIsNone(graph['header']['goal'])
        self.assertIsNone(graph['header']['criteria'])

        self.write(plan / 'tasks/server/prompt.md', '## Acceptance criteria\n\n## Notes\n\nNope.\n')
        server = next(task for task in detail(plan)['tasks'] if task['id'] == 'server')
        self.assertIsNone(server['header']['criteria'])

        self.write(plan / 'tasks/docs/approach.md',
                   '# Goal\n\n'
                   'Use **atomic writes** in `reader.py` and retry_sources.tsv. '
                   'See [the issue](https://github.com/acme/widgets/issues/133). '
                   'Keep `**literal**`. Prefer *stable* reads. Drop ~~old~~ names.\n')
        docs_task = next(item for item in detail(plan)['tasks'] if item['id'] == 'docs')
        self.assertEqual(docs_task['header']['goal'],
                         'Use atomic writes in reader.py and retry_sources.tsv. '
                         'See the issue. Keep **literal**. Prefer stable reads. Drop old names.')

        self.write(plan / 'tasks/docs/approach.md', 'g' * 601)
        docs = detail(plan)
        task = next(item for item in docs['tasks'] if item['id'] == 'docs')
        self.assertEqual(task['header']['goal'], 'g' * 600 + '…')
        self.assertIn('tasks/docs/goal', docs['truncated'])

        bare = self.base / 'bare'
        bare.mkdir()
        self.write(plan / 'repo', str(bare) + '\n')
        self.write(plan / 'tasks/graph/prompt.md', 'See #5.\n')
        graph = next(task for task in detail(plan)['tasks'] if task['id'] == 'graph')
        self.assertEqual(graph['header']['links'], [
            {'kind': 'issue', 'number': 5, 'url': None, 'source': 'prompt.md'},
            {'kind': 'issue', 'number': 133, 'url': None, 'source': 'request.md'},
            {'kind': 'url', 'number': None, 'url': 'https://github.com/acme/widgets', 'source': 'request.md'},
        ])

    def test_attempt_trail_names_why_each_attempt_happened(self):
        plan = F.make_plan(self.base)
        tdir = plan / 'tasks/reader'
        fail = dict(P0=0, P1=1, P2=0, P3=0, unlabelled=0, plausible=1, decision=0, confirmed=1, worst='P1')
        passed = dict(P0=0, P1=0, P2=0, P3=0, unlabelled=0, plausible=1, decision=0, confirmed=0, worst=None)

        def task():
            return next(item for item in detail(plan)['tasks'] if item['id'] == 'reader')

        self.write(tdir / 'attempts.tsv', F.tsv([
            (int(F.T0 + 612), 1, 'FAIL', '', 'luna'),
            (int(F.T0 + 1222), 2, 'PASS', '', 'luna'),
            (int(F.T0 + 1800), 3, 'FAIL', '', 'luna'),
        ]))
        self.write(tdir / 'retry_sources.tsv', F.tsv([
            (1, 'review', int(F.T0 + 1)),
            (2, 'review', int(F.T0 + 620)),
            (3, 'answer', int(F.T0 + 1230)),
        ]))
        (tdir / 'escalations.tsv').unlink()
        reader = task()
        trail = reader['trail']
        self.assertEqual([item['reason'] for item in trail], ['first', 'review', 'answer'])
        self.assertNotIn('dwarf', reader['attempts'][0])
        self.assertEqual(trail[0]['dwarf'], 'luna')
        self.assertEqual(trail[0]['verdict'], 'FAIL')
        self.assertEqual(trail[0]['worst'], 'P1')
        self.assertEqual(trail[0]['findings'], fail)
        self.assertEqual(trail[0]['executions'], [F.READER_TASK1, F.READER_DWARF1, F.READER_QA1])
        qa = next(item for item in reader['executions'] if item['id'] == F.READER_QA1)
        self.assertIsNot(trail[0]['findings'], qa['findings'])
        self.assertEqual(trail[1]['verdict'], 'PASS')
        self.assertIsNone(trail[1]['worst'])
        self.assertEqual(trail[1]['findings'], passed)
        self.assertEqual(trail[1]['executions'], [F.READER_TASK2, F.READER_DWARF2, F.READER_QA2])
        self.assertEqual(trail[2]['executions'], [])
        self.assertIsNone(trail[2]['verdict'])
        self.assertIsNone(trail[2]['findings'])
        self.assertIsNone(trail[2]['worst'])

        with self.subTest('escalation'):
            (tdir / 'retry_sources.tsv').unlink()
            self.write(tdir / 'attempts.tsv', F.tsv([
                (int(F.T0 + 612), 1, 'FAIL', '', 'luna'),
                (int(F.T0 + 1222), 2, 'PASS', '', 'sol:xhigh'),
            ]))
            self.write(tdir / 'escalations.tsv', F.tsv([(int(F.T0 + 615), 1, 'luna', 'sol:xhigh')]))
            self.assertEqual([item['reason'] for item in task()['trail']], ['first', 'escalation'])

        with self.subTest('no record'):
            (tdir / 'escalations.tsv').unlink()
            self.write(tdir / 'attempts.tsv', F.tsv([
                (int(F.T0 + 612), 1, 'FAIL', '', 'luna'),
                (int(F.T0 + 1222), 2, 'PASS', '', 'luna'),
            ]))
            self.assertEqual([item['reason'] for item in task()['trail']], ['first', 'unknown'])

        with self.subTest('queued retry'):
            self.write(plan / 'control.log',
                       'not json\n'
                       + json.dumps({'at': F.T0 + 500, 'actor': 'cli', 'action': 'retry', 'task': 'reader',
                                     'key': None, 'value': None, 'previous': None, 'request': 'q1'}) + '\n'
                       + json.dumps({'at': F.T0 + 900, 'actor': 'scheduler', 'action': 'retry', 'task': 'reader',
                                     'key': None, 'value': None, 'previous': None, 'request': 'q1',
                                     'outcome': 'applied'}) + '\n')
            data = detail(plan)
            reader = next(item for item in data['tasks'] if item['id'] == 'reader')
            self.assertEqual([item['reason'] for item in reader['trail']], ['first', 'manual'])
            self.assertEqual(data['warnings'], [])

        with self.subTest('scheduler outcome is not a queue'):
            self.write(plan / 'control.log',
                       json.dumps({'at': F.T0 + 900, 'actor': 'scheduler', 'action': 'retry', 'task': 'reader',
                                   'key': None, 'value': None, 'previous': None, 'request': 'q1',
                                   'outcome': 'applied'}) + '\n')
            self.assertEqual(task()['trail'][1]['reason'], 'unknown')

        with self.subTest('a queue between two rows of one attempt'):
            self.write(tdir / 'attempts.tsv', F.tsv([
                (int(F.T0 + 612), 1, 'FAIL', '', 'luna'),
                (int(F.T0 + 1222), 2, 'PASS', '', 'luna'),
                (int(F.T0 + 1400), 2, 'MERGED', '', 'luna'),
            ]))
            self.write(plan / 'control.log',
                       json.dumps({'at': F.T0 + 1300, 'actor': 'ui', 'action': 'retry', 'task': 'reader',
                                   'key': None, 'value': None, 'previous': None, 'request': 'q2'}) + '\n')
            self.assertEqual([item['reason'] for item in task()['trail']], ['first', 'unknown', 'manual'])

        with self.subTest('source wins over escalation'):
            self.write(tdir / 'attempts.tsv', F.tsv([
                (int(F.T0 + 612), 1, 'FAIL', '', 'luna'),
                (int(F.T0 + 1222), 2, 'PASS', '', 'sol:xhigh'),
            ]))
            self.write(tdir / 'escalations.tsv', F.tsv([(int(F.T0 + 615), 1, 'luna', 'sol:xhigh')]))
            self.write(tdir / 'retry_sources.tsv', F.tsv([
                (2, 'review', int(F.T0 + 620)),
                (2, 'sideways', int(F.T0 + 621)),
            ]))
            data = detail(plan)
            reader = next(item for item in data['tasks'] if item['id'] == 'reader')
            self.assertEqual(reader['trail'][1]['reason'], 'review')
            self.assertTrue(any('unknown retry source' in warning for warning in data['warnings']))

    def test_forge_ui_knows_every_reason_that_forge_records(self):
        script = Path(__file__).resolve().parents[2] / 'scripts' / 'forge-parallel.sh'
        words = re.search(r'^record_retry_source\(\) .*?case "\$src" in ([a-z|]+)\)', script.read_text(), re.M | re.S)
        self.assertEqual(set(words[1].split('|')), reader._RETRY_SOURCES)


class WholeRunTests(unittest.TestCase):
    """Who reads every task of a run: its page, its environment, its files and its findings."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.plans = [F.make_plan(Path(tmp.name) / name) for name in ('one', 'two')]
        self.catalog = Catalog(plans=self.plans, registry=False)
        self.keys = [reader.run_key(plan) for plan in self.plans]

    def together(self, read, calls):
        """Makes each (name, key) call at once, `read` standing in for what reads the run."""
        failed = []

        def one(name, key):
            try:
                getattr(self.catalog, name)(key)
            except Exception as error:
                failed.append(error)
        fakes = {name: lambda path, *a, **k: read(path) for name in ('detail', 'run_environment', 'files_detail', 'run_findings')}
        with patch.multiple(reader, **fakes):
            threads = [threading.Thread(target=one, args=call) for call in calls]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(20)
        self.assertEqual(failed, [])

    def test_those_of_one_run_take_turns(self):
        """Side by side they get in each other's way: three panels on a run of 300 tasks took four times as long."""
        lock, inside, most, reads = threading.Lock(), [], [], []

        def read(path):
            with lock:
                inside.append(path)
                most.append(len(inside))
            time.sleep(.03)
            with lock:
                inside.remove(path)
                reads.append(path)
            return dict(path=str(path), repo=None)
        self.together(read, [(name, self.keys[0]) for name in ('get', 'environment', 'files', 'findings') * 2])
        self.assertEqual((len(reads), max(most)), (8, 1))

    def test_one_run_does_not_wait_for_another(self):
        both = threading.Barrier(2)

        def read(path):
            both.wait(10)                                  # only when the other is being read too
            return dict(path=str(path), repo=None)
        self.together(read, [('findings', key) for key in self.keys])


class StopRecordTests(unittest.TestCase):
    """The run files a stop leaves: infra.txt, the pause keys, lateral.tsv, ledger.tsv, decision.md, decisions.tsv
    and max_attempts, as the plan's tasks and scheduler carry them."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.plan = Path(shutil.copytree(FIXTURE, Path(self.temp.name) / 'plan'))

    def read(self):
        data = detail(self.plan)
        return data, {task['id']: task for task in data['tasks']}

    def test_an_infra_task_carries_its_stop_record(self):
        F.write(self.plan / 'tasks/page/status', 'INFRA\n')
        F.write(self.plan / 'tasks/page/infra.txt', 'class=capacity\nstage=dwarf\nharness=claude\nmodel=opus\n'
                'reset_at=1760630000\nretry_after=600\ndetail=the model is overloaded\nrc=1\nrole=dwarf\n')
        _, tasks = self.read()
        self.assertEqual(tasks['page']['infra'], dict(cause='capacity', stage='dwarf', harness='claude', model='opus',
                                                      reset_at=1760630000.0, retry_after=600.0,
                                                      detail='the model is overloaded', needs_you=False, hint=None))
        self.assertIsNone(tasks['reader']['infra'])
        with self.subTest('an old run says quota, and empty values read as null'):
            F.write(self.plan / 'tasks/page/infra.txt', 'class=quota\nstage=qa\nretry_after=\nrc=1\n')
            _, tasks = self.read()
            self.assertEqual(tasks['page']['infra'], dict(cause='quota', stage='qa', harness=None, model=None,
                                                          reset_at=None, retry_after=None, detail=None,
                                                          needs_you=True, hint="wait for the reset, or add another "
                                                                               "harness to this tier's pool"))
        with self.subTest('no infra.txt: the stop is still an infra stop, with nothing in it'):
            (self.plan / 'tasks/page/infra.txt').unlink()
            _, tasks = self.read()
            self.assertEqual(tasks['page']['infra'], dict(cause=None, stage=None, harness=None, model=None,
                                                          reset_at=None, retry_after=None, detail=None,
                                                          needs_you=False, hint=None))
        with self.subTest('a long detail is capped'):
            F.write(self.plan / 'tasks/page/infra.txt', 'class=network\ndetail=' + 'x' * 500 + '\n')
            data, tasks = self.read()
            self.assertEqual(tasks['page']['infra']['detail'], 'x' * 400 + '…')
            self.assertIn('tasks/page/infra_detail', data['truncated'])

    def test_an_infra_task_says_whether_it_needs_you_once_the_run_has_ended(self):
        # The final review of run 1: the hint lived only in infra.paused, which goes with the scheduler, so a
        # budget stop with no peer showed no hint at all.
        F.write(self.plan / 'tasks/page/status', 'INFRA\n')
        F.write(self.plan / 'tasks/page/infra.txt', 'class=budget\nstage=dwarf\nharness=codex\nmodel=sol\n')
        _, tasks = self.read()
        self.assertEqual((tasks['page']['infra']['needs_you'], tasks['page']['infra']['hint']),
                         (True, 'add credits, or check the billing of codex'))
        F.write(self.plan / 'infra.last', {'scopes': [{'scope': 'harness:codex', 'class': 'budget', 'harness': 'codex',
                                                       'model': None, 'tasks': ['page'], 'held': [], 'needs_you': True,
                                                       'hint': 'the pause the run ended with'}]})
        _, tasks = self.read()
        self.assertEqual(tasks['page']['infra']['hint'], 'the pause the run ended with')
        F.write(self.plan / 'tasks/page/infra.txt', 'class=capacity\nstage=dwarf\nharness=codex\nmodel=sol\n')
        (self.plan / 'infra.last').unlink()
        _, tasks = self.read()
        self.assertEqual((tasks['page']['infra']['needs_you'], tasks['page']['infra']['hint']), (False, None))

    def test_pauses_carry_needs_you_hint_and_reset_at(self):
        F.write(self.plan / 'scheduler.live', {'pid': os.getpid()})  # this process: alive, so its pauses are read
        F.write(self.plan / 'infra.paused', {'scopes': [
            {'scope': 'harness:claude', 'class': 'usage_limit', 'harness': 'claude', 'model': None, 'tasks': ['page'],
             'cycle': 2, 'until': None, 'exhausted': False, 'needs_you': True,
             'hint': 'Add extra usage, or wait for the reset.', 'reset_at': 1760630000},
            {'scope': 'all', 'class': 'capacity', 'harness': None, 'model': None, 'tasks': None, 'cycle': 1,
             'until': 1760631000, 'exhausted': False},
            {'scope': 'model:codex/luna', 'needs_you': 'yes', 'hint': 5, 'reset_at': True}]})
        pauses = detail(self.plan)['scheduler']['pauses']
        self.assertEqual(pauses[0], dict(scope='harness:claude', **{'class': 'usage_limit'}, harness='claude', model=None,
                                         tasks=['page'], cycle=2, until=None, exhausted=False, needs_you=True,
                                         hint='Add extra usage, or wait for the reset.', reset_at=1760630000))
        # an older run's pause has none of the new keys: needs_you reads false, the other two null
        self.assertEqual(pauses[1], dict(scope='all', **{'class': 'capacity'}, harness=None, model=None, tasks=None,
                                         cycle=1, until=1760631000, exhausted=False, needs_you=False, hint=None, reset_at=None))
        # wrong types are not taken: a string is not a yes, a bool is not an epoch
        self.assertEqual(pauses[2], dict(scope='model:codex/luna', **{'class': None}, harness=None, model=None, tasks=None,
                                         cycle=None, until=None, exhausted=None, needs_you=False, hint=None, reset_at=None))

    def test_lateral_moves_are_read_like_escalations_and_bad_rows_skipped(self):
        F.write(self.plan / 'tasks/graph/lateral.tsv', F.tsv([
            (1760620500, 1, 'dwarf', 'luna', 'sol', 'capacity'),
            (1760620600, 2, 'qa', 'opus', 'sonnet', 'rate_limit'),
            ('soon', 2, 'dwarf', 'luna', 'sol', 'capacity'),
            (1760620700, 3, 'dwarf', 'luna')]))
        data, tasks = self.read()
        self.assertEqual(tasks['graph']['lateral'], [
            dict(at=1760620500.0, attempt=1, role='dwarf', cause='capacity', **{'from': 'luna', 'to': 'sol'}),
            dict(at=1760620600.0, attempt=2, role='qa', cause='rate_limit', **{'from': 'opus', 'to': 'sonnet'})])
        self.assertEqual(sorted(data['warnings']), ['tasks/graph/lateral.tsv line 3: invalid epoch or attempt',
                                                    'tasks/graph/lateral.tsv line 4: expected at least 6 columns'])

    def test_ledger_rows_read_dashes_as_null_and_keep_the_newest_fifty(self):
        F.write(self.plan / 'tasks/graph/ledger.tsv', F.tsv([
            (1760620500, 1, 'final-review-1', 'FAIL', 'P2', 'P1', 2, 1, 0, 4096, '-'),
            (1760620600, 2, 'final-review-2', 'PASS', '-', '-', 0, 0, 2, 3000, -120),
            (1760620700, 2, 'final-review-3', 'PASS', 'P2', '-', 0, 0, 1, 3100, 100),
            (1760620800, 3, 'final-review-4', 'PASS', 'P2', 'P3', 'x', 0, 0, 10, '-')]))
        data, tasks = self.read()
        self.assertEqual(tasks['graph']['ledger'], [
            dict(at=1760620500.0, attempt=1, review='final-review-1', verdict='FAIL', gate='P2', worst='P1', confirmed=2,
                 new=1, carried=0, diff_bytes=4096, delta_bytes=None),
            dict(at=1760620600.0, attempt=2, review='final-review-2', verdict='PASS', gate=None, worst=None, confirmed=0,
                 new=0, carried=2, diff_bytes=3000, delta_bytes=-120),
            dict(at=1760620700.0, attempt=2, review='final-review-3', verdict='PASS', gate='P2', worst=None, confirmed=0,
                 new=0, carried=1, diff_bytes=3100, delta_bytes=100)])
        self.assertEqual(len(data['warnings']), 1)  # the row with a count that is not a number
        F.write(self.plan / 'tasks/graph/ledger.tsv', F.tsv(
            [(1760620000 + n, 1, f'review-{n}', 'FAIL', 'P2', 'P2', 1, 0, 0, 100, 0) for n in range(60)]))
        data, tasks = self.read()
        self.assertEqual([row['review'] for row in tasks['graph']['ledger']], [f'review-{n}' for n in range(10, 60)])
        self.assertIn('tasks/graph/ledger.tsv', data['truncated'])

    def test_a_needs_decision_task_carries_its_question_and_the_attempt_cap(self):
        F.write(self.plan / 'max_attempts', '6\n')
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md',
                'reasons: converging, cap\nThe two models disagree on the fix; pick one.\n')
        F.write(self.plan / 'tasks/page/decisions.tsv', F.tsv([
            (1760621000, 2, 'retry=3', 'the fix is close'),
            (1760621100, 2, 'accept', ''),
            ('soon', 2, 'retry=9', 'a bad row, not counted')]))
        F.write(self.plan / 'tasks/reader/attempts.tsv', F.tsv([
            (1760620000, 1, 'FAIL', ''), (1760620500, 2, 'INFRA', 'capacity'), (1760621000, 2, 'PASS', '-')]))
        _, tasks = self.read()
        page = tasks['page']
        self.assertEqual(page['decision'], dict(reasons=['converging', 'cap'],
                                                text='The two models disagree on the fix; pick one.\n'))
        self.assertEqual(page['decisions'], [dict(at=1760621000.0, attempt=2, choice='retry=3', reason='the fix is close'),
                                             dict(at=1760621100.0, attempt=2, choice='accept', reason=None)])
        self.assertEqual((page['attempt_cap'], page['attempts_total']), (9, 0))  # 6 + the 3 granted; its attempt was INFRA
        self.assertEqual((tasks['reader']['attempts_total'], tasks['reader']['attempt_cap']), (2, 6))
        self.assertIsNone(tasks['reader']['decision'])
        self.assertEqual(tasks['graph']['attempt_cap'], 6)
        F.write(self.plan / 'tasks/graph/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/graph/decision.md', 'reasons: split\n' + 'x' * 30000)
        data, tasks = self.read()
        self.assertEqual(tasks['graph']['decision'], dict(reasons=['split'], text='x' * 20000 + '…'))
        self.assertIn('tasks/graph/decision', data['truncated'])

    def test_a_task_whose_plan_has_to_change_says_which_files_it_needs(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: plan\nThe review wants a change elsewhere.\n')
        F.write(self.plan / 'tasks/page/outside.json', json.dumps([
            {'path': 'docs/page.md', 'owner': None, 'owners': [], 'owner_status': None},
            {'path': 'src/graph.py', 'owner': 'graph', 'owners': ['graph'], 'owner_status': 'MERGED'}, 'not a file']))
        _, tasks = self.read()
        self.assertEqual(tasks['page']['decision']['outside'], [
            dict(path='docs/page.md', owner=None, owner_status=None), dict(path='src/graph.py', owner='graph', owner_status='MERGED')])
        # Left from an earlier stop: this one is for another reason.
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: cap\n')
        self.assertNotIn('outside', self.read()[1]['page']['decision'])

    def test_a_file_of_another_task_says_what_has_become_of_it(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: plan\nThe review wants a change elsewhere.\n')
        of_graph = dict(path='src/graph.py', owner='graph')
        F.write(self.plan / 'tasks/page/outside.json', json.dumps([
            dict(of_graph, owner_status='RUNNING', waits='owner'),
            dict(of_graph, owner_status='MERGED', came_in=[{'task': 'graph', 'commit': '1a2b3c4d5e6f'}, {'task': None, 'commit': '0f'},
                                                           {'task': 'graph'}, 'nothing']),
            dict(of_graph, owner_status='PENDING', waits='rain', came_in={'task': 'graph'})]))
        self.assertEqual(self.read()[1]['page']['decision']['outside'], [
            dict(of_graph, owner_status='RUNNING', waits='owner'),
            dict(of_graph, owner_status='MERGED', came_in=[dict(task='graph', commit='1a2b3c4d5e6f'), dict(task=None, commit='0f')]),
            dict(of_graph, owner_status='PENDING')])

    def test_a_task_that_waits_for_the_work_of_another_asks_nobody(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: plan\nThe review wants a change elsewhere.\n')
        F.write(self.plan / 'tasks/page/escalation.stop', '2\topus:high\n')
        F.write(self.plan / 'tasks/graph/status', 'RUNNING\n')
        of_graph = dict(path='src/graph.py', owner='graph', owner_status='RUNNING')
        came = dict(path='src/server.py', owner='server', owner_status='MERGED', came_in=[dict(task='server', commit='1a2b3c4d5e6f')])

        def page(*files):
            F.write(self.plan / 'tasks/page/outside.json', json.dumps(files))
            listed = {task['id']: task['status'] for task in summarize(self.plan)['task_statuses']}
            task = self.read()[1]['page']
            self.assertEqual(listed['page'], task['status'])
            self.assertNotIn('awaits', task)
            return task
        waits = page(dict(of_graph, waits='owner'), dict(of_graph, path='docs/graph.md', waits='owner'), came)
        self.assertEqual((waits['status'], waits['waiting']), ('AWAITING', dict(kind='owner', on=['graph'], stopped=[])))
        self.assertEqual((waits['decision']['reasons'], len(waits['decision']['outside'])), (['plan'], 3))      # one may decide before
        F.write(self.plan / 'tasks/graph/status', 'FAIL\n')
        self.assertEqual(page(dict(of_graph, waits='owner'))['waiting'], dict(kind='owner', on=['graph'], stopped=['graph']))
        # Nothing of it comes by itself: the owner starts after this task, has changed the file already, or is no task here.
        for files in ([dict(of_graph, waits='task')], [came], [dict(of_graph, owner='elsewhere', waits='owner')], []):
            self.assertEqual(page(*files)['status'], 'NEEDS_DECISION', files)
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: cap\n')     # the list is of an earlier stop
        self.assertEqual(page(dict(of_graph, waits='owner'))['status'], 'NEEDS_DECISION')

    def test_what_came_in_and_does_not_go_with_the_work_says_why(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: plan\nThe review wants a change elsewhere.\n')
        F.write(self.plan / 'tasks/page/overtaken.why', "it does not merge with this task's work, which changes src/page.py too\n")
        self.assertNotIn('unmerged', self.read()[1]['page']['decision'])        # of no file that the review asks for
        F.write(self.plan / 'tasks/page/outside.json', json.dumps([
            dict(path='src/graph.py', owner='graph', owner_status='MERGED', came_in=[dict(task='graph', commit='1a2b3c4d5e6f')])]))
        self.assertEqual(self.read()[1]['page']['decision']['unmerged'], "it does not merge with this task's work, which changes src/page.py too")

    def test_a_damaged_list_of_those_files_is_told_and_takes_nothing_else(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: plan\n')
        F.write(self.plan / 'tasks/page/outside.json', '{not json')
        data, tasks = self.read()
        self.assertNotIn('outside', tasks['page']['decision'])
        self.assertEqual(data['warnings'].count('tasks/page/outside.json: not JSON'), 1)

    def test_the_attempt_cap_without_a_plan_file_zero_and_a_bad_value(self):
        F.write(self.plan / 'tasks/page/decisions.tsv', F.tsv([(1760621000, 2, 'retry=3', '')]))
        for label, text, expected, warning in (('missing', None, 8, None), ('zero', '0\n', None, None),
                                               ('six', '6\n', 6, None), ('bad', 'many\n', 8, 'max_attempts: not an integer'),
                                               ('negative', '-2\n', 8, 'max_attempts: negative')):
            with self.subTest(label):
                if text is None:
                    (self.plan / 'max_attempts').unlink(missing_ok=True)
                else:
                    F.write(self.plan / 'max_attempts', text)
                data, tasks = self.read()
                self.assertEqual(tasks['graph']['attempt_cap'], expected)  # no decisions: the plan's cap alone
                self.assertEqual(tasks['page']['attempt_cap'], None if expected is None else expected + 3)
                self.assertEqual(data['warnings'], [warning] if warning else [])

    def test_a_retry_grant_counts_however_many_digits_it_has(self):
        F.write(self.plan / 'max_attempts', '6\n')
        # A grant this interpreter will not convert is no grant, and no reason to raise.
        # One it will convert counts, however many digits that is.
        huge = '9' * 5000
        try:
            huge_grant = int(huge)
        except ValueError:
            huge_grant = 0
        for choice, expected in (('retry=3', 9), ('retry=3 dwarf=opus', 9), ('dwarf=opus', 6), ('retry=1000000', 1000006), ('retry=0000003', 9),
                                 ('retry=' + huge, 6 + huge_grant)):
            with self.subTest(choice=choice[:12]):
                F.write(self.plan / 'tasks/page/decisions.tsv', F.tsv([(1760621000, 2, choice, 'extra attempts')]))
                _, tasks = self.read()
                self.assertEqual(tasks['page']['attempt_cap'], expected)

    def test_a_dependency_at_needs_decision_makes_its_dependent_wait_like_needs_input(self):
        F.write(self.plan / 'scheduler.live', {'pid': os.getpid()})
        waits = {}
        for status in ('NEEDS_INPUT', 'NEEDS_DECISION'):
            F.write(self.plan / 'tasks/page/status', status + '\n')
            _, tasks = self.read()
            waits[status] = tasks['graph']['waiting']
        self.assertEqual(waits['NEEDS_DECISION'], waits['NEEDS_INPUT'])
        self.assertEqual(waits['NEEDS_DECISION'], dict(kind='deps', on=['page'], stopped=[]))

    def test_the_export_leaves_the_decision_and_the_infra_detail_out_unless_texts_are_chosen(self):
        F.write(self.plan / 'tasks/page/status', 'NEEDS_DECISION\n')
        F.write(self.plan / 'tasks/page/decision.md', 'reasons: converging, cap\nPick the retry budget.\n')
        F.write(self.plan / 'tasks/graph/status', 'INFRA\n')
        F.write(self.plan / 'tasks/graph/infra.txt', 'class=capacity\ndetail=the provider said no\n')
        catalog = Catalog(plans=[self.plan], registry=False)
        key = run_key(self.plan)
        for texts in (False, True):
            with self.subTest(texts=texts):
                _, body = export.build(catalog, key, texts=texts)
                snapshot = re.search(r'<script type="application/json" id="forge-snapshot">(.*?)</script>',
                                     body.decode('utf-8'), re.DOTALL).group(1)
                tasks = {task['id']: task for task in json.loads(snapshot)['api'][f'/api/runs/{key}']['tasks']}
                self.assertEqual(tasks['page']['decision'], dict(reasons=['converging', 'cap'],
                                                                 text='Pick the retry budget.\n' if texts else None))
                self.assertEqual(tasks['graph']['infra'], dict(cause='capacity', stage=None, harness=None, model=None,
                                                               reset_at=None, retry_after=None,
                                                               detail='the provider said no' if texts else None,
                                                               needs_you=False, hint=None))


class SummaryExtensionTests(unittest.TestCase):
    """The fields the cloud, quick jump and notifications read from the run list."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.plan = Path(shutil.copytree(FIXTURE, Path(self.temp.name) / 'plan'))

    def test_tasks_carry_difficulty_and_a_capped_title(self):
        rows = (self.plan / 'tasks.tsv').read_text().splitlines()
        long = 'x' * 400
        rows = [r if r.startswith('#') or not r.startswith('graph\t') else '\t'.join(r.split('\t')[:6] + [long]) for r in rows]
        (self.plan / 'tasks.tsv').write_text('\n'.join(rows) + '\n')
        summary = summarize(self.plan)
        by_id = {t['id']: t for t in summary['task_statuses']}
        self.assertEqual(by_id['reader']['difficulty'], 'high')
        self.assertEqual(by_id['reader']['title'], 'Read plan dirs')
        self.assertEqual(len(by_id['graph']['title']), 161)
        self.assertTrue(by_id['graph']['title'].endswith('…'))
        json.dumps(summary, allow_nan=False)

    def test_models_by_role(self):
        summary = summarize(self.plan)
        self.assertEqual((summary['dwarf_models'], summary['qa_models']), (['astra', 'luna'], ['opus']))
        solo = summarize(SOLO)
        self.assertEqual((solo['dwarf_models'], solo['qa_models']), (['sol:high'], ['opus']))

    def test_created_is_the_start_and_never_moves_updated(self):
        for name, at in (('run_id', 1000), ('repo', 900), ('request.md', 990), ('tasks.tsv', 1100), ('goal.txt', 950)):
            os.utime(self.plan / name, (at, at))
        before = summarize(self.plan)
        self.assertEqual(before['created'], 900.0)
        # request.md is a start file summarize never reads: only `created` may stat it, never `updated`.
        os.utime(self.plan / 'request.md', (4000000000, 4000000000))
        after = summarize(self.plan)
        self.assertEqual((after['created'], after['updated']), (900.0, before['updated']))
        solo = Path(shutil.copytree(SOLO, Path(self.temp.name) / 'solo'))
        for name, at in (('prompt.md', 800), ('repo', 700), ('request.md', 750), ('goal.txt', 760)):
            os.utime(solo / name, (at, at))
        self.assertEqual(summarize(solo)['created'], 700.0)

    def test_worked_adds_up_the_commands_that_ended_and_never_moves_updated(self):
        os.utime(self.plan, (1000, 1000))
        before = summarize(self.plan)
        self.assertIsNone(before['worked'])
        for stem, end in (('run-4000000000', 4000000090), ('resume-4000003600', 4000003630), ('integrate-4000090000', 4000090002)):
            (self.plan / f'{stem}.log').write_text('')
            (self.plan / f'{stem}.done').write_text('0\n')
            os.utime(self.plan / f'{stem}.done', (end, end))
        (self.plan / 'resume-4000100000.log').write_text('')   # at work: it has not ended
        os.utime(self.plan, (1000, 1000))   # the folder itself changed, as the files in it did
        after = summarize(self.plan)
        self.assertEqual((after['worked'], after['updated']), (122.0, before['updated']))

    def test_a_run_of_a_terminal_that_the_app_takes_in_keeps_the_time_it_worked_there(self):
        (self.plan / 'integration.base').write_text('0' * 40 + '\n')
        for name, at in (('integration.base', 1000), ('tasks/page/merged', 1500), ('tasks/reader/merged', 1700),
                         ('verification.status', 1790), ('results.tsv', 1800)):
            (self.plan / name).write_text('x\n') if not (self.plan / name).exists() else None
            os.utime(self.plan / name, (at, at))
        self.assertIsNone(summarize(self.plan)['worked'])         # no command of its own yet: created and updated tell
        (self.plan / 'integrate-90000.log').write_text('')        # a day later, and at work
        self.assertEqual(summarize(self.plan)['worked'], 800.0)
        (self.plan / 'integrate-90000.done').write_text('0\n')
        os.utime(self.plan / 'integrate-90000.done', (90003, 90003))
        self.assertEqual(summarize(self.plan)['worked'], 803.0)
        # A run that the app began: what it left came after its first command.
        (self.plan / 'run-900.log').write_text('')
        (self.plan / 'run-900.done').write_text('0\n')
        os.utime(self.plan / 'run-900.done', (1801, 1801))
        self.assertEqual(summarize(self.plan)['worked'], 904.0)


class TaskSummaryTests(unittest.TestCase):
    """tasks/<id>/summary.json and summary.error, the stale rule, each task's override and the run's switch (#133 B).

    run_fixture's plan: reader and page are merged (their merged markers at T0+1300 and T0+950), graph is running with no
    attempts.tsv or qa.last, and docs failed. Every file the fixture writes is at MTIME (T0+5000) unless given a time.
    """

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.plan = F.make_plan(Path(temp.name) / 'p')
        self.fresh, self.old = 1760605010, 1760601000   # after every fixture file's mtime; before the attempts.tsv one

    def summary(self, task, generated, **fields):
        body = dict(text='Drew the graph.\n', sentence='Draws the graph.', model='sol:low', generated_at=generated,
                    inputs_hash='0' * 64, sources=[{'kind': 'attempt', 'ref': '1'}])
        body.update(fields)
        F.write(self.plan / 'tasks' / task / 'summary.json', body)

    def tasks(self):
        return {task['id']: task for task in detail(self.plan)['tasks']}

    def test_a_fresh_summary_with_an_error_reads_both(self):
        self.summary('graph', self.fresh)
        F.write(self.plan / 'tasks/graph/summary.error', 'the reply was not JSON\n')
        self.assertEqual(self.tasks()['graph']['summary'], {
            'text': 'Drew the graph.\n', 'sentence': 'Draws the graph.', 'model': 'sol:low', 'generated_at': 1760605010,
            'sources': [{'kind': 'attempt', 'ref': '1'}], 'stale': False, 'error': 'the reply was not JSON\n'})

    def test_a_summary_older_than_its_attempts_is_stale_and_its_sources_are_kept(self):
        self.summary('page', self.old, sources=[{'kind': 'attempt', 'ref': '1'},
                                                {'kind': 'finding', 'ref': '1:Empty state not localised'}])
        self.assertEqual(self.tasks()['page']['summary'], {
            'text': 'Drew the graph.\n', 'sentence': 'Draws the graph.', 'model': 'sol:low', 'generated_at': 1760601000,
            'sources': [{'kind': 'attempt', 'ref': '1'}, {'kind': 'finding', 'ref': '1:Empty state not localised'}],
            'stale': True, 'error': None})

    def test_stale_compares_whole_seconds(self):
        # The fixture's attempts.tsv is at 1760605000: a summary made in that second is not older than it.
        self.summary('reader', 1760605000)
        self.assertFalse(self.tasks()['reader']['summary']['stale'])
        self.summary('reader', 1760604999)
        self.assertTrue(self.tasks()['reader']['summary']['stale'])

    def test_a_merge_after_the_summary_makes_it_stale(self):
        for name in ('attempts.tsv', 'status', 'qa.last'):
            os.utime(self.plan / 'tasks/page' / name, (1760601000, 1760601000))
        F.set_merged_at(self.plan, 'page', 1760601300)
        self.summary('page', 1760601200)
        self.assertTrue(self.tasks()['page']['summary']['stale'])
        self.summary('page', 1760601400)
        self.assertFalse(self.tasks()['page']['summary']['stale'])

    def test_no_summary_json_is_null_even_with_an_error_file(self):
        F.write(self.plan / 'tasks/docs/summary.error', 'the model timed out\n')
        task = self.tasks()['docs']
        self.assertIsNone(task['summary'])
        self.assertIsNone(task['summaries_override'])

    def test_an_unreadable_or_incomplete_summary_is_null_and_warned(self):
        F.write(self.plan / 'tasks/page/summary.json', '[1, 2]\n')
        F.write(self.plan / 'tasks/graph/summary.json', {'text': 'no time', 'sentence': None})
        data = detail(self.plan)
        tasks = {task['id']: task for task in data['tasks']}
        self.assertEqual((tasks['page']['summary'], tasks['graph']['summary']), (None, None))
        self.assertEqual(data['warnings'], ['tasks/page/summary.json: not a JSON object',
                                            'tasks/graph/summary.json: not a summary (needs text and generated_at)'])

    def test_sources_keep_only_attempt_and_finding_refs_that_are_strings(self):
        self.summary('graph', self.fresh, sources=[{'kind': 'attempt', 'ref': '1'}, {'kind': 'bogus', 'ref': 'x'},
                                                   'junk', {'kind': 'finding', 'ref': 3},
                                                   {'kind': 'finding', 'ref': '2:Late'}])
        self.assertEqual(self.tasks()['graph']['summary']['sources'],
                         [{'kind': 'attempt', 'ref': '1'}, {'kind': 'finding', 'ref': '2:Late'}])

    def test_text_and_sentence_are_capped_like_the_other_texts(self):
        self.summary('graph', self.fresh, text='x' * 20001, sentence='y' * 20000)
        summary = self.tasks()['graph']['summary']
        self.assertEqual((len(summary['text']), summary['text'][-1]), (20001, '…'))
        self.assertEqual(summary['sentence'], 'y' * 20000)  # at the cap, not over it
        self.assertIn('tasks/graph/summary.text', detail(self.plan)['truncated'])

    def test_steer_messages_waiting_and_given_to_an_attempt(self):
        # #134: forge control steer's queue, and the messages an attempt was given (reader has attempts 1 and 2)
        line = lambda text, actor='ui', at=1760605000.0: json.dumps(dict(at=at, actor=actor, text=text, sha256='ab', chars=len(text)))
        (self.plan / 'tasks/graph/steer.jsonl').write_text(line('Keep the API.') + '\nnot json\n' + line('x' * 9000, 'cli') + '\n')
        (self.plan / 'tasks/reader/steered.2.jsonl').write_text(line('Use the parser.', 'cli') + '\n')
        tasks = self.tasks()
        waiting = tasks['graph']['steer_waiting']
        self.assertEqual([(m['actor'], m['chars'], len(m['text'])) for m in waiting], [('ui', 13, 13), ('cli', 9000, 8001)])
        self.assertEqual(waiting[0]['text'], 'Keep the API.')
        self.assertEqual(tasks['docs']['steer_waiting'], [])
        steered = {item['attempt']: item['steered'] for item in tasks['reader']['trail']}
        self.assertEqual(steered[1], [])
        self.assertEqual(steered[2], [{'actor': 'cli', 'at': 1760605000.0, 'chars': 15}])
        self.assertEqual((tasks['graph']['steer_live'], tasks['graph']['steer_sending']), (None, []))

    def test_live_steering_names_the_attempt_and_the_messages_being_sent(self):
        # #252: steer.live names a live feeder; one whose process is gone is not live. Live messages are marked.
        F.write(self.plan / 'tasks/graph/steer.live', json.dumps(dict(attempt=2, pid=os.getpid())) + '\n')
        F.write(self.plan / 'tasks/graph/steer.inbox.jsonl', json.dumps(dict(at=1.0, actor='ui', text='Now.', chars=4)) + '\n')
        F.write(self.plan / 'tasks/reader/steered.2.jsonl', json.dumps(dict(at=2.0, actor='ui', text='Live.', chars=5, mode='live')) + '\n')
        F.write(self.plan / 'tasks/docs/steer.live', json.dumps(dict(attempt=1, pid=2 ** 22 + 12345)) + '\n')
        tasks = self.tasks()
        self.assertEqual(tasks['graph']['steer_live'], 2)
        self.assertEqual(tasks['graph']['steer_sending'], [{'actor': 'ui', 'at': 1.0, 'chars': 4, 'text': 'Now.'}])
        self.assertIsNone(tasks['docs']['steer_live'])
        steered = {item['attempt']: item['steered'] for item in tasks['reader']['trail']}
        self.assertEqual(steered[2], [{'actor': 'ui', 'at': 2.0, 'chars': 5, 'mode': 'live'}])

    def test_the_override_is_on_off_or_null(self):
        F.write(self.plan / 'tasks/reader/summaries', 'off\n')
        F.write(self.plan / 'tasks/page/summaries', 'on\n')
        F.write(self.plan / 'tasks/graph/summaries', 'maybe\n')
        tasks = self.tasks()   # graph's 'maybe' is not a mode; docs and server have no file
        self.assertEqual([tasks[name]['summaries_override'] for name in ('reader', 'page', 'graph', 'docs', 'server')],
                         ['off', 'on', None, None, None])

    def test_the_run_switch_is_its_mode_and_model(self):
        self.assertEqual(detail(self.plan)['summaries'], {'mode': 'off', 'model': None})
        F.write(self.plan / 'summaries', 'on\n')
        F.write(self.plan / 'summaries_model', 'sol:low\n')
        self.assertEqual(detail(self.plan)['summaries'], {'mode': 'on', 'model': 'sol:low'})
        F.write(self.plan / 'summaries', 'off\n')
        self.assertEqual(detail(self.plan)['summaries'], {'mode': 'off', 'model': 'sol:low'})

    def test_a_solo_run_has_no_summaries(self):
        data = detail(SOLO)
        self.assertIsNone(data['summaries'])
        self.assertEqual((data['tasks'][0]['summary'], data['tasks'][0]['summaries_override']), (None, None))
        json.dumps(data, allow_nan=False)


class BriefTests(unittest.TestCase):
    """RunDetail.brief counts, and each task's questions with state and answer, plus parked and late (#135).

    Expected values are written out here, not derived from the reader. reader has one answered question,
    one open question and one late answer; page has two open questions, one of them must_answer; graph has
    only a parked question. open is 3 and flagged is 1: the parked must_answer question is not counted.
    """

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.plan = F.make_plan(Path(temp.name) / 'p')
        F.write(self.plan / 'brief', 'gated\n')
        F.write(self.plan / 'tasks/reader/brief.json', {
            'questions': [
                {'id': 'q1', 'text': 'Which reader?', 'why': 'two modules', 'options': ['a', 1, 'b'],
                 'default': 'a', 'scope': 'task', 'must_answer': True},
                {'id': 'q2', 'text': 'x' * 20001, 'why': 'w' * 20001, 'options': ['yes'],
                 'default': 'yes', 'must_answer': False, 'possibly_stale': True},
                {'id': 'q3', 'text': 'Ship it?', 'why': 'timing', 'options': [],
                 'default': '', 'must_answer': True},
                {'text': 'nameless'},
            ],
            'model': 'sol', 'generated_at': 1760600000})
        F.write(self.plan / 'tasks/reader/brief.answers.json', {
            'q1': {'text': 'the ui reader', 'actor': 'ui', 't': 1760600100}})
        F.write(self.plan / 'tasks/reader/brief.late.json', {
            'q3': {'text': 'too late', 'actor': 'cli', 't': 1760600200},
            'q1': {'text': 'ignored late', 'actor': 'ui', 't': 1760600300}})
        F.write(self.plan / 'tasks/reader/brief.parked.json', {
            'questions': [
                {'id': 'q4', 'text': 'Whole plan?', 'why': 'scope', 'options': ['now', 'later'],
                 'default': 'later', 'scope': 'plan', 'must_answer': True},
            ],
            'model': 'sol', 'generated_at': 1760600000})
        F.write(self.plan / 'tasks/page/brief.json', {
            'questions': [
                {'id': 'q1', 'text': 'Layout?', 'why': 'css', 'options': ['grid'],
                 'default': 'grid', 'must_answer': True},
                {'id': 'q2', 'text': 'Color?', 'why': 'theme', 'must_answer': False},
            ]})
        F.write(self.plan / 'tasks/graph/brief.parked.json', {
            'questions': [
                {'id': 'q9', 'text': 'Across the wave?', 'why': 'overlap', 'options': ['hold'],
                 'default': 'hold', 'scope': 'wave', 'must_answer': True},
            ]})

    def loaded(self):
        data = detail(self.plan)
        return data, {task['id']: task for task in data['tasks']}

    def test_question_states_are_answered_open_or_late(self):
        data, tasks = self.loaded()
        self.assertEqual(tasks['reader']['brief']['questions'], [
            {'id': 'q1', 'text': 'Which reader?', 'why': 'two modules', 'options': ['a', 'b'],
             'default': 'a', 'must_answer': True, 'possibly_stale': False,
             'state': 'answered', 'answer': 'the ui reader'},
            {'id': 'q2', 'text': 'x' * 20000 + '…', 'why': 'w' * 20000 + '…', 'options': ['yes'],
             'default': 'yes', 'must_answer': False, 'possibly_stale': True,
             'state': 'open', 'answer': None},
            {'id': 'q3', 'text': 'Ship it?', 'why': 'timing', 'options': [],
             'default': '', 'must_answer': True, 'possibly_stale': False,
             'state': 'late', 'answer': 'too late'},
        ])
        # q1 is in the late file too; the answer recorded before the start is the one the question shows.
        self.assertEqual(tasks['reader']['brief']['late'], [
            {'id': 'q3', 'text': 'too late', 'actor': 'cli', 't': 1760600200},
            {'id': 'q1', 'text': 'ignored late', 'actor': 'ui', 't': 1760600300},
        ])
        self.assertEqual([item for item in data['truncated'] if item.startswith('tasks/reader/brief/')],
                         ['tasks/reader/brief/q2.text', 'tasks/reader/brief/q2.why'])
        self.assertIn('tasks/reader/brief.json: 1 question skipped', data['warnings'])
        self.assertEqual(tasks['page']['brief']['questions'], [
            {'id': 'q1', 'text': 'Layout?', 'why': 'css', 'options': ['grid'],
             'default': 'grid', 'must_answer': True, 'possibly_stale': False,
             'state': 'open', 'answer': None},
            {'id': 'q2', 'text': 'Color?', 'why': 'theme', 'options': [],
             'default': None, 'must_answer': False, 'possibly_stale': False,
             'state': 'open', 'answer': None},
        ])
        self.assertEqual((tasks['page']['brief']['parked'], tasks['page']['brief']['late']), ([], []))
        json.dumps(data, allow_nan=False)

    def test_parked_questions_keep_their_scope(self):
        _, tasks = self.loaded()
        self.assertEqual(tasks['reader']['brief']['parked'], [
            {'id': 'q4', 'text': 'Whole plan?', 'why': 'scope', 'options': ['now', 'later'],
             'default': 'later', 'scope': 'plan', 'must_answer': True, 'possibly_stale': False,
             'group': None, 'answer': None},
        ])
        self.assertEqual(tasks['graph']['brief'], {
            'questions': [],
            'parked': [{'id': 'q9', 'text': 'Across the wave?', 'why': 'overlap', 'options': ['hold'],
                        'default': 'hold', 'scope': 'wave', 'must_answer': True, 'possibly_stale': False,
                        'group': None, 'answer': None}],
            'late': [],
        })
        self.assertIsNone(tasks['docs']['brief'])
        self.assertIsNone(tasks['server']['brief'])

    def test_run_counts_open_questions_and_open_must_answer_ones(self):
        data, _ = self.loaded()
        self.assertEqual(data['brief'], {'level': 'gated', 'open': 3, 'flagged': 1})
        for level in ('advisory', 'strict'):
            F.write(self.plan / 'brief', level + '\n')
            self.assertEqual(detail(self.plan)['brief'], {'level': level, 'open': 3, 'flagged': 1}, level)

    def test_null_when_brief_is_off(self):
        for level in ('off', 'nope', ''):
            F.write(self.plan / 'brief', level + '\n')
            data = detail(self.plan)
            self.assertIsNone(data['brief'], repr(level))
            self.assertNotIn('proposals', data, repr(level))
            self.assertTrue(all(task['brief'] is None for task in data['tasks']), repr(level))
            self.assertTrue(all('affected' not in task for task in data['tasks']), repr(level))
        (self.plan / 'brief').unlink()
        data = detail(self.plan)
        self.assertIsNone(data['brief'])
        self.assertNotIn('proposals', data)
        self.assertIsNone({task['id']: task for task in data['tasks']}['reader']['brief'])
        solo = detail(SOLO)
        self.assertIsNone(solo['brief'])
        self.assertNotIn('proposals', solo)
        self.assertIsNone(solo['tasks'][0]['brief'])
        self.assertNotIn('affected', solo['tasks'][0])

    def test_proposals_and_affected_only_while_brief_is_on(self):
        # A plan that never had brief stays byte-identical across two reads, and gains neither key.
        untouched = json.dumps(detail(FIXTURE), sort_keys=True)
        self.assertEqual(untouched, json.dumps(detail(FIXTURE), sort_keys=True))
        parsed = json.loads(untouched)
        self.assertNotIn('proposals', parsed)
        self.assertTrue(all('affected' not in task for task in parsed['tasks']))

        data, tasks = self.loaded()
        self.assertEqual(data['proposals'], [])
        self.assertTrue(all('affected' not in task for task in tasks.values()))

        # Files for the feature must not change a brief-off run, apart from `updated` (the dirs are stat'd).
        # server has no task dir in the fixture. Create it first: the reader names a branch from the dir
        # itself, and the marker file must not be what brings that dir into existence.
        (self.plan / 'brief').unlink()
        (self.plan / 'tasks/server').mkdir(parents=True, exist_ok=True)
        off = detail(self.plan)
        self._write_feature_files()
        again = detail(self.plan)

        def stable(body):
            copy = dict(body)
            copy.pop('updated', None)
            return json.dumps(copy, sort_keys=True)

        self.assertEqual(stable(off), stable(again))
        self.assertNotIn('proposals', again)
        self.assertTrue(all('affected' not in task for task in again['tasks']))
        self.assertFalse(any(item.startswith('proposals/') or 'brief.affected' in item for item in again['warnings']))

        F.write(self.plan / 'brief', 'gated\n')
        data, tasks = self.loaded()
        digest = 'ab' * 32
        diff = '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-PROPOSAL-DIFF-SECRET\n'
        self.assertEqual(data['proposals'], [
            {'pid': 'p1', 'scope': 'wave', 'group': 'ship', 'task': 'reader', 'qid': 'q4',
             'summary': 'PROPOSAL-SUMMARY-SECRET', 'state': 'proposed', 'reason': None,
             'created': '2026-01-01T00:00:00Z', 'hash': digest, 'diff': diff, 'truncated': False},
            {'pid': 'p2', 'scope': 'plan', 'group': None, 'task': 'page', 'qid': 'q2',
             'summary': 'split the page', 'state': 'refused', 'reason': 'PROPOSAL-REASON-SECRET',
             'created': '2026-01-02T00:00:00Z', 'hash': 'fff', 'diff': 'not a hunk\n', 'truncated': False},
            {'pid': 'p10', 'scope': 'wave', 'group': 'ship', 'task': 'reader', 'qid': 'q4',
             'summary': 'long', 'state': 'approved', 'reason': None,
             'created': '2026-01-03T00:00:00Z', 'hash': 'abc', 'diff': 'd' * 20000 + '…', 'truncated': True},
        ])
        self.assertNotIn('…', digest)
        self.assertTrue(all('answer' not in item for item in data['proposals']))
        self.assertNotIn('SHOULD-NOT-APPEAR', json.dumps(data['proposals']))
        self.assertIn('proposals/p10/diff', data['truncated'])
        self.assertIn('proposals/p2/proposal.json: pid does not match the directory', data['warnings'])
        self.assertEqual(tasks['reader']['affected'], {'pid': 'p1', 'reason': 'c' * 500 + '…', 'flag_only': False})
        self.assertIn('tasks/reader/brief.affected.reason', data['truncated'])
        self.assertEqual(tasks['page']['affected'], {'pid': 'p3', 'reason': 'added', 'flag_only': True})
        self.assertEqual(tasks['docs']['affected'], {'pid': 'p1', 'reason': 'dependent', 'flag_only': False})
        self.assertIsNone(tasks['docs']['brief'])
        self.assertNotIn('affected', tasks['graph'])
        self.assertNotIn('affected', tasks['server'])
        self.assertIn('tasks/graph/brief.affected: not an affected marker', data['warnings'])
        self.assertIn('tasks/server/brief.affected: not a JSON object', data['warnings'])
        parked = tasks['reader']['brief']['parked'][0]
        self.assertEqual(parked['group'], 'ship')
        self.assertEqual(parked['answer'], 'do it now')
        self.assertEqual(parked['scope'], 'plan')

        catalog = Catalog(plans=[self.plan], registry=False)
        key = run_key(self.plan)
        _, body = export.build(catalog, key, texts=False)
        snapshot = json.loads(re.search(
            r'<script type="application/json" id="forge-snapshot">(.*?)</script>',
            body.decode('utf-8'), re.DOTALL).group(1))
        run = snapshot['api'][f'/api/runs/{key}']
        proposal = run['proposals'][0]
        self.assertEqual(proposal['pid'], 'p1')
        self.assertEqual(proposal['state'], 'proposed')
        self.assertEqual(proposal['hash'], digest)
        self.assertIs(proposal['truncated'], False)
        for field in ('summary', 'diff', 'reason'):
            self.assertIsNone(proposal[field], field)
        html = body.decode('utf-8')
        self.assertNotIn('PROPOSAL-SUMMARY-SECRET', html)
        self.assertNotIn('PROPOSAL-DIFF-SECRET', html)
        self.assertNotIn('PROPOSAL-REASON-SECRET', html)
        self.assertEqual(run['proposals'][1]['reason'], None)

    def _write_feature_files(self):
        F.write(self.plan / 'tasks/reader/brief.parked.json', {
            'questions': [
                {'id': 'q4', 'text': 'Whole plan?', 'why': 'scope', 'options': ['now', 'later'],
                 'default': 'later', 'scope': 'plan', 'group': 'ship', 'must_answer': True},
            ]})
        F.write(self.plan / 'tasks/reader/brief.parked.answers.json', {
            'q4': {'text': 'do it now', 'actor': 'ui', 't': 1}})
        F.write(self.plan / 'tasks/reader/brief.affected', {'pid': 'p1', 'reason': 'c' * 501, 't': '2026-01-01T00:00:00Z'})
        F.write(self.plan / 'tasks/page/brief.affected', {'pid': 'p3', 'reason': 'added', 'flag_only': True, 't': 1})
        F.write(self.plan / 'tasks/docs/brief.affected', {'pid': 'p1', 'reason': 'dependent', 't': 't'})
        F.write(self.plan / 'tasks/graph/brief.affected', {'pid': '', 'reason': 'x'})
        F.write(self.plan / 'tasks/server/brief.affected', [])
        F.write(self.plan / 'proposals/p1/proposal.json', {
            'pid': 'p1', 'scope': 'wave', 'group': 'ship', 'task': 'reader', 'qid': 'q4',
            'answer': 'do it now', 'summary': 'PROPOSAL-SUMMARY-SECRET', 'changes': [],
            'state': 'proposed', 'reason': None, 'created': '2026-01-01T00:00:00Z', 'actor': 'ui'})
        F.write(self.plan / 'proposals/p1/diff.patch', '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-PROPOSAL-DIFF-SECRET\n')
        F.write(self.plan / 'proposals/p1/hash', 'ab' * 32 + '\n')
        F.write(self.plan / 'proposals/p2/proposal.json', {
            'pid': 'p9', 'scope': 'plan', 'group': None, 'task': 'page', 'qid': 'q2',
            'answer': 'hidden', 'summary': 'split the page', 'state': 'refused',
            'reason': 'PROPOSAL-REASON-SECRET', 'created': '2026-01-02T00:00:00Z', 'actor': 'ui'})
        F.write(self.plan / 'proposals/p2/diff.patch', 'not a hunk\n')
        F.write(self.plan / 'proposals/p2/hash', 'fff\n')
        F.write(self.plan / 'proposals/p10/proposal.json', {
            'pid': 'p10', 'scope': 'wave', 'group': 'ship', 'task': 'reader', 'qid': 'q4',
            'summary': 'long', 'state': 'approved', 'reason': None, 'created': '2026-01-03T00:00:00Z'})
        F.write(self.plan / 'proposals/p10/diff.patch', 'd' * 20001)
        F.write(self.plan / 'proposals/p10/hash', 'abc\n')
        F.write(self.plan / 'proposals/p0/proposal.json', {'pid': 'p0', 'summary': 'SHOULD-NOT-APPEAR', 'state': 'proposed'})
        F.write(self.plan / 'proposals/extra/proposal.json', {'pid': 'extra', 'summary': 'SHOULD-NOT-APPEAR', 'state': 'proposed'})
        F.write(self.plan / 'proposals/notes.txt', 'nope\n')

    def test_the_export_leaves_brief_prose_and_answers_out_unless_texts_are_chosen(self):
        # why, options, default and answer are not in the export's global text keys. `text` is.
        # Scope, state and the run counts are not prose and stay when texts are left out.
        catalog = Catalog(plans=[self.plan], registry=False)
        key = run_key(self.plan)
        for texts in (False, True):
            with self.subTest(texts=texts):
                _, body = export.build(catalog, key, texts=texts)
                html = body.decode('utf-8')
                snapshot = json.loads(re.search(
                    r'<script type="application/json" id="forge-snapshot">(.*?)</script>', html, re.DOTALL).group(1))
                run = snapshot['api'][f'/api/runs/{key}']
                tasks = {task['id']: task for task in run['tasks']}
                question = tasks['reader']['brief']['questions'][0]
                parked = tasks['reader']['brief']['parked'][0]
                late = tasks['reader']['brief']['late'][0]
                self.assertEqual(run['brief'], {'level': 'gated', 'open': 3, 'flagged': 1})
                self.assertEqual(question['id'], 'q1')
                self.assertEqual(question['state'], 'answered')
                self.assertIs(question['must_answer'], True)
                self.assertEqual(parked['id'], 'q4')
                self.assertEqual(parked['scope'], 'plan')
                self.assertIs(parked['must_answer'], True)
                self.assertEqual((late['id'], late['actor'], late['t']), ('q3', 'cli', 1760600200))
                if texts:
                    self.assertEqual(question['text'], 'Which reader?')
                    self.assertEqual(question['why'], 'two modules')
                    self.assertEqual(question['options'], ['a', 'b'])
                    self.assertEqual(question['default'], 'a')
                    self.assertEqual(question['answer'], 'the ui reader')
                    self.assertEqual(parked['text'], 'Whole plan?')
                    self.assertEqual(parked['why'], 'scope')
                    self.assertEqual(parked['options'], ['now', 'later'])
                    self.assertEqual(parked['default'], 'later')
                    self.assertEqual(late['text'], 'too late')
                    self.assertIn('the ui reader', html)
                else:
                    for field in ('text', 'why', 'options', 'default', 'answer'):
                        self.assertIsNone(question[field], field)
                    for field in ('text', 'why', 'options', 'default'):
                        self.assertIsNone(parked[field], field)
                    self.assertIsNone(late['text'])
                    self.assertNotIn('the ui reader', html)
                    self.assertNotIn('two modules', html)
                    self.assertNotIn('Whole plan?', html)


class BriefWaitTests(unittest.TestCase):
    """RunDetail task.waiting `brief`: a gated plan holds a task for your answer, from the same files the scheduler reads."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.plan = Path(temp.name) / 'plan'
        F.write(self.plan / 'run_id', 'brief\n')
        rows = [('a', '-'), ('b', '-'), ('c', 'a')]
        F.write(self.plan / 'tasks.tsv', ''.join(f'{i}\t{d}\tlow\tf_{i}\tluna\topus\t{i}\n' for i, d in rows))
        for ident, _ in rows:
            F.write(self.plan / f'tasks/{ident}/status', 'PENDING\n')
        F.write(self.plan / 'scheduler.live', {'pid': os.getpid()})
        F.write(self.plan / 'brief', 'gated\n')
        ask = lambda *ids: {'questions': [{'id': q, 'text': q, 'default': 'x', 'must_answer': True} for q in ids]}
        F.write(self.plan / 'tasks/a/brief.json', ask('q1', 'q2'))
        F.write(self.plan / 'tasks/b/brief.json', {'questions': [{'id': 'q1', 'text': 't', 'default': 'x', 'must_answer': False}]})

    def waiting(self):
        return {t['id']: t['waiting'] for t in detail(self.plan)['tasks']}

    def test_the_unanswered_must_answer_questions_hold_a_task(self):
        waiting = self.waiting()
        self.assertEqual(waiting['a'], {'kind': 'brief', 'questions': ['q1', 'q2']})
        self.assertEqual(waiting['b'], {'kind': 'next'})                       # a question it may skip holds nothing
        self.assertEqual(waiting['c'], {'kind': 'deps', 'on': ['a'], 'stopped': []})

    def test_an_answer_lifts_the_wait_for_that_question_only(self):
        F.write(self.plan / 'tasks/a/brief.answers.json', {'q1': {'text': 'yes'}})
        self.assertEqual(self.waiting()['a'], {'kind': 'brief', 'questions': ['q2']})
        F.write(self.plan / 'tasks/a/brief.answers.json', {'q1': {'text': 'yes'}, 'q2': {'text': 'no'}})
        self.assertEqual(self.waiting()['a'], {'kind': 'next'})

    def test_only_a_gated_plan_waits(self):
        for level in ('advisory', 'strict', 'off'):
            F.write(self.plan / 'brief', level + '\n')
            self.assertEqual(self.waiting()['a'], {'kind': 'next'}, level)

    def test_a_task_with_no_brief_waits_while_the_writer_runs(self):
        F.write(self.plan / 'brief.pid', f'{os.getpid()}\n')
        self.assertEqual(self.waiting()['b'], {'kind': 'next'})           # it has a brief.json
        (self.plan / 'tasks/b/brief.json').unlink()
        self.assertEqual(self.waiting()['b'], {'kind': 'brief', 'questions': []})
        F.write(self.plan / 'brief.pid', f'{2 ** 22 + 12345}\n')                # above any pid this machine hands out
        self.assertEqual(self.waiting()['b'], {'kind': 'next'})


class ControlChangeTests(unittest.TestCase):
    """A change made with `forge control` reaches the next poll of the run detail, which is what redraws Controls."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.plan = Path(shutil.copytree(FIXTURE, self.base / 'plan'))
        self.env = dict(os.environ, HOME=str(self.base / 'home'), XDG_CONFIG_HOME=str(self.base / 'config'),
                        FORGE_DATA_HOME=str(self.base / 'data'), FORGE_DATASET='off')

    def control(self, *args):
        script = Path(__file__).resolve().parents[2] / 'scripts' / 'forge-control.py'
        done = subprocess.run([sys.executable, str(script), *args], env=self.env, capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_a_task_threshold_set_from_the_cli_changes_the_next_poll(self):
        # After the first change control.lock and control.log exist: later ones only append to the log and write in the
        # task dir, so neither the run dir's mtime nor any file read for the detail moves.
        self.control('set', str(self.plan), 'qa-threshold', 'P2', '--task', 'page')
        self.assertTrue((self.plan / 'control.lock').is_file() and (self.plan / 'control.log').is_file())
        for path in [self.plan, *self.plan.rglob('*')]:
            os.utime(path, (1000, 1000))
        before = detail(self.plan)
        self.assertEqual(json.dumps(detail(self.plan)), json.dumps(before), 'nothing changed, nothing moves')
        self.control('set', str(self.plan), 'qa-threshold', 'P1', '--task', 'page')
        after = detail(self.plan)
        self.assertGreater(after['updated'], before['updated'])
        self.assertNotEqual(json.dumps(after), json.dumps(before))


if __name__ == '__main__':
    unittest.main()
