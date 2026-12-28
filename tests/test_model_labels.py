"""forge_models.py: the model id each spec runs, shown wherever a person picks or confirms one."""
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

import forge_models  # noqa: E402

ROWS = [['sol', 'codex', 'gpt-6.2-sol', '<=ultra'],
        ['sol', 'opencode', 'github-copilot/gpt-6.2-sol', '-'],
        ['opus', 'claude', 'opus', '<=max'],
        ['sonnet', 'claude', 'sonnet', '<=max'],
        ['terra', 'codex', 'gpt-6-terra', '<=ultra'],
        ['opus-4.6', 'antigravity', 'claude-opus-4-6-thinking', 'none']]


class ModelLabelTests(unittest.TestCase):
    def test_a_spec_resolves_the_way_dispatch_does(self):
        self.assertEqual(forge_models.resolve('sol', ROWS)['model'], 'gpt-6.2-sol')
        self.assertEqual(forge_models.resolve('sol:high:opencode', ROWS)['model'], 'github-copilot/gpt-6.2-sol')
        self.assertEqual(forge_models.resolve('sol:high', ROWS)['effort'], 'high')
        self.assertFalse(forge_models.resolve('x-1::opencode', ROWS)['known'])
        for spec in ('', 'script', 'UNASSIGNED', 'sol,opus', 'unknown'):
            self.assertIsNone(forge_models.resolve(spec, ROWS), spec)

    def test_the_label_names_the_model_and_says_when_the_cli_picks_the_version(self):
        self.assertEqual(forge_models.describe('sol:xhigh', ROWS), 'gpt-6.2-sol on codex')
        self.assertEqual(forge_models.describe('opus', ROWS), "opus on claude (the CLI's current Opus)")
        self.assertEqual(forge_models.describe('x-1::opencode', ROWS), 'x-1 on opencode (literal id, not in the registry)')
        self.assertEqual(forge_models.describe('nope', ROWS), 'unresolved')

    def test_the_legend_lists_each_distinct_spec_of_a_plan_once_pools_included(self):
        with tempfile.TemporaryDirectory() as d:
            tasks = Path(d) / 'tasks.tsv'
            tasks.write_text('# id deps difficulty files dwarf qa title\n'
                             'a\t-\tlow\tx\tsol:high\topus\tA\n'
                             'b\t-\thigh\ty\tsol:high,opus-4.6::antigravity\topus\tB\n'
                             'c\t-\tlow\tz\tscript\topus\tC\n')
            self.assertEqual(forge_models.plan_specs(tasks), ['sol:high', 'opus', 'opus-4.6::antigravity'])
            lines = forge_models.legend(forge_models.plan_specs(tasks), ROWS)
            self.assertEqual(lines[0], '  sol:high               gpt-6.2-sol on codex')
            self.assertEqual(len(lines), 3)

    def test_the_cli_reads_the_real_registry(self):
        env = dict(os.environ)
        env.pop('FORGE_REGISTRY', None)
        out = subprocess.run([sys.executable, str(ROOT / 'scripts/forge_models.py'), 'describe', 'astra'],
                             env=env, text=True, stdout=subprocess.PIPE, check=True).stdout
        self.assertEqual(out, 'astra = gpt-6.2-astra on codex\n')

    def test_the_reviewer_of_a_pool_is_not_the_model_that_writes_where_another_is_there(self):
        for implementer, pool, turn, reviewer in (
                ('sonnet:low', 'terra:medium,sonnet:low', 0, 'terra:medium'),        # its turn, and it runs another model
                ('sonnet:low', 'terra:medium,sonnet:low', 1, 'terra:medium'),        # round the pool
                ('terra:medium', 'terra:medium,sonnet:low', 2, 'sonnet:low'),
                ('sonnet:xhigh', 'sonnet:low,terra:medium', 0, 'terra:medium'),      # another effort is the same model
                ('sol', 'gpt-6.2-sol::codex,sol:high:opencode,opus', 0, 'opus'),     # so is another harness, or the literal id
                ('sonnet:low', 'sonnet:low,opus,terra', 0, 'opus'),                  # the pool's order
                ('sonnet:low', 'sonnet:low,sonnet:high', 0, 'sonnet:high'),          # one model: another effort
                ('sonnet', 'sonnet:medium,sonnet', 0, 'sonnet'),                     # a dwarf's medium, a reviewer's high
                ('sonnet:low', 'sonnet:low', 3, 'sonnet:low'),                       # nobody else is there
                ('sonnet:low', 'sonnet:low,sonnet:low', 1, 'sonnet:low'),
                ('script', 'sonnet:low,opus', 1, 'opus'), ('UNASSIGNED', 'sonnet:low,opus', 2, 'sonnet:low'),
                (None, 'sonnet:low,opus', 0, 'sonnet:low')):
            with self.subTest(implementer=implementer, pool=pool, turn=turn):
                self.assertEqual(forge_models.reviewer_for(pool.split(','), turn, implementer, ROWS), reviewer)
        env = {k: v for k, v in os.environ.items() if k != 'FORGE_REGISTRY'}
        for args, code, said in ((('sonnet:low,terra:medium', '0', 'sonnet:low'), 0, 'terra:medium\n'),
                                 (('sonnet:low', 'x', 'sol'), 2, ''), (('', '0', 'sol'), 2, ''), (('opus', '0'), 2, '')):
            done = subprocess.run([sys.executable, str(ROOT / 'scripts/forge_models.py'), 'reviewer', *args],
                                  env=env, text=True, capture_output=True)
            self.assertEqual((done.returncode, done.stdout), (code, said), args)


if __name__ == '__main__':
    unittest.main()
