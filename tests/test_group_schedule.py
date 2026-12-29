"""forge-parallel.sh run drives group review (#140): the scheduler starts a group's review once every member is
IMPLEMENTED, merges a PASS, sends the implicated members back on a FAIL, and resumes what a stop left.

Driven like test_group_member and test_group_review: `plan` and `run` on a fixture repo with the fake agent CLI of
test_forge. The group's QA reply is scripted per call through the fake's SCENARIO table: the prompt of a group's
review names TASK_a first, so its calls are `a.qa.<n>`; a task outside the group answers under its own name."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import os
from pathlib import Path
import shutil
import signal
import subprocess
import time
import unittest

from test_group_review import GroupCase, P1_B

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / 'scripts'
HEADER = '# id\treview\tqa\tmembers\ttitle\tgoal\n'
GROUP = 'g1\tgroup\t-\ta,b,c\tThree\tDo all three\n'
A, B, C = ('%s\t-\tlow\t%s.txt\tsol\topus\t%s' % (t, t, t.upper()) for t in 'abc')
D = 'd\ta\tlow\td.txt\tsol\topus\tD'                # after a member, outside the group
E = 'e\t-\tlow\tchange.txt\tsol\topus\tE'           # unrelated: the fake names its files `change`
P1_NOWHERE = '- [P1][CONFIRMED] elsewhere/x.py:4 — breaks something {reach=main origin=new evidence=traced}'


class ScheduleCase(GroupCase):
    def setUp(self):
        super().setUp()
        self.events_file = self.root / 'events'
        self.env['EVENTS'] = str(self.events_file)

    def plan_of(self, rows, groups=GROUP, name='plan', flags=()):
        p = self.root / name
        p.mkdir()
        (p / 'tasks.tsv').write_text('\n'.join(rows) + '\n')
        for row in rows:
            task = row.split('\t')[0]
            (p / 'tasks' / task).mkdir(parents=True)
            (p / 'tasks' / task / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + task)
        if groups:
            (p / 'groups.tsv').write_text(HEADER + groups)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *flags)
        self.assertEqual(r.returncode, 0, r.stdout)
        return p

    def trail(self):
        """(file, role, time) of every dispatch the fake harness saw, in order."""
        if not self.events_file.exists():
            return []
        return [(f, role, float(t)) for f, role, t in (line.split() for line in self.events_file.read_text().splitlines())]

    def dispatches(self, file, role):
        return [t for f, r, t in self.trail() if (f, r) == (file, role)]

    def run_plan(self, p, *flags):
        return self.run_script('forge-parallel.sh', 'run', p, *flags)

    def told(self, p, r):
        """What a run printed, and under it the ends of what the group's review left: why it failed is there."""
        left = [(name, p / 'groups' / 'g1' / name) for name in ('group.out', 'merge.out', 'qa.out', 'qa.log')]
        return r.stdout + ''.join('\n--- groups/g1/%s (end):\n%s' % (name, path.read_text(errors='replace')[-2000:])
                                  for name, path in left if path.exists())

    def states(self, p, tasks='abc'):
        return {t: self.read(p, t, 'status') for t in tasks}

    def mtime(self, path):
        return path.stat().st_mtime


class ReviewTests(ScheduleCase):
    def test_one_review_merges_the_group_before_its_dependent_starts_and_an_unrelated_task_runs_meanwhile(self):
        p = self.plan_of([A, B, C, D, E])
        # e's implementer outlasts the members', so it runs while the group is reviewed; the review outlasts e.
        self.scenario({'change.dwarf.1': {'sleep': 3}, 'a.qa.1': {'sleep': 6}})
        r = self.run_plan(p, '--max-parallel', '4')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.states(p, 'abcde'), dict.fromkeys('abcde', 'PASS'), r.stdout)
        for task in 'abcde':
            self.assertTrue((p / 'tasks' / task / 'merged').exists(), task)
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 1, r.stdout)       # exactly one group QA dispatch
        self.assertEqual([self.dispatches(t + '.txt', 'qa') for t in 'bc'], [[], []])   # and none of a member's own
        self.assertIn('forge: reviewing group g1 (a, b, c)', r.stdout)
        self.assertEqual(self.status(p), 'PASS')
        group_merged = self.mtime(p / 'groups' / 'g1' / 'merged')
        review = self.dispatches('a.txt', 'qa')[0]
        self.assertGreaterEqual(review, max(self.dispatches(t + '.txt', 'dwarf')[0] for t in 'abc'))
        # the dependent starts only after the group merged
        self.assertGreaterEqual(self.dispatches('d.txt', 'dwarf')[0], group_merged)
        # the unrelated task started before the review, merged while it ran, and did not wait for the group
        e_merged = self.mtime(p / 'tasks' / 'e' / 'merged')
        self.assertLess(self.dispatches('change.txt', 'dwarf')[0], review)
        self.assertTrue(review < e_merged < group_merged, (review, e_merged, group_merged))
        # every member's merge is the group's: one merge of the group, not one per member
        root = Path((p / 'wt_root').read_text().strip())
        subjects = subprocess.check_output(['git', '-C', str(root / '_integration'), 'log', '--format=%s'], text=True).splitlines()
        self.assertEqual([s for s in subjects if s.startswith('forge: merge group')], ['forge: merge group g1 (a,b,c)'])
        self.assertEqual([wt.name for wt in root.iterdir()], ['_integration'])    # what the review read went with the tasks'

    def test_the_group_review_starts_without_waiting_for_a_wave(self):
        # e is slow and unrelated; the group is reviewed while it runs, not after it
        p = self.plan_of([A, B, C, E])
        self.scenario({'change.dwarf.1': {'sleep': 4}})
        self.assertEqual(self.run_plan(p, '--max-parallel', '4').returncode, 0)
        e_done = self.mtime(p / 'tasks' / 'e' / 'merged')
        self.assertLess(self.mtime(p / 'groups' / 'g1' / 'merged'), e_done)

    def test_a_selective_retry_runs_only_the_implicated_member_and_reviews_again(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'findings': P1_B, 'verdict': 'FAIL'}, 'b.dwarf.2': {'content': 'fixed'}})
        r = self.run_plan(p, '--retry-failed', '1')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'PASS'), r.stdout)
        self.assertEqual({t: self.read(p, t, 'attempt') for t in 'abc'}, {'a': '1', 'b': '2', 'c': '1'})
        self.assertEqual({t: len(self.dispatches(t + '.txt', 'dwarf')) for t in 'abc'}, {'a': 1, 'b': 2, 'c': 1})
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 2)                 # two group QA dispatches in total
        self.assertEqual(self.gread(p, 'round').strip(), '2')
        self.assertIn('forge: retrying b (automatic retry 1/1)', r.stdout)
        self.assertNotIn('retrying a', r.stdout)
        self.assertEqual((p / 'tasks' / 'b' / 'retries.used').read_text().strip(), '1')
        self.assertFalse((p / 'tasks' / 'a' / 'retries.used').exists())
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())

    def test_a_fail_without_a_retry_budget_leaves_the_implicated_member_failed_and_the_others_waiting(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'findings': P1_B, 'verdict': 'FAIL'}})
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.states(p), {'a': 'IMPLEMENTED', 'b': 'FAIL', 'c': 'IMPLEMENTED'}, r.stdout)
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 1)
        self.assertIn('waiting for group g1 (FAIL)', r.stdout)
        # the next run, with a budget, retries b alone and reviews the group again
        self.scenario({'b.dwarf.2': {'content': 'fixed'}})                         # call counts survive the run
        r = self.run_plan(p, '--retry-failed', '1')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual({t: self.read(p, t, 'attempt') for t in 'abc'}, {'a': '1', 'b': '2', 'c': '1'})
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())

    def test_the_review_goes_on_without_a_member_that_a_person_accepted(self):
        p = self.plan_of([A, B, C, D])
        accept = lambda task: self.run_script('forge-parallel.sh', 'accept', p, task, '--reason', 'fine as it is', '--approved')
        self.scenario({'c.dwarf.1': {'no_edit': True}, 'a.qa.1': {'findings': P1_B, 'verdict': 'FAIL'}})
        self.run_plan(p)
        self.assertEqual(self.states(p), {'a': 'IMPLEMENTED', 'b': 'IMPLEMENTED', 'c': 'FAIL'})    # c had nothing to change
        self.assertEqual(accept('c').returncode, 0)
        r = self.run_plan(p)
        self.assertIn('forge: reviewing group g1 (a, b)', r.stdout)
        prompt = self.gread(p, 'qa.input')
        self.assertIn('Members, in merge order: a, b.\nMerged before this review, so in the base of the diff and not part of it: c.\n', prompt)
        self.assertNotIn('TASK_c', prompt)
        self.assertEqual(self.states(p), {'a': 'IMPLEMENTED', 'b': 'FAIL', 'c': 'PASS'}, r.stdout)
        self.assertEqual(accept('b').returncode, 0)                    # over what the group's review found
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(self.states(p, 'abcd'), dict.fromkeys('abcd', 'PASS'), r.stdout)
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())
        self.assertEqual({t: len(self.dispatches(t + '.txt', 'dwarf')) for t in 'abd'}, dict.fromkeys('abd', 1))
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 2)

    def test_unknown_is_reviewed_again_within_the_groups_budget_and_spends_no_member_attempt(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'findings': 'I looked at it.', 'verdict': 'none'}})
        r = self.run_plan(p, '--retry-failed', '1')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 2)
        self.assertEqual({t: len(self.dispatches(t + '.txt', 'dwarf')) for t in 'abc'}, dict.fromkeys('abc', 1))
        self.assertEqual({t: self.read(p, t, 'attempt') for t in 'abc'}, dict.fromkeys('abc', '1'))
        self.assertEqual(self.gread(p, 'retries.used').strip(), '1')
        self.assertEqual(self.status(p), 'PASS')
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())

    def test_unknown_is_left_when_the_budget_is_spent(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.*': {'findings': 'I looked at it.', 'verdict': 'none'}})
        r = self.run_plan(p, '--retry-failed', '1')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 2)                 # the first review and the one re-review
        self.assertEqual(self.status(p), 'UNKNOWN')
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'))
        self.assertIn('waiting for group g1 (UNKNOWN)', r.stdout)

    def test_a_review_that_could_not_run_says_why(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'rc': 1, 'stderr': 'Traceback: something unrelated broke'}})
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'), r.stdout)
        self.assertIn('group g1: ERROR — the review could not run: qa dispatch failed — see %s\n' % (p / 'groups' / 'g1' / 'qa.out'), r.stdout)
        # The worktree that the one review reads cannot be made: what git said is in the file that is named.
        self.scenario({})
        self.git('worktree', 'lock', '--reason', 'kept by hand', str(Path((p / 'wt_root').read_text().strip()) / '_group-g1'))
        subprocess.run([str(ROOT / 'forge'), 'group', 'retry', str(p), 'g1'], cwd=self.repo, env=self.env, check=True, stdout=subprocess.DEVNULL)
        r = self.run_plan(p)
        self.assertEqual(self.status(p), 'ERROR', r.stdout)
        self.assertIn('the review could not run: could not create the candidate worktree — see %s\n' % (p / 'groups' / 'g1' / 'merge.out'), r.stdout)
        self.assertIn('fatal: ', self.gread(p, 'merge.out'))
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 1)

    def test_a_decision_leaves_the_members_implemented_and_names_the_group(self):
        p = self.plan_of([A, B, C, D])
        self.scenario({'a.qa.1': {'findings': P1_B + '\n' + P1_NOWHERE, 'verdict': 'FAIL'}})
        r = self.run_plan(p, '--retry-failed', '2')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.status(p), 'NEEDS_DECISION')
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'), r.stdout)    # not BLOCKED, not retried
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 1)
        self.assertEqual(len(self.dispatches('a.txt', 'dwarf')), 1)
        for task in 'abc':
            self.assertIn('forge: %s is implemented, waiting for group g1 (NEEDS_DECISION)' % task, r.stdout)
        self.assertIn('group g1: NEEDS_DECISION', r.stdout)                      # _group_settle's line, once per reaping
        self.assertEqual(self.read(p, 'd', 'status'), 'BLOCKED')                 # its dependency never merged
        self.assertEqual(self.dispatches('d.txt', 'dwarf'), [])


class ResumeTests(ScheduleCase):
    def start(self, p, *flags):
        return subprocess.Popen(['bash', str(SCRIPTS / 'forge-parallel.sh'), 'run', str(p), *map(str, flags)], start_new_session=True,
                                cwd=self.repo, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

    def wait_for(self, what, limit=60):
        end = time.monotonic() + limit
        while time.monotonic() < end:
            if what():
                return
            time.sleep(0.05)
        self.fail('timed out waiting for the harness')

    def test_a_run_killed_during_the_review_reviews_again_without_implementing_any_member(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'sleep': 60}})
        run = self.start(p)
        try:
            self.wait_for(lambda: bool(self.dispatches('a.txt', 'qa')))
            os.kill(run.pid, signal.SIGTERM)
            out = run.communicate(timeout=90)[0]
        finally:
            if run.poll() is None:
                run.kill()
                run.communicate()
        self.assertEqual(self.status(p), 'INTERRUPTED', out)
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'), out)
        self.assertFalse((p / 'groups' / 'g1' / 'merged').exists())
        self.assertEqual(list((p / 'groups' / 'g1').glob('review-*')), [])       # the reviewer's copy of the files
        self.scenario({})
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, self.told(p, r))
        self.assertEqual({t: len(self.dispatches(t + '.txt', 'dwarf')) for t in 'abc'}, dict.fromkeys('abc', 1))
        self.assertEqual(len(self.dispatches('a.txt', 'qa')), 2)
        self.assertEqual(self.status(p), 'PASS')
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'PASS'))
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())

    def test_a_saved_pass_is_merged_at_start_with_no_new_dispatch(self):
        p = self.plan_of([A, B, C, D])
        self.scenario({'a.qa.1': {'findings': 'No verdict.', 'verdict': 'none'}})
        r = self.run_plan(p)                                                     # the review ends UNKNOWN and nothing merges
        self.assertEqual(self.status(p), 'UNKNOWN', r.stdout)
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'))
        # the round is a PASS that was never merged (a scheduler that died between the two)
        (p / 'groups' / 'g1' / 'qa.last').write_text('Looks right.\n\nFORGE_VERDICT: PASS\n')
        (p / 'groups' / 'g1' / 'status').write_text('PASS\n')
        before = len(self.trail())
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((p / 'groups' / 'g1' / 'merged').exists())
        self.assertEqual(self.states(p, 'abcd'), dict.fromkeys('abcd', 'PASS'))
        self.assertEqual([(f, role) for f, role, _ in self.trail()[before:]], [('d.txt', 'dwarf'), ('d.txt', 'qa')])

    def test_a_stale_pass_is_not_merged(self):
        p = self.plan_of([A, B, C])
        self.scenario({'a.qa.1': {'findings': 'No verdict.', 'verdict': 'none'}})
        self.run_plan(p)
        (p / 'groups' / 'g1' / 'status').write_text('PASS\n')
        # a member's branch moved on after the review: the guards of _merge_group refuse
        wt = Path((p / 'wt_root').read_text().strip()) / 'b'
        (wt / 'b.txt').write_text('changed after the review\n')
        self.scenario({})
        r = self.run_plan(p)
        self.assertFalse((p / 'groups' / 'g1' / 'merged').exists(), r.stdout)
        self.assertNotEqual(self.read(p, 'b', 'status'), 'MERGED')
        self.assertEqual([t for t in 'abc' if (p / 'tasks' / t / 'merged').exists()], [])

    def half_made(self, wt, *add):
        """What a `git worktree add` leaves that was killed in the middle of its checkout: files are missing, there is
        no index yet, and the worktree is locked, so that `git worktree prune` keeps it."""
        self.git('worktree', 'add', '-q', str(wt), *add)
        admin = Path((wt / '.git').read_text().split('gitdir: ', 1)[1].strip())
        (admin / 'index').rename(admin / 'index.lock')
        (admin / 'locked').write_text('initializing\n')
        for path in wt.iterdir():
            if path.name != '.git':
                path.unlink()

    def test_a_worktree_that_git_never_finished_is_made_anew(self):
        # The computer went off while a run made its worktrees. The next one took a half-made worktree for a whole one, and
        # nothing it did there could be committed, or git had no room for another one in that place.
        p = self.plan_of([A, B, C])
        root = self.repo.parent / '.forge-worktrees' / 'plan'
        self.git('branch', 'forge/plan-integration')
        (p / 'integration.base').write_bytes(self.git('rev-parse', 'HEAD'))
        self.half_made(root / '_integration', 'forge/plan-integration')
        self.half_made(root / 'a', '-b', 'forge/plan/a')
        self.half_made(root / 'b', '-b', 'forge/plan/b')
        (root / 'b' / '.git').write_text('')                  # the power went before it was on the disk
        self.half_made(root / '_group-g1', '--detach')
        shutil.rmtree(root / '_group-g1')                     # cleared away by hand: git still keeps the place
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, self.told(p, r))
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'PASS'), r.stdout)
        done = self.git('diff', '--name-status', (p / 'integration.base').read_text().strip(), 'forge/plan-integration')
        self.assertEqual(done.decode().split(), ['A', 'a.txt', 'A', 'b.txt', 'A', 'c.txt'])

    def test_a_setup_that_a_stop_cut_short_is_done_once_more_and_one_that_failed_is_not(self):
        p = self.plan_of([E], groups=None)
        log, now, exclude = self.root / 'setups', self.root / 'now', self.repo / '.git' / 'info' / 'exclude'
        exclude.parent.mkdir(exist_ok=True)
        exclude.write_text('made/\n')
        (p / 'setup_cmd').write_text('name="$(basename "$PWD")"; echo "$name begins" >> "%s"; mkdir -p made; : > made/part; '
                                     'case "$(cat "%s")" in "$name takes long") sleep 60 ;; "$name fails") exit 3 ;; esac; '
                                     'echo "$name is set up" >> "%s"\n' % (log, now, log))
        self.scenario({})
        for name in ('_integration', 'e'):                    # stopped twice: before any task, and before the task's own work
            now.write_text(name + ' takes long')
            run = self.start(p)
            try:
                self.wait_for(lambda: log.exists() and log.read_text().endswith(name + ' begins\n'))
            finally:
                os.killpg(run.pid, signal.SIGTERM)
                out = run.communicate(timeout=90)[0]
            self.assertEqual(run.returncode, 130, out)
            self.assertTrue((p / 'tasks' / name / 'setup.unfinished').exists())
        now.write_text('e fails')                             # as before this ends in the task doing without it
        r = self.run_script('forge-parallel.sh', 'retry', p, 'e')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual(log.read_text().splitlines(), ['_integration begins'] * 2 + ['_integration is set up'] + ['e begins'] * 2)
        for name, left in (('_integration', ['setup.commit', 'setup.out']), ('e', ['setup.out'])):
            self.assertEqual(sorted(f.name for f in (p / 'tasks' / name).glob('setup.*')), left)
            # What the first try had made counts as made by the setup too: a reviewer gets it.
            wt = self.repo.parent / '.forge-worktrees' / 'plan' / name
            generated = Path((wt / '.git').read_text().split('gitdir: ', 1)[1].strip()) / 'forge-setup-generated'
            self.assertEqual(generated.read_text(), 'made\n')

    def test_a_stop_waits_for_the_program_of_a_setup_that_it_missed(self):
        # The signal passes by a program that is just being started. One that takes no notice of it stands in for that here: it went
        # on alone, and had the plan's lock until it ended, so that the next run was refused.
        p = self.plan_of([E], groups=None)
        log = self.root / 'setup'
        (p / 'setup_cmd').write_text('(trap "" TERM; echo begins; sleep 2; echo ends) >> "%s"; echo "goes on" >> "%s"\n' % (log, log))
        run = self.start(p)
        try:
            self.wait_for(lambda: log.exists() and log.read_text() == 'begins\n')
        finally:
            os.killpg(run.pid, signal.SIGTERM)
            out = run.communicate(timeout=90)[0]
        self.assertEqual((run.returncode, log.read_text()), (130, 'begins\nends\n'), out)
        self.assertTrue((p / 'tasks' / '_integration' / 'setup.unfinished').exists())


class StuckTests(ScheduleCase):
    """A review that cannot hold its group (the members conflict, or their diff is too large) asks no reviewer. Each way
    out that forge names has to end in a review: one per task, smaller groups, or a higher limit."""

    # a and b also write shared.txt, which neither declares: their work does not merge together.
    CLASH = {'a.dwarf.1': {'files': {'a.txt': 'a\n', 'shared.txt': 'from a\n'}},
             'b.dwarf.1': {'files': {'b.txt': 'b\n', 'shared.txt': 'from b\n'}},
             'a.dwarf.2': {'files': {'shared.txt': 'from a and b\n'}},
             'b.dwarf.2': {'files': {'shared.txt': 'from a and b\n'}}}

    def clash(self):
        p = self.plan_of([A, B, C])
        self.scenario(self.CLASH)
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertEqual(self.status(p), 'CONFLICT', r.stdout)
        self.assertEqual(self.states(p), dict.fromkeys('abc', 'IMPLEMENTED'))
        self.assertIn('the work of its members does not merge (shared.txt); to have each of its tasks reviewed alone: '
                      'forge group set %s g1 --review task' % p, r.stdout)
        self.assertEqual(self.calls().count('qa'), 0)
        return p

    def group_set(self, p, *args):
        return subprocess.run([str(ROOT / 'forge'), 'group', 'set', str(p), 'g1', *args], cwd=self.repo, env=self.env,
                              capture_output=True, text=True)

    def plan_again(self, p, groups, *flags):
        (p / 'groups.tsv').write_text(HEADER + groups)
        r = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory', *flags)
        self.assertEqual(r.returncode, 0, r.stdout)

    def attempts(self, p, tasks='abc'):
        return {t: self.read(p, t, 'attempt') for t in tasks}

    def merged(self, p):
        return ''.join(t for t in 'abc' if (p / 'tasks' / t / 'merged').exists())

    def test_members_that_conflict_are_reviewed_alone_and_the_second_one_is_fitted_to_the_first(self):
        p = self.clash()
        done = self.group_set(p, '--review', 'task')
        self.assertEqual(done.returncode, 0, done.stderr)
        r = self.run_plan(p, '--max-parallel', '1')
        self.assertEqual(r.returncode, 5, r.stdout)
        self.assertNotIn('reviewing group', r.stdout)
        self.assertIn('a: implemented, and no longer reviewed with its group', r.stdout)
        # one review of its own each, of the work that was in: nobody implements anything again
        self.assertEqual({t: (len(self.dispatches(t + '.txt', 'dwarf')), len(self.dispatches(t + '.txt', 'qa'))) for t in 'abc'},
                         dict.fromkeys('abc', (1, 1)))
        self.assertEqual(self.attempts(p), dict.fromkeys('abc', '1'))
        # each merges by itself; the one that comes second is a task that passed and conflicts, which forge can retry
        self.assertEqual((self.states(p), self.merged(p)), ({'a': 'PASS', 'b': 'CONFLICT', 'c': 'PASS'}, 'ac'))
        self.assertIn('passed review, conflicted on merge', r.stdout)
        r = self.run_script('forge-parallel.sh', 'retry', p, 'b')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.merged(p), self.attempts(p)), ('abc', dict.fromkeys('abc', '1')))
        integration = Path((p / 'wt_root').read_text().strip()) / '_integration'
        self.assertEqual((integration / 'shared.txt').read_text(), 'from a and b\n')

    def test_a_smaller_group_is_reviewed_and_the_task_left_out_of_it_alone(self):
        p = self.clash()
        self.plan_again(p, 'g1\tgroup\t-\ta,c\tTwo\tDo both\n')      # the same id: its CONFLICT was that of other members
        refused = self.run_script('forge-parallel.sh', 'retry', p, 'b')
        self.assertEqual(refused.returncode, 3, refused.stdout)
        self.assertIn("b is implemented and not reviewed yet: 'forge-parallel.sh run %s' reviews it" % p, refused.stdout)
        r = self.run_plan(p, '--max-parallel', '1')                      # one at a time: the group comes first
        self.assertIn('forge: reviewing group g1 (a, c)', r.stdout)
        self.assertIn('b: implemented, and no longer reviewed with its group', r.stdout)
        self.assertEqual((self.status(p), self.merged(p), self.read(p, 'b', 'status')), ('PASS', 'ac', 'CONFLICT'), r.stdout)
        self.assertEqual((self.calls(), self.attempts(p)), (['dwarf'] * 3 + ['qa'] * 2, dict.fromkeys('abc', '1')))

    def test_a_higher_limit_reviews_the_group_that_was_too_large(self):
        p = self.plan_of([A, B, C], flags=('--group-max-diff-kb', '1'))
        self.scenario({t + '.dwarf.1': {'content': 'long ' * 400} for t in 'abc'})
        r = self.run_plan(p)
        self.assertEqual(self.status(p), 'NEEDS_DECISION', r.stdout)
        self.assertIn('too large for one review', r.stdout)
        self.assertIn('forge group set %s g1 --review task' % p, self.gread(p, 'decision.md'))
        # nothing changed: it stops again, and still no reviewer is asked
        r = self.run_plan(p)
        self.assertEqual((self.status(p), self.calls().count('qa')), ('NEEDS_DECISION', 0), r.stdout)
        self.plan_again(p, GROUP, '--group-max-diff-kb', '64')
        r = self.run_plan(p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.status(p), self.merged(p), self.calls()), ('PASS', 'abc', ['dwarf'] * 3 + ['qa']))


class UnchangedTests(ScheduleCase):
    EXPECTED = [('a.txt', 'dwarf'), ('a.txt', 'qa'), ('b.txt', 'dwarf'), ('b.txt', 'qa'),
                ('c.txt', 'dwarf'), ('c.txt', 'qa'), ('d.txt', 'dwarf'), ('d.txt', 'qa')]

    def sequence(self, groups):
        p = self.plan_of([A, B, C, D], groups=groups)
        r = self.run_plan(p, '--max-parallel', '1')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertNotIn('reviewing group', r.stdout)
        return [(f, role) for f, role, _ in self.trail()]

    def test_a_plan_without_groups_dispatches_as_before(self):
        self.assertEqual(self.sequence(None), self.EXPECTED)

    def test_a_plan_whose_groups_are_all_reviewed_task_by_task_dispatches_as_before(self):
        self.assertEqual(self.sequence('g1\ttask\t-\ta,b,c\tThree\tDo all three\n'), self.EXPECTED)


if __name__ == '__main__':
    unittest.main()
