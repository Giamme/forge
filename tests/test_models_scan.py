"""forge models: the models this machine can run, from the registry and the harnesses on PATH.

The harnesses are empty files on a PATH of the test's own: nothing is started and no model is called.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts' / 'forge-models.py'
spec = importlib.util.spec_from_file_location('forge_models_scan', SCRIPT)
scan = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scan)
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_proc  # noqa: E402

# Git Bash on Windows (a plain `bash` there can be WSL's), bash elsewhere.
BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'


class ModelsScan(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='forge-models-'))
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.env = {'PATH': str(self.bin), 'HOME': str(self.root), 'XDG_CONFIG_HOME': str(self.root / 'config')}

    def tearDown(self):
        subprocess.run(['rm', '-rf', str(self.root)], check=False)

    def harness(self, *names):
        for name in names:
            path = self.bin / name
            path.write_text('#!/bin/sh\nexit 0\n')
            path.chmod(0o755)
            if os.name == 'nt':
                (self.bin / (name + '.exe')).write_bytes(b'')

    def test_efforts_match_dispatch_for_every_registry_row(self):
        ladder = scan.ladders()
        self.assertEqual(ladder['codex'][0], 'low')
        self.assertEqual(ladder['opencode'], [])
        seen = set()
        for cells in scan.forge_models.registry_rows():
            alias, harness = cells[0], cells[1]
            if (alias, harness) in seen:
                continue
            seen.add((alias, harness))
            done = subprocess.run([BASH, str(ROOT / 'scripts' / 'forge-dispatch.sh'), 'efforts', '--spec', '%s:low:%s' % (alias, harness)],
                                  capture_output=True, text=True, timeout=60)
            self.assertEqual(done.returncode, 0, '%s on %s: %s %s' % (alias, harness, done.stderr, done.stdout))
            cell = cells[3].strip() if len(cells) > 3 else '-'
            self.assertEqual(scan.efforts(cell, ladder.get(harness, [])), done.stdout.split(), '%s on %s' % (alias, harness))

    def test_a_model_runs_on_the_first_harness_here(self):
        self.harness('codex', 'opencode')
        result = scan.scan(self.env)
        models = {m['alias']: m for m in result['models']}
        self.assertTrue(result['harnesses']['codex']['path'].startswith(str(self.bin / 'codex')))
        self.assertIsNone(result['harnesses']['claude']['path'])
        sol = models['sol']
        self.assertEqual((sol['usable'], sol['harness'], sol['spec']), (True, 'codex', 'sol'))
        self.assertIn('xhigh', sol['efforts'])
        # opus's first harness (claude) is not here: its spec names opencode, which has no effort dial
        opus = models['opus']
        self.assertEqual((opus['harness'], opus['spec'], opus['efforts']), ('opencode', 'opus:medium:opencode', []))
        self.assertEqual([r['here'] for r in opus['runs_on']], [False, False, True])
        # only antigravity serves gpt-oss
        self.assertEqual((models['gpt-oss']['usable'], models['gpt-oss']['spec']), (False, None))
        self.assertTrue(models['sol-6.1']['older'])
        self.assertFalse(sol['older'])

    def test_opencode_config_models_are_literal_ids_on_opencode(self):
        self.harness('opencode')
        folder = self.root / 'config' / 'opencode'
        folder.mkdir(parents=True)
        (folder / 'opencode.jsonc').write_text('{\n  // local models\n  "provider": {\n    "ollama": {"options": {"baseURL": "http://localhost:11434/v1"},\n'
                                               '      "models": {"llama4": {"name": "Llama 4"}, "qwen3:8b": {},},\n    },\n  },\n}\n')
        result = scan.scan(self.env)
        self.assertEqual(result['problems'], [])
        self.assertEqual([(m['id'], m['spec'], m['name']) for m in result['opencode']],
                         [('ollama/llama4', 'ollama/llama4:medium:opencode', 'Llama 4'), ('ollama/qwen3:8b', None, None)])

    def test_an_unreadable_opencode_config_is_a_problem_not_a_failure(self):
        folder = self.root / 'config' / 'opencode'
        folder.mkdir(parents=True)
        (folder / 'opencode.json').write_text('{"provider": ')
        result = scan.scan(self.env)
        self.assertEqual(result['opencode'], [])
        self.assertIn('could not be read', result['problems'][0])

    def test_the_command_line(self):
        self.harness('claude')
        env = {**os.environ, **self.env, 'PATH': str(self.bin) + os.pathsep + os.path.dirname(sys.executable)}
        text = subprocess.run([sys.executable, str(SCRIPT)], env=env, capture_output=True, text=True, timeout=60)
        self.assertEqual(text.returncode, 0, text.stderr)
        self.assertIn('harnesses here: claude', text.stdout)
        self.assertIn('opus', text.stdout)
        self.assertNotIn('gpt-oss', text.stdout)
        every = subprocess.run([sys.executable, str(SCRIPT), '--all'], env=env, capture_output=True, text=True, timeout=60)
        self.assertIn('gpt-oss', every.stdout)
        data = json.loads(subprocess.run([sys.executable, str(SCRIPT), '--json'], env=env, capture_output=True, text=True, timeout=60).stdout)
        self.assertEqual(data['version'], 1)
        self.assertEqual(subprocess.run([sys.executable, str(SCRIPT), '--bogus'], env=env, capture_output=True, text=True).returncode, 2)


if __name__ == '__main__':
    unittest.main()
