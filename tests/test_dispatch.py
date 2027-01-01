"""forge-dispatch.sh driven directly: timeouts, infrastructure exit 8, and the orphan guard.

The agent CLIs are the fake codex/claude from test_forge.py on a restricted PATH, so
nothing here reaches a provider. Timing assertions never compare wall-clock durations;
they wait on conditions with generous deadlines.
"""
import json
import os
import shlex
import shutil
import signal
import subprocess
import sys
import time
import unittest
from pathlib import Path

import test_forge as fixtures

# MSYS2's procps-ng installs its ps as procps; /bin/ps there is Cygwin's, which has no -o.
from test_forge import PS  # noqa: E402

ROOT = fixtures.ROOT
sys.path.insert(0, str(ROOT / 'scripts'))

from forge_proc import pid_alive as alive  # noqa: E402

DISPATCH = ROOT / 'scripts' / 'forge-dispatch.sh'
# --fast-mode is omitted on purpose, matching FAKE: claude's help does not list it.
HELP = ('-p --model --add-dir --effort --permission-mode --allowedTools --disallowed-tools '
        '--dangerously-skip-permissions -m -C -o -c -s --skip-git-repo-check --approve-for-me --base '
        '--uncommitted --dangerously-bypass-approvals-and-sandbox --dir --variant --auto --agent --print '
        '--print-timeout --mode --json --output-format --verbose --format exec --prompt-file --reasoning-effort --allow --deny --always-approve')

# What a real claude/codex wrote the day they hit a limit (from an earlier forge run).
CLAUDE_LIMIT = "You've hit your session limit · resets 1:10pm (Europe/Rome)"
CODEX_CAPACITY = ('{"type":"error","message":"Selected model is at capacity. Please try a different model."}\n'
                  '{"type":"turn.failed","error":{"message":"Selected model is at capacity. Please try a different model."}}')
# (real) the tail of a whole-run review that never reached the model (#114): stderr as bare lines,
# then the reconnect loop.
CODEX_MCP_STDERR = ('ERROR rmcp::transport::worker: worker quit with fatal: Transport channel closed, when Client(HttpRequest('
                    'HttpRequest("http/request failed: error sending request for url (https://chatgpt.com/backend-api/ps/mcp)")))\n')
CODEX_NO_ROUTE = ('ERROR codex_models_manager::manager: failed to refresh available models: request timed out\n' + CODEX_MCP_STDERR + '\n'.join([
    '{"type":"error","message":"Reconnecting... 5/5 (workspace routing discovery timed out)"}',
    '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Falling back from WebSockets to HTTPS transport. workspace routing discovery timed out"}}',
    '{"type":"error","message":"Reconnecting... 5/5 (workspace routing discovery failed)"}',
    '{"type":"error","message":"workspace routing discovery failed"}',
    '{"type":"turn.failed","error":{"message":"workspace routing discovery failed"}}']))
CODEX_RECONNECT_THEN_OK = '\n'.join([
    '{"type":"turn.started"}',
    '{"type":"error","message":"Reconnecting... 2/5 (workspace routing discovery timed out)"}',
    '{"type":"error","message":"Reconnecting... waiting for network (Connection failed: error sending request)"}',
    '{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"Done: the change is in."}}',
    '{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}'])

# The tail of a real grok-4.7 dwarf (2026-10-19): a tool call needed approval a headless run
# cannot give, grok cancelled the whole session, and the CLI still exited 0.
GROK_CANCELLED = '\n'.join([
    'permission required: Execute `mkdir -p /tmp/registry-task-backup && cp scripts/x.py /tmp/registry-task-backup/` '
    'was not run, as a headless run cannot ask for approval',
    '{"type":"result","subtype":"error_during_execution","is_error":true,"duration_ms":779570,"num_turns":44,'
    '"stop_reason":"cancelled","usage":{"input_tokens":110615,"output_tokens":34890,"cache_read_input_tokens":3314560},'
    '"errors":["cancelled"]}'])


# What a real opencode `--format json` printed for a route whose token was refused (2026-10-21), exit 1.
OPENCODE_UNAUTHORIZED = json.dumps({'type': 'error', 'timestamp': 1792605283944, 'sessionID': 'ses_ea066217bfferXT11J1xZ27NMf',
                                    'error': {'name': 'APIError', 'data': {'message': 'Unauthorized: unauthorized: token authentication failed',
                                                                           'statusCode': 401, 'isRetryable': False}}})


def wait_until(predicate, seconds=10.0):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(0.05)
    return predicate()


class DispatchBase(unittest.TestCase):
    git = fixtures.ForgeTests.git
    scenario = fixtures.ForgeTests.scenario
    calls = fixtures.ForgeTests.calls

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        self.prompt = self.root / 'prompt.md'
        self.prompt.write_text('Implement change. REQUIREMENT_SENTINEL\n')
        self.run_dir = self.root / 'run'
        self.env.pop('FORGE_TIMEOUT', None)       # each test chooses; the shared fixture sets 0
        self.env['FORGE_CAPABILITY_CACHE'] = str(self.root / 'capabilities')

    def dispatch(self, role, spec, *args, env=None, timeout=90):
        return subprocess.run(
            ['bash', str(DISPATCH), role, spec, '--repo', str(self.repo), '--run-dir', str(self.run_dir),
             '--prompt-file', str(self.prompt), *map(str, args)],
            cwd=self.repo, env=env or self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=timeout)

    def read(self, name):
        return (self.run_dir / name).read_text()

    def kv(self, name):
        out = {}
        for line in self.read(name).splitlines():
            key, _, value = line.partition('=')
            out[key] = value
        return out

    def attempt(self, role):
        # Attempt names end in a random id, so the newest is told by when it started.
        found = sorted(self.run_dir.glob('attempts/%s-*' % role),
                       key=lambda d: json.loads((d / 'metrics.json').read_text())['wall_started'])
        self.assertTrue(found, 'no attempt dir for ' + role)
        return found[-1]


class ExitCodeTests(DispatchBase):
    def test_success_is_unchanged(self):
        for guard in ('on', 'off'):
            with self.subTest(guard=guard):
                self.env['FORGE_ORPHAN_GUARD'] = guard
                result = self.dispatch('dwarf', 'sol', '--output', 'summary')
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertIn('backend_exit=0', result.stdout)
                self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
                self.assertFalse((self.run_dir / 'dwarf.infra').exists())
                self.assertFalse((self.run_dir / 'dwarf.orphans').exists())
                # The recorded command is the harness itself, never the guard wrapper.
                self.assertNotIn('forge-guard', self.read('dwarf.cmd'))
                self.assertTrue(self.read('dwarf.cmd').startswith('codex exec'))

    def test_plain_failure_is_still_exit_4(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'stderr': 'Traceback (most recent call last):\n  File "x.py", line 401, in <module>\nValueError: boom'}})
        result = self.dispatch('dwarf', 'sol', '--output', 'summary')
        self.assertEqual(result.returncode, 4, result.stdout)
        self.assertIn('backend_exit=1', result.stdout)
        self.assertFalse((self.run_dir / 'dwarf.infra').exists())
        self.assertEqual(json.loads(next(self.run_dir.glob('attempts/dwarf-*/metrics.json')).read_text())['exit_code'], 4)

    def test_timeout_is_still_exit_7(self):
        self.scenario({'*.dwarf.*': {'sleep': 30}})
        result = self.dispatch('dwarf', 'sol', '--timeout', '1')
        self.assertEqual(result.returncode, 7, result.stdout)
        self.assertTrue((self.run_dir / 'dwarf.timedout').exists())
        self.assertFalse((self.run_dir / 'dwarf.infra').exists())
        self.assertEqual(self.kv('dwarf.resolved')['timeout_source'], 'explicit')
        self.assertTrue((self.attempt('dwarf') / 'dwarf.timedout').exists())

    def test_usage_errors_are_still_exit_2(self):
        self.assertEqual(self.dispatch('dwarf', 'sol', '--timeout', 'soon').returncode, 2)
        self.env['FORGE_TIMEOUT'] = 'soon'
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 2)
        self.env.pop('FORGE_TIMEOUT')
        self.env['FORGE_REGISTRY'] = str(self.root / 'missing.tsv')
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 2)


class OtherRepositoriesTests(DispatchBase):
    """--also: another repository to read, for a plan, a review or a question about several."""

    def setUp(self):
        super().setUp()
        self.other = self.root / 'the web'
        self.other.mkdir()

    def command(self, role, spec, *args):
        """The command line without the prompt, which Antigravity has in it."""
        result = self.dispatch(role, spec, '--dry-run', *args)
        self.assertEqual(result.returncode, 0, result.stdout)
        return [word for word in shlex.split(self.read(role + '.cmd')) if not word.startswith('--print=')]

    def test_a_harness_that_keeps_to_its_folders_is_told_and_the_others_go_as_they_did(self):
        for role in ('qa', 'planner', 'side'):
            for spec, words in (('opus', [str(self.other)]), ('opus::openclaude', [str(self.other)]),
                                ('gemini', ['--add-dir', str(self.other)]), ('sol', []), ('opus::opencode', []), ('grok', [])):
                with self.subTest(role=role, spec=spec):
                    alone = self.command(role, spec)
                    told = self.command(role, spec, '--also', self.other)
                    at = next((n for n, (one, other) in enumerate(zip(alone, told)) if one != other), len(alone))
                    self.assertEqual(told[at:at + len(words)], words)
                    self.assertEqual(told[:at] + told[at + len(words):], alone)

    def test_an_implementer_works_in_one_and_a_folder_has_to_be_there(self):
        result = self.dispatch('dwarf', 'opus', '--dry-run', '--also', self.other)
        self.assertEqual(result.returncode, 2)
        self.assertIn('an implementer works in one repository', result.stdout)
        result = self.dispatch('qa', 'opus', '--dry-run', '--also', self.root / 'nowhere')
        self.assertEqual(result.returncode, 2)
        self.assertIn('--also needs a directory', result.stdout)


class ContinueSessionTests(DispatchBase):
    """--continue-session: the argv per harness, exit 9, and the <role>.continue record."""
    SESSION = 'abcd1234-ef56-7890-abcd-ef1234567890'

    def setUp(self):
        super().setUp()
        for name in ('openclaude', 'opencode', 'agy'):
            shutil.copy(self.bin / 'claude', self.bin / name)

    def cont(self, spec='opus', *args, **kw):
        return self.dispatch('qa', spec, '--continue-session', self.SESSION, *args, **kw)

    def argv(self, role='qa'):
        import shlex
        return shlex.split(self.read(role + '.cmd'))

    def test_claude_and_openclaude_argv_is_the_fresh_one_plus_resume(self):
        for spec in ('opus', 'sol:high:openclaude'):
            with self.subTest(spec=spec):
                fresh = self.dispatch('qa', spec)
                self.assertEqual(fresh.returncode, 0, fresh.stdout)
                fresh_argv = self.argv()
                result = self.cont(spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv()
                at = argv.index('--resume')
                self.assertEqual(argv[at + 1], self.SESSION)
                self.assertEqual(argv[:at] + argv[at + 2:], fresh_argv)
                # The variadic read-only flags stay, and --resume is not swallowed by them.
                self.assertLess(at, argv.index('--disallowed-tools'))
                self.assertEqual(argv[argv.index('--disallowed-tools') + 1], 'Edit,Write,NotebookEdit')
                self.assertEqual(argv[argv.index('--permission-mode') + 1], 'acceptEdits')

    def test_a_claude_implementer_continues_with_its_edit_permission(self):
        for spec in ('opus', 'sol:high:openclaude'):
            with self.subTest(spec=spec):
                fresh = self.dispatch('dwarf', spec)
                self.assertEqual(fresh.returncode, 0, fresh.stdout)
                fresh_argv = self.argv('dwarf')
                result = self.dispatch('dwarf', spec, '--continue-session', self.SESSION)
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv('dwarf')
                at = argv.index('--resume')
                self.assertEqual(argv[at + 1], self.SESSION)
                self.assertEqual(argv[:at] + argv[at + 2:], fresh_argv)
                self.assertNotIn('--disallowed-tools', argv)
                self.assertEqual(self.kv('dwarf.continue')['mode'], 'continued')

    def test_codex_is_told_the_effort_with_its_own_flag_where_it_has_one(self):
        # From 0.180 on it warns of `-c model_reasoning_effort` in every session.
        self.env['CODEX_EFFORT'] = '1'
        for name, dispatch in (('fresh', lambda: self.dispatch('dwarf', 'sol:high')), ('continued', lambda: self.cont('sol:high'))):
            with self.subTest(name):
                result = dispatch()
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv('dwarf' if name == 'fresh' else 'qa')
                self.assertEqual(argv[argv.index('--effort') + 1], 'high')
                self.assertFalse([arg for arg in argv if 'model_reasoning_effort' in arg])

    def test_codex_continues_with_the_sandbox_spelled_out(self):
        cwds = self.root / 'cwds'
        self.env['CWDS'] = str(cwds)
        result = self.cont('sol:high')
        self.assertEqual(result.returncode, 0, result.stdout)
        argv, _tmp = read_only_codex(self.run_dir, self.argv(), 'qa')
        self.assertEqual(argv[:4], ['codex', 'exec', 'resume', self.SESSION])
        self.assertEqual(argv[4:], ['--json', '-m', 'gpt-6.2-sol', '--skip-git-repo-check', '-o', str(self.run_dir / 'qa.last'),
                                    '-c', 'model_reasoning_effort=high', *read_only_tail(self.run_dir, 'qa'), '-'])
        for flag in ('-C', '-s', '--cd'):
            self.assertNotIn(flag, argv)
        self.assertEqual([os.path.realpath(c) for c in cwds.read_text().split()], [os.path.realpath(self.repo)])
        self.assertEqual(self.kv('qa.continue')['mode'], 'continued')

    def test_codex_yolo_replaces_the_sandbox_override(self):
        result = self.cont('sol', '--yolo')
        self.assertEqual(result.returncode, 0, result.stdout)
        argv = self.argv()
        self.assertIn('--dangerously-bypass-approvals-and-sandbox', argv)
        self.assertFalse([a for a in argv if a.startswith('sandbox_mode')])

    def test_claude_runs_in_the_repo(self):
        self.env['CWDS'] = str(self.root / 'cwds')
        self.assertEqual(self.cont().returncode, 0)
        self.assertEqual([os.path.realpath(c) for c in (self.root / 'cwds').read_text().split()], [os.path.realpath(self.repo)])

    def test_success_record_and_preamble(self):
        for spec in ('opus', 'sol'):
            with self.subTest(spec=spec):
                result = self.cont(spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(self.read('qa.continue'), 'requested=%s\nmode=continued\n' % self.SESSION)
                prompt = self.read('qa.prompt')
                self.assertTrue(prompt.startswith('This continues your earlier review'), prompt)
                self.assertIn('working directory is now %s' % self.repo, prompt)
                self.assertIn("this round's instructions win", prompt)
                self.assertTrue(prompt.endswith('Implement change. REQUIREMENT_SENTINEL\n'))
                self.assertEqual((self.attempt('qa') / 'qa.prompt').read_text(), prompt)
                self.assertEqual((self.attempt('qa') / 'qa.continue').read_text(), self.read('qa.continue'))
                self.assertEqual(self.read('qa.original'), 'Implement change. REQUIREMENT_SENTINEL\n')

    def test_a_fresh_dispatch_has_no_preamble_and_clears_the_record(self):
        self.assertEqual(self.cont().returncode, 0)
        self.assertTrue((self.run_dir / 'qa.continue').exists())
        result = self.dispatch('qa', 'opus')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.read('qa.prompt'), 'Implement change. REQUIREMENT_SENTINEL\n')
        self.assertFalse((self.run_dir / 'qa.continue').exists())
        self.assertFalse((self.attempt('qa') / 'qa.continue').exists())

    def test_the_same_prompt_twice_does_not_stack_preambles(self):
        self.assertEqual(self.cont().returncode, 0)
        self.assertEqual(self.cont().returncode, 0)
        self.assertEqual(self.read('qa.prompt').count('This continues your earlier review'), 1)

    def test_a_failed_continue_is_exit_9_and_not_retried_fresh(self):
        for spec in ('opus', 'sol'):
            with self.subTest(spec=spec):
                (self.root / 'calls').unlink(missing_ok=True)
                self.scenario({'*.qa.*': {'continue_fails': True}})
                result = self.cont(spec)
                self.assertEqual(result.returncode, 9, result.stdout)
                fields = self.kv('qa.continue')
                self.assertEqual((fields['requested'], fields['mode']), (self.SESSION, 'failed'))
                self.assertEqual(fields['reason'], 'No conversation found with session ID: ' + self.SESSION)
                self.assertEqual(self.calls(), ['qa'])
                self.assertEqual((self.attempt('qa') / 'qa.continue').read_text(), self.read('qa.continue'))
                self.assertEqual(json.loads((self.attempt('qa') / 'metrics.json').read_text())['exit_code'], 9)

    def test_a_fresh_failure_is_still_exit_4(self):
        self.scenario({'*.qa.*': {'rc': 1, 'stderr': 'Traceback: boom'}})
        self.assertEqual(self.dispatch('qa', 'opus').returncode, 4)
        self.assertFalse((self.run_dir / 'qa.continue').exists())

    def test_unsupported_is_exit_9_before_any_model_call(self):
        # Everything a fresh dispatch needs, but nothing about continuing.
        for spec, cli in (('opus', 'claude'), ('sol', 'codex')):
            with self.subTest(cli=cli):
                (self.root / 'calls').unlink(missing_ok=True)
                self.scenario({})
                script = (self.bin / cli).read_text()
                no_resume = self.root / 'no-resume'
                no_resume.mkdir(exist_ok=True)
                fake = no_resume / cli
                fake.write_text(script.replace("print('--resume -p", "print('-p").replace(
                    "print('-m --model -c --config --json", "print('-m --model"))
                fake.chmod(0o755)
                env = dict(self.env, PATH=str(no_resume) + os.pathsep + self.env['PATH'])
                result = self.cont(spec, env=env)
                self.assertEqual(result.returncode, 9, result.stdout)
                self.assertEqual(self.read('qa.continue'), 'requested=%s\nmode=failed\nreason=unsupported\n' % self.SESSION)
                self.assertEqual(self.calls(), [])
                self.assertEqual((self.attempt('qa') / 'qa.continue').read_text(), self.read('qa.continue'))

    def test_a_harness_unusable_even_fresh_keeps_exit_3(self):
        cli = self.bin / 'claude'
        cli.write_text('#!/bin/sh\necho --model\n')
        cli.chmod(0o755)
        result = self.cont()
        self.assertEqual(result.returncode, 3, result.stdout)

    def test_timeout_and_infrastructure_keep_their_codes(self):
        self.scenario({'*.qa.*': {'sleep': 30}})
        result = self.cont('opus', '--timeout', '1')
        self.assertEqual(result.returncode, 7, result.stdout)
        self.assertEqual(self.kv('qa.continue')['mode'], 'failed')
        self.scenario({'*.qa.*': {'rc': 1, 'is_error': True, 'verdict': 'none', 'findings': "You've hit your usage limit. Try again in 2h 5m."}})
        result = self.cont()
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assertEqual(self.kv('qa.continue')['mode'], 'failed')

    def test_a_side_dispatch_continues_with_its_prompt_as_it_is(self):
        # forge run chat: the conversation goes on, and the chat writes the whole prompt itself.
        for spec, flag in (('opus', '--resume'), ('sol', 'resume')):
            with self.subTest(spec=spec):
                result = self.dispatch('side', spec, '--continue-session', self.SESSION)
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv('side')
                self.assertEqual(argv[argv.index(flag) + 1], self.SESSION)
                self.assertEqual(self.read('side.prompt'), 'Implement change. REQUIREMENT_SENTINEL\n')
                self.assertEqual(self.kv('side.continue')['mode'], 'continued')

    def test_stream_asks_claude_for_the_text_as_it_comes_when_it_can(self):
        result = self.dispatch('side', 'opus', '--stream')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertNotIn('--include-partial-messages', self.argv('side'))
        self.assertIn('does not advertise --include-partial-messages', result.stdout)
        cli = self.bin / 'claude'
        cli.write_text(cli.read_text().replace("print('--resume -p", "print('--include-partial-messages --resume -p"))
        result = self.dispatch('side', 'opus', '--stream')
        self.assertEqual(result.returncode, 0, result.stdout)
        argv = self.argv('side')
        self.assertIn('--include-partial-messages', argv)
        self.assertLess(argv.index('--verbose'), argv.index('--include-partial-messages'))
        self.assertEqual(self.read('side.last').strip(), 'FORGE_VERDICT: PASS')
        # Without --stream nothing changes; codex takes no such flag.
        self.assertEqual(self.dispatch('side', 'opus').returncode, 0)
        self.assertNotIn('--include-partial-messages', self.argv('side'))
        self.assertEqual(self.dispatch('side', 'sol', '--stream').returncode, 0)
        self.assertNotIn('--include-partial-messages', self.argv('side'))

    def test_an_id_starting_with_a_dash_is_accepted_and_not_read_as_a_flag(self):
        sid = '-abcd1234'
        result = self.dispatch('qa', 'opus', '--continue-session', sid)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.kv('qa.continue')['requested'], sid)
        self.assertIn('--resume=' + sid, self.argv())
        result = self.dispatch('qa', 'sol', '--continue-session', sid)
        self.assertEqual(result.returncode, 0, result.stdout)
        argv = self.argv()
        self.assertEqual(argv[:3], ['codex', 'exec', 'resume'])
        self.assertEqual(argv[-3:], ['--', sid, '-'])
        self.assertEqual(self.kv('qa.continue')['mode'], 'continued')

    def test_usage_errors_are_exit_2(self):
        sid = self.SESSION
        cases = {
            'dwarf on codex': ('dwarf', 'sol', '--continue-session', sid),
            'dwarf with native review': ('dwarf', 'opus', '--continue-session', sid, '--native-review'),
            'native review': ('qa', 'sol', '--continue-session', sid, '--native-review'),
            'opencode': ('qa', 'gemini-pro::opencode', '--continue-session', sid),
            'antigravity': ('qa', 'opus-4.6::antigravity', '--continue-session', sid),
            'grok': ('qa', 'grok:high', '--continue-session', sid),
            'too short': ('qa', 'opus', '--continue-session', 'abc1234'),
            'too long': ('qa', 'opus', '--continue-session', 'a' * 129),
            'bad character': ('qa', 'opus', '--continue-session', 'abcd_1234'),
            'space': ('qa', 'opus', '--continue-session', 'abcd 1234'),
            'empty': ('qa', 'opus', '--continue-session', ''),
            'missing value': ('qa', 'opus', '--continue-session'),
        }
        for label, args in cases.items():
            with self.subTest(label):
                result = self.dispatch(*args)
                self.assertEqual(result.returncode, 2, result.stdout)
        self.assertFalse((self.root / 'calls').exists())
        self.assertFalse((self.run_dir / 'attempts').exists())
        self.assertEqual(self.dispatch('qa', 'opus', '--continue-session', 'a' * 8).returncode, 0)
        self.assertEqual(self.dispatch('qa', 'opus', '--continue-session', 'a' * 128).returncode, 0)

    def test_doctor_is_unchanged_without_the_option(self):
        def doctor(*args, path=None):
            env = dict(self.env, PATH=path) if path else self.env
            r = subprocess.run(['bash', str(DISPATCH), 'doctor', '--spec', *args], cwd=self.repo, env=env, text=True,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
            return r.returncode, r.stdout
        for spec in ('sol', 'opus', 'sol:high:openclaude'):
            for role in ('dwarf', 'qa'):
                with self.subTest(spec=spec, role=role):
                    code, out = doctor(spec, '--role', role)
                    self.assertEqual(code, 0, out)
                    self.assertIn('offline preflight passed', out)
                    self.assertNotIn('continue', out)
        code, out = doctor('sol', '--role', 'qa', '--continue-session', self.SESSION)
        self.assertEqual(code, 0, out)
        code, out = doctor('sol', '--role', 'dwarf', '--continue-session', self.SESSION)
        self.assertEqual(code, 2, out)


class VersionedAliasNoteTests(DispatchBase):
    """An alias is one model on every harness (#187): naming a harness the alias has no row for
    passes it through as a literal id, and the note names the versioned alias that harness serves."""

    def test_the_note_names_the_versioned_alias_the_harness_serves(self):
        result = self.dispatch('qa', 'opus::antigravity', '--dry-run')
        self.assertIn("alias 'opus' has no row for harness 'antigravity'", result.stdout)
        self.assertIn('(antigravity serves opus-4.6)', result.stdout)
        self.assertIn('model=opus', self.read('qa.resolved'))

    def test_a_versioned_alias_resolves_to_its_own_model(self):
        self.assertEqual(self.dispatch('qa', 'opus-4.6::antigravity', '--dry-run').returncode, 0)
        self.assertIn('model=claude-opus-4-6-thinking', self.read('qa.resolved'))
        self.assertEqual(self.dispatch('dwarf', 'sol-6.1', '--dry-run').returncode, 0)
        self.assertIn('model=gpt-6.1-sol', self.read('dwarf.resolved'))


class GrokHarnessTests(DispatchBase):
    """The grok CLI: its permission recipe per role, and its claude-shaped result stream."""

    def setUp(self):
        super().setUp()
        shutil.copy(self.bin / 'claude', self.bin / 'grok')

    def test_dwarf_can_edit_and_its_answer_and_tokens_come_from_the_result_line(self):
        # Headless grok refuses an unapproved edit and still exits 0, so a dwarf without
        # acceptEdits and the rule for edits ends with an empty diff that looks like success.
        result = self.dispatch('dwarf', 'grok:high')
        self.assertEqual(result.returncode, 0, result.stdout)
        resolved = self.kv('dwarf.resolved')
        self.assertEqual((resolved['harness'], resolved['model'], resolved['effort']), ('grok', 'grok-4.7', 'high'))
        cmd = self.read('dwarf.cmd')
        self.assertIn('--permission-mode acceptEdits --allow Bash --allow Edit', cmd)
        self.assertIn('--output-format streaming-messages-json', cmd)
        self.assertNotIn('--deny', cmd)
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')
        # The final message, not a copy of the JSON stream, is what the runner reads next.
        self.assertEqual(self.read('dwarf.last'), 'implemented\n')
        metrics = json.loads((self.attempt('dwarf') / 'metrics.json').read_text())
        self.assertEqual((metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']), (15, 2, 4))

    def test_reviewer_cannot_edit_and_effort_is_clamped_to_what_grok_offers(self):
        result = self.dispatch('qa', 'grok:max')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('--deny Edit --deny Write', self.read('qa.cmd'))
        self.assertNotIn('--allow Edit', self.read('qa.cmd'))
        self.assertFalse((self.repo / 'change.txt').exists())
        self.assertEqual(self.read('qa.last'), 'FORGE_VERDICT: PASS\n')
        self.assertEqual(self.kv('qa.resolved')['clamped'], 'max -> xhigh')

    def test_the_wait_for_background_work_is_forges_own_limit(self):
        # grok stops its background work 600 s after the last turn and exits 1, so a dwarf
        # whose test suite outlasts that wait ended as an error (seen in a real run).
        for limit, wait in (('1234', '1234'), ('0', '86400')):
            with self.subTest(limit=limit):
                result = self.dispatch('dwarf', 'grok:high', '--timeout', limit)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertIn('--background-wait-timeout %s ' % wait, self.read('dwarf.cmd') + ' ')

    def test_a_grok_without_the_wait_flag_is_stopped_before_any_model_call(self):
        # grok's help does not list the flag, so preflight asks grok itself: like the real
        # CLI, this older one rejects an unknown flag that comes ahead of --help.
        (self.bin / 'grok').write_text(
            '#!/bin/sh\n'
            'case " $* " in *" --background-wait-timeout "*)\n'
            '  echo "error: unexpected argument \'--background-wait-timeout\' found" >&2; exit 2 ;;\n'
            'esac\n'
            'exec "%s" "$@"\n' % (self.bin / 'claude'))
        result = self.dispatch('dwarf', 'grok:high')
        self.assertEqual(result.returncode, 3, result.stdout)
        self.assertIn('does not accept required flag --background-wait-timeout', result.stdout)
        self.assertEqual(self.calls(), [])

    def test_a_session_grok_cancelled_is_recorded_and_said_not_passed_off_as_finished(self):
        # What the dwarf did before the cancel is still a diff for review, so this is no
        # failure and no infrastructure stop; but a cut-off session must not look finished.
        self.scenario({'*.dwarf.*': {'stdout': GROK_CANCELLED}})
        result = self.dispatch('dwarf', 'grok:high')
        self.assertEqual(result.returncode, 0, result.stdout)
        fields = self.kv('dwarf.infra')
        self.assertEqual(fields['class'], 'cancelled')
        self.assertIn('needed approval', fields['detail'])
        self.assertIn('mkdir -p /tmp/registry-task-backup', fields['detail'])
        self.assertIn('cancelled', result.stdout)

    def test_an_error_result_is_infrastructure(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'is_error': True,
                                     'message': 'Unauthorized: token authentication failed: credential expired'}})
        result = self.dispatch('dwarf', 'grok')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assertEqual(self.kv('dwarf.infra')['class'], 'auth')


class ClockTests(DispatchBase):
    """Beside each harness log, when it grew: forge-ui times the events of a log that carries no times from it."""

    def test_the_clock_reaches_the_logs_last_byte_and_is_kept_with_the_attempt(self):
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 0, result.stdout)
        size = (self.run_dir / 'dwarf.log').stat().st_size
        self.assertGreater(size, 0)
        for clock in (self.run_dir / 'dwarf.clock', self.attempt('dwarf') / 'dwarf.clock'):
            samples = [line.split() for line in clock.read_text().splitlines()]
            self.assertEqual(int(samples[-1][1]), size, clock)
        self.assertEqual((self.attempt('dwarf') / 'dwarf.clock').read_text(), self.read('dwarf.clock'))

    def test_a_sampler_that_starts_after_the_harness_exited_still_leaves_the_clock(self):
        # #84: the sampler was stopped with a TERM, which killed one still starting (a busy machine) before
        # its first sample. Here every sampler starts a second late, after the fake harness is long done.
        python = os.path.realpath(self.bin / 'python3')
        (self.bin / 'python3').unlink()
        (self.bin / 'python3').write_text('#!/bin/sh\n[ "$2" = clock ] && sleep 1\nexec %s "$@"\n' % shlex.quote(python))
        (self.bin / 'python3').chmod(0o755)
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 0, result.stdout)
        size = (self.run_dir / 'dwarf.log').stat().st_size
        for clock in (self.run_dir / 'dwarf.clock', self.attempt('dwarf') / 'dwarf.clock'):
            self.assertTrue(clock.exists(), clock)
            self.assertEqual(int(clock.read_text().split()[-1]), size, clock)
        self.assertFalse((self.run_dir / 'dwarf.clock.stop').exists())

    def test_a_run_dir_removed_while_the_harness_runs_does_not_hang_the_dispatch(self):
        # #100: the stop file cannot be written into a removed run dir, and the dispatch then waited
        # for the sampler forever while the sampler waited for that file (test cleanups leaked these).
        self.scenario({'*.dwarf.*': {'sleep': 2}})
        proc = subprocess.Popen(
            ['bash', str(DISPATCH), 'dwarf', 'sol', '--repo', str(self.repo), '--run-dir', str(self.run_dir),
             '--prompt-file', str(self.prompt)],
            cwd=self.repo, env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True)
        self.addCleanup(lambda: proc.poll() is None and os.killpg(proc.pid, signal.SIGKILL))
        self.assertTrue(wait_until(lambda: (self.run_dir / 'dwarf.clock').exists()))
        # Gone in one step: the dispatch still writes its first files, and one that comes while the folder is
        # emptied would keep it there.
        gone = self.run_dir.with_name('removed')
        self.run_dir.rename(gone)
        shutil.rmtree(gone)
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self.fail('the dispatch is still waiting for its log clock')

    def test_off_leaves_no_clock_and_a_new_dispatch_drops_the_old_one(self):
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 0)
        self.assertTrue((self.run_dir / 'dwarf.clock').exists())
        self.env['FORGE_LOG_CLOCK'] = 'off'
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 0)
        self.assertFalse((self.run_dir / 'dwarf.clock').exists())
        self.assertFalse((self.attempt('dwarf') / 'dwarf.clock').exists())


class StreamTests(DispatchBase):
    """claude, openclaude and opencode write one JSON event per line, so a run keeps its conversation; the final
    message and the tokens still come out of it."""

    def test_claude_and_openclaude_stream_and_their_answer_comes_from_the_result_line(self):
        shutil.copy(self.bin / 'claude', self.bin / 'openclaude')
        for spec in ('opus', 'haiku::openclaude'):
            with self.subTest(spec):
                result = self.dispatch('dwarf', spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertIn('--output-format stream-json --verbose', self.read('dwarf.cmd'))
                self.assertEqual(self.read('dwarf.log').count('\n'), 3)          # the session, a message, the result
                self.assertEqual(self.read('dwarf.last'), 'implemented\n')
                metrics = json.loads((self.attempt('dwarf') / 'metrics.json').read_text())
                self.assertEqual((metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']), (15, 2, 4))

    def test_opencode_writes_events_and_its_answer_is_the_last_steps_text(self):
        shutil.copy(self.bin / 'codex', self.bin / 'opencode')
        result = self.dispatch('dwarf', 'sol:high:opencode')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('--format json', self.read('dwarf.cmd'))
        # what it said before its tool call is not the answer
        self.assertEqual(self.read('dwarf.last'), 'implemented\n')
        metrics = json.loads((self.attempt('dwarf') / 'metrics.json').read_text())
        self.assertEqual((metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']), (19, 8, 6))

    def test_an_opencode_error_event_is_infrastructure(self):
        shutil.copy(self.bin / 'codex', self.bin / 'opencode')
        self.scenario({'*.dwarf.*': {'rc': 1, 'stdout': OPENCODE_UNAUTHORIZED}})
        result = self.dispatch('dwarf', 'sol:high:opencode')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assertEqual(self.kv('dwarf.infra')['class'], 'auth')


class SettledResultTests(DispatchBase):
    """#110: claude stays up on an open background task after the model's final result. Once its log ends in
    that result and stays silent for the grace, forge ends it and the result stands; a watchdog kill after
    such a result is no timeout either. A turn that began after a result is never cut short by the grace."""

    INIT = {'type': 'system', 'subtype': 'init', 'session_id': 's1'}
    SAYS = {'type': 'assistant', 'message': {'content': [{'type': 'text', 'text': 'running the tests'}]}}
    OPEN = {'type': 'system', 'subtype': 'background_tasks_changed', 'tasks': [{'task_id': 'b1', 'description': 'Wait for the test run'}]}
    CLOSED = [{'type': 'system', 'subtype': 'task_notification', 'task_id': 'b1', 'status': 'completed'},
              {'type': 'system', 'subtype': 'background_tasks_changed', 'tasks': []}]

    @staticmethod
    def result(text, error=False):
        return {'type': 'result', 'subtype': 'success', 'is_error': error, 'result': text, 'session_id': 's1'}

    def claude(self, steps, hang=120):
        """A claude that prints `steps`, (seconds to wait, event) pairs, as stream-json and then stays up."""
        fake = self.bin / 'claude'
        fake.write_text('#!/usr/bin/env python3\n'
                        'import json, sys, time\n'
                        "if '--help' in sys.argv: print(%r); sys.exit()\n"
                        'for delay, event in %r:\n'
                        '    time.sleep(delay); print(json.dumps(event), flush=True)\n'
                        'time.sleep(%r)\n' % (HELP, steps, hang))
        fake.chmod(0o755)

    def test_a_final_result_left_open_on_a_background_task_ends_after_the_grace(self):
        self.claude([(0, self.INIT), (0, self.SAYS), (0, self.result('The fix is in.')), (0, self.OPEN)])
        self.env['FORGE_RESULT_GRACE'] = '1'
        result = self.dispatch('dwarf', 'opus', '--timeout', '30')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.read('dwarf.last'), 'The fix is in.\n')
        self.assertFalse((self.run_dir / 'dwarf.timedout').exists())
        self.assertEqual(self.kv('dwarf.settled')['ended_by'], 'grace')
        self.assertEqual(self.kv('dwarf.resolved')['result_grace'], '1')

    def test_the_watchdog_takes_a_final_result_as_finished(self):
        self.claude([(0, self.INIT), (0, self.result('The fix is in.')), (0, self.OPEN)])
        self.env['FORGE_RESULT_GRACE'] = '0'
        result = self.dispatch('dwarf', 'opus', '--timeout', '2')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.read('dwarf.last'), 'The fix is in.\n')
        self.assertFalse((self.run_dir / 'dwarf.timedout').exists())
        self.assertFalse((self.attempt('dwarf') / 'dwarf.timedout').exists())
        self.assertEqual(self.kv('dwarf.settled')['ended_by'], 'timeout')

    def test_an_error_result_left_open_is_still_a_failure(self):
        self.claude([(0, self.INIT), (0, self.result('Execution stopped.', error=True)), (0, self.OPEN)])
        self.env['FORGE_RESULT_GRACE'] = '1'
        self.assertEqual(self.dispatch('dwarf', 'opus', '--timeout', '30').returncode, 4)

    def test_a_result_followed_by_another_turn_keeps_running(self):
        # The test run completes and wakes the session; its new turn then works in silence past the grace.
        self.claude([(0, self.INIT), (0, self.result('The tests are running; waiting for them.')), (0, self.OPEN),
                     (0.3, self.CLOSED[0]), (0, self.CLOSED[1]), (0, self.INIT), (3, self.SAYS),
                     (0, self.result('All done.'))], hang=0)
        self.env['FORGE_RESULT_GRACE'] = '1'
        result = self.dispatch('dwarf', 'opus', '--timeout', '30')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.read('dwarf.last'), 'All done.\n')
        self.assertFalse((self.run_dir / 'dwarf.settled').exists())

    def test_a_stream_with_no_result_is_still_a_timeout(self):
        self.claude([(0, self.INIT), (0, self.SAYS)])
        self.env['FORGE_RESULT_GRACE'] = '1'
        result = self.dispatch('dwarf', 'opus', '--timeout', '2')
        self.assertEqual(result.returncode, 7, result.stdout)
        self.assertTrue((self.run_dir / 'dwarf.timedout').exists())
        self.assertFalse((self.run_dir / 'dwarf.settled').exists())


class InfraTests(DispatchBase):
    def assert_infra(self, role, cls, rc, *, retry=None, detail=''):
        fields = self.kv(role + '.infra')
        self.assertEqual(fields['class'], cls, fields)
        self.assertEqual(fields['rc'], str(rc))
        self.assertEqual(fields['role'], role)
        self.assertIn(detail, fields['detail'])
        if retry is None:
            self.assertEqual(fields['retry_after'], '', fields)
        else:
            self.assertTrue(fields['retry_after'].isdigit(), fields)
        # The attempt record keeps what the top-level file loses on the next dispatch.
        self.assertEqual((self.attempt(role) / (role + '.infra')).read_text(), self.read(role + '.infra'))
        metrics = json.loads((self.attempt(role) / 'metrics.json').read_text())
        self.assertEqual(metrics['infra_class'], cls)
        self.assertEqual(metrics['exit_code'], 8)
        return fields

    def test_claude_dwarf_session_limit_with_retry_time(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'is_error': True, 'message': CLAUDE_LIMIT}})
        result = self.dispatch('dwarf', 'opus')
        self.assertEqual(result.returncode, 8, result.stdout)
        fields = self.assert_infra('dwarf', 'usage_limit', 1, retry=True, detail='hit your session limit')
        self.assertLessEqual(int(fields['retry_after']), 86400)

    def test_claude_epoch_suffix_gives_the_wait(self):
        reset = int(time.time()) + 600
        self.scenario({'*.dwarf.*': {'rc': 1, 'is_error': True, 'message': 'Claude usage limit reached|%d' % reset}})
        result = self.dispatch('dwarf', 'opus')
        self.assertEqual(result.returncode, 8, result.stdout)
        fields = self.assert_infra('dwarf', 'usage_limit', 1, retry=True)
        self.assertTrue(500 <= int(fields['retry_after']) <= 601, fields)

    def test_reset_at_is_the_end_of_a_known_wait_and_absent_without_one(self):
        before = int(time.time())
        self.scenario({'*.dwarf.*': {'rc': 1, 'is_error': True, 'message': CLAUDE_LIMIT}})
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 8)
        fields = self.assert_infra('dwarf', 'usage_limit', 1, retry=True)
        wait = int(fields['retry_after'])
        self.assertTrue(before + wait <= int(fields['reset_at']) <= int(time.time()) + 1 + wait, fields)
        self.assertEqual(self.read('dwarf.infra').splitlines()[:3], ['class=usage_limit', 'retry_after=%d' % wait,
                                                                     'reset_at=' + fields['reset_at']])
        # Capacity says nothing about how long it lasts, so there is no reset line.
        self.scenario({'*.dwarf.*': {'rc': 1, 'stdout': CODEX_CAPACITY}})
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 8)
        self.assert_infra('dwarf', 'capacity', 1, detail='at capacity')
        self.assertNotIn('reset_at', self.kv('dwarf.infra'))
        self.assertEqual(self.kv('dwarf.infra')['retry_after'], '')

    def test_codex_turn_failed_dwarf(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'stdout': CODEX_CAPACITY}})
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assert_infra('dwarf', 'capacity', 1, detail='at capacity')

    def test_codex_that_never_reached_the_network_is_a_network_stop(self):
        self.scenario({'*.qa.*': {'rc': 1, 'stdout': CODEX_NO_ROUTE}})
        result = self.dispatch('qa', 'sol')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assert_infra('qa', 'network', 1, detail='workspace routing discovery failed')

    def test_codex_stderr_401_dwarf(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'stderr': 'ERROR: unexpected status 401 Unauthorized: Missing bearer or basic authentication'}})
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assert_infra('dwarf', 'auth', 1, detail='401')

    def test_codex_stderr_529_dwarf_is_capacity(self):
        self.scenario({'*.dwarf.*': {'rc': 1, 'stderr': 'ERROR: unexpected status 529 Service Overloaded'}})
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assert_infra('dwarf', 'capacity', 1, detail='529')

    def test_raw_log_harness_balance(self):
        shutil.copy(self.bin / 'codex', self.bin / 'opencode')
        self.scenario({'*.dwarf.*': {'rc': 1, 'stdout': 'Insufficient balance.'}})
        result = self.dispatch('dwarf', 'sol:high:opencode')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assert_infra('dwarf', 'budget', 1, detail='Insufficient balance')

    def test_qa_infra_is_exit_8(self):
        self.scenario({'*.qa.*': {'rc': 1, 'is_error': True, 'verdict': 'none', 'findings': "You've hit your usage limit. Try again in 2h 5m."}})
        result = self.dispatch('qa', 'opus')
        self.assertEqual(result.returncode, 8, result.stdout)
        fields = self.assert_infra('qa', 'usage_limit', 1, retry=True, detail='usage limit')
        self.assertEqual(fields['retry_after'], str(2 * 3600 + 5 * 60))

    def test_empty_answer(self):
        # Dwarf: recorded, still exit 0 (its work is the diff). QA: nothing else to read, exit 8.
        self.scenario({'*.dwarf.*': {'empty': True}, '*.qa.*': {'empty': True}})
        for harness_spec in ('sol', 'opus'):
            with self.subTest(dwarf=harness_spec):
                result = self.dispatch('dwarf', harness_spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(self.kv('dwarf.infra')['class'], 'empty')
                self.assertEqual(self.kv('dwarf.infra')['rc'], '0')
                self.assertEqual(json.loads((self.attempt('dwarf') / 'metrics.json').read_text())['infra_class'], 'empty')
        for harness_spec in ('sol:xhigh', 'opus'):
            with self.subTest(qa=harness_spec):
                result = self.dispatch('qa', harness_spec)
                self.assertEqual(result.returncode, 8, result.stdout)
                self.assertEqual(self.kv('qa.infra')['class'], 'empty')

    def test_ordinary_runs_write_no_infra_file(self):
        quoting = "I rewrote the rate limit handling; HTTP 429 is retried and the quota check is unchanged. Unauthorized users get 401."
        for name, entry, spec in (
                ('claude quoting', {'message': quoting}, 'opus'),
                ('codex quoting', {'message': quoting}, 'sol'),
                ('codex reconnect notices', {'stdout': CODEX_RECONNECT_THEN_OK}, 'sol')):
            with self.subTest(name):
                self.scenario({'*.dwarf.*': entry})
                result = self.dispatch('dwarf', spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertFalse((self.run_dir / 'dwarf.infra').exists())

    def test_stale_infra_does_not_survive_the_next_dispatch(self):
        self.scenario({'*.dwarf.1': {'rc': 1, 'is_error': True, 'message': CLAUDE_LIMIT}})
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 8)
        self.assertTrue((self.run_dir / 'dwarf.infra').exists())
        result = self.dispatch('dwarf', 'opus')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertFalse((self.run_dir / 'dwarf.infra').exists())
        self.assertEqual(len(list(self.run_dir.glob('attempts/dwarf-*/dwarf.infra'))), 1)


class TimeoutResolutionTests(DispatchBase):
    def resolve(self, spec, *args, role='dwarf', env=None):
        result = self.dispatch(role, spec, '--dry-run', *args, env=env)
        self.assertEqual(result.returncode, 0, result.stdout)
        fields = self.kv(role + '.resolved')
        return fields['timeout'], fields['timeout_source']

    def registry(self, *rows):
        """A registry copy whose rows replace the real file's data rows."""
        path = self.root / 'registry.tsv'
        header = [x for x in (ROOT / 'registry.tsv').read_text().splitlines() if x.startswith('#')]
        path.write_text('\n'.join(header + ['\t'.join(row) for row in rows]) + '\n')
        self.env['FORGE_REGISTRY'] = str(path)
        return path

    def test_explicit_flag_wins_and_is_never_scaled(self):
        self.env['FORGE_TIMEOUT'] = '50'
        self.assertEqual(self.resolve('sol:ultra', '--timeout', '123'), ('123', 'explicit'))
        self.assertEqual(self.resolve('sol:ultra', '--timeout', '0'), ('0', 'explicit'))
        self.assertEqual(self.resolve('sol:medium', '--timeout', '007'), ('7', 'explicit'))

    def test_env_wins_over_registry_and_zero_disables(self):
        self.registry(('sol', 'codex', 'gpt-5.6-sol', '<=ultra', '600'))
        self.env['FORGE_TIMEOUT'] = '0'
        self.assertEqual(self.resolve('sol:ultra'), ('0', 'env'))
        self.env['FORGE_TIMEOUT'] = '77'
        self.assertEqual(self.resolve('sol:ultra'), ('77', 'env'))
        self.env['FORGE_TIMEOUT'] = ''     # empty means unset, as before
        self.assertEqual(self.resolve('sol:medium'), ('600', 'registry'))

    def test_registry_column_scales_with_resolved_effort(self):
        self.registry(('sol', 'codex', 'gpt-5.6-sol', '<=ultra', '600'),
                      ('luna', 'codex', 'gpt-5.6-luna', '<=max', '0'),
                      ('terra', 'codex', 'gpt-5.6-terra', '<=ultra', '-'),
                      ('sonnet', 'claude', 'sonnet', '<=max'))
        for effort, expected in (('low', ('600', 'registry')), ('medium', ('600', 'registry')), ('high', ('600', 'registry')),
                                 ('xhigh', ('800', 'registry+effort-scaled')),
                                 ('max', ('1200', 'registry+effort-scaled')), ('ultra', ('1200', 'registry+effort-scaled'))):
            with self.subTest(effort=effort):
                self.assertEqual(self.resolve('sol:' + effort), expected)
        # 0 in the registry disables the watchdog and is not "scaled".
        self.assertEqual(self.resolve('luna:max'), ('0', 'registry'))
        # `-` and a missing column both mean unset.
        self.assertEqual(self.resolve('terra:medium'), ('2700', 'default'))
        self.assertEqual(self.resolve('sonnet:medium'), ('2700', 'default'))

    def test_registry_value_follows_the_row_for_the_chosen_harness(self):
        self.registry(('sol', 'codex', 'gpt-5.6-sol', '<=ultra', '600'),
                      ('sol', 'openclaude', 'gpt-5.6-sol', '<=max', '900'))
        self.assertEqual(self.resolve('sol:medium'), ('600', 'registry'))
        self.assertEqual(self.resolve('sol:medium:openclaude'), ('900', 'registry'))

    def test_bad_registry_value_is_a_resolution_error(self):
        self.registry(('sol', 'codex', 'gpt-5.6-sol', '<=ultra', '10m'))
        result = self.dispatch('dwarf', 'sol', '--dry-run')
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn('registry timeout', result.stdout)

    def test_default_scales_with_effort(self):
        self.assertEqual(self.resolve('sol:medium'), ('2700', 'default'))
        self.assertEqual(self.resolve('sol:high'), ('2700', 'default'))
        self.assertEqual(self.resolve('sol:xhigh'), ('3600', 'default+effort-scaled'))
        self.assertEqual(self.resolve('sol:max'), ('5400', 'default+effort-scaled'))
        self.assertEqual(self.resolve('sol:ultra'), ('5400', 'default+effort-scaled'))
        self.assertEqual(self.resolve('opus:ultracode:openclaude'), ('5400', 'default+effort-scaled'))

    def test_role_default_effort_decides_the_default(self):
        self.assertEqual(self.resolve('sol'), ('2700', 'default'))                  # dwarf: medium
        # qa reviews at high (#89: xhigh cost twice as much for the same verdicts); planning stays at xhigh
        self.assertEqual(self.resolve('sol', role='qa'), ('2700', 'default'))
        self.assertEqual(self.kv('qa.resolved')['effort'], 'high')
        self.assertEqual(self.resolve('sol', role='planner'), ('3600', 'default+effort-scaled'))
        self.assertEqual(self.kv('planner.resolved')['effort'], 'xhigh')
        # A side dispatch (brief, summary) is a cheap read.
        self.assertEqual(self.resolve('sol', role='side'), ('2700', 'default'))
        self.assertEqual(self.kv('side.resolved')['effort'], 'low')

    def test_scaling_uses_the_clamped_effort(self):
        # gemini tops out at high on antigravity: asking for ultra costs nothing extra.
        self.assertEqual(self.resolve('gemini:ultra'), ('2700', 'default'))
        # A model with no effort dial has no effort to scale by.
        self.assertEqual(self.resolve('opus-4.6:max:antigravity'), ('2700', 'default'))

    def test_passthrough_model_uses_default(self):
        self.assertEqual(self.resolve('some-new-model:xhigh:opencode'), ('3600', 'default+effort-scaled'))

    def test_registry_override_keys_the_capability_cache(self):
        cache = self.root / 'capabilities'
        def doctor(registry=None):
            env = dict(self.env)
            if registry:
                env['FORGE_REGISTRY'] = str(registry)
            result = subprocess.run(['bash', str(DISPATCH), 'doctor', '--spec', 'sol'], cwd=self.repo, env=env,
                                    text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
            self.assertEqual(result.returncode, 0, result.stdout)
            return len(list(cache.iterdir()))
        self.assertEqual(doctor(), 1)
        self.assertEqual(doctor(), 1)
        changed = self.registry(('sol', 'codex', 'gpt-5.6-sol', '<=ultra', '600'))
        self.assertEqual(doctor(changed), 2)
        again = self.root / 'copy.tsv'
        shutil.copy(changed, again)
        self.assertEqual(doctor(again), 2)       # keyed by content of the registry actually used


class OrphanGuardTests(DispatchBase):
    def background(self):
        path = Path(str(self.root / 'scenario.json') + '.bgpid')
        self.assertTrue(wait_until(path.exists, 5), 'the fake dwarf never started its background job')
        pid = int(path.read_text())
        self.addCleanup(lambda: alive(pid) and os.kill(pid, signal.SIGKILL))
        return pid

    def test_background_child_is_reaped_and_listed(self):
        self.scenario({'*.dwarf.*': {'background': True}})
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 0, result.stdout)
        pid = self.background()
        self.assertTrue(wait_until(lambda: not alive(pid), 5), 'orphan still running after dispatch returned')
        orphans = self.read('dwarf.orphans').splitlines()
        if os.access(PS, os.X_OK):
            self.assertIn(str(pid), [line.split('\t')[0] for line in orphans], orphans)
            self.assertTrue(any('sleep' in line for line in orphans), orphans)
        self.assertEqual((self.attempt('dwarf') / 'dwarf.orphans').read_text(), self.read('dwarf.orphans'))
        self.assertIn('left', result.stdout)

    def detached(self):
        """The fake dwarf's tool in a session of its own and that tool's child: [pid, child pid]."""
        path = Path(str(self.root / 'scenario.json') + '.detpid')
        child = Path(str(path) + '.child')
        self.assertTrue(wait_until(lambda: path.exists() and child.exists() and child.read_text().strip(), 5),
                        'the fake dwarf never started its detached job')
        pids = [int(path.read_text()), int(child.read_text())]
        for pid in pids:
            self.addCleanup(lambda pid=pid: alive(pid) and os.kill(pid, signal.SIGKILL))
        return pids

    def assert_reaped_and_listed(self, pids):
        for pid in pids:
            self.assertTrue(wait_until(lambda: not alive(pid), 3), 'pid %d still running after dispatch returned' % pid)
        if os.access(PS, os.X_OK):
            listed = {line.split('\t')[0] for line in self.read('dwarf.orphans').splitlines()}
            self.assertTrue({str(pid) for pid in pids} <= listed, listed)

    def test_a_timeout_ends_what_the_harness_started_in_a_session_of_its_own(self):
        # #129: a timed-out implementer's test runner and the servers it started kept running in
        # sessions of their own while forge went on to verify and retry in the same worktree
        self.scenario({'*.dwarf.*': {'detached': True, 'sleep': 30}})
        result = self.dispatch('dwarf', 'sol', '--timeout', '4')
        self.assertEqual(result.returncode, 7, result.stdout)
        self.assert_reaped_and_listed(self.detached())
        self.assertFalse((self.run_dir / 'dwarf.tracked').exists())

    def test_what_the_harness_left_in_a_session_of_its_own_is_reaped_when_it_exits(self):
        self.scenario({'*.dwarf.*': {'detached': True, 'sleep': 3}})
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assert_reaped_and_listed(self.detached())

    def test_the_kill_switch_leaves_it_running(self):
        for name, extra in (('switch', {'FORGE_ORPHAN_GUARD': 'off'}),):
            with self.subTest(name):
                self.scenario({'*.dwarf.*': {'background': True}})
                Path(str(self.root / 'scenario.json') + '.bgpid').unlink(missing_ok=True)
                env = dict(self.env, **extra)
                result = self.dispatch('dwarf', 'sol', env=env)
                self.assertEqual(result.returncode, 0, result.stdout)
                pid = self.background()
                self.assertTrue(alive(pid), name)
                self.assertFalse((self.run_dir / 'dwarf.orphans').exists())
                os.kill(pid, signal.SIGKILL)

    def test_no_orphans_file_when_nothing_was_left(self):
        result = self.dispatch('dwarf', 'sol')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertFalse((self.run_dir / 'dwarf.orphans').exists())

    def test_stale_orphans_file_is_cleared(self):
        self.run_dir.mkdir()
        (self.run_dir / 'dwarf.orphans').write_text('123\told\n')
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 0)
        self.assertFalse((self.run_dir / 'dwarf.orphans').exists())

    def test_timeout_takes_the_whole_group_down(self):
        # A harness that hangs after forking a grandchild through a shell: the grandchild is
        # not a child of the harness, so only a group signal reaches it.
        pidfile = self.root / 'grandchild.pid'
        hanger = self.bin / 'codex'
        hanger.write_text('#!/usr/bin/env python3\n'
                          'import os, subprocess, sys, time\n'
                          "if '--help' in sys.argv: print(%r); sys.exit()\n"
                          'sys.stdin.read()\n'
                          "subprocess.Popen(['/bin/sh', '-c', 'sleep 120 & echo $! > ' + os.environ['GRANDCHILD']])\n"
                          'time.sleep(120)\n' % HELP)
        hanger.chmod(0o755)
        env = dict(self.env, GRANDCHILD=str(pidfile))
        result = self.dispatch('dwarf', 'sol', '--timeout', '1', env=env)
        self.assertEqual(result.returncode, 7, result.stdout)
        self.assertTrue(wait_until(pidfile.exists, 5))
        pid = int(pidfile.read_text())
        self.addCleanup(lambda: alive(pid) and os.kill(pid, signal.SIGKILL))
        self.assertTrue(wait_until(lambda: not alive(pid), 5), 'grandchild survived the timeout')

    def test_harness_runs_in_its_own_session_with_an_unchanged_pid(self):
        probe = self.bin / 'codex'
        record = self.root / 'ids'
        probe.write_text('#!/usr/bin/env python3\n'
                         'import os, sys\n'
                         "if '--help' in sys.argv: print(%r); sys.exit()\n"
                         'sys.stdin.read()\n'
                         "open(os.environ['IDS'], 'w').write('%%d %%d %%d' %% (os.getpid(), os.getpgrp(), os.getsid(0)))\n"
                         "a = sys.argv\n"
                         "open(a[a.index('-o') + 1], 'w').write('ok')\n" % HELP)
        probe.chmod(0o755)
        for guard, expect_own in (('on', True), ('off', False)):
            with self.subTest(guard=guard):
                env = dict(self.env, IDS=str(record), FORGE_ORPHAN_GUARD=guard)
                self.assertEqual(self.dispatch('dwarf', 'sol', env=env).returncode, 0)
                pid, pgid, sid = map(int, record.read_text().split())
                self.assertEqual(pid == pgid == sid, expect_own, (pid, pgid, sid))


class GuardFailureTests(DispatchBase):
    """A broken guard must cost nothing: same output, same exit code."""

    def skill_copy(self, guard_source):
        skill = self.root / 'skill'
        shutil.copytree(ROOT / 'scripts', skill / 'scripts', ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copy(ROOT / 'registry.tsv', skill / 'registry.tsv')
        (skill / 'scripts' / 'forge-guard.py').write_text(guard_source)
        return skill / 'scripts' / 'forge-dispatch.sh'

    def run_copy(self, script):
        return subprocess.run(['bash', str(script), 'dwarf', 'sol', '--repo', str(self.repo), '--run-dir', str(self.run_dir),
                               '--prompt-file', str(self.prompt)], cwd=self.repo, env=self.env, text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)

    def test_helper_that_cannot_start_falls_back_to_direct_exec(self):
        result = self.run_copy(self.skill_copy('this is not python(\n'))
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')

    def test_reaper_that_crashes_does_not_change_the_exit_code(self):
        stub = ('import os, sys\n'
                "if sys.argv[1] == 'ping': print('ok')\n"
                "elif sys.argv[1] == 'session': os.setsid(); os.execvp(sys.argv[3], sys.argv[3:])\n"
                "else: sys.stderr.write('boom\\n'); sys.exit(1)\n")
        result = self.run_copy(self.skill_copy(stub))
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertFalse((self.run_dir / 'dwarf.orphans').exists())


class FastTierTests(DispatchBase):
    """--service-tier fast: the argv it adds, the harnesses that refuse it, and a slower run's note."""

    SESSION = 'abcd1234-ef56-7890-abcd-ef1234567890'
    FIXTURES = ROOT / 'tests' / 'fixtures' / 'fast_tier'
    # (harness, spec) for those that have no per-invocation fast tier.
    REFUSED = (
        ('openclaude', 'sol:high:openclaude'),
        ('opencode', 'sol:high:opencode'),
        ('antigravity', 'opus-4.6::antigravity'),
        ('grok', 'grok:high'),
        ('pi', 'opus:high:pi'),
        ('kimi', 'kimi:high:kimi'),
    )

    def argv(self, role='dwarf'):
        return shlex.split(self.read(role + '.cmd'))

    def doctor(self, *args):
        return subprocess.run(
            ['bash', str(DISPATCH), 'doctor', '--spec', *map(str, args)],
            cwd=self.repo, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)

    def refusal(self, harness, role):
        return ('forge: %s has no per-invocation fast tier (#68); drop the fast tier for the %s role '
                'or pick a codex or claude spec' % (harness, role))

    def without_tier(self, argv):
        out, i = [], 0
        while i < len(argv):
            if argv[i] == '-c' and i + 1 < len(argv) and argv[i + 1] == 'service_tier=fast':
                i += 2
                continue
            if argv[i] == '--fast-mode' and i + 1 < len(argv) and argv[i + 1] == 'on':
                i += 2
                continue
            out.append(argv[i])
            i += 1
        return out

    def resolved_without_duration(self, role):
        return {k: v for k, v in self.kv(role + '.resolved').items() if k != 'duration_s'}

    def test_without_the_option_the_command_resolved_and_exit_stay(self):
        # Pinned to the argv a dispatch builds today. A fast dispatch may add only its own flag.
        codex = [
            'codex', 'exec', '--json', '-m', 'gpt-6.2-sol', '-C', str(self.repo), '--skip-git-repo-check',
            '-o', str(self.run_dir / 'dwarf.last'), '-c', 'model_reasoning_effort=medium', '--approve-for-me', '-',
        ]
        claude = [
            'claude', '-p', '--model', 'claude-opus-5-6', '--add-dir', str(self.run_dir), '--output-format', 'stream-json',
            '--verbose', '--effort', 'medium', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash', 'Read',
        ]
        cases = (
            ('dwarf', 'sol', [], 'codex', codex),
            ('qa', 'sol', ['--native-review'], 'codex', None),
            ('qa', 'sol:high', ['--continue-session', self.SESSION], 'codex', None),
            ('dwarf', 'opus', [], 'claude', claude),
            ('qa', 'opus', ['--continue-session', self.SESSION], 'claude', None),
            ('dwarf', 'opus', ['--continue-session', self.SESSION], 'claude', None),
        )
        for role, spec, extra, harness, pinned in cases:
            with self.subTest(role=role, spec=spec, extra=extra):
                plain = self.dispatch(role, spec, *extra)
                self.assertEqual(plain.returncode, 0, plain.stdout)
                plain_argv = read_only_codex(self.run_dir, self.argv(role), role)[0]
                plain_fields = self.resolved_without_duration(role)
                self.assertNotIn('service_tier=fast', plain_argv)
                self.assertNotIn('--fast-mode', plain_argv)
                self.assertNotIn('service_tier', plain_fields)
                if pinned is not None:
                    self.assertEqual(plain_argv, pinned)
                fast = self.dispatch(role, spec, *extra, '--service-tier', 'fast')
                self.assertEqual(fast.returncode, plain.returncode, fast.stdout)
                fast_argv = read_only_codex(self.run_dir, self.argv(role), role)[0]
                self.assertEqual(self.without_tier(fast_argv), plain_argv)
                self.assertNotEqual(fast_argv, plain_argv)
                if harness == 'codex':
                    effort = next(i for i, arg in enumerate(fast_argv) if arg.startswith('model_reasoning_effort='))
                    self.assertEqual(fast_argv[effort + 1:effort + 3], ['-c', 'service_tier=fast'])
                else:
                    effort = fast_argv.index('--effort')
                    self.assertEqual(fast_argv[effort + 2:effort + 4], ['--fast-mode', 'on'])
                fast_fields = self.resolved_without_duration(role)
                self.assertEqual(fast_fields.pop('service_tier'), 'fast')
                self.assertEqual(fast_fields, plain_fields)

    def test_anything_but_fast_is_a_usage_error(self):
        for args in (('--service-tier', 'turbo'), ('--service-tier', ''), ('--service-tier',)):
            with self.subTest(args=args):
                result = self.dispatch('dwarf', 'sol', *args)
                self.assertEqual(result.returncode, 2, result.stdout)
                self.assertIn('--service-tier', result.stdout)
        self.assertEqual(self.calls(), [])
        self.assertFalse((self.root / 'capabilities').exists())

    def test_a_fast_tier_on_a_harness_without_one_is_refused_before_it_runs(self):
        # The binaries are not installed. Preflight would be "not installed"; the refusal is the tier.
        for harness, spec in self.REFUSED:
            with self.subTest(harness=harness, where='dispatch'):
                result = self.dispatch('dwarf', spec, '--service-tier', 'fast')
                self.assertEqual(result.returncode, 3, result.stdout)
                self.assertIn(self.refusal(harness, 'dwarf'), result.stdout)
            with self.subTest(harness=harness, where='doctor'):
                result = self.doctor(spec, '--role', 'qa', '--service-tier', 'fast')
                self.assertEqual(result.returncode, 3, result.stdout)
                self.assertIn(self.refusal(harness, 'qa'), result.stdout)
                self.assertNotIn('service_tier=fast', result.stdout)
        self.assertEqual(self.calls(), [])
        self.assertFalse((self.root / 'capabilities').exists())
        self.assertFalse((self.run_dir / 'attempts').exists())

    def test_doctor_accepts_codex_and_claude_and_records_the_tier(self):
        for spec, harness in (('sol', 'codex'), ('opus', 'claude')):
            with self.subTest(spec=spec):
                result = self.doctor(spec, '--service-tier', 'fast')
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertIn('service_tier=fast', result.stdout)
                self.assertIn('harness=%s' % harness, result.stdout)
                self.assertIn('offline preflight passed', result.stdout)
        plain = self.doctor('opus')
        self.assertEqual(plain.returncode, 0, plain.stdout)
        self.assertNotIn('service_tier', plain.stdout)
        self.assertEqual(self.calls(), [])

    def test_claude_hidden_fast_mode_passes_preflight_and_another_flag_still_fails(self):
        result = self.dispatch('dwarf', 'opus', '--service-tier', 'fast')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('--fast-mode', self.argv())
        self.assertEqual(self.argv()[self.argv().index('--fast-mode') + 1], 'on')
        self.assertNotIn('does not advertise', result.stdout)

        # Every recipe flag except --verbose, and still no --fast-mode. The miss that fails is --verbose.
        help_text = HELP.replace(' --verbose', '')
        self.assertNotIn('--verbose', help_text)
        self.assertNotIn('--fast-mode', help_text)
        (self.bin / 'claude').write_text(
            '#!/bin/sh\n'
            'case " $* " in\n'
            '  *" --help "*) cat <<\'EOF\'\n' + help_text + '\nEOF\nexit 0 ;;\n'
            'esac\n'
            'echo ran\n')
        (self.bin / 'claude').chmod(0o755)
        result = self.dispatch('qa', 'opus', '--service-tier', 'fast')
        self.assertEqual(result.returncode, 3, result.stdout)
        self.assertIn('does not advertise required flag --verbose', result.stdout)
        self.assertNotIn('required flag --fast-mode', result.stdout)
        self.assertNotIn('\nran', result.stdout)
        self.assertEqual(self.calls(), ['dwarf'])

    def test_a_fast_request_that_ran_slower_prints_one_note_and_keeps_its_exit(self):
        log = (self.FIXTURES / 'claude-fast-flag-extra-usage-off.jsonl').read_text()
        note = 'forge: claude ran at standard speed: fast mode is unavailable (extra_usage_disabled)'
        self.scenario({'*.dwarf.*': {'stdout': log, 'no_edit': True}})
        result = self.dispatch('dwarf', 'opus', '--service-tier', 'fast')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(result.stdout.count(note), 1)
        self.assertEqual(self.kv('dwarf.resolved')['service_tier'], 'fast')
        metrics = json.loads((self.attempt('dwarf') / 'metrics.json').read_text())
        self.assertEqual((metrics['service_tier'], metrics['speed'], metrics['speed_reason']),
                         ('fast', 'standard', 'extra_usage_disabled'))

        self.scenario({'*.dwarf.*': {'stdout': log, 'no_edit': True}})
        plain = self.dispatch('dwarf', 'opus')
        self.assertEqual(plain.returncode, 0, plain.stdout)
        self.assertNotIn('ran at standard speed', plain.stdout)
        self.assertNotIn('service_tier', self.kv('dwarf.resolved'))
        metrics = json.loads((self.attempt('dwarf') / 'metrics.json').read_text())
        self.assertIsNone(metrics['service_tier'])
        self.assertEqual((metrics['speed'], metrics['speed_reason']), ('standard', 'extra_usage_disabled'))

        self.scenario({'*.dwarf.*': {'stdout': log, 'no_edit': True, 'rc': 1}})
        failed = self.dispatch('dwarf', 'opus', '--service-tier', 'fast')
        self.assertEqual(failed.returncode, 4, failed.stdout)
        self.assertEqual(failed.stdout.count(note), 1)


def read_only_codex(run_dir, argv, role):
    """The codex read-only tail (#148): the sandbox, then a profile writing only the role's temp dir.
    Returns argv with that dir's random suffix replaced by XXXXXX, and the dir it named."""
    prefix = str(run_dir / ('.%s-tmp.' % role))
    found = [a for a in argv if a.startswith('permissions.forge-read-only.filesystem=')]
    tmp = found[0].split('"')[5] if found else None
    norm = [a.replace(tmp, prefix + 'XXXXXX') if tmp else a for a in argv]
    return norm, tmp


def read_only_tail(run_dir, role):
    return ['-c', 'sandbox_mode="read-only"', '-c', 'approval_policy="never"', '-c', 'default_permissions="forge-read-only"',
            '-c', 'permissions.forge-read-only.filesystem={"/"="read", "%s"="write"}'
            % (str(run_dir / ('.%s-tmp.' % role)) + 'XXXXXX')]


class SideRoleTests(DispatchBase):
    """`side` is a read-only dispatch, default effort low, refused when the role is unknown."""

    def argv(self, role='side'):
        return shlex.split(self.read(role + '.cmd'))

    def test_codex_and_claude_are_read_only_at_effort_low(self):
        codex = [
            'codex', 'exec', '--json', '-m', 'gpt-6.2-sol', '-C', str(self.repo), '--skip-git-repo-check',
            '-o', str(self.run_dir / 'side.last'), '-c', 'model_reasoning_effort=low',
            *read_only_tail(self.run_dir, 'side'), '-',
        ]
        claude = [
            'claude', '-p', '--model', 'claude-opus-5-6', '--add-dir', str(self.run_dir), '--output-format', 'stream-json',
            '--verbose', '--effort', 'low', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash', 'Read',
            '--disallowed-tools', 'Edit,Write,NotebookEdit',
        ]
        for spec, pinned in (('sol', codex), ('opus', claude)):
            with self.subTest(spec=spec):
                result = self.dispatch('side', spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(read_only_codex(self.run_dir, self.argv(), 'side')[0], pinned)
                self.assertEqual(self.kv('side.resolved')['role'], 'side')
                self.assertEqual(self.kv('side.resolved')['effort'], 'low')
                self.assertTrue((self.run_dir / 'side.log').is_file())
                self.assertTrue((self.run_dir / 'side.last').is_file())
                attempt = self.attempt('side')
                self.assertEqual(json.loads((attempt / 'metrics.json').read_text())['role'], 'side')
                self.assertFalse((self.repo / 'change.txt').exists())
        # An explicit effort still wins, and the dispatch stays read-only.
        result = self.dispatch('side', 'sol:high', '--dry-run')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.kv('side.resolved')['effort'], 'high')
        self.assertIn('sandbox_mode="read-only"', self.argv())
        self.assertNotIn('--approve-for-me', self.argv())

    def test_a_read_only_role_gets_its_own_temp_dir_and_the_implementer_does_not(self):
        # #148: a test runner needs a writable temp dir, and a read-only sandbox gives none. The
        # role's TMPDIR is a dir of its own in the run dir (outside the repository), writable in
        # codex's profile, and gone when the dispatch ends. An implementer keeps the caller's.
        tmps = self.root / 'tmps'
        self.env['TMPS'] = str(tmps)
        caller = self.env.get('TMPDIR', '')
        for role, spec in (('qa', 'sol'), ('qa', 'opus'), ('side', 'sol'), ('dwarf', 'sol')):
            with self.subTest(role=role, spec=spec):
                tmps.write_text('')
                result = self.dispatch(role, spec)
                self.assertEqual(result.returncode, 0, result.stdout)
                [line] = tmps.read_text().split('\n')[:1]
                seen, existed = line.rsplit(' ', 2)[1:]
                if role == 'dwarf':
                    self.assertEqual(seen, caller)
                    continue
                self.assertTrue(seen.startswith(str(self.run_dir / ('.%s-tmp.' % role))), seen)
                self.assertEqual(existed, 'True')
                self.assertFalse(Path(seen).exists(), 'the temp dir outlived the dispatch')
                self.assertFalse(str(seen).startswith(str(self.repo)))
                if spec == 'sol':
                    _norm, named = read_only_codex(self.run_dir, self.argv(role), role)
                    self.assertEqual(named, seen)

    def test_every_other_harness_is_read_only(self):
        # opencode has no effort ladder and antigravity's opus row has no effort dial,
        # so both keep the harness default. The permission flag is what this checks.
        cases = (
            ('sol::openclaude', '--disallowed-tools', 'Edit,Write,NotebookEdit', 'low'),
            ('sol::opencode', '--agent', 'plan', '<harness default>'),
            ('opus-4.6::antigravity', '--mode', 'plan', '<harness default>'),
            ('grok', '--reasoning-effort', 'low', 'low'),
        )
        for spec, flag, value, effort in cases:
            with self.subTest(spec=spec):
                result = self.dispatch('side', spec, '--dry-run')
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv()
                self.assertEqual(argv[argv.index(flag) + 1], value)
                self.assertEqual(self.kv('side.resolved')['effort'], effort)
        grok = self.argv()
        self.assertEqual(grok[grok.index('--deny') + 1:grok.index('--deny') + 4], ['Edit', '--deny', 'Write'])

    def test_doctor_accepts_side(self):
        result = subprocess.run(
            ['bash', str(DISPATCH), 'doctor', '--spec', 'sol', '--role', 'side'],
            cwd=self.repo, env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('role=side', result.stdout)
        self.assertIn('effort=low', result.stdout)
        self.assertIn('offline preflight passed', result.stdout)
        self.assertEqual(self.calls(), [])

    def test_an_unknown_role_is_still_refused(self):
        result = self.dispatch('wizard', 'sol')
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn("unknown role 'wizard'", result.stdout)
        self.assertFalse((self.run_dir / 'attempts').exists())
        self.assertEqual(self.calls(), [])



class SessionToolsTests(DispatchBase):
    """A claude session forge dispatches carries only the tools a worker uses (docs/bench-loop.md)."""
    LEAN = 'Bash,Read,Edit,Write,Glob,Grep,NotebookEdit,ToolSearch'

    def argv(self, role):
        return shlex.split(self.read(role + '.cmd'))

    def advertise(self, name='claude'):
        # The fixture's CLI does not list --tools, as an old one; this one does.
        cli = self.bin / name
        text = (self.bin / 'claude').read_text()
        cli.write_text(text.replace("print('--resume ", "print('--resume --tools ", 1))
        cli.chmod(0o755)
        self.assertIn('--resume --tools ', cli.read_text())

    def test_every_role_gets_the_lean_set_and_a_read_only_one_still_loses_the_edit_tools(self):
        self.advertise()
        for role in ('dwarf', 'qa', 'planner', 'side'):
            with self.subTest(role=role):
                result = self.dispatch(role, 'opus')
                self.assertEqual(result.returncode, 0, result.stdout)
                argv = self.argv(role)
                self.assertEqual(argv[argv.index('--tools') + 1], self.LEAN)
                self.assertTrue(argv[argv.index('--tools') + 2].startswith('--'), argv)   # variadic: a flag follows
                self.assertEqual(self.kv(role + '.resolved')['session_tools'], 'lean')
                self.assertEqual('--disallowed-tools' in argv, role != 'dwarf')

    def test_a_repository_with_skills_of_its_own_keeps_the_skill_tool(self):
        self.advertise()
        self.repo = self.repo.rename(self.root / 'shop [new]')   # a pattern, to a shell that looks for files
        skills = self.repo / '.claude/skills'
        skills.mkdir(parents=True)
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 0)
        self.assertEqual(self.argv('dwarf')[self.argv('dwarf').index('--tools') + 1], self.LEAN)     # an empty folder
        (skills / 'migrations').mkdir(); (skills / 'migrations/SKILL.md').write_text('---\nname: migrations\n---\n')
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 0)
        self.assertEqual(self.argv('dwarf')[self.argv('dwarf').index('--tools') + 1], self.LEAN + ',Skill')

    def test_full_keeps_the_whole_set_and_any_other_value_is_a_usage_error(self):
        self.advertise()
        self.env['FORGE_SESSION_TOOLS'] = 'full'
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 0)
        self.assertNotIn('--tools', self.argv('dwarf'))
        self.assertNotIn('session_tools', self.kv('dwarf.resolved'))
        self.env['FORGE_SESSION_TOOLS'] = 'some'
        result = self.dispatch('dwarf', 'opus')
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn('FORGE_SESSION_TOOLS must be lean or full', result.stdout)

    def test_a_cli_that_does_not_list_the_flag_and_another_harness_run_as_before(self):
        self.assertEqual(self.dispatch('dwarf', 'opus').returncode, 0)
        self.assertNotIn('--tools', self.argv('dwarf'))
        self.assertEqual(self.dispatch('dwarf', 'sol').returncode, 0)
        self.assertNotIn('--tools', self.argv('dwarf'))


class CacheLifetimeTests(DispatchBase):
    """A claude session forge dispatches writes its prompt cache for five minutes, unless somebody chose (docs/bench-loop.md)."""
    CHOICES = ('CLAUDE_CODE_PROMPT_CACHE_TTL', 'ENABLE_PROMPT_CACHING_1H', 'FORCE_PROMPT_CACHING_5M', 'FORGE_CACHE_TTL')

    def setUp(self):
        super().setUp()
        self.seen = self.root / 'ttl'
        for name in self.CHOICES:
            self.env.pop(name, None)
        for name in ('claude', 'codex'):
            cli = self.bin / name
            text = cli.read_text()
            head, body = text.split('\n', 1)
            cli.write_text(head + '\nimport os as _os\nopen(%r, "w").write(str(_os.environ.get("CLAUDE_CODE_PROMPT_CACHE_TTL")))\n' % str(self.seen) + body)
            cli.chmod(0o755)

    def lifetime(self, role, spec, *args):
        result = self.dispatch(role, spec, *args)
        self.assertEqual(result.returncode, 0, result.stdout)
        return self.seen.read_text(), self.kv(role + '.resolved').get('cache_ttl')

    def test_every_role_gets_five_minutes_and_the_chat_does_not(self):
        for role in ('dwarf', 'qa', 'planner', 'side'):
            with self.subTest(role=role):
                self.assertEqual(self.lifetime(role, 'opus'), ('5m', '5m'))
        self.assertEqual(self.lifetime('side', 'opus', '--stream'), ('None', None))
        self.assertEqual(self.lifetime('dwarf', 'sol'), ('None', None))

    def test_a_lifetime_chosen_in_the_environment_stays(self):
        self.env['CLAUDE_CODE_PROMPT_CACHE_TTL'] = '1h'
        self.assertEqual(self.lifetime('dwarf', 'opus'), ('1h', None))
        del self.env['CLAUDE_CODE_PROMPT_CACHE_TTL']
        self.env['ENABLE_PROMPT_CACHING_1H'] = '1'
        self.assertEqual(self.lifetime('dwarf', 'opus'), ('None', None))
        self.env['FORGE_CACHE_TTL'] = '5m'      # said for forge, so it wins
        self.assertEqual(self.lifetime('dwarf', 'opus'), ('5m', '5m'))

    def test_forge_cache_ttl_takes_1h_and_cli_and_nothing_else(self):
        self.env['FORGE_CACHE_TTL'] = '1h'
        self.assertEqual(self.lifetime('qa', 'opus'), ('1h', '1h'))
        self.env['FORGE_CACHE_TTL'] = 'cli'
        self.assertEqual(self.lifetime('qa', 'opus'), ('None', None))
        self.env['FORGE_CACHE_TTL'] = '10m'
        result = self.dispatch('qa', 'opus')
        self.assertEqual(result.returncode, 2, result.stdout)
        self.assertIn('FORGE_CACHE_TTL must be 5m, 1h or cli', result.stdout)


class CommandInputTests(DispatchBase):
    """A command that reads its input beside a heredoc gets an end, not a wait until its time limit (docs/bench-loop.md)."""
    FILE = ROOT / 'scripts' / 'forge-agent-shell.sh'

    def setUp(self):
        super().setUp()
        self.seen = self.root / 'env-file'
        self.env.pop('CLAUDE_ENV_FILE', None)
        for name in ('claude', 'codex'):
            cli = self.bin / name
            head, body = cli.read_text().split('\n', 1)
            cli.write_text(head + '\nimport os as _os\nopen(%r, "w").write(_os.environ.get("CLAUDE_ENV_FILE", ""))\n' % str(self.seen) + body)
            cli.chmod(0o755)

    def env_file(self, role, spec):
        result = self.dispatch(role, spec)
        self.assertEqual(result.returncode, 0, result.stdout)
        return self.seen.read_text()

    def test_every_claude_role_gets_the_file_and_a_chosen_one_stays(self):
        ours = '' if os.name == 'nt' else str(self.FILE)
        for role in ('dwarf', 'qa', 'planner'):
            with self.subTest(role=role):
                self.assertEqual(self.env_file(role, 'opus'), ours)
        self.assertEqual(self.env_file('dwarf', 'sol'), '')
        self.env['CLAUDE_ENV_FILE'] = '/their/own.sh'
        self.assertEqual(self.env_file('dwarf', 'opus'), '/their/own.sh')

    def test_a_stray_cat_beside_a_heredoc_ends_at_once(self):
        # The input is a pipe that stays open and empty, as the CLI leaves it for a command with a heredoc.
        command = '. "$1" && cat > "$2"; cat > "$3" <<\'EOF\'\nkept\nEOF\necho "ran on"'
        stray, kept = self.root / 'stray', self.root / 'kept'
        with subprocess.Popen(['bash', '-c', command, 'bash', self.FILE.as_posix(), stray.as_posix(), kept.as_posix()],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as shell:
            try:
                self.assertEqual(shell.wait(timeout=20), 0)
                self.assertEqual(shell.stdout.read(), 'ran on\n')
            finally:
                shell.kill()
        self.assertEqual((stray.read_text(), kept.read_text()), ('', 'kept\n'))


class ImageTests(DispatchBase):
    """--image (#272): a UI task's captures go to a codex reviewer that advertises the flag; nothing else changes."""

    def setUp(self):
        super().setUp()
        self.image = self.root / 'after.png'
        self.image.write_bytes(b'\x89PNG\r\n\x1a\nimage')

    def codex_with_image_flag(self):
        cli = self.bin / 'codex'
        cli.write_text(fixtures.FAKE.replace('--approve-for-me --base', '--approve-for-me --image --base'))
        cli.chmod(0o755)

    def test_a_codex_reviewer_gets_each_image_before_its_other_options(self):
        self.codex_with_image_flag()
        result = self.dispatch('qa', 'sol', '--image', self.image, '--image', self.image)
        self.assertEqual(result.returncode, 0, result.stdout)
        cmd = self.read('qa.cmd')
        self.assertIn(f'codex exec --image {self.image} --image {self.image} --json', cmd)
        self.assertEqual(self.kv('qa.resolved')['images'], '2')

    def test_a_codex_without_the_flag_reads_the_files_instead(self):
        result = self.dispatch('qa', 'sol', '--image', self.image)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('does not advertise --image', result.stdout)
        self.assertNotIn('--image', self.read('qa.cmd'))
        self.assertNotIn('images', self.kv('qa.resolved'))

    def test_other_harnesses_and_missing_files(self):
        result = self.dispatch('qa', 'opus', '--image', self.image)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertNotIn('--image', self.read('qa.cmd'))
        missing = self.dispatch('qa', 'sol', '--image', self.root / 'nope.png')
        self.assertEqual(missing.returncode, 2, missing.stdout)
        self.assertIn('--image needs an image file', missing.stdout)

if __name__ == '__main__':
    unittest.main()
