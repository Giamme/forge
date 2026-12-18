"""#356: the task spec, a task's acceptance criteria as numbered scenarios its implementer and its
reviewer share.

The pure parts: numbering a brief's criteria (OpenSpec's `Requirement:` / `Scenario:` headings, a
plain list, or a one-task plan's request), the review prompt that carries the scenarios, the gate
in its three modes, the implementer's report, the per-review tallies, and the planner's rule. The
replayed runs are in test_task_spec_run.
"""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'


def module(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), SCRIPTS / (name + '.py'))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


contract = module('forge-contract')
task_spec = module('forge-spec')
planner = module('forge-planner')

BRIEF = '''Add the limits section. TASK_a

```markdown
## Acceptance criteria
#### Scenario: a fenced example, not a scenario
```

## Acceptance criteria

### Requirement: Limits section ##

The parser reads `limits`.

#### Scenario: Defaults when the section is missing

- **WHEN** the config has no `limits` section
- **THEN** Config.limits holds the defaults

#### Scenario: A negative limit
- **WHEN** a limit is negative
- **THEN** load() raises ConfigError

### Requirement: Docs

docs/config.md describes the section.

## The whole request

Something else.

### Requirement: not part of the criteria
'''
PLAIN = '''Do it. TASK_a

## Acceptance criteria

- [ ] `limits` is read into Config.limits,
  with the defaults.
- python3 -m unittest tests.test_config passes

1. the docs name the section
'''
IDS = ['R1.1', 'R1.2', 'R2.1']
IN_SPEC = '- [P2][CONFIRMED] a.py:9 — a negative limit is accepted {spec=R1.2} {reach=realistic origin=new evidence=traced}'
OUTSIDE = '- [P2][CONFIRMED] a.py:3 — a 100,000-key section is slow {spec=none} {reach=unusual origin=new evidence=traced}'
OUTSIDE_P1 = '- [P1][CONFIRMED] a.py:4 — load() crashes on an empty file {spec=none} {reach=realistic origin=existing evidence=ran}'
UNTAGGED = '- [P2][CONFIRMED] a.py:5 — the key is misspelled {reach=main origin=new evidence=traced}'


def ids(spec):
    return [row['id'] for row in spec['scenarios']]


class NumberingTests(unittest.TestCase):
    def test_requirements_and_scenarios_are_numbered_in_order(self):
        spec = task_spec.parse_spec(BRIEF)
        self.assertEqual(spec['source'], 'scenarios')
        self.assertEqual(ids(spec), IDS)
        self.assertEqual(spec['scenarios'][0]['label'], 'Limits section — Defaults when the section is missing')
        self.assertIn('**THEN** load() raises ConfigError', spec['scenarios'][1]['text'])

    def test_a_requirement_without_a_scenario_is_one_check(self):
        last = task_spec.parse_spec(BRIEF)['scenarios'][2]
        self.assertEqual((last['requirement'], last['title'], last['text']), ('Docs', '', 'docs/config.md describes the section.'))

    def test_a_fence_and_the_next_section_are_not_part_of_it(self):
        text = json.dumps(task_spec.parse_spec(BRIEF))
        self.assertNotIn('a fenced example', text)
        self.assertNotIn('not part of the criteria', text)

    def test_a_plain_list_gives_one_scenario_per_criterion(self):
        spec = task_spec.parse_spec(PLAIN)
        self.assertEqual(spec['source'], 'criteria')
        self.assertEqual(ids(spec), ['R1.1', 'R1.2', 'R1.3'])
        self.assertEqual(spec['scenarios'][0]['label'], '`limits` is read into Config.limits, with the defaults.')
        self.assertEqual(spec['scenarios'][2]['label'], 'the docs name the section')

    def test_paragraphs_when_there_is_no_list(self):
        spec = task_spec.parse_spec('x\n\n# Acceptance Criteria:\n\nThe file exists\nand is not empty.\n\nThe tests pass.\n')
        self.assertEqual([row['label'] for row in spec['scenarios']], ['The file exists and is not empty.', 'The tests pass.'])

    def test_a_one_task_plan_takes_the_requests_requirements(self):
        with tempfile.TemporaryDirectory() as tmp:
            plan = Path(tmp)
            (plan / 'request.md').write_text('# Fix the parser\n\n- It must keep the default values for limits.\n'
                                             '- Negative limits must raise ConfigError with the key name.\n')
            prompt = 'Fix the parser\n\n## Acceptance criteria\n\n%s\n' % planner.ONE_TASK_CRITERION
            spec = task_spec.parse_spec(prompt, plan)
            self.assertEqual(spec['source'], 'request')
            self.assertEqual([row['label'] for row in spec['scenarios']],
                             ['It must keep the default values for limits.',
                              'Negative limits must raise ConfigError with the key name.',
                              'The tests for the files you changed pass.'])
            self.assertEqual(ids(spec), ['R1.1', 'R1.2', 'R2.1'])
            # Without the request the one criterion is the one scenario.
            self.assertEqual(task_spec.parse_spec(prompt)['source'], 'criteria')

    def test_the_one_task_criterion_is_the_planners(self):
        self.assertEqual(planner.ONE_TASK_CRITERION, '- ' + task_spec.ONE_TASK_TEXT)

    def test_no_criteria_is_no_spec(self):
        for text in ('Just do it.\n', 'x\n\n## Acceptance criteria\n\n## Next\n\nbody\n', ''):
            self.assertEqual(task_spec.parse_spec(text), {'version': 1, 'source': 'none', 'scenarios': [], 'dropped': 0})

    def test_a_task_has_at_most_forty_scenarios(self):
        spec = task_spec.parse_spec('x\n\n## Acceptance criteria\n\n' + ''.join('- criterion %d\n' % n for n in range(45)))
        self.assertEqual((len(spec['scenarios']), spec['dropped']), (40, 5))

    def test_build_writes_both_files_and_removes_them_when_there_is_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / 'prompt.md').write_text(BRIEF)
            self.assertEqual(task_spec.build(tdir), 3)
            self.assertEqual(contract.spec_scenarios(tdir / 'spec.json')[1], ('R1.2', 'Limits section — A negative limit'))
            self.assertIn('### R1.2 A negative limit', (tdir / 'spec.md').read_text())
            (tdir / 'prompt.md').write_text('No criteria.\n')
            self.assertEqual(task_spec.build(tdir), 0)
            self.assertFalse((tdir / 'spec.json').exists() or (tdir / 'spec.md').exists())


class ReviewPromptTests(unittest.TestCase):
    SCENARIOS = [('R1.1', 'Limits section — Defaults'), ('R1.2', 'Limits section — A negative limit')]

    def test_without_a_spec_the_tail_is_what_it_was(self):
        plain = contract.qa_text('tail', 'task', 'P2')
        self.assertEqual(contract.qa_text('tail', 'task', 'P2', None, None, None, None), plain)
        self.assertEqual(contract.qa_text('tail', 'task', 'P2', None, None, self.SCENARIOS, None), plain)
        self.assertEqual(contract.qa_text('tail', 'task', 'P2', None, None, [], 'on'), plain)
        self.assertNotIn('{spec=', plain)
        self.assertNotIn('FORGE_SPEC', plain)

    def test_the_tail_lists_the_scenarios_and_asks_for_the_tag(self):
        tail = contract.qa_text('tail', 'task', 'P2', None, None, self.SCENARIOS, 'shadow')
        self.assertIn('  R1.2  Limits section — A negative limit\n', tail)
        self.assertIn('{spec=<id>}', tail)
        self.assertIn('  FORGE_SPEC: R1.1=met R1.2=not-met R2.1=unchecked\n', tail)
        self.assertIn('The spec tags and the FORGE_SPEC line are recorded for measurement only', tail)
        self.assertNotIn('It does not block', tail)
        self.assertTrue(tail.rstrip('\n').split('\n')[-1].startswith('  FORGE_VERDICT: FAIL'))

    def test_on_says_what_no_longer_blocks(self):
        tail = contract.qa_text('tail', 'task', 'P2', None, None, self.SCENARIOS, 'on')
        flat = ' '.join(tail.split())
        self.assertIn('A {spec=none} finding at P2 or P3 is outside what this task agreed to deliver', flat)
        self.assertIn('A {spec=none} finding at P0 or P1 blocks as usual', flat)
        self.assertNotIn('The spec tags and the FORGE_SPEC line', tail)

    def test_only_a_tasks_own_review_gets_it(self):
        for kind in ('final', 'solo', 'sweep', 'adopt', 'group', 'script'):
            self.assertEqual(contract.qa_text('tail', kind, 'P2', None, None, self.SCENARIOS, 'on'),
                             contract.qa_text('tail', kind, 'P2'))

    def test_the_fixed_lines_fit_the_tail_width(self):
        tail = contract.qa_text('tail', 'task', 'P2', None, None, [('R1.1', 'x')], 'on')
        plain = contract.qa_text('tail', 'task', 'P2')
        added = [line for line in tail.split('\n') if line not in plain.split('\n')]
        self.assertTrue(added)
        self.assertLessEqual(max(len(line) for line in added), 95)

    def test_an_echoed_clause_is_not_a_finding(self):
        tail = contract.qa_text('tail', 'task', 'P2', None, None, self.SCENARIOS, 'on')
        self.assertEqual(contract.parse_findings(tail + '\nFORGE_SPEC: R1.1=met\n'), [])

    def test_the_command_line_reads_spec_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / 'prompt.md').write_text(BRIEF)
            task_spec.build(tdir)
            run = lambda *extra: subprocess.run(
                [sys.executable, str(SCRIPTS / 'forge-contract.py'), 'qa', '--part', 'tail', *extra],
                text=True, stdout=subprocess.PIPE, check=True).stdout
            self.assertIn('  R2.1  Docs\n', run('--spec', str(tdir / 'spec.json'), '--spec-mode', 'shadow'))
            self.assertEqual(run('--spec', str(tdir / 'spec.json')), run())
            self.assertEqual(run('--spec', str(tdir / 'missing.json'), '--spec-mode', 'on'), run())


class TagTests(unittest.TestCase):
    def test_the_tag_names_a_scenario_none_or_nothing(self):
        tag = lambda text: contract.spec_tag(text, IDS)
        self.assertEqual(tag(IN_SPEC), 'R1.2')
        self.assertEqual(tag(OUTSIDE), 'none')
        self.assertIsNone(tag(UNTAGGED))
        self.assertEqual(tag('- [P2][CONFIRMED] a.py:1 — x {spec=`r2.1`}'), 'R2.1')
        self.assertEqual(tag('- [P2][CONFIRMED] a.py:1 — x {spec=R9.9, R1.1}'), 'R1.1')
        # An id the task does not have is no tag at all: the finding stays untagged.
        self.assertIsNone(tag('- [P2][CONFIRMED] a.py:1 — x {spec=R9.9}'))

    def test_the_facts_survive_a_spec_brace_on_either_side(self):
        want = {'reach': 'unusual', 'origin': 'new', 'evidence': 'traced'}
        self.assertEqual(contract.facts(OUTSIDE), want)
        self.assertEqual(contract.facts('- [P2][CONFIRMED] a.py:3 — slow {reach=unusual origin=new evidence=traced} {spec=none}'), want)


class GateTests(unittest.TestCase):
    def gate(self, verdict, *findings, on=False, threshold='P2'):
        text = '\n'.join(findings) + '\nFORGE_SPEC: R1.1=met\nFORGE_VERDICT: %s\n' % verdict
        return contract.gate(verdict, text, threshold, IDS if on else None)

    def test_off_and_shadow_block_on_an_outside_finding(self):
        self.assertEqual(self.gate('FAIL', OUTSIDE).decision, 'keep')
        self.assertEqual(self.gate('PASS', OUTSIDE).decision, 'fail')
        self.assertEqual(self.gate('FAIL', OUTSIDE).excused, ())

    def test_on_tolerates_an_outside_finding_at_p2(self):
        result = self.gate('FAIL', OUTSIDE, on=True)
        self.assertEqual((result.decision, result.n_below, len(result.excused)), ('accept', 1, 1))
        self.assertEqual(self.gate('PASS', OUTSIDE, on=True).decision, 'keep')
        self.assertEqual(self.gate('FAIL', OUTSIDE, on=True, threshold='P3').decision, 'accept')

    def test_on_still_blocks_on_a_finding_in_the_spec(self):
        self.assertEqual(self.gate('FAIL', OUTSIDE, IN_SPEC, on=True).decision, 'keep')
        self.assertEqual(self.gate('PASS', OUTSIDE, IN_SPEC, on=True).decision, 'fail')

    def test_on_never_excuses_p0_or_p1(self):
        self.assertEqual(self.gate('FAIL', OUTSIDE_P1, on=True).decision, 'keep')
        self.assertEqual(self.gate('PASS', OUTSIDE_P1, on=True).decision, 'fail')

    def test_an_untagged_or_unknown_tag_blocks_as_today(self):
        self.assertEqual(self.gate('PASS', UNTAGGED, on=True).decision, 'fail')
        self.assertEqual(self.gate('PASS', UNTAGGED.replace('{reach', '{spec=R9.9} {reach'), on=True).decision, 'fail')

    def test_a_finding_without_its_confirmed_tag_is_not_excused(self):
        self.assertEqual(self.gate('PASS', '- [P2] a.py:3 — slow {spec=none}', on=True).decision, 'fail')

    def test_failing_tests_still_block(self):
        text = OUTSIDE + '\nFORGE_TESTS: RAN — FAILED: tests.test_config\nFORGE_VERDICT: FAIL\n'
        self.assertEqual(contract.gate('FAIL', text, 'P2', IDS).decision, 'keep')

    def test_the_command_line_adds_a_field_only_with_a_spec(self):
        with tempfile.TemporaryDirectory() as tmp:
            tdir = Path(tmp)
            (tdir / 'prompt.md').write_text(BRIEF)
            task_spec.build(tdir)
            (tdir / 'qa.last').write_text(OUTSIDE + '\nFORGE_VERDICT: FAIL\n')
            run = lambda *extra: subprocess.run(
                [sys.executable, str(SCRIPTS / 'forge-contract.py'), 'gate', '--verdict', 'FAIL', '--qa-last',
                 str(tdir / 'qa.last'), '--threshold', 'P2', '--known-issues', str(tdir / 'known.md'), *extra],
                text=True, stdout=subprocess.PIPE, check=True).stdout
            self.assertEqual(run(), 'keep\tP2\t1\t0\t0\tfindings\n')
            self.assertFalse((tdir / 'known.md').exists())
            self.assertEqual(run('--spec', str(tdir / 'spec.json')), 'accept\tP2\t1\t0\t1\t-\t1\n')
            known = (tdir / 'known.md').read_text()
            self.assertIn('a 100,000-key section is slow', known)
            self.assertIn("outside the\ntask's spec", known)
            # A spec file that cannot be read gates as if there were none.
            self.assertEqual(run('--spec', str(tdir / 'missing.json')), 'keep\tP2\t1\t0\t0\tfindings\n')


REPORT = '''Done.

## Spec report
- R1.1: done — tests/test_config.py::test_defaults
- **R1.2**: not done — raises ValueError for now
R9.9: done — not a scenario of this task
DISPUTE R1.2: the review wants a warning — the scenario says load() raises
DISPUTE R1.1: <the finding, in a few words> — <what the scenario requires instead>
'''


class ImplementerTests(unittest.TestCase):
    def spec(self):
        return task_spec.parse_spec(BRIEF)

    def test_the_section_lists_the_scenarios_and_the_report_form(self):
        text = task_spec.dwarf_text(self.spec())
        self.assertTrue(text.startswith('## Task spec\n'))
        self.assertIn('  R1.2  Limits section — A negative limit\n', text)
        self.assertIn('  R1.1: done — <the test, or the file:line, that shows it>\n', text)
        self.assertIn('  DISPUTE R1.1: ', text)

    def test_claims_are_read_per_scenario_and_an_unknown_id_is_dropped(self):
        said, disputes = task_spec.claims(REPORT, IDS)
        self.assertEqual(said, {'R1.1': (True, 'tests/test_config.py::test_defaults'),
                                'R1.2': (False, 'raises ValueError for now')})
        self.assertEqual(disputes, [('R1.2', 'the review wants a warning — the scenario says load() raises')])

    def test_the_reviewer_gets_them_as_claims(self):
        text = task_spec.claims_text(self.spec(), REPORT)
        self.assertIn('its own claims; verify each one against the code', text)
        self.assertIn('  - R1.2: not done — raises ValueError for now\n', text)
        self.assertIn('  - R2.1: no report\n', text)
        self.assertIn('  - R1.2: the review wants a warning', text)
        self.assertEqual(task_spec.claims_text(self.spec(), 'implemented\n'), '')


class TallyTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.plan = Path(self.tmp.name)
        self.tdir = self.plan / 'tasks' / 'a'
        self.tdir.mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (self.tdir / 'prompt.md').write_text(BRIEF)
        task_spec.build(self.tdir)
        (self.tdir / 'dwarf.last').write_text(REPORT)

    def review(self, attempt, mode, verdict, status, *lines):
        (self.tdir / 'qa.last').write_text('\n'.join(lines) + '\nFORGE_VERDICT: %s\n' % verdict)
        (self.tdir / 'status').write_text(status + '\n')
        return task_spec.record(self.tdir, str(attempt), mode, verdict, 'P2')

    def test_each_review_is_a_row_and_the_outside_findings_are_proposals(self):
        note = self.review(1, 'shadow', 'FAIL', 'FAIL', OUTSIDE, IN_SPEC, UNTAGGED, 'FORGE_SPEC: R1.1=met R1.2=not-met R2.1=unchecked')
        self.assertIn('1 of 3 scenario(s) met', note)
        self.assertIn('1 finding(s) in the spec, 1 outside it, 1 untagged', note)
        note = self.review(2, 'shadow', 'FAIL', 'FAIL', OUTSIDE, 'FORGE_SPEC: R1.1=met R1.2=met R2.1=MET')
        self.assertIn('would not block with --task-spec on, and the task would pass', note)
        first, second = task_spec.rounds_of(self.tdir)
        self.assertEqual((first['met'], first['not_met'], first['unchecked'], first['unreported']), (1, 1, 1, 0))
        self.assertEqual((first['blocking'], first['blocking_outside'], first['excusable'], first['would_pass']), (3, 1, 1, 0))
        self.assertEqual((first['claims_done'], first['claims_not_done'], first['disputes']), (1, 1, 1))
        self.assertEqual((second['met'], second['would_pass']), (3, 1))
        proposals = (self.tdir / 'spec.proposals.md').read_text()
        self.assertIn('review of attempt 2', proposals)
        self.assertIn('a 100,000-key section is slow', proposals)
        self.assertIn('in shadow, so they blocked', proposals)
        self.assertTrue((self.tdir / 'spec.rounds.tsv').read_text().startswith('# attempt\tmode\t'))

    def test_a_review_with_nothing_outside_removes_the_proposals(self):
        self.review(1, 'on', 'FAIL', 'PASS', OUTSIDE, 'FORGE_SPEC: R1.1=met R1.2=met R2.1=met')
        self.assertIn('did not block this task', (self.tdir / 'spec.proposals.md').read_text())
        self.review(2, 'on', 'PASS', 'PASS', 'FORGE_SPEC: R1.1=met R1.2=met R2.1=met')
        self.assertFalse((self.tdir / 'spec.proposals.md').exists())

    def test_a_reviewer_that_gives_no_line_is_said_so(self):
        self.assertIn('the reviewer gave no FORGE_SPEC line', self.review(1, 'shadow', 'PASS', 'PASS'))
        self.assertEqual(task_spec.rounds_of(self.tdir)[0]['unreported'], 3)

    def test_the_summary_adds_the_tasks_up(self):
        (self.plan / 'task_spec').write_text('shadow\n')
        self.review(1, 'shadow', 'FAIL', 'FAIL', OUTSIDE, 'FORGE_SPEC: R1.1=met R1.2=met R2.1=met')
        data = task_spec.summary(self.plan)
        self.assertEqual(data['mode'], 'shadow')
        self.assertEqual(data['tasks'][0]['met_per_round'], [3])
        self.assertEqual((data['totals']['outside'], data['totals']['excusable'], data['totals']['would_pass_flips']), (1, 1, 1))
        text = task_spec.summary_text(data)
        self.assertIn('reviews that failed and would pass with --task-spec on: 1 of 1', text)
        out = subprocess.run([sys.executable, str(SCRIPTS / 'forge-spec.py'), 'summary', str(self.plan), '--json'],
                             text=True, stdout=subprocess.PIPE, check=True).stdout
        self.assertEqual(json.loads(out)['totals']['reviews'], 1)


class PlannerTests(unittest.TestCase):
    def test_the_rule_is_added_only_with_a_mode(self):
        plain = planner.build_prompt('Do x.', None)
        self.assertEqual(planner.build_prompt('Do x.', None, None), plain)
        self.assertEqual(planner.build_prompt('Do x.', None, 'off'), plain)
        self.assertNotIn('Scenario:', plain)
        shadow = planner.build_prompt('Do x.', None, 'shadow')
        self.assertIn('`#### Scenario: <name>`', shadow)
        self.assertNotIn('does not block the task', shadow)
        self.assertIn('does not block the task unless it is severe', planner.build_prompt('Do x.', None, 'on'))

    def test_the_rules_example_is_a_spec_forge_can_number(self):
        example = planner.TASK_SPEC_RULE.split('For example: `', 1)[1].rsplit('`.', 1)[0].replace('\\n', '\n')
        spec = task_spec.parse_spec('Do x.\n\n' + example + '\n')
        self.assertEqual((spec['source'], ids(spec)), ('scenarios', ['R1.1', 'R1.2']))

    def test_prompt_reads_the_plans_mode(self):
        with tempfile.TemporaryDirectory() as tmp:
            plan = Path(tmp)
            (plan / 'goal.md').write_text('Do x.\n')
            run = lambda: subprocess.run([sys.executable, str(SCRIPTS / 'forge-planner.py'), 'prompt', '--plan', str(plan),
                                          '--goal-file', str(plan / 'goal.md')], text=True, stdout=subprocess.PIPE, check=True)
            run()
            self.assertNotIn('Scenario:', (plan / 'planner.prompt').read_text())
            (plan / 'task_spec').write_text('on\n')
            run()
            self.assertIn('**Write each task\'s acceptance criteria as scenarios.**', (plan / 'planner.prompt').read_text())


if __name__ == '__main__':
    unittest.main()
