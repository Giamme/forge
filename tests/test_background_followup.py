"""A role's reply survives a later turn that answered a background task (#270).

The planner of an ArtifactsBench run started a slow `find` in the background, returned its plan, and
took one more turn when the find finished ("it doesn't change the plan I already returned"). That turn's
result was the last one, so planner.last held no forge-plan block and the plan was refused. The reply is
now the latest result that carries what the role returns: a forge-plan block for the planner, a
FORGE_VERDICT line for a reviewer. Other roles, and replies that carry it, are kept as they were.
"""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('forge_runtime', ROOT / 'scripts' / 'forge-runtime.py')
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)

PLAN = 'Here is the plan.\n\n```forge-plan\n{"tasks": []}\n```\n'
FOLLOWUP = "The background find finished. It doesn't change the plan I already returned."


def stream(*results):
    events = [{'type': 'system', 'subtype': 'init', 'session_id': 's1'}]
    for i, body in enumerate(results):
        if i:   # the background task's completion wakes the session for another turn
            events += [{'type': 'system', 'subtype': 'task_notification'}, {'type': 'system', 'subtype': 'init', 'session_id': 's1'}]
        events.append({'type': 'result', 'result': body, 'usage': {}})
    return ''.join(json.dumps(e) + '\n' for e in events)


class RoleReplyTests(unittest.TestCase):
    def test_the_planners_plan_is_kept_when_a_later_turn_has_none(self):
        reply, note = runtime.role_reply(stream(PLAN, FOLLOWUP), 'claude', 'planner', FOLLOWUP)
        self.assertEqual(reply, PLAN)
        self.assertIn('no forge-plan block', note)

    def test_a_later_turn_with_its_own_plan_wins(self):
        revised = PLAN.replace('[]', '[1]')
        self.assertEqual(runtime.role_reply(stream(PLAN, revised), 'claude', 'planner', revised), (revised, None))

    def test_a_reviewers_verdict_is_kept_the_same_way(self):
        verdict = 'Findings: none.\nFORGE_VERDICT: PASS\n'
        reply, note = runtime.role_reply(stream(verdict, 'The background test run finished green.'), 'openclaude', 'qa',
                                         'The background test run finished green.')
        self.assertEqual(reply, verdict)
        self.assertIn('FORGE_VERDICT', note)

    def test_other_roles_and_harnesses_keep_the_last_result(self):
        log = stream(PLAN, FOLLOWUP)
        self.assertEqual(runtime.role_reply(log, 'claude', 'dwarf', FOLLOWUP), (FOLLOWUP, None))
        self.assertEqual(runtime.role_reply(log, 'codex', 'planner', FOLLOWUP), (FOLLOWUP, None))

    def test_no_earlier_reply_with_a_plan_keeps_the_last_one(self):
        self.assertEqual(runtime.role_reply(stream('thinking...', FOLLOWUP), 'claude', 'planner', FOLLOWUP), (FOLLOWUP, None))


class FinishTests(unittest.TestCase):
    def test_finish_writes_the_plan_to_planner_last(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'planner.log').write_text(stream(PLAN, FOLLOWUP))
            attempt = runtime.begin(str(root), 'planner')
            runtime.finish(str(attempt), str(root), 'planner', 'claude', '0')
            self.assertEqual((root / 'planner.last').read_text(), PLAN + '\n')


if __name__ == '__main__':
    unittest.main()
