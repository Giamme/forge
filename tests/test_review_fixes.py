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
LARGE = ''.join(f'line {n}\n' for n in range(8))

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

    def test_what_is_still_so_after_a_repair_does_not_open_it_again(self):
        # docs/bench-loop.md, iteration 12: "users can still open the picker" in a repaired finding sent a passed
        # change back, for a second build and a second review.
        for said in ('the input blurs now, so keyboard users can still open the picker', 'covered by a regression test',
                     'an unknown name still fails with 404'):
            for mark in ('[P2][FIXED]', '**[P2]** **[FIXED]**', '[Fixed][P2]'):
                with self.subTest(said=said, mark=mark):
                    reply = f'- {mark} a.txt:1 — focus stayed on the input; {said} {{reach=main origin=new evidence=ran}}\nFORGE_VERDICT: PASS\n'
                    self.assertEqual(contract.gate('PASS', reply).decision, 'keep')
                    self.assertEqual(contract.gate('PASS', contract.unfix(reply, 'x')).decision, 'fail')
        # A repair that says it is none, and a recap's prose, stay on the safe side.
        for text in ('- [P2][FIXED] a.txt:1 — partially fixed: a name with a dot is left', '- [P2][FIXED] a.txt:1 — the second case is not fixed',
                     '- [P2] a.txt:1 — the crash (fixed) is still there'):
            with self.subTest(text=text):
                self.assertEqual(contract.gate('PASS', text + '\nFORGE_VERDICT: PASS\n').decision, 'fail')

    def test_what_the_person_who_asked_has_to_decide_never_fails_the_change(self):
        # docs/bench-loop.md, iteration 6: "both need a design decision, so I didn't fix them" came back as FAIL,
        # and a second round of 8 minutes could not settle them either.
        fixing = ' '.join(contract.qa_text('tail', 'task', 'P2', fixes=True).split())
        for phrase in ('Mark it [DECISION] in place of [CONFIRMED]', 'the task leaves the choice open',
                       # Iteration 22: the project's own tests opened a websocket without a login. The reviewer had
                       # that closed, failed the change for the tests that broke, and the task ended in FAIL.
                       'the task itself or a test that has to pass asks for what causes it', 'the problem was there before this change',
                       # Iteration 15: a reviewer proved a forged request got through, and left it "to decide".
                       # Iteration 28: a parser crashed on 2,000 nested brackets, "before this change too". Iteration 29: the
                       # task said a resized PNG is 15 x 15, and one under 512 bytes never was: "there before the change".
                       'Two things are never open, also where older code is what breaks them: what the task says must hold, '
                       'and what a hostile sender can do through the change, even when the task is silent about it',
                       'Close them, in the way that keeps every use the feature needs and every test that has to pass',
                       # An uploaded page ran its scripts on the site, and the request asked for compatibility.
                       'Compatibility with an unsafe way is no reason to leave one: make the safe way the default'):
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
        # A P0 is data loss or a security hole. A reviewer that fails the change for one is not overruled, whatever the
        # threshold and whatever else it lists; one that passes the change is.
        grave = ask.replace('[P1]', '[P0]')
        for threshold in (None, 'P0', 'P3'):
            for reply in (grave, grave + '\n' + ask, ask + '\n' + grave):
                with self.subTest(threshold=threshold, reply=reply):
                    self.assertEqual(contract.gate('FAIL', reply + '\nFORGE_VERDICT: FAIL\n', threshold).decision, 'keep')
                    self.assertEqual(contract.gate('PASS', reply + '\nFORGE_VERDICT: PASS\n', threshold).decision, 'keep')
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

    def test_unfix_opens_every_form_the_parser_skips_and_no_recap(self):
        for mark in ('[P2][FIXED]', '[P2] [Fixed]', '**[P2][FIXED]**', '**[P2]** **[FIXED]**', '**[P2]** [FIXED]', '[FIXED][P2]',
                     '[FIXED] **P2**', '[P2] (FIXED)', '(P2)(fixed)', 'P2 [FIXED]', '**P2** [FIXED]:'):
            with self.subTest(mark=mark):
                reply = f'- {mark} a.txt:1 — it broke\r\n\nFORGE_VERDICT: PASS\n'
                self.assertEqual(contract.gate('PASS', reply).decision, 'keep')
                self.assertEqual(len(contract.repaired(reply)), 1)
                self.assertEqual(contract.gate('PASS', contract.unfix(reply, 'x')).decision, 'fail')
        end = '- [P1] a.txt:1 — it broke [FIXED]\nFORGE_VERDICT: PASS\n'
        self.assertEqual(contract.gate('PASS', contract.unfix(end, 'x')).decision, 'fail')
        for recap in ('- [P1] a.txt:1 — the crash (fixed)', 'Previous findings:\n- [P1] (fixed) a.txt:1 — the crash',
                      '- the crash [FIXED]', '- [P2][CONFIRMED] a.txt:1 — it broke', 'I fixed it.'):
            with self.subTest(recap=recap):
                self.assertEqual(contract.repaired(recap + '\nFORGE_VERDICT: PASS\n'), [])

    def test_a_second_reviewer_gets_the_prompt_without_the_repair(self):
        for threshold in ('P0', 'P2', 'none'):
            fixing = contract.qa_text('tail', 'task', threshold, 3, ['the docs'], fixes=True)
            self.assertEqual(contract.without_fixes('Task.\n' + fixing), 'Task.\n' + contract.qa_text('tail', 'task', threshold, 3, ['the docs']))
        self.assertEqual(contract.without_fixes('Nothing of it.\n'), 'Nothing of it.\n')

    def test_the_implementers_message_is_quoted_and_is_no_evidence(self):
        # docs/bench-loop.md, "What an implementer knows": ten lost runs had named the hole that lost them in a message
        # that no reviewer saw.
        said = contract.said_text('Built it.\n\n- Still open: uploads run scripts.\n```diff\n+x\n```\n'
                                  'FORGE_LEARNING: trap | x\n- FORGE_BLOCKED: b.py: why\n')
        self.assertTrue(said.endswith('\n\n> Built it.\n>\n> - Still open: uploads run scripts.\n> ```text\n> +x\n> ```\n'), said)
        for phrase in ('What it claims to have run or checked is no evidence.',
                       'a hole that someone hostile could use through this change you close, unless a test that has to pass needs it'):
            self.assertIn(phrase, ' '.join(said.split()))
        self.assertLessEqual(max(len(line) for line in said.splitlines()), 100)
        for nothing in ('', ' \n', 'FORGE_LEARNING: trap | x\n'):
            self.assertEqual(contract.said_text(nothing), '')
        long = contract.said_text('é' * 9000)
        self.assertIn('cut here', long)
        self.assertLess(len(long.encode()), 9000)
        shadow = contract.without_fixes(said)
        self.assertNotIn('you close', shadow)
        self.assertIn('no evidence.\n\n> Built it.', shadow)

    def test_a_reviewer_at_low_effort_is_told_to_be_quick_and_no_other(self):
        # docs/bench-loop.md, iteration 26: nearly all of a review was one long thought before its first test.
        quick = contract.qa_text('quick')
        for phrase in ('One try settles more than a long thought', 'in one script that gives each of them ten seconds and ends after thirty',
                       'Where the change reads data that a stranger may have made, one of them is the input that a hostile one would try first',
                       'unless it has to build the project first'):
            self.assertIn(phrase, ' '.join(quick.split()))
        self.assertLessEqual(max(len(line) for line in quick.splitlines()), 100)
        self.assertEqual(contract.gate('PASS', quick + 'FORGE_VERDICT: PASS\n').decision, 'keep')     # an echoed prompt is no finding
        for kind in contract.FIX_KINDS:
            prompt = 'Task.\n' + contract.qa_text('tail', kind, 'P2', fixes=True) + '```diff\n+a\n```\n'
            self.assertNotIn('be quick', prompt)
            self.assertEqual(contract.without_quick(prompt + quick), prompt)
        for spec, told in (('sonnet:low', True), ('sonnet:low:claude', True), ('sol:minimal', True), ('sonnet:medium', False),
                           ('opus', False), ('opus::claude', False)):
            with self.subTest(spec=spec):
                out = subprocess.run(['bash', '-c', 'source "$1"; forge_quick_review "$2"', '_', str(SCRIPTS / 'forge-artifact.sh'), spec],
                                     capture_output=True, text=True, check=True).stdout
                self.assertEqual(out, '\n' + quick if told else '')

    def test_the_reviewer_of_a_task_that_owns_the_repository_may_repair_any_file(self):
        # docs/bench-loop.md, iteration 19: told that a fix outside the change goes back, two reviewers sent back the two
        # lines they had already worked out, for a second round of eight minutes.
        some = contract.qa_text('tail', 'task', 'P1', fixes=True)
        self.assertIn("lies outside the task's files", ' '.join(some.split()))
        self.assertNotIn('in every file', some)
        for kind in contract.FIX_KINDS:
            with self.subTest(kind=kind):
                every = contract.qa_text('tail', kind, 'P1', fixes=True, whole_repo=True)
                self.assertIn('small fix is yours in every file', ' '.join(every.split()))
                self.assertIn('Leave a finding CONFIRMED when its fix is large: the implementer gets it back', ' '.join(every.split()))
                self.assertNotIn('outside', every)
                self.assertLessEqual(max(len(line) for line in every.splitlines()[:-2]), 95)
                self.assertEqual(contract.without_fixes('Task.\n' + every), 'Task.\n' + contract.qa_text('tail', kind, 'P1', whole_repo=True))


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
        self.reply(FIXED)
        done = self.sh('forge_review_snapshot "$1" "$2" "$3" "$4"', self.wt, self.base, self.reviewed, self.snap)
        self.assertEqual(done.returncode, 0, done.stderr)

    def reply(self, *findings, verdict='PASS'):
        (self.dir / 'qa.last').write_text('\n'.join(findings) + f'\n\nFORGE_VERDICT: {verdict}\n')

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

    def test_the_hooks_and_the_signature_of_a_person_stay_out_of_that_commit(self):
        hook = self.wt / '.git/hooks/pre-commit'
        hook.parent.mkdir(exist_ok=True)
        hook.write_text('#!/bin/sh\necho formatted >> a.txt\ngit add a.txt\nexit 1\n')
        hook.chmod(0o755)
        for key, value in (('commit.gpgsign', 'true'), ('gpg.format', 'openpgp'), ('gpg.program', 'no-such-program')):
            self.git('config', key, value)
        self.write(self.snap, {'a.txt': 'fixed\n'})
        result = self.take()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.state(), f"taken {self.git('rev-parse', 'HEAD')} 1 2")
        self.assertEqual((self.wt / 'a.txt').read_text(), 'fixed\n')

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

    def test_changes_nobody_reported_as_a_fix_are_left_in_the_copy(self):
        self.write(self.snap, {'a.txt': 'rewritten by a test run\n'})
        for findings in ((), (LEFT,), ('- Earlier round: the crash is gone (fixed)',)):
            with self.subTest(findings=findings):
                self.reply(*findings)
                self.assertEqual(self.take('.').returncode, 0)
                self.assertEqual(self.state(), 'left 2')
                self.assertEqual(self.git('rev-parse', 'HEAD'), self.reviewed)
                self.assertEqual(self.git('status', '--porcelain'), '')

    def test_a_repair_that_needs_a_file_the_reviewer_never_added_is_refused(self):
        for name, line in (('src/validate.py', 'from .validate import check'), ('lib/check/index.js', "require('./lib/check')"),
                           ('app/café menu.css', '<link href="app/café menu.css">')):
            with self.subTest(name=name):
                self.write(self.snap, {'a.txt': line + '\n', name: 'x\n'})
                self.refused(f'it needs {name}, a new file it did not add to git', '.')
                self.git('add', name, at=self.snap)
                self.assertEqual(self.take('.').returncode, 0)
                self.assertEqual((self.wt / name).read_text(), 'x\n')
                self.git('reset', '-q', '--hard', self.reviewed)
                self.git('reset', '-q', '--hard', at=self.snap)

    def test_a_file_the_reviewer_only_worked_with_does_not_stop_the_repair(self):
        # Its scratch files stay behind, whatever word they share with the repair; a package manager's folder is no
        # part of the change; and a file the old line named too is one the program writes itself.
        self.write(self.wt, {'a.txt': "store = open('store.json')\n"}); self.reviewed = self.commit('attempt')
        self.snap = self.dir / 'review-2'
        self.assertEqual(self.sh('forge_review_snapshot "$1" "$2" "$3" "$4"', self.wt, self.base, self.reviewed, self.snap).returncode, 0)
        self.write(self.snap, {'a.txt': "store = open('store.json', 'w')\nurl = check(url)  # open the check\nfetch('/api/verify')\nimport React from 'react'\n",
                               'store.json': '{}', 'check.py': 'x', 'verify.js': 'x', 'node_modules/react/index.js': 'x',
                               'web/node_modules/react/package.json': '{}', '__pycache__/a.txt': 'x'})
        self.assertEqual(self.take('.').returncode, 0, self.state())

    def test_how_code_names_a_file(self):
        spec = importlib.util.spec_from_file_location('forge_fixes', ROOT / 'scripts/forge-fixes.py')
        fixes = importlib.util.module_from_spec(spec); spec.loader.exec_module(fixes)
        for name, line in (('pkg/check.py', 'from pkg.check import run'), ('check.py', 'import os, check'), ('check.py', 'from . import (a, check)'),
                           ('pkg/check/__init__.py', 'from pkg import check'), ('src/check.ts', "import { run } from '../check'"),
                           ('src/check.ts', "const run = require('./check')"), ('src/Check.tsx', "import Check from '@/Check'"),
                           ('src/check.rs', 'mod check;'), ('src/check.rs', 'use crate::check::run;'), ('views/check.pug', "res.render('check')"),
                           ('app/OrderCheck.java', 'new OrderCheck().run();'), ('css/check.css', '<link href="css/check.css">'),
                           ('check.h', '#include "check.h"'), ('run.sh', 'source ./run.sh')):
            with self.subTest(name=name, line=line):
                self.assertTrue(fixes.uses(name, 'a line\n' + line + '\nanother'))
        for name, line in (('check.py', 'check(url)'), ('check.py', 'open the check'), ('check.js', "fetch('/api/check')"), ('check.py', 'import checks'),
                           ('check.py', 'from recheck import run'), ('index.js', 'open the index'), ('src/index.js', "from './index.js'"), ('.env', 'process.env.PORT'),
                           ('main.py', 'the main thing'), ('check.py', 'import os\ncheck()'), ('a' * 200 + '.py', 'from ' + '.' * 5000)):
            with self.subTest(name=name, line=line[:60]):
                self.assertFalse(fixes.uses(name, 'a line\n' + line + '\nanother'))

    def test_a_file_the_attempt_changed_is_the_tasks_whatever_its_name(self):
        for name in ('src/café.txt', 'a "quoted" name.txt', 'a\ttab.txt'):
            with self.subTest(name=name):
                self.write(self.wt, {name: 'implemented\n'}); self.reviewed = self.commit('attempt with ' + name)
                self.snap = self.dir / ('review-' + str(len(list(self.dir.iterdir()))))
                self.assertEqual(self.sh('forge_review_snapshot "$1" "$2" "$3" "$4"', self.wt, self.base, self.reviewed, self.snap).returncode, 0)
                self.write(self.snap, {name: 'fixed\n'})
                self.assertEqual(self.take('elsewhere.txt').returncode, 0, self.state())
                self.assertEqual((self.wt / name).read_text(), 'fixed\n')
                self.reviewed = self.git('rev-parse', 'HEAD')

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
        self.assertEqual(self.sh('forge_repair_unread "$1"', self.dir).returncode, 1)
        self.assertEqual(self.take(FORGE_FIX_MAX_LINES='300').returncode, 0)
        self.assertEqual(self.sh('forge_repair_unread "$1"', self.dir).returncode, 1)

    def test_a_repair_over_the_limit_is_taken_where_a_review_of_its_own_reads_it(self):
        self.write(self.snap, {'a.txt': ''.join(f'line {n}\n' for n in range(220))})
        take = lambda *declared, **env: self.sh('forge_take_fixes "$@"', self.snap, self.wt, self.base, self.reviewed, self.dir, *declared,
                                                'fixed in review', 'read', **env)
        done = take('a.txt')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.state(), f"taken {self.git('rev-parse', 'HEAD')} 1 221 unread {self.reviewed}")
        self.assertEqual(self.git('rev-parse', 'HEAD^'), self.reviewed)
        asked = self.sh('forge_repair_unread "$1"', self.dir)
        self.assertEqual((asked.returncode, asked.stdout.strip()), (0, self.reviewed))
        # With a limit of 0 every repair is one that has to be read.
        self.git('reset', '-q', '--hard', self.reviewed)
        self.write(self.snap, {'a.txt': 'fixed\n'})
        self.assertEqual(take('a.txt', FORGE_FIX_MAX_LINES='0').returncode, 0)
        self.assertRegex(self.state(), r'^taken [0-9a-f]{40} 1 2 unread ')
        # Its size is all that such a review makes up for.
        self.git('reset', '-q', '--hard', self.reviewed)
        self.write(self.snap, {'keep.txt': 'changed\n'})
        self.assertEqual(take('a.txt').returncode, 1)
        self.assertEqual(self.state(), "refused it changed keep.txt, which is not one of the task's files")

    def test_a_copy_that_no_longer_holds_the_change_is_refused(self):
        self.git('checkout', '-q', 'HEAD~1', at=self.snap)         # to try the old behaviour, and never back
        self.refused('its copy no longer holds the reviewed change')
        self.git('checkout', '-q', '-', at=self.snap)
        self.git('rm', '-q', '-f', 'a.txt', at=self.snap)          # the same tree, reached by hand
        self.refused('its copy no longer holds the reviewed change')

    def test_without_a_message_it_goes_into_the_working_tree_and_nothing_is_committed(self):
        # A solo run (forge-solo.sh): the change is uncommitted work, so what was reviewed are two trees.
        trees = [self.git('rev-parse', name + '^{tree}') for name in (self.base, self.reviewed)]
        self.git('reset', '-q', self.base)
        take = lambda: self.sh('forge_take_fixes "$@"', self.snap, self.wt, *trees, self.dir, '.')
        self.write(self.snap, {'a.txt': 'fixed\n', 'new.txt': 'new\n'}); self.git('add', 'new.txt', at=self.snap)
        self.write(self.wt, {'keep.txt': 'edited since\n'})         # not what the reviewer saw: nothing is taken
        self.assertEqual(take().returncode, 1)
        self.assertEqual(self.state(), 'refused the working tree did not end up as the reviewer left its copy')
        self.assertEqual((self.wt / 'a.txt').read_text(), 'implemented\n')
        self.assertFalse((self.wt / 'new.txt').exists())
        self.write(self.wt, {'keep.txt': 'keep\n', 'a.txt': 'something else\n'})
        self.assertEqual(take().returncode, 1)
        self.assertEqual(self.state(), 'refused its changes do not apply to the working tree')
        self.write(self.wt, {'a.txt': 'implemented\n'})
        self.assertEqual(take().returncode, 0)
        state, tree, files, lines = self.state().split()
        self.assertEqual((state, files, lines), ('taken', '2', '3'))
        self.assertEqual(self.sh('forge_tree "$1"', self.wt).stdout.strip(), tree)
        self.assertEqual(self.git('rev-parse', 'HEAD'), self.base)
        self.assertEqual(self.git('status', '--porcelain').split(), ['??', 'a.txt', '??', 'new.txt'])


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

    def plan(self, *flags, files='a.txt', qa='opus'):
        p = self.root / 'plan'; (p / 'tasks/a').mkdir(parents=True)
        (p / 'tasks.tsv').write_text(f'a\t-\tlow\t{files}\tsol\t{qa}\tA\n')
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

    def test_a_reviewer_that_repairs_reads_what_the_implementer_left_open(self):
        p, _table = self.plan('--review-fixes', qa='sonnet:low')
        self.scenario({'a.dwarf.1': {'message': 'Built it. Uploads still run scripts.'},
                       'a.qa.1': {'findings': LEFT, 'verdict': 'FAIL'},
                       'a.dwarf.2': {'files': {'a.txt': 'again\n'}, 'message': 'Now they do not.'}})
        result = self.run_script('forge-parallel.sh', 'run', p, '--retry-failed', 1)
        self.assertEqual(result.returncode, 0, result.stdout)
        prompts = [path.read_text() for path in (p / 'tasks/a/attempts').glob('qa-*/qa.prompt')]
        first, second = sorted(prompts, key=lambda text: 'Findings from the previous review round' in text)
        self.assertIn('\n\n' + contract.said_text('Built it. Uploads still run scripts.') + '\n' + contract.qa_text('quick'), first)
        self.assertIn('Now they do not.', second)                  # as the reply to the findings, and once
        self.assertEqual(second.count('Now they do not.'), 1)
        self.assertNotIn('> Now they do not.', second)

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

    def large(self, *flags, table, qa='opus', run=('--retry-failed', 1)):
        """A run whose reviewer repairs 9 lines where 5 go in unread."""
        p, _table = self.plan('--review-fixes', *flags, qa=qa)
        self.scenario({'a.qa.1': {'writes': {'a.txt': LARGE}, 'findings': FIXED, 'verdict': 'PASS'}, **table})
        self.env['FORGE_FIX_MAX_LINES'] = '5'
        return p, self.run_script('forge-parallel.sh', 'run', p, *run)

    def rows(self, p):
        return [line.split('\t')[1:3] for line in (p / 'tasks/a/attempts.tsv').read_text().splitlines()]

    def reviewers(self, p):
        """The alias that ran each review of the task, oldest first."""
        return [dict(line.split('=', 1) for line in path.read_text().splitlines() if '=' in line)['alias']
                for path in sorted((p / 'tasks/a').glob('attempts/qa-*/qa.resolved'), key=lambda path: path.stat().st_mtime_ns)]

    def test_a_repair_over_the_limit_is_read_by_a_review_of_its_own_before_it_merges(self):
        p, result = self.large(table={'a.dwarf.1': {'message': 'Built it. Uploads still run scripts.'}})
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa'], 'nobody implements it again')
        self.assertEqual(self.merged(p), LARGE)
        task = p / 'tasks/a'
        self.assertEqual(self.rows(p)[:2], [['1', 'INVALIDATED'], ['1', 'PASS']])
        told = (task / 'task.out').read_text()
        self.assertIn('a: that is more than goes in unread (5 lines), so a second review reads it before it merges', told)
        asked = (task / 'qa.input').read_text()
        self.assertIn('## Findings from an earlier review of this same change\nforge: the reviewer that wrote this fixed the findings marked '
                      '[FIXED] itself.\nNobody else has read those changes yet: 9 lines, where 5 is the most that goes in on the word of the '
                      'reviewer that made them.\n\n- [P2][FIXED] a.txt:1', asked)
        self.assertIn("The changes since that review, below, are that reviewer's own.", asked)
        since = asked[asked.index('### Changes since that review'):]
        self.assertIn('-implemented\n+line 0\n', since[:since.index('\n```\n')])
        # What the implementer said goes to it as to the first reviewer: it answered none of these findings.
        self.assertIn(contract.said_text('Built it. Uploads still run scripts.'), asked)
        self.assertNotIn("The implementer's reply", asked)
        kept = (task / 'review.fixes.tsv').read_text().rstrip('\n').split('\t')
        self.assertRegex(' '.join(kept[1:]), r'^1 taken [0-9a-f]{40} 1 9 unread [0-9a-f]{40}$')

    def test_what_that_review_finds_goes_to_the_next_attempt_which_starts_from_the_repair(self):
        p, result = self.large(table={'a.qa.2': {'findings': LEFT, 'verdict': 'FAIL'}, 'a.dwarf.2': {'no_edit': True, 'files': {'a.txt': LARGE + 'more\n'}}})
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa', 'dwarf', 'qa'])
        self.assertEqual(self.rows(p)[:3], [['1', 'INVALIDATED'], ['1', 'FAIL'], ['2', 'PASS']])
        self.assertEqual(self.merged(p), LARGE + 'more\n')
        task = p / 'tasks/a'
        told = (task / 'dwarf.input').read_text()
        self.assertIn('## Your previous attempt was reviewed and rejected\n' + LEFT, told)
        self.assertNotIn('+line 0', (task / 'changes.since.diff').read_text())

    def test_a_reviewer_that_leaves_a_finding_open_sends_its_large_repair_to_the_next_attempts_review(self):
        p, result = self.large(table={'a.qa.1': {'writes': {'a.txt': LARGE}, 'findings': FIXED + '\n' + LEFT, 'verdict': 'FAIL'},
                                      'a.dwarf.2': {'no_edit': True, 'files': {'a.txt': LARGE + 'more\n'}}})
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])
        self.assertEqual(self.rows(p)[:2], [['1', 'FAIL'], ['2', 'PASS']])
        task = p / 'tasks/a'
        told = 'its changes are committed in your working tree. Address the ones still open.\nNobody else has read those changes yet: 9 lines,'
        self.assertIn(told, (task / 'dwarf.input').read_text())
        self.assertIn(told, (task / 'qa.input').read_text())
        since = (task / 'changes.since.diff').read_text()
        self.assertIn('+line 0', since)
        self.assertIn('+more', since)

    def test_an_accepted_task_says_that_nobody_read_the_repair(self):
        p, _result = self.large(table={'a.qa.1': {'writes': {'a.txt': LARGE}, 'findings': FIXED + '\n' + LEFT, 'verdict': 'FAIL'}}, run=())
        done = self.run_script('forge-parallel.sh', 'accept', p, 'a', '--reason', 'fine', '--approved')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.merged(p), LARGE)
        self.assertIn('Nobody else has read those changes yet: 9 lines, where 5 is', (p / 'tasks/a/known_issues.md').read_text())

    def test_another_model_of_the_pool_reads_the_repair_and_the_tasks_own_reviewer_where_that_one_cannot(self):
        limit = {'rc': 1, 'verdict': 'none', 'stderr': "You've hit your usage limit. Try again in 2 hours."}
        for table, read_by, calls in (({}, ['opus', 'sol'], 3), ({'a.qa.2': limit}, ['opus', 'sol', 'opus'], 4)):
            with self.subTest(read_by=read_by):
                self.setUp()
                p, result = self.large('--qa', 'opus,sol', '--dwarf', 'sol', table=table, qa='-')
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(self.merged(p), LARGE)
                self.assertEqual(self.reviewers(p), read_by)
                self.assertEqual(len(self.calls()), calls)
                self.assertEqual(self.rows(p)[:2], [['1', 'INVALIDATED'], ['1', 'PASS']])
                row = next(line for line in (p / 'tasks.tsv').read_text().splitlines() if line.startswith('a\t'))
                self.assertEqual(row.split('\t')[5], 'opus', 'the other one is for that review alone')

    def test_a_reading_that_came_to_no_verdict_is_asked_for_again_and_until_then_nobody_has_read_it(self):
        p, _result = self.large('--qa', 'opus,sol', '--dwarf', 'sol', qa='-', run=(),
                                table={'a.qa.2': {'findings': 'I stopped here.', 'verdict': 'none'}})
        task = p / 'tasks/a'
        self.assertEqual((task / 'status').read_text().strip(), 'UNKNOWN')
        self.assertRegex((task / 'review.fixes').read_text(), r'^taken [0-9a-f]{40} 1 9 unread [0-9a-f]{40}\n$')
        self.assertTrue((task / 'review.fixes.diff').exists())
        done = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(self.merged(p), LARGE)
        self.assertEqual((self.calls(), self.reviewers(p)), (['dwarf', 'qa', 'qa', 'qa'], ['opus', 'sol', 'sol']))
        self.assertIn("are that reviewer's own", (task / 'qa.input').read_text())
        self.assertFalse((task / 'review.fixes').exists(), 'it has been read')

    def test_a_second_repair_over_the_limit_goes_to_the_next_attempt_instead_of_being_lost(self):
        more = LARGE.replace('line', 'row')
        p, result = self.large(table={'a.qa.2': {'writes': {'a.txt': more}, 'findings': FIXED, 'verdict': 'PASS'},
                                      'a.dwarf.2': {'no_edit': True, 'files': {'a.txt': more}}})
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'qa', 'dwarf', 'qa'])
        task = p / 'tasks/a'
        carried = task / 'retry_findings.fixes.diff'
        told = (task / 'dwarf.input').read_text()
        self.assertIn(f'to repair these findings are in {carried}, as a diff on top of the work it reviewed.', told)
        self.assertIn('over the limit of 5), so what it had marked fixed is open again.', told)
        self.assertIn('+row 7\n', carried.read_text())
        # Each review keeps what became of its repair: the next one replaces review.fixes.
        said = [line.split('\t')[1:] for line in (task / 'review.fixes.tsv').read_text().splitlines()]
        self.assertEqual([said[0][1].split()[0], *said[1:]], ['taken', ['1', 'refused it changed 16 lines, over the limit of 5']])

    def test_what_a_reviewer_did_in_a_copy_of_other_work_is_no_repair_to_go_on_from(self):
        p, _table = self.plan('--review-fixes')
        task = p / 'tasks/a'
        (task / 'qa.last').write_text(FIXED + '\nFORGE_VERDICT: PASS\n')
        (task / 'review.fixes.diff').write_text('diff --git a/a.txt b/a.txt\n')
        for why, handed in (('its copy no longer holds the reviewed change', False), ('it changed 201 lines, over the limit of 200', True)):
            (task / 'review.fixes').write_text(f'refused {why}\n')
            subprocess.run(['bash', '-c', 'SKILL_DIR="$1"; . "$1/scripts/forge-lib-task.sh"; carry_findings "$2"', '_', str(ROOT), str(task)],
                           env=self.env, check=True)
            self.assertEqual((task / 'retry_findings.fixes.diff').exists(), handed, why)
            self.assertEqual('as a diff on top of the work it reviewed' in (task / 'retry_findings.md').read_text(), handed, why)

    def test_one_task_on_the_whole_repository_takes_a_repair_in_a_file_it_did_not_touch(self):
        p, _table = self.plan('--review-fixes', files='.')
        self.scenario({'a.qa.1': {'writes': {'base.txt': 'repaired\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa'])
        task = p / 'tasks/a'
        self.assertTrue((task / 'review.fixes').read_text().startswith('taken '))
        self.assertIn('+repaired', (task / 'changes.diff').read_text())
        told = ' '.join((task / 'qa.input').read_text().split())
        self.assertIn('small fix is yours in every file', told)
        self.assertNotIn('{outside=', told)

    def test_a_file_the_reviewers_tests_rewrote_does_not_merge(self):
        p, _table = self.plan('--review-fixes')
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'rewritten\n'}, 'findings': 'Nothing found.', 'verdict': 'PASS'}})
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertNotEqual(self.merged(p), 'rewritten\n')
        self.assertTrue((p / 'tasks/a/review.fixes').read_text().startswith('left '))

    def test_a_shadow_reviewer_is_not_asked_to_repair_anything(self):
        p, _table = self.plan('--review-fixes', '--shadow-qa', 'sol', '--shadow-rate', '1')
        self.scenario({'a.qa.1': {'writes': {'a.txt': 'fixed\n'}, 'findings': FIXED, 'verdict': 'PASS'}})
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        shadow, = (p / 'shadow/a').glob('*/qa.input')
        self.assertNotIn('make the fix in your copy', shadow.read_text())
        self.assertIn('make the fix in your copy', (p / 'tasks/a/qa.input').read_text())
        self.assertEqual((shadow.parent / 'shadow.status').read_text().strip(), 'done')

    def test_a_low_reviewer_is_told_to_be_quick_and_its_shadow_at_another_effort_is_not(self):
        p, _table = self.plan('--shadow-qa', 'sonnet:high', '--shadow-rate', '1', qa='sonnet:low')
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertTrue((p / 'tasks/a/qa.input').read_text().endswith('FORGE_VERDICT: FAIL line.\n\n' + contract.qa_text('quick')))
        shadow, = (p / 'shadow/a').glob('*/qa.input')
        self.assertTrue(shadow.read_text().endswith('FORGE_VERDICT: FAIL line.\n\n'))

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
        self.assertNotIn('> implemented', (p / 'tasks/a/qa.input').read_text())        # nor does it get the implementer's message
        for flag, on in (('--review-fixes', True), ('--no-review-fixes', False)):
            self.assertEqual(self.run_script('forge-parallel.sh', 'plan', p, flag).returncode, 0)
            self.assertEqual((p / 'review_fixes').exists(), on)


if __name__ == '__main__':
    unittest.main()
