"""#264: a brief's `## Out of scope` section binds the reviewer.

Reviews at P2 kept inventing a new edge case each round (an injected `fetch` that ignores its abort
signal, Markdown corner cases), so retries did not converge. Once the brief listed those cases as out
of scope, the tasks passed within one or two attempts. These tests cover the section's parsing, the
review prompt that carries it, the gate that never blocks on a note, the plan advisory, and the
decision page of a task whose reviews stop converging.
"""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import test_forge as fixtures
import test_needs_decision as decisions

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'


def module(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), SCRIPTS / (name + '.py'))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


contract = module('forge-contract')
plan_check = module('forge-plan-check')

BRIEF = '''Add a timeout to the HTTP client. TASK_a

```markdown
## Out of scope
- a fenced example, not an entry
```

## Out of scope ##

These cases are not part of the task:

- a `fetch` that ignores the abort signal beyond
  the race above
- how optional Markdown handling treats code spans
  - nested: double-backtick spans included
1. a body that arrives in 100,000 one-byte chunks

## Acceptance criteria

- python3 -m unittest tests.test_http passes
'''

COVERED_NOTE = ('FORGE_OUT_OF_SCOPE: 1 a fetch that ignores the abort signal — http.py:40, '
                '[P2][CONFIRMED] an injected fetch that never settles hangs the call')
UNCOVERED = '- [P2][CONFIRMED] http.py:12 — the timeout is in seconds, the caller passes ms {reach=realistic origin=new evidence=traced}'


class SectionTests(unittest.TestCase):
    def test_entries_are_the_top_level_items_and_a_fenced_heading_is_not_a_section(self):
        self.assertEqual(contract.out_of_scope_entries(BRIEF), [
            'a `fetch` that ignores the abort signal beyond the race above',
            'how optional Markdown handling treats code spans - nested: double-backtick spans included',
            'a body that arrives in 100,000 one-byte chunks'])

    def test_any_level_a_colon_and_closing_hashes(self):
        for heading in ('# Out of scope', '### out of scope:', '## Out-of-scope #####', '  ## Out of scope'):
            text = 'Body.\n\n%s\n\n- one case\n' % heading
            self.assertEqual(contract.out_of_scope_entries(text), ['one case'], heading)

    def test_the_section_ends_at_the_next_heading_of_its_level(self):
        text = '## Out of scope\n\n- one\n\n### Detail\n\n- two\n\n## Acceptance criteria\n\n- three\n'
        self.assertEqual(contract.out_of_scope_entries(text), ['one', 'two'])

    def test_paragraphs_when_there_is_no_list(self):
        text = '## Out of scope\n\nA fetch that ignores\nthe signal.\n\nCode spans.\n'
        self.assertEqual(contract.out_of_scope_entries(text), ['A fetch that ignores the signal.', 'Code spans.'])

    def test_no_section_an_empty_one_and_lookalikes_give_nothing(self):
        for text in ('', 'Plain brief.\n', '## Out of scope\n\n## Acceptance criteria\n\n- x\n',
                     '##Out of scope\n- x\n', '    ## Out of scope\n- x\n', '## Out of scope for now\n- x\n',
                     '~~~\n## Out of scope\n- x\n~~~\n'):
            self.assertEqual(contract.out_of_scope_entries(text), [], repr(text))

    def test_a_shorter_fence_inside_a_longer_one_does_not_close_it(self):
        text = '````\n```\n## Out of scope\n- x\n```\n````\n## Out of scope\n- y\n'
        self.assertEqual(contract.out_of_scope_entries(text), ['y'])


class PromptTests(unittest.TestCase):
    ENTRIES = ['a fetch that ignores the abort signal', 'how code spans are treated']

    def test_the_tail_says_the_entries_bind_and_numbers_them(self):
        for kind in ('task', 'script', 'solo', 'group'):
            tail = contract.qa_text('tail', kind, out_of_scope=self.ENTRIES)
            flat = ' '.join(tail.split())
            self.assertIn('These entries bind your review', flat, kind)
            self.assertIn('FORGE_OUT_OF_SCOPE: <entry number>', flat, kind)
            self.assertIn('A problem no entry covers is a finding as usual', flat, kind)
            self.assertIn('  1. a fetch that ignores the abort signal\n  2. how code spans are treated\n', tail, kind)
            # Before the verdict lines, and an echo of the paragraph is not a finding.
            self.assertLess(tail.index('These entries bind'), tail.index('End your reply with exactly one line'))
            self.assertEqual(contract.parse_findings(tail), [], kind)
            self.assertEqual([line for line in tail.splitlines()[:-2] if len(line) > 95], [], kind)

    def test_a_group_numbers_each_member_entry(self):
        tail = contract.qa_text('tail', 'group', out_of_scope=[('a.1', 'one'), ('b.1', 'two')])
        self.assertIn('  a.1. one\n  b.1. two\n', tail)

    def test_no_entries_and_other_kinds_print_nothing(self):
        self.assertEqual(contract.qa_text('tail', 'task', out_of_scope=[]), contract.qa_text('tail', 'task'))
        for kind in ('final', 'sweep', 'adopt'):
            self.assertNotIn('FORGE_OUT_OF_SCOPE', contract.qa_text('tail', kind, out_of_scope=self.ENTRIES), kind)

    def test_the_command_line_reads_the_brief(self):
        with tempfile.TemporaryDirectory() as tmp:
            brief = Path(tmp) / 'prompt.md'
            brief.write_text(BRIEF)
            run = subprocess.run([sys.executable, str(SCRIPTS / 'forge-contract.py'), 'qa', '--part', 'tail',
                                  '--brief', str(brief)], capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertIn('  3. a body that arrives in 100,000 one-byte chunks\n', run.stdout)
            self.assertNotIn('fenced example', run.stdout)
            missing = subprocess.run([sys.executable, str(SCRIPTS / 'forge-contract.py'), 'qa', '--part', 'tail',
                                      '--brief', str(Path(tmp) / 'nope.md')], capture_output=True, text=True,
                                     encoding='utf-8')
            self.assertEqual((missing.returncode, missing.stdout), (0, contract.qa_text('tail', 'task')))


class GateTests(unittest.TestCase):
    def test_a_covered_case_does_not_block_and_an_uncovered_one_does(self):
        covered = 'Looked at the timeout.\n%s\nFORGE_VERDICT: PASS\n' % COVERED_NOTE
        self.assertEqual(contract.gate('PASS', covered, 'P2').decision, 'keep')
        self.assertEqual(contract.parse_findings(covered), [])
        both = covered.replace('FORGE_VERDICT', UNCOVERED + '\n\nFORGE_VERDICT')
        result = contract.gate('PASS', both, 'P2')
        self.assertEqual((result.decision, result.worst, result.n_confirmed), ('fail', 'P2', 1))

    def test_the_note_names_its_entry(self):
        notes = contract.out_of_scope_notes('- %s\n  FORGE_OUT_OF_SCOPE: <entry number> <the entry>\n' % COVERED_NOTE)
        self.assertEqual(len(notes), 1)
        self.assertTrue(notes[0].startswith('1 a fetch that ignores the abort signal'))

    def test_a_note_written_after_a_finding_on_its_line_still_blocks(self):
        # Only a line of its own is a note: a finding with the word in its tail is a finding.
        text = '- [P1][CONFIRMED] http.py:3 — breaks FORGE_OUT_OF_SCOPE: 1 x\nFORGE_VERDICT: PASS\n'
        self.assertEqual(contract.gate('PASS', text, 'P2').decision, 'fail')


class PlanAdvisoryTests(unittest.TestCase):
    def notes(self, prompts):
        with tempfile.TemporaryDirectory() as tmp:
            plan = Path(tmp)
            rows = ''.join('%s\t-\tlow\t%s.py\tsol\topus\t%s\n' % (tid, tid, tid) for tid in prompts)
            (plan / 'tasks.tsv').write_text(rows)
            for tid, text in prompts.items():
                (plan / 'tasks' / tid).mkdir(parents=True)
                (plan / 'tasks' / tid / 'prompt.md').write_text(text + '\n\n## Acceptance criteria\n\n- it works\n')
            return [(tid, note) for tid, note in plan_check.size_notes(plan) if 'Out of scope' in note]

    def test_edge_prone_tasks_without_the_section_are_named(self):
        found = self.notes({'http': 'Add a timeout to every request.',
                            'md': 'Parse the Markdown tables.',
                            'scoped': 'Parse the input format.\n\n## Out of scope\n\n- form feeds after a row',
                            'plain': 'Rename the config key.',
                            'code': 'Rename the key; `cargo test parser` passes.\n\n```\nparse(x)\n```'})
        self.assertEqual([tid for tid, _ in found], ['http', 'md'])
        self.assertIn('the prompt is about timeout', found[0][1])
        self.assertIn('a reviewer records a case an entry covers as a note', found[0][1])


class ReplayTests(unittest.TestCase):
    """A task's review with the fake reviewer: the brief's entries reach the prompt and bind the gate."""
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario

    def plan_of(self, prompt):
        p = self.root / 'plan'
        p.mkdir()
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (p / 'tasks' / 'a').mkdir(parents=True)
        (p / 'tasks' / 'a' / 'prompt.md').write_text(prompt)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def test_a_covered_finding_does_not_block(self):
        p = self.plan_of(BRIEF)
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': COVERED_NOTE}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'status').read_text().strip(), 'PASS')
        prompt = (tdir / 'qa.input').read_text()
        self.assertIn('These entries bind your review', ' '.join(prompt.split()))
        self.assertIn('  1. a `fetch` that ignores the abort signal beyond the race above\n', prompt)
        # A scheduled task's notes go to its task.out.
        self.assertIn("a: the reviewer set 1 case(s) aside under the brief's Out of scope", (tdir / 'task.out').read_text())
        self.assertIn('FORGE_OUT_OF_SCOPE: 1 a fetch that ignores the abort signal', (tdir / 'qa.last').read_text())

    def test_an_uncovered_finding_still_blocks(self):
        p = self.plan_of(BRIEF)
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': COVERED_NOTE + '\n' + UNCOVERED}})
        self.run_script('forge-parallel.sh', 'run', p)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'status').read_text().strip(), 'FAIL')
        self.assertEqual((tdir / 'qa.gate').read_text().split('\t')[1], 'fail')

    def test_a_brief_without_the_section_adds_nothing_to_the_prompt(self):
        p = self.plan_of('Implement change. TASK_a\n\n## Acceptance criteria\n\n- done\n')
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': ''}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertNotIn('FORGE_OUT_OF_SCOPE', (p / 'tasks' / 'a' / 'qa.input').read_text())


# Reviews that each invent a new unusual case: the ledger sees a moving target.
INVENTED = ['- [P2][CONFIRMED] alpha.py:1 — an injected fetch that ignores its signal hangs {reach=unusual origin=new evidence=traced}',
            '- [P2][CONFIRMED] beta.py:2 — a body stream that never ends hangs {reach=unusual origin=new evidence=traced}',
            '- [P2][CONFIRMED] gamma.py:3 — widget tolerance is computed wrongly {reach=realistic origin=new evidence=traced}']


class ConvergingDecisionTests(decisions.DecisionCase):
    def test_the_decision_page_suggests_an_out_of_scope_entry_with_the_invented_cases(self):
        p = self.plan_of(window=2)
        table = {'a.qa.1': {'verdict': 'FAIL', 'findings': INVENTED[0]},
                 'a.qa.2': {'verdict': 'FAIL', 'findings': INVENTED[1] + '\n' + INVENTED[2]}}
        table.update({'a.dwarf.%d' % n: {'content': 'try %d' % n} for n in range(1, 6)})
        self.scenario(table)
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 5)
        self.assertEqual(r.returncode, 5, r.stdout)
        text = (p / 'tasks/a/decision.md').read_text()
        self.assertEqual(text.splitlines()[0], 'reasons: converging')
        clarify = text.index('clarify the brief:')
        first = text.index('First choice: add an "## Out of scope" entry for the cases the last reviews')
        self.assertLess(clarify, first)
        self.assertLess(first, text.index('a named model:'))
        self.assertIn("Candidates, the last reviews' new findings with reach=unusual:\n"
                      '                            - [P2][CONFIRMED] alpha.py:1 — an injected fetch that ignores its signal hangs\n'
                      '                            - [P2][CONFIRMED] beta.py:2 — a body stream that never ends hangs\n', text)
        self.assertNotIn('widget tolerance', text.split('Candidates')[1])
        ledger = subprocess.run([sys.executable, str(SCRIPTS / 'forge-ledger.py'), 'candidates', str(p / 'tasks/a')],
                                capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(ledger.returncode, 0, ledger.stderr)
        self.assertEqual(len(ledger.stdout.splitlines()), 2)

    def test_another_reason_does_not_suggest_it(self):
        p, _ = self.split_plan()
        text = (p / 'tasks/a/decision.md').read_text()
        self.assertNotIn('converging', text.splitlines()[0])
        self.assertNotIn('Out of scope', text)


if __name__ == '__main__':
    unittest.main()
