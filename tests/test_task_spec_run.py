"""#356: the task spec in a replayed run, with the fake implementer and reviewer.

Off, nothing is added to a prompt or to the task dir. In shadow both sides get the numbered
scenarios, the review is tallied and a finding outside the spec blocks as it always did. On, a
review whose only findings are outside the spec at P2 or P3 passes, and they are kept as proposals.
The pure parts are in test_task_spec.
"""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import unittest

import test_auto as auto
import test_forge as fixtures
import test_task_spec as pure

BRIEF = pure.BRIEF
REPORT = pure.REPORT
SPEC_LINE = 'FORGE_SPEC: R1.1=met R1.2=met R2.1=met'


class ReplayTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario

    def plan_of(self, *flags, prompt=BRIEF):
        p = self.root / 'plan'
        p.mkdir(exist_ok=True)
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (p / 'tasks' / 'a').mkdir(parents=True, exist_ok=True)
        (p / 'tasks' / 'a' / 'prompt.md').write_text(prompt)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *flags)
        self.assertEqual(r.returncode, 0, r.stdout)
        return p, r.stdout

    def test_off_adds_nothing(self):
        p, out = self.plan_of()
        self.assertNotIn('task spec', out)
        self.scenario({'a.dwarf.1': {'message': REPORT}, 'a.qa.1': {'verdict': 'PASS', 'findings': SPEC_LINE}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertFalse((p / 'task_spec').exists())
        for name in ('spec.json', 'spec.md', 'spec.rounds.tsv', 'spec.proposals.md'):
            self.assertFalse((tdir / name).exists(), name)
        self.assertNotIn('## Task spec', (tdir / 'dwarf.input').read_text())
        review = (tdir / 'qa.input').read_text()
        self.assertNotIn('FORGE_SPEC', review)
        self.assertNotIn('spec report', review)
        self.assertEqual(len((tdir / 'qa.gate').read_text().rstrip('\n').split('\t')), 7)

    def test_shadow_tallies_and_blocks_as_before(self):
        p, out = self.plan_of('--task-spec', 'shadow')
        self.assertIn('task spec: shadow — 3 scenario(s) over 1 task(s) (1 from scenarios in the brief)', out)
        self.assertEqual((p / 'task_spec').read_text(), 'shadow\n')
        self.scenario({'a.dwarf.1': {'message': REPORT},
                       'a.qa.1': {'verdict': 'FAIL', 'findings': pure.OUTSIDE + '\n' + SPEC_LINE}})
        self.run_script('forge-parallel.sh', 'run', p)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'status').read_text().strip(), 'FAIL')
        self.assertEqual(len((tdir / 'qa.gate').read_text().rstrip('\n').split('\t')), 7)
        work = (tdir / 'dwarf.input').read_text()
        self.assertIn('## Task spec\n', work)
        self.assertIn('  R1.2  Limits section — A negative limit\n', work)
        review = (tdir / 'qa.input').read_text()
        self.assertIn('  R1.2  Limits section — A negative limit\n', review)
        self.assertIn('{spec=<id>}', review)
        self.assertIn('recorded for measurement only: they change', review)
        self.assertIn("The implementer's spec report (its own claims; verify each one against the code):", review)
        self.assertIn('  - R1.2: not done — raises ValueError for now\n', review)
        row = pure.task_spec.rounds_of(tdir)[0]
        self.assertEqual((row['mode'], row['status'], row['met'], row['outside'], row['excusable'], row['would_pass']),
                         ('shadow', 'FAIL', 3, 1, 1, 1))
        self.assertIn('a 100,000-key section is slow', (tdir / 'spec.proposals.md').read_text())
        self.assertIn('a: task spec: 3 of 3 scenario(s) met', (tdir / 'task.out').read_text())

    def test_on_passes_a_review_whose_findings_are_all_outside_the_spec(self):
        p, out = self.plan_of('--task-spec', 'on')
        self.assertIn('task spec: on — 3 scenario(s)', out)
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': pure.OUTSIDE + '\n' + SPEC_LINE}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'status').read_text().strip(), 'PASS')
        gate = (tdir / 'qa.gate').read_text().rstrip('\n').split('\t')
        self.assertEqual((gate[1], gate[-1], len(gate)), ('accept', '1', 8))
        self.assertIn('a 100,000-key section is slow', (tdir / 'known_issues.md').read_text())
        self.assertIn('did not block this task', (tdir / 'spec.proposals.md').read_text())
        self.assertIn("outside the task's spec (1 marked {spec=none})", (tdir / 'task.out').read_text())
        self.assertIn('It does not block and does not by itself justify FAIL', (tdir / 'qa.input').read_text())

    def test_on_still_blocks_a_severe_finding_and_one_in_the_spec(self):
        for finding in (pure.OUTSIDE_P1, pure.IN_SPEC, pure.UNTAGGED):
            with self.subTest(finding=finding):
                self.setUp()
                p, _ = self.plan_of('--task-spec', 'on')
                self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': finding + '\n' + SPEC_LINE}})
                self.run_script('forge-parallel.sh', 'run', p)
                self.assertEqual((p / 'tasks' / 'a' / 'status').read_text().strip(), 'FAIL')

    def test_a_dispute_reaches_the_next_review(self):
        p, _ = self.plan_of('--task-spec', 'shadow')
        self.scenario({
            'a.qa.1': {'verdict': 'FAIL', 'findings': pure.IN_SPEC + '\nFORGE_SPEC: R1.1=met R1.2=not-met R2.1=met'},
            'a.dwarf.2': {'content': 'second attempt', 'message': 'Kept as it is.\nDISPUTE R1.2: a negative limit is accepted — the scenario only names load()\n'
                                     'R1.1: done — a.txt:1\nR1.2: done — a.txt:1\nR2.1: done — docs/config.md:3\n'},
            'a.qa.2': {'verdict': 'PASS', 'findings': SPEC_LINE}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', '1')
        self.assertEqual(r.returncode, 0, r.stdout)
        tdir = p / 'tasks' / 'a'
        self.assertEqual((tdir / 'status').read_text().strip(), 'PASS')
        # The implementer's retry is told the finding with its scenario, and what the ids mean.
        work = (tdir / 'dwarf.input').read_text()
        self.assertIn('{spec=R1.2}', work)
        self.assertIn('  DISPUTE R1.1: ', work)
        review = (tdir / 'qa.input').read_text()
        self.assertIn('The implementer disputes these findings of the last review.', review)
        self.assertIn('  - R1.2: a negative limit is accepted — the scenario only names load()\n', review)
        rows = pure.task_spec.rounds_of(tdir)
        self.assertEqual([(row['attempt'], row['met'], row['disputes']) for row in rows], [('1', 2, 0), ('2', 3, 1)])

    def test_the_environment_sets_it_and_the_flag_wins(self):
        self.env['FORGE_TASK_SPEC'] = 'on'
        p, out = self.plan_of()
        self.assertEqual((p / 'task_spec').read_text(), 'on\n')
        self.assertTrue((p / 'tasks' / 'a' / 'spec.md').is_file())
        _, out = self.plan_of('--task-spec', 'off')
        self.assertFalse((p / 'task_spec').exists())
        self.assertNotIn('task spec', out)
        # What the plan has stays when the environment says something else.
        self.env['FORGE_TASK_SPEC'] = 'shadow'
        self.plan_of('--task-spec', 'on')
        self.plan_of()
        self.assertEqual((p / 'task_spec').read_text(), 'on\n')

    def test_a_bad_value_is_refused(self):
        p, _ = self.plan_of()
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--task-spec', 'maybe')
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn('--task-spec must be off, shadow or on', r.stdout)

    def test_plain_criteria_get_one_scenario_each(self):
        p, out = self.plan_of('--task-spec', 'shadow', prompt=pure.PLAIN)
        self.assertIn('3 scenario(s) over 1 task(s) (1 from plain criteria)', out)
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': 'FORGE_SPEC: R1.1=met R1.2=met R1.3=unchecked'}})
        self.run_script('forge-parallel.sh', 'run', p)
        tdir = p / 'tasks' / 'a'
        self.assertIn('  R1.3  the docs name the section\n', (tdir / 'qa.input').read_text())
        row = pure.task_spec.rounds_of(tdir)[0]
        self.assertEqual((row['met'], row['unchecked']), (2, 1))


SCENARIO_CRITERIA = ('\n\n## Acceptance criteria\n\n### Requirement: The file\n\n#### Scenario: It exists\n\n'
                     '- **WHEN** the task is done\n- **THEN** a.txt exists\n')


class AutoTests(auto.AutoCase):
    def test_auto_tells_the_planner_and_numbers_its_scenarios(self):
        result, plan = self.planned('plan', auto.task('a', prompt='Implement change. TASK_a' + SCENARIO_CRITERIA),
                                    args=('--task-spec', 'on'))
        self.assertEqual((plan / 'task_spec').read_text(), 'on\n')
        prompt = (plan / 'planner.prompt').read_text()
        self.assertIn("**Write each task's acceptance criteria as scenarios.**", prompt)
        self.assertIn('does not block the task unless it is severe', prompt)
        self.assertIn('task spec: on — 1 scenario(s) over 1 task(s) (1 from scenarios in the brief)', result.stdout)
        self.assertEqual(pure.task_spec.load_spec(plan / 'tasks' / 'a')['scenarios'][0]['label'], 'The file — It exists')

    def test_auto_without_the_flag_asks_for_nothing(self):
        result, plan = self.planned('plan', auto.task('a'))
        self.assertFalse((plan / 'task_spec').exists())
        self.assertNotIn('Scenario:', (plan / 'planner.prompt').read_text())
        self.assertNotIn('task spec', result.stdout)

    def test_a_small_goal_without_a_planner_is_numbered_from_the_request(self):
        result, plan = self.auto('plan', '--task-spec', 'shadow')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("from the request's requirements", result.stdout)
        spec = pure.task_spec.load_spec(plan / 'tasks' / 'task')
        self.assertEqual(spec['source'], 'request')
        self.assertEqual(spec['scenarios'][-1]['label'], 'The tests for the files you changed pass.')


if __name__ == '__main__':
    unittest.main()
