"""The chat that started a run: what the run list says of it (RunSummary `origin`) and GET /api/runs/<key>/chat, which reads the
session of an agent as the talk it was (forge_ui/origins.py). The files in sessions/ are what Claude Code 2.1.358, Codex
0.180.0, Pi 1.12.0 and Kimi Code 2.12.0 wrote of short talks with a stand-in for their models, cut down to what is read here."""
import http.client
import json
import os
from pathlib import Path
import shutil
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from forge_ui import export, origins, reader, server
import run_fixture as F

SAMPLES = Path(__file__).parent / 'sessions'
CLAUDE, COMMAND = 'd0849fa6-1eef-458f-825a-d81a38dd431f', 'c8364bb8-bf0b-41b7-90cc-29441970430c'
CODEX, ASKS = '01a2cd6d-1874-76e3-91ad-2e6882839c9d', '01a2cd6e-b51a-71c2-91fe-f3d8d97067c3'
PI, KIMI = '01a2cda8-c9be-7150-a9cd-1fc60245498b', 'session_7a74729b-f5d6-4790-b5f2-fea1f0431679'
OTHER = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb'
# Who goes back in a talk with Codex gets a further file, which names the part of an earlier one that it goes on from.
ROLLOUTS = {'codex.jsonl': f'rollout-2026-12-31T18-46-48-{CODEX}.jsonl',
            'codex-2.jsonl': f'rollout-2026-12-31T18-47-36-{CODEX}_01a2cd6d-d1bb-7c02-8966-d25ccbafc967.jsonl',
            'codex-3.jsonl': f'rollout-2026-12-31T18-47-55-{CODEX}_01a2cd6e-1c15-7680-a250-e34fcd8b7377.jsonl',
            'codex-asks.jsonl': f'rollout-2026-12-31T18-48-34-{ASKS}.jsonl'}
T0 = 1798740000.0       # 2026-12-31T18:00:00Z


def stamp(at):
    return time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime(at)) + '.%03dZ' % round(at % 1 * 1000)


def told(talk):
    """The talk as (who, words, what was done), what sets a message apart from a plain one before its words."""
    out = []
    for m in talk['messages']:
        words = m['text'] if m['kind'] == 'message' else f"[{m['kind']}] {m.get('wrote') or m['text']}".strip()
        steps = [('✗ ' if s.get('error') else '') + s['text'] for s in m.get('steps', [])]
        out.append((m['role'], words, *([steps] if steps else [])))
    return out


class Home(unittest.TestCase):
    """A home folder with the sessions of both programs in it, and nothing of this machine's own."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(os.path.realpath(temp.name))
        self.home = self.base / 'home'
        self.claude, self.codex = self.home / '.claude/projects/-work-shop', self.home / '.codex/sessions/2026/12/31'
        self.data = self.base / 'data'
        env = {'HOME': str(self.home), 'USERPROFILE': str(self.home), 'FORGE_DATA_HOME': str(self.data)}
        held = {name: value for name, value in os.environ.items() if name not in origins.forge_origin.HOMES.values()}
        patcher = patch.dict(os.environ, dict(held, **env), clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)
        for kept in (origins._FILES, origins._FOUND, origins._LOOKED):
            kept.clear()

    def keep(self, *names):
        """Put samples where their program keeps them."""
        for name in names:
            path = self.codex / ROLLOUTS[name] if name in ROLLOUTS else self.claude / f"{dict([('claude.jsonl', CLAUDE)]).get(name, COMMAND)}.jsonl"
            path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(SAMPLES / name, path)

    def lines(self, path, *values):
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, 'ab') as handle:
            handle.write(b''.join(json.dumps(value).encode() + b'\n' for value in values))
        return path

    def talk(self, harness, session, starts=(('run', None),), first=None):
        return origins.talk_of(dict(kind='session', harness=harness, session=session), list(starts), first)


class ClaudeTests(Home):
    def said(self, *turns, session=OTHER, at=T0, folder='/work/shop'):
        """Lines of Claude Code's, one after the other: (type, content) or (type, content, further keys), 10 s apart."""
        out = []
        for n, (kind, content, *more) in enumerate(turns):
            line = dict(type=kind, uuid=f'{session}-{n}', parentUuid=f'{session}-{n - 1}' if n else None, timestamp=stamp(at + 10 * n), cwd=folder,
                        message=dict(role=kind, content=content, **({'model': 'claude-opus-5-6'} if kind == 'assistant' else {})))
            out.append(dict(line, **(more[0] if more else {})))
        return self.lines(self.claude / f'{session}.jsonl', *out)

    def test_a_session_is_the_talk_it_was(self):
        self.keep('claude.jsonl')
        talk = self.talk('claude', CLAUDE)
        self.assertEqual((talk['state'], talk['title'], talk['dir'], talk['there'], talk['before'], talk['after'], talk['cut']),
                         ('read', 'Dark mode for the shop', '/work/shop', False, 0, 0, False))
        self.assertEqual(told(talk), [
            ('user', 'add a dark theme to the shop'),
            ('assistant', 'The shop is **small**.\n\nI would plan it as one task.',
             ['Let me look at the shop first.', "env | grep -E '^(CLAUDE|AI_|CODEX)' | sort; pwd", 'ls']),
            # The question it asked with a tool of its own, and the answer that was picked there.
            ('assistant', 'Which look should the dark theme have?\n- **Near black**: High contrast\n- **Grey**: Softer'),
            ('user', 'Near black'),
            ('assistant', '', ['echo started; sleep 6; echo more']),
            # Here the person went back: what they had asked for while it worked, and all that came of it, is not in the talk any more.
            ('user', 'leave the footer as it is'),
            ('assistant', 'Second answer.')])
        self.assertIn('also the footer, please', (SAMPLES / 'claude.jsonl').read_text(encoding='utf-8'))
        self.assertEqual([m['n'] for m in talk['messages']], list(range(1, 8)))
        self.assertEqual(talk['messages'][1]['model'], 'claude-opus-5-6')

    def test_a_command_is_what_was_typed_and_a_summary_is_nobodys_words(self):
        self.keep('claude-command.jsonl')
        talk = self.talk('claude', COMMAND)
        self.assertEqual(talk['title'], 'Dark look')        # the name it was given, before the one Claude Code found
        self.assertEqual(told(talk), [
            ('user', '/forge add a dark theme, with "quotes"'),
            ('assistant', 'The run is **under way**.',
             ['I will start a run for this.', "echo 'run dir: /home/x/.forge/projects/shop/plan-20261231-184000'; echo ok"]),
            ('user', 'go on'),
            ('assistant', 'After the summary.')])

    def test_a_run_stands_before_what_the_agent_wrote_next(self):
        def call(n, command):
            return 'assistant', [{'type': 'tool_use', 'id': f't{n}', 'name': 'Bash', 'input': {'command': command}}]
        self.said(('user', 'page the search'), ('assistant', 'I look first.'), call(1, 'cat api.py'), call(2, 'forge run auto'),
                  ('assistant', 'It is under way.'), call(3, 'forge run show'), ('assistant', 'Done.'))
        steps = self.talk('claude', OTHER)['messages'][1]['steps']
        self.assertEqual([(step['text'], step.get('at')) for step in steps],
                         [('I look first.', T0 + 10), ('cat api.py', None), ('forge run auto', None), ('It is under way.', T0 + 40), ('forge run show', None)])
        for at, place in ((31, dict(step=3)), (5, dict(step=0)), (55, {})):     # nothing was written after the last but the answer's end
            self.assertEqual(self.talk('claude', OTHER, [('r1', T0 + at)])['starts'], [dict(run='r1', message=2, **place)])

    def test_what_a_person_did_in_between(self):
        call = [{'type': 'tool_use', 'id': 't1', 'name': 'Bash', 'input': {'command': 'rm notes.txt'}}]
        no = "The user doesn't want to proceed with this tool use. The tool use was rejected."
        with_words = no + ' To tell you how to proceed, the user said:\nleave the notes alone'
        self.said(
            ('user', 'tidy up'),
            ('assistant', call),
            ('user', [{'type': 'tool_result', 'tool_use_id': 't1', 'is_error': True, 'content': with_words}]),
            ('assistant', [{'type': 'text', 'text': 'I leave them.'}, dict(call[0], id='t2')]),
            ('user', [{'type': 'tool_result', 'tool_use_id': 't2', 'is_error': True, 'content': no}]),
            ('user', [{'type': 'text', 'text': '[Request interrupted by user for tool use]'}]),
            ('user', '<system-reminder>\nnot said by anyone\n</system-reminder>'),
            ('user', '<bash-input>git status</bash-input>'),
            ('user', '<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>'),
            ('user', 'and now?'),
            ('assistant', [{'type': 'text', 'text': 'API Error: 529 Overloaded'}], {'isApiErrorMessage': True}),
            ('user', '<task-notification>a command ended</task-notification>', {'origin': {'kind': 'task-notification'}}),
            ('assistant', [{'type': 'text', 'text': 'That command ended.'}]),
            ('user', [{'type': 'image', 'source': {}}]))
        self.assertEqual(told(self.talk('claude', OTHER)), [
            ('user', 'tidy up'),
            ('assistant', '', ['✗ rm notes.txt']),
            ('user', 'leave the notes alone'),
            ('assistant', '[stopped]', ['I leave them.', '✗ rm notes.txt']),
            ('user', '! git status'),
            ('user', 'and now?'),
            ('assistant', '[error] API Error: 529 Overloaded'),
            ('assistant', 'That command ended.'),
            ('user', '[Picture]')])

    def test_it_says_whether_the_session_is_open_now(self):
        self.said(('user', 'hello'), ('assistant', [{'type': 'text', 'text': 'Hello.'}]))
        self.assertEqual([self.talk('claude', OTHER)[key] for key in ('open', 'busy')], [None, False])      # an older one says nothing
        folder = self.home / '.claude/sessions'
        F.write(folder / '1.key', 'secret')
        self.assertIs(self.talk('claude', OTHER)['open'], False)
        for pid, status, seen in ((os.getpid(), 'busy', ('busy', True)), (os.getpid(), 'idle', ('idle', False)), (2 ** 30, 'busy', (False, False))):
            F.write(folder / '1.json', {'pid': pid, 'sessionId': OTHER, 'status': status})
            talk = self.talk('claude', OTHER)
            self.assertEqual((talk['open'], talk['busy']), seen)

    def test_nobody_can_tell_while_an_openclaude_names_a_session_that_is_not_there(self):
        kept = self.home / '.openclaude'
        self.claude = kept / 'projects/-work-shop'
        self.said(('user', 'hello'), ('assistant', [{'type': 'text', 'text': 'Hello.'}]))
        F.write(kept / 'projects/-work-other' / f'{CLAUDE}.jsonl', '')
        fresh = 'cccccccc-1111-4222-8333-bbbbbbbbbbbb'
        for pid, named, seen in ((os.getpid(), OTHER, 'idle'), (os.getpid(), fresh, None), (os.getpid(), CLAUDE, False), (2 ** 30, fresh, False)):
            F.write(kept / 'sessions/1.json', {'pid': pid, 'sessionId': named, 'status': 'idle'})
            with self.subTest(named=named, pid=pid):
                self.assertEqual(self.talk('openclaude', OTHER)['open'], seen)
        os.rename(kept, self.home / '.claude')          # Claude Code names the one that it went on with
        F.write(self.home / '.claude/sessions/1.json', {'pid': os.getpid(), 'sessionId': fresh, 'status': 'idle'})
        self.assertIs(self.talk('claude', OTHER)['open'], False)

    def test_it_is_gone_on_with_in_the_folder_it_is_kept_under(self):
        there = self.base / 'shop'
        there.mkdir()
        self.claude = self.home / '.claude/projects' / origins._project(str(there))
        self.said(('user', 'hello'), ('assistant', [{'type': 'text', 'text': 'Hello.'}], {'cwd': '/elsewhere'}), folder=str(there))
        talk = self.talk('claude', OTHER)
        self.assertEqual((talk['dir'], talk['there'], talk['title']), (str(there), True, 'hello'))

    def test_another_home_and_openclaude(self):
        self.claude = self.home / '.openclaude/projects/-work-shop'
        self.said(('user', 'hello'))
        self.assertEqual(told(self.talk('openclaude', OTHER)), [('user', 'hello')])
        self.assertEqual(self.talk('claude', OTHER)['state'], 'gone')
        os.rename(self.home / '.openclaude', self.base / 'other')
        named = dict(kind='session', harness='claude', session=OTHER, home=str(self.base / 'other'))
        self.assertEqual(told(origins.talk_of(named, [('run', None)])), [('user', 'hello')])

    def test_a_talk_that_goes_on_is_read_on(self):
        path = self.said(('user', 'one'))
        self.assertEqual(told(self.talk('claude', OTHER)), [('user', 'one')])
        whole = json.dumps(dict(type='user', uuid='b', parentUuid=f'{OTHER}-0', timestamp=stamp(T0 + 60), message=dict(role='user', content='two')))
        with open(path, 'a', encoding='utf-8') as handle:
            handle.write(whole[:50])
        self.assertEqual(told(self.talk('claude', OTHER)), [('user', 'one')])       # half a line is not read
        with open(path, 'a', encoding='utf-8') as handle:
            handle.write(whole[50:] + '\nnot json\n{"type": 5}\n[]\n')
        self.assertEqual(told(self.talk('claude', OTHER)), [('user', 'one'), ('user', 'two')])
        with open(path, 'w', encoding='utf-8') as handle:       # another one, and shorter
            handle.write('')
        self.said(('user', 'anew'))
        self.assertEqual(told(self.talk('claude', OTHER)), [('user', 'anew')])

    def test_the_end_of_a_very_long_file_is_read(self):
        self.said(*[('user' if n % 2 == 0 else 'assistant', f'words {n}') for n in range(100)])
        with patch.object(origins, 'FILE_CAP', 3000):
            talk = self.talk('claude', OTHER)
        self.assertTrue(talk['cut'])
        self.assertTrue(4 < len(talk['messages']) < 20, len(talk['messages']))
        self.assertEqual(told(talk)[-1], ('assistant', 'words 99'))

    def test_a_long_talk_is_given_from_a_little_before_the_run(self):
        self.said(*[('user' if n % 2 == 0 else 'assistant', f'words {n + 1}') for n in range(1000)])
        def given(*args, **more):
            talk = self.talk('claude', OTHER, *args, **more)
            return talk['messages'][0]['n'], talk['messages'][-1]['n'], talk['before'], talk['after'], talk['starts']
        at = T0 + 10 * 499      # the run was started while it wrote message 500
        self.assertEqual(given([('r1', at), ('r2', T0 - 60), ('r3', T0 + 10 * 5)]),
                         (480, 779, 479, 221, [dict(run='r1', message=500), dict(run='r3', message=6)]))
        self.assertEqual(given([('r1', T0 + 10 * 39)]), (1, 300, 0, 700, [dict(run='r1', message=40)]))        # a few more are given at once
        self.assertEqual(given([('r1', T0 + 10 * 41)]), (22, 321, 21, 679, [dict(run='r1', message=42)]))
        self.assertEqual(given([('r1', at)], first=780), (780, 1000, 779, 0, [dict(run='r1', message=500)]))
        self.assertEqual(given([('r1', at)], first=1), (1, 300, 0, 700, [dict(run='r1', message=500)]))
        self.assertEqual(given([('r1', T0 + 10 * 999)]), (701, 1000, 700, 0, [dict(run='r1', message=1000)]))
        self.assertEqual(given([('r1', None)]), (701, 1000, 700, 0, []))
        past = self.talk('claude', OTHER, first=5000)
        self.assertEqual((past['messages'], past['before'], past['after']), ([], 0, 0))

    def test_what_cannot_be_read_says_so(self):
        for harness, session, state in (('claude', None, 'unnamed'), ('claude', OTHER, 'gone'), ('claude', '../../secret', 'gone'), ('codex', OTHER, 'gone'),
                                        ('grok', None, 'unread'), ('opencode', 'ses_1', 'unread')):
            origin = dict(kind='session', harness=harness, **({'session': session} if session else {}))
            talk = origins.talk_of(origin, [('run', T0)])
            self.assertEqual((talk['state'], talk['messages'], talk['harness']), (state, [], harness), (harness, session))


class CodexTests(Home):
    def test_a_talk_that_was_gone_back_in_is_read_over_its_files(self):
        self.keep('codex.jsonl', 'codex-2.jsonl', 'codex-3.jsonl')
        talk = self.talk('codex', CODEX)
        look = ['Let me look at the shop first.', 'ls -la; sleep 4; echo done']
        self.assertEqual(told(talk), [
            ('user', 'add a dark theme to the shop'),
            ('assistant', '', look),
            ('user', 'and the footer too'),         # said while it worked
            ('assistant', 'It is under way.', ['✗ echo started; false']),
            ('user', 'go on'),
            ('assistant', 'Second answer.'),
            ('user', '! ls -la'),
            ('user', 'once more, please'),          # from here on the second file
            ('assistant', 'The shop is **small**.\n\nI would plan it as one task. Shall I go on?', look),
            ('user', 'third way'),                  # and from here on the third
            ('assistant', 'Second answer.')])
        self.assertEqual((talk['title'], talk['dir'], talk['open'], talk['busy']), ('add a dark theme to the shop', '/work/shop', None, False))
        self.assertEqual(talk['messages'][8]['model'], 'gpt-6.2-astra')
        self.lines(self.home / '.codex/session_index.jsonl', dict(id=CODEX, thread_name='First', updated_at=stamp(T0)),
                   dict(id=ASKS, thread_name='Another', updated_at=stamp(T0)), dict(id=CODEX, thread_name='Dark theme', updated_at=stamp(T0)))
        talk = self.talk('codex', CODEX)
        self.assertEqual((talk['title'], 'same_title' in talk), ('Dark theme', False))
        with open(self.home / '.codex/session_index.jsonl', 'a') as names:      # as it calls another one now
            names.write(json.dumps(dict(id=ASKS, thread_name='Dark theme', updated_at=stamp(T0))) + '\n')
        self.assertTrue(self.talk('codex', CODEX)['same_title'])

    def test_questions_changes_and_commands(self):
        self.keep('codex-asks.jsonl')
        self.assertEqual(told(self.talk('codex', ASKS)), [
            ('user', 'add a dark theme to the shop'),
            ('assistant', '', ['I have **one question** first.']),
            ('assistant', 'Which look should the dark theme have?\n- **Near black**\n- **Dark blue**'),
            ('assistant', '', ['Good, near black it is.', 'ls -la']),
            ('assistant', 'The run is **under way**. I will tell you when it is done.'),
            ('assistant', 'It is under way.'),
            ('user', 'make it dark'),
            ('assistant', 'It is under way.',
             ['Working on it.', 'dark.css, README.md', '✗ cat dark.css; exit 3', 'rg -n background .', 'sed -n 1,20p README.md']),
            ('user', 'go on'),
            ('assistant', 'It is under way.')])

    def older(self, *events, session=OTHER):
        """What a codex of before 2026 wrote: words as events of their own, and commands only as the model asked for them."""
        values = [dict(type='session_meta', payload=dict(id=session, cwd='/work/shop')), dict(type='turn_context', payload=dict(cwd='/work/shop', model='gpt-6-sol'))]
        values += [dict(type='event_msg' if event['type'] not in ('function_call', 'function_call_output', 'custom_tool_call') else 'response_item', payload=event)
                   for event in events]
        return self.lines(self.codex / f'rollout-2026-01-02T03-04-05-{session}.jsonl', *[dict(value, timestamp=stamp(T0 + n)) for n, value in enumerate(values)])

    def test_the_files_of_an_older_codex(self):
        self.older(
            dict(type='task_started'),
            dict(type='user_message', message='tidy up'),
            dict(type='agent_message', message='I look around.'),
            dict(type='function_call', name='shell', call_id='c1', arguments=json.dumps(dict(command=['bash', '-lc', 'ls -la']))),
            dict(type='function_call_output', call_id='c1', output=json.dumps(dict(output='', metadata=dict(exit_code=2)))),
            dict(type='custom_tool_call', name='apply_patch', call_id='c2', input='*** Begin Patch\n*** Add File: notes.md\n+one\n*** End Patch'),
            dict(type='agent_message', message='All tidy.'),
            dict(type='task_complete'),
            dict(type='user_message', message='not like that'),
            dict(type='agent_message', message='Then how?'),
            dict(type='thread_rolled_back', num_turns=1),
            dict(type='user_message', message='thank you'),
            dict(type='turn_aborted', reason='interrupted'))
        talk = self.talk('codex', OTHER)
        self.assertEqual(told(talk), [
            ('user', 'tidy up'),
            ('assistant', 'All tidy.', ['I look around.', '✗ ls -la', 'notes.md']),
            ('user', 'thank you'),
            ('assistant', '[stopped]')])
        self.assertEqual(talk['messages'][1]['model'], 'gpt-6-sol')

    def test_it_is_at_work_until_its_turn_ends_or_nothing_comes_any_more(self):
        path = self.older(dict(type='task_started'), dict(type='user_message', message='tidy up'))
        self.assertTrue(self.talk('codex', OTHER)['busy'])
        old = time.time() - origins.QUIET_S - 5
        os.utime(path, (old, old))
        self.assertFalse(self.talk('codex', OTHER)['busy'])
        self.lines(path, dict(type='event_msg', timestamp=stamp(T0 + 9), payload=dict(type='task_complete')))
        self.assertFalse(self.talk('codex', OTHER)['busy'])

    def test_a_helper_leads_to_the_session_that_the_person_talks_in(self):
        path = self.codex / f'rollout-2026-12-31T19-00-00-{OTHER}.jsonl'
        self.lines(path, dict(type='session_meta', timestamp=stamp(T0), payload=dict(id=OTHER, session_id=ASKS, cwd='/work/shop')),
                   dict(type='event_msg', timestamp=stamp(T0 + 1), payload=dict(type='user_message', message='Plan the dark theme')))
        self.assertEqual((self.talk('codex', OTHER)['session'], told(self.talk('codex', OTHER))), (OTHER, [('user', 'Plan the dark theme')]))
        self.keep('codex-asks.jsonl')
        origins._FOUND.clear()
        talk = self.talk('codex', OTHER)
        self.assertEqual((talk['session'], talk['state']), (ASKS, 'read'))
        self.assertEqual(told(talk), told(self.talk('codex', ASKS)))

    def test_a_session_put_aside(self):
        self.keep('codex-asks.jsonl')
        archived = self.home / '.codex/archived_sessions'
        archived.mkdir()
        os.rename(self.codex / ROLLOUTS['codex-asks.jsonl'], archived / ROLLOUTS['codex-asks.jsonl'])
        self.assertEqual(self.talk('codex', ASKS)['state'], 'read')


class PiTests(Home):
    def setUp(self):
        super().setUp()
        self.pi = self.home / '.pi/agent/sessions/--work-shop--'

    def said(self, *messages, session=OTHER, at=T0):
        """A session of Pi's with these messages, one after the other, 10 s apart."""
        entries = [dict(type='session', version=3, id=session, timestamp=stamp(at), cwd='/work/shop')]
        entries += [dict(type='message', id=f'e{n}', parentId=f'e{n - 1}' if n else None, timestamp=stamp(at + 10 * n), message=message)
                    for n, message in enumerate(messages)]
        return self.lines(self.pi / f'2026-12-31T18-00-00-000Z_{session}.jsonl', *entries)

    def test_a_session_is_the_talk_it_was(self):
        self.pi.mkdir(parents=True)
        shutil.copyfile(SAMPLES / 'pi.jsonl', self.pi / f'2026-12-31T19-52-00-702Z_{PI}.jsonl')
        talk = self.talk('pi', PI)
        self.assertEqual((talk['state'], talk['title'], talk['dir'], talk['open'], talk['busy']), ('read', 'Dark mode for the shop', '/work/shop', None, False))
        self.assertEqual(told(talk), [
            ('user', 'Look at the shop, please'),
            ('assistant', 'The shop is **small**.\n\nI would plan it as one task.',
             ['Let me look at the shop first.', "env | grep -oE '^(PI|AI)[A-Z_]*' | sort | tr '\\n' ' '; echo $PI_SESSION_ID $PI_SESSION_FILE; pwd", 'README.md']),
            ('user', 'Start the run'),
            ('assistant', '', ['I start the run now.', 'echo started; sleep 8; echo more']),
            ('user', 'And be quick'),               # said while it worked
            ('assistant', 'It is under way, and I will be quick.'),
            ('user', 'Wait for it'),
            ('assistant', '[stopped]', ['✗ sleep 30']),
            ('user', '! ls -a'),
            ('user', 'Try the other way'),          # the person went back to here: the first way is left in the file alone
            ('assistant', 'Answer to the other way.')])
        self.assertIn('Try the first way', (SAMPLES / 'pi.jsonl').read_text(encoding='utf-8'))
        self.assertEqual(talk['messages'][1]['model'], 'claude-opus-5-6')

    def test_a_skill_is_what_was_typed_and_only_the_last_failure_counts(self):
        skill = '<skill name="forge" location="/home/ada/.pi/agent/skills/forge/SKILL.md">\nReferences are relative to it.\n\n# Forge\n</skill>'
        error = '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
        failed = dict(role='assistant', content=[], stopReason='error', errorMessage=error)
        self.said(dict(role='user', content=[dict(type='text', text=f'{skill}\n\nmake it dark')]), failed, failed,
                  dict(role='assistant', content=[dict(type='thinking', thinking='hm'), dict(type='text', text='Dark it is.')], stopReason='stop'),
                  dict(role='user', content=skill), failed, failed)
        self.assertEqual(told(self.talk('pi', OTHER)), [
            ('user', '/skill:forge make it dark'), ('assistant', 'Dark it is.'), ('user', '/skill:forge'), ('assistant', '[error] Overloaded')])

    def test_it_is_at_work_until_it_has_answered(self):
        ask, call = dict(role='user', content='tidy up'), dict(role='assistant', content=[dict(type='toolCall', id='c1', name='bash', arguments=dict(command='ls'))])
        path = self.said(ask, call)
        self.assertTrue(self.talk('pi', OTHER)['busy'])
        self.assertTrue(self.talk('pi', OTHER)['messages'][-1]['steps'][0]['running'])
        old = time.time() - origins.QUIET_S - 5
        os.utime(path, (old, old))
        self.assertFalse(self.talk('pi', OTHER)['busy'])
        path.unlink()
        self.said(ask, dict(role='bashExecution', command='ls -a', output='', exitCode=0))      # the person's own command
        self.assertFalse(self.talk('pi', OTHER)['busy'])

    def test_a_session_kept_elsewhere_is_the_file_that_the_run_names(self):
        file = self.base / 'elsewhere' / '2026-12-31T18-00-00-000Z_my.own-id.jsonl'
        self.lines(file, dict(type='session', id='my.own-id', timestamp=stamp(T0), cwd='/work/shop'),
                   dict(type='message', id='e0', parentId=None, timestamp=stamp(T0), message=dict(role='user', content='tidy up')))
        origin = dict(kind='session', harness='pi', session='my.own-id', file=str(file))
        talk = origins.talk_of(origin, [('run', None)])
        self.assertEqual(told(talk), [('user', 'tidy up')])
        self.assertNotIn('file', talk)
        self.assertEqual(origins.talk_of(dict(origin, session='my.other-id'), [('run', None)])['state'], 'gone')    # it is not that one's


class KimiTests(Home):
    def setUp(self):
        super().setUp()
        self.kimi = self.home / '.kimi-code/sessions/wd_shop_2d10ffa42148'

    def said(self, *values, session=KIMI, **state):
        """A session of Kimi Code's with these lines, 10 s apart."""
        folder = self.kimi / session
        F.write(folder / 'state.json', dict(dict(id=session, cwd='/work/shop', title='Dark mode'), **state))
        lines = [dict(type='metadata', protocol_version='1.5', created_at=T0 * 1000), *values]
        return self.lines(folder / 'agents/main/wire.jsonl', *[dict(value, time=round((T0 + 10 * n) * 1000)) for n, value in enumerate(lines)])

    @staticmethod
    def user(*words, **origin):
        blocks = [word if isinstance(word, dict) else dict(type='text', text=word) for word in words]
        return dict(type='context.append_message', message=dict(role='user', content=blocks, origin=dict(dict(kind='user'), **origin)))

    @staticmethod
    def event(**event):
        return dict(type='context.append_loop_event', event=event)

    def says(self, words):
        return self.event(type='content.part', part=dict(type='text', text=words))

    def test_a_session_is_the_talk_it_was(self):
        self.said(title='Dark mode for the shop')
        shutil.copyfile(SAMPLES / 'kimi.jsonl', self.kimi / KIMI / 'agents/main/wire.jsonl')
        talk = self.talk('kimi', KIMI)
        self.assertEqual((talk['state'], talk['title'], talk['dir'], talk['open'], talk['busy']), ('read', 'Dark mode for the shop', '/work/shop', None, False))
        self.assertEqual(told(talk), [
            ('user', 'Look at the shop, please'),
            ('assistant', '', ['Let me look at the shop first.', 'ls', 'README.md', 'The shop is **small**.']),
            ('assistant', 'Which look should the dark theme have?\n- **Near black**: High contrast\n- **Grey**: Softer'),
            ('user', 'Near black'),
            ('assistant', 'Near black it is.'),
            ('user', 'Start the run'),
            ('assistant', 'It is under way, and I will be quick.', ['I start the run now.', 'echo started; sleep 8; echo more']),
            ('user', 'And be quick'),
            ('assistant', '[stopped]', ['✗ sleep 30']),
            ('user', 'Faster please'),
            ('assistant', 'Answer to the first way.'),
            ('user', '! ls -a'),
            ('user', 'Try the other way'),          # the person took the first way back
            ('assistant', 'Ninth answer.')])
        self.assertIn('Try the first way', (SAMPLES / 'kimi.jsonl').read_text(encoding='utf-8'))

    def test_a_skill_a_plan_and_what_was_said_to_it(self):
        self.said(self.user(dict(type='text', text='User activated the skill "forge".', meta=dict(source='skill activation')), '/skill:forge make it dark',
                            skillActivations=[dict(skillName='forge')]),
                  self.user('<system-reminder>\nnot said by anyone\n</system-reminder>', kind='injection', variant='environment'),
                  self.event(type='tool.call', toolCallId='c1', name='ExitPlanMode', args={}, display=dict(kind='plan_review', plan='# Dark mode\n\nOne file.')),
                  dict(type='interaction.resolved', id='a1', response=dict(decision='rejected', feedback='two files, please')),
                  self.event(type='tool.result', toolCallId='c1', result=dict(output='Rejected', isError=True)),
                  self.says('Two files.'), dict(type='turn.ended', reason='completed'),
                  self.user('User activated the skill "tidy".', kind='skill_activation', skillName='tidy', skillArgs='all of it', trigger='user-slash'),
                  dict(type='turn.ended', reason='failed', error=dict(message='Your credit balance is too low.')),
                  self.user('go on by yourself', kind='system_trigger', name='goal_continuation'), self.says('On I go.'))
        self.assertEqual(told(self.talk('kimi', KIMI)), [
            ('user', '/skill:forge make it dark'), ('assistant', '# Dark mode\n\nOne file.'), ('user', 'two files, please'), ('assistant', 'Two files.'),
            ('user', '/skill:tidy all of it'), ('assistant', '[error] Your credit balance is too low.'), ('assistant', 'On I go.')])

    def test_what_an_earlier_kimi_took_back(self):
        def back(count):
            return dict(type='context.undo', count=count)
        typed = [self.user('<bash-input>\nls\n</bash-input>', kind='shell_command', phase='input'), self.user('<bash-stdout></bash-stdout>', kind='shell_command', phase='output')]
        self.said(self.user('one'), self.says('1'), self.user('two'), self.says('2'), *typed, self.user('three'), self.says('3'), back(2), self.user('four'), back(7))
        self.assertEqual(told(self.talk('kimi', KIMI)), [('user', 'one'), ('assistant', '1'), ('user', 'four')])

    def test_it_is_at_work_until_its_turn_ends(self):
        self.said(dict(type='turn.prompt'), self.user('tidy up'), self.says('All tidy.'))
        self.assertTrue(self.talk('kimi', KIMI)['busy'])
        self.said(dict(type='turn.ended', reason='completed'))
        self.assertFalse(self.talk('kimi', KIMI)['busy'])

    def test_another_home(self):
        self.kimi = self.base / 'own/sessions/wd_shop_1'
        self.said(self.user('tidy up'))
        self.assertEqual(self.talk('kimi', KIMI)['state'], 'gone')
        talk = origins.talk_of(dict(kind='session', harness='kimi', session=KIMI, home=str(self.base / 'own')), [('run', None)])
        self.assertEqual(told(talk), [('user', 'tidy up')])
        self.assertEqual(self.talk('kimi', '../' + KIMI)['state'], 'gone')


class RunTests(Home):
    """What a run says, and where its chat is found."""

    def setUp(self):
        super().setUp()
        self.plan, self.solo = F.make_plan(self.base / 'p'), F.make_solo(self.base / 's')
        self.catalog = reader.Catalog(plans=[self.plan, self.solo], registry=False)
        self.key, self.one = reader.run_key(self.plan), reader.run_key(self.solo)

    def note(self, folder, **origin):
        F.write(folder / 'origin.json', dict(v=1, **origin))

    def origins(self):
        """The origins that the list gives, which a run's page has too."""
        listed = {run['key']: run.get('origin') for run in self.catalog.runs()}
        self.assertEqual({key: self.catalog.get(key).get('origin') for key in listed}, listed)
        return listed[self.key], listed[self.one]

    def chat(self, name='shop-20261231-180000', goal='Show every execution of a run.\n', **more):
        folder = self.data / 'chats' / name
        messages = [dict(n=1, role='user', kind='message', text='what about it?', at=T0), dict(n=2, role='assistant', kind='goal', text=goal, at=T0 + 9)]
        F.write(folder / 'chat.json', dict(dict(title='Executions', messages=messages), **more))
        F.write(folder / 'goal.md', goal)
        return folder

    def test_the_list_says_what_started_a_run(self):
        self.assertEqual(self.origins(), (None, None))
        chat = self.chat()
        self.note(self.plan, kind='chat', chat=str(chat), title='Executions', message=2, at=T0)
        self.note(self.solo, kind='session', harness='claude', session=CLAUDE, home='/home/ada/other', dir='/work/shop', terminal='ab12', at=T0)
        self.assertEqual(self.origins(), (
            dict(kind='chat', key=reader.run_key(chat), title='Executions', message=2, at=T0),
            dict(kind='session', harness='claude', session=CLAUDE, terminal='ab12', at=T0)))      # and no folder of anybody's
        self.note(self.plan, kind='hand', at=T0)
        for bad in ('{', '[]', '{"kind": "chat"}', '{"kind": "session"}', '{"kind": "session", "harness": "../x"}', '{"kind": "other"}'):
            F.write(self.solo / 'origin.json', bad)
            self.assertEqual(self.origins(), (dict(kind='hand', at=T0), None), bad)

    def test_an_export_does_not_say_it(self):
        self.note(self.plan, kind='session', harness='claude', session=CLAUDE, at=T0)
        for texts in (False, True):
            page = export.build(self.catalog, self.key, texts=texts, paths=True)[1].decode('utf-8')
            self.assertNotIn(CLAUDE, page)
            self.assertNotIn('"origin":{', page)

    def test_a_planning_chat_is_named_and_not_read(self):
        chat = self.chat()
        self.note(self.plan, kind='chat', chat=str(chat), title='Executions', message=2, at=T0)
        named = dict(kind='chat', key=reader.run_key(chat), title='Executions', message=2, at=T0, found='noted', there=True)
        self.assertEqual(self.catalog.chat(self.key), named)
        shutil.rmtree(chat)
        self.assertEqual(self.catalog.chat(self.key), dict(named, there=False))

    def test_a_session_has_all_its_runs_marked(self):
        self.keep('claude-command.jsonl')
        began = origins.talk_of(dict(kind='session', harness='claude', session=COMMAND), [('x', None)])['messages']
        self.note(self.plan, kind='session', harness='claude', session=COMMAND, at=began[1]['at'])
        self.note(self.solo, kind='session', harness='claude', session=COMMAND, at=began[3]['at'])
        for key, starts in ((self.key, [(self.key, 2), (self.one, 4)]), (self.one, [(self.one, 4), (self.key, 2)])):
            talk = self.catalog.chat(key)
            self.assertEqual([(start['run'], start['message']) for start in talk['starts']], starts)
            self.assertEqual((talk['kind'], talk['found'], talk['state'], len(talk['messages'])), ('session', 'noted', 'read', 4))

    def test_the_subtasks_of_a_split_task_are_part_of_their_run(self):
        self.note(self.plan, kind='hand', at=T0)
        sub = self.plan / 'tasks/reader/plan'
        F.write(sub / 'tasks.tsv', 'one\t-\tlow\ta.py\tluna\topus\tOne\n')
        F.write(sub / 'parent.json', dict(plan=str(self.plan), task='reader'))
        with patch.object(reader, 'sub_plans', return_value=[sub]), patch.object(reader, '_plans_above', return_value=[self.plan]):
            self.assertEqual(self.catalog.chat(reader.run_key(sub)), dict(kind='hand', at=T0, found='noted'))

    def begun(self, folder, at):
        """A run whose files say that it was made at that time."""
        for path in [*folder.rglob('*'), folder]:
            os.utime(path, (at, at))
        patcher = patch.object(origins, '_made', return_value=at)       # the birth of a file cannot be set
        patcher.start()
        self.addCleanup(patcher.stop)

    def session(self, session, *lines, folder='-work-shop', home='.claude'):
        """A session of Claude Code's: (when, text)."""
        return self.lines(self.home / home / 'projects' / folder / f'{session}.jsonl', *[
            dict(type='user' if n % 2 == 0 else 'assistant', uuid=f'{session}{n}', parentUuid=f'{session}{n - 1}' if n else None, timestamp=stamp(at),
                 message=dict(role='user' if n % 2 == 0 else 'assistant', content=text)) for n, (at, text) in enumerate(lines)])

    def test_the_session_of_an_older_run_is_the_one_that_names_it_first(self):
        F.write(self.plan / 'request.md', 'No chat has this goal.\n')
        self.begun(self.plan, T0 + 100)
        self.assertEqual(self.catalog.chat(self.key), dict(kind='unknown'))
        third = 'cccccccc-1111-4222-8333-bbbbbbbbbbbb'
        self.session(CLAUDE, (T0, 'plan it'), (T0 + 110, f'The run is in {self.plan}.'), (T0 + 900, 'thanks'))
        self.session(OTHER, (T0 + 50, 'look'), (T0 + 400, f'I see {self.plan}/tasks'))              # asked about it later
        self.session(third, (T0 + 105, 'fix'), (T0 + 106, f'You work in {self.plan}'))              # one of the run's own agents
        self.session(COMMAND, (T0 + 1, 'look'), (T0 + 101, f'{self.plan}-2 and {self.plan.name}'))  # another run
        self.assertEqual(self.catalog.chat(self.key), dict(kind='unknown'))         # it was looked for just now
        with patch.object(origins, 'AGAIN_S', -1):
            talk = self.catalog.chat(self.key)
        self.assertEqual({key: talk[key] for key in ('kind', 'harness', 'session', 'found', 'state')},
                         dict(kind='session', harness='claude', session=CLAUDE, found='looked', state='read'))
        self.assertEqual(talk['starts'], [dict(run=self.key, message=2)])
        self.assertNotIn('origin', self.catalog.get(self.key))

    def test_the_session_that_openclaude_does_not_name(self):
        self.begun(self.plan, T0 + 100)
        self.session(CLAUDE, (T0, 'plan it'), (T0 + 101, f'The run is in {self.plan}.'))        # of another harness
        self.note(self.plan, kind='session', harness='openclaude', dir='/work/shop', at=T0 + 100)
        talk = self.catalog.chat(self.key)
        self.assertEqual((talk['harness'], talk['found'], talk['state'], talk['messages']), ('openclaude', 'noted', 'unnamed', []))
        self.session(OTHER, (T0, 'plan it'), (T0 + 101, f'The run is in {self.plan}.'), home='.openclaude')
        with patch.object(origins, 'AGAIN_S', -1):
            talk = self.catalog.chat(self.key)
        self.assertEqual((talk['harness'], talk['found'], talk['state'], talk['session'], talk['at']), ('openclaude', 'looked', 'read', OTHER, T0 + 100))
        self.assertEqual(talk['starts'], [dict(run=self.key, message=2)])

    def test_nobody_looks_for_a_session_that_cannot_be_read(self):
        self.note(self.plan, kind='session', harness='opencode', at=T0)
        with patch.object(origins, '_started_in', side_effect=AssertionError):
            self.assertEqual(self.catalog.chat(self.key)['state'], 'unread')

    def test_the_codex_session_of_an_older_run(self):
        F.write(self.plan / 'request.md', 'No chat has this goal.\n')
        self.begun(self.plan, T0 + 100)
        self.lines(self.codex / f'rollout-2026-12-31T18-00-00-{OTHER}.jsonl',
                   dict(timestamp=stamp(T0), type='session_meta', payload=dict(id=OTHER, cwd='/work/shop')),
                   dict(timestamp=stamp(T0 + 1), type='event_msg', payload=dict(type='user_message', message='plan it')),
                   dict(timestamp=stamp(T0 + 101), type='event_msg', payload=dict(type='agent_message', message=f'See {self.plan}')))
        talk = self.catalog.chat(self.key)
        self.assertEqual((talk['harness'], talk['session'], told(talk)), ('codex', OTHER, [('user', 'plan it'), ('assistant', f'See {self.plan}')]))

    def test_the_pi_session_of_an_older_run(self):
        F.write(self.plan / 'request.md', 'No chat has this goal.\n')
        self.begun(self.plan, T0 + 100)
        said = [('user', 'plan it', 1), ('assistant', f'See {self.plan}', 101)]
        self.lines(self.home / f'.pi/agent/sessions/--work-shop--/2026-12-31T18-00-00-000Z_{OTHER}.jsonl',
                   dict(type='session', id=OTHER, timestamp=stamp(T0), cwd='/work/shop'),
                   *[dict(type='message', id=f'e{n}', parentId=f'e{n - 1}' if n else None, timestamp=stamp(T0 + s),
                          message=dict(role=role, content=[dict(type='text', text=words)])) for n, (role, words, s) in enumerate(said)])
        talk = self.catalog.chat(self.key)
        self.assertEqual((talk['harness'], talk['session'], told(talk)), ('pi', OTHER, [('user', 'plan it'), ('assistant', f'See {self.plan}')]))

    def test_the_planning_chat_of_an_older_run_has_its_goal(self):
        self.chat(name='shop-1', goal='Something else.')
        chat = self.chat(name='shop-2')
        self.assertEqual(self.catalog.chat(self.key),
                         dict(kind='chat', key=reader.run_key(chat), title='Executions', message=2, found='looked', there=True))

    def test_only_the_app_is_told(self):
        self.note(self.plan, kind='session', harness='claude', session=COMMAND, at=T0)
        self.keep('claude-command.jsonl')
        for token, sent, status in ((None, {}, 403), ('t' * 43, {}, 403), ('t' * 43, {'X-Forge-UI-Token': 't' * 43}, 200)):
            made = server.make_server(self.catalog, quiet=True, token=token)
            thread = threading.Thread(target=made.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True)
            thread.start()
            try:
                def get(path):
                    asked = http.client.HTTPConnection('127.0.0.1', made.server_address[1], timeout=10)
                    asked.request('GET', path, headers=sent)
                    answer = asked.getresponse()
                    said = answer.status, json.loads(answer.read())
                    asked.close()
                    return said
                self.assertEqual(get(f'/api/runs/{self.key}/chat')[0], status, (token, sent))
                if status == 200:
                    self.assertEqual([m['n'] for m in get(f'/api/runs/{self.key}/chat/3')[1]['messages']], [3, 4])
                    self.assertEqual(get('/api/runs/0123456789ab/chat')[0], 404)
                    self.assertEqual(get(f'/api/runs/{self.key}/chat/0')[0], 404)
            finally:
                made.shutdown()
                made.server_close()
                thread.join()


if __name__ == '__main__':
    unittest.main()
