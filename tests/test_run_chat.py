"""forge run chat: talk a run over with a model, then draft its goal (the dashboard app's planning chat).

Drives scripts/forge-run.py chat with test_forge's fake CLIs: a side dispatch is read-only, so the fake answers
it as a reviewer of the task `change` (key 'change.qa.N'), with the scenario's findings as its whole answer.
No real model is ever called.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import os
import subprocess
import sys
import time
import unittest
import unittest.mock
from pathlib import Path

import test_auto as auto
import test_forge as forge

ROOT = Path(__file__).resolve().parents[1]
FRONT = ROOT / 'scripts' / 'forge-run.py'


class ChatCase(auto.AutoCase):
    def setUp(self):
        super().setUp()
        self.env['FORGE_DATA_HOME'] = str(self.root / 'data')   # each test its own chats

    def chat(self, *args, stdin=None):
        return subprocess.run([sys.executable, str(FRONT), 'chat', *map(str, args)], cwd=self.repo, env=self.env,
                              input=stdin, text=True, capture_output=True, timeout=300)

    def state(self, result):
        try:
            return json.loads(result.stdout)
        except ValueError:
            self.fail('not JSON on stdout (exit %d): %r\n%s' % (result.returncode, result.stdout, result.stderr))

    def answers(self, *texts, sleep=None):
        table = {}
        for n, text in enumerate(texts, 1):
            table['change.qa.%d' % n] = dict({'findings': text, 'verdict': 'none'}, **({'sleep': sleep} if sleep else {}))
        self.scenario(table)

    def new(self, model='sol'):
        result = self.chat('new', '--repo', self.repo, '--model', model)
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        return Path(shown['chat_dir']), shown

    def show(self, folder, *args):
        result = self.chat('show', folder, *args)
        self.assertEqual(result.returncode, 0, result.stderr)
        return self.state(result)

    def until(self, folder, check, what, timeout=120):
        deadline = time.time() + timeout
        while True:
            shown = self.show(folder)
            if check(shown):
                return shown
            if time.time() > deadline:
                self.fail('%s: still %s' % (what, json.dumps(shown, indent=1)))
            time.sleep(0.2)


class ChatTests(ChatCase):
    def test_new_makes_an_empty_chat_outside_the_repository_and_sends_nothing(self):
        folder, shown = self.new()
        self.assertEqual(folder.resolve().parent, (self.root / 'data').resolve() / 'chats')   # macOS's /var is /private/var
        self.assertTrue(folder.name.startswith('repo-'), folder)
        self.assertEqual((shown['repo'], shown['model'], shown['state'], shown['messages'], shown['turn']),
                         (str(self.repo.resolve()), 'sol:medium', 'idle', [], None))
        self.assertEqual(self.calls(), [])

    def test_say_waits_for_the_answer_and_the_next_one_continues_the_session(self):
        folder, _ = self.new()
        self.answers('Which config file: limits.toml or settings.toml?', 'Then split it in two tasks.')
        first = self.chat('say', folder, '--text-file', '-', stdin='# Add limits\n\nAdd a limits section.\n')
        self.assertEqual(first.returncode, 0, first.stderr)
        shown = self.state(first)
        self.assertEqual(shown['state'], 'idle')
        self.assertEqual(shown['title'], 'Add limits')
        self.assertEqual([(m['role'], m['kind'], m['text']) for m in shown['messages']],
                         [('user', 'message', '# Add limits\n\nAdd a limits section.'),
                          ('assistant', 'message', 'Which config file: limits.toml or settings.toml?')])
        self.assertEqual(shown['messages'][1]['model'], 'sol:medium')
        first_prompt = (folder / 'turns' / '1' / 'prompt.txt').read_text()
        self.assertIn('Add a limits section.', first_prompt)
        self.assertIn("Answer the user's last message.", first_prompt)
        saved = json.loads((folder / 'chat.json').read_text())
        self.assertEqual(saved['session'], {'id': forge.CODEX_THREAD, 'model': 'sol:medium', 'through': 2})
        second = self.chat('say', folder, '--text-file', '-', stdin='limits.toml')
        self.assertEqual(second.returncode, 0, second.stderr)
        # The model's session goes on: only the new message is sent, to the same thread.
        self.assertEqual((folder / 'turns' / '2' / 'prompt.txt').read_text(), 'limits.toml\n')
        command = (folder / 'turns' / '2' / 'side.cmd').read_text()
        self.assertIn('resume', command)
        self.assertIn(forge.CODEX_THREAD, command)
        self.assertEqual(self.state(second)['messages'][-1]['text'], 'Then split it in two tasks.')
        self.assertEqual(json.loads((folder / 'chat.json').read_text())['session']['through'], 4)
        self.assertEqual(self.calls(), ['qa', 'qa'])
        # The dispatch was read-only, in the repository, and left the repository alone.
        self.assertIn('role=side', (folder / 'turns' / '1' / 'side.resolved').read_text())
        status = subprocess.run(['git', 'status', '--porcelain'], cwd=self.repo, capture_output=True, text=True)
        self.assertEqual(status.stdout, '')

    def test_another_model_gets_the_whole_talk(self):
        folder, _ = self.new()
        self.answers('Which config file: limits.toml or settings.toml?', 'Then split it in two tasks.')
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Add a limits section.').returncode, 0)
        second = self.chat('say', folder, '--text-file', '-', '--model', 'opus:high', stdin='limits.toml')
        self.assertEqual(second.returncode, 0, second.stderr)
        prompt = (folder / 'turns' / '2' / 'prompt.txt').read_text()
        for said in ('Add a limits section.', 'Which config file', 'limits.toml', "Answer the user's last message."):
            self.assertIn(said, prompt)
        self.assertLess(prompt.index('Which config file'), prompt.rindex('[user]\nlimits.toml'))
        self.assertNotIn('resume', (folder / 'turns' / '2' / 'side.cmd').read_text())
        self.assertEqual(json.loads((folder / 'chat.json').read_text())['session']['model'], 'opus:high')

    def test_a_session_the_harness_cannot_continue_gets_the_whole_talk(self):
        folder, _ = self.new()
        self.scenario({'change.qa.1': {'findings': 'Which file?', 'verdict': 'none'},
                       'change.qa.2': {'continue_fails': True, 'findings': 'never sent', 'verdict': 'none'},
                       'change.qa.3': {'findings': 'Two tasks, then.', 'verdict': 'none'}})
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Add a limits section.').returncode, 0)
        second = self.chat('say', folder, '--text-file', '-', stdin='limits.toml')
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual(self.state(second)['messages'][-1]['text'], 'Two tasks, then.')
        self.assertIn('Add a limits section.', (folder / 'turns' / '2' / 'prompt.txt').read_text())
        self.assertIn('the session was not continued', (folder / 'turns' / '2' / 'dispatch.log').read_text())
        self.assertEqual(self.calls(), ['qa', 'qa', 'qa'])

    def test_a_detached_say_answers_at_once_and_show_follows_the_turn(self):
        folder, _ = self.new()
        self.answers('Sounds good.', sleep=1)
        result = self.chat('say', folder, '--text-file', '-', '--detach', stdin='Add a limits section.')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual((shown['state'], shown['turn']['n'], shown['turn']['kind']), ('replying', 1, 'reply'))
        self.assertIsInstance(shown['turn']['events'], list)
        # A second message while the model answers is refused, and changes nothing.
        again = self.chat('say', folder, '--text-file', '-', stdin='and another thing')
        self.assertEqual(again.returncode, 3, again.stderr)
        self.assertIn('still answering', self.state(again)['error'])
        done = self.until(folder, lambda s: s['state'] == 'idle', 'the answer did not come')
        self.assertEqual([m['text'] for m in done['messages']], ['Add a limits section.', 'Sounds good.'])

    def test_goal_drafts_the_planners_goal_from_the_talk(self):
        folder, _ = self.new()
        self.answers('Two tasks, then.', '```markdown\n# Add limits\n\nAdd a [limits] section to limits.toml.\n```')
        refused = self.chat('goal', folder)
        self.assertEqual(refused.returncode, 3)
        self.assertIn('nothing to draft', self.state(refused)['error'])
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Add limits.').returncode, 0)
        result = self.chat('goal', folder, '--model', 'opus:high')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        last = shown['messages'][-1]
        self.assertEqual((last['kind'], last['model']), ('goal', 'opus:high'))
        self.assertEqual(last['text'], '# Add limits\n\nAdd a [limits] section to limits.toml.\n')
        self.assertEqual((folder / 'goal.md').read_text(), last['text'])
        self.assertIn('Write the goal now.', (folder / 'turns' / '2' / 'prompt.txt').read_text())
        self.assertEqual(shown['model'], 'opus:high')

    def test_a_model_that_fails_leaves_an_error_message_and_exit_4(self):
        folder, _ = self.new()
        self.scenario({'change.qa.1': {'rc': 1, 'stderr': 'something broke'}})
        result = self.chat('say', folder, '--text-file', '-', stdin='Add limits.')
        self.assertEqual(result.returncode, 4, result.stderr)
        last = self.state(result)['messages'][-1]
        # The text is a sentence; what the harness said, and the end of its log, are beside it.
        self.assertEqual((last['role'], last['kind'], last['text']), ('assistant', 'error', 'Codex stopped with an error.'))
        failure = last['failure']
        self.assertEqual((failure['code'], failure['harness'], failure['words']), (4, 'codex', 'Something broke'))
        self.assertIn('something broke', failure['log'])
        self.assertNotIn('role=side', failure['log'])      # forge's record of the model is not for a person
        self.assertNotIn('cause', failure)
        self.assertEqual(self.show(folder)['state'], 'idle')

    def test_an_answer_stopped_by_a_limit_says_which_and_when_it_lifts(self):
        folder, _ = self.new('sonnet:high')
        self.scenario({'change.qa.1': {'rc': 1, 'is_error': True, 'verdict': 'none',
                                       'findings': "You've hit your usage limit. Try again in 2 hours."}})
        result = self.chat('say', folder, '--text-file', '-', stdin='Add limits.')
        self.assertEqual(result.returncode, 4, result.stderr)
        last = self.state(result)['messages'][-1]
        self.assertEqual(last['text'], "Claude's usage limit is reached.")
        self.assertEqual((last['failure']['code'], last['failure']['cause']), (8, 'usage_limit'))
        self.assertAlmostEqual(last['failure']['reset_at'], time.time() + 7200, delta=60)
        self.assertNotIn('hint', last['failure'])          # it is about a run's pool of models

    def test_a_model_forge_does_not_know_is_an_error_that_names_it(self):
        folder, _ = self.new('nope:high')
        result = self.chat('say', folder, '--text-file', '-', stdin='Add limits.')
        self.assertEqual(result.returncode, 4, result.stderr)
        last = self.state(result)['messages'][-1]
        self.assertEqual(last['text'], 'forge cannot use the model nope:high.')
        self.assertTrue(last['failure']['words'].startswith("'nope' is not a known alias"), last)
        self.assertEqual(self.calls(), [])

    def test_retry_answers_the_same_message_again_and_what_failed_leaves_the_chat(self):
        folder, _ = self.new()
        self.scenario({'change.qa.1': {'rc': 1, 'stderr': 'something broke'},
                       'change.qa.2': {'rc': 1, 'stderr': 'and again'},
                       'change.qa.3': {'findings': 'Which file?', 'verdict': 'none'}})
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Add limits.').returncode, 4)
        self.assertEqual(self.chat('retry', folder).returncode, 4)
        self.assertEqual([m['kind'] for m in self.show(folder)['messages']], ['message', 'error'])
        result = self.chat('retry', folder, '--model', 'opus:high')
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual([(m['n'], m['role'], m['text']) for m in shown['messages']],
                         [(1, 'user', 'Add limits.'), (2, 'assistant', 'Which file?')])
        self.assertEqual((shown['model'], shown['messages'][1]['model']), ('opus:high', 'opus:high'))
        self.assertEqual((folder / 'turns' / '3' / 'prompt.txt').read_text().count('Add limits.'), 1)
        # An answer that did not fail is not asked for again.
        again = self.chat('retry', folder)
        self.assertEqual(again.returncode, 3)
        self.assertIn('nothing to try again', self.state(again)['error'])
        self.assertEqual(len(self.show(folder)['messages']), 2)

    def test_retry_drafts_the_goal_again_when_that_failed(self):
        folder, _ = self.new()
        self.scenario({'change.qa.1': {'findings': 'Two tasks, then.', 'verdict': 'none'},
                       'change.qa.2': {'rc': 1, 'stderr': 'something broke'},      # the session does not go on,
                       'change.qa.3': {'rc': 1, 'stderr': 'something broke'},      # nor does a new one answer
                       'change.qa.4': {'findings': '# Add limits', 'verdict': 'none'}})
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Add limits.').returncode, 0)
        failed = self.state(self.chat('goal', folder))['messages'][-1]
        self.assertEqual((failed['kind'], failed['asked']), ('error', 'goal'))
        result = self.chat('retry', folder)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual([m['kind'] for m in self.state(result)['messages']], ['message', 'message', 'goal'])

    def test_stop_ends_the_answer_and_says_so(self):
        folder, _ = self.new()
        self.answers('too late', sleep=30)
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--detach', stdin='Add limits.').returncode, 0)
        result = self.chat('stop', folder)
        self.assertEqual(result.returncode, 0, result.stderr)
        shown = self.state(result)
        self.assertEqual((shown['state'], shown['messages'][-1]['kind']), ('idle', 'stopped'))
        time.sleep(0.5)
        self.assertEqual(self.show(folder)['messages'][-1]['kind'], 'stopped')

    def test_what_a_stopped_answer_had_written_stays_and_the_model_is_told(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        folder, _ = self.new()
        turn = folder / 'turns' / '1'
        turn.mkdir(parents=True)
        written = [{'type': 'system', 'subtype': 'init', 'session_id': 'abcdefgh-1'},
                   {'type': 'stream_event', 'event': {'type': 'content_block_start', 'index': 0, 'content_block': {'type': 'text', 'text': ''}}},
                   {'type': 'stream_event', 'event': {'type': 'content_block_delta', 'index': 0, 'delta': {'type': 'text_delta', 'text': 'Use limits.toml, bec'}}}]
        (turn / 'side.log').write_text(''.join(json.dumps(line) + '\n' for line in written))
        chat = json.loads((folder / 'chat.json').read_text())
        chat['messages'] = [dict(n=1, role='user', kind='message', text='Which file?', at=1)]
        chat['turn'] = dict(n=1, kind='reply', model='sonnet:high', started=int(time.time()) - 5)
        (folder / 'chat.json').write_text(json.dumps(chat))
        last = self.state(self.chat('stop', folder))['messages'][-1]
        self.assertEqual((last['kind'], last['wrote']), ('stopped', 'Use limits.toml, bec'))
        self.assertGreaterEqual(last['seconds'], 5)
        self.assertNotIn('failure', last)
        chat = json.loads((folder / 'chat.json').read_text())
        forge_chat.add_message(chat, 'user', 'message', 'Go on.')
        self.assertEqual(forge_chat.conversation(chat['messages']),
                         '[user]\nWhich file?\n\n[assistant (the user stopped it here)]\nUse limits.toml, bec\n\n[user]\nGo on.\n')
        self.assertEqual(forge_chat.continued_prompt('reply', chat, 1),
                         '(You were stopped after you wrote this:)\nUse limits.toml, bec\n\nGo on.\n')
        # A stop before the first word left nothing to tell.
        del chat['messages'][1]['wrote']
        self.assertEqual(forge_chat.continued_prompt('reply', chat, 1), 'Go on.\n')

    def test_an_answer_whose_process_is_gone_says_so_and_can_be_asked_for_again(self):
        folder, _ = self.new()
        dead = subprocess.Popen([sys.executable, '-c', ''])
        dead.wait()
        chat = json.loads((folder / 'chat.json').read_text())
        chat['messages'] = [dict(n=1, role='user', kind='message', text='Which file?', at=1)]
        chat['turn'] = dict(n=1, kind='reply', model='sol:medium', started=1, pid=dead.pid)
        (folder / 'chat.json').write_text(json.dumps(chat))
        last = self.show(folder)['messages'][-1]
        self.assertEqual((last['kind'], last['text']), ('error', 'The answer was cut off: its process is gone.'))
        self.assertIn('went to sleep', last['failure']['hint'])
        self.assertNotIn('seconds', last)                  # nobody knows when it ended
        self.answers('limits.toml')
        self.assertEqual(self.state(self.chat('retry', folder))['messages'][-1]['text'], 'limits.toml')

    def test_all_the_model_said_shows_while_it_answers_and_after_it_was_cut_off(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        folder, _ = self.new()

        def said(n, text):
            return json.dumps({'type': 'assistant', 'message': {'id': f'm{n}', 'role': 'assistant', 'content': [{'type': 'text', 'text': text}]}})

        def writes(text):
            return [json.dumps({'type': 'stream_event', 'event': e}) for e in (
                dict(type='content_block_start', index=0, content_block={'type': 'text', 'text': ''}),
                dict(type='content_block_delta', index=0, delta={'type': 'text_delta', 'text': text}))]
        lines = [json.dumps({'type': 'system', 'subtype': 'init', 'session_id': 'abcdefgh-1'}), said(1, 'First.'), said(2, 'Second.')]
        log = folder / 'turns' / '1' / 'side.log'
        log.parent.mkdir(parents=True)
        log.write_text('\n'.join(lines) + '\n')
        chat = json.loads((folder / 'chat.json').read_text())
        chat['messages'] = [dict(n=1, role='user', kind='message', text='Which file?', at=1)]
        chat['turn'] = dict(n=1, kind='reply', model='opus:high', started=1, pid=os.getpid())
        # A harness that shows whole messages: the last one is what it writes now, the others are steps.
        turn = forge_chat.describe(folder, chat)['turn']
        self.assertEqual(([s['text'] for s in turn['steps']], turn['text']), (['First.'], 'Second.'))
        # One that streams: the message before the one it writes is not lost.
        log.write_text('\n'.join(lines + writes('Thi')) + '\n')
        turn = forge_chat.describe(folder, chat)['turn']
        self.assertEqual(([s['text'] for s in turn['steps']], turn['text']), (['First.', 'Second.'], 'Thi'))
        # Its process went: there is no answer, so all it said are steps, the words it was at too.
        gone = subprocess.Popen([sys.executable, '-c', ''])
        gone.wait()
        chat['turn']['pid'] = gone.pid
        last = forge_chat.settle(folder, chat)['messages'][-1]
        self.assertEqual((last['kind'], [s['text'] for s in last['steps']]), ('error', ['First.', 'Second.', 'Thi']))

    def test_a_never_send_repository_sends_nothing(self):
        (self.repo / '.forge').mkdir()
        (self.repo / '.forge' / 'decide.json').write_text(json.dumps({'privacy': 'never-send'}))
        folder, _ = self.new()
        result = self.chat('say', folder, '--text-file', '-', stdin='Add limits.')
        self.assertEqual(result.returncode, 3)
        self.assertIn('never-send', self.state(result)['error'])
        self.assertEqual(self.show(folder)['messages'], [])
        self.assertEqual(self.calls(), [])

    def test_list_and_rm(self):
        one, _ = self.new()
        two, _ = self.new('opus')
        listed = self.state(self.chat('list'))['chats']
        self.assertEqual({c['chat_dir'] for c in listed}, {str(one), str(two)})
        self.assertTrue(all(c['count'] == 0 and 'messages' not in c for c in listed))
        self.assertEqual(self.chat('rm', one).returncode, 0)
        self.assertFalse(one.exists())

    def test_bad_command_lines(self):
        folder, _ = self.new()
        for args, stdin in ((('new', '--repo', self.root / 'nope', '--model', 'sol'), None),
                            (('new', '--repo', self.repo, '--model', 'sol; rm -rf /'), None),
                            (('say', folder, '--text-file', '-'), '   \n'),
                            (('say', self.root, '--text-file', '-'), 'hi'),
                            (('show', self.root / 'nope'), None),
                            (('nope',), None)):
            result = self.chat(*args, stdin=stdin)
            self.assertEqual(result.returncode, 2, (args, result.stdout, result.stderr))
        self.assertEqual(self.show(folder)['messages'], [])

    def test_the_conversation_keeps_the_first_message_and_the_newest_ones(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        messages = [dict(n=i, role='user' if i % 2 else 'assistant', kind='message', text='m%d %s' % (i, 'x' * 50))
                    for i in range(1, 41)]
        talk = forge_chat.conversation(messages, limit=600)
        self.assertIn('m1 ', talk)
        self.assertIn('m40 ', talk)
        self.assertNotIn('m2 ', talk)
        self.assertIn('earlier messages left out', talk)
        self.assertEqual(forge_chat.spec_of('opus::claude'), 'opus:medium:claude')
        self.assertEqual(forge_chat.spec_of('opus:high'), 'opus:high')

    def test_show_has_the_text_the_model_is_writing(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat

        def event(kind, **more):
            return json.dumps({'type': 'stream_event', 'event': dict(type=kind, **more)})
        log = self.root / 'side.log'
        lines = [json.dumps({'type': 'system', 'subtype': 'init', 'session_id': 'abcdefgh-1'}),
                 event('message_start'), event('content_block_start', index=0, content_block={'type': 'text', 'text': ''}),
                 event('content_block_delta', index=0, delta={'type': 'text_delta', 'text': 'Reading '}),
                 event('content_block_delta', index=0, delta={'type': 'text_delta', 'text': 'the config.'})]
        log.write_text('\n'.join(lines) + '\n')
        self.assertEqual(forge_chat.partial_text(log), 'Reading the config.')
        # The block is whole: the transcript has it, and a tool call's block streams no text.
        lines += [json.dumps({'type': 'assistant', 'message': {'id': 'm1', 'role': 'assistant',
                                                               'content': [{'type': 'text', 'text': 'Reading the config.'}]}}),
                  event('content_block_start', index=1, content_block={'type': 'tool_use', 'name': 'Read'}),
                  event('content_block_delta', index=1, delta={'type': 'input_json_delta', 'partial_json': '{"f'})]
        log.write_text('\n'.join(lines) + '\n')
        self.assertIsNone(forge_chat.partial_text(log))
        self.assertEqual(forge_chat.writing(log, forge_chat.transcript(log)), ('Reading the config.', []))
        lines += [event('content_block_start', index=2, content_block={'type': 'text', 'text': ''}),
                  event('content_block_delta', index=2, delta={'type': 'text_delta', 'text': 'Use limits.toml'})]
        log.write_text('\n'.join(lines) + '\n')
        text, before = forge_chat.writing(log, forge_chat.transcript(log))
        self.assertEqual((text, [e['text'] for e in before]), ('Use limits.toml', ['Reading the config.']))
        # Only the end of a long log is read: a cut first line is skipped.
        self.assertEqual(forge_chat.partial_text(log, cap=len(lines[-2]) + len(lines[-1]) + 12), 'Use limits.toml')
        self.assertIsNone(forge_chat.partial_text(self.root / 'none.log'))


TWO = 'Found it: **every page** counts again.\n\n1. cache the count\n2. use a cursor'
READS, RUNS = ('Read', {'file_path': '/src/shop/api.py'}), ('Bash', {'command': 'make test'})


def claude(*did, writes=None, ends=None):
    """claude's stream of a turn: what it said (words), the tools it called ((name, input)), the words that it is at, and how it
    ended (fields of the result)."""
    lines = [{'type': 'system', 'subtype': 'init', 'session_id': 'abcdefgh-1'}]
    for n, what in enumerate(did):
        block = {'type': 'text', 'text': what} if isinstance(what, str) else {'type': 'tool_use', 'id': f't{n}', 'name': what[0], 'input': what[1]}
        lines.append({'type': 'assistant', 'message': {'id': f'm{n}', 'role': 'assistant', 'content': [block]}})
        if not isinstance(what, str):
            lines.append({'type': 'user', 'message': {'role': 'user', 'content': [{'type': 'tool_result', 'tool_use_id': f't{n}', 'content': 'ok'}]}})
    if writes is not None:
        lines += [{'type': 'stream_event', 'event': event} for event in (
            dict(type='content_block_start', index=0, content_block={'type': 'text', 'text': ''}),
            dict(type='content_block_delta', index=0, delta={'type': 'text_delta', 'text': writes}))]
    if ends is not None:
        lines.append(dict({'type': 'result', 'is_error': False, 'result': did[-1]}, **ends))
    return ''.join(json.dumps(line) + '\n' for line in lines)


def told(message):
    """What was said and done on the way to a message, a line or a text each."""
    return [f'{step["title"]} {step["text"]}'.strip() for step in message['steps']]


class SaidTests(ChatCase):
    """A model says several things on the way to its answer. Each stands in the chat as it came, and none of it goes."""

    def setUp(self):
        super().setUp()
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        self.forge_chat = forge_chat
        self.folder, self.made = self.new('opus')

    def at_work(self, log, n=1, **turn):
        """The chat as it is while the model is at its n-th turn, whose log says that, on the first message."""
        path = self.folder / 'turns' / str(n) / 'side.log'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(log)
        chat = json.loads((self.folder / 'chat.json').read_text())
        chat['messages'] = [dict(n=1, role='user', kind='message', text='Page the search.', at=1)]
        chat['turn'] = dict(dict(n=n, kind='reply', model='opus:high', started=int(time.time()), pid=os.getpid()), **turn)
        (self.folder / 'chat.json').write_text(json.dumps(chat))
        return chat

    def stopped(self, log, **turn):
        """What is kept of that turn once the user stops it."""
        self.at_work(log, **dict(turn, pid=None))
        return self.state(self.chat('stop', self.folder))['messages'][-1]

    def test_what_was_said_stays_while_the_model_says_and_does_something_else(self):
        for did, writes, steps, text in (
                (['I look first.'], None, [], 'I look first.'),
                (['I look first.', READS], None, ['I look first.', 'Read /src/shop/api.py'], ''),       # it writes nothing now
                (['I look first.', READS], 'Found', ['I look first.', 'Read /src/shop/api.py'], 'Found'),
                (['I look first.', READS, TWO], None, ['I look first.', 'Read /src/shop/api.py'], TWO),
                (['I look first.', READS, TWO, RUNS], None, ['I look first.', 'Read /src/shop/api.py', TWO, 'Ran make test'], '')):
            self.at_work(claude(*did, writes=writes))
            turn = self.show(self.folder)['turn']
            self.assertEqual((told(turn), turn['text']), (steps, text))

    def test_an_answer_keeps_what_was_said_before_it_and_another_model_is_told(self):
        self.scenario({'change.qa.1': {'stdout': claude('I look first.', READS, TWO, RUNS, 'The second. Shall I?', ends={})},
                       'change.qa.2': {'findings': 'Three tasks.', 'verdict': 'none'}})
        said = self.chat('say', self.folder, '--text-file', '-', stdin='Page the search.')
        self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
        last = self.state(said)['messages'][-1]
        self.assertEqual((last['kind'], last['text']), ('message', 'The second. Shall I?'))
        self.assertEqual(told(last), ['I look first.', 'Read /src/shop/api.py', TWO, 'Ran make test'])
        again = self.chat('say', self.folder, '--text-file', '-', '--model', 'sol', stdin='Yes.')
        self.assertEqual(again.returncode, 0, again.stderr + again.stdout)
        self.assertIn(f'[assistant]\nI look first.\n\n{TWO}\n\nThe second. Shall I?\n\n[user]\nYes.\n', (self.folder / 'turns' / '2' / 'prompt.txt').read_text())

    def test_an_answer_that_breaks_off_keeps_all_that_was_said_and_no_word_of_the_harness(self):
        for log, kept in ((claude('I look first.', READS, TWO, RUNS, writes='Then I wou'), ['I look first.', 'Read /src/shop/api.py', TWO, 'Ran make test', 'Then I wou']),
                          (claude('I look first.', READS, 'API Error: 529 Overloaded', ends={'is_error': True}), ['I look first.', 'Read /src/shop/api.py'])):
            self.scenario({'change.qa.*': {'stdout': log, 'rc': 1}})
            said = self.chat('say', self.folder, '--text-file', '-', stdin='Page the search.')
            self.assertEqual(said.returncode, 4, said.stderr + said.stdout)
            last = self.state(said)['messages'][-1]
            self.assertEqual((last['kind'], told(last)), ('error', kept))
            self.assertNotIn('API Error', last['text'])
        # The model goes on from there.
        chat = json.loads((self.folder / 'chat.json').read_text())
        self.forge_chat.add_message(chat, 'user', 'message', 'Go on.')
        self.assertEqual(self.forge_chat.continued_prompt('reply', chat, 3), '(Your answer broke off after you wrote this:)\nI look first.\n\nGo on.\n')
        self.assertIn('[assistant (it broke off here)]\nI look first.\n', self.forge_chat.conversation(chat['messages']))

    def test_a_stop_keeps_all_that_was_said_and_how_far_a_goal_came(self):
        last = self.stopped(claude('I look first.', READS, writes='Use a cur'))
        self.assertEqual((last['kind'], told(last), last['wrote']), ('stopped', ['I look first.', 'Read /src/shop/api.py'], 'Use a cur'))
        self.assertEqual(self.forge_chat.words_of(last), 'I look first.\n\nUse a cur')
        last = self.stopped(claude('I look first.', READS))      # as it read: it was writing nothing
        self.assertEqual((told(last), 'wrote' in last), (['I look first.', 'Read /src/shop/api.py'], False))
        self.assertEqual(self.forge_chat.words_of(last), 'I look first.')
        last = self.stopped(claude(writes='# Page the search\n\nA cur'), kind='goal')
        self.assertEqual((last['kind'], last['asked'], last['wrote']), ('stopped', 'goal', '# Page the search\n\nA cur'))

    def test_the_answer_itself_is_not_among_what_was_said_before_it(self):
        def said(*texts, answer, **more):
            events = [dict(kind='message', text=text, **more) for text in texts]
            return [step['text'] for step in self.forge_chat.steps_of([dict(kind='command', command='ls'), *events], [], '/src', '/chat', answer)[1:]]
        self.assertEqual(said('I look first.', 'Use a cursor.', answer='Use a cursor.'), ['I look first.'])
        self.assertEqual(said('Yes.', 'Yes.', answer='Yes.'), ['Yes.'])                 # twice the same is said twice
        # opencode and pi give the pieces of an answer one by one, and forge-ui leaves out the middle of a very long text.
        self.assertEqual(said('I look first.', 'Two ways.', 'The second.', answer='Two ways.\n\nThe second.'), ['I look first.'])
        self.assertEqual(said('Long\n… 9 characters left out …\nend.', answer='Long and wide, to the end.', text_cut=True), [])
        self.assertEqual(said('I look first.', 'Use a cursor.', answer=''), ['I look first.', 'Use a cursor.'])        # there was none

    def test_a_long_answer_keeps_all_that_was_said_and_the_newest_of_what_was_done(self):
        long = '# A plan\n\n' + 'word ' * 9000
        self.at_work(claude(long, *[('Bash', {'command': f'make {n}'}) for n in range(self.forge_chat.STEPS + 20)]))
        steps = told(self.show(self.folder)['turn'])
        self.assertEqual((len(steps), steps[:2], steps[-1]), (self.forge_chat.STEPS + 1, [long.strip(), 'Ran make 20'], f'Ran make {self.forge_chat.STEPS + 19}'))
        # There is an end to that too: what was said first is then a line each.
        says = [dict(kind='say', title='', text=f'{n}\n' + 'x' * 60000) for n in range(5)]
        self.assertEqual([len(step['text']) for step in self.forge_chat.kept_of(says)], [1, 1, 60002, 60002, 60002])

    def test_a_chat_of_an_earlier_forge_gets_back_what_it_lost_once(self):
        def line(text):
            return dict(kind='say', title='', text=text)
        chat = self.at_work(claude('I look first.', READS, TWO, RUNS, 'The second. Shall I?'))
        self.at_work(claude('I look first.', READS, 'broken'), n=2)          # a try that was taken back: its log is there
        self.at_work(claude('I look first.', READS, TWO + '\n3. neither', 'Done.'), n=3)
        answer = dict(role='assistant', kind='message', at=2)
        chat['messages'] += [dict(answer, n=2, text='The second. Shall I?', steps=[line('I look first.'), dict(kind='read', title='Read', text='api.py'), line('Found it: **every page** counts again.')]),
                             dict(chat['messages'][0], n=3),
                             dict(answer, n=4, text='Done.', steps=[line('I look first.'), line('Found it: **every page** counts again.')]),
                             dict(answer, n=5, text='Gone.', steps=[line('Its log is not there')])]
        chat.update(v=1, updated=7)
        (self.folder / 'chat.json').write_text(json.dumps(chat))
        # Not while an answer is on its way: an earlier forge may be at it, and will write its steps as it does.
        self.assertEqual(told(self.show(self.folder)['messages'][1]), ['I look first.', 'Read api.py', 'Found it: **every page** counts again.'])
        (self.folder / 'chat.json').write_text(json.dumps(dict(chat, turn=None)))
        shown = self.show(self.folder)
        said = [told(message) for message in shown['messages'] if 'steps' in message]
        self.assertEqual(said, [['I look first.', 'Read api.py', TWO], ['I look first.', TWO + '\n3. neither'], ['Its log is not there']])
        self.assertEqual(shown['updated'], 7)               # it is as old as it was
        self.assertNotIn('by', shown['messages'][1])        # forge's own, as a chat without a setup was all along
        for log in self.folder.glob('turns/*/side.log'):
            log.unlink()
        self.assertEqual([told(message) for message in self.show(self.folder)['messages'] if 'steps' in message], said)


# claude's real help lists these; the shared fake's does not, and preflight checks every flag.
FAKE_CLAUDE = forge.FAKE.replace("--always-approve'", "--always-approve --settings --mcp-config --strict-mcp-config'")
PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 32


class SetupTests(ChatCase):
    """A chat with an agent of its own (--setup), what its messages carry, and what its answers took."""

    def setUp(self):
        super().setUp()
        (self.bin / 'claude').write_text(FAKE_CLAUDE)
        self.skill = self.root / 'ext' / 'skills' / 'canvas'
        self.skill.mkdir(parents=True)
        (self.skill / 'SKILL.md').write_text('---\nname: canvas\ndescription: draws\n---\nDRAW_WELL\n')

    def setup_file(self, **change):
        data = {'brief': 'You are the designer of this board.',
                'agent': {'name': 'designer', 'instructions': 'Small steps.', 'skills': [{'path': str(self.skill), 'name': 'design-canvas'}]},
                'servers': [{'name': 'forge', 'command': ['forge-dash', 'mcp'],
                             'tools': [{'name': 'design__add', 'title': 'Add a frame'}]}],
                'about': {'extension': 'design', 'chat': 'designer'}}
        data.update(change)
        path = self.root / 'setup.json'
        path.write_text(json.dumps(data))
        return path

    def test_the_agent_answers_with_its_brief_its_skill_and_its_tools(self):
        folder, _ = self.new('opus')
        self.answers('Added a frame.')
        said = self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(), stdin='Add a login screen')
        self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
        shown = self.state(said)
        self.assertEqual(shown['about'], {'extension': 'design', 'chat': 'designer'})
        self.assertEqual(shown['messages'][-1]['text'], 'Added a frame.')
        self.assertGreaterEqual(shown['messages'][-1].get('seconds', 0), 0)
        turn = folder / 'turns' / '1'
        delivered = (turn / 'side.delivered').read_text()
        self.assertTrue(delivered.startswith('<forge-agent name="designer">\nSmall steps.\n</forge-agent>'), delivered)
        self.assertIn('You are the designer of this board.', delivered)
        self.assertNotIn('about to start a forge run', delivered)
        command = (turn / 'side.cmd').read_text()
        self.assertIn('--mcp-config', command)
        self.assertIn('mcp__forge', command)
        self.assertIn('--disallowed-tools', command)      # still read-only in the repository
        self.assertIn('--allowedTools Bash', command)     # and free to run what it reads with
        self.assertTrue((turn / 'side.skillset' / '.claude' / 'skills' / 'design-canvas' / 'SKILL.md').is_file())
        listed = self.state(self.chat('list'))['chats']
        self.assertEqual(listed[0]['about'], {'extension': 'design', 'chat': 'designer'})

    def test_an_agent_somebody_else_wrote_is_held_to_reading(self):
        folder, _ = self.new('opus')
        self.answers('One.')
        said = self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(commands='read'), stdin='Hi')
        self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
        command = (folder / 'turns' / '1' / 'side.cmd').read_text()
        self.assertIn('--permission-mode default', command)
        self.assertNotIn('Bash', command)
        self.assertIn('mcp__forge', command)
        # Also when a brief is all there is of it.
        folder, _ = self.new('opus')
        self.answers('Two.')
        said = self.chat('say', folder, '--text-file', '-', '--setup',
                         self.setup_file(agent=None, servers=[], commands='read'), stdin='Hi')
        self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
        self.assertNotIn('Bash', (folder / 'turns' / '1' / 'side.cmd').read_text())

    def test_the_session_goes_on_until_the_agent_changes(self):
        folder, _ = self.new()
        self.answers('One.', 'Two.', 'Three.')
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(), stdin='First').returncode, 0)
        # The same agent with another tool: the session goes on, told only what is new.
        servers = [{'name': 'forge', 'command': ['forge-dash', 'mcp'], 'tools': [{'name': 'design__look'}]}]
        second = self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(servers=servers), stdin='Second')
        self.assertEqual(second.returncode, 0, second.stderr)
        self.assertEqual((folder / 'turns' / '2' / 'side.delivered').read_text(), 'Second\n')
        self.assertIn('resume', (folder / 'turns' / '2' / 'side.cmd').read_text())
        # Its skill changed: a new session gets the whole talk, and the skill again.
        (self.skill / 'SKILL.md').write_text('---\nname: canvas\ndescription: draws\n---\nDRAW_BETTER\n')
        third = self.chat('say', folder, '--text-file', '-', stdin='Third')
        self.assertEqual(third.returncode, 0, third.stderr)
        delivered = (folder / 'turns' / '3' / 'side.delivered').read_text()
        self.assertNotIn('resume', (folder / 'turns' / '3' / 'side.cmd').read_text())
        for text in ('DRAW_BETTER', 'Small steps.', '[user]\nFirst', 'Two.', '[user]\nThird'):
            self.assertIn(text, delivered)

    def test_a_chat_goes_to_another_and_back_and_each_answer_says_whose_it_is(self):
        folder, _ = self.new()
        self.answers('A login page is missing.', 'Drew it.', 'Made it blue.', 'Three tasks then.')
        who, turn = {'extension': 'design', 'chat': 'designer', 'title': 'Design'}, lambda n, name: (folder / 'turns' / str(n) / name).read_text()
        say = lambda text: self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin=text).returncode, 0)
        say('What is missing?')
        was = self.show(folder)['updated']
        # Handing it over sends nothing and says nothing.
        handed = self.state(self.chat('hand', folder, '--setup', self.setup_file(about=who)))
        self.assertEqual((handed['about'], len(handed['messages']), handed['updated']), (who, 2, was))
        self.assertFalse((folder / 'turns' / '2').exists())
        say('Draw it')
        self.assertIn('You are the designer of this board.', turn(2, 'side.delivered'))
        self.assertIn('[assistant: forge]\nA login page is missing.', turn(2, 'side.delivered'))
        self.assertIn("another assistant's", turn(2, 'side.delivered'))
        say('In blue')
        self.assertEqual(turn(3, 'side.delivered'), 'In blue\n')
        # forge goes on in its own session, and is told what was said without it.
        self.assertIsNone(self.state(self.chat('hand', folder))['about'])
        say('How would you split it?')
        back = turn(4, 'side.delivered')
        self.assertIn('resume', turn(4, 'side.cmd'))
        for text in ('[user]\nDraw it', '[assistant: Design]\nDrew it.', '[assistant: Design]\nMade it blue.'):
            self.assertIn(text, back)
        self.assertNotIn('What is missing?', back)
        self.assertTrue(back.endswith('</conversation>\n\nHow would you split it?\n'), back)
        self.assertEqual([m.get('by') for m in self.show(folder)['messages'] if m['role'] == 'assistant'], [None, who, who, None])
        self.assertIsNone(self.show(folder)['began'])
        self.assertEqual(self.show(folder)['hands'], 2)        # for a program that keeps two readings of it

    def test_a_chat_knows_who_began_it(self):
        folder, _ = self.new()
        who = {'extension': 'design', 'chat': 'designer', 'title': 'Design'}
        self.assertEqual(self.chat('hand', folder, '--setup', self.setup_file(about=who)).returncode, 0)
        self.assertEqual(self.show(folder)['began'], who)      # nobody answered yet: whoever has it will
        self.answers('Drew it.')
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='Draw it').returncode, 0)
        self.assertIsNone(self.state(self.chat('hand', folder))['about'])
        self.assertEqual(self.show(folder)['began'], who)

    def test_a_goal_drafted_after_it_came_back_has_what_the_other_said(self):
        folder, _ = self.new()
        self.answers('One page.', 'Drew it.', '# Build the login page')
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='A login page').returncode, 0)
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(), stdin='Draw it').returncode, 0)
        self.assertEqual(self.chat('hand', folder).returncode, 0)
        self.assertEqual(self.chat('goal', folder).returncode, 0)
        sent = (folder / 'turns' / '3' / 'side.delivered').read_text()
        self.assertIn('[assistant: another]\nDrew it.', sent)      # its setup did not say what it is called
        self.assertIn("Now write the goal forge's planner will get", sent)
        # A run finds the board by the path that the goal gives.
        self.assertIn('name it by its path in the repository', sent)

    def knows_file(self, text='There is an extension: Design draws.', **more):
        data = {'text': text, 'servers': [{'name': 'forge', 'command': ['forge-dash', 'mcp'], 'call': ['forge-dash', 'ext', 'call', '{tool}'],
                                           'tools': [{'name': 'ci__why', 'title': 'Find why a run failed'}]}], **more}
        path = self.root / 'knows.json'
        path.write_text(json.dumps(data))
        return path

    def test_forge_is_told_what_it_knows_besides_its_brief_and_told_again_when_that_changed(self):
        folder, _ = self.new()
        self.answers('One.', 'Two.', 'Three.')

        def say(n, text, *flags):
            said = self.chat('say', folder, '--text-file', '-', *flags, stdin=text)
            self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
            return (folder / 'turns' / str(n) / 'side.delivered').read_text()

        first = say(1, 'First', '--knows', self.knows_file())
        self.assertIn('about to start a forge run', first)
        self.assertLess(first.index('about to start a forge run'), first.index('There is an extension: Design draws.'))
        self.assertLess(first.index('There is an extension: Design draws.'), first.index('<conversation>'))
        self.assertIn('mcp_servers.forge', (folder / 'turns' / '1' / 'side.cmd').read_text())
        self.assertIsNone(self.state(self.chat('show', folder))['about'])      # it is forge's own chat all the same
        self.assertEqual(say(2, 'Second', '--knows', self.knows_file()), 'Second\n')
        third = say(3, 'Third', '--knows', self.knows_file('There is none now.'))
        self.assertIn('resume', (folder / 'turns' / '3' / 'side.cmd').read_text())
        self.assertTrue(third.startswith('This is how it stands now'), third)
        self.assertTrue(third.endswith('There is none now.\n\nThird\n'), third)

    def test_what_forge_knows_is_for_forge_alone(self):
        folder, _ = self.new('opus')
        self.answers('A frame.', 'A goal.')
        said = self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(servers=[]), '--knows', self.knows_file(), stdin='Draw')
        self.assertEqual(said.returncode, 0, said.stderr + said.stdout)
        turn = folder / 'turns' / '1'
        self.assertNotIn('There is an extension', (turn / 'side.delivered').read_text())
        self.assertNotIn('mcp__forge', (turn / 'side.cmd').read_text())
        # A goal is not about the extensions either, and the message after it is told of them.
        self.assertEqual(self.chat('hand', folder).returncode, 0)
        self.answers('# A goal', 'Sure.')
        self.assertEqual(self.chat('goal', folder).returncode, 0)
        self.assertNotIn('There is an extension', (folder / 'turns' / '2' / 'side.delivered').read_text())
        self.assertEqual(self.chat('say', folder, '--text-file', '-', stdin='And then?').returncode, 0)
        self.assertIn('There is an extension', (folder / 'turns' / '3' / 'side.delivered').read_text())

    def test_forge_is_known_to_the_app_and_has_no_skill_of_the_persons_in_a_chat(self):
        # With the skill of an extension forge made a model by itself, in the chat, where nobody saw it grow.
        folder, _ = self.new('opus')
        self.answers('Model can.', 'A frame.')
        cli = self.bin / 'claude'                              # the fixture's does not list --tools, as an old one
        cli.write_text(cli.read_text().replace("print('--resume ", "print('--resume --tools ", 1))
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--knows', self.knows_file(), stdin='A lamp').returncode, 0)
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--setup', self.setup_file(servers=[]), stdin='Draw').returncode, 0)
        first, second = ((folder / 'turns' / n / 'side.cmd').read_text() for n in '12')
        self.assertIn('mcp__forge', first)
        self.assertRegex(first, r'--tools \S*Bash\S*ToolSearch ')
        self.assertNotIn('Skill', first)
        self.assertNotIn('--tools ', second)                   # an extension's agent loads the skills that it names

        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        with unittest.mock.patch.object(forge_chat.subprocess, 'run') as run:
            for forge in (True, False):
                forge_chat.dispatch(folder, 'opus', [self.repo], 60, None, forge=forge)
                self.assertEqual(run.call_args.kwargs['env'].get('FORGE_PLANNING_CHAT'), '1' if forge else None)

    def test_forge_answers_without_its_tools_where_a_harness_takes_none(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        import forge_skillset
        chat = {'knows': {'servers': json.loads(self.knows_file().read_text())['servers']}}
        for has, harness in ((True, 'kimi'), (True, 'grok'), (False, 'antigravity')):
            spec = forge_chat.agent_spec(chat, False)
            run = self.root / harness
            run.mkdir()
            (run / 'prompt').write_text('Hi')
            record = forge_skillset.prepare(spec, harness, 'side', str(run), str(self.repo), str(run / 'prompt'))
            self.assertEqual(bool(record.get('servers')), has, harness)
        with self.assertRaises(forge_skillset.Refused):        # the agent that works through its tools needs them
            forge_skillset.prepare(dict(spec, without_servers=False), 'antigravity', 'side', str(run), str(self.repo), str(run / 'prompt'))

    def test_nobody_is_handed_a_chat_while_it_is_answered(self):
        folder, _ = self.new()
        self.answers('Late.', sleep=30)
        self.assertEqual(self.chat('say', folder, '--detach', '--text-file', '-', stdin='Hi').returncode, 0)
        handed = self.chat('hand', folder, '--setup', self.setup_file())
        self.assertEqual(handed.returncode, 3)
        self.assertIn('still answering', handed.stderr)
        stopped = self.state(self.chat('stop', folder))
        self.assertNotIn('by', stopped['messages'][-1])

    def test_the_answers_of_an_earlier_forges_chat_are_of_who_answered_it(self):
        folder, _ = self.new()
        chat = json.loads((folder / 'chat.json').read_text())
        about = {'extension': 'design', 'chat': 'designer'}
        chat.update(v=2, setup={'brief': 'You draw.', 'about': about}, messages=[
            dict(n=1, role='user', kind='message', text='Draw', at=1), dict(n=2, role='assistant', kind='message', text='Drew.', at=2)])
        (folder / 'chat.json').write_text(json.dumps(chat))
        self.assertEqual(self.chat('hand', folder).returncode, 0)
        self.assertEqual([m.get('by') for m in self.show(folder)['messages']], [None, about])

    def test_a_message_carries_what_it_is_about_and_its_pictures(self):
        folder = self.new()[0].resolve()   # what the prompt names: macOS's /var is /private/var
        self.answers('A login screen.', 'As before.')
        picture = self.root / 'shot.png'
        picture.write_bytes(PNG)
        context = self.root / 'context.json'
        context.write_text(json.dumps([{'title': 'Frame "Home"', 'text': '<h1>Hi</h1>', 'icon': 'frame'}]))
        said = self.chat('say', folder, '--text-file', '-', '--context-file', context, '--image', picture, stdin='What is this?')
        self.assertEqual(said.returncode, 0, said.stderr)
        picture.unlink()        # the chat has a copy
        message = self.state(said)['messages'][0]
        self.assertEqual(message['context'], [{'title': 'Frame "Home"', 'text': '<h1>Hi</h1>', 'icon': 'frame'}])
        self.assertEqual(message['images'], ['turns/1/picture-1.png'])
        self.assertEqual((folder / 'turns' / '1' / 'picture-1.png').read_bytes(), PNG)
        prompt = (folder / 'turns' / '1' / 'prompt.txt').read_text()
        self.assertIn('What is this?\n\n<context>\n<item title="Frame \\"Home\\"">\n<h1>Hi</h1>\n</item>\n</context>', prompt)
        self.assertIn(str(folder / 'turns' / '1' / 'picture-1.png'), prompt)
        # Another model starts a session of its own: the picture comes with the talk, in the turn's own folder.
        again = self.chat('say', folder, '--text-file', '-', '--model', 'opus', stdin='And now?')
        self.assertEqual(again.returncode, 0, again.stderr)
        kept = folder / 'turns' / '2' / '1-picture-1.png'
        self.assertEqual(kept.read_bytes(), PNG)
        self.assertIn(str(kept), (folder / 'turns' / '2' / 'prompt.txt').read_text())

    def test_what_is_not_a_setup_a_context_or_a_picture_is_refused(self):
        folder, _ = self.new()
        bad = self.root / 'bad.json'
        for data in ([], {'agent': {}}, {'agent': {'name': 'x', 'skills': [{'path': 'relative'}]}}, {'agent': {'name': 'x', 'mode': 'loud'}},
                     {'servers': [{'name': 'forge'}]}, {'who': 1}, {'about': 'x'}, {'brief': 7}, {'commands': 'some'}):
            bad.write_text(json.dumps(data))
            result = self.chat('say', folder, '--text-file', '-', '--setup', bad, stdin='hi')
            self.assertEqual(result.returncode, 2, (data, result.stderr))
        for data in ({}, [{'text': 'x'}], [{'title': 'a', 'text': 'x' * 8001}], [{'title': str(i)} for i in range(9)]):
            bad.write_text(json.dumps(data))
            result = self.chat('say', folder, '--text-file', '-', '--context-file', bad, stdin='hi')
            self.assertEqual(result.returncode, 2, (data, result.stderr))
        bad.write_bytes(b'not a picture')
        self.assertEqual(self.chat('say', folder, '--text-file', '-', '--image', bad, stdin='hi').returncode, 2)
        self.assertEqual(self.show(folder)['messages'], [])

    def test_the_steps_read_the_same_whatever_the_harness_calls_its_tools(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        import forge_chat
        setup = json.loads(self.setup_file().read_text())
        for name in ('mcp__forge__design__add', 'forge.design__add', 'forge_design__add'):
            events = [dict(kind='message', text='A frame first.'),
                      dict(kind='tool', tool=name, input='{"name": "Home", "width": 390, "layers": [1, 2]}'),
                      dict(kind='tool', tool='Read', target='/repo/src/app.css'),
                      dict(kind='tool', tool='TodoWrite', input='[]'),
                      dict(kind='command', command='forge-dash ext call design__add --fields -'),
                      dict(kind='command', command='git log\ngit status', error=True),
                      dict(kind='message', text='Done.')]
            steps = forge_chat.steps_of(events, setup['servers'], '/repo', '/chat', 'Done.')
            self.assertEqual(steps, [
                dict(kind='say', title='', text='A frame first.'),
                dict(kind='tool', title='Add a frame', text='name: Home, width: 390, layers: 2 items', tool='design__add'),
                dict(kind='read', title='Read', text='src/app.css'),
                dict(kind='tool', title='Add a frame', text='', tool='design__add'),
                dict(kind='command', title='Ran', text='git log', error=True)])


if __name__ == '__main__':
    unittest.main()
