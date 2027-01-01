"""pi and Kimi Code behind forge-dispatch.sh, and the program that stands between (scripts/forge-stream.py).

The CLIs are small fakes that print what the real ones print (pi 1.12.0, Kimi Code 2.12.0) on a PATH of the test's
own, so nothing here reaches a provider. None of test_forge's fixtures, so that this runs on native Windows too.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = ROOT / 'scripts'
if str(SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SCRIPTS))

import forge_proc  # noqa: E402

STREAM = SCRIPTS / 'forge-stream.py'
SESSION = 'session_4827db83-7562-4118-87e5-ed1ce4d2a553'
FLAGS = {'pi': '--mode --no-session --model --thinking --exclude-tools --no-skills --skill --extension --tools --no-mcp',
         'kimi': '--model --output-format --add-dir --agent-file --skills-dir -p --stdin',
         # for test_copilot_qwen_vibe.py
         'copilot': '--model --output-format --no-ask-user --usage-output-file --reasoning-effort --add-dir --allow-all '
                    '--allow-all-tools --allow-all-paths --excluded-tools --available-tools --allow-tool --additional-mcp-config',
         'qwen': '--model --output-format --add-dir --approval-mode --exclude-tools --mcp-config',
         'vibe': '--model --output --output-dir --add-dir --thinking --approval-policy --auto-approve --trust '
                 '--disabled-tools --enabled-tools --prompt-file'}

# One fake for all of them: the file PLAY says what it does, and in the file SEEN it says what it got.
FAKE = r'''import json, os, sys, time
args = sys.argv[1:]
if '--help' in args:
    print(%(flags)r); sys.exit(0)
play = json.load(open(os.environ['PLAY'])) if os.environ.get('PLAY') else {}
with open(os.environ['SEEN'], 'w') as f:
    json.dump({'args': args, 'stdin': sys.stdin.read(), 'cwd': os.getcwd(), 'pid': os.getpid(),
               'env': {k: v for k, v in os.environ.items() if k.startswith(('KIMI_', 'COPILOT_', 'QWEN_', 'VIBE_'))},
               'settings': open(os.environ['QWEN_CODE_SYSTEM_SETTINGS_PATH']).read() if 'QWEN_CODE_SYSTEM_SETTINGS_PATH' in os.environ else None}, f)
for flag, name, left in play.get('leaves', []):
    at = args[args.index(flag) + 1]
    if name:
        os.makedirs(at); at = os.path.join(at, name)
    json.dump(left, open(at, 'w'))
if play.get('writes'):
    open(play['writes'], 'w').write('implemented\n')
for line in play.get('stderr', []):
    print(line, file=sys.stderr, flush=True)
for event in play.get('events', []):
    print(event if isinstance(event, str) else json.dumps(event, separators=(',', ':')), flush=True)
time.sleep(play.get('sleep', 0))
sys.exit(play.get('rc', 0))
'''


def pi(text='', **more):
    message = dict({'role': 'assistant', 'content': [{'type': 'text', 'text': text, 'textSignature': 'SIGNATURE'}],
                    'model': 'claude-opus-5-6', 'stopReason': 'stop',
                    'usage': {'input': 3, 'output': 4, 'cacheRead': 10, 'cacheWrite': 2}}, **more)
    return [{'type': 'message_start', 'message': dict(message, content=[])},
            {'type': 'message_update', 'message': message, 'assistantMessageEvent': {'delta': 'REPEATED'}},
            {'type': 'message_end', 'message': message}]


KIMI = [{'role': 'meta', 'type': 'system.version', 'version': '2.12.0'}, {'role': 'assistant', 'content': 'implemented'},
        {'role': 'meta', 'type': 'session.resume_hint', 'session_id': SESSION}]


def until(check, seconds=30):
    late = time.monotonic() + seconds
    while not (said := check()) and time.monotonic() < late:
        time.sleep(0.05)
    return said


class PiKimiBase(unittest.TestCase):
    def setUp(self):
        # Windows deletes no file that a process which was just ended has not let go of yet
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        self.root = Path(folder).resolve()
        self.repo, self.run_dir, self.bin = self.root / 'repo', self.root / 'run', self.root / 'bin'
        for folder in (self.repo, self.bin):
            folder.mkdir()
        for name in FLAGS:
            self.fake(name)
        self.env = dict(os.environ, PATH=str(self.bin) + os.pathsep + os.environ['PATH'], SEEN=str(self.root / 'seen.json'),
                        KIMI_CODE_HOME=str(self.root / 'kimi'), FORGE_DATA_HOME=str(self.root / 'data'),
                        XDG_CONFIG_HOME=str(self.root / 'config'), FORGE_CAPABILITY_CACHE=str(self.root / 'capabilities'),
                        FORGE_MEMORY='off', FORGE_RIPWIRE='off', FORGE_JEV='off', GIT_AUTHOR_NAME='test', GIT_AUTHOR_EMAIL='test@test',
                        GIT_COMMITTER_NAME='test', GIT_COMMITTER_EMAIL='test@test', PYTHONUTF8='1')
        for name in ('KIMI_DISABLE_CRON', 'KIMI_MODEL_THINKING_EFFORT', 'FORGE_TIMEOUT', 'PLAY',
                     'QWEN_CODE_SYSTEM_SETTINGS_PATH', 'COPILOT_SKILLS_DIRS'):
            self.env.pop(name, None)
        self.prompt = self.root / 'prompt.md'
        self.prompt.write_text('Implement change. REQUIREMENT_SENTINEL\n')
        (self.repo / 'base.txt').write_text('base\n')
        for args in (['init', '-q'], ['add', '.'], ['commit', '-qm', 'first']):
            subprocess.run(['git', *args], cwd=self.repo, env=self.env, check=True)

    def fake(self, name) -> Path:
        """The CLI as npm installs it: a small script that starts the program."""
        program = self.bin / (name + '.py')
        program.write_text(FAKE % {'flags': FLAGS[name]})
        if forge_proc.IS_WINDOWS:
            starts = self.bin / (name + '.cmd')
            starts.write_text(f'@"{sys.executable}" "{program}" %*\n')
        else:
            starts = self.bin / name
            starts.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{program}" "$@"\n')
            starts.chmod(0o755)
        return starts

    def play(self, **what):
        (self.root / 'play.json').write_text(json.dumps(what))
        self.env['PLAY'] = str(self.root / 'play.json')

    def seen(self):
        return json.loads((self.root / 'seen.json').read_text())

    def forge(self, *args, timeout=120):
        return subprocess.run(forge_proc.bash_cmd(SCRIPTS / 'forge-dispatch.sh', *args), cwd=self.repo, env=self.env, text=True,
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)

    def dispatch(self, role, spec, *args, **kw):
        return self.forge(role, spec, '--repo', self.repo, '--run-dir', self.run_dir, '--prompt-file', self.prompt, *args, **kw)

    def read(self, name):
        return (self.run_dir / name).read_text(encoding='utf-8')

    def kv(self, name):
        return dict(line.split('=', 1) for line in self.read(name).splitlines() if '=' in line)

    def gone(self, pid) -> bool:
        return until(lambda: not forge_proc.pid_alive(pid))

    def same(self, one, other):
        self.assertEqual(*(os.path.normcase(os.path.realpath(p)) for p in (one, other)))

    def argv(self):
        return self.seen()['args']

    def tokens(self, role='dwarf'):
        metrics = json.loads(next(self.run_dir.glob(f'attempts/{role}-*/metrics.json')).read_text())
        return metrics['input_tokens'], metrics['cached_input_tokens'], metrics['output_tokens']


class PiTests(PiKimiBase):
    def test_a_dwarf_edits_and_its_answer_and_tokens_come_from_the_events(self):
        self.play(events=[{'type': 'session', 'id': 's'}, *pi('looking'), *pi('implemented')], writes='change.txt')
        result = self.dispatch('dwarf', 'opus:high:pi')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(self.argv(), ['--mode', 'json', '--no-session', '--model', 'claude-opus-5-6', '--thinking', 'high'])
        self.assertIn('REQUIREMENT_SENTINEL', self.seen()['stdin'])
        self.same(self.seen()['cwd'], self.repo)
        self.assertEqual((self.repo / 'change.txt').read_text(), 'implemented\n')
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
        self.assertEqual(self.tokens(), (30, 20, 8))
        log = self.read('dwarf.log')
        self.assertNotIn('REPEATED', log)
        self.assertNotIn('SIGNATURE', log)

    def test_a_reviewer_has_no_edit_tools_unless_yolo(self):
        self.play(events=pi('FORGE_VERDICT: PASS'))
        self.assertEqual(self.dispatch('qa', 'opus:high:pi').returncode, 0)
        self.assertEqual(self.argv()[-2:], ['--exclude-tools', 'edit,write'])
        self.assertEqual(self.read('qa.last').strip(), 'FORGE_VERDICT: PASS')
        self.assertEqual(self.dispatch('qa', 'opus:high:pi', '--yolo').returncode, 0)
        self.assertNotIn('--exclude-tools', self.argv())

    def test_a_refusal_that_pi_exits_0_on_is_infrastructure(self):
        self.play(events=pi(stopReason='error', errorMessage='401: Invalid Authentication'))
        result = self.dispatch('dwarf', 'opus:high:pi')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assertEqual(self.kv('dwarf.infra')['class'], 'auth')

    def test_a_run_on_a_model_nobody_named_is_ended(self):
        self.play(events=pi('implemented', model='claude-opus-5-5'), sleep=100)
        result = self.dispatch('dwarf', 'opus:high:pi', timeout=90)
        self.assertEqual(result.returncode, 4, result.stdout)
        self.assertIn('pi has no model claude-opus-5-6 and would run claude-opus-5-5 instead', self.read('dwarf.log'))
        self.assertTrue(self.gone(self.seen()['pid']))

    def test_a_provider_may_be_named_with_the_model(self):
        self.play(events=pi('implemented'))
        result = self.dispatch('dwarf', 'anthropic/claude-opus-5-6:low:pi')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('anthropic/claude-opus-5-6', self.argv())

    def test_an_answer_cut_at_the_output_limit_says_so(self):
        self.play(events=pi('', stopReason='length'))
        self.assertEqual(self.dispatch('dwarf', 'opus:high:pi').returncode, 0)
        self.assertIn('output limit', self.read('dwarf.cutoff'))


class KimiTests(PiKimiBase):
    def usage(self, **counts):
        wire = self.root / 'kimi' / 'sessions' / 'project' / SESSION / 'agents' / 'main' / 'wire.jsonl'
        wire.parent.mkdir(parents=True)
        wire.write_text(''.join(json.dumps({'type': 'usage.record', 'usage': counts}) + '\n' for _ in range(2)) + '{"type":"usage.record", cut')

    def test_a_dwarf_edits_and_its_tokens_come_from_the_session(self):
        self.usage(inputOther=3, output=4, inputCacheRead=10, inputCacheCreation=2)
        self.play(events=KIMI, stderr=['{"role":"assistant","content":"printed by a command"}'], writes='change.txt')
        result = self.dispatch('dwarf', 'kimi:medium')
        self.assertEqual(result.returncode, 0, result.stdout)
        args = self.argv()
        self.same(args.pop(5), self.run_dir)
        self.assertEqual(args, ['--model', 'kimi-code/k3', '--output-format', 'stream-json', '--add-dir', '-p', '--stdin'])
        self.assertIn('REQUIREMENT_SENTINEL', self.seen()['stdin'])
        # K3 has no medium: forge lowers it and says so. There is no flag for it, so the record shows the variable.
        self.assertEqual(self.kv('dwarf.resolved')['clamped'], 'medium -> low')
        self.assertEqual({k: v for k, v in self.seen()['env'].items() if k != 'KIMI_CODE_HOME'},
                         {'KIMI_DISABLE_CRON': '1', 'KIMI_MODEL_THINKING_EFFORT': 'low'})
        self.assertRegex(self.read('dwarf.cmd'), r'^KIMI_DISABLE_CRON=1 KIMI_MODEL_THINKING_EFFORT=low (\S*/)?kimi(\.cmd)? --model ')
        self.assertEqual(self.read('dwarf.last').strip(), 'implemented')
        self.assertEqual(self.tokens(), (30, 20, 8))
        self.assertNotIn('printed by a command', self.read('dwarf.log'))

    def test_a_reviewer_is_an_agent_without_edit_tools_unless_yolo(self):
        self.play(events=[{'role': 'assistant', 'content': 'FORGE_VERDICT: PASS'}])
        self.assertEqual(self.dispatch('qa', 'kimi:high:kimi').returncode, 0)
        args = self.argv()
        agent = Path(args[args.index('--agent-file') + 1])
        self.assertEqual(agent.name, 'forge-kimi-review.md')
        front = agent.read_text().split('---')[1]
        self.assertNotRegex(front.partition('disallowedTools')[0], r'\b(Edit|Write)\b')
        self.assertEqual(self.dispatch('qa', 'kimi:high:kimi', '--yolo').returncode, 0)
        self.assertNotIn('--agent-file', self.argv())

    def test_a_reviewer_of_several_repositories_is_told_of_each(self):
        self.play(events=[{'role': 'assistant', 'content': 'FORGE_VERDICT: PASS'}])
        others = [self.root / name for name in ('web', 'my docs')]
        for folder in others:
            folder.mkdir()
        self.assertEqual(self.dispatch('qa', 'kimi:high:kimi', '--also', others[0], '--also', others[1]).returncode, 0)
        args = self.argv()
        told = [args[at + 1] for at, word in enumerate(args) if word == '--add-dir']
        self.assertEqual(len(told), 3)
        for one, other in zip(told, (self.run_dir, *others)):
            self.same(one, other)
        self.same(self.seen()['cwd'], self.repo)

    def test_the_error_it_ends_with_is_kept_and_classified(self):
        self.play(events=KIMI[:1], rc=1, stderr=['npm warn', 'error: provider.auth_error: 401 Invalid Authentication', 'See log: /x'])
        result = self.dispatch('dwarf', 'kimi:high:kimi')
        self.assertEqual(result.returncode, 8, result.stdout)
        self.assertEqual(self.kv('dwarf.infra')['class'], 'auth')
        last = json.loads(self.read('dwarf.log').splitlines()[-1])
        self.assertEqual(last, {'role': 'meta', 'type': 'forge.error',
                                'content': 'error: provider.auth_error: 401 Invalid Authentication\nSee log: /x'})

    def test_the_alias_runs_on_kimi_code_and_on_opencode_where_that_is_named(self):
        self.play(events=KIMI)
        self.assertEqual(self.dispatch('dwarf', 'kimi').returncode, 0)
        self.assertEqual((self.kv('dwarf.resolved')['harness'], self.kv('dwarf.resolved')['model']), ('kimi', 'kimi-code/k3'))
        self.assertIn('opencode', self.forge('doctor', '--spec', 'kimi:high:opencode').stdout)


class StreamTests(PiKimiBase):
    """forge-stream.py by itself."""

    def command(self, name, *own):
        return [sys.executable, str(STREAM), name, *own, '--', str(self.fake(name))]

    def run_it(self, name, *own, **what):
        self.play(**what)
        return subprocess.run(self.command(name, *own), input='', env=self.env, text=True, capture_output=True, timeout=60)

    def test_a_long_command_is_told_once(self):
        whole = 'x' * 1000
        events = [{'type': 'tool_execution_start', 'toolCallId': 'c'}]
        events += [{'type': 'tool_execution_update', 'toolCallId': 'c', 'partialResult': whole * n} for n in range(1, 60)]
        events += [{'type': 'tool_execution_end', 'toolCallId': 'c', 'toolName': 'bash', 'isError': False,
                    'result': {'content': [{'type': 'text', 'text': whole}, {'type': 'image', 'data': 'PICTURE', 'mimeType': 'image/png'}], 'details': whole}},
                   {'type': 'agent_end', 'messages': [whole]}, 'a warning of node']
        done = self.run_it('pi', events=events)
        self.assertLess(len(done.stdout), 1500)
        lines = done.stdout.splitlines()
        self.assertEqual(json.loads(lines[0])['result']['content'], [{'type': 'text', 'text': whole}, {'type': 'image', 'mimeType': 'image/png'}])
        self.assertEqual([json.loads(lines[1]), lines[2]], [{'type': 'agent_end'}, 'a warning of node'])

    def test_the_exit_code_is_the_commands(self):
        for name in FLAGS:
            with self.subTest(name):
                self.assertEqual(self.run_it(name, rc=3).returncode, 3)
        missing = subprocess.run([sys.executable, str(STREAM), 'pi', '--', str(self.root / 'none')], capture_output=True, text=True, timeout=60)
        self.assertEqual((missing.returncode, 'cannot start' in missing.stderr), (127, True))
        self.assertEqual(subprocess.run([sys.executable, str(STREAM), 'codex', '--', 'x'], capture_output=True, timeout=60).returncode, 2)

    @unittest.skipIf(os.name == 'nt', 'a TERM ends a program at once there')
    def test_a_term_goes_on_to_the_command(self):
        self.play(sleep=60)
        run = subprocess.Popen(self.command('kimi'), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, env=self.env)
        seen = self.root / 'seen.json'
        self.assertTrue(until(lambda: seen.exists() and seen.read_text().endswith('}')))
        pid = json.loads(seen.read_text())['pid']
        time.sleep(0.2)
        run.send_signal(signal.SIGTERM)
        self.assertEqual(run.wait(20), 143)
        self.assertTrue(self.gone(pid))


if __name__ == '__main__':
    unittest.main()
