"""A task whose every blocking finding needs a file outside it stops as NEEDS_DECISION (`plan`, #149).

Run cases drive forge-parallel.sh with the fake agent CLI from test_forge.py, as test_needs_decision.py
does. The plan has two tasks: a declares a.txt, b declares b.txt and depends on a; side by side in OvertakenCase,
where a does what b's review asks for before that review ends, or later."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_outside  # noqa: E402


def finding(line, tag='', severity='P1', status='CONFIRMED'):
    return '- [%s][%s] %s — needs a change elsewhere%s' % (severity, status, line, (' ' + tag) if tag else '')


class OutsideBase(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def plan_of(self):
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\nb\ta\tlow\tb.txt\tsol\topus\tB\n')
        for i in 'ab':
            (p / 'tasks' / i).mkdir(parents=True)
            (p / 'tasks' / i / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + i)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def run_b(self, findings, verdict='FAIL'):
        """b fails its first review with these findings; every later review passes."""
        p = self.plan_of()
        table = {'b.qa.1': {'verdict': verdict, 'findings': findings}}
        self.scenario(table)
        r = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 3)
        return p, r

    def read(self, p, name, task='b'):
        return (p / 'tasks' / task / name).read_text()

    def dwarf_calls(self):
        return self.calls().count('dwarf')


class OutsideStopCase(OutsideBase):
    def test_stop_after_the_first_attempt(self):
        p, _ = self.run_b(finding('a.txt:1', '{outside=a.txt}'))
        self.assertEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        self.assertEqual(self.dwarf_calls(), 2)  # a once, b once: no retry
        decision = self.read(p, 'decision.md')
        self.assertTrue(decision.startswith('reasons: plan'), decision)
        self.assertIn('a.txt — declared by a (MERGED)', decision)
        self.assertIn("add the path to this task's files", decision)
        self.assertIn('make this task depend on the owner', decision)
        self.assertIn('merge the two rows into one task', decision)
        self.assertIn('--decide retry=N', decision)  # the existing choices stay
        # The plan section and the choices keep the blank line the other decision reasons have.
        self.assertRegex(decision, r'Attempts used so far: .*\n\nFiles outside this task:\n')
        self.assertRegex(decision, r'\n\nChoices \(each needs your reason')
        outside = json.loads(self.read(p, 'outside.json'))
        self.assertEqual(outside, [{'path': 'a.txt', 'owner': 'a', 'owners': ['a'], 'owner_status': 'MERGED'}])
        self.assertFalse((p / 'tasks/b/escalation.next').exists())
        self.assertFalse((p / 'tasks/b/escalation.stop').exists())

    def test_a_decision_that_cannot_be_written_does_not_escalate(self):
        # decision.md is written through .decision.md.tmp. A directory there makes the write fail
        # after the review is in the ledger. Falling through would append that review again and,
        # with --escalate-after 1, leave the escalation marker this stop exists to prevent.
        p = self.plan_of()
        (p / 'tasks' / 'b' / '.decision.md.tmp').mkdir()
        self.scenario({'b.qa.1': {'verdict': 'FAIL', 'findings': finding('a.txt:1', '{outside=a.txt}')}})
        self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 0, '--escalate-after', 1)
        self.assertEqual(self.read(p, 'status').strip(), 'FAIL')
        self.assertFalse((p / 'tasks' / 'b' / 'decision.md').exists())
        self.assertFalse((p / 'tasks' / 'b' / 'escalation.next').exists())
        self.assertFalse((p / 'tasks' / 'b' / 'escalation.stop').exists())
        self.assertEqual(len((p / 'tasks' / 'b' / 'ledger.tsv').read_text().splitlines()), 1)
        self.assertEqual(self.dwarf_calls(), 2)  # a once, b once: the failed stop is not a retry

    def test_a_path_no_task_declares_stops(self):
        p, _ = self.run_b(finding('docs/x.md:1', '{outside=docs/x.md}'))
        self.assertEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        self.assertIn('docs/x.md — declared by no task', self.read(p, 'decision.md'))
        self.assertIsNone(json.loads(self.read(p, 'outside.json'))[0]['owner'])

    def test_a_partly_tagged_fail_retries(self):
        p, _ = self.run_b(finding('a.txt:1', '{outside=a.txt}') + '\n' + finding('b.txt:2'))
        self.assertNotEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        self.assertGreater(self.dwarf_calls(), 2)
        self.assertFalse((p / 'tasks/b/outside.json').exists())

    def test_a_tag_on_the_tasks_own_file_does_not_stop(self):
        p, _ = self.run_b(finding('b.txt:1', '{outside=b.txt}'))
        self.assertNotEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        self.assertGreater(self.dwarf_calls(), 2)
        self.assertFalse((p / 'tasks/b/outside.json').exists())

    def test_plausible_or_tolerated_findings_do_not_stop(self):
        for n, text in enumerate([finding('a.txt:1', '{outside=a.txt}', status='PLAUSIBLE'),
                                  finding('a.txt:1', '{outside=a.txt}', severity='P3')]):
            with self.subTest(n=n):
                self.setUp()
                p, _ = self.run_b(text)
                self.assertNotEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
                self.assertFalse((p / 'tasks/b/outside.json').exists())

    def test_the_implementers_claim_reaches_the_review(self):
        p = self.plan_of()
        self.scenario({'b.dwarf.1': {'message': 'done\nFORGE_BLOCKED: a.txt: the helper lives there'},
                       'b.qa.1': {'verdict': 'PASS'}})
        self.run_script('forge-parallel.sh', 'run', p)
        text = self.read(p, 'qa.input')
        self.assertIn('The implementer says these fixes need files outside the task:', text)
        self.assertIn('  - a.txt: the helper lives there', text)
        self.assertIn('Confirm a real one with {outside=<path>}', text)

    def test_no_claim_no_section(self):
        p = self.plan_of()
        self.scenario({'b.qa.1': {'verdict': 'PASS'}})
        self.run_script('forge-parallel.sh', 'run', p)
        self.assertNotIn('The implementer says these fixes need files outside the task', self.read(p, 'qa.input'))


class OvertakenCase(OutsideBase):
    """a and b run side by side, and b's review asks for a change of a.txt, which is a's file."""

    ASKS = {'verdict': 'FAIL', 'findings': finding('a.txt:1', '{outside=a.txt}')}

    def side_by_side(self, table, *flags, plan=()):
        self.p = self.root / 'plan'; self.p.mkdir()
        (self.p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\nb\t-\tlow\tb.txt\tsol\topus\tB\n')
        for i in 'ab':
            (self.p / 'tasks' / i).mkdir(parents=True)
            (self.p / 'tasks' / i / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + i)
        r = self.run_script('forge-parallel.sh', 'plan', self.p, '--repo', self.repo, '--no-memory', *plan)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.scenario(table)
        return self.run_script('forge-parallel.sh', 'run', self.p, *flags)

    def told(self, name, task='b'):
        return self.read(self.p, name, task)

    def rows(self, task='b'):
        return [line.split('\t')[1:3] for line in self.told('attempts.tsv', task).splitlines()]

    def merged_a(self):
        return str(self.root / 'plan/tasks/a/merged')

    def test_what_another_task_has_done_meanwhile_is_reviewed_with_it_instead_of_asked_for(self):
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a()), 'b.dwarf.1': {'message': 'REPLY_OF_B'}})
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.p / 'tasks/b/merged').exists(), r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3), 'nobody implements b again')
        self.assertEqual(self.rows()[:2], [['1', 'INVALIDATED'], ['1', 'PASS']])
        self.assertNotIn('needs you', r.stdout)
        self.assertRegex(self.told('task.out'), r'b: its review asks only for changes in files of other tasks, and they have changed since '
                                   r'\(a\.txt: changed by a \([0-9a-f]{12}\)\) — reviewing the same work again with that in it')
        asked = self.told('qa.input')
        self.assertIn('## Findings from an earlier review of this same change\nforge: each blocking finding below asks', asked)
        self.assertRegex(asked, r'\n  - a\.txt: changed by a \([0-9a-f]{12}\)\n\n- \[P1\]\[CONFIRMED\] a\.txt:1')
        self.assertIn('Your working directory holds that work now, below this change', asked)
        self.assertNotIn('REPLY_OF_B', asked)
        self.assertNotIn('Changes since that review', asked)
        diff = asked[asked.rindex('```diff'):]
        self.assertIn('+++ b/b.txt', diff)
        self.assertNotIn('a.txt', diff, "the other task's work is under the diff, not in it")
        self.assertEqual(self.git('show', 'forge/plan-integration:a.txt'), b'implemented\n')

    def test_what_its_reviewer_repaired_goes_into_the_second_review(self):
        said = '- [P2][FIXED] b.txt:1 — it said implemented\n' + self.ASKS['findings']
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a(), findings=said, writes={'b.txt': 'repaired\n'})},
                              plan=['--review-fixes'])
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3))
        asked = self.told('qa.input')
        self.assertIn('\n\nThe findings marked [FIXED] were fixed by that reviewer: its changes are part of the task diff below.\n\n'
                      '- [P2][FIXED] b.txt:1', asked)
        self.assertNotIn('Address the ones still open', asked)
        self.assertIn('+repaired', asked[asked.rindex('```diff'):])
        self.assertEqual(self.git('show', 'forge/plan-integration:b.txt'), b'repaired\n')

    def test_a_review_that_still_asks_for_it_stops_for_a_person(self):
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a()), 'b.qa.2': self.ASKS})
        self.assertEqual(self.told('status').strip(), 'NEEDS_DECISION', r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3))
        self.assertEqual(self.rows(), [['1', 'INVALIDATED'], ['1', 'FAIL']])
        self.assertIn('  a.txt — declared by a (MERGED), and unchanged since the copy that was reviewed was made\n', self.told('decision.md'))
        self.assertNotIn('by itself', self.told('decision.md'))
        self.assertIn('Nothing resumes it except a decision of yours: the scheduler,\na retry budget and a pinned model do not.\n',
                      self.told('decision.md'))
        # What a person decides then starts from that work.
        r = self.run_script('forge-parallel.sh', 'accept', self.p, 'b', '--reason', 'fine', '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.p / 'tasks/b/merged').exists())

    def test_a_task_still_at_work_is_waited_for_and_its_change_starts_the_review(self):
        r = self.side_by_side({'b.qa.1': self.ASKS, 'a.dwarf.1': {'until': str(self.root / 'plan/tasks/b/decision.md')}})
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.p / 'tasks/b/merged').exists(), r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3))
        self.assertLess(r.stdout.index('forge: needs you: b NEEDS_DECISION (plan)'), r.stdout.index('reviewing the same work again'))
        self.assertFalse((self.p / 'tasks/b/decision.md').exists())

    def test_the_stop_says_that_a_task_at_work_may_settle_it_and_a_later_run_looks_too(self):
        r = self.side_by_side({'b.qa.1': self.ASKS, 'a.qa.1': {'verdict': 'FAIL', 'findings': finding('a.txt:1')},
                               'a.dwarf.1': {'until': str(self.root / 'plan/tasks/b/decision.md')}})
        self.assertEqual((self.told('status').strip(), self.told('status', 'a').strip()), ('NEEDS_DECISION', 'FAIL'), r.stdout)
        decision = self.told('decision.md')
        self.assertRegex(decision, r'  a\.txt — declared by a \([A-Z]+\): once a change of it has merged, forge reviews this task again by itself\n')
        self.assertIn('a retry budget and a pinned model do not. The work of a task that is not done yet does (below).', decision)
        r = self.run_script('forge-parallel.sh', 'run', self.p)
        self.assertEqual(self.told('status').strip(), 'NEEDS_DECISION', 'nothing came in, so a run changes nothing: ' + r.stdout)
        r = self.run_script('forge-parallel.sh', 'accept', self.p, 'a', '--reason', 'fine', '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        r = self.run_script('forge-parallel.sh', 'run', self.p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.p / 'tasks/b/merged').exists(), r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 3))

    def test_work_that_does_not_merge_with_the_tasks_own_is_told_and_left(self):
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a()), 'a.dwarf.1': {'files': {'b.txt': 'of a\n'}}})
        self.assertEqual(self.told('status').strip(), 'NEEDS_DECISION', r.stdout)
        decision = self.told('decision.md')
        self.assertRegex(decision, r'  a\.txt — declared by a \(MERGED\), and changed by a \([0-9a-f]{12}\) after the copy that was reviewed was made\n'
                                   r"forge did not review it again on what came in: it does not merge with this task's work, which changes b\.txt too\.\n")
        worktree = Path((self.p / 'wt_root').read_text().strip()) / 'b'
        head = self.git('-C', worktree, 'rev-parse', 'HEAD').decode().strip()
        self.assertEqual((head, self.git('-C', worktree, 'status', '--porcelain')), (self.told('reviewed.commit').strip(), b''))
        self.assertEqual(self.told('base_ref').strip(), self.git('rev-parse', 'HEAD').decode().strip())
        self.assertEqual(self.rows(), [['1', 'FAIL']])

    def test_a_finding_that_nothing_came_in_for_is_asked_at_once(self):
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a(), findings=self.ASKS['findings'] + '\n'
                                              + finding('docs/x.md:1', '{outside=docs/x.md}'))})
        self.assertEqual(self.told('status').strip(), 'NEEDS_DECISION', r.stdout)
        self.assertEqual(self.calls().count('qa'), 2)
        self.assertRegex(self.told('decision.md'), r'  a\.txt — declared by a \(MERGED\), and changed by a .*\n  docs/x\.md — declared by no task\n')

    def test_a_reviewer_that_is_out_of_usage_takes_the_same_review_up_later(self):
        limit = {'rc': 1, 'is_error': True, 'verdict': 'none', 'findings': "You've hit your usage limit. Try again in 2 hours."}
        r = self.side_by_side({'b.qa.1': dict(self.ASKS, until=self.merged_a()), 'b.qa.2': limit})
        self.assertEqual(self.told('status').strip(), 'INFRA', r.stdout)
        r = self.run_script('forge-parallel.sh', 'run', self.p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.p / 'tasks/b/merged').exists(), r.stdout)
        self.assertEqual((self.calls().count('dwarf'), self.calls().count('qa')), (2, 4))
        self.assertIn('## Findings from an earlier review of this same change', self.told('qa.input'))


class ReportTests(unittest.TestCase):
    """forge_outside.py on a plan of its own: who has the files, what changed them, and whose turn it is."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name).resolve(); self.plan = root / 'plan'; self.branch = root / 'wt/_integration'
        self.branch.mkdir(parents=True)
        self.git('init', '-q'); self.commit('start', 'x.txt')
        (self.plan / 'tasks').mkdir(parents=True)
        (self.plan / 'wt_root').write_text(str(root / 'wt') + '\n')
        self.rows('me\t-\tlow\tme.txt\tsol\topus\tMe', 'a\t-\tlow\tsrc\tsol\topus\tA', 'after\tme\tlow\tz.txt\tsol\topus\tZ',
                  'last\tafter\tlow\tlast.txt\tsol\topus\tL')
        self.task('me', base_ref=self.head())

    def git(self, *args):
        env = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t', GIT_COMMITTER_EMAIL='t@t')
        return subprocess.run(['git', '-C', self.branch, *args], check=True, capture_output=True, text=True, env=env).stdout.strip()

    def head(self):
        return self.git('rev-parse', 'HEAD')

    def commit(self, message, *paths, merge=None):
        if merge:
            self.git('checkout', '-qb', merge)
        for path in paths:
            (self.branch / path).parent.mkdir(parents=True, exist_ok=True)
            (self.branch / path).write_text(message)
        self.git('add', '-A'); self.git('commit', '-qm', message)
        if merge:
            self.git('checkout', '-q', '-'); self.git('merge', '-q', '--no-ff', '-m', 'forge: merge ' + merge, merge)
        return self.head()[:12]

    def rows(self, *rows):
        (self.plan / 'tasks.tsv').write_text('# id\tdeps\n' + '\n'.join(rows) + '\n')

    def task(self, name, **files):
        (self.plan / 'tasks' / name).mkdir(exist_ok=True)
        for file, text in files.items():
            (self.plan / 'tasks' / name / file).write_text(text + '\n')

    def told(self, *findings):
        found = [dict(blocking=not f.startswith('?'), outside=[p for p in f.lstrip('?').split(',') if p]) for f in findings]
        items, overtaken = forge_outside.report(self.plan, 'me', found)
        return items and forge_outside.describe(items), overtaken

    def test_what_a_path_is_said_to_be(self):
        self.task('a', status='RUNNING')
        self.assertEqual(self.told('src/x.py'), (['src/x.py \u2014 declared by a (RUNNING): once a change of it has merged, forge reviews '
                                                  'this task again by itself'], False))
        self.assertEqual(self.told('z.txt', 'last.txt')[0], ['z.txt \u2014 declared by after (PENDING), which starts only once this task has merged',
                                                             'last.txt \u2014 declared by last (PENDING), which starts only once this task has merged'])
        self.assertEqual(self.told('src/x.py', 'docs/y.md')[0], ['src/x.py \u2014 declared by a (RUNNING)', 'docs/y.md \u2014 declared by no task'],
                         'a change of the one would not settle the other')
        commit = self.commit('work', 'src/x.py', 'new name.txt', merge='a')
        self.task('a', status='PASS', merged='')
        self.assertEqual(self.told('src/x.py'), (['src/x.py \u2014 declared by a (MERGED), and changed by a (%s) after the copy that was '
                                                  'reviewed was made' % commit], True))
        self.assertEqual(self.told('src/y.py'), (['src/y.py \u2014 declared by a (MERGED), and unchanged since the copy that was reviewed was made'], False))
        self.assertEqual(self.told('new name.txt,docs/y.md')[1], True, 'one path of a finding is enough to look again')
        self.assertEqual(self.told('src/x.py', 'docs/y.md')[1], False, 'each finding needs one')
        self.assertEqual(self.told('src/x.py', '?docs/y.md')[1], True, 'one that does not block needs none')
        adopted = self.commit('forge: adopt 1234', 'src/x.py')
        self.assertIn('changed by a (%s), a commit (%s) after' % (commit, adopted), self.told('src/x.py')[0][0])
        self.task('me', base_ref=self.head())
        self.assertEqual(self.told('src/x.py')[1], False)

    def test_where_the_stop_does_not_apply(self):
        for findings in ((), ('?src/x.py',), ('src/x.py', ''), ('me.txt',), ('src/x.py', 'me.txt')):
            self.assertEqual(self.told(*findings), (None, False), findings)
        self.task('me', base_ref='no commit')
        self.assertEqual(self.told('src/x.py')[1], False)
        done = lambda findings: subprocess.run([sys.executable, str(ROOT / 'scripts/forge_outside.py'), str(self.plan), 'me'],
                                               input=json.dumps(findings), capture_output=True, text=True)
        self.assertEqual(done([]).returncode, 1)
        self.assertFalse((self.plan / 'tasks/me/outside.json').exists())
        self.assertEqual((done([dict(blocking=True, outside=['src/x.py'])]).returncode, sorted(os.listdir(self.plan / 'tasks/me'))),
                         (0, ['base_ref', 'outside.json']))


class FilesAddTests(OutsideBase):
    """#199: `--decide files+=<path>` adds a path no task declares to a `plan`-stopped task's files."""

    def stopped_b(self, path='docs/x.md'):
        p, _ = self.run_b(finding(path + ':1', '{outside=%s}' % path))
        self.assertEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        return p

    def row(self, p, task='b'):
        return next(line.split('\t') for line in (p / 'tasks.tsv').read_text().splitlines() if line.startswith(task + '\t'))

    def test_decision_md_names_the_command_for_a_path_no_task_declares(self):
        p = self.stopped_b()
        decision = self.read(p, 'decision.md')
        self.assertIn('forge control retry %s b --decide files+=docs/x.md --reason' % p, decision)
        self.assertIn('forge-parallel.sh retry %s b --decide files+=docs/x.md' % p, decision)
        self.assertIn('clarify the\nbrief instead', decision)
        self.assertIn('On a live run, give each choice below as forge control retry', decision)

    def test_decision_md_keeps_todays_text_for_a_path_another_task_declares(self):
        p = self.stopped_b('a.txt')
        self.assertNotIn('files+=', self.read(p, 'decision.md'))

    def test_the_path_is_added_and_the_task_resumes(self):
        p = self.stopped_b()
        self.scenario({'b.dwarf.2': {'content': 'with the config', 'files': {'docs/x.md': 'x\n'}}, 'b.qa.*': {'verdict': 'PASS'}})
        r = self.run_script('forge-parallel.sh', 'retry', p, 'b', '--decide', 'files+=docs/x.md', '--reason', 'the config is ours',
                            '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.row(p)[3], 'b.txt,docs/x.md')
        self.assertIn('Files this task owns: b.txt,docs/x.md', self.read(p, 'dwarf.input'))
        self.assertTrue((p / 'tasks/b/merged').exists(), r.stdout)
        log = [json.loads(line) for line in (p / 'control.log').read_text().splitlines()]
        added = [e for e in log if e['action'] == 'files-added']
        self.assertEqual([(e['task'], e['value'], e['previous'], e['reason']) for e in added],
                         [('b', 'docs/x.md', 'b.txt', 'the config is ours')])
        self.assertIn('files+=docs/x.md\tthe config is ours', self.read(p, 'decisions.tsv'))

    def test_a_path_another_task_declares_is_refused_with_nothing_written(self):
        p = self.stopped_b('a.txt')
        before = (p / 'tasks.tsv').read_text()
        calls = self.dwarf_calls()
        r = self.run_script('forge-parallel.sh', 'retry', p, 'b', '--decide', 'files+=a.txt', '--reason', 'r', '--approved')
        self.assertEqual(r.returncode, 3, r.stdout)
        self.assertIn('overlaps the files of task a', r.stdout)
        self.assertEqual((p / 'tasks.tsv').read_text(), before)
        self.assertEqual(self.read(p, 'status').strip(), 'NEEDS_DECISION')
        self.assertFalse((p / 'tasks/b/decisions.tsv').exists())
        self.assertEqual(self.dwarf_calls(), calls)

    def test_a_bad_path_is_refused(self):
        p = self.stopped_b()
        for bad in ('files+=/etc/passwd', 'files+=../up', 'files+=.forge/memory.md'):
            with self.subTest(bad=bad):
                r = self.run_script('forge-parallel.sh', 'retry', p, 'b', '--decide', bad, '--reason', 'r', '--approved')
                self.assertNotEqual(r.returncode, 0, r.stdout)
                self.assertEqual(self.row(p)[3], 'b.txt')

    def test_on_a_live_run_the_task_resumes_and_its_dependent_starts(self):
        import subprocess, sys, time
        p = self.root / 'plan'; p.mkdir()
        # a stops on a path no task declares; c waits for a; d keeps the run live meanwhile.
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\nc\ta\tlow\tc.txt\tsol\topus\tC\n'
                                     'd\t-\tlow\td.txt\tsol\topus\tD\n')
        for i in 'acd':
            (p / 'tasks' / i).mkdir(parents=True)
            (p / 'tasks' / i / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + i)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': finding('docs/x.md:1', '{outside=docs/x.md}')},
                       'a.dwarf.2': {'content': 'with the config', 'files': {'docs/x.md': 'x\n'}},
                       'd.dwarf.1': {'sleep': 20}, '*.qa.*': {'verdict': 'PASS'}})
        out = self.root / 'run.out'
        with open(out, 'w') as stream:
            proc = subprocess.Popen(['bash', str(ROOT / 'scripts' / 'forge-parallel.sh'), 'run', str(p)], cwd=self.repo,
                                    env=self.env, text=True, stdout=stream, stderr=subprocess.STDOUT)
        try:
            deadline = time.time() + 120
            while time.time() < deadline and 'forge: needs you: a NEEDS_DECISION' not in out.read_text() and proc.poll() is None:
                time.sleep(0.2)
            control = ROOT / 'scripts' / 'forge-control.py'
            refused = subprocess.run([sys.executable, str(control), 'retry', str(p), 'a', '--decide', 'files+=d.txt',
                                      '--reason', 'r', '--approved'], capture_output=True, text=True, env=self.env, timeout=60)
            self.assertEqual(refused.returncode, 3, refused.stderr)                 # d declares it: refused, nothing queued
            self.assertFalse(list((p / 'control.requests').glob('*.json')) if (p / 'control.requests').exists() else [])
            done = subprocess.run([sys.executable, str(control), 'retry', str(p), 'a', '--decide', 'files+=docs/x.md',
                                   '--reason', 'the config is ours', '--approved'], capture_output=True, text=True,
                                  env=self.env, timeout=60)
            self.assertEqual(done.returncode, 0, done.stderr)
        finally:
            proc.wait(timeout=300)
        self.assertEqual(proc.returncode, 0, out.read_text())
        for task in 'acd':
            self.assertTrue((p / 'tasks' / task / 'merged').exists(), task + '\n' + out.read_text())
        self.assertEqual(self.row(p, 'a')[3], 'a.txt,docs/x.md')
        self.assertIn('Files this task owns: a.txt,docs/x.md', self.read(p, 'dwarf.input', 'a'))


class WaitLineTests(OutsideBase):
    """#193: `run` says when a task stops for the user, while the other tasks still run."""

    def test_the_line_is_printed_while_another_task_runs(self):
        import subprocess, time
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\nb\t-\tlow\tb.txt\tsol\topus\tB\n')
        for i in 'ab':
            (p / 'tasks' / i).mkdir(parents=True)
            (p / 'tasks' / i / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + i)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(r.returncode, 0, r.stdout)
        # a stops for a decision at its first review; b's implementer is still at work for a while.
        self.scenario({'a.qa.1': {'verdict': 'FAIL', 'findings': finding('docs/x.md:1', '{outside=docs/x.md}')},
                       'b.dwarf.1': {'sleep': 25}, 'b.qa.*': {'verdict': 'PASS'}})
        out = self.root / 'run.out'
        with open(out, 'w') as stream:
            proc = subprocess.Popen(['bash', str(ROOT / 'scripts' / 'forge-parallel.sh'), 'run', str(p)], cwd=self.repo,
                                    env=self.env, text=True, stdout=stream, stderr=subprocess.STDOUT)
        try:
            want = 'forge: needs you: a NEEDS_DECISION (plan) -> %s' % (p / 'tasks' / 'a' / 'decision.md')
            deadline = time.time() + 120
            while time.time() < deadline and want not in out.read_text() and proc.poll() is None:
                time.sleep(0.2)
            self.assertIn(want, out.read_text())
            self.assertEqual((p / 'tasks' / 'b' / 'status').read_text().strip(), 'RUNNING')
            self.assertIsNone(proc.poll())                       # the run goes on
        finally:
            proc.wait(timeout=300)
        self.assertEqual(out.read_text().count('forge: needs you: a '), 1)
        self.assertNotIn('forge: needs you: b ', out.read_text())

    def test_each_waiting_status_has_its_line(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location('forge_schedule_wait', ROOT / 'scripts' / 'forge-schedule.py')
        schedule = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(schedule)
        t = self.root / 'plan' / 'tasks' / 'x'
        t.mkdir(parents=True)
        (t / 'decision.md').write_text('reasons: converging, attempt-cap\n\nmore\n')
        (t / 'infra.txt').write_text('class=rate_limit\n')
        line = schedule.waiting_line
        self.assertEqual(line(t.parent.parent, 'x', 'NEEDS_DECISION'),
                         'forge: needs you: x NEEDS_DECISION (converging, attempt-cap) -> %s' % (t / 'decision.md'))
        self.assertEqual(line(t.parent.parent, 'x', 'NEEDS_INPUT'),
                         'forge: needs you: x NEEDS_INPUT (a question to answer) -> %s' % (t / 'needs_input.md'))
        self.assertEqual(line(t.parent.parent, 'x', 'INFRA'),
                         'forge: stopped: x INFRA (rate_limit, no attempt spent) -> %s' % (t / 'infra.txt'))
        (t / 'decision.md').unlink()
        self.assertIn('(see decision.md)', line(t.parent.parent, 'x', 'NEEDS_DECISION'))
        for state in ('FAIL', 'PASS', 'RUNNING', 'MERGED'):
            self.assertIsNone(line(t.parent.parent, 'x', state))


if __name__ == '__main__':
    unittest.main()
