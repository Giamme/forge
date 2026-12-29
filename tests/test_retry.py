"""End-to-end behaviour of the decomposed runner's retry, resume and verify-rerun paths.

Uses the same fake agent CLI as test_forge.py, driven per call through SCENARIO. The
fixtures are borrowed rather than inherited: subclassing ForgeTests would run all of its
tests again under this class."""
from pathlib import Path
import unittest

import test_forge as fixtures


class RetryTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def plan_of(self, rows):
        """rows: (id, deps, files). One prompt per task carrying TASK_<id> for the fake."""
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text(''.join(f'{i}\t{d}\tlow\t{f}\tsol\topus\t{i.upper()}\n' for i, d, f in rows))
        for i, _d, _f in rows:
            t = p / 'tasks' / i; t.mkdir(parents=True)
            (t / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + i)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def text(self, plan, name):
        return (plan / name).read_text().strip()

    # --- in-run retry -------------------------------------------------------------
    def test_retry_failed_merges_after_a_failing_review_without_a_second_command(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('b', 'a', 'b.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'},
                       'a.dwarf.2': {'content': 'fixed'}})    # a real fix changes the diff
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls().count('dwarf'), 3)   # a twice, b once
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '2')
        self.assertTrue((p / 'tasks/a/merged').exists() and (p / 'tasks/b/merged').exists())
        self.assertIn('previous attempt was reviewed', (p / 'tasks/a/dwarf.input').read_text())
        self.assertIn('[P1][CONFIRMED]', (p / 'tasks/a/dwarf.input').read_text())

    def test_a_flipped_pass_is_retried_with_the_forge_note_above_the_report_and_a_plain_fail_has_none(self):
        finding = '- [P2][CONFIRMED] a.txt:1 — edge case breaks (empty input)'
        note = ("forge: the reviewer's verdict was PASS, but this report lists CONFIRMED findings at or above "
                "the `P2` blocking threshold, so forge failed the attempt. Fix those findings.")
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': finding}, 'a.dwarf.2': {'content': 'fixed'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        carried = (p / 'tasks/a/retry_findings.md').read_text()
        self.assertTrue(carried.startswith(note + '\n\n'), carried)
        self.assertIn(finding, carried)
        self.assertIn(note, (p / 'tasks/a/dwarf.input').read_text())

    def test_a_plain_fails_retry_findings_carry_no_forge_note(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'},
                       'a.dwarf.2': {'content': 'fixed'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertNotIn('forge: the reviewer', (p / 'tasks/a/retry_findings.md').read_text())
        self.assertNotIn('forge: the reviewer', (p / 'tasks/a/dwarf.input').read_text())

    def test_a_later_attempt_that_never_reached_the_gate_leaves_no_gate_decision(self):
        # Attempt 1 is a flipped PASS (qa.gate says `fail`); attempt 2's review is voided before the
        # gate runs. Its retry note and `accept` read qa.gate, so none may be left from attempt 1.
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': '- [P2][CONFIRMED] a.txt:1 — edge case breaks'},
                       'a.dwarf.2': {'content': 'fixed'},
                       'a.qa.2': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — still broken'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertTrue(self.text(p, 'tasks/a/qa.gate').startswith('P2\tfail'))
        self.env['MUTATE'] = '1'
        self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual((self.text(p, 'tasks/a/status'), self.text(p, 'tasks/a/attempt')), ('INVALIDATED', '2'))
        self.assertFalse((p / 'tasks/a/qa.gate').exists())

    def test_without_the_flag_the_failure_still_waits_for_a_human(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('b', 'a', 'b.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL'}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.text(p, 'tasks/a/status'), 'FAIL')
        self.assertEqual(self.text(p, 'tasks/b/status'), 'BLOCKED')
        self.assertEqual(self.calls().count('dwarf'), 1)

    def test_a_retry_that_keeps_its_code_is_judged_once_and_not_retried_a_second_time(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        # both retries write nothing: their diffs are byte-identical to the first
        self.scenario({'a.qa.*': {'verdict': 'FAIL'}, 'a.dwarf.2': {'no_edit': True}, 'a.dwarf.3': {'no_edit': True}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 5)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa', 'dwarf'])
        self.assertTrue((p / 'tasks/a/noretry').exists())
        self.assertIn('byte-identical', self.text(p, 'tasks/a/qa.last'))

    def test_an_implementer_that_is_right_to_keep_its_code_passes(self):
        # The task sets some old tests aside, the reviewer reports them as failing, and a PASS becomes a
        # FAIL. The implementer rightly changes nothing: that used to end the task with nothing delivered.
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'PASS', 'findings': 'FORGE_TESTS: RAN — FAILED: test_old'},
                       'a.dwarf.2': {'no_edit': True, 'message': 'I changed nothing: the task leaves test_old alone.'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])
        self.assertTrue((p / 'tasks/a/merged').exists())
        given = (p / 'tasks/a/qa.input').read_text()
        self.assertIn('### Changes since that review\nNone: the implementer kept the code', given)
        self.assertIn('I changed nothing: the task leaves test_old alone.', given)
        self.assertIn('FAILED: test_old', given)

    def test_new_code_after_a_judged_answer_earns_the_next_answer_a_review(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.*': {'verdict': 'FAIL'}, 'a.dwarf.2': {'no_edit': True}, 'a.dwarf.3': {'content': 'third'},
                       'a.dwarf.4': {'no_edit': True}, 'a.qa.4': {'verdict': 'PASS'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 5, '--escalate-after', 0)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa'] * 4)

    def test_clarifying_the_brief_re_reviews_unchanged_code_while_unchanged_brief_refuses(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL'}, 'a.dwarf.2': {'no_edit': True}, 'a.qa.2': {'verdict': 'FAIL'},
                       'a.dwarf.3': {'no_edit': True}, 'a.qa.3': {'verdict': 'PASS'}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        # Clarify the brief so the unchanged code is reviewed again against the updated scope.
        prompt_path = p / 'tasks/a/prompt.md'
        prompt_path.write_text(prompt_path.read_text() + '\nScope note: minimal output is acceptable.\n')
        r2 = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r2.returncode, 5, r2.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'], r2.stdout)
        self.assertIn('brief changed since the last review', r2.stdout)
        self.assertFalse((p / 'tasks/a/noretry').exists())
        # Retrying again with the same code and no further brief change is still refused.
        r3 = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r3.returncode, 5, r3.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa', 'dwarf'], r3.stdout)
        self.assertTrue((p / 'tasks/a/noretry').exists())

    def test_the_retry_hint_names_the_failed_task_and_the_flag(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.*': {'verdict': 'FAIL'}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertIn('--retry-failed', r.stdout)
        self.assertIn('retry', r.stdout)

    # --- QA-only resume -------------------------------------------------------------
    def test_a_reviewer_with_no_verdict_is_asked_again_without_rerunning_the_dwarf(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'none', 'findings': 'looks fine to me, but no verdict line'}})
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(self.text(p, 'tasks/a/status'), 'UNKNOWN', r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])      # QA only: the code did not change
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '1')       # and no attempt was spent
        self.assertTrue((p / 'tasks/a/merged').exists())

    def test_run_with_retry_failed_also_asks_an_unverdicted_review_again(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'none', 'findings': 'no verdict'}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])

    def test_retry_failed_reviews_an_invalidated_attempt_again_without_rerunning_the_dwarf(self):
        # The reviewer changed its review copy, so its verdict counts for nothing; the committed
        # work did not change, so the retry is a fresh review of it, not a new attempt (#95).
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'mutate': True}})
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '1')
        self.assertTrue((p / 'tasks/a/merged').exists())

    def test_retry_failed_leaves_an_invalidation_from_outside_the_review_to_a_human(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'mutate': True}})
        self.run_script('forge-parallel.sh', 'run', p)
        (p / 'tasks/a/invalidated.reason').unlink()       # as a merge-time invalidation leaves it
        self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(self.text(p, 'tasks/a/status'), 'INVALIDATED')
        self.assertEqual(self.calls(), ['dwarf', 'qa'])

    def test_a_run_stopped_during_the_review_retries_only_the_review(self):
        # #146: stopped after the attempt committed, before a verdict. A new implementer would keep
        # the code and be refused as identical to the previous attempt, unreviewed.
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'none', 'findings': 'no verdict'}})
        self.run_script('forge-parallel.sh', 'run', p)
        t = p / 'tasks/a'
        (t / 'status').write_text('INTERRUPTED\n')   # what a stop during the review leaves:
        (t / 'attempts.tsv').unlink()                 # the attempt never ended
        (t / 'qa.last').unlink()
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('the run stopped during its review', r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '1')
        self.assertTrue((t / 'merged').exists())

    def test_a_run_stopped_after_its_review_ended_runs_the_implementer_again(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'},
                       'a.dwarf.2': {'content': 'fixed'}})
        self.run_script('forge-parallel.sh', 'run', p)
        (p / 'tasks/a/status').write_text('INTERRUPTED\n')   # attempt 1 has its row: it was judged
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '2')

    def test_a_stale_resume_marker_falls_back_to_the_full_task(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'none', 'findings': 'no verdict line here'},
                       'a.dwarf.2': {'content': 'second attempt'}})
        self.run_script('forge-parallel.sh', 'run', p)
        wt = Path(self.text(p, 'wt_root')) / 'a'
        (wt / 'a.txt').write_text('edited after review\n')      # the worktree no longer matches
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.calls().count('dwarf'), 2)
        self.assertEqual(self.text(p, 'tasks/a/attempt'), '2')

    # --- escalation policy -----------------------------------------------------------
    def pooled_plan(self, *pools):
        """One low task on sol, planned with the given tier pools (the escalation ladder)."""
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (p / 'tasks' / 'a').mkdir(parents=True)
        (p / 'tasks' / 'a' / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_a')
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *pools)
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def three_failures(self, then=None):
        # Each attempt writes something new, so no retry is the byte-identical kind.
        table = {'a.qa.%d' % n: {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — still broken'}
                 for n in (1, 2, 3)}
        table.update({'a.dwarf.%d' % n: {'content': 'try %d' % n} for n in (1, 2, 3, 4, 5)})
        table.update(then or {})
        self.scenario(table)

    def spent_on(self, p):
        return [(r[1], r[2], r[4]) for r in (line.split('\t') for line in
                                             (p / 'tasks/a/attempts.tsv').read_text().splitlines())]

    def test_the_fourth_attempt_after_three_failures_goes_a_tier_up(self):
        p = self.pooled_plan('--dwarf-low', 'sol', '--dwarf-high', 'astra')
        self.three_failures()
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 3)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.spent_on(p), [('1', 'FAIL', 'sol'), ('2', 'FAIL', 'sol'), ('3', 'FAIL', 'sol'),
                                            ('4', 'PASS', 'astra')])
        self.assertIn('model=gpt-6.2-astra', (p / 'tasks/a/dwarf.resolved').read_text())
        self.assertEqual((p / 'tasks/a/escalations.tsv').read_text().split('\t')[1:], ['3', 'sol', 'astra', 'policy\n'])
        self.assertIn('escalating from sol to astra', r.stdout)
        self.assertNotIn('No such file or directory', r.stdout)
        self.assertNotIn('retry_per_model', r.stdout)

    def test_with_no_stronger_model_the_task_stops_with_a_split_suggestion(self):
        p = self.pooled_plan('--dwarf-low', 'sol')
        self.three_failures()
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 5)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.calls().count('dwarf'), 3)          # budget left, but no fourth sol attempt
        self.assertIn('already in the highest tier', (p / 'tasks/a/split.suggested').read_text())
        self.assertIn('split suggested', r.stdout)
        self.assertEqual((p / 'tasks/a/status').read_text().strip(), 'NEEDS_DECISION')   # #69: a person decides
        # A plain retry is refused the same way; naming a model is the human's call, with a reason.
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual((r.returncode, self.calls().count('dwarf')), (2, 3), r.stdout)
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a', '--dwarf', 'sol', '--reason', 'try sol again', '--approved')
        self.assertEqual((r.returncode, self.calls().count('dwarf')), (0, 4), r.stdout)
        self.assertFalse((p / 'tasks/a/escalations.tsv').exists())   # the same model is no escalation

    def test_a_spent_budget_still_reports_the_escalation_due(self):
        p = self.pooled_plan('--dwarf-low', 'sol', '--dwarf-high', 'astra')
        self.three_failures()
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 2)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertIn('its next retry goes to astra', r.stdout)

    def test_escalate_after_zero_keeps_retrying_the_same_model(self):
        p = self.pooled_plan('--dwarf-low', 'sol', '--dwarf-high', 'astra')
        self.three_failures()
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 3, '--escalate-after', 0)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual([spec for _, _, spec in self.spent_on(p)], ['sol'] * 4)
        self.assertFalse((p / 'tasks/a/escalations.tsv').exists())

    # --- attempt log -----------------------------------------------------------------
    def test_every_entry_is_logged_for_audit(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL'}, 'a.dwarf.2': {'content': 'fixed'}})
        self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        rows = [line.split('\t') for line in (p / 'tasks/a/attempts.tsv').read_text().splitlines()]
        self.assertEqual([(r[1], r[2]) for r in rows], [('1', 'FAIL'), ('2', 'PASS')])

    # --- verification reruns ----------------------------------------------------------
    def flaky_command(self):
        marker = self.root / 'flake-marker'    # outside every worktree, so the tree stays unchanged
        return f'if [ -e {marker} ]; then exit 0; else touch {marker}; echo first-run-failed; exit 1; fi'

    def test_a_flaky_verify_command_passes_on_rerun_and_says_so(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify', self.flaky_command())
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.text(p, 'verification.status'), 'PASS')
        self.assertTrue((p / 'verification.flaky').exists())
        self.assertIn('first-run-failed', (p / 'verification.log').read_text())
        self.assertEqual(self.text(p, 'verification.exit'), '0')
        self.assertIn('FLAKY', r.stdout)

    def test_verify_retries_zero_keeps_the_strict_single_run(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify', self.flaky_command(), '--verify-retries', 0)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.text(p, 'verification.status'), 'FAIL')
        self.assertFalse((p / 'verification.flaky').exists())
        self.assertFalse((p / 'verification.retry.log').exists())
        self.assertNotIn('jev_retry', (p / 'verification.runs.tsv').read_text())
        self.assertFalse((p / 'verification.jev.json').exists())

    def run_kinds(self, plan):
        return [line.split('\t')[1] for line in (plan / 'verification.runs.tsv').read_text().splitlines()]

    def test_a_consistently_failing_verify_still_fails_after_the_rerun(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify', 'echo nope; exit 9')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.text(p, 'verification.exit'), '9')
        self.assertFalse((p / 'verification.flaky').exists())
        self.assertEqual(self.text(p, 'verification.status'), 'FAIL')
        self.assertEqual(self.run_kinds(p), ['initial', 'rerun'])   # no verify-subset: the whole command again

    def with_subset(self, subset):
        """A tracked test file the failing log can name, and the repository's verify-subset."""
        (self.repo / 'tests').mkdir(exist_ok=True)
        (self.repo / 'tests' / 'test_x.py').write_text('# a test module\n')
        (self.repo / '.forge').mkdir(exist_ok=True)
        (self.repo / '.forge' / 'verify-subset').write_text(subset)
        self.git('add', 'tests/test_x.py'); self.git('commit', '-qm', 'tests')

    def test_a_regression_is_confirmed_by_its_failing_tests_without_a_full_rerun(self):
        # #112: one deterministic failure used to cost a second full suite.
        seen = self.root / 'subset-args'
        self.with_subset('echo {files} > %s; echo still-failing; exit 1\n' % seen)
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify',
                            'echo "FAIL: test_y (test_x.Case.test_y)"; exit 1')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.text(p, 'verification.status'), 'FAIL')
        self.assertEqual(self.run_kinds(p), ['initial', 'failing'])
        self.assertEqual(seen.read_text().strip(), 'tests/test_x.py')
        self.assertIn('still-failing', (p / 'verification.failing.log').read_text())
        self.assertFalse((p / 'verification.retry.log').exists())

    def test_failing_tests_that_pass_alone_still_need_the_full_rerun(self):
        # Their pass says nothing about the rest of the command: the flaky verdict needs the whole command.
        self.with_subset('true {files}\n')
        marker = self.root / 'flake-marker'
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify',
                            f'if [ -e {marker} ]; then exit 0; fi; touch {marker}; '
                            'echo "FAIL: test_y (test_x.Case.test_y)"; exit 1')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.run_kinds(p), ['initial', 'failing', 'rerun'])
        self.assertTrue((p / 'verification.flaky').exists())

    def test_retry_defers_verification_while_tasks_remain_to_run(self):
        # #112: the run that dispatches them verifies the same branch minutes later.
        count = self.root / 'verifications'
        p = self.plan_of([('a', '-', 'a.txt'), ('b', 'a', 'b.txt'), ('c', '-', 'c.txt')])
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'},
                       'a.dwarf.2': {'content': 'fixed'}})
        verify = f'echo x >> {count}'
        self.run_script('forge-parallel.sh', 'run', p, '--verify', verify)
        runs = count.read_text().count('x')
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('MERGED', (p / 'results.tsv').read_text())
        self.assertIn('verification deferred: tasks still to run (b)', r.stdout)
        self.assertEqual(count.read_text().count('x'), runs)
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(count.read_text().count('x'), runs + 1)

    def test_nothing_is_verified_while_no_task_has_merged(self):
        # Neither by a run nor by a retry: the code is as it was before the run, and a suite takes minutes.
        count = self.root / 'verifications'
        p = self.plan_of([('a', '-', 'a.txt')])
        failing = {'verdict': 'FAIL', 'findings': '- [P1][CONFIRMED] a.txt:1 — broken'}
        self.scenario({'a.qa.1': failing, 'a.dwarf.2': {'content': 'again'}, 'a.qa.2': failing,
                       'a.dwarf.3': {'content': 'fixed'}})
        for args in (['run', p, '--verify', f'echo x >> {count}'], ['retry', p, 'a']):
            r = self.run_script('forge-parallel.sh', *args)
            self.assertEqual(r.returncode, 5, r.stdout)
            self.assertIn('verification skipped: no task has merged, so the code is as it was', r.stdout)
            self.assertFalse(count.exists())
            self.assertFalse((p / 'verification.status').exists())
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertNotIn('verification skipped', r.stdout)
        self.assertEqual((p / 'verification.status').read_text().strip(), 'PASS')
        self.assertEqual(count.read_text().count('x'), 1)

    def test_a_command_that_changes_the_tree_is_never_retried(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'run', p, '--verify', 'echo x >> mutated.txt; exit 1')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertFalse((p / 'verification.retry.log').exists())

    # --- integrate -------------------------------------------------------------------
    def test_integrate_names_the_tasks_that_are_not_part_of_it(self):
        p = self.plan_of([('a', '-', 'a.txt'), ('b', '-', 'b.txt')])
        self.scenario({'b.qa.*': {'verdict': 'FAIL'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.git('checkout', '-q', '-b', 'work')
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('NOT part of this integration', r.stdout)
        self.assertIn('b(FAIL)', r.stdout)

    # --- shared flag parser -------------------------------------------------------------
    def test_bad_values_are_usage_errors(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        for flag, value in [('--retry-failed', 'x'), ('--infra-retries', '-1'), ('--timeout', 'soon'),
                            ('--qa-threshold', 'P9'), ('--verify-retries', ''), ('--escalate-after', 'x')]:
            r = self.run_script('forge-parallel.sh', 'run', p, flag, value)
            self.assertEqual(r.returncode, 2, (flag, r.stdout))

    def test_new_flags_are_not_accepted_where_they_make_no_sense(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved', '--retry-failed', 1)
        self.assertEqual(r.returncode, 2, r.stdout)

    def test_timeout_flag_is_persisted_and_reaches_dispatch(self):
        p = self.plan_of([('a', '-', 'a.txt')])
        self.env['SCENARIO_UNUSED'] = '1'
        r = self.run_script('forge-parallel.sh', 'run', p, '--timeout', 123)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.text(p, 'timeout'), '123')


if __name__ == '__main__':
    unittest.main()
