"""forge run chat: talk a run over with a model, then draft its goal (the dashboard app's planning chat).

Drives scripts/forge-run.py chat with test_forge's fake CLIs: a side dispatch is read-only, so the fake answers
it as a reviewer of the task `change` (key 'change.qa.N'), with the scenario's findings as its whole answer.
No real model is ever called.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import json
import subprocess
import sys
import time
import unittest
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
        self.assertEqual((last['role'], last['kind']), ('assistant', 'error'))
        self.assertTrue(last['text'].startswith('No answer:'), last['text'])
        self.assertEqual(self.show(folder)['state'], 'idle')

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
        self.assertEqual(forge_chat.writing(log, forge_chat.transcript(log)), 'Reading the config.')
        lines += [event('content_block_start', index=2, content_block={'type': 'text', 'text': ''}),
                  event('content_block_delta', index=2, delta={'type': 'text_delta', 'text': 'Use limits.toml'})]
        log.write_text('\n'.join(lines) + '\n')
        self.assertEqual(forge_chat.writing(log, forge_chat.transcript(log)), 'Use limits.toml')
        # Only the end of a long log is read: a cut first line is skipped.
        self.assertEqual(forge_chat.partial_text(log, cap=len(lines[-2]) + len(lines[-1]) + 12), 'Use limits.toml')
        self.assertIsNone(forge_chat.partial_text(self.root / 'none.log'))


if __name__ == '__main__':
    unittest.main()
