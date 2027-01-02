"""forge models: the models this machine can run, from the registry and the harnesses on PATH.

The harnesses are empty files, or small Python fakes that print a model list, on a PATH of the test's
own: no real harness is started and no model is called.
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
        self.assertEqual([r['here'] for r in opus['runs_on']], [False, False, True, False, False])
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
        self.assertEqual(data['version'], 2)
        self.assertIsNone(data['scanned_at'])
        self.assertEqual(subprocess.run([sys.executable, str(SCRIPT), '--bogus'], env=env, capture_output=True, text=True).returncode, 2)


CODEX_APP_SERVER = r"""
import json, sys
if sys.argv[1:] != ['app-server']:
    sys.exit(9)
pages = {None: ([{'id': 'a', 'model': 'gpt-7-sol', 'displayName': 'GPT-7 Sol', 'isDefault': True, 'hidden': False,
                  'supportedReasoningEfforts': [{'reasoningEffort': 'low'}, {'reasoningEffort': 'high'}, {'reasoningEffort': 'odd'}]},
                 {'id': 'b', 'model': 'gpt-6.2-sol', 'hidden': False, 'supportedReasoningEfforts': []}], 'next'),
         'next': ([{'id': 'c', 'model': 'gpt-6.2-astra'}, {'id': 'd', 'model': 'secret-1', 'hidden': True}], None)}
ready = False
for line in sys.stdin:
    message = json.loads(line)
    method = message.get('method')
    if method == 'initialize':
        print(json.dumps({'id': message['id'], 'result': {'userAgent': 'fake'}}), flush=True)
    elif method == 'initialized':
        ready = True
    elif method == 'model/list':
        assert ready and message['params']['includeHidden'] is False
        print(json.dumps({'method': 'account/updated', 'params': {}}), flush=True)
        data, cursor = pages[message['params'].get('cursor')]
        print(json.dumps({'id': message['id'], 'result': {'data': data, 'nextCursor': cursor}}), flush=True)
"""

OPENCODE_MODELS = r"""
import sys
if sys.argv[1] != 'models':
    sys.exit(9)
if '--refresh' in sys.argv:
    print('Models cache refreshed')
print('github-copilot/claude-opus-5.6')
print('github-copilot/claude-opus-6')
print('github-copilot/gemini-3.1-pro-preview')
print('ollama/qwen3:8b')
"""


class AskingTheHarnesses(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='forge-models-ask-'))
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.env = {**os.environ, 'PATH': str(self.bin), 'HOME': str(self.root), 'XDG_CONFIG_HOME': str(self.root / 'config')}

    def tearDown(self):
        subprocess.run(['rm', '-rf', str(self.root)], check=False)

    def fake(self, name, body):
        script = self.bin / (name + '.py')
        script.write_text(body)
        if os.name == 'nt':
            (self.bin / (name + '.cmd')).write_text('@"%s" "%s" %%*\r\n' % (sys.executable, script))
        else:
            path = self.bin / name
            path.write_text('#!/bin/sh\nexec "%s" "%s" "$@"\n' % (sys.executable, script))
            path.chmod(0o755)

    def test_codex_lists_its_models_through_its_app_server(self):
        self.fake('codex', CODEX_APP_SERVER)
        found = scan.found_harnesses(self.env)
        listed = scan.ask(found, self.env)
        self.assertTrue(listed['codex']['ok'], listed['codex'])
        self.assertEqual([m['id'] for m in listed['codex']['models']], ['gpt-7-sol', 'gpt-6.2-sol', 'gpt-6.2-astra'])
        first = listed['codex']['models'][0]
        self.assertEqual((first['name'], first['default'], first['efforts']), ('GPT-7 Sol', True, ['low', 'high', 'odd']))

    def test_a_model_only_the_harness_knows_is_a_literal_id_and_the_newest_of_its_family(self):
        self.fake('codex', CODEX_APP_SERVER)
        found = scan.found_harnesses(self.env)
        result = scan.scan(self.env, listed=scan.ask(found, self.env))
        rows = {r['key']: r for r in result['catalog']}
        new = rows['gpt-7-sol@codex']
        self.assertEqual((new['spec'], new['alias'], new['sources'], new['efforts']),
                         ('gpt-7-sol:high:codex', None, ['codex'], ['low', 'high']))
        self.assertEqual((new['family'], new['version'], new['latest'], new['live']), ('gpt-sol', '7', True, True))
        # the registry's sol is the same family, one version back; codex listed it too
        sol = rows['gpt-6.2-sol@codex']
        self.assertEqual((sol['alias'], sol['spec'], sol['sources'], sol['listed'], sol['latest']),
                         ('sol', 'sol', ['registry', 'codex'], True, False))
        # codex was asked and did not list terra: kept, marked, and out of the latest count
        terra = rows['gpt-6.1-terra@codex']
        self.assertEqual((terra['listed'], terra['live']), (False, False))
        self.assertEqual(result['harnesses']['codex']['listed']['count'], 3)
        # a harness never asked lists nothing either way
        self.assertIsNone(rows['claude-opus-5-6@claude']['listed'])

    def test_opencode_lists_provider_models_and_can_refresh(self):
        self.fake('opencode', OPENCODE_MODELS)
        found = scan.found_harnesses(self.env)
        listed = scan.ask(found, self.env, refresh=True)
        self.assertEqual([m['id'] for m in listed['opencode']['models']],
                         ['github-copilot/claude-opus-5.6', 'github-copilot/claude-opus-6', 'github-copilot/gemini-3.1-pro-preview', 'ollama/qwen3:8b'])
        rows = {r['key']: r for r in scan.scan(self.env, listed=listed)['catalog']}
        self.assertEqual(rows['github-copilot/claude-opus-5.6@opencode']['alias'], 'opus')
        self.assertFalse(rows['github-copilot/claude-opus-5.6@opencode']['latest'])
        six = rows['github-copilot/claude-opus-6@opencode']
        self.assertEqual((six['spec'], six['family'], six['latest']), ('github-copilot/claude-opus-6:medium:opencode', 'claude-opus', True))
        self.assertIsNone(rows['ollama/qwen3:8b@opencode']['spec'])

    def test_what_a_scan_found_is_shown_when_it_cannot_be_kept(self):
        self.fake('codex', CODEX_APP_SERVER)
        config = self.root / 'config'
        config.mkdir()
        (config / 'forge').write_text('a file where the folder goes, as good as a full disk')
        env = dict(self.env, PATH=str(self.bin) + os.pathsep + os.environ['PATH'], PYTHONUTF8='1')
        done = subprocess.run([sys.executable, str(SCRIPT), '--json', '--scan', '--harness', 'codex'], env=dict(os.environ, **env),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        result = json.loads(done.stdout)
        self.assertEqual(result['harnesses']['codex']['listed']['count'], 3)
        self.assertRegex(result['problems'][-1], 'what the harnesses answered was not kept in .*: .+')

    def test_pi_names_a_model_without_its_provider_while_only_one_has_it(self):
        rows = ['provider  model  context', 'anthropic  claude-opus-5-6  1M', 'openai  gpt-6.2-sol  1M']
        self.fake('pi', 'import sys\nassert sys.argv[1:] == ["--list-models"]\nprint("\\n".join(%r))\n' % rows)
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertEqual([m['id'] for m in listed['pi']['models']], ['anthropic/claude-opus-5-6', 'openai/gpt-6.2-sol'])
        found = {r['key']: r for r in scan.scan(self.env, listed=listed)['catalog']}
        self.assertEqual((found['claude-opus-5-6@pi']['alias'], found['claude-opus-5-6@pi']['listed']), ('opus', True))
        # with two, pi stops at the bare name: each is offered under its provider's
        self.fake('pi', 'print("\\n".join(%r))\n' % (rows + ['openrouter  claude-opus-5-6  1M']))
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        found = {r['key']: r for r in scan.scan(self.env, listed=listed)['catalog']}
        self.assertFalse(found['claude-opus-5-6@pi']['listed'])
        self.assertEqual(found['openrouter/claude-opus-5-6@pi']['spec'], 'openrouter/claude-opus-5-6:medium:pi')

    def test_kimi_lists_its_models_and_none_of_its_keys(self):
        answer = {'providers': {'p': {'apiKey': 'sk-SECRET'}},
                  'models': {'kimi-code/k3': {'displayName': 'Kimi K3', 'supportEfforts': ['low', 'high', 'max']}, 'odd': 7}}
        self.fake('kimi', 'import json, sys\nassert sys.argv[1:] == ["provider", "list", "--json"]\nprint(json.dumps(%r))\n' % answer)
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertEqual([(m['id'], m['name'], m['efforts']) for m in listed['kimi']['models']],
                         [('kimi-code/k3', 'Kimi K3', ['low', 'high', 'max']), ('odd', None, [])])
        self.assertNotIn('SECRET', json.dumps(listed))
        self.fake('kimi', 'print("[]")\n')
        self.assertFalse(scan.ask(scan.found_harnesses(self.env), self.env)['kimi']['ok'])

    def test_a_harness_that_fails_is_a_problem_and_the_rest_still_answer(self):
        self.fake('codex', 'import sys\nsys.stderr.write("not signed in\\n")\nsys.exit(1)\n')
        self.fake('grok', 'print("Available models:")\nprint("  * grok-5 (default)")\nprint("  - grok-4.7")\n')
        self.fake('agy', 'print("Sign in first.")\n')
        found = scan.found_harnesses(self.env)
        listed = scan.ask(found, self.env)
        self.assertFalse(listed['codex']['ok'])
        # a list with no id forge can read is not an empty list: nothing is marked as left out
        self.assertEqual((listed['antigravity']['ok'], listed['antigravity']['error']), (False, 'it printed no model id forge could read'))
        self.assertEqual([m['id'] for m in listed['grok']['models']], ['grok-5', 'grok-4.7'])
        result = scan.scan(self.env, listed=listed)
        self.assertTrue(any(p.startswith('codex could not list its models') for p in result['problems']), result['problems'])
        rows = {r['key']: r for r in result['catalog']}
        self.assertEqual((rows['grok-4.7@grok']['alias'], rows['grok-4.7@grok']['latest']), ('grok', False))
        self.assertTrue(rows['grok-5@grok']['latest'])

    def test_a_harness_that_cannot_start_loses_nobody_elses_list(self):
        self.fake('grok', 'print("grok-5")\n')
        # made for another kind of computer: the system refuses to start it
        (self.bin / ('codex.exe' if os.name == 'nt' else 'codex')).write_bytes(b'\x7fELF' + bytes(200))
        (self.bin / ('codex.exe' if os.name == 'nt' else 'codex')).chmod(0o755)
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertFalse(listed['codex']['ok'])
        self.assertTrue(listed['codex']['error'].startswith('it could not be started: '), listed['codex'])
        self.assertEqual([m['id'] for m in listed['grok']['models']], ['grok-5'])
        if os.name != 'nt':  # what the script runs with was removed, as a version of Node is
            (self.bin / 'codex').write_text('#!/gone/bin/node\n')
            listed = scan.ask(scan.found_harnesses(self.env), self.env)
            self.assertEqual(listed['codex']['error'], 'it could not be started: /gone/bin/node, which runs it, is gone')

    def test_codex_says_why_it_stopped(self):
        self.fake('codex', 'import sys\nsys.stderr.write("starting\\n\\x1b[31mconfig.toml: line 3 is not TOML\\x1b[0m\\n")\nsys.exit(1)\n')
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertEqual(listed['codex']['error'], 'stopped before it answered: config.toml: line 3 is not TOML')

    def test_codex_answering_in_another_shape_is_a_problem_not_a_failure(self):
        server = ('import json, sys\nfor line in sys.stdin:\n    m = json.loads(line)\n'
                  '    if "id" in m:\n        print(json.dumps({"id": m["id"], "result": {} if m["method"] == "initialize" else %s}), flush=True)\n')
        for result in ('["gpt-7"]', '{"data": 7}'):
            self.fake('codex', server % result)
            listed = scan.ask(scan.found_harnesses(self.env), self.env)
            self.assertEqual((listed['codex']['ok'], listed['codex']['error']), (False, 'it answered in a way this forge cannot read'), result)
        # what it says of one model may be odd: the model stays
        self.fake('codex', server % '{"data": [{"model": "gpt-7", "displayName": {"en": "GPT 7"}, "supportedReasoningEfforts": 3}, 7]}')
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertEqual(listed['codex']['models'], [{'id': 'gpt-7', 'name': None, 'default': False, 'efforts': []}])

    def test_the_harnesses_are_asked_side_by_side(self):
        # each waits for all the others to have started: one after another, none would answer
        wait = ('import os, pathlib, sys, time\nhere = pathlib.Path(%r)\n(here / ("started-%%d" %% os.getpid())).touch()\nend = time.time() + 20\n'
                'while len(list(here.glob("started-*"))) < 3:\n    if time.time() > end: sys.exit(3)\n    time.sleep(0.02)\nprint("some/model-1")\n') % str(self.root)
        for name in ('opencode', 'grok', 'agy'):
            self.fake(name, wait)
        listed = scan.ask(scan.found_harnesses(self.env), self.env)
        self.assertEqual({h: a['error'] for h, a in listed.items()}, {'opencode': None, 'grok': None, 'antigravity': None})

    def test_ids_are_read_out_of_a_list_made_for_people(self):
        cases = {
            '1. grok-6\n2) grok-6-fast\n(3) grok-5': ['grok-6', 'grok-6-fast', 'grok-5'],
            '\x1b[1mModels\x1b[0m\n\x1b[32m* grok-6\x1b[0m (default)\n  \x1b[36mgrok-6-fast\x1b[0m': ['grok-6', 'grok-6-fast'],
            '| grok-6 | the newest |\n+--------+------------+\n| `grok-5` | |': ['grok-6', 'grok-5'],
            '2026-12-23T05:00:00Z INFO refreshing\n[1/3] loading\n3.1 s\ngrok-6': ['grok-6'],
            'Sign-in required.\nOpen https://x.ai/login\nhttps://x.ai/login?code=1\nPlease run it again.': [],
            'GLM-4.6\nMiniMax-M2\n4o-mini\ngrok-latest': ['GLM-4.6', 'MiniMax-M2', '4o-mini', 'grok-latest'],
        }
        for text, want in cases.items():
            self.assertEqual(scan.ids_in(text), want, text)

    def test_scan_keeps_the_answers_for_the_next_call(self):
        self.fake('opencode', OPENCODE_MODELS)
        run = lambda *args: subprocess.run([sys.executable, str(SCRIPT), *args], env=self.env, capture_output=True, text=True, timeout=120)
        first = run('--json')
        self.assertEqual(json.loads(first.stdout)['scanned_at'], None)
        self.assertIn('not asked yet: opencode', run().stdout)
        scanned = run('--scan', '--json')
        self.assertEqual(scanned.returncode, 0, scanned.stderr)
        self.assertTrue((self.root / 'config' / 'forge' / 'models.json').is_file())
        again = json.loads(run('--json').stdout)
        self.assertIsNotNone(again['scanned_at'])
        self.assertIn('github-copilot/claude-opus-6@opencode', [r['key'] for r in again['catalog']])
        latest = run('--latest').stdout
        self.assertIn('github-copilot/claude-opus-6:medium:opencode', latest)
        self.assertNotIn('opus:medium:opencode', latest)

    def test_answers_kept_in_another_shape_are_asked_for_again(self):
        kept = scan.cache_path(self.env)
        kept.parent.mkdir(parents=True, exist_ok=True)
        for harnesses in ({'codex': 'x'}, {'codex': {'ok': True, 'models': 7}}, {'codex': {'ok': True, 'models': [7, None]}}):
            kept.write_text(json.dumps({'version': scan.CACHE_VERSION, 'harnesses': harnesses}), encoding='utf-8')
            self.assertIsNone(scan.load_cache(self.env), harnesses)


class FamiliesAndVersions(unittest.TestCase):
    def test_family_and_version_come_from_the_id(self):
        cases = {
            'claude-opus-5-5': ('claude-opus', '5.5', ''),
            'claude-opus-4-5-20251101': ('claude-opus', '4.5', '20251101'),
            'claude-3-5-sonnet-20241022': ('claude-sonnet', '3.5', '20241022'),
            'github-copilot/gemini-3.1-pro-preview': ('gemini-pro', '3.1', ''),
            'opencode-go/qwen3.8-max': ('qwen-max', '3.8', ''),
            'gpt-4o-2024-08-06': ('gpt-o', '4', '20240806'),
            'gpt-oss-120b': ('gpt-oss-120b', '', ''),
            'kimi-k3': ('kimi-k', '3', ''),
            'deepseek-v3.2': ('deepseek', '3.2', ''),
            'gpt-5.1-codex-max': ('gpt-codex-max', '5.1', ''),
        }
        for model, want in cases.items():
            self.assertEqual(scan.family_version(model), want, model)

    def test_latest_compares_versions_as_numbers(self):
        rows = [{'family': 'f', 'version': v, 'snapshot': '', 'live': True} for v in ('4.10', '4.9', '')]
        scan.mark_latest(rows)
        self.assertEqual([r['latest'] for r in rows], [True, False, True])


if __name__ == '__main__':
    unittest.main()
