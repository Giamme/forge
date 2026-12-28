"""An implementer that hits its output limit before it replies is a failed attempt, not infrastructure (#277).

On the ArtifactsBench visual run, Mistral Large through opencode tried to write a whole page in one
tool call. Both attempts ended on `step_finish` reason `length` at 32000 output tokens, with no reply
and no file. forge called it infrastructure (`empty`), spent no attempt, waited on an infra budget of
0 and stopped with exit 8: no review, no escalation, no page. The model was working, so the attempt
failed: it is now sent back as FAIL (attempts.tsv `CUTOFF`), with no review and no noretry, and the
next attempt is told to write large files in parts. --retry-failed and the escalation policy count it
like any failed attempt. Reviewers and planners cut off the same way still stop as `empty`.

End-to-end cases drive forge-parallel.sh with the fake agent CLI from test_forge.py (its scenario
`cutoff`), through the fixture of test_retry_sources.py.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

import test_forge as fixtures
import test_retry_sources as retry_fixtures

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def jsonl(events):
    return ''.join(json.dumps(e) + '\n' for e in events)


OPENCODE_CUTOFF = jsonl([
    {'type': 'step_start', 'part': {}},
    {'type': 'tool_use', 'part': {'tool': 'bash', 'state': {'status': 'completed', 'input': {'command': 'ls'}}}},
    {'type': 'step_finish', 'part': {'reason': 'tool-calls', 'tokens': {'output': 40}}},
    {'type': 'step_start', 'part': {}},
    {'type': 'step_finish', 'part': {'reason': 'length', 'tokens': {'output': 32000}}},
])
CLAUDE_CUTOFF = jsonl([{'type': 'result', 'is_error': False, 'result': '', 'stop_reason': 'max_tokens'}])


class ClassifyTests(unittest.TestCase):
    runtime = load('forge_runtime_output_limit', 'forge-runtime.py')

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.log = Path(self.tmp.name) / 'dwarf.log'

    def klass(self, text, harness, role='dwarf', rc=0):
        self.log.write_text(text)
        hit = self.runtime.classify(str(self.log), harness, rc, '', role)
        return hit and hit[0]

    def cutoff(self, text, harness):
        self.log.write_text(text)
        return subprocess.run(['python3', str(SCRIPTS / 'forge-runtime.py'), 'cutoff', str(self.log), harness],
                              text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout.strip()

    def test_an_implementer_cut_off_is_not_infrastructure(self):
        self.assertIsNone(self.klass(OPENCODE_CUTOFF, 'opencode'))
        self.assertIsNone(self.klass(CLAUDE_CUTOFF, 'claude'))
        self.assertIsNone(self.klass(CLAUDE_CUTOFF, 'openclaude'))

    def test_a_reviewer_or_planner_cut_off_still_stops_as_empty(self):
        for role in ('qa', 'planner'):
            with self.subTest(role=role):
                self.assertEqual(self.klass(OPENCODE_CUTOFF, 'opencode', role), 'empty')
                self.assertEqual(self.klass(CLAUDE_CUTOFF, 'claude', role), 'empty')

    def test_an_empty_answer_with_another_stop_reason_is_still_empty(self):
        other = OPENCODE_CUTOFF.replace('"length"', '"stop"')
        self.assertEqual(self.klass(other, 'opencode'), 'empty')
        self.assertEqual(self.klass(CLAUDE_CUTOFF.replace('max_tokens', 'end_turn'), 'claude'), 'empty')

    def test_the_cutoff_command_names_the_limit_when_the_run_ended_on_it(self):
        self.assertEqual(self.cutoff(OPENCODE_CUTOFF, 'opencode'),
                         'opencode stopped its last step at the output limit (32000 output tokens) before it replied')
        self.assertIn('stop_reason max_tokens', self.cutoff(CLAUDE_CUTOFF, 'claude'))
        # Text before a tool call is what opencode keeps as its answer; the run was still cut off.
        narrated = jsonl([{'type': 'step_start', 'part': {}}, {'type': 'text', 'part': {'text': 'Looking first.'}}]) + OPENCODE_CUTOFF
        self.assertIn('output limit', self.cutoff(narrated, 'opencode'))
        self.assertEqual(self.cutoff(OPENCODE_CUTOFF.replace('"length"', '"stop"'), 'opencode'), '')
        self.assertEqual(self.cutoff(CLAUDE_CUTOFF.replace('max_tokens', 'end_turn'), 'claude'), '')
        self.assertEqual(self.cutoff('not json\n', 'opencode'), '')
        self.assertEqual(self.cutoff('', 'codex'), '')

    def test_a_cut_off_attempt_counts_toward_escalation(self):
        route = load('forge_route_output_limit', 'forge-route.py')
        rows = [(1, 'CUTOFF', 'sol'), (2, 'FAIL', 'sol')]
        self.assertEqual(route.failed_streak(rows, 'sol', {}), 2)


class RunTests(retry_fixtures.RunCase):
    def plan_with(self, dwarf):
        p = self.root / 'plan'; (p / 'tasks/a').mkdir(parents=True)
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\t%s\topus\tA\n' % dwarf)
        (p / 'tasks/a/prompt.md').write_text('Implement change. TASK_a')
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def test_a_cut_off_implementer_is_sent_back_and_its_retry_is_told_to_write_in_parts(self):
        p = self.plan_with('opus')
        self.scenario({'a.dwarf.1': {'no_edit': True, 'cutoff': True}, 'a.dwarf.2': {'content': 'done'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'dwarf', 'qa'])          # no review of the empty attempt
        self.assertEqual(self.statuses(p), ['CUTOFF', 'PASS'])
        self.assertIn('stopped at its output limit before it wrote anything', self.text(p, 'task.out'))
        self.assertEqual(self.text(p, 'retry_findings.source'), 'cutoff')
        self.assertEqual(self.text(p, 'retry_sources.tsv').split('\t')[:2], ['2', 'cutoff'])
        dwarf = self.text(p, 'dwarf.input')
        self.assertIn('## Your previous attempt hit its output limit before it wrote anything', dwarf)
        self.assertIn('Write large files in parts', dwarf)
        self.assertIn('Implement this task in the repository.', dwarf)    # nothing was found wrong: there was no work
        self.assertNotIn('Fix the findings above', dwarf)
        self.assertIn('stop_reason max_tokens', dwarf)
        self.assertFalse((p / 'tasks/a/cutoff.failed').exists())         # the retry's start removed it
        attempts = sorted((p / 'tasks/a/attempts').glob('dwarf-*'))
        self.assertTrue(any((a / 'dwarf.cutoff').exists() for a in attempts))

    def test_without_retries_it_is_a_failed_attempt_left_retryable_not_an_infra_pause(self):
        p = self.plan_with('opus')
        self.scenario({'a.dwarf.1': {'no_edit': True, 'cutoff': True}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.text(p, 'status'), 'FAIL')
        self.assertEqual(self.statuses(p), ['CUTOFF'])
        for absent in ('noretry', 'infra.txt', 'dwarf.infra'):
            self.assertFalse((p / 'tasks/a' / absent).exists(), absent)
        self.assertIn('Write large files in parts', self.text(p, 'cutoff.md'))
        self.scenario({'a.dwarf.*': {'content': 'done'}})
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.text(p, 'retry_findings.source'), 'cutoff')

    def test_an_opencode_implementer_on_the_length_stop(self):
        cli = self.bin / 'opencode'; cli.write_text(fixtures.FAKE); cli.chmod(0o755)
        p = self.plan_with('grok-4.6::opencode')
        self.scenario({'a.dwarf.1': {'no_edit': True, 'cutoff': True}, 'a.dwarf.2': {'content': 'done'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.statuses(p), ['CUTOFF', 'PASS'])
        self.assertIn('(32000 output tokens)', self.text(p, 'dwarf.input'))

    def test_a_second_cut_off_carries_the_review_findings_once_and_not_its_own_advice_twice(self):
        p = self.plan_with('opus')
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': retry_fixtures.FINDING},
                       'a.dwarf.2': {'no_edit': True, 'cutoff': True},
                       'a.dwarf.3': {'no_edit': True, 'cutoff': True},
                       'a.dwarf.4': {'content': 'done'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 3, '--escalate-after', 0)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.statuses(p), ['FAIL', 'CUTOFF', 'CUTOFF', 'PASS'])
        dwarf = self.text(p, 'dwarf.input')
        self.assertEqual(dwarf.count(retry_fixtures.FINDING), 1)
        self.assertEqual(dwarf.count('Write large files in parts'), 1)

    def test_cut_offs_count_toward_the_escalation_policy(self):
        # Three failed attempts on one model, two of them cut off: the policy stops, as for three FAILs.
        p = self.plan_with('opus')
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': retry_fixtures.FINDING},
                       'a.dwarf.2': {'no_edit': True, 'cutoff': True},
                       'a.dwarf.3': {'no_edit': True, 'cutoff': True}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 3)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.statuses(p), ['FAIL', 'CUTOFF', 'CUTOFF'])
        self.assertEqual(self.text(p, 'status'), 'NEEDS_DECISION')
        self.assertIn('failed 3 attempts on opus', r.stdout)


if __name__ == '__main__':
    unittest.main()
