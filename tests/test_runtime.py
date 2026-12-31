import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

from test_dispatch import CODEX_MCP_STDERR, CODEX_NO_ROUTE, alive

ROOT = Path(__file__).resolve().parents[1]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / (name + '.py'))
    result = importlib.util.module_from_spec(spec); spec.loader.exec_module(result)
    return result


class RuntimeTests(unittest.TestCase):
    def test_native_usage_and_final_response(self):
        runtime = module('forge-runtime')
        log = '\n'.join(json.dumps(x) for x in [
            {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'first'}},
            {'type': 'turn.completed', 'usage': {'input_tokens': 10, 'cached_input_tokens': 4, 'output_tokens': 2}},
            {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'FORGE_VERDICT: FAIL'}},
            {'type': 'turn.completed', 'usage': {'input_tokens': 7, 'cached_input_tokens': 3, 'output_tokens': 1}}])
        final, usage = runtime.extract('warning\n' + log, 'codex')
        self.assertEqual(final, 'FORGE_VERDICT: FAIL')
        self.assertEqual(usage, {'input_tokens': 17, 'cached_input_tokens': 7, 'output_tokens': 3})
        self.assertIsNone(runtime.extract('plain log', 'opencode')[1]['input_tokens'])
        use = {'input': 5, 'cacheRead': 20, 'cacheWrite': 1, 'output': 3}
        pi = [pi_said('first', usage=use), pi_said('FORGE_VERDICT: PASS', usage=use), {'type': 'agent_end'}]
        self.assertEqual(runtime.extract(jsonl(pi), 'pi'),
                         ('FORGE_VERDICT: PASS', {'input_tokens': 52, 'cached_input_tokens': 40, 'output_tokens': 6}))
        kimi = [{'role': 'assistant', 'content': 'first'}, {'role': 'tool', 'content': 'out'}, {'role': 'assistant', 'content': 'last'},
                {'role': 'meta', 'type': 'forge.usage', 'usage': {'inputOther': 5, 'inputCacheRead': 20, 'inputCacheCreation': 1, 'output': 3}}]
        self.assertEqual(runtime.extract(jsonl(kimi), 'kimi'), ('last', {'input_tokens': 26, 'cached_input_tokens': 20, 'output_tokens': 3}))
        self.assertIsNone(runtime.extract(jsonl(kimi[:3]), 'kimi')[1]['input_tokens'])
        self.assertIsNone(runtime.extract('{"type":"turn.completed","usage":[]}', 'codex')[1]['input_tokens'])

    def test_phases_are_timed_across_processes(self):
        # forge-metrics.sh runs begin and every phase as a process of its own, so their clock readings must
        # subtract across processes. On macOS, Python 3.9's time.monotonic() restarts at zero in each one.
        script, env = str(ROOT / 'scripts/forge-runtime.py'), dict(os.environ, FORGE_DATASET='off')

        def runtime(*args):
            return subprocess.run([sys.executable, script, *args], stdout=subprocess.PIPE, text=True,
                                  check=True, env=env, timeout=30).stdout.strip()
        with tempfile.TemporaryDirectory() as tmp:
            attempt = runtime('begin', tmp, 'solo')
            time.sleep(0.5)
            runtime('phase', attempt, 'snapshot')
            time.sleep(0.5)
            runtime('phase', attempt, 'complete', '0')
            elapsed = json.loads((Path(attempt) / 'metrics.json').read_text())['elapsed_s']
        self.assertGreaterEqual(elapsed['preparation'], 0.45, elapsed)
        self.assertGreaterEqual(elapsed['snapshot'], 0.45, elapsed)
        self.assertGreaterEqual(elapsed['total'], 0.9, elapsed)

    def test_registry_recipe_and_mode_invalidate_help(self):
        runtime = module('forge-runtime')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); binary = root / 'cli'; registry = root / 'registry'; recipe = root / 'recipe'
            binary.write_text('#!/bin/sh\necho help\n'); binary.chmod(0o755)
            registry.write_text('registry'); recipe.write_text('recipe')
            cache = root / 'cache'
            def check(mode='exec'):
                return runtime.capability_help(cache, registry, recipe, [str(binary), mode, '--help'])
            check(); check(); self.assertEqual(len(list(cache.iterdir())), 1)
            registry.write_text('changed'); check(); self.assertEqual(len(list(cache.iterdir())), 2)
            recipe.write_text('changed'); check(); self.assertEqual(len(list(cache.iterdir())), 3)
            check('review'); self.assertEqual(len(list(cache.iterdir())), 4)

    def test_exact_context_and_distinct_memory(self):
        prompt = module('forge-prompt')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); req = root / 'req'; first = root / 'first'; second = root / 'second'
            text = '  Preserve spacing.\r\n\r\n条件: \tß\n'
            req.write_text(text); first.write_text('## Verify\n- unique\n- shared\n')
            second.write_text('## Traps\n- shared\n- different\n')
            result = prompt.context(req, memories=[first, second])
            self.assertIn(text, result)
            for fact in ['- unique', '- shared', '- different']:
                self.assertEqual(result.count(fact), 1)

    def test_directory_overlap_normalization(self):
        scheduler = module('forge-schedule')
        for a, b in [('./src/', 'src/a.py'), ('src/a.py', 'src'), ('.', 'anything'), ('src/../lib', 'lib/x')]:
            self.assertTrue(scheduler.overlap(a, b), (a, b))
        self.assertFalse(scheduler.overlap('src', 'src2'))
        self.assertFalse(scheduler.overlap('-', 'src'))

    def test_interrupted_scheduler_preserves_and_requires_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp); plan = root / 'plan'; plan.mkdir(); repo = root / '_integration'; repo.mkdir()
            env = dict(os.environ, GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@test',
                       GIT_COMMITTER_NAME='test', GIT_COMMITTER_EMAIL='test@test')
            subprocess.run(['git', 'init', '-q', str(repo)], check=True, env=env)
            subprocess.run(['git', '-C', str(repo), 'commit', '--allow-empty', '-qm', 'base'], check=True, env=env)
            (plan / 'tasks.tsv').write_text('a\t-\tlow\tsrc\tsol\topus\tA\n')
            (plan / 'wt_root').write_text(str(root))
            script = root / 'worker.sh'
            script.write_text('echo RUNNING > "$2/tasks/$3/status"\nsleep 30\n')
            command = [sys.executable, str(ROOT / 'scripts/forge-schedule.py'), str(script), str(plan), '1']
            process = subprocess.Popen(command, env=env)
            try:
                deadline = time.monotonic() + 5
                while not (plan / 'tasks/a/status').exists() and time.monotonic() < deadline:
                    time.sleep(0.05)
                self.assertTrue((plan / 'tasks/a/status').exists())
                process.terminate(); self.assertEqual(process.wait(timeout=8), 130)
                self.assertEqual((plan / 'tasks/a/status').read_text().strip(), 'INTERRUPTED')
                self.assertEqual(subprocess.run(command, env=env, timeout=3).returncode, 5)
                self.assertEqual((plan / 'tasks/a/status').read_text().strip(), 'INTERRUPTED')
            finally:
                if process.poll() is None: process.kill(); process.wait()


# --- infrastructure classification ------------------------------------------------
# Fixtures marked (real) are lines forge's own earlier runs captured from live harnesses.
# (real) opencode run --format json, a route whose token was refused (2026-10-21), exit 1
OPENCODE_401 = {'type': 'error', 'timestamp': 1792605283944, 'sessionID': 'ses_ea066217bfferXT11J1xZ27NMf',
                'error': {'name': 'APIError', 'data': {'message': 'Unauthorized: unauthorized: token authentication failed',
                                                       'statusCode': 401, 'isRetryable': False}}}
CLAUDE_SESSION_LIMIT = {   # (real) claude -p --output-format json, exit 1
    'type': 'result', 'subtype': 'success', 'is_error': True, 'api_error_status': 429,
    'result': "You've hit your session limit · resets 1:10pm (Europe/Rome)",
    'usage': {'input_tokens': 0, 'output_tokens': 0}}
CLAUDE_NO_NETWORK = {      # (real)
    'type': 'result', 'subtype': 'success', 'is_error': True, 'api_error_status': None,
    'result': "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)"}
CODEX_AT_CAPACITY = [      # (real) codex exec --json, exit 1
    {'type': 'item.completed', 'item': {'type': 'command_execution', 'aggregated_output': 'ok', 'exit_code': 0}},
    {'type': 'error', 'message': 'Selected model is at capacity. Please try a different model.'},
    {'type': 'turn.failed', 'error': {'message': 'Selected model is at capacity. Please try a different model.'}}]
CODEX_RECONNECTS = [       # (real) notices codex emits and then recovers from
    {'type': 'turn.started'},
    {'type': 'error', 'message': 'Reconnecting... 2/5 (workspace routing discovery timed out)'},
    {'type': 'error', 'message': 'Reconnecting... 5/5 (stream disconnected before completion: invalid peer certificate: UnknownIssuer)'},
    {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'Fixed both findings.'}},
    {'type': 'error', 'message': 'Reconnecting... waiting for network (Connection failed: error sending request)'},
    {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'The browser suite passes with the fix.'}},
    {'type': 'turn.completed', 'usage': {'input_tokens': 1, 'output_tokens': 1}}]
FALLBACK_NOTICE = {'type': 'item.completed', 'item': {'id': 'item_0', 'type': 'error', 'message': 'Falling back from WebSockets to HTTPS transport. x'}}
STACK_TRACE = ('Traceback (most recent call last):\n  File "worker.py", line 401, in <module>\n    run()\n'
               'ValueError: unexpected token at position 429\n')
NODE_TRACE = ("TypeError: Cannot read properties of undefined (reading 'quota')\n    at check (/app/src/billing.ts:401:12)\n"
              '    at async main (/app/src/index.ts:429:5)\nNode.js v24.21.0\n')


def jsonl(events):
    return '\n'.join(json.dumps(event) for event in events) + '\n'


def pi_said(text='', error=None, stop='stop', usage=None):
    message = {'role': 'assistant', 'content': [{'type': 'text', 'text': text}], 'usage': usage, 'stopReason': stop}
    if error:
        message.update(stopReason='error', errorMessage=error)
    return {'type': 'message_end', 'message': message}


def kimi_error(text):
    return {'role': 'meta', 'type': 'forge.error', 'content': text}


class ClassifyTests(unittest.TestCase):
    def setUp(self):
        self.runtime = module('forge-runtime')
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.dir = Path(self.tmp.name)

    def classify(self, log, harness, rc, last=None, now=None):
        path = self.dir / 'role.log'
        path.write_text(log)
        return self.runtime.classify(str(path), harness, rc, '' if last is None else str(last), 'dwarf', now=now)

    def klass(self, *args, **kwargs):
        hit = self.classify(*args, **kwargs)
        return hit and hit[0]

    def test_positive_table(self):
        table = [
            # usage_limit: a spent window that resets
            ('claude session limit', json.dumps(CLAUDE_SESSION_LIMIT), 'claude', 1, 'usage_limit'),
            ('claude is_error with exit 0', json.dumps(CLAUDE_SESSION_LIMIT), 'claude', 0, 'usage_limit'),
            ('claude as JSON array', json.dumps([{'type': 'system'}, CLAUDE_SESSION_LIMIT]), 'claude', 1, 'usage_limit'),
            ('openclaude json', json.dumps(CLAUDE_SESSION_LIMIT), 'openclaude', 1, 'usage_limit'),
            ('codex fatal error event only', jsonl([{'type': 'error', 'message': "You've hit your usage limit."}]), 'codex', 1, 'usage_limit'),
            ('raw usage limit with a reset epoch', 'Claude AI usage limit reached|1760000000\n', 'antigravity', 1, 'usage_limit'),
            ('raw usage limit with a wait', "You've hit your usage limit. Try again in 2 hours.\n", 'opencode', 1, 'usage_limit'),
            # budget: money that is gone
            ('claude low credit', json.dumps({'type': 'result', 'is_error': True, 'result': 'Credit balance is too low'}), 'claude', 1, 'budget'),
            ('opencode balance', 'Insufficient balance.\n', 'opencode', 1, 'budget'),
            ('raw quota exceeded', 'Error: quota exceeded for this project\n', 'opencode', 1, 'budget'),
            ('raw quota exceeded, with billing', 'Quota exceeded. Check your plan and billing details.\n', 'opencode', 1, 'budget'),
            ('raw insufficient_quota', 'Error: insufficient_quota\n', 'opencode', 1, 'budget'),
            ('raw credit balance is too low', 'Error: credit balance is too low\n', 'opencode', 1, 'budget'),
            ('raw billing', 'Check your plan and billing details\n', 'opencode', 1, 'budget'),
            ('raw HTTP 402', 'HTTP 402\n', 'opencode', 1, 'budget'),
            # capacity: a model at capacity for everyone
            ('claude overloaded', json.dumps({'type': 'result', 'is_error': True, 'result': 'Overloaded'}), 'claude', 1, 'capacity'),
            ('codex turn.failed', jsonl(CODEX_AT_CAPACITY), 'codex', 1, 'capacity'),
            ('codex exit 0 but turn failed', jsonl(CODEX_AT_CAPACITY), 'codex', 0, 'capacity'),
            ('codex stderr 529', jsonl([{'type': 'turn.started'}]) + 'ERROR: unexpected status 529\n', 'codex', 1, 'capacity'),
            # rate_limit: an account sending too fast
            ('claude 429 text', json.dumps({'type': 'result', 'is_error': True, 'result': 'Request failed: 429 Too Many Requests'}), 'claude', 1, 'rate_limit'),
            ('raw 429 Too Many Requests', '429 Too Many Requests\n', 'opencode', 1, 'rate_limit'),
            ('antigravity rate limit', 'Error 429: Too Many Requests\n', 'antigravity', 1, 'rate_limit'),
            ('antigravity rate limit prose', 'rate limit exceeded, slow down\n', 'antigravity', 2, 'rate_limit'),
            ('nonstandard nonzero rc', 'too many requests\n', 'opencode', 137, 'rate_limit'),
            # provider_down: one provider failing
            ('raw 502 Bad Gateway', '502 Bad Gateway\n', 'opencode', 1, 'provider_down'),
            ('raw 503 Service Unavailable', 'Error: 503 Service Unavailable\n', 'opencode', 1, 'provider_down'),
            ('raw HTTP 502', 'HTTP 502\n', 'opencode', 1, 'provider_down'),
            # auth
            ('claude status only', json.dumps({'type': 'result', 'is_error': True, 'api_error_status': 401, 'result': 'x'}), 'claude', 1, 'auth'),
            ('claude invalid key', json.dumps({'type': 'result', 'is_error': True, 'result': 'Invalid API key · Please run /login'}), 'claude', 1, 'auth'),
            ('openclaude raw text', 'Error: 401 Unauthorized\n', 'openclaude', 1, 'auth'),
            ('claude died before its result', 'Invalid API key · Please run /login\n', 'claude', 1, 'auth'),
            ('codex stderr 401', jsonl([{'type': 'turn.started'}]) + 'ERROR: unexpected status 401 Unauthorized\n', 'codex', 1, 'auth'),
            ('opencode error event', jsonl([OPENCODE_401]), 'opencode', 1, 'auth'),
            ('opencode error event, exit 0, no answer', jsonl([{'type': 'step_start'}, OPENCODE_401]), 'opencode', 0, 'auth'),
            ('opencode auth', 'Unauthorized: unauthorized: AuthenticateToken authentication failed\n', 'opencode', 1, 'auth'),
            ('raw 401, rc 1', 'HTTP 401\n', 'opencode', 1, 'auth'),
            ('raw login required', 'Not logged in · Please run /login\n', 'opencode', 1, 'auth'),
            ('raw token expired', 'OAuth token has expired\n', 'opencode', 1, 'auth'),
            ('pi 401', jsonl([pi_said(error='401: Invalid Authentication')]), 'pi', 1, 'auth'),
            ('pi 429', jsonl([pi_said(error='429: slow down')]), 'pi', 1, 'rate_limit'),
            ('pi no money', jsonl([pi_said(error='402: Insufficient balance')]), 'pi', 1, 'budget'),
            ('pi no network', jsonl([pi_said(error='Connection error.')]), 'pi', 1, 'network'),
            ('pi said nothing', jsonl([pi_said('')]), 'pi', 0, 'empty'),
            ('kimi 401', jsonl([kimi_error('error: provider.auth_error: 401 Invalid Authentication')]), 'kimi', 1, 'auth'),
            ('kimi 503', jsonl([kimi_error('error: provider.api_error: 503 try later')]), 'kimi', 1, 'provider_down'),
            ('kimi no network', jsonl([kimi_error('error: provider.connection_error: Connection error.')]), 'kimi', 1, 'network'),
            ('kimi said nothing', jsonl([{'role': 'meta', 'type': 'system.version'}]), 'kimi', 0, 'empty'),
            # network: local connectivity
            ('claude no network', json.dumps(CLAUDE_NO_NETWORK), 'claude', 1, 'network'),
            ('claude JSONL with stderr noise', 'warning: x\n' + json.dumps(CLAUDE_NO_NETWORK) + '\n', 'claude', 1, 'network'),
            ('codex no route: its own wording, with stderr noise', CODEX_NO_ROUTE, 'codex', 1, 'network'),
            ('codex no route, exit 0', CODEX_NO_ROUTE, 'codex', 0, 'network'),
            ('codex stopped on request timed out', jsonl([{'type': 'turn.failed', 'error': {'message': 'request timed out'}}]), 'codex', 1, 'network'),
            ('codex reconnects spent, then its fallback notice, any message', jsonl([{'type': 'error', 'message': 'Reconnecting... 5/5 (stream closed)'}, FALLBACK_NOTICE, {'type': 'turn.failed', 'error': {'message': 'unexpected server response'}}]), 'codex', 1, 'network'),
            ('codex died before its first event', 'ERROR: error sending request for url (https://chatgpt.com/backend-api/codex/responses)\n', 'codex', 1, 'network'),
            ('codex reconnects spent, any message', jsonl([{'type': 'error', 'message': 'Reconnecting... 5/5 (stream closed)'}, {'type': 'turn.failed', 'error': {'message': 'unexpected server response'}}]), 'codex', 1, 'network'),
            ('codex error after the last message', jsonl([CODEX_RECONNECTS[3], {'type': 'error', 'message': 'ECONNRESET'}]), 'codex', 1, 'network'),
            ('raw getaddrinfo', 'Error: getaddrinfo ENOTFOUND api.example.com\n', 'opencode', 1, 'network'),
            ('getaddrinfo ENOTFOUND alone', 'getaddrinfo ENOTFOUND\n', 'opencode', 1, 'network'),
            ('raw connection refused', 'dial tcp 127.0.0.1:443: connect: connection refused\n', 'opencode', 1, 'network'),
        ]
        for name, log, harness, rc, expected in table:
            with self.subTest(name):
                self.assertEqual(self.klass(log, harness, rc), expected)

    def test_an_error_that_pi_or_kimi_got_over_is_none(self):
        self.assertIsNone(self.klass(jsonl([pi_said(error='429: slow down'), pi_said('Done.')]), 'pi', 0))
        # what a command printed is no error of the provider's
        said = {'role': 'tool', 'tool_call_id': 'c', 'content': 'HTTP 401 Unauthorized'}
        self.assertIsNone(self.klass(jsonl([said, kimi_error('error: something of its own')]), 'kimi', 1))
        # cut off at the output limit: the attempt's own, not the provider's
        self.assertIsNone(self.klass(jsonl([pi_said('', stop='length')]), 'pi', 0))

    def test_order_is_auth_usage_limit_budget_capacity_rate_limit_provider_down_network(self):
        # Each text holds phrases of the classes below the one it should give.
        table = [
            ('auth over usage_limit', '401 Unauthorized; usage limit reached', 'auth'),
            ('auth over budget', 'Invalid API key · quota exceeded', 'auth'),
            ('usage_limit over budget', 'usage limit reached; insufficient credits', 'usage_limit'),
            ('usage_limit with credits to buy', "You've hit your usage limit. Purchase more credits to continue.", 'usage_limit'),
            ('budget over capacity', 'insufficient credits; at capacity', 'budget'),
            ('capacity over rate_limit', 'too many requests; at capacity', 'capacity'),
            ('rate_limit over provider_down', 'bad gateway; too many requests', 'rate_limit'),
            ('provider_down over network', 'getaddrinfo ENOTFOUND; bad gateway', 'provider_down'),
        ]
        for name, text, expected in table:
            with self.subTest(name):
                self.assertEqual(self.klass(text + '\n', 'opencode', 1), expected)

    def test_http_status_classes_when_the_text_names_no_phrase(self):
        table = {401: 'auth', 403: 'auth', 402: 'budget', 429: 'rate_limit', 529: 'capacity',
                 502: 'provider_down', 503: 'provider_down', 504: 'provider_down'}
        self.assertEqual(self.runtime.STATUS_CLASS, table)
        for code, expected in table.items():
            with self.subTest(status=code):
                log = json.dumps({'type': 'result', 'is_error': True, 'api_error_status': code, 'result': 'request failed'})
                self.assertEqual(self.klass(log, 'claude', 1), expected)

    def test_http_status_in_the_text_gives_the_same_class(self):
        # The code as a provider prints it: a raw line, and codex's stderr line after its stream.
        for code, expected in self.runtime.STATUS_CLASS.items():
            for line in ('HTTP %d' % code, 'ERROR: unexpected status %d' % code):
                with self.subTest(line=line):
                    self.assertEqual(self.klass(jsonl([{'type': 'turn.started'}]) + line + '\n', 'codex', 1), expected)

    def test_empty_answers_at_exit_zero(self):
        empty = self.klass
        self.assertEqual(empty(json.dumps({'type': 'result', 'is_error': False, 'result': '  \n'}), 'claude', 0), 'empty')
        self.assertEqual(empty('', 'opencode', 0), 'empty')
        self.assertEqual(empty(jsonl([{'type': 'step_start'}, {'type': 'step_finish', 'part': {}}]), 'opencode', 0), 'empty')
        self.assertEqual(empty('\n  \n', 'antigravity', 0), 'empty')
        # codex: its -o file is the message; an empty or missing file with no agent_message is empty.
        log = jsonl([{'type': 'turn.completed', 'usage': {}}])
        last = self.dir / 'last'
        self.assertEqual(empty(log, 'codex', 0, last=last), 'empty')           # missing
        last.write_text(' \n')
        self.assertEqual(empty(log, 'codex', 0, last=last), 'empty')           # blank
        last.write_text('FORGE_VERDICT: PASS')
        self.assertIsNone(empty(log, 'codex', 0, last=last))                   # a real message
        last.write_text('')
        agent = jsonl([{'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'done'}}])
        self.assertIsNone(empty(agent, 'codex', 0, last=last))                 # the log has it instead
        # An empty answer is not an infrastructure failure when the harness itself failed.
        self.assertIsNone(empty('', 'opencode', 1))

    def test_negatives(self):
        quoting = 'I fixed the rate limit handling: HTTP 429 is retried, the quota check is unchanged, and Unauthorized users get a 401.\n'
        table = [
            ('codex reconnect notices then a message', jsonl(CODEX_RECONNECTS), 'codex', 0),
            ('codex reconnect notices, message, then an unrelated crash', jsonl(CODEX_RECONNECTS[:-1]), 'codex', 1),
            ('codex notices recovered by a completed turn', jsonl(CODEX_RECONNECTS[:3] + [CODEX_RECONNECTS[-1]]), 'codex', 1),
            ('codex refused, the network words only on stderr', CODEX_MCP_STDERR + jsonl([{'type': 'turn.failed', 'error': {'message': 'The prompt was refused'}}]), 'codex', 1),
            ('codex refused after an early reconnect notice', jsonl([CODEX_RECONNECTS[1], {'type': 'turn.failed', 'error': {'message': 'The prompt was refused'}}]), 'codex', 1),
            ('codex recovered from its own network wording', jsonl([{'type': 'error', 'message': 'workspace routing discovery timed out'}] + CODEX_RECONNECTS[3:]), 'codex', 1),
            ('codex notices, an error item, and a real recovery', jsonl([CODEX_RECONNECTS[2], FALLBACK_NOTICE] + CODEX_RECONNECTS[3:]), 'codex', 1),
            ('another harness quoting a timed out request', 'test_fetch FAILED: request timed out\n', 'opencode', 1),
            ('codex ordinary nonzero', jsonl([{'type': 'turn.started'}, {'type': 'turn.completed'}]), 'codex', 1),
            ('claude result quoting limits', json.dumps({'type': 'result', 'is_error': False, 'result': quoting}), 'claude', 0),
            ('claude result quoting limits, odd rc', json.dumps({'type': 'result', 'is_error': False, 'result': quoting}), 'claude', 1),
            ('claude is_error without a strong phrase', json.dumps({'type': 'result', 'is_error': True, 'subtype': 'error_max_turns', 'result': 'Reached max turns (50)'}), 'claude', 1),
            ('opencode prose at exit 0', quoting + 'Insufficient balance is shown when the account is empty.\n', 'opencode', 0),
            ('opencode error, then an answer', jsonl([OPENCODE_401, {'type': 'text', 'part': {'text': 'Done: the change is in.'}}]), 'opencode', 0),
            ('antigravity prose at exit 0', 'Unauthorized access is rejected; ECONNRESET is retried.\n', 'antigravity', 0),
            ('python stack trace', STACK_TRACE, 'opencode', 1),
            ('node stack trace mentioning quota and line 401', NODE_TRACE, 'opencode', 1),
            ('stack trace in a claude log', STACK_TRACE, 'claude', 1),
            ('context limit is not the account limit', 'Error: reached the context limit for this model\n', 'opencode', 1),
            ('bare numbers', 'processed 401 files in 429 ms\n', 'opencode', 1),
            ('bare provider and capacity codes', 'processed 503 files, 529 lines, 402 ms\n', 'opencode', 1),
            ('empty log, plain failure', '', 'codex', 1),
        ]
        for name, log, harness, rc in table:
            with self.subTest(name):
                self.assertIsNone(self.classify(log, harness, rc))
        # Missing log file entirely.
        self.assertIsNone(self.runtime.classify(str(self.dir / 'nothing'), 'opencode', 1, '', 'dwarf'))

    def test_codex_nonfatal_error_does_not_count_even_when_rc_is_nonzero(self):
        # (real) a run killed by the watchdog later: errors early, plenty of work after them.
        log = jsonl(CODEX_RECONNECTS[:3] + [{'type': 'item.completed', 'item': {'type': 'command_execution', 'exit_code': None, 'status': 'in_progress'}}])
        self.assertIsNone(self.classify(log, 'codex', 7))

    def test_raw_logs_are_judged_by_their_tail_only(self):
        early = 'Error: rate limit exceeded\n' + 'progress line\n' * 400
        self.assertIsNone(self.classify(early, 'opencode', 1))
        self.assertEqual(self.klass('progress line\n' * 400 + 'Error: rate limit exceeded\n', 'opencode', 1), 'rate_limit')

    def test_detail_is_one_short_line(self):
        hit = self.classify(json.dumps({'type': 'result', 'is_error': True, 'result': 'Unauthorized\n' + 'x' * 600}), 'claude', 1)
        self.assertEqual(hit[0], 'auth')
        self.assertNotIn('\n', hit[2]); self.assertNotIn('\t', hit[2]); self.assertLessEqual(len(hit[2]), 200)

    def test_retry_after_parsing(self):
        import datetime
        retry = self.runtime.retry_after
        local = lambda h, m=0, day=5: datetime.datetime(2026, 10, day, h, m).timestamp()
        # Wall-clock resets: the next occurrence, today or tomorrow, in local time. The seconds are never told, so
        # it is the end of the minute that is named.
        self.assertEqual(retry('resets 3pm', local(14)), 3600 + 60)
        self.assertEqual(retry('resets 3pm', local(16)), 23 * 3600 + 60)
        self.assertEqual(retry('Resets at 15:30', local(15, 0)), 1800 + 60)
        self.assertEqual(retry('try again at 11:03 AM', local(10, 0)), 64 * 60)
        self.assertEqual(retry('resets 12am', local(23, 30)), 1800 + 60)
        self.assertEqual(retry('resets 3', local(1)), None)                     # not a time
        self.assertEqual(retry('resets 25:99', local(1)), None)
        # Durations.
        self.assertEqual(retry('Please try again in 2h 5m.'), 7500)
        self.assertEqual(retry('try again in 2 hours 5 minutes'), 7500)
        self.assertEqual(retry('retry in 30 seconds'), 30)
        self.assertEqual(retry('Rate limited. Retry after 120'), 120)
        self.assertEqual(retry('retry-after: 45'), 45)
        self.assertEqual(retry('try again after 1h30m'), 5400)
        self.assertEqual(retry('resets in 1 day'), 86400)
        self.assertIsNone(retry('the tests ran in 5 minutes'))
        # `|epoch`, and the sanity cap: a month.
        self.assertEqual(retry('Claude usage limit reached|1760000600', 1760000000), 600)
        self.assertEqual(retry('limit reached|1760000600000', 1760000000), 600)           # milliseconds
        self.assertEqual(retry('limit reached|1700000000', 1760000000), 0)                # already past
        self.assertEqual(retry('limit reached|1860000000', 1760000000), 31 * 86400)
        self.assertEqual(retry('try again in 10 days'), 10 * 86400)
        self.assertEqual(retry('try again in 100 days'), 31 * 86400)

    def test_a_limit_whose_minute_has_just_passed_is_not_tomorrows(self):
        import datetime
        retry = self.runtime.retry_after
        at = lambda h, m, s=0: datetime.datetime(2026, 12, 26, h, m, s).timestamp()
        # (real) Codex names the minute alone. The limit of this one lifted at 17:11:30.
        said = "You've hit your usage limit. Upgrade to Pro or try again at 5:11 PM."
        self.assertEqual(retry(said, at(17, 10)), 120)
        self.assertEqual(retry(said, at(17, 11)), 60)
        self.assertEqual(retry(said, at(17, 11, 20)), 40)
        # Lifts late, or this clock is ahead: once more when five minutes are over, and tomorrow's after that.
        self.assertEqual(retry(said, at(17, 12)), 240)
        self.assertEqual(retry(said, at(17, 15, 59)), 1)
        self.assertEqual(retry(said, at(17, 16)), 24 * 3600 - 5 * 60 + 60)
        # Over midnight.
        self.assertEqual(retry('resets 11:59pm', datetime.datetime(2026, 12, 27, 0, 1).timestamp()), 180)
        self.assertEqual(retry('resets 11:59pm', datetime.datetime(2026, 12, 27, 0, 4).timestamp()), 24 * 3600 - 4 * 60)

    def test_a_limit_that_lifts_on_another_day(self):
        import datetime
        retry = self.runtime.retry_after
        now = datetime.datetime(2026, 12, 26, 17, 11).timestamp()
        until = lambda *when: datetime.datetime(*when).timestamp() - now + 60
        # (real) how Codex and Claude Code say it
        self.assertEqual(retry("You've hit your usage limit. Try again at Dec 27th, 2026 6:11 PM.", now), until(2026, 12, 27, 18, 11))
        self.assertEqual(retry('try again at Jan 2nd, 2027 9:05 AM.', now), until(2027, 1, 2, 9, 5))
        self.assertEqual(retry("You've hit your weekly limit · resets Dec 29, 5pm", now), until(2026, 12, 29, 17))
        self.assertEqual(retry('resets Jan 2, 2027, 5:30pm', now), until(2027, 1, 2, 17, 30))
        self.assertEqual(retry('resets Jan 2, 5pm', now), until(2027, 1, 2, 17))
        # A day that is told with its year and is over does not come again; no such day is no time.
        self.assertEqual(retry('try again at Dec 25th, 2026 6:11 PM', now), 0)
        self.assertIsNone(retry('resets Feb 30, 5pm', now))

    def test_retry_after_honours_the_zone_in_parentheses(self):
        try:
            from zoneinfo import ZoneInfo
            import datetime
            now = datetime.datetime(2026, 10, 5, 10, 0, tzinfo=ZoneInfo('Europe/Rome')).timestamp()
            late = datetime.datetime(2026, 10, 5, 16, 0, tzinfo=ZoneInfo('Europe/Rome')).timestamp()
        except Exception:
            self.skipTest('no zoneinfo database')
        hit = self.classify(json.dumps(CLAUDE_SESSION_LIMIT), 'claude', 1, now=now)
        self.assertEqual(hit[:2], ('usage_limit', 3 * 3600 + 11 * 60))
        self.assertEqual(self.runtime.retry_after('resets 3pm (Europe/Rome)', late), 23 * 3600 + 60)
        # An unknown zone falls back to local time instead of failing.
        self.assertIsNotNone(self.runtime.retry_after('resets 3pm (Nowhere/Land)', now))

    def test_command_line_contract(self):
        def cli(log, harness, rc, last=''):
            path = self.dir / 'cli.log'; path.write_text(log)
            return subprocess.run([sys.executable, str(ROOT / 'scripts/forge-runtime.py'), 'classify', str(path), harness, str(rc), last, 'qa'],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=30)
        hit = cli(json.dumps(CLAUDE_SESSION_LIMIT), 'claude', 1)
        self.assertEqual(hit.returncode, 0, hit.stderr)
        cls, after, detail = hit.stdout.rstrip('\n').split('\t')
        self.assertEqual(cls, 'usage_limit'); self.assertTrue(after.isdigit()); self.assertIn('hit your session limit', detail)
        # retry_after may be empty, and then the field is still there.
        self.assertEqual(cli(json.dumps(CLAUDE_NO_NETWORK), 'claude', 1).stdout.split('\t')[:2], ['network', ''])
        clean = cli(STACK_TRACE, 'opencode', 1)
        self.assertEqual((clean.returncode, clean.stdout), (0, ''))
        # A classifier that cannot run says nothing and does not fail.
        self.assertEqual(subprocess.run([sys.executable, str(ROOT / 'scripts/forge-runtime.py'), 'classify', str(self.dir / 'absent'), 'codex', 'x', ''],
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=30).stdout, '')


class SessionTests(unittest.TestCase):
    """Each dispatch's harness session is recorded so a later round can continue it."""

    def setUp(self):
        self.runtime = module('forge-runtime')

    def test_session_id_from_init_result_or_codex_thread(self):
        init = '11111111-1111-1111-1111-111111111111'
        result = '22222222-2222-2222-2222-222222222222'
        thread = '33333333-3333-3333-3333-333333333333'
        table = [
            ('claude init line', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': init},
                {'type': 'assistant', 'session_id': 'nope'},
                {'type': 'result', 'session_id': result, 'result': 'done'}]), 'claude', init),
            ('openclaude init line', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': init},
                {'type': 'result', 'session_id': result}]), 'openclaude', init),
            ('init line lacks one, result has it', jsonl([
                {'type': 'system', 'subtype': 'init', 'model': 'x'},
                {'type': 'result', 'session_id': result, 'result': 'done'}]), 'claude', result),
            ('no init line, result has it', jsonl([
                {'type': 'result', 'session_id': result, 'result': 'done'}]), 'claude', result),
            ('codex thread.started', 'warning\n' + jsonl([
                {'type': 'thread.started', 'thread_id': thread},
                {'type': 'thread.started', 'thread_id': 'later'},
                {'type': 'turn.completed'}]), 'codex', thread),
            ('malformed log', 'not json\n{"type":\n', 'claude', None),
            ('id missing', jsonl([
                {'type': 'system', 'subtype': 'init'},
                {'type': 'result', 'result': 'done'}]), 'claude', None),
            ('init id is not a string', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': 12},
                {'type': 'result', 'session_id': result}]), 'claude', None),
            ('result id is not a string', jsonl([
                {'type': 'system', 'subtype': 'init'},
                {'type': 'result', 'session_id': {'id': result}}]), 'claude', None),
            ('codex thread_id is not a string', jsonl([
                {'type': 'thread.started', 'thread_id': None},
                {'type': 'thread.started', 'thread_id': thread}]), 'codex', None),
            ('codex thread_id missing', jsonl([{'type': 'thread.started'}]), 'codex', None),
            ('grok is not continued', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': init},
                {'type': 'result', 'session_id': result}]), 'grok', None),
            ('opencode is not continued', jsonl([
                {'type': 'step_start', 'sessionID': init}]), 'opencode', None),
        ]
        for name, log, harness, expected in table:
            with self.subTest(name):
                self.assertEqual(self.runtime.session_id(log, harness), expected)

    def _finish(self, role, harness, log, session=None, continue_text=None, rc='0'):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        if log is not None:
            (root / (role + '.log')).write_text(log)
        if session is not None:
            (root / (role + '.session')).write_text(session + '\n')
        if continue_text is not None:
            (root / (role + '.continue')).write_text(continue_text)
        attempt = self.runtime.begin(str(root), role)
        self.runtime.finish(str(attempt), str(root), role, harness, rc)
        return root, attempt

    def test_finish_writes_the_session_and_archives_continue(self):
        init = '11111111-1111-1111-1111-111111111111'
        result = '22222222-2222-2222-2222-222222222222'
        continued = 'requested=old\nmode=continued\nreason=\n'
        log = jsonl([
            {'type': 'system', 'subtype': 'init', 'session_id': init},
            {'type': 'result', 'session_id': result, 'result': 'FORGE_VERDICT: PASS', 'usage': {
                'input_tokens': 10, 'cache_read_input_tokens': 2,
                'cache_creation_input_tokens': 3, 'output_tokens': 4}}])
        root, attempt = self._finish('qa', 'claude', log, session='stale-session', continue_text=continued)
        self.assertEqual((root / 'qa.session').read_text(), init + '\n')
        self.assertEqual((attempt / 'qa.session').read_text(), init + '\n')
        self.assertEqual((root / 'qa.continue').read_text(), continued)
        self.assertEqual((attempt / 'qa.continue').read_text(), continued)
        metrics = json.loads((attempt / 'metrics.json').read_text())
        self.assertEqual(metrics['session_id'], init)
        self.assertEqual((metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']), (15, 2, 4))
        self.assertEqual((root / 'qa.last').read_text(), 'FORGE_VERDICT: PASS\n')
        self.assertEqual(metrics['exit_code'], 0)

        # The init line named no session, so the result line's id is the one recorded.
        log = jsonl([
            {'type': 'system', 'subtype': 'init', 'model': 'x'},
            {'type': 'result', 'session_id': result, 'result': 'done', 'usage': {
                'input_tokens': 1, 'cache_read_input_tokens': 0,
                'cache_creation_input_tokens': 0, 'output_tokens': 1}}])
        root, attempt = self._finish('qa', 'openclaude', log, session='stale-session')
        self.assertEqual((root / 'qa.session').read_text(), result + '\n')
        self.assertEqual(json.loads((attempt / 'metrics.json').read_text())['session_id'], result)
        self.assertEqual((attempt / 'qa.session').read_text(), result + '\n')
        self.assertFalse((attempt / 'qa.continue').exists())

        thread = '33333333-3333-3333-3333-333333333333'
        log = jsonl([
            {'type': 'thread.started', 'thread_id': thread},
            {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': 'implemented'}},
            {'type': 'turn.completed', 'usage': {'input_tokens': 20, 'cached_input_tokens': 5, 'output_tokens': 3}}])
        root, attempt = self._finish('dwarf', 'codex', log)
        self.assertEqual((root / 'dwarf.session').read_text(), thread + '\n')
        self.assertEqual((attempt / 'dwarf.session').read_text(), thread + '\n')
        metrics = json.loads((attempt / 'metrics.json').read_text())
        self.assertEqual(metrics['session_id'], thread)
        self.assertEqual((root / 'dwarf.last').read_text(), 'implemented\n')
        self.assertEqual((metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']), (20, 5, 3))

    def test_finish_without_an_id_removes_a_stale_session(self):
        result = '22222222-2222-2222-2222-222222222222'
        usage = {'input_tokens': 1, 'cache_read_input_tokens': 0, 'cache_creation_input_tokens': 0, 'output_tokens': 1}
        failed = 'requested=\nmode=failed\nreason=no-session\n'
        cases = [
            ('malformed', 'not json\n{"type":\n', 'claude'),
            ('no log', None, 'claude'),
            ('init id is not a string', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': 12},
                {'type': 'result', 'session_id': result, 'result': 'x', 'usage': usage}]), 'claude'),
            ('id missing', jsonl([
                {'type': 'system', 'subtype': 'init'},
                {'type': 'result', 'result': 'done', 'usage': usage}]), 'claude'),
            ('codex thread_id is not a string', jsonl([
                {'type': 'thread.started', 'thread_id': None},
                {'type': 'turn.completed', 'usage': {}}]), 'codex'),
            ('grok is not continued', jsonl([
                {'type': 'system', 'subtype': 'init', 'session_id': result},
                {'type': 'result', 'result': 'done', 'usage': usage}]), 'grok'),
        ]
        for name, log, harness in cases:
            with self.subTest(name):
                root, attempt = self._finish('qa', harness, log, session='stale-session', continue_text=failed)
                self.assertFalse((root / 'qa.session').exists(), name)
                self.assertFalse((attempt / 'qa.session').exists(), name)
                metrics = json.loads((attempt / 'metrics.json').read_text())
                self.assertIn('session_id', metrics)
                self.assertIsNone(metrics['session_id'])
                self.assertEqual((attempt / 'qa.continue').read_text(), failed)
                self.assertEqual((root / 'qa.continue').read_text(), failed)


class ClockTests(unittest.TestCase):
    """`clock` writes when the harness log grew, for forge-ui to time events that carry no time of their own."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.log, self.out = self.dir / 'dwarf.log', self.dir / 'dwarf.clock'
        self.log.write_text('')

    def samples(self):
        text = self.out.read_text() if self.out.exists() else ''
        return [(float(t), int(size)) for t, size in (line.split() for line in text.splitlines())]

    def wait(self, predicate, seconds=10.0):
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline and not predicate():
            time.sleep(0.02)
        return predicate()

    def start(self, every):
        process = subprocess.Popen([sys.executable, str(ROOT / 'scripts/forge-runtime.py'), 'clock', str(self.log), str(self.out), every])
        self.addCleanup(lambda: process.poll() is None and process.kill())
        return process

    def test_each_size_the_log_reached_is_written_once_with_when(self):
        process = self.start('0.02')
        for text, size in (('', 0), ('one\n', 4), ('two\n', 8)):
            with self.log.open('a') as stream:
                stream.write(text)
            self.assertTrue(self.wait(lambda: self.samples() and self.samples()[-1][1] == size), self.samples())
        process.terminate()
        self.assertEqual(process.wait(timeout=10), 0)
        samples = self.samples()
        self.assertEqual([size for _, size in samples], [0, 4, 8])             # a size that did not change is not written again
        self.assertEqual([t for t, _ in samples], sorted(t for t, _ in samples))

    def test_a_term_takes_one_last_sample_so_the_end_of_the_log_is_timed(self):
        process = self.start('60')                                             # no sample between the first and the TERM
        self.assertTrue(self.wait(lambda: bool(self.samples())))
        self.log.write_text('the final answer\n')
        process.terminate()
        self.assertEqual(process.wait(timeout=10), 0)
        self.assertEqual([size for _, size in self.samples()], [0, 17])

    def test_it_ends_when_the_dispatch_that_started_it_is_gone(self):
        parent = subprocess.Popen(['bash', '-c', '"$1" "$2" clock "$3" "$4" 0.02 </dev/null & echo $!; sleep 60',
                                   'x', sys.executable, str(ROOT / 'scripts/forge-runtime.py'), str(self.log), str(self.out)],
                                  stdout=subprocess.PIPE, text=True)
        self.addCleanup(lambda: parent.poll() is None and parent.kill())
        self.addCleanup(parent.stdout.close)
        pid = int(parent.stdout.readline())
        self.addCleanup(lambda: subprocess.run(['kill', '-9', str(pid)], stderr=subprocess.DEVNULL))
        self.assertTrue(self.wait(lambda: bool(self.samples())))
        parent.kill()
        parent.wait(timeout=10)
        self.assertTrue(self.wait(lambda: not alive(pid)), 'the clock outlived its dispatch')


class FastTierTests(unittest.TestCase):
    """The speed a fast request actually ran at, from the recorded harness logs (#68)."""

    FIXTURES = ROOT / 'tests' / 'fixtures' / 'fast_tier'

    def setUp(self):
        self.runtime = module('forge-runtime')

    def text(self, name):
        return (self.FIXTURES / name).read_text()

    def test_speed_on_the_recorded_fixtures(self):
        self.assertEqual(self.runtime.read_speed(self.text('claude-fast-flag-extra-usage-off.jsonl'), 'claude'),
                         ('standard', 'extra_usage_disabled'))
        self.assertEqual(self.runtime.read_speed(self.text('claude-no-flag.jsonl'), 'claude'),
                         ('standard', 'sdk_opt_in_required'))
        self.assertEqual(self.runtime.read_speed(self.text('codex-fast.jsonl'), 'codex'), (None, None))
        unsupported = self.text('codex-unsupported-tier.jsonl')
        message = json.loads(unsupported.splitlines()[1])['item']['message']
        self.assertIn('is not advertised as supported for model', message)
        self.assertEqual(self.runtime.read_speed(unsupported, 'codex'), ('default', message))
        # A fast result keeps no disabled reason, and the other harnesses are not read this way.
        fast = jsonl([{'type': 'result', 'result': 'ok', 'fast_mode_disabled_reason': 'extra_usage_disabled',
                       'usage': {'speed': 'fast'}}])
        self.assertEqual(self.runtime.read_speed(fast, 'claude'), ('fast', None))
        self.assertEqual(self.runtime.read_speed(self.text('claude-no-flag.jsonl'), 'openclaude'), (None, None))

    def test_the_note_on_a_fast_request_that_ran_slower_and_its_absence_without_the_option(self):
        text = self.text('claude-fast-flag-extra-usage-off.jsonl')
        speed, reason = self.runtime.read_speed(text, 'claude')
        note = 'claude ran at standard speed: fast mode is unavailable (extra_usage_disabled)'
        self.assertEqual(self.runtime.speed_note('claude', 'fast', speed, reason), note)
        self.assertIsNone(self.runtime.speed_note('claude', None, speed, reason))
        self.assertIsNone(self.runtime.speed_note('claude', 'fast', 'fast', reason))
        # The command dispatch runs prints that one line. codex's quiet fast log prints nothing.
        script = str(ROOT / 'scripts' / 'forge-runtime.py')
        shown = subprocess.run([sys.executable, script, 'speed', str(self.FIXTURES / 'claude-fast-flag-extra-usage-off.jsonl'), 'claude'],
                               text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
        self.assertEqual((shown.returncode, shown.stdout), (0, note + '\n'))
        quiet = subprocess.run([sys.executable, script, 'speed', str(self.FIXTURES / 'codex-fast.jsonl'), 'codex'],
                               text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
        self.assertEqual((quiet.returncode, quiet.stdout), (0, ''))
        unsupported = self.text('codex-unsupported-tier.jsonl')
        message = json.loads(unsupported.splitlines()[1])['item']['message']
        codex = subprocess.run([sys.executable, script, 'speed', str(self.FIXTURES / 'codex-unsupported-tier.jsonl'), 'codex'],
                               text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=30)
        self.assertEqual((codex.returncode, codex.stdout), (0, 'codex ran at default speed: %s\n' % message))

    def test_metrics_carry_the_tier_the_speed_and_the_reason(self):
        def finish(role, harness, log, resolved=None):
            tmp = tempfile.TemporaryDirectory()
            self.addCleanup(tmp.cleanup)
            root = Path(tmp.name)
            if log is not None:
                (root / (role + '.log')).write_text(log)
            if resolved is not None:
                (root / (role + '.resolved')).write_text(resolved)
            attempt = self.runtime.begin(str(root), role)
            self.runtime.finish(str(attempt), str(root), role, harness, '0')
            return json.loads((attempt / 'metrics.json').read_text())

        plain = finish('dwarf', 'claude', 'not json\n')
        self.assertEqual((plain['service_tier'], plain['speed'], plain['speed_reason']), (None, None, None))
        missing = finish('qa', 'codex', None)
        self.assertEqual((missing['service_tier'], missing['speed'], missing['speed_reason']), (None, None, None))

        off = self.text('claude-fast-flag-extra-usage-off.jsonl')
        asked = finish('dwarf', 'claude', off, 'service_tier=fast\n')
        self.assertEqual((asked['service_tier'], asked['speed'], asked['speed_reason']),
                         ('fast', 'standard', 'extra_usage_disabled'))
        unasked = finish('dwarf', 'claude', off, 'role=dwarf\nharness=claude\n')
        self.assertIsNone(unasked['service_tier'])
        self.assertEqual((unasked['speed'], unasked['speed_reason']), ('standard', 'extra_usage_disabled'))

        bad = self.text('codex-unsupported-tier.jsonl')
        message = json.loads(bad.splitlines()[1])['item']['message']
        codex = finish('dwarf', 'codex', bad, 'service_tier=fast\n')
        self.assertEqual((codex['service_tier'], codex['speed'], codex['speed_reason']), ('fast', 'default', message))
        quiet = finish('dwarf', 'codex', self.text('codex-fast.jsonl'), 'service_tier=fast\n')
        self.assertEqual((quiet['service_tier'], quiet['speed'], quiet['speed_reason']), ('fast', None, None))
