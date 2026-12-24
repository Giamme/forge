"""forge_failure.py: why a model's call gave nothing, in a sentence, from what a dispatch and `auto` leave behind."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import forge_failure  # noqa: E402

RESOLVED = 'role=planner\nalias=sonnet\nharness=claude\nmodel=claude-sonnet-5-5\neffort=high\ntimeout=2700\n'
CHECKING = 'forge: auto: checking the planner (sonnet:high) before any model call\n'
ASKED = CHECKING + RESOLVED + 'forge: auto: dispatching the planner (sonnet:high) for the whole plan\n'


class FailureCase(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)

    def write(self, name, text=''):
        (self.dir / name).write_text(text, encoding='utf-8')


class LogTests(unittest.TestCase):
    def test_a_person_reads_neither_forges_record_nor_the_harness_own_json(self):
        log = RESOLVED + '{"type": "system"}\n\x1b[31mError: \x1b[0mno reply\r\nforge: claude exited 1 \u2014 see /tmp/x.log\n\n'
        lines = forge_failure.log_lines(log)
        self.assertEqual(lines, ['Error: no reply', 'forge: claude exited 1 \u2014 see /tmp/x.log'])
        self.assertEqual(forge_failure.why_of(lines), 'No reply')
        self.assertEqual(forge_failure.why_of(lines[1:]), 'Claude exited 1')
        self.assertEqual(forge_failure.why_of([]), '')


class CallTests(FailureCase):
    def of(self, code, log='', limit=None):
        return forge_failure.of_call(self.dir, 'side', code, log, 'sonnet:high', limit)

    def test_each_exit_code_has_its_sentence(self):
        self.write('side.resolved', RESOLVED.replace('planner', 'side'))
        self.assertEqual(self.of(4, 'Error: the pipe broke')['text'], 'Claude stopped with an error.')
        self.assertEqual(self.of(4, 'Error: the pipe broke')['words'], 'The pipe broke')
        late = self.of(7, limit=600)
        self.assertEqual((late['text'], late['cause']), ('Claude was not done after 10 minutes, and forge stopped it.', 'timeout'))
        self.assertEqual(self.of(7)['text'], 'Claude was not done after 45 minutes, and forge stopped it.')
        unknown = self.of(2, "forge: 'nosuch' is not a known alias.")
        self.assertEqual((unknown['text'], unknown['cause']), ('forge cannot use the model sonnet:high.', 'unknown_model'))
        missing = self.of(3, "forge: harness 'grok' is not installed")
        self.assertEqual((missing['text'], missing['cause'], missing['harness']), ('Grok is not installed.', 'not_installed', 'grok'))
        self.write('side.infra', 'class=auth\nharness=claude\n')
        shut = self.of(8)
        self.assertEqual((shut['text'], shut['cause'], shut['hint']), ('Claude is not signed in.', 'auth', 'log in to claude again'))

    def test_what_is_not_known_is_left_out(self):
        self.assertEqual(self.of(4), dict(code=4, text='The model stopped with an error.'))


class PlanningTests(FailureCase):
    def of(self, code, log=ASKED):
        return forge_failure.of_planning(self.dir, code, log)

    def test_an_answer_that_is_no_plan(self):
        self.write('planner.resolved', RESOLVED)
        self.write('planner.refused', 'no forge-plan block in the reply\nreply: /x\n')
        self.write('planner.last', 'The goal is not clear to me.\n')
        self.assertEqual({k: self.of(4)[k] for k in ('text', 'cause', 'said')},
                         dict(text='Claude answered without a plan.', cause='no_plan', said='The goal is not clear to me.'))
        self.write('planner.refused', 'tasks must be a list of 1 to 20 objects (0)\nreply: /x\n')
        self.write('planner.last', 'It is done already.\n\n```forge-plan\n{"tasks": []}\n```\n')
        self.assertEqual({k: self.of(4)[k] for k in ('text', 'cause', 'said')},
                         dict(text='Claude wrote a plan with no tasks in it.', cause='no_plan', said='It is done already.'))
        self.write('planner.refused', 'task 2: prompt is empty\nreply: /x\n')
        wrong = self.of(4)
        self.assertEqual((wrong['text'], wrong['cause'], wrong['words']), ('forge could not use the plan Claude wrote.', 'refused', 'Task 2: prompt is empty'))
        self.assertNotIn('said', wrong)

    def test_a_plan_sent_back_twice_says_what_it_still_misses(self):
        self.write('planner.resolved', RESOLVED)
        self.write('plan.sendback.md', '- cart: no test named\n')
        got = self.of(4, ASKED + 'forge: auto: the plan gates sent items back a second time; stopping. See /x\n')
        self.assertEqual((got['cause'], got['said']), ('sent_back', '- cart: no test named'))

    def test_tasks_with_no_model(self):
        self.write('planner.resolved', RESOLVED)
        note = 'forge: %d task(s) are UNASSIGNED: their difficulty tier has no --dwarf-<tier>\n'
        self.assertEqual(self.of(2, ASKED + note % 1)['text'], 'No model is set for one of the tasks Claude planned.')
        self.assertEqual(self.of(2, ASKED + note % 3)['text'], 'No model is set for 3 of the tasks Claude planned.')

    def test_a_planner_that_ran_out_of_time(self):
        self.write('planner.resolved', RESOLVED)
        self.write('planner.timedout')
        got = self.of(4)
        self.assertEqual((got['text'], got['cause'], got['code']), ('Claude was not done after 45 minutes, and forge stopped it.', 'timeout', 4))

    def test_before_any_model_was_called(self):
        missing = self.of(3, CHECKING + "forge: harness 'codex' is not installed\n")
        self.assertEqual((missing['text'], missing['cause']), ('Codex is not installed.', 'not_installed'))
        self.assertEqual(self.of(2, 'forge: auto needs --planner SPEC, or a profile with routing.planner\n')['cause'], 'no_planner')
        odd = self.of(2, 'forge: --decompose-level must be low, medium or high\n')
        self.assertEqual((odd['text'], odd['words']), ('forge could not start the planning.', '--decompose-level must be low, medium or high'))


class SplitTests(FailureCase):
    """A planner that was asked to split one task of a run (`forge run split`)."""

    def setUp(self):
        super().setUp()
        (self.dir / 'split').mkdir()

    def of(self, code, log=''):
        return forge_failure.of_split(self.dir / 'split', code, log, 'sonnet:high')

    def told(self, answer, refused):
        self.write('split/planner.resolved', RESOLVED)
        self.write('split/planner.last', answer)
        self.write('split.refused', f'{refused}\nreply: /x\n')
        got = self.of(4)
        return {key: got.get(key) for key in ('text', 'cause', 'said', 'words') if key in got}

    def test_an_answer_forge_cannot_use(self):
        self.assertEqual(self.told('I would leave it.\n', 'the reply is not valid JSON: line 1 column 1 (char 0)'),
                         dict(text='Claude answered without parts.', cause='no_plan', said='I would leave it.'))
        wrong = "task cart: subtask b: file 'x.py' is outside its parent's files (cart.py)"
        for answer in ('Here.\n\n```forge-plan\n{"tasks": []}\n```\n', '{"tasks": []}'):
            self.assertEqual(self.told(answer, wrong), dict(text='forge could not use the parts Claude wrote.', cause='refused', words='T' + wrong[1:]))

    def test_a_planner_that_did_not_answer(self):
        self.write('split/planner.resolved', RESOLVED)
        self.write('split/planner.log', 'Error: the pipe broke\n')
        failed = 'forge: split: the planner failed (exit %d); see /x\n'
        got = self.of(4, failed % 4)
        self.assertEqual((got['text'], got['words'], got['code']), ('Claude stopped with an error.', 'The pipe broke', 4))
        self.assertEqual(self.of(4, failed % 7)['cause'], 'timeout')
        self.write('split/planner.infra', 'class=auth\nharness=claude\n')
        self.assertEqual({key: self.of(8)[key] for key in ('text', 'cause', 'code')}, dict(text='Claude is not signed in.', cause='auth', code=8))

    def test_a_planner_that_was_never_asked(self):
        self.write('split/planner.out', "forge: harness 'grok' is not installed\n")
        got = self.of(4, 'forge: split: the planner failed (exit 3); see /x\n')
        self.assertEqual((got['text'], got['cause']), ('Grok is not installed.', 'not_installed'))
        got = self.of(4, 'forge: the planner (sol) is asked about cart already\n')
        self.assertEqual((got['text'], got['words']), ('forge could not ask the planner.', 'The planner (sol) is asked about cart already'))


if __name__ == '__main__':
    unittest.main()
