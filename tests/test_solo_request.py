"""One command for one implementation (docs/bench-loop.md, iteration 14): forge-solo.sh --request takes the
request as it was given, makes the run directory, picks the models by the request's size, lets the reviewer repair
what it confirms (--review-fixes, or the profile), and prints both reports.

Drives forge-solo.sh through the fake CLIs of test_forge.py."""
import fcntl
import importlib.util
import json
import re
import subprocess
import unittest
from pathlib import Path

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('forge_planner', ROOT / 'scripts/forge-planner.py')
planner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(planner)

REQUEST = '# Add the checkout page\n\nIt has a form.  Two spaces stay, `code` and "$HOME" too.\r\nNo final newline'
FIXED = '- [P2][FIXED] change.txt:1 — an empty name crashed it (empty input); it returns early now'
LEFT = '- [P2][CONFIRMED] change.txt:2 — the list is never saved (add one, reload)'


class SoloRequestCase(unittest.TestCase):
    git = fixtures.ForgeTests.git
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.data = self.root / 'data'
        self.env.update(FORGE_DATA_HOME=str(self.data), XDG_CONFIG_HOME=str(self.root / 'config'))

    def solo(self, *args, stdin=None):
        return subprocess.run(['bash', str(ROOT / 'scripts/forge-solo.sh'), *map(str, args)], cwd=self.repo, env=self.env,
                              input=stdin, stdin=subprocess.DEVNULL if stdin is None else None, capture_output=True, timeout=120)

    def ask(self, request=REQUEST, *args, code=0):
        """One run with the request on stdin and no run directory; returns the directory forge made and what it said."""
        flags = args or ('--dwarf', 'sol', '--qa', 'opus')
        done = self.solo('--repo', self.repo, *flags, '--request', '-', stdin=request.encode())
        said = (done.stdout + done.stderr).decode()
        self.assertEqual(done.returncode, code, said)
        return (self.made() or [None])[-1], said

    def made(self):
        return sorted((self.data / 'plans').iterdir()) if (self.data / 'plans').is_dir() else []


class RequestTests(SoloRequestCase):
    def test_the_request_goes_to_both_models_word_for_word_from_a_directory_forge_makes(self):
        run, said = self.ask()
        self.assertEqual((run / 'request.md').read_bytes(), REQUEST.encode())
        self.assertEqual((run / 'prompt.md').read_bytes().decode(), planner.one_task_prompt(REQUEST))
        self.assertEqual((run / 'goal.txt').read_text(), 'Add the checkout page\n')
        for name in ('dwarf.input', 'qa.input'):
            with self.subTest(name=name):
                sent = (run / name).read_bytes().decode()
                self.assertIn(REQUEST, sent)
                self.assertIn(planner.ONE_TASK_CRITERION, sent)
                self.assertEqual(sent.count('Add the checkout page'), 1, 'its first line is not repeated as a goal')
        self.assertIn('Implement this task in the repository.\n\n## Implementer rules', (run / 'dwarf.input').read_text())
        self.assertIn(f'run directory {run}\n', said)
        self.assertEqual((run / 'status').read_text().strip(), 'PASS')
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')

    def test_what_it_prints_is_enough_for_a_report(self):
        long = 'It works.\n' + 'x' * 70 + '\n' + ('y' * 99 + '\n') * 200
        self.scenario({'*.dwarf.*': {'message': 'I built the page.\nAssumption: one currency.'},
                       '*.qa.*': {'findings': 'I ran 12 tests.\n' + long, 'verdict': 'PASS'}})
        run, said = self.ask()
        report = said[said.index("--- The implementer's report"):]
        self.assertIn(f"--- The implementer's report ({run}/dwarf.last) ---\nI built the page.\nAssumption: one currency.\n", report)
        self.assertIn(f'--- The review ({run}/qa.last) ---\nI ran 12 tests.\n', report)
        self.assertIn(f'[... cut here; the rest is in {run}/qa.last]', report)
        self.assertLess(len(report), 14000)
        self.assertIn('verdict: PASS', report)
        self.assertIn('UNCOMMITTED', report)

    def test_a_file_works_too_and_a_named_directory_keeps_what_it_is_given(self):
        source = self.root / 'request.txt'
        source.write_text('Add a page\n')
        run = self.root / 'mine'
        done = self.solo(run, '--repo', self.repo, '--dwarf', 'sol', '--request', source)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual((run / 'request.md').read_text(), 'Add a page\n')
        self.assertEqual(self.made(), [])
        # The same directory again, without --request: the prompt it has.
        self.git('clean', '-qfd')
        self.assertEqual(self.solo(run, '--repo', self.repo, '--dwarf', 'sol').returncode, 0)
        self.assertEqual((run / 'prompt.md').read_text(), planner.one_task_prompt('Add a page\n'))
        # And with a new one: that one.
        source.write_text('Add two pages\n')
        self.assertEqual(self.solo(run, '--repo', self.repo, '--dwarf', 'sol', '--request', source, '--dry-run').returncode, 0)
        self.assertIn('Add two pages', (run / 'dwarf.input').read_text())

    def test_what_is_no_request_starts_nothing_and_leaves_no_directory(self):
        for stdin, args, why in ((b' \n\n', ('--request', '-'), 'the request is empty: --request - reads it from stdin'),
                                 (b'caf\xe9', ('--request', '-'), '--request - could not be read'),
                                 (b'', ('--request', self.root / 'nowhere.md'), 'could not be read'),
                                 (b'Add a page', ('--request', '-', '--nonsense'), "unknown option '--nonsense'"),
                                 (b'Add a page', ('--request', '-', '--repo', self.root), 'one implementer works in one repository'),
                                 (b'', ('--request',), '--request needs a file, or - for stdin'),
                                 (b'', (), 'usage: forge-solo.sh <run-dir>')):
            with self.subTest(why=why):
                done = self.solo('--repo', self.repo, '--dwarf', 'sol', *args, stdin=stdin)
                self.assertNotEqual(done.returncode, 0)
                self.assertIn(why, done.stderr.decode())
        self.assertEqual((self.made(), self.calls()), ([], []))
        done = self.solo('--repo', self.root, '--dwarf', 'sol', '--request', '-', stdin=b'Add a page')
        self.assertEqual((done.returncode, self.made()), (3, []), 'not a git repository')

    def test_a_second_start_changes_nothing_of_a_run_that_is_going(self):
        run = self.root / 'mine'
        run.mkdir()
        (run / 'request.md').write_text('The first\n'); (run / 'prompt.md').write_text('The first\n')
        with (run / 'pipeline.lock').open('a') as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            for flags in ((), ('--dry-run',)):
                with self.subTest(flags=flags):
                    done = self.solo(run, '--repo', self.repo, '--dwarf', 'sol', '--request', '-', *flags, stdin=b'The second\n')
                    self.assertEqual(done.returncode, 3, done.stderr)
                    self.assertIn('is still going', done.stderr.decode())
        self.assertEqual([(run / name).read_text() for name in ('request.md', 'prompt.md')], ['The first\n'] * 2)
        self.assertEqual(self.calls(), [])


class ProfileTests(SoloRequestCase):
    """The tier `auto` gives a one-task plan: medium up to 3,000 characters outside code blocks, else high."""

    def tiers(self):
        path = self.root / 'config/forge/decide.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'version': 1, 'profiles': {
            'P': {'routing': {'dwarf': {'medium': ['sonnet:low'], 'high': ['opus:low']}, 'qa': {'medium': ['sol'], 'high': ['opus:medium']}}},
            'any': {'routing': {'dwarf': {'any': ['sol:high'], 'medium': ['sol:low']}, 'qa': {'any': ['opus']}}},
            'old': {'routing': {'dwarf': {'medium': ['sol:low']}, 'qa': {'medium': ['opus:low']}}}}}))

    def specs(self, run):
        return [(run / name).read_text().strip() for name in ('dwarf.spec', 'qa.spec')]

    def test_the_size_of_the_request_picks_the_pool(self):
        self.tiers()
        large = 'Add a page.\n' + 'It shows one more thing that matters here. ' * 80
        for request, profile, specs in (('Add a page\n', 'P', ['sonnet:low', 'sol']), (large, 'P', ['opus:low', 'opus:medium']),
                                        (large, 'any', ['sol:high', 'opus']), (large, 'old', ['sol:low', 'opus:low'])):
            with self.subTest(profile=profile, size=len(request)):
                run, _said = self.ask(request, '--profile', profile)
                self.assertEqual(self.specs(run), specs)
                self.git('clean', '-qfd')
        run, _said = self.ask(large, '--profile', 'P', '--dwarf', 'sol')
        self.assertEqual(self.specs(run), ['sol', 'opus:medium'], 'a flag wins over its pool')

    def test_the_reviewer_is_the_first_of_its_pool_that_does_not_write(self):
        path = self.root / 'config/forge/decide.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'version': 1, 'profiles': {
            'P': {'routing': {'dwarf': {'medium': ['sonnet:low', 'sol']}, 'qa': {'medium': ['sonnet:low', 'sol']}}}}}))
        for named, specs in (((), ['sonnet:low', 'sol']), (('--dwarf', 'sol:high'), ['sol:high', 'sonnet:low']),
                             (('--qa', 'sonnet:low'), ['sonnet:low', 'sonnet:low'])):
            with self.subTest(named=named):
                run, _said = self.ask('Add a page\n', '--profile', 'P', *named)
                self.assertEqual(self.specs(run), specs)
                self.git('clean', '-qfd')

    def test_where_there_is_no_program_yet_the_request_is_for_a_whole_one(self):
        self.tiers()
        self.git('rm', '-q', '-r', '--cached', '.')
        (self.repo / 'README.md').write_text('Nothing yet\n')
        self.git('add', 'README.md')
        self.git('commit', '-qm', 'start')
        self.git('clean', '-qfd')
        run, _said = self.ask('Add a page\n', '--profile', 'P')
        self.assertEqual(self.specs(run), ['opus:low', 'opus:medium'])
        self.assertIn('The repository holds no program yet', (run / 'dwarf.input').read_text())
        self.assertIn('The repository held no program before', (run / 'qa.input').read_text())
        self.git('clean', '-qfd')
        run, _said = self.ask('Build this server\n```\nopenapi: 3.0.0\n```\n', '--profile', 'P')
        self.assertEqual(self.specs(run), ['sonnet:low', 'sol'], 'a described service leaves little open')
        self.assertNotIn('no program', (run / 'dwarf.input').read_text() + (run / 'qa.input').read_text())

    def test_the_size_is_the_requests_own_and_a_hand_written_prompt_counts_as_it_is(self):
        self.tiers()
        run = self.root / 'mine'
        run.mkdir()
        solo = lambda: subprocess.run(['python3', '-m', 'forge_decide.profiles', 'solo', run, '--repo', self.repo, '--profile', 'P'],
                                      env=dict(self.env, PYTHONPATH=str(ROOT / 'scripts')), capture_output=True, text=True).stdout
        self.assertIn('dwarf\tsonnet:low\n', solo(), 'no request yet')
        for size, spec in ((3000, 'sonnet:low'), (3001, 'opus:low')):
            with self.subTest(size=size):
                (run / 'prompt.md').write_text('x' * size)
                (run / 'request.md').unlink(missing_ok=True)
                self.assertIn(f'dwarf\t{spec}\n', solo())
                (run / 'request.md').write_text('x' * size)
                (run / 'prompt.md').write_text(planner.one_task_prompt('x' * size))
                self.assertIn(f'dwarf\t{spec}\n', solo())

    def test_balanced_repairs_in_review_and_a_flag_turns_it_off(self):
        run, said = self.ask('Add a page\n', '--profile', 'balanced')
        self.assertIn('profile: balanced (builtin)', said.splitlines())
        self.assertEqual(self.specs(run), ['sonnet:low', 'sonnet:low'])
        self.assertTrue((run / 'review_fixes').exists())
        self.assertIn('make the fix in your copy', (run / 'qa.input').read_text())
        self.assertIn("The implementer's last message, word for word.", (run / 'qa.input').read_text())
        self.git('clean', '-qfd')
        done = self.solo(run, '--repo', self.repo, '--no-review-fixes')       # the frozen profile, and one flag
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertFalse((run / 'review_fixes').exists())
        self.assertNotIn('make the fix in your copy', (run / 'qa.input').read_text())
        self.assertNotIn('word for word', (run / 'qa.input').read_text())


class RepairTests(SoloRequestCase):
    def fixed(self, second=None, **qa):
        first = {'writes': {'change.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS', **qa}
        for count in self.root.glob('scenario.json.*'):      # each run's reviews are counted from one
            count.unlink()
        self.scenario({'*.qa.1': first, '*.qa.*': first if second is None else second})
        return self.ask(REQUEST, '--dwarf', 'sol', '--qa', 'opus', '--review-fixes')

    def test_a_repair_lands_in_the_working_tree_uncommitted_and_leaves_the_index(self):
        (self.repo / 'base.txt').write_text('user staged\n'); self.git('add', 'base.txt')
        (self.repo / 'change.txt').write_text('mine, staged\n'); self.git('add', 'change.txt')
        before = self.git('rev-parse', 'HEAD'), self.git('diff', '--cached', '--binary')
        run, said = self.fixed()
        self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')
        self.assertEqual((self.git('rev-parse', 'HEAD'), self.git('diff', '--cached', '--binary')), before)
        state, tree, files, lines = (run / 'review.fixes').read_text().split()
        self.assertEqual((state, files, lines), ('taken', '1', '2'))
        self.assertEqual((run / 'reviewed.tree').read_text().strip(), tree)
        diff = (run / 'changes.diff').read_text()
        self.assertIn('+fixed', diff)
        self.assertNotIn('implemented', diff)
        self.assertEqual((run / 'verdict').read_text().strip(), 'PASS')
        self.assertIn(f'fixes:  the reviewer repaired what it found: 2 line(s) in 1 file(s), now in the tree too ({run}/review.fixes.diff)', said)
        self.assertIn('small fix is yours in every file', ' '.join((run / 'qa.input').read_text().split()))

    def test_a_repair_in_a_run_of_one_folder_of_the_repository(self):
        part = self.repo / 'part'
        part.mkdir(); (part / 'own.txt').write_text('own\n'); self.git('add', '.'); self.git('commit', '-qm', 'a folder')
        self.scenario({'*.qa.*': {'writes': {'part/change.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        done = self.solo('--repo', part, '--dwarf', 'sol', '--qa', 'opus', '--review-fixes', '--request', '-', stdin=REQUEST.encode())
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertTrue((self.made()[-1] / 'review.fixes').read_text().startswith('taken '))
        self.assertEqual((part / 'change.txt').read_text(), 'fixed\n')

    def test_a_finding_it_left_open_still_fails_the_change_with_the_repair_in(self):
        run, _said = self.fixed(findings=FIXED + '\n' + LEFT)
        self.assertEqual((run / 'verdict').read_text().strip(), 'FAIL')
        self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')

    def logged(self, run):
        """What became of each review's repair; the snapshot ids are left out."""
        return [re.sub(r'\b[0-9a-f]{40}\b', '<tree>', line.split('\t')[2])
                for line in (run / 'review.fixes.tsv').read_text().splitlines()]

    def test_a_repair_forge_refuses_leaves_the_tree_and_opens_the_finding(self):
        run, said = self.fixed(writes={'change.txt': 'import helper\n', 'helper.py': 'x = 1\n'})
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')
        why = 'it needs helper.py, a new file it did not add to git'
        self.assertIn(f'fixes:  not taken from the reviewer: {why}', said)
        self.assertIn('[P2][CONFIRMED] change.txt:1', (run / 'qa.last').read_text())
        self.assertEqual((run / 'verdict').read_text().strip(), 'FAIL')
        self.assertIn('+implemented', (run / 'changes.diff').read_text())
        self.assertEqual(self.logged(run), [f'refused {why}'])

    def test_a_large_repair_is_taken_and_a_second_review_reads_it(self):
        self.env['FORGE_FIX_MAX_LINES'] = '1'
        run, said = self.fixed(second=dict(findings='I read the repair.', verdict='PASS'))
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])
        self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')
        self.assertEqual((run / 'verdict').read_text().strip(), 'PASS')
        self.assertIn(f'2 line(s) in 1 file(s), now in the tree too ({run}/changes.since.diff), and a second review has read that\n', said)
        self.assertIn('+fixed', (run / 'changes.diff').read_text())
        self.assertEqual(self.logged(run)[0][:16], 'taken <tree> 1 2')
        # It is told what was found and repaired, sees that repair by itself, and reads the whole change with it in.
        asked = (run / 'qa.input').read_text()
        for part in ('## Findings from an earlier review of this same change\n', FIXED, "are that reviewer's own",
                     'Nobody else has read those changes yet: 2 lines, where 1 is the most that goes in',
                     '### Changes since that review\n```patch\n'):
            self.assertIn(part, asked)
        self.assertIn('+fixed', asked[asked.rindex('```diff'):])
        # Both reports are in what it prints, and no copy of the repository stays behind.
        self.assertLess(said.index('--- The first review, whose repair the second one read'), said.index('--- The review ('))
        self.assertIn(FIXED, said)
        self.assertIn('I read the repair.', said)
        self.assertEqual([one.name for one in run.iterdir() if one.is_dir() and one.name.startswith('review-')], [])

    def test_the_second_review_judges_and_its_own_large_repair_stays_out(self):
        self.env['FORGE_FIX_MAX_LINES'] = '1'
        again = FIXED.replace('change.txt:1', 'change.txt:3')
        run, said = self.fixed(second=dict(writes={'change.txt': 'fixed again\n'}, findings=again, verdict='PASS'))
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'])
        self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')
        self.assertEqual((run / 'verdict').read_text().strip(), 'FAIL')
        self.assertIn('[P2][CONFIRMED] change.txt:3', (run / 'qa.last').read_text())
        self.assertIn('and a second review has read that\nfixes:  not taken from the reviewer: it changed 2 lines, over the limit of 1', said)
        self.assertEqual(self.logged(run)[1:], ['refused it changed 2 lines, over the limit of 1'])

    def test_where_nobody_read_a_large_repair_the_report_says_so(self):
        self.env['FORGE_FIX_MAX_LINES'] = '1'
        for first, second, calls, verdict in (
                (dict(findings=FIXED + '\n' + LEFT), {}, ['dwarf', 'qa'], 'FAIL'),          # it did not pass, so nobody was asked
                ({}, dict(findings='I stopped here.', verdict='none'), ['dwarf', 'qa', 'qa'], 'UNKNOWN')):
            with self.subTest(verdict=verdict):
                before = len(self.calls()) if self.made() else 0
                run, said = self.fixed(second=second, **first)
                self.assertEqual(self.calls()[before:], calls)
                self.assertEqual((self.repo / 'change.txt').read_text(), 'fixed\n')
                self.assertEqual((run / 'verdict').read_text().strip(), verdict)
                self.assertRegex(said, r'\nfixes:  the reviewer repaired what it found: 2 line\(s\) .*; no other reviewer has read that yet\n')
                self.git('clean', '-qfd')

    def test_what_it_did_not_report_or_judge_stays_in_its_copy(self):
        for qa, state in ((dict(findings='Nothing found.'), 'left 2\n'), (dict(findings='I stopped here.', verdict='none'), None)):
            with self.subTest(state=state):
                run, _said = self.fixed(**qa)
                self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')
                self.assertEqual((run / 'review.fixes').read_text() if (run / 'review.fixes').exists() else None, state)
                self.git('clean', '-qfd')

    def test_without_the_option_a_changed_copy_voids_the_review(self):
        self.scenario({'*.qa.*': {'writes': {'change.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        run, _said = self.ask(code=5)
        self.assertEqual((run / 'verdict').read_text().strip(), 'INVALIDATED')
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')


if __name__ == '__main__':
    unittest.main()
