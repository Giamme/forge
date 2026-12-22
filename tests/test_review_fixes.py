"""Fixes in review (plan --review-fixes): a reviewer repairs small confirmed findings in its own copy, and forge
takes the repair as one more commit of the task.

The contract and the gate are called directly, forge_take_fixes on a hand-built task, and whole runs go through
forge-parallel.sh with the fake agent CLI from test_forge.py (fixtures borrowed, not inherited, so ForgeTests
does not run twice)."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile
import unittest

import test_dispatch as dispatch_fixtures
import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
FIXED = '- [P2][FIXED] a.txt:1 — it said implemented, now it says fixed {reach=main origin=new evidence=ran}'
LEFT = '- [P1][CONFIRMED] a.txt:1 — still wrong {reach=main origin=new evidence=ran}'

_spec = importlib.util.spec_from_file_location('forge_contract_under_test', SCRIPTS / 'forge-contract.py')
contract = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(contract)


class ContractTests(unittest.TestCase):
    def test_a_fixing_reviewer_is_told_so_and_every_other_prompt_stays(self):
        plain, fixing = contract.qa_text('tail', 'task', 'P2'), contract.qa_text('tail', 'task', 'P2', fixes=True)
        self.assertIn('Report findings only — do not edit any file.', plain)
        self.assertNotIn('FIXED', plain)
        self.assertNotIn('do not edit any file', fixing)
        self.assertIn('Your working directory is your own copy of this change', fixing)
        self.assertIn('[P2][FIXED] path/file.py:123', fixing)
        self.assertEqual(plain.splitlines()[-3:], fixing.splitlines()[-3:])     # the verdict lines
        self.assertLessEqual(max(len(line) for line in fixing.splitlines()[:-2]), 95)
        self.assertEqual(contract.parse_findings(fixing), [])                  # an echoed prompt is no finding
        with self.assertRaises(ValueError):
            contract.qa_text('tail', 'sweep', 'P2', fixes=True)
        result = subprocess.run(['python3', str(SCRIPTS / 'forge-contract.py'), 'qa', '--part', 'tail', '--kind', 'final',
                                 '--fixes'], capture_output=True, text=True)
        self.assertEqual(result.returncode, 2, result.stderr)

    def test_a_fixed_finding_does_not_block_and_an_open_one_does(self):
        self.assertEqual(contract.gate('PASS', FIXED + '\nFORGE_VERDICT: PASS\n').decision, 'keep')
        self.assertEqual(contract.gate('PASS', FIXED + '\n' + LEFT + '\nFORGE_VERDICT: PASS\n').decision, 'fail')

    def test_what_the_person_who_asked_has_to_decide_never_fails_the_change(self):
        # docs/bench-loop.md, iteration 6: "both need a design decision, so I didn't fix them" came back as FAIL,
        # and a second round of 8 minutes could not settle them either.
        fixing = ' '.join(contract.qa_text('tail', 'task', 'P2', fixes=True).split())
        for phrase in ('Mark it [DECISION] in place of [CONFIRMED]', 'the task leaves the choice open',
                       'the task itself asks for what causes it', 'the problem was there before this change'):
            self.assertIn(phrase, fixing)
        self.assertNotIn('DECISION', contract.qa_text('tail', 'task', 'P2'))
        ask = '- [P1][DECISION] a.txt:3 — the task asks for `open`, so its code can read any file {reach=unusual origin=new evidence=ran}\n  CONFIRMED by running it.'
        for verdict, reply, decision, tolerated in (
                ('PASS', ask, 'keep', 1), ('FAIL', ask, 'accept', 1), ('FAIL', ask + '\n' + LEFT, 'keep', 1),
                ('PASS', ask + '\n- [P3][CONFIRMED] a.txt:4 — nit', 'keep', 2),
                ('PASS', '- [P1][CONFIRMED] a.txt:3 — wrong, and it needs a DECISION', 'fail', 0)):
            with self.subTest(verdict=verdict, reply=reply):
                got = contract.gate(verdict, reply + '\nFORGE_VERDICT: %s\n' % verdict)
                self.assertEqual((got.decision, got.n_below), (decision, tolerated))
        self.assertIn('is for you, at any severity', contract.known_issues_text('P2', contract.gate('PASS', ask).tolerated))

    def test_unfix_opens_what_the_reviewer_marked_and_keeps_the_verdict_last(self):
        reply = 'Two things.\n\n' + FIXED + '\n- Earlier round: the crash is gone (fixed)\n\nFORGE_VERDICT: PASS\n'
        text = contract.unfix(reply, 'it changed 300 lines,\nover the limit')
        self.assertTrue(text.startswith('forge did not take the changes the reviewer made in its own copy '
                                        '(it changed 300 lines, over the limit)'), text)
        self.assertIn('[P2][CONFIRMED] a.txt:1', text)
        self.assertIn('the crash is gone (fixed)', text)
        self.assertEqual(text.rstrip().splitlines()[-1], 'FORGE_VERDICT: PASS')
        self.assertEqual(contract.gate('PASS', text).decision, 'fail')
        self.assertEqual(contract.unfix('Nothing.\nFORGE_VERDICT: PASS\n', 'x'), 'Nothing.\nFORGE_VERDICT: PASS\n')


class TakeFixesTests(unittest.TestCase):
    """forge_take_fixes on a task whose attempt wrote a.txt, with the reviewer's copy at hand."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.wt = self.root / 'wt'; self.wt.mkdir()
        self.dir = self.root / 'task'; self.dir.mkdir()
        self.env = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t')
        self.git('init', '-q')
        self.write(self.wt, {'base.txt': 'base\n', 'keep.txt': 'keep\n', '.forge/memory.md': 'm\n'})
        self.base = self.commit('base')
        self.write(self.wt, {'a.txt': 'implemented\n'})
        self.reviewed = self.commit('attempt')
        self.snap = self.dir / 'review-1-1'
        done = self.sh('forge_review_snapshot "$1" "$2" "$3" "$4"', self.wt, self.base, self.reviewed, self.snap)
        self.assertEqual(done.returncode, 0, done.stderr)

    def git(self, *args, at=None):
        return subprocess.run(['git', '-C', str(at or self.wt), *args], env=self.env, check=True, capture_output=True,
                              text=True).stdout.strip()

    def write(self, where, files):
        for name, text in files.items():
            (where / name).parent.mkdir(parents=True, exist_ok=True)
            (where / name).write_text(text)

    def commit(self, message):
        self.git('add', '-A'); self.git('commit', '-qm', message)
        return self.git('rev-parse', 'HEAD')

    def sh(self, code, *args, **env):
        return subprocess.run(['bash', '-c', 'set -uo pipefail; . "$0"; ' + code, str(SCRIPTS / 'forge-artifact.sh'),
                               *map(str, args)], env=dict(self.env, **env), capture_output=True, text=True)

    def take(self, declared='a.txt', **env):
        return self.sh('forge_take_fixes "$@"', self.snap, self.wt, self.base, self.reviewed, self.dir, declared,
                       'forge(a) attempt 1, fixed in review: A', **env)

    def state(self):
        path = self.dir / 'review.fixes'
        return path.read_text().strip() if path.exists() else None

    def refused(self, why, declared='a.txt', **env):
        result = self.take(declared, **env)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(self.state(), 'refused ' + why)
        self.assertEqual(self.git('rev-parse', 'HEAD'), self.reviewed)
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_a_repair_becomes_a_commit_whose_tree_is_the_one_the_reviewer_left(self):
        self.write(self.snap, {'a.txt': 'fixed\nmore\n', 'scratch.txt': 'left behind\n'})
        result = self.take()
        self.assertEqual(result.returncode, 0, result.stderr)
        head = self.git('rev-parse', 'HEAD')
        self.assertEqual(self.state(), f'taken {head} 1 3')
        self.assertEqual(self.git('rev-parse', 'HEAD^'), self.reviewed)
        self.assertEqual(self.git('log', '-1', '--format=%s'), 'forge(a) attempt 1, fixed in review: A')
        self.assertEqual((self.wt / 'a.txt').read_text(), 'fixed\nmore\n')
        self.assertFalse((self.wt / 'scratch.txt').exists())       # never added, so never part of the change
        self.assertEqual(self.git('status', '--porcelain'), '')

    def test_nothing_repaired_leaves_no_record(self):
        self.write(self.snap, {'scratch.txt': 'x\n'})
        self.assertEqual(self.take().returncode, 0)
        self.assertIsNone(self.state())
        self.assertEqual(self.git('rev-parse', 'HEAD'), self.reviewed)

    def test_a_new_file_counts_once_added_and_a_commit_of_the_reviewers_own_does_too(self):
        self.write(self.snap, {'src/new file.txt': 'new\n'})
        self.git('add', 'src/new file.txt', at=self.snap)
        self.write(self.snap, {'a.txt': 'fixed\n'})
        self.git('commit', '-qam', 'the reviewer commits', at=self.snap)
        self.assertEqual(self.take('a.txt,src/').returncode, 0)
        self.assertEqual((self.wt / 'src/new file.txt').read_text(), 'new\n')
        self.assertEqual((self.wt / 'a.txt').read_text(), 'fixed\n')

    def test_a_path_that_is_not_the_tasks_is_refused_unless_the_attempt_changed_it(self):
        self.write(self.snap, {'keep.txt': 'changed\n'})
        self.refused("it changed keep.txt, which is not one of the task's files")
        self.refused("it changed keep.txt, which is not one of the task's files", '-')
        self.refused("it changed keep.txt, which is not one of the task's files", 'keep,a.txt')
        self.assertEqual(self.take('.').returncode, 0)             # a one-task run declares the whole repository

    def test_forges_own_directory_is_refused_even_when_everything_is_declared(self):
        self.write(self.snap, {'.forge/memory.md': 'changed\n', 'a.txt': 'fixed\n'})
        self.git('commit', '-qam', 'x', at=self.snap)
        self.refused("it changed .forge/memory.md, which is forge's own", '.')

    def test_a_repair_over_the_limit_is_refused(self):
        self.write(self.snap, {'a.txt': ''.join(f'line {n}\n' for n in range(220))})
        self.refused('it changed 221 lines, over the limit of 200')
        self.assertEqual(self.take(FORGE_FIX_MAX_LINES='300').returncode, 0)

    def test_a_copy_that_no_longer_holds_the_change_is_refused(self):
        self.git('checkout', '-q', 'HEAD~1', at=self.snap)         # to try the old behaviour, and never back
        self.refused('its copy no longer holds the reviewed change')
        self.git('checkout', '-q', '-', at=self.snap)
        self.git('rm', '-q', '-f', 'a.txt', at=self.snap)          # the same tree, reached by hand
        self.refused('its copy no longer holds the reviewed change')


class DispatchTests(dispatch_fixtures.DispatchBase):
    def argv(self, role='qa'):
        return shlex.split(self.read(role + '.cmd'))

    def test_a_fixing_reviewer_gets_the_implementers_permissions_and_keeps_its_temp_dir(self):
        for name in ('openclaude', 'opencode', 'agy', 'grok'):
            shutil.copy(self.bin / 'claude', self.bin / name)
        tmps = self.root / 'tmps'; self.env['TMPS'] = str(tmps)
        for spec, banned in (('opus', '--disallowed-tools'), ('sol', 'sandbox_mode="read-only"'),
                             ('sol::opencode', '--agent'), ('grok', '--deny')):
            with self.subTest(spec=spec):
                self.assertEqual(self.dispatch('qa', spec).returncode, 0)
                self.assertIn(banned, self.argv())
                self.assertNotIn('fixes', self.kv('qa.resolved'))
                tmps.write_text('')
                result = self.dispatch('qa', spec, '--fixes')
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertNotIn(banned, self.argv())
                self.assertEqual(self.kv('qa.resolved')['fixes'], 'on')
                self.assertIn('/.qa-tmp.', tmps.read_text())

    def test_it_goes_with_the_reviewer_only(self):
        for role, spec, extra in (('dwarf', 'opus', ()), ('planner', 'opus', ()), ('qa', 'sol', ('--native-review',))):
            result = self.dispatch(role, spec, '--fixes', *extra)
            self.assertEqual(result.returncode, 2, result.stdout)
            self.assertIn('--fixes goes with the qa role', result.stdout)


class RunTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def plan(self, *flags):
        p = self.root / 'plan'; (p / 'tasks/a').mkdir(parents=True)
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\n')
        (p / 'tasks/a/prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_a')
        result = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *flags)
        self.assertEqual(result.returncode, 0, result.stdout)
        return p, result.stdout

    def merged(self, p):
        return (Path((p / 'wt_root').read_text().strip()) / '_integration/a.txt').read_text()

    def test_a_pass_with_a_repair_merges_the_repair_after_one_review(self):
        p, table = self.plan('--review-fixes')
        self.assertIn('review fixes: on', table)
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        task = p / 'tasks/a'
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        self.assertTrue((task / 'merged').exists())
        self.assertEqual(self.merged(p), 'fixed\n')
        state, commit, files, lines = (task / 'review.fixes').read_text().split()
        self.assertEqual((state, files, lines), ('taken', '1', '2'))
        self.assertEqual((task / 'reviewed.commit').read_text().strip(), commit)
        self.assertIn('+fixed', (task / 'changes.diff').read_text())
        self.assertIn('taken as ' + commit[:12], result.stdout + (task / 'task.out').read_text() if (task / 'task.out').exists() else result.stdout)
        self.assertIn('Your working directory is your own copy of this change', (task / 'qa.input').read_text())

    def test_a_fail_with_a_repair_sends_back_what_is_left_and_the_retry_starts_from_the_repair(self):
        p, _table = self.plan('--review-fixes')
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'fixed\n'}, 'findings': FIXED + '\n' + LEFT, 'verdict': 'FAIL'},
                       'a.dwarf.2': {'no_edit': True, 'files': {'a.txt': 'fixed\nand finished\n'}}})
        result = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])
        self.assertEqual(self.merged(p), 'fixed\nand finished\n')
        task = p / 'tasks/a'
        retry = (task / 'dwarf.input').read_text()
        self.assertIn('the reviewer fixed the findings marked [FIXED] itself', retry)
        self.assertIn(LEFT, retry)
        since = (task / 'changes.since.diff').read_text()          # what changed since the state the findings describe
        self.assertIn('+and finished', since)
        self.assertNotIn('-implemented', since)

    def test_a_repair_forge_refuses_opens_its_findings_again(self):
        p, _table = self.plan('--review-fixes')
        self.scenario({'a.qa.1': {'writes': {'base.txt': 'not yours\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertNotEqual(result.returncode, 0, result.stdout)
        task = p / 'tasks/a'
        self.assertEqual((task / 'status').read_text().strip(), 'FAIL')
        self.assertIn("refused it changed base.txt, which is not one of the task's files", (task / 'review.fixes').read_text())
        self.assertIn('[P2][CONFIRMED] a.txt:1', (task / 'qa.last').read_text())
        self.assertFalse((task / 'merged').exists())

    def test_a_review_without_a_verdict_gives_no_repair(self):
        p, _table = self.plan('--review-fixes')
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'half\n'}, 'findings': 'I stopped here.', 'verdict': 'none'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertFalse((p / 'tasks/a/review.fixes').exists())
        self.assertFalse((p / 'tasks/a/merged').exists())

    def test_without_the_option_a_changed_copy_still_voids_the_review_and_a_replan_can_turn_it_off(self):
        p, table = self.plan()
        self.assertNotIn('review fixes', table)
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual((p / 'tasks/a/status').read_text().strip(), 'INVALIDATED')
        for flag, on in (('--review-fixes', True), ('--no-review-fixes', False)):
            self.assertEqual(self.run_script('forge-parallel.sh', 'plan', p, flag).returncode, 0)
            self.assertEqual((p / 'review_fixes').exists(), on)


if __name__ == '__main__':
    unittest.main()
