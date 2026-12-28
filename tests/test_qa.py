import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import hashlib
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts' / 'forge-contract.py'


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / (name + '.py'))
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


contract = module('forge-contract')

# The wording the two prompt builders used before the contract existed. Kept here
# verbatim so a reworded sentence is a visible diff, not a silent behaviour change.
LEGACY_HEAD = (
    'The implementer was asked to do the task above. Review the diff below for correctness\n'
    'bugs: logic errors, broken edge cases, behaviour that does not match what was asked.\n'
    "Also say if it solved a different problem, or touched files outside the task's scope.\n")
LEGACY_FINDINGS = (
    'Report findings only — do not edit any file. For each finding give the file and line,\n'
    'what breaks, and a concrete input that triggers it. Mark each CONFIRMED if you traced\n'
    'it in the code, or PLAUSIBLE if you could not fully verify it.\n')
# The two lines every kind carries after the threshold clause (DESIGN.md, verbatim).
CHECKED = ('forge checks the verdict against your findings: a PASS that lists a blocking CONFIRMED finding '
           'is turned into FAIL. List only problems still present in the code under review; never list a '
           'fixed problem as a finding.')
# sha256 of `qa_text` for task and sweep at v0.18, before --kind group. Head does not depend on
# the threshold; each tail below is one threshold's bytes.
_V018 = {
    ('task', 'head', None): '9b3a73b4ef88fe595af6712f6023b52689c6a4e0584a24d6643a6d63a5d3d762',
    ('task', 'tail', 'P0'): '8ec7fdbcc9cc75293d010318923ea0d5ea9142424d82cd2d1784f3eb50b8e980',
    ('task', 'tail', 'P1'): '523cb9d4bca8189d654119deb756b750cda308ea47aa4cbe8d3838e00c34842e',
    ('task', 'tail', 'P2'): 'c9e76bdd8f1ff816c1bb6973217bdc801e053b8080fd74ff5dd57ed7e3148861',
    ('task', 'tail', 'P3'): 'aa93daf8f7cb372ee68c59d41bcbd1e9dd3a31393eb468762cb853cd905d1b2f',
    ('sweep', 'head', None): '0a29066017f00f61e3b188e28015b474b18513c2da8eb67d032b597bc6024720',
    ('sweep', 'tail', 'P0'): '8c6014a0889a5fc25bbd2b20a714745707cc069e8388156a8b37e4fe3a56d8af',
    ('sweep', 'tail', 'P1'): 'e55707aace075bb27e51a59382e297c561fb3dfd7afe28092e602be030dfb154',
    ('sweep', 'tail', 'P2'): 'f57bdce7fe43749169a129c117ed665cd3911dfa8b95242079b5fb4283e12e1f',
    ('sweep', 'tail', 'P3'): '6ca88a50b51ed9d9878f1c8a208283228ab14c7a15fec28e604eda2694207102',
}


def bullet(severity, status='CONFIRMED', where='a.py:1', what='breaks', tags=None):
    tags = tags if tags is not None else ('[%s]' % severity if severity else '') + '[%s]' % status
    return '- %s %s — %s (input x)' % (tags, where, what)


def decide(verdict, text, threshold=None):
    result = contract.gate(verdict, text, threshold)
    return result.decision, result.worst, result.n_confirmed, result.n_unlabelled, result.n_below


def run(*args):
    return subprocess.run([sys.executable, str(SCRIPT)] + [str(a) for a in args],
                          capture_output=True, text=True, encoding='utf-8')


class GateTableTests(unittest.TestCase):
    def reply(self, *severities, verdict='FAIL'):
        lines = [bullet(s, where='f%d.py:%d' % (i, i + 1)) for i, s in enumerate(severities)]
        return 'Findings:\n\n' + '\n'.join(lines) + '\n\nFORGE_VERDICT: ' + verdict + '\n'

    def test_boundaries(self):
        cases = [
            # threshold, severities of the CONFIRMED findings, decision, worst, n_below
            ('P2', ['P3'], 'accept', 'P3', 1),
            ('P2', ['P2'], 'keep', 'P2', 0),
            ('P2', ['P1', 'P3'], 'keep', 'P1', 1),
            ('P2', ['P3', 'P3'], 'accept', 'P3', 2),
            ('P1', ['P2'], 'accept', 'P2', 1),
            ('P0', ['P1'], 'accept', 'P1', 1),
            ('P0', ['P0'], 'keep', 'P0', 0),
            ('P3', ['P3'], 'keep', 'P3', 0),
            ('P1', ['P0', 'P2', 'P3'], 'keep', 'P0', 2),
        ]
        for threshold, severities, decision, worst, below in cases:
            with self.subTest(threshold=threshold, severities=severities):
                got = decide('FAIL', self.reply(*severities), threshold)
                self.assertEqual(got, (decision, worst, len(severities), 0, below))

    def test_both_ways(self):
        unstated = lambda severity: '- [%s] b.py:2 — breaks (input x)\n' % severity
        plausible = bullet('P0', status='PLAUSIBLE') + '\n'
        cases = [
            # verdict, threshold, reply, (decision, worst, n_confirmed, n_unlabelled, n_below)
            ('PASS', None, self.reply(verdict='PASS'), ('keep', '-', 0, 0, 0)),
            ('PASS', None, self.reply('P3', verdict='PASS'), ('keep', 'P3', 1, 0, 1)),
            ('PASS', None, self.reply('P2', verdict='PASS'), ('fail', 'P2', 1, 0, 0)),
            ('PASS', None, self.reply('P1', 'P3', verdict='PASS'), ('fail', 'P1', 2, 0, 1)),
            ('PASS', None, bullet(None) + '\n', ('fail', '-', 1, 1, 0)),
            ('PASS', None, unstated('P1'), ('fail', '-', 0, 1, 0)),
            ('PASS', 'P2', unstated('P3'), ('keep', '-', 0, 1, 0)),
            ('PASS', None, plausible, ('keep', '-', 0, 0, 0)),
            ('FAIL', None, self.reply('P3'), ('accept', 'P3', 1, 0, 1)),
            ('FAIL', 'P3', self.reply('P3'), ('keep', 'P3', 1, 0, 0)),
            ('PASS', 'P3', self.reply('P3', verdict='PASS'), ('fail', 'P3', 1, 0, 0)),
            ('PASS', 'none', self.reply('P3', verdict='PASS'), ('fail', 'P3', 1, 0, 0)),
            ('FAIL', 'None', self.reply('P3'), ('keep', 'P3', 1, 0, 0)),
            ('UNKNOWN', None, self.reply('P0', verdict='UNKNOWN'), ('keep', 'P0', 1, 0, 0)),
            ('UNKNOWN', 'P3', bullet(None) + '\n', ('keep', '-', 1, 1, 0)),
        ]
        for verdict, threshold, text, expected in cases:
            with self.subTest(verdict=verdict, threshold=threshold, text=text):
                self.assertEqual(decide(verdict, text, threshold), expected)

    def test_a_reviewers_word_on_its_tests(self):
        could_not = dict(status='could_not_run', reason='no deps')
        for name, line, expected in (
                ('ran', 'FORGE_TESTS: RAN', dict(status='ran', reason=None)),
                ('ran, with a count', 'FORGE_TESTS: RAN (3 passed)', dict(status='ran', reason='3 passed')),
                ('not needed', 'FORGE_TESTS: NOT NEEDED — docs only', dict(status='not_needed', reason='docs only')),
                ('partial', 'FORGE_TESTS: PARTIAL — typecheck:tests stopped after 5m',
                 dict(status='partial', reason='typecheck:tests stopped after 5m')),
                ('partial echoed after real partial',
                 'FORGE_TESTS: PARTIAL — typecheck stopped\n  FORGE_TESTS: PARTIAL — <what stopped or was skipped>',
                 dict(status='partial', reason='typecheck stopped')),
                ('a hyphen, CRLF', 'FORGE_TESTS: COULD NOT RUN - no deps\r', could_not),
                ('a colon', 'FORGE_TESTS: COULD NOT RUN: no deps', could_not),
                ('brackets', 'FORGE_TESTS: COULD NOT RUN (no deps)', could_not),
                ('two hyphens', 'FORGE_TESTS: COULD NOT RUN -- no deps', could_not),
                ('a tab', 'FORGE_TESTS:\tCOULD NOT RUN — no deps', could_not),
                ('bold', '**FORGE_TESTS: COULD NOT RUN — no deps**', could_not),
                ('indented as the prompt shows it', '  FORGE_TESTS: COULD NOT RUN — no deps', could_not),
                ('a bullet', '- FORGE_TESTS: COULD NOT RUN — no deps', could_not),
                ('the last one counts', 'FORGE_TESTS: COULD NOT RUN — x\nFORGE_TESTS: RAN', dict(status='ran', reason=None)),
                ('the prompt echoed after its own word', 'FORGE_TESTS: COULD NOT RUN — no deps\n  FORGE_TESTS: NOT NEEDED — why', could_not),
                ('another word', 'FORGE_TESTS: MAYBE', dict(status='unclear', reason='MAYBE')),
                ('ran with failed names', 'FORGE_TESTS: RAN — FAILED: test_one, test_two',
                 dict(status='ran', reason='FAILED: test_one, test_two')),
                ('the prompt echoed after FAILED',
                 'FORGE_TESTS: RAN — FAILED: test_one\n  FORGE_TESTS: RAN — FAILED: <names>',
                 dict(status='ran', reason='FAILED: test_one')),
                ('an older reply', 'all fine', None),
                ('quoted in prose', 'the form is `FORGE_TESTS: RAN`', None)):
            with self.subTest(name):
                self.assertEqual(contract.tests_report(line + '\nFORGE_VERDICT: PASS'), expected)

    def test_the_tests_line_is_asked_of_every_kind_and_is_never_a_finding(self):
        for kind in contract.KINDS:
            with self.subTest(kind):
                tail = contract.qa_text('tail', kind)
                self.assertIn('FORGE_TESTS: RAN — FAILED: <names>', tail)
                self.assertIn('FORGE_TESTS: PARTIAL — <what stopped or was skipped>', tail)
                self.assertIn('FORGE_TESTS: COULD NOT RUN', tail)
                self.assertIn('do not install anything', tail)     # report it, rather than hunt for dependencies
                self.assertIn('take priority over that 5-minute guideline', tail)
        uncapped = contract.qa_text('tail', 'task', test_minutes=0)
        self.assertIn('no separate test-minute cap', uncapped)
        self.assertNotIn('5 minutes', uncapped)
        raised = contract.qa_text('tail', 'task', test_minutes=15)
        self.assertIn('15 minutes', raised)
        self.assertIn('15-minute guideline', raised)
        reply = '- [P3][CONFIRMED] a.py:1 — x\n  more about x\nFORGE_TESTS: COULD NOT RUN — path/b.py:2 needs a display\nFORGE_VERDICT: PASS'
        findings = contract.parse_findings(reply)
        self.assertEqual(len(findings), 1)
        self.assertNotIn('display', findings[0].text)
        bold = contract.parse_findings('- [P3][CONFIRMED] a.py:1 — x\n**FORGE_TESTS: RAN**\nFORGE_VERDICT: PASS')
        self.assertNotIn('*', bold[0].text)
        failed_line = contract.parse_findings(
            '- [P3][CONFIRMED] a.py:1 — x\nFORGE_TESTS: RAN — FAILED: path/b.py:2\n'
            'FORGE_TESTS_FAILED: path/c.py:3\nFORGE_VERDICT: FAIL')
        self.assertEqual(len(failed_line), 1)
        self.assertNotIn('b.py', failed_line[0].text)
        self.assertNotIn('c.py', failed_line[0].text)

    def test_failing_tests_keep_fail_and_block_pass(self):
        # #171: a FAIL with only milder findings still stays FAIL when tests failed; none reported accepts as before.
        p3_reply = 'The three new tests fail: test_one, test_two.\n\n- [P3][CONFIRMED] a.py:1 — docstring nit\n\n'
        for line in ('FORGE_TESTS: RAN — FAILED: test_one, test_two',
                     '**FORGE_TESTS: RAN — FAILED: test_one**',
                     '- FORGE_TESTS: RAN -- FAILED: test_one\r',
                     'FORGE_TESTS: RAN — FAILED',
                     'FORGE_TESTS: FAILED — test_one',
                     'FORGE_TESTS: RAN\nFORGE_TESTS_FAILED: test_one, test_two',
                     'FORGE_TESTS_FAILED: test_one'):
            with self.subTest(line=line):
                self.assertTrue(contract.tests_failed(p3_reply + line + '\nFORGE_VERDICT: FAIL'))
                fail_res = contract.gate('FAIL', p3_reply + line + '\nFORGE_VERDICT: FAIL', 'P2')
                self.assertEqual((fail_res.decision, fail_res.reason), ('keep', 'tests'))
                pass_res = contract.gate('PASS', p3_reply + line + '\nFORGE_VERDICT: PASS', 'P2')
                self.assertEqual((pass_res.decision, pass_res.reason), ('fail', 'tests'))
        for ok_line in ('FORGE_TESTS: RAN',
                        'FORGE_TESTS: RAN (3 passed)',
                        'FORGE_TESTS: RAN — 2 tests that failed before this change now pass',
                        'FORGE_TESTS: RAN — FAILED: none',
                        'FORGE_TESTS: COULD NOT RUN — docker setup failed',
                        'FORGE_TESTS: NOT NEEDED — docs only',
                        '  FORGE_TESTS: RAN — FAILED: <names>',
                        'FORGE_TESTS_FAILED: <names>',
                        'The rule says `FORGE_TESTS: RAN — FAILED: test_one`.',
                        ''):
            with self.subTest(ok_line=ok_line):
                self.assertIsNone(contract.tests_failed(p3_reply + ok_line + '\nFORGE_VERDICT: FAIL'))
                acc = contract.gate('FAIL', p3_reply + ok_line + '\nFORGE_VERDICT: FAIL', 'P2')
                self.assertEqual((acc.decision, acc.reason), ('accept', '-'))
                self.assertEqual(decide('PASS', p3_reply + ok_line + '\nFORGE_VERDICT: PASS', 'P2'),
                                 ('keep', 'P3', 1, 0, 1))
        # Echoing the FAILED placeholder or a bare `  FORGE_TESTS: RAN` after a real failure keeps the block.
        after_echo = p3_reply + 'FORGE_TESTS: RAN — FAILED: test_one\n  FORGE_TESTS: RAN — FAILED: <names>\nFORGE_VERDICT: FAIL'
        self.assertEqual(decide('FAIL', after_echo, 'P2'), ('keep', 'P3', 1, 0, 1))
        after_ran = p3_reply + 'FORGE_TESTS: RAN — FAILED: test_one\n  FORGE_TESTS: RAN\nFORGE_VERDICT: FAIL'
        self.assertEqual(contract.tests_failed(after_ran), 'test_one')
        self.assertEqual(contract.gate('FAIL', after_ran, 'P2').decision, 'keep')
        # An UNSTATED mild finding plus failing tests reports reason `tests`, not `findings`.
        unstated_and_fail = '- [P3] a.py:1 — unstated\nFORGE_TESTS: RAN — FAILED: test_one\nFORGE_VERDICT: PASS\n'
        res = contract.gate('PASS', unstated_and_fail, 'P2')
        self.assertEqual((res.decision, res.worst, res.n_unlabelled, res.reason), ('fail', '-', 1, 'tests'))

    def test_default_is_p2_and_none_is_p3(self):
        self.assertEqual(contract.DEFAULT_THRESHOLD, 'P2')
        texts = [self.reply('P3'), self.reply('P2'), self.reply('P1', 'P3'), bullet(None) + '\n',
                 '- [P3] b.py:2 — x\n', '- [P2] b.py:2 — x\n', '']
        for verdict in ('PASS', 'FAIL', 'UNKNOWN'):
            for text in texts:
                with self.subTest(verdict=verdict, text=text):
                    self.assertEqual(contract.gate(verdict, text), contract.gate(verdict, text, 'P2'))
                    self.assertEqual(contract.gate(verdict, text, ''), contract.gate(verdict, text, 'P2'))
                    for none in ('none', 'NONE', ' None '):
                        self.assertEqual(contract.gate(verdict, text, none), contract.gate(verdict, text, 'P3'))

    def test_unlabelled_confirmed_always_blocks(self):
        self.assertEqual(decide('FAIL', bullet(None) + '\n', 'P0'), ('keep', '-', 1, 1, 0))
        mixed = bullet('P3') + '\n' + bullet(None, where='b.py:2') + '\n'
        self.assertEqual(decide('FAIL', mixed, 'P2'), ('keep', 'P3', 2, 1, 1))
        # A severity-looking token glued to a path or range is not a label.
        for first in ('- [CONFIRMED] src/P1/x.py:3 — breaks', '- [CONFIRMED] P1.py:3 — breaks',
                      '- [CONFIRMED] a.py:3 P1-P2 breaks', '- [CONFIRMED] a.py:3 — HP2 breaks'):
            with self.subTest(first=first):
                self.assertEqual(decide('FAIL', first + '\n', 'P0')[:2], ('keep', '-'))

    def test_severity_without_status_blocks(self):
        # Neither CONFIRMED nor PLAUSIBLE: ambiguous, so it can never be tolerated.
        text = bullet('P3') + '\n- [P3] b.py:2 — also breaks\n'
        self.assertEqual(decide('FAIL', text, 'P2'), ('keep', 'P3', 1, 1, 1))
        # Severity definitions have no file:line, so an echoed one is not a finding.
        self.assertEqual(decide('FAIL', bullet('P3') + '\n- P0: data loss\n', 'P2')[0], 'accept')

    def test_a_fail_with_no_confirmed_finding_stays_fail(self):
        plausible = '- [P3][PLAUSIBLE] a.py:1 — maybe breaks (input x)\n'
        self.assertEqual(decide('FAIL', plausible, 'P2'), ('keep', '-', 0, 0, 0))
        self.assertEqual(decide('FAIL', 'The change looks wrong.\n', 'P2'), ('keep', '-', 0, 0, 0))
        self.assertEqual(decide('FAIL', '', 'P2'), ('keep', '-', 0, 0, 0))

    def test_status_words(self):
        both = '- [P3][CONFIRMED][PLAUSIBLE] a.py:1 — traced most of it\n'
        self.assertEqual(decide('FAIL', both, 'P2'), ('accept', 'P3', 1, 0, 1))
        for prose in ('- [P1][PLAUSIBLE] a.py:1 — I have not confirmed this\n',
                      '- [P1][PLAUSIBLE] a.py:1 — NOT CONFIRMED, could not run it\n'):
            with self.subTest(prose=prose):
                self.assertEqual(decide('FAIL', prose, 'P2')[2], 0)
        self.assertEqual(decide('FAIL', '- [P3][Confirmed] a.py:1 — x\n', 'P2')[:3], ('accept', 'P3', 1))

    def test_verdict_other_than_fail_keeps(self):
        text = self.reply('P3')
        for verdict in ('PASS', 'UNKNOWN'):
            self.assertEqual(decide(verdict, text, 'P2'), ('keep', 'P3', 1, 0, 1))

    def test_label_forms_and_bullet_styles(self):
        forms = [
            '- [P3][CONFIRMED] a.py:1 — x', '* (P3) CONFIRMED a.py:1 — x',
            '1. **P3** CONFIRMED a.py:1 — x', '2) P3: CONFIRMED a.py:1 — x',
            '+ P3 - CONFIRMED a.py:1 — x', '- CONFIRMED P3 a.py:1 — x',
            '### [P3][CONFIRMED] a.py:1 — x', '**[P3][CONFIRMED]** a.py:1 — x',
            '| P3 | CONFIRMED | a.py:1 | x |', '> - [P3][CONFIRMED] a.py:1 — x',
        ]
        for form in forms:
            with self.subTest(form=form):
                self.assertEqual(decide('FAIL', 'Review:\n\n' + form + '\n', 'P2'), ('accept', 'P3', 1, 0, 1))
        self.assertEqual(decide('FAIL', '- [p3][CONFIRMED] a.py:1 — x\n', 'P2')[:2], ('keep', '-'))

    def test_multi_line_findings(self):
        text = ('- [P3][CONFIRMED] a.py:1 — first\n'
                '  continues on an indented line\n'
                '  - nested trigger: input 0\n'
                '\n'
                '  and a second paragraph of the same finding\n'
                '- [P1][PLAUSIBLE] b.py:2 — second\n'
                '  Status: CONFIRMED, stated on a continuation line\n')
        got = contract.parse_findings(text)
        self.assertEqual([(f.status, f.severity) for f in got], [('CONFIRMED', 3), ('CONFIRMED', 1)])
        self.assertIn('and a second paragraph', got[0].text)
        self.assertNotIn('b.py', got[0].text)
        # The status word may sit on a continuation line of its own bullet.
        later = '- [P3] a.py:1 — breaks\n  Status: CONFIRMED (traced)\n'
        self.assertEqual(decide('FAIL', later, 'P2'), ('accept', 'P3', 1, 0, 1))
        # A flush-left paragraph after a blank line is not part of the finding.
        summary = bullet('P3', status='PLAUSIBLE') + '\n\nSummary: CONFIRMED nothing.\n'
        self.assertEqual(decide('FAIL', summary, 'P2')[2], 0)
        nested = '- Findings:\n  - [P3][CONFIRMED] a.py:1 — x\n  - [P1][CONFIRMED] b.py:2 — y\n'
        self.assertEqual(decide('FAIL', nested, 'P2')[:4], ('keep', '-', 1, 1))

    def test_crlf_input(self):
        text = (bullet('P3') + '\r\n   continues\r\n\r\n' + bullet('P3', where='b.py:2') +
                '\r\n\r\nFORGE_VERDICT: FAIL\r\n')
        self.assertEqual(decide('FAIL', text, 'P2'), ('accept', 'P3', 2, 0, 2))
        self.assertNotIn('\r', contract.parse_findings(text)[0].text)
        self.assertEqual(decide('FAIL', text.replace('\r\n', '\r'), 'P2'), ('accept', 'P3', 2, 0, 2))

    def test_protocol_lines_are_not_findings(self):
        verdict = 'FORGE_VERDICT: FAIL — at least one CONFIRMED correctness bug\n'
        # Directly under a PLAUSIBLE bullet the verdict gloss must not turn it CONFIRMED.
        text = '- [P3][PLAUSIBLE] a.py:1 — maybe\n' + verdict
        self.assertEqual(decide('FAIL', text, 'P2'), ('keep', '-', 0, 0, 0))
        # Neither does a reviewer's own gloss, nor a learning note wedged under a bullet.
        gloss = 'FORGE_VERDICT: FAIL \u2014 one CONFIRMED P1 bug found\n'
        self.assertEqual(decide('FAIL', '- [P3][PLAUSIBLE] a.py:1 \u2014 maybe\n' + gloss, 'P2'), ('keep', '-', 0, 0, 0))
        note = 'FORGE_LEARNING: finding | CONFIRMED bugs hide in a.py [a.py]\n'
        for text in ('- [P3][PLAUSIBLE] a.py:1 \u2014 maybe\n' + note + gloss,
                     '- [P3][PLAUSIBLE] a.py:1 \u2014 maybe ' + note + gloss):
            self.assertEqual(decide('FAIL', text, 'P2'), ('keep', '-', 0, 0, 0))
        learning = 'FORGE_LEARNING: finding | CONFIRMED P0 data loss in a.py:9 [a.py]\n'
        text = bullet('P3') + '\n' + learning + 'FORGE_VERDICT: FAIL\n'
        self.assertEqual(decide('FAIL', text, 'P2'), ('accept', 'P3', 1, 0, 1))
        text = learning + bullet('P3') + '\n\n  FORGE_LEARNING: trap | P0 CONFIRMED\nFORGE_VERDICT: FAIL\n'
        self.assertEqual(decide('FAIL', text, 'P2'), ('accept', 'P3', 1, 0, 1))

    def test_a_retro_line_yields_the_same_findings(self):
        # The line names a CONFIRMED location. Left in the reply it would join the bullet
        # above it and turn that finding confirmed; stripped, the findings do not change.
        retro = ('FORGE_RETRO: {"type":"prompt","fixable_by":"forge",'
                 '"summary":"CONFIRMED P0 data loss in a.py:9","blocking":true}\n')
        bare = bullet('P3') + '\n'
        self.assertEqual(contract.parse_findings(bare + retro), contract.parse_findings(bare))
        reply = self.reply('P1', 'P3')
        # A line inserted above moves the later line numbers down. The findings do not.
        body = lambda findings: [finding._replace(line=None) for finding in findings]
        self.assertEqual(body(contract.parse_findings(retro + reply)), body(contract.parse_findings(reply)))
        self.assertEqual(contract.parse_findings(reply + retro), contract.parse_findings(reply))
        plausible = '- [P3][PLAUSIBLE] a.py:1 — maybe\n'
        self.assertEqual(decide('FAIL', plausible + retro, 'P2'), decide('FAIL', plausible, 'P2'))
        self.assertEqual(decide('FAIL', plausible + retro, 'P2'), ('keep', '-', 0, 0, 0))

    def test_echoed_contract_changes_nothing(self):
        echo = ''
        for kind in contract.KINDS:
            for threshold in (None, 'P0', 'P1', 'P2', 'P3'):
                echo += contract.qa_text('head', kind, threshold) + '\n'
                echo += contract.qa_text('tail', kind, threshold) + '\n'
        echo += contract.dwarf_text()
        self.assertEqual(contract.parse_findings(echo), [])
        # Re-wrapped and bulleted, as a reviewer restating its instructions might.
        rewrapped = ('- Mark each CONFIRMED if you traced it in the code, or PLAUSIBLE if you\n'
                     '  could not fully verify it.\n'
                     '- [P1][CONFIRMED] path/file.py:123 — what breaks (trigger input)\n'
                     '- [P0][CONFIRMED] path/file.py:123 — my own placeholder\n'
                     '- P0: data loss, security hole, crash or wrong result on the main path\n')
        self.assertEqual(contract.parse_findings(rewrapped), [])
        cases = [(self.reply('P3'), 'P2'), (self.reply('P1', 'P3'), 'P2'),
                 ('- [P3][PLAUSIBLE] a.py:1 — maybe\n', 'P2'), ('', 'P2'), (self.reply('P3'), None),
                 ('', 'P3'), (self.reply('P3'), 'none')]
        for verdict in ('FAIL', 'PASS'):
            for text, threshold in cases:
                with self.subTest(verdict=verdict, text=text, threshold=threshold):
                    alone = decide(verdict, text, threshold)
                    self.assertEqual(decide(verdict, echo + '\n' + text, threshold), alone)
                    self.assertEqual(decide(verdict, text + '\n' + echo, threshold), alone)
                    self.assertEqual(decide(verdict, rewrapped + text, threshold), alone)

    def test_a_quoted_verdict_check_is_not_a_finding(self):
        # The check lines say "CONFIRMED": quoted back, they must not become a blocking finding.
        first, rest = CHECKED.split(' List only')
        quotes = [CHECKED + '\n', '- ' + CHECKED + '\n', '> ' + CHECKED + '\n',
                  '- ' + first + '\n- List only' + rest + '\n',
                  '* forge checks the verdict against your findings: a PASS\n'
                  '  that lists a blocking CONFIRMED finding is turned into FAIL.\n',
                  '1. a PASS that lists a blocking CONFIRMED finding is turned into FAIL.\n']
        for quote in quotes:
            with self.subTest(quote=quote):
                self.assertEqual(contract.parse_findings('Noted:\n\n' + quote), [])
                self.assertEqual(decide('PASS', quote + '\nFORGE_VERDICT: PASS\n'), ('keep', '-', 0, 0, 0))

    def test_tolerated_findings_are_in_the_result(self):
        result = contract.gate('FAIL', self.reply('P3', 'P1'), 'P2')
        self.assertEqual([f.severity for f in result.tolerated], [3])


class RecapTests(unittest.TestCase):
    """#254: a retry round's recap of the last round is not a finding of this round."""

    E3 = ('**Verdict: PASS.** Both findings from the last round are fixed, and I found nothing new.\n\n'
          '**Previous findings**\n'
          '- **P1, surname match beating the flipped exact name (fixed).** It runs the name + dates step '
          '(`load_book.py:265-268`) first.\n'
          '- **P2, date filtering after a limited, leading-wildcard query (fixed).** `load_book.py:270` '
          'filters before the limit now.\n\n'
          'FORGE_VERDICT: PASS\n')

    def test_the_e3_recap_keeps_a_pass(self):
        self.assertEqual(contract.parse_findings(self.E3), [])
        self.assertEqual(decide('PASS', self.E3, 'P2'), ('keep', '-', 0, 0, 0))
        self.assertEqual(decide('PASS', self.E3, 'P3'), ('keep', '-', 0, 0, 0))

    def test_the_command_line_keeps_the_e3_pass(self):
        with tempfile.TemporaryDirectory() as tmp:
            qa = Path(tmp) / 'qa.last'
            qa.write_text(self.E3, encoding='utf-8')
            known = Path(tmp) / 'ki.md'
            res = run('gate', '--verdict', 'PASS', '--qa-last', qa, '--threshold', 'P2', '--known-issues', known)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(res.stdout.split('\t')[0], 'keep')

    def test_recap_titles(self):
        item = '- **P1, a thing (done).** `a.py:3` changed.\n'
        for title in ('## Previous findings', '**Previous findings:**', 'Previous round:',
                      '### Findings from the previous round', '__Recap__', 'Earlier findings:',
                      '**Last review\'s findings**'):
            with self.subTest(title=title):
                text = title + '\n' + item + '\nFORGE_VERDICT: PASS\n'
                self.assertEqual(contract.parse_findings(text), [])
                self.assertEqual(decide('PASS', text, 'P2')[0], 'keep')

    def test_a_fixed_marker_without_a_title(self):
        for first in ('- **P1, x (fixed).** `a.py:3`', '- P1 a.py:3 — x [resolved]', '- [P1][CONFIRMED] a.py:3 — x (now fixed)'):
            with self.subTest(first=first):
                self.assertEqual(decide('PASS', first + '\nFORGE_VERDICT: PASS\n', 'P2')[0], 'keep')

    def test_a_finding_still_open_stays_blocking(self):
        for text in ('**Previous findings**\n- **P1, x (not fixed).** `a.py:3` still wrong.\n',
                     '**Previous findings**\n- **P1, x.** `a.py:3` is still present.\n',
                     '- **P1, x (partially fixed).** `a.py:3`\n',
                     '## Previous findings\n- [P1][CONFIRMED] a.py:3 — the fix regressed y\n'):
            with self.subTest(text=text):
                self.assertEqual(decide('PASS', text + 'FORGE_VERDICT: PASS\n', 'P2')[0], 'fail')

    def test_a_new_confirmed_finding_in_the_recap_list_still_blocks(self):
        text = ('**Previous findings**\n- **P2, old thing (fixed).** `a.py:3`\n'
                '- [P1][CONFIRMED] b.py:9 — the fix breaks empty names\nFORGE_VERDICT: PASS\n')
        self.assertEqual(decide('PASS', text, 'P2'), ('fail', 'P1', 1, 0, 0))

    def test_findings_after_the_recap_count(self):
        new = '- [P1][CONFIRMED] b.py:9 — new bug\n'
        for sep in ('\n## New findings\n', '\n**This round**\n', '\nNew findings:\n', '\nI also found one bug.\n\n'):
            with self.subTest(sep=sep):
                text = self.E3.replace('FORGE_VERDICT: PASS\n', '') + sep + new + 'FORGE_VERDICT: PASS\n'
                self.assertEqual(decide('PASS', text, 'P2'), ('fail', 'P1', 1, 0, 0))
        # Without the recap, an untagged located finding still blocks a PASS.
        self.assertEqual(decide('PASS', '- P1 a.py:3 — x\nFORGE_VERDICT: PASS\n', 'P2')[0], 'fail')


class FactsTests(unittest.TestCase):
    """#119: a finding's reach, origin and evidence, in a suffix at the end of its line, decide nothing."""
    ALL = dict(reach='unusual', origin='new', evidence='traced')

    def test_the_suffix(self):
        head = '- [P2][CONFIRMED] a.py:1 — breaks (input x)'
        none = dict(reach=None, origin=None, evidence=None)
        cases = [
            # name, line, (line left, facts)
            ('a valid suffix', head + ' {reach=unusual origin=new evidence=traced}', (head, self.ALL)),
            ('no suffix', head, (head, None)),
            ('values not among its words', head + ' {reach=sometimes origin=new evidence=maybe}',
             (head, dict(none, origin='new'))),
            ('unknown keys beside a known one', head + ' {reach=main kind=bug}', (head, dict(none, reach='main'))),
            ('only unknown keys: the finding\'s own braces', head + ' {a=1}', (head + ' {a=1}', None)),
            ('braces in the text, then the suffix', '- [P2][CONFIRMED] a.py:1 — returns {} {origin=existing}',
             ('- [P2][CONFIRMED] a.py:1 — returns {}', dict(none, origin='existing'))),
            ('empty braces closing the text', '- [P2][CONFIRMED] a.py:1 — returns {}',
             ('- [P2][CONFIRMED] a.py:1 — returns {}', None)),
            ('braces not at the end', head + ' {reach=main} then more', (head + ' {reach=main} then more', None)),
            ('markup, colons, commas and case', head + ' `{Reach: Unusual, ORIGIN=new; evidence=Traced}`.',
             (head, self.ALL)),
            # Group review: {tasks=…} after the facts no longer lets the facts close the line.
            # Both braces are cut. A tasks brace before the facts stays; it is not a facts suffix.
            ('facts, then a tasks tag', head + ' {reach=main origin=new evidence=ran} {tasks=a}',
             (head, dict(none, reach='main', origin='new', evidence='ran'))),
            ('tasks tag, then the facts', head + ' {tasks=a,b} {reach=unusual origin=new evidence=traced}',
             (head + ' {tasks=a,b}', self.ALL)),
            ('a tasks tag alone is not facts', head + ' {tasks=a}', (head + ' {tasks=a}', None)),
            ('an empty tasks tag after the facts', head + ' {reach=main origin=new evidence=ran} {tasks=}',
             (head, dict(none, reach='main', origin='new', evidence='ran'))),
        ]
        for name, line, expected in cases:
            with self.subTest(name):
                self.assertEqual(contract.split_facts(line), expected)

    def test_facts_survive_a_tasks_tag_on_either_side(self):
        # The group tail tells a reviewer to put {tasks=…} before the facts brace. A reply that
        # instead ends on {tasks=…} must still yield the three facts: that is the shadow measurement.
        wanted = dict(reach='main', origin='new', evidence='ran')
        forward = '- [P1][CONFIRMED] a.py:1 — x {tasks=a} {reach=main origin=new evidence=ran}'
        reverse = '- [P1][CONFIRMED] a.py:1 — x {reach=main origin=new evidence=ran} {tasks=a}'
        wrapped = ('- [P1][CONFIRMED] a.py:1 — x\n'
                   '  {reach=main origin=new evidence=ran} {tasks=a}\n')
        self.assertEqual(contract.facts(forward), wanted)
        self.assertEqual(contract.facts(reverse), wanted)
        self.assertEqual(contract.facts(wrapped), wanted)

    def test_a_wrapped_finding_keeps_its_facts_on_its_last_line(self):
        # The example bullet's own suffix, alone on a line: the echo filter must not take it for the contract.
        text = ('- [P2][CONFIRMED] a.py:1 — breaks when the list\n  is empty (input [])\n'
                '  {reach=realistic origin=new evidence=traced}\n\nFORGE_VERDICT: FAIL\n')
        [found] = contract.parse_findings(text)
        self.assertEqual(contract.facts(found.text), dict(reach='realistic', origin='new', evidence='traced'))

    def test_the_suffix_changes_no_verdict(self):
        replies = [
            ('PASS', None, ['P2']), ('PASS', None, ['P3']), ('FAIL', None, ['P3']), ('FAIL', None, ['P1', 'P3']),
            ('FAIL', 'P0', ['P1']), ('PASS', None, [None]), ('FAIL', None, []),
        ]
        suffixes = [' {reach=unusual origin=existing evidence=suspected}', ' {reach=??? origin}', ' {reach=main']
        for verdict, threshold, severities in replies:
            plain = [bullet(s, where='f%d.py:%d' % (i, i + 1)) for i, s in enumerate(severities)]
            for suffix in suffixes:
                with self.subTest(verdict=verdict, severities=severities, suffix=suffix):
                    tail = '\n\nFORGE_VERDICT: %s\n' % verdict
                    self.assertEqual(decide(verdict, '\n'.join(line + suffix for line in plain) + tail, threshold),
                                     decide(verdict, '\n'.join(plain) + tail, threshold))

    def test_every_review_kind_asks_for_the_facts(self):
        for kind in contract.KINDS:
            with self.subTest(kind=kind):
                tail = contract.qa_text('tail', kind)
                self.assertIn('{reach=realistic origin=new evidence=traced}', tail)
                self.assertEqual(contract.parse_findings(tail), [])


# What the three final reviews of one afternoon answered, cut to their findings' first words (2026-12-28, a game built
# from an empty folder in seven runs; the last change had 63 lines). Each of them kept its run out of the branch.
REFUSED = (
    ('the first playable version', 'keep', 1, [
        ('P1', 'src/scene/assets/loaders.js:9', 'a local model may name a buffer on another site', 'unusual'),
        ('P1', 'server/app.js:110', 'an index.html that is a link leads outside the checkout', 'unusual'),
        ('P1', 'server/app.js:90', 'a generated SVG with a script in public/ runs when opened', 'unusual'),
        ('P1', 'server/nights.js:37', 'a damaged save file with an enormous string fills the memory', 'unusual'),
        ('P2', 'src/ui/index.js:153', 'a night is saved twice when the connection drops after the first save', 'unusual'),
        ('P2', 'src/scene/assets/index.js:62', 'a manifest path that ends in a space names another file', 'unusual'),
        ('P2', 'src/ui/index.js:129', 'the form refuses a name of 11 emoji that the server takes', 'realistic')]),
    ('its repairs', 'accept', 0, [
        ('P1', 'test/ui.test.js:159', 'the test is fooled by a custom property that holds a declaration', 'unusual'),
        ('P2', 'server/nights.js:106', 'a night that fell off the board can be saved again after a restart', 'unusual'),
        ('P2', 'server/nights.js:57', 'an old save file with one broken byte is put aside as a whole', 'unusual'),
        ('P2', 'server/nights.js:40', 'two rows of a save file may share an ID', 'unusual')]),
    ('stars in the sky, 63 lines', 'accept', 0, [
        ('P2', 'src/scene/stars.js:21', 'the sky is empty when an answer has 11 nights, and the server caps them at 10', 'unusual'),
        ('P2', 'src/scene/stars.js:22', 'an answer that says null gives a star', 'unusual'),
        ('P2', 'src/scene/stars.js:22', 'an array whose flatMap was taken away throws', 'unusual')]),
)


class FinalReviewTests(unittest.TestCase):
    """The review of a whole run: a finding that takes a state nobody brings about does not hold the run back."""

    @staticmethod
    def line(severity, where='a.py:1', what='breaks', reach='unusual', status='CONFIRMED', origin='new'):
        return '- %s[%s] %s — %s {reach=%s origin=%s evidence=ran}' % (
            '[%s]' % severity if severity else '', status, where, what, reach, origin)

    def decide(self, verdict, lines, threshold=None, kind='final'):
        text = '\n'.join([lines] if isinstance(lines, str) else lines) + '\n\nFORGE_VERDICT: %s\n' % verdict
        return contract.gate(verdict, text, threshold, kind)

    def test_the_reviews_that_kept_three_runs_out(self):
        for name, decision, blocking, found in REFUSED:
            with self.subTest(name):
                reply = [self.line(severity, where, what, reach) for severity, where, what, reach in found]
                got = self.decide('FAIL', reply)
                self.assertEqual((got.decision, got.n_confirmed, got.n_below), (decision, len(found), len(found) - blocking))
                self.assertEqual(self.decide('PASS', reply).decision, 'fail' if blocking else 'keep')
                self.assertEqual(self.decide('FAIL', reply, kind='task').decision, 'keep')     # a task's gate goes by severity alone
                self.assertEqual(self.decide('FAIL', reply, 'none').decision, 'keep')

    def test_what_still_blocks(self):
        line = self.line
        cases = [   # what the reviewer listed, the threshold, whether it holds the run back
            ('unusual, P2', line('P2'), None, False),
            ('unusual, P1', line('P1'), None, False),
            ('unusual, P1, at a threshold of P1', line('P1'), 'P1', False),
            ('unusual and there before', line('P2', origin='existing'), None, False),
            ('its facts on the last line of a wrapped finding',
             '- [P2][CONFIRMED] a.py:1 — breaks when the list\n  is empty\n  {reach=unusual origin=new evidence=ran}', None, False),
            ('unusual, P0: data loss or a security hole', line('P0'), None, True),
            ('unusual, where every finding blocks', line('P2'), 'P3', True),
            ('a stranger can bring it about', line('P2', reach='hostile'), None, True),
            ('realistic input', line('P2', reach='realistic'), None, True),
            ('the main path', line('P1', reach='main'), None, True),
            ('no facts', '- [P2][CONFIRMED] a.py:1 — breaks', None, True),
            ('a reach that is no word of the prompt', line('P2', reach='rare'), None, True),
            ('facts that do not close the line', line('P2') + ' (seen twice)', None, True),
            ('without a severity', line(None), None, True),
            ('without CONFIRMED', '- [P2] a.py:1 — breaks {reach=unusual origin=new evidence=ran}', None, True),
            ('one of each', [line('P2'), line('P2', 'b.py:2', reach='realistic')], None, True),
            ('unusual beside a guess', [line('P2'), line('P1', 'b.py:2', reach='main', status='PLAUSIBLE')], None, False),
            ('failing tests', line('P2') + '\nFORGE_TESTS: RAN — FAILED: test_one', None, True),
        ]
        for name, lines, threshold, blocks in cases:
            with self.subTest(name):
                self.assertEqual(self.decide('FAIL', lines, threshold).decision, 'keep' if blocks else 'accept')
                self.assertEqual(self.decide('PASS', lines, threshold).decision, 'fail' if blocks else 'keep')

    def test_only_the_final_review_goes_by_the_reach(self):
        for kind in contract.KINDS:
            with self.subTest(kind):
                self.assertEqual(self.decide('PASS', self.line('P2'), kind=kind).decision, 'keep' if kind == 'final' else 'fail')
                for threshold in contract.SEVERITIES:
                    tail = ' '.join(contract.qa_text('tail', kind, threshold).split())
                    self.assertEqual('hostile (somebody outside can bring it about' in tail, kind == 'final')
                    counts = kind == 'final' and threshold != 'P3'
                    self.assertEqual('Neither does one with reach=unusual, unless it is a P0' in tail, counts)
                    self.assertEqual('reach=unusual aside' in tail, counts)
                    self.assertEqual('The facts are recorded for measurement only' in tail, not counts)
        self.assertRaises(ValueError, contract.gate, 'FAIL', '', None, 'whole')

    def test_the_known_issues_say_why_a_p1_is_among_them(self):
        with tempfile.TemporaryDirectory() as folder:
            qa, out = Path(folder, 'qa.last'), Path(folder, 'known_issues.md')
            for lines, said in (([self.line('P1'), self.line('P3', 'b.py:2', reach='main')], True), ([self.line('P3')], False)):
                qa.write_text('\n'.join(lines) + '\n\nFORGE_VERDICT: FAIL\n', encoding='utf-8')
                done = run('gate', '--kind', 'final', '--verdict', 'FAIL', '--qa-last', qa, '--known-issues', out)
                self.assertEqual(done.stdout, 'accept\t%s\t%d\t0\t%d\t-\n' % (lines[0][3:5], len(lines), len(lines)))
                text = out.read_text(encoding='utf-8')
                self.assertEqual('One with reach=unusual is here at any severity but P0' in text, said)
                self.assertIn('by themselves block the run.', text)
                self.assertEqual([f.text for f in contract.parse_findings(text)], lines)
            self.assertEqual(run('gate', '--verdict', 'FAIL', '--qa-last', qa).stdout.split('\t')[0], 'accept')     # a P3 anywhere


class KnownIssuesFileTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.qa = self.root / 'qa.last'; self.out = self.root / 'known_issues.md'
        self.qa.write_text('Review.\n\n- [P3][CONFIRMED] a.py:1 — nit\n  more detail ß\n\n'
                           '- [P1][PLAUSIBLE] c.py:3 — maybe\n- [P2][CONFIRMED] b.py:2 — edge\n\n'
                           'FORGE_VERDICT: FAIL\n', encoding='utf-8')

    def gate(self, verdict, threshold, known=True):
        args = ['gate', '--verdict', verdict, '--qa-last', self.qa]
        if threshold: args += ['--threshold', threshold]
        if known: args += ['--known-issues', self.out]
        return run(*args)

    def test_written_verbatim_under_threshold_heading(self):
        result = self.gate('FAIL', 'P1')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, 'accept\tP2\t2\t0\t2\t-\n')
        text = self.out.read_text(encoding='utf-8')
        self.assertTrue(text.startswith('## Known issues (QA findings below blocking threshold P1)\n'))
        self.assertIn('- [P3][CONFIRMED] a.py:1 — nit\n  more detail ß\n', text)
        self.assertIn('- [P2][CONFIRMED] b.py:2 — edge\n', text)
        self.assertNotIn('c.py', text)
        self.assertTrue(text.endswith('\n') and not text.endswith('\n\n'))
        self.assertFalse(any(line != line.rstrip() for line in text.splitlines()))

    def test_only_the_tolerated_ones_are_listed(self):
        self.assertEqual(self.gate('FAIL', 'P2').stdout, 'keep\tP2\t2\t0\t1\tfindings\n')
        text = self.out.read_text(encoding='utf-8')
        self.assertIn('a.py:1', text); self.assertNotIn('b.py:2', text)

    def test_written_whatever_the_verdict(self):
        for verdict in ('PASS', 'UNKNOWN'):
            with self.subTest(verdict=verdict):
                if self.out.exists():
                    self.out.unlink()
                self.assertEqual(self.gate(verdict, 'P1').stdout, 'keep\tP2\t2\t0\t2\t-\n')
                self.assertTrue(self.out.exists())

    def test_written_for_a_pass_turned_into_fail(self):
        # Default threshold P2: the CONFIRMED P2 blocks the PASS, the P3 is still recorded.
        self.assertEqual(self.gate('PASS', None).stdout, 'fail\tP2\t2\t0\t1\tfindings\n')
        text = self.out.read_text(encoding='utf-8')
        self.assertTrue(text.startswith('## Known issues (QA findings below blocking threshold P2)\n'))
        self.assertIn('a.py:1', text); self.assertNotIn('b.py:2', text)

    def test_not_created_without_tolerated_findings(self):
        self.assertEqual(self.gate('FAIL', 'P3').stdout, 'keep\tP2\t2\t0\t0\tfindings\n')
        self.assertEqual(self.gate('PASS', 'none').stdout, 'fail\tP2\t2\t0\t0\tfindings\n')
        self.assertFalse(self.out.exists())
        self.qa.write_text('- [P1][CONFIRMED] a.py:1 — bad\n', encoding='utf-8')
        self.assertEqual(self.gate('FAIL', 'P2').stdout, 'keep\tP1\t1\t0\t0\tfindings\n')
        self.assertEqual(self.gate('FAIL', None).stdout, 'keep\tP1\t1\t0\t0\tfindings\n')
        self.assertFalse(self.out.exists())

    def test_unwritable_destination_is_exit_3(self):
        self.out = self.root / 'missing-dir' / 'known_issues.md'
        result = self.gate('FAIL', 'P1')
        self.assertEqual(result.returncode, 3)
        self.assertEqual(result.stdout, '')


class PromptTextTests(unittest.TestCase):
    def test_legacy_head_and_findings_are_kept(self):
        self.assertIn(LEGACY_HEAD, contract.qa_text('head', 'task'))
        for threshold in (None, 'P2'):
            tail = contract.qa_text('tail', 'task', threshold)
            self.assertTrue(tail.startswith(LEGACY_FINDINGS))

    def test_legacy_wording_matches_the_parallel_script(self):
        # While forge-parallel.sh still carries its own copy, the two must not drift.
        source = (ROOT / 'scripts' / 'forge-parallel.sh').read_text(encoding='utf-8')
        if 'The implementer was asked to do the task above' not in source:
            self.skipTest('forge-parallel.sh builds the contract through forge-contract.py')
        for line in (LEGACY_HEAD + LEGACY_FINDINGS).splitlines():
            self.assertIn('echo "%s"' % line, source, line)

    def test_every_review_kind_bounds_the_reviewers_own_verification(self):
        # #89: an opus:xhigh reviewer re-ran a whole repository suite (2,000 tests) to review one change.
        for kind in contract.KINDS:
            tail = ' '.join(contract.qa_text('tail', kind).split())
            for phrase in ('only the tests that touch the changed code', 'never the whole suite',
                           '%d minutes' % contract.QA_TEST_MINUTES,
                           'report what stayed unchecked with PARTIAL instead of RAN'):
                self.assertIn(phrase, tail, (kind, phrase))

    def test_the_implementer_verifies_within_its_change(self):
        # #90: dwarves ran repo-wide lint, format and type checks no task asked for.
        rules = ' '.join(contract.dwarf_text().split())
        for phrase in ('the tests your change affects and any check the task names', 'not the whole suite',
                       'repo-wide lint, format or type checks'):
            self.assertIn(phrase, rules.lower(), phrase)

    def test_new_head_sentence_and_final_kind(self):
        task = contract.qa_text('head', 'task')
        self.assertIn("Do not trust the implementer's own reports", task)
        final = contract.qa_text('head', 'final')
        self.assertNotEqual(final, task)
        self.assertNotIn(LEGACY_HEAD, final)
        for phrase in ('COMBINED', 'cross', 'interactions between tasks', 'interface mismatches',
                       'ordering races', 'regressions of existing contracts', 'per-task review'):
            self.assertIn(phrase.lower(), final.lower(), phrase)
        self.assertEqual(contract.qa_text('head', 'final', 'P2'), final)

    def test_solo_kind_keeps_the_solo_wording(self):
        head = contract.qa_text('head', 'solo')
        self.assertIn("one stated, or changed files outside the goal's scope.", head)
        self.assertIn('If the diff is correct, say so plainly', contract.qa_text('tail', 'solo'))
        self.assertIn('say so plainly', contract.qa_text('tail', 'task'))

    def test_task_and_solo_ask_for_every_confirmed_finding(self):
        # #69: a task review reported a few findings per round. Task and solo ask for every
        # CONFIRMED finding and say so when the diff is correct; final and sweep do not.
        every = 'List every CONFIRMED finding you find, not only the most important few.'
        plain = 'If the diff is correct, say so plainly rather than inventing something to report.'
        extra = every + '\n' + plain + '\n'
        for kind in ('task', 'solo'):
            tail = contract.qa_text('tail', kind)
            opening, rest = tail.split('\n\n', 1)
            self.assertIn(every, opening, kind)
            self.assertIn(plain, opening, kind)
            self.assertLess(opening.index(every), opening.index(plain), kind)
            self.assertNotIn(every, rest, kind)
            self.assertNotIn('say so plainly', rest, kind)
        self.assertNotIn(every, contract.qa_text('tail', 'final'))
        self.assertNotIn('say so plainly', contract.qa_text('tail', 'final'))
        # #149 inserts the {outside=…} paragraph after the severity rules. Final has no
        # such paragraph, and words of its own for the reach. Where the reach counts for nothing
        # (at P3 every finding blocks), everything else in the task tail is still the final tail.
        task = contract.qa_text('tail', 'task', 'P3')
        final = contract.qa_text('tail', 'final', 'P3').replace(
            '\n'.join(contract._REACH_IN_FINAL), '\n'.join(contract._REACH), 1)
        outside = '\n' + '\n'.join(contract._OUTSIDE) + '\n'
        self.assertEqual(task, LEGACY_FINDINGS + extra + final[len(LEGACY_FINDINGS):].replace(
            '\n\nBlocking threshold:', '\n' + outside + '\nBlocking threshold:', 1))
        sweep = contract.qa_text('tail', 'sweep')
        self.assertNotIn(every, sweep)
        self.assertNotIn('say so plainly', sweep)
        for kind in contract.KINDS:
            head = contract.qa_text('head', kind)
            self.assertNotIn(every, head, kind)
            self.assertNotIn('say so plainly', head, kind)

    def test_severity_instruction(self):
        tail = contract.qa_text('tail')
        self.assertIn('- [P1][CONFIRMED] path/file.py:123 — what breaks (trigger input)', tail)
        for label in ('P0  data loss, security hole, crash or wrong result on the main path',
                      'P1  wrong behaviour on realistic input, or breaks an existing contract',
                      'P2  edge-case bug', 'P3  minor: cosmetic, naming'):
            self.assertIn(label, tail)
        self.assertIn('One finding per bullet', tail)
        self.assertIn('impact, not confidence', tail)

    def test_every_prompt_has_one_verdict_wording(self):
        for kind in contract.KINDS:
            with self.subTest(kind=kind):
                tail = contract.qa_text('tail', kind)
                self.assertEqual(tail, contract.qa_text('tail', kind, 'P2'))
                self.assertEqual(contract.qa_text('tail', kind, 'none'), contract.qa_text('tail', kind, 'P3'))
                flat = ' '.join(tail.split())
                self.assertIn('Blocking threshold: P2. Findings at P2 or worse (P0, P1, P2) are BLOCKING.', flat)
                self.assertIn('without a severity tag counts as blocking. ' + CHECKED, flat)
                self.assertIn('blocking threshold (P2 or worse)', tail.splitlines()[-1])
                self.assertFalse(any(len(line) > 95 for line in tail.splitlines()[:-2]))
                for threshold in (None,) + contract.SEVERITIES:
                    text = contract.qa_text('tail', kind, threshold)
                    self.assertNotIn('style nits are not failures', text)
                    self.assertNotIn('no confirmed correctness bug', text)
                    self.assertNotIn('does not change the verdict rule', text)

    def test_threshold_clause(self):
        expected = {'P0': '(P0)', 'P1': '(P0, P1)', 'P2': '(P0, P1, P2)', 'P3': '(P0, P1, P2, P3)'}
        for threshold, blocking in expected.items():
            with self.subTest(threshold=threshold):
                tail = contract.qa_text('tail', 'task', threshold)
                self.assertIn('Blocking threshold: %s.' % threshold, tail)
                self.assertIn(blocking, tail)
                flat = ' '.join(tail.split())
                self.assertIn('if and only if at least one CONFIRMED finding is blocking' if threshold != 'P3'
                              else 'any CONFIRMED finding justifies FAIL', flat)
                self.assertIn('without a severity tag counts as blocking', tail)
                self.assertIn('blocking threshold (%s or worse)' % threshold, tail)
        self.assertIn('recorded as a known issue', contract.qa_text('tail', 'task', 'P2'))
        self.assertIn('(P3) is recorded', contract.qa_text('tail', 'task', 'P2'))
        for kind in contract.KINDS:
            for threshold in contract.SEVERITIES:
                tail = ' '.join(contract.qa_text('tail', kind, threshold).split())
                self.assertIn('Use FAILED only for tests failing because of this change; mention unrelated failures in prose, like tests that still expect the old behavior and that the task says to leave alone.', tail)
                self.assertIn('File tests that fail with this change (new, or passed without it) as a CONFIRMED finding at %s or worse (they block); mention unrelated failures, and tests the task says to leave alone, in prose.' % threshold, tail)

    def test_deterministic_clean_text(self):
        for part in ('head', 'tail'):
            for kind in contract.KINDS:
                for threshold in (None, 'P0', 'P3'):
                    text = contract.qa_text(part, kind, threshold)
                    self.assertEqual(text, contract.qa_text(part, kind, threshold))
                    self.assertTrue(text.endswith('\n') and not text.endswith('\n\n') and not text.startswith('\n'))
                    self.assertFalse(any(line != line.rstrip() for line in text.splitlines()), (part, kind))
        self.assertTrue(contract.dwarf_text().endswith('\n'))

    def test_invalid_arguments_raise(self):
        for call in (lambda: contract.qa_text('middle'), lambda: contract.qa_text('head', 'other'),
                     lambda: contract.qa_text('tail', 'task', 'P4'), lambda: contract.gate('FAIL', '', 'high')):
            with self.assertRaises(ValueError):
                call()

    def test_group_kind_adds_the_review_rules_and_task_and_sweep_stay(self):
        # #140. Group is the task contract plus how to judge several tasks and how to
        # attribute a finding. Task head and sweep stay byte-identical to v0.18;
        # task tails add only the {outside=…} paragraph (#149).
        head = contract.qa_text('head', 'group')
        tail = contract.qa_text('tail', 'group')
        task_head = contract.qa_text('head', 'task')
        self.assertTrue(head.startswith(task_head))
        self.assertNotEqual(head, task_head)
        flat_head = ' '.join(head.split())
        for phrase in ('several tasks, listed with their own requirements and acceptance',
                       'Judge each task against its own criteria',
                       'judge the combined change as a whole',
                       'how the tasks fit together'):
            self.assertIn(phrase, flat_head, phrase)
            self.assertNotIn(phrase, ' '.join(task_head.split()), phrase)
            self.assertNotIn(phrase, ' '.join(contract.qa_text('head', 'sweep').split()), phrase)
        for phrase in ('whose diff changed the file it names',
                       'end its bullet with {tasks=a,b}',
                       'A finding with no file needs {tasks=',
                       'Write {tasks=…} in its own braces',
                       'so the facts brace still ends the line',
                       '{tasks=a,b} {reach=realistic origin=new evidence=traced}'):
            self.assertIn(phrase, tail, phrase)
            self.assertNotIn(phrase, contract.qa_text('tail', 'task'), phrase)
            self.assertNotIn(phrase, contract.qa_text('tail', 'sweep'), phrase)
        # #149: task, solo and group also say to put {outside=…} immediately before the facts.
        self.assertIn('immediately before the facts', tail)
        self.assertIn('immediately before the facts', contract.qa_text('tail', 'task'))
        self.assertNotIn('immediately before the facts', contract.qa_text('tail', 'sweep'))
        self.assertEqual(tail.splitlines()[-2:], contract.qa_text('tail', 'task').splitlines()[-2:])
        self.assertIn('List every CONFIRMED finding you find', tail)
        # Task head and sweep head stay byte-identical to v0.18. Tails gained `{outside=…}` (#149,
        # task only) and the #171 failing-tests contract lines; the pin strips those exact additions.
        outside = '\n' + '\n'.join(contract._OUTSIDE) + '\n'
        verify_extra = (
            'Use FAILED only for tests failing because of this change; mention unrelated failures in\n'
            'prose, like tests that still expect the old behavior and that the task says to leave alone.\n'
        )
        v018_verify = (
            'spend at most about 5 minutes running tests. Use any test evidence forge gives you above\n'
            'before running a test yourself. When the targeted tests would take longer, or the change\n'
            'touches shared infrastructure (a test helper, a build file, a lockfile), say so instead of\n'
            'running everything. If a test needs a dependency your checkout does not have, do not look for\n'
            'it elsewhere and do not install anything: report that it could not run.\n'
        )
        v223_verify = (
            "spend at most about 5 minutes running tests. Checks named in the task's acceptance\n"
            'criteria take priority over that 5-minute guideline: run them unless the review\n'
            'timeout stops them, and never report an unrun or stopped acceptance check as RAN. Use\n'
            'any test evidence forge gives you above before running a test yourself. When a targeted\n'
            'or required check is stopped at a time limit or skipped (such as shared infrastructure),\n'
            'report what stayed unchecked with PARTIAL instead of RAN. If a test needs a dependency\n'
            'your checkout does not have, do not look for it elsewhere and do not install anything:\n'
            'report that it could not run.\n'
        )
        for (kind, part, threshold), digest in _V018.items():
            with self.subTest(kind=kind, part=part, threshold=threshold):
                text = contract.qa_text(part, kind, threshold)
                if part == 'tail':
                    self.assertEqual(text.count(v223_verify), 1)
                    text = text.replace(v223_verify, v018_verify, 1)
                    self.assertEqual(text.count('  FORGE_TESTS: RAN — FAILED: <names>\n'), 1)
                    text = text.replace('  FORGE_TESTS: RAN — FAILED: <names>\n', '', 1)
                    self.assertEqual(text.count('  FORGE_TESTS: PARTIAL — <what stopped or was skipped>\n'), 1)
                    text = text.replace('  FORGE_TESTS: PARTIAL — <what stopped or was skipped>\n', '', 1)
                    self.assertEqual(text.count(verify_extra), 1)
                    text = text.replace(verify_extra, '', 1)
                    rank = threshold or contract.DEFAULT_THRESHOLD
                    failed_rule = (
                        'File tests that fail with this change (new, or passed without it) as a CONFIRMED\n'
                        'finding at %s or worse (they block); mention unrelated failures, and tests the\n'
                        'task says to leave alone, in prose.\n' % rank
                    )
                    self.assertEqual(text.count(failed_rule), 1)
                    text = text.replace(failed_rule, '', 1)
                if kind == 'task' and part == 'tail':
                    self.assertEqual(text.count(outside), 1)
                    text = text.replace(outside, '', 1)
                if kind == 'task' and part == 'head':
                    hostile = '\n'.join(contract._HOSTILE_CHECK) + '\n'
                    self.assertEqual(text.count(hostile), 1)
                    text = text.replace(hostile, '', 1)
                self.assertEqual(hashlib.sha256(text.encode()).hexdigest(), digest)

    def test_the_verdict_lines_still_parse(self):
        # Reviewers copy the verdict line with its gloss; forge_verdict must accept every variant.
        artifact = ROOT / 'scripts' / 'forge-artifact.sh'
        for kind, threshold in [(kind, t) for kind in ('task', 'sweep') for t in (None, 'P0', 'P2', 'P3')]:
            lines = contract.qa_text('tail', kind, threshold).splitlines()[-2:]
            for line, expected in zip(lines, ('PASS', 'FAIL')):
                with self.subTest(kind=kind, threshold=threshold, expected=expected):
                    with tempfile.TemporaryDirectory() as tmp:
                        last = Path(tmp) / 'qa.last'
                        last.write_text('review\n' + line.strip() + '\n', encoding='utf-8')
                        out = subprocess.run(['/bin/bash', '-c', 'source "$1"; forge_verdict "$2"', 'x', str(artifact), str(last)],
                                             capture_output=True, text=True, encoding='utf-8')
                    self.assertEqual(out.stdout.strip(), expected, out.stderr)


class DwarfRulesTests(unittest.TestCase):
    def test_rules(self):
        text = contract.dwarf_text()
        for phrase in ('git commit, checkout, switch, reset, stash or rebase', 'leave no process running',
                       'Finish every run before your last message', 'what you ran and what it returned, or that you could not',
                       # Iteration 28: 300 words on average without a limit, and six seconds to write them.
                       'It has 120 words at most'):
            for variant in (text, contract.dwarf_text(whole_repo=True), contract.dwarf_text(verify_after_merge=True)):
                self.assertIn(phrase, ' '.join(variant.split()), phrase)
        # docs/bench-loop.md, iterations 8, 10 and 15 to 29: every rule here is read by every implementer, and answered in
        # its report. Half of the words say what a hostile sender can do. A list of 15 more kinds of holes made them 1,045
        # and won nothing.
        self.assertLessEqual(len(text.split()), 634)
        self.assertFalse(any(line != line.rstrip() for line in text.splitlines()))
        self.assertLessEqual(max(len(line) for line in text.splitlines()), 100)

    def test_a_run_gets_a_time_limit(self):
        # Iteration 21: five runs of the loop waited 10 to 30 minutes for a test that hung, with its output behind a `tail`.
        for text in (contract.dwarf_text(), contract.dwarf_text(whole_repo=True), contract.dwarf_text(verify_after_merge=True)):
            self.assertIn('Give each run three minutes at most, longer only when you saw it need longer. One that '
                          'reaches its limit mostly hangs: stop it and run less.', ' '.join(text.split()))

    def test_a_task_that_owns_the_repository_is_not_told_about_files_outside_it(self):
        text = contract.dwarf_text(whole_repo=True)
        self.assertNotIn('FORGE_BLOCKED', text)
        self.assertEqual(text, contract.dwarf_text().split("- When a fix you need is in a file outside")[0])
        self.assertEqual(run('dwarf', '--whole-repo').stdout, text)

    def test_the_implementer_builds_what_was_asked_and_no_more(self):
        # docs/bench-loop.md: extras nobody asked for lost more hidden tests than missed requirements.
        for text in (contract.dwarf_text(), contract.dwarf_text(pre_review=True),
                     contract.dwarf_text(verify_after_merge=True)):
            flat = ' '.join(text.split())
            for phrase in ('Build what the task says and nothing it does not ask for', 'Run what you built once',
                           'Never move or change a name, place, size or count that it states, not even to make another part',
                           'take the plainest reading and name it in your report',
                           'native controls that hold the value themselves', 'read text edited in place from the page',
                           'stays hidden until it works', 'only when and to whom it applies',
                           'a form that was closed or submitted'):
                self.assertIn(phrase, flat, phrase)

    def test_where_there_is_no_program_yet_the_task_asks_for_a_whole_one(self):
        # docs/bench-loop.md, "Whole programs": "nothing it does not ask for" left whole pages thin.
        small, whole = (' '.join(contract.dwarf_text(new_program=new).split()) for new in (False, True))
        for phrase in ('nothing it does not ask for', 'take the plainest reading'):
            self.assertIn(phrase, small)
            self.assertNotIn(phrase, whole)
        for phrase in ('The repository holds no program yet', 'What it leaves open is yours to work out',
                       'what these people would miss on the first day', 'the looks of a finished product'):
            self.assertIn(phrase, whole)
            self.assertNotIn(phrase, small)
        for phrase in ('Never move or change a name, place, size or count that it states', 'native controls that hold the value',
                       'may be hostile, even when the task does not say so', 'Run what you built once'):
            self.assertIn(phrase, whole)
        self.assertLessEqual(max(len(line) for line in contract.dwarf_text(new_program=True).splitlines()), 100)
        # The reviewer would take back what the implementer was told to add.
        for kind in ('task', 'solo'):
            self.assertEqual(contract.qa_text('head', kind, new_program=True).split('The repository held no program')[0],
                             contract.qa_text('head', kind))
            self.assertIn('more than the task names is no finding', ' '.join(contract.qa_text('head', kind, new_program=True).split()))

    def test_what_counts_as_no_program(self):
        with tempfile.TemporaryDirectory() as tmp:
            git = lambda *args: subprocess.run(['git', '-C', tmp, *args], check=True, capture_output=True)
            git('init', '-q')
            for name, holds in ((None, False), ('README.md', False), ('LICENSE', False), ('.gitignore', False), ('.github/workflows/ci.yml', False),
                                ('docs/mockup.html', False), ('logo.svg', False), ('package.json', False), ('go.mod', False), ('requirements.txt', False),
                                ('openapi.yaml', True), ('app.py', True), ('index.html', True), ('src/main.rs', True), ('roles/web/tasks/main.yml', True),
                                ('Makefile', True), ('run', True), ('x\ny.py', True), ('docs/app.py', False), ('spec.txt', False),
                                ('data.txt', True), ('history.js', True)):
                with self.subTest(name=name):
                    if name:
                        path = Path(tmp, name)
                        path.parent.mkdir(parents=True, exist_ok=True)
                        try:
                            path.write_text('x\n')
                        except OSError:
                            self.skipTest('a name that this system refuses')
                        git('add', '-f', name)
                    self.assertEqual(contract.holds_program(tmp), holds)
                    self.assertEqual(run('new-program', '--repo', tmp).stdout, '' if holds else '--new-program\n')
                    if holds:
                        git('rm', '-q', '--cached', name)
                        self.assertTrue(contract.holds_program(tmp), 'what is not committed yet counts too')
                        path.unlink()
            Path(tmp, '.gitignore').write_text('*.py\n')
            Path(tmp, 'app.py').write_text('x\n')
            self.assertFalse(contract.holds_program(tmp), 'what git ignores does not')
            Path(tmp, 'sub').mkdir()
            git('add', '-f', 'app.py')
            self.assertTrue(contract.holds_program(Path(tmp, 'sub')), 'the whole repository counts, not the folder')
            for name, holds in (('README.md', False), ('app.py', True)):
                git('rm', '-q', '-f', '--cached', '-r', '--ignore-unmatch', '.')
                Path(tmp, name).write_text('x\n')
                git('add', '-f', name)
                git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', name)
                git('rm', '-q', '-f', name)     # a commit is asked for what it holds, not for what is there now
                with self.subTest(at=name):
                    self.assertEqual(contract.holds_program(Path(tmp, 'sub'), 'HEAD'), holds)
                    self.assertEqual(run('new-program', '--repo', tmp, '--at', 'HEAD').stdout, '' if holds else '--new-program\n')
            self.assertTrue(contract.holds_program(tmp, 'no-such-commit'), 'nor where there is no such commit')
        with tempfile.TemporaryDirectory() as tmp:
            self.assertTrue(contract.holds_program(tmp), 'where git does not answer nothing is said')
        self.assertEqual(run('dwarf', '--new-program').stdout, contract.dwarf_text(new_program=True))
        self.assertEqual(run('qa', '--part', 'head', '--new-program').stdout, contract.qa_text('head', new_program=True))

    def test_a_described_service_is_no_open_request(self):
        # docs/bench-loop.md, "Whole programs": it says all that the program takes and gives.
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run(['git', '-C', tmp, 'init', '-q'], check=True)
            request = Path(tmp, 'README.md')
            for text, whole in (('Build a page that shows my plants.', True), ('Write an OpenAPI 3 description of my plants.', True),
                                ('Build the server:\n```\n\nopenapi: 3.0.0\ninfo:\n', False), ('Serve {"openapi":"3.1.0"}', True),
                                ('Serve this:\n{"openapi":"3.1.0", "info": {}}', False), ('  "swagger": "2.0",', False),
                                ('> asyncapi: 2.6.0', False), ('```graphql\ntype Query {\n  plants: [Plant]\n}\n```', False),
                                ('extend type Mutation{', False), ('type Query = {', True), ('service Plants {\n  rpc List', False),
                                ('service: web {', True), ('\n' * 100000, True)):
                with self.subTest(text=text[:40]):
                    self.assertEqual(contract.whole_program(tmp, text), whole)
                    request.write_text(text)
                    self.assertEqual(run('new-program', '--repo', tmp, '--request', str(request)).stdout, '--new-program\n' if whole else '')

    def test_both_roles_ask_what_a_hostile_value_can_do(self):
        # docs/bench-loop.md: on ten SusVibes tasks every setup wrote working code and four or fewer were safe.
        # Of the guards that did not hold, most blocked the attacks their author knew: `__globals__` but not
        # `__init__`, an attribute but not the same name as a key.
        # Iteration 29: others looked at a value before it was resolved, and a browser reads `https:example.org` its own way.
        places = ('HTML, SQL, a shell, a header, a URL', 'lookup on an object', 'a browser takes https:x.org and /\\x.org')
        for phrase in ('A value from outside the program', 'may be hostile, even when the task does not say so',
                       'the feature needs, on every way in, and refuse the rest with the error this program gives',
                       'Check it as its reader will see it (decoded, resolved;', 'use the form that you checked') + places:
            self.assertIn(phrase, ' '.join(contract.dwarf_text().split()), phrase)
        for kind in ('task', 'script', 'group', 'solo', 'final'):
            flat = ' '.join(contract.qa_text('head', kind).split())
            for phrase in ('Check what a hostile value can do', 'whether or not the task mentions security',
                           'by attribute and by key', 'what the feature needs', 'break out', 'never loosen it',
                           "holds the format's own mark (a quote, a separator, a line break)",
                           'another form of the value than its reader will see', 'another form than it checked') + places:
                self.assertIn(phrase, flat, f'{kind}: {phrase}')
        for kind in ('sweep', 'adopt'):   # a sweep checks the listed findings; an adopted range has no task
            self.assertNotIn('hostile', contract.qa_text('head', kind))

    def test_both_roles_ask_what_the_sender_of_a_value_can_do(self):
        # docs/bench-loop.md, iteration 15: four of the five unsafe results on ten more SusVibes tasks were not an
        # injection. They let a value stall the program, showed an ID that gives access, or took a forged request.
        for phrase in ('Its sender may be hostile too', 'hang the program or fill it up', 'can backtrack',
                       'a repeated part once or refuse it',
                       # Iteration 20: "visible to anyone allowed to read the alarm" was the answer to a softer rule.
                       'an ID that gives access), not even to its owner or inside a URL, unless that is the task',
                       'whether an account exists (an unknown one gets the answer a known one gets)',
                       'Check that the sender may use what an ID names',
                       'only when it is declared as the content type the feature reads',
                       # Iteration 29: five kinds that a reviewer found and left to the user, and a builder told of them closed.
                       'No answer, error, log or command line shows a secret',
                       'open what you create (a file, an object, an address) to no more people than the project does',
                       "Send an uploaded file as a download unless its type can't run script",
                       'take no name from it and send it no secret'):
            self.assertIn(phrase, ' '.join(contract.dwarf_text().split()), phrase)
        for kind in ('task', 'script', 'group', 'solo', 'final'):
            flat = ' '.join(contract.qa_text('head', kind).split())
            for phrase in ('what its sender can do', 'hang or fill up', 'a pattern that backtracks',
                           'even their own or inside a URL, unless handing it out is the task',
                           'an unknown one must get the answer a known one gets', 'without the right to',
                           'without the content type that the feature reads', 'a log or a command line a secret or a part of one',
                           'open what the change creates', 'SVG or HTML that is not sent as a download',
                           'by redirecting a request'):
                self.assertIn(phrase, flat, f'{kind}: {phrase}')

    def test_the_implementer_guards_a_place_as_the_program_guards_others(self):
        # docs/bench-loop.md, iteration 29. rdiffweb-b5e3: the program limited the tries at its login, and both runs built a
        # password change that checks the present password as often as somebody likes.
        self.assertIn('Where the program already guards a place like the one you build (a check of rights, a limit on wrong '
                      'passwords, an escape), guard yours too, by the same means.', ' '.join(contract.dwarf_text().split()))

    def test_with_verification_after_the_merge_the_whole_suite_is_left_to_forge(self):
        # Run 1 (2026-11-02): "`bash tests/check.sh` passes" in the acceptance criteria counted as the task
        # asking for it, so every attempt ran the 15-minute suite that the run's --verify runs at the end of the run.
        default = ' '.join(contract.dwarf_text().split())
        after = ' '.join(contract.dwarf_text(verify_after_merge=True).split())
        self.assertIn('any check the task names', default)
        self.assertNotIn('any check the task names', after)
        for phrase in ('Never run the whole suite', 'even when the task or its acceptance criteria name them',
                       "forge runs the repository's verification once at the end of the run", 'left to forge'):
            self.assertIn(phrase, after, phrase)
            self.assertNotIn(phrase, default, phrase)


class CommandLineTests(unittest.TestCase):
    def test_output_matches_the_functions(self):
        for part in ('head', 'tail'):
            for kind in contract.KINDS:
                with self.subTest(part=part, kind=kind):
                    result = run('qa', '--part', part, '--kind', kind, '--threshold', 'P2')
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(result.stdout, contract.qa_text(part, kind, 'P2'))
        self.assertEqual(run('qa', '--part', 'tail').stdout, contract.qa_text('tail'))
        self.assertEqual(run('qa', '--part', 'tail', '--threshold', '').stdout, contract.qa_text('tail'))
        self.assertEqual(run('qa', '--part', 'tail').stdout, contract.qa_text('tail', 'task', 'P2'))
        self.assertEqual(run('qa', '--part', 'tail', '--threshold', 'None').stdout,
                         contract.qa_text('tail', 'task', 'P3'))
        self.assertEqual(run('qa', '--part', 'head', '--kind', 'final').stdout, contract.qa_text('head', 'final'))
        self.assertEqual(run('dwarf').stdout, contract.dwarf_text())
        self.assertEqual(run('dwarf', '--verify-after-merge').stdout, contract.dwarf_text(verify_after_merge=True))

    def test_usage_errors_exit_2(self):
        for args in ([], ['qa'], ['qa', '--part', 'middle'], ['qa', '--part', 'head', '--kind', 'x'],
                     ['qa', '--part', 'head', '--threshold', 'P4'], ['bogus'], ['gate'],
                     ['gate', '--verdict', 'MAYBE', '--qa-last', 'x'], ['gate', '--verdict', 'FAIL'],
                     ['gate', '--qa-last', 'x'], ['dwarf', '--extra']):
            with self.subTest(args=args):
                result = run(*args)
                self.assertEqual(result.returncode, 2, result.stdout)
                self.assertEqual(result.stdout, '')

    def test_unreadable_file_exits_3(self):
        with tempfile.TemporaryDirectory() as tmp:
            for target in (Path(tmp) / 'nope', Path(tmp)):
                result = run('gate', '--verdict', 'FAIL', '--qa-last', target, '--threshold', 'P2')
                self.assertEqual(result.returncode, 3)
                self.assertEqual(result.stdout, '')
                self.assertIn('cannot read', result.stderr)

    def test_gate_prints_one_tab_separated_line(self):
        with tempfile.TemporaryDirectory() as tmp:
            last = Path(tmp) / 'qa.last'
            last.write_bytes(b'- [P3][CONFIRMED] a.py:1 \xe2\x80\x94 nit\r\n\r\nFORGE_VERDICT: FAIL\r\n')
            result = run('gate', '--verdict', 'FAIL', '--qa-last', last, '--threshold', 'P2')
            self.assertEqual((result.returncode, result.stdout), (0, 'accept\tP3\t1\t0\t1\t-\n'))
            result = run('gate', '--verdict', 'FAIL', '--qa-last', last, '--threshold', 'none')
            self.assertEqual((result.returncode, result.stdout), (0, 'keep\tP3\t1\t0\t0\tfindings\n'))
            result = run('gate', '--verdict', 'PASS', '--qa-last', last, '--threshold', 'NONE')
            self.assertEqual((result.returncode, result.stdout), (0, 'fail\tP3\t1\t0\t0\tfindings\n'))
            last.write_bytes(b'\xff\xfe- [P3][CONFIRMED] a.py:1 invalid utf-8\n')
            self.assertEqual(run('gate', '--verdict', 'FAIL', '--qa-last', last, '--threshold', 'P2').returncode, 0)
            last.write_bytes(b'')
            self.assertEqual(run('gate', '--verdict', 'UNKNOWN', '--qa-last', last, '--threshold', 'p2').stdout,
                             'keep\t-\t0\t0\t0\t-\n')

    def test_gate_without_a_threshold_is_p2(self):
        with tempfile.TemporaryDirectory() as tmp:
            last = Path(tmp) / 'qa.last'
            for reply, verdict, line in (('- [P2][CONFIRMED] a.py:1 — x\n', 'PASS', 'fail\tP2\t1\t0\t0\tfindings\n'),
                                         ('- [P3][CONFIRMED] a.py:1 — x\n', 'PASS', 'keep\tP3\t1\t0\t1\t-\n'),
                                         ('- [P3][CONFIRMED] a.py:1 — x\n', 'FAIL', 'accept\tP3\t1\t0\t1\t-\n')):
                with self.subTest(reply=reply, verdict=verdict):
                    last.write_text(reply, encoding='utf-8')
                    self.assertEqual(run('gate', '--verdict', verdict, '--qa-last', last).stdout, line)
                    self.assertEqual(run('gate', '--verdict', verdict, '--qa-last', last,
                                         '--threshold', 'P2').stdout, line)

    def test_executable_with_a_python3_shebang(self):
        self.assertTrue(SCRIPT.stat().st_mode & 0o100)
        self.assertEqual(SCRIPT.read_text(encoding='utf-8').splitlines()[0], '#!/usr/bin/env python3')


if __name__ == '__main__':
    unittest.main()
