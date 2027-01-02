"""The skills marketplace from forge (#236): an index and an upstream served from files, a fake home with
claude, codex and opencode on PATH. Install puts a skill where those three load it, checks every file and
runs none; update follows the index to a new commit; a folder installed by hand or changed since is never
replaced without --force; remove takes only marketplace copies; the end-of-run notice tells once a day."""
import errno
import json
import os
from pathlib import Path
import socket
import ssl
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
import urllib.error

import dataset_isolation  # noqa: F401  (throwaway config and data homes for this process)

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_market  # noqa: E402
import forge_skills  # noqa: E402

CLI = ROOT / 'scripts' / 'forge-skills.py'
MARKER = 'ran.marker'


class Market(unittest.TestCase):
    """A fake user (HOME, config and state homes, a PATH with claude, codex and opencode) and a fake
    marketplace: index.json plus a raw/ tree laid out as raw.githubusercontent.com serves files."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home, self.raw, self.bin = self.root / 'home', self.root / 'raw', self.root / 'bin'
        for folder in (self.home, self.raw, self.bin, self.root / 'config', self.root / 'state'):
            folder.mkdir()
        for name in ('claude', 'codex', 'opencode'):
            tool = self.bin / name
            tool.write_text('#!/bin/sh\nexit 0\n')
            tool.chmod(0o755)
            if os.name == 'nt':
                (self.bin / f'{name}.cmd').write_text('@exit /b 0\r\n')
        self.index_file = self.root / 'index.json'
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(('FORGE_', 'XDG_', 'OPENCODE_', 'GROK_', 'CODEX_', 'CLAUDE_')) and k != 'CI'}
        self.env.update(HOME=str(self.home), USERPROFILE=str(self.home), XDG_CONFIG_HOME=str(self.root / 'config'),
                        XDG_STATE_HOME=str(self.root / 'state'), PATH=str(self.bin), FORGE_UPDATE_CHECK='off',
                        FORGE_SKILLS_INDEX=str(self.index_file), FORGE_SKILLS_RAW=self.raw.as_uri(),
                        FORGE_DATA_HOME=os.environ['FORGE_DATA_HOME'])
        self.entries = {}

    # --- the fake marketplace ---

    def publish(self, name='tidy', commit='1' * 40, files=None, version='1.0.0', repo='acme/skills', path=None,
                harnesses=None, tags=('cleanup',)):
        """Put a skill's files at raw/<repo>/<commit>/<path>/ and its pinned entry in the index."""
        path = path or f'skills/{name}'
        files = files if files is not None else self.files(name)
        listed = []
        for rel, (body, executable) in sorted(files.items()):
            target = self.raw.joinpath(*repo.split('/'), commit, *path.split('/'), *rel.split('/'))
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(body)
            item = {'path': rel, 'size': len(body), 'sha1': forge_market.blob_sha1(body)}
            if executable:
                item['exec'] = True
            listed.append(item)
        self.entries[name] = {
            'name': name, 'description': f'{name} cleans things up', 'repo': repo, 'path': path, 'license': 'MIT',
            'harnesses': list(harnesses or forge_skills.HARNESSES), 'tags': list(tags), 'version': version,
            'commit': commit, 'updated': '2026-12-09', 'files': listed}
        self.write_index()
        return self.entries[name]

    def write_index(self):
        skills = [self.entries[n] for n in sorted(self.entries)]
        self.index_file.write_text(json.dumps({'version': 1, 'skills': skills}, indent=1), encoding='utf-8')

    def files(self, name, body='Tidy up.\n'):
        """A skill with a script that would leave a marker beside the skill if anything ran it."""
        script = f'#!/bin/sh\ntouch "$(dirname "$0")/../{MARKER}"\n'.encode()
        return {'SKILL.md': (f'---\nname: {name}\ndescription: {name} cleans things up\n---\n{body}'.encode(), False),
                'scripts/run.sh': (script, True),
                'reference/notes.md': (b'# Notes\n', False)}

    # --- running forge ---

    def cli(self, *args, **env):
        merged = dict(self.env, **env)
        return subprocess.run([sys.executable, str(CLI), *args], env=merged, cwd=str(self.root), capture_output=True,
                              text=True, timeout=120, stdin=subprocess.DEVNULL)

    def ok(self, *args, **env):
        result = self.cli(*args, **env)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result

    def folder(self, *parts):
        return self.home.joinpath(*parts)

    def manifest(self, folder):
        return json.loads((folder / '.forge-skill.json').read_text(encoding='utf-8'))

    def catalogue_entry(self, name):
        data = json.loads(self.ok('list', '--json', '--no-project').stdout)
        hits = [e for e in data['skills'] if e['name'] == name]
        self.assertEqual(len(hits), 1, [e['id'] for e in data['skills']])
        return hits[0]


class IndexTests(Market):

    def test_entries_that_could_write_outside_their_folder_are_left_out(self):
        good = self.publish()
        cases = {
            'a path that climbs out': dict(files=[dict(good['files'][0], path='../../.bashrc')]),
            'an absolute path': dict(files=[dict(good['files'][0], path='/etc/passwd')]),
            'a backslash': dict(files=[dict(good['files'][0], path='scripts\\run.sh')]),
            'a drive': dict(files=[dict(good['files'][0], path='C:/x')]),
            'a repository path that climbs out': dict(path='../x'),
            'no SKILL.md': dict(files=[f for f in good['files'] if f['path'] != 'SKILL.md']),
            'forge\'s own file': dict(files=good['files'] + [dict(good['files'][0], path='.forge-skill.json')]),
            'a file that is also a folder': dict(files=good['files'] + [dict(good['files'][0], path='scripts')]),
            'the same file twice in different case': dict(files=good['files'] + [dict(good['files'][0], path='skill.md')]),
            'a short sha1': dict(files=[dict(good['files'][0], sha1='abc')]),
            'a short commit': dict(commit='abc123'),
            'a name with a slash': dict(name='a/b'),
            'too large': dict(files=[dict(good['files'][0], size=forge_market.MAX_BYTES + 1)]),
        }
        for label, change in cases.items():
            with self.subTest(label):
                entry = dict(good, **change)
                entries, problems = forge_market.parse_index(json.dumps({'version': 1, 'skills': [entry]}).encode())
                self.assertEqual(entries, {}, label)
                self.assertTrue(problems, label)
        entries, problems = forge_market.parse_index(json.dumps({'version': 1, 'skills': [good]}).encode())
        self.assertEqual((list(entries), problems), (['tidy'], []))  # positive control

    def test_a_newer_index_format_is_refused_with_a_hint(self):
        with self.assertRaisesRegex(forge_market.MarketError, 'forge update'):
            forge_market.parse_index(b'{"version": 2, "skills": []}')

    def test_an_address_that_does_not_answer_is_said_in_words(self):
        github = 'GitHub cannot be reached. This computer seems to be offline, or GitHub is down '
        here = 'https://raw.githubusercontent.com/acme/skills/main/index.json'
        cases = {
            github + '(Name or service not known)': (here, socket.gaierror(-2, 'Name or service not known')),
            github + '(Network is unreachable)': (here, OSError(errno.ENETUNREACH, 'Network is unreachable')),
            github + '(Connection refused)': (here, ConnectionRefusedError(errno.ECONNREFUSED, 'Connection refused')),
            github + '(no answer in time)': (here, socket.timeout('timed out')),
            'skills.example cannot be reached. This computer seems to be offline, or skills.example is down (no answer in time)':
                ('https://skills.example/index.json', TimeoutError('timed out')),
            # A proxy or a certificate did answer: what they say is what helps.
            f'{here}: Tunnel connection failed: 403 Forbidden': (here, OSError('Tunnel connection failed: 403 Forbidden')),
            f'{here}: certificate verify failed': (here, ssl.SSLCertVerificationError(1, 'certificate verify failed')),
        }
        for said, (where, reason) in cases.items():
            for error in (urllib.error.URLError(reason), reason):   # while it connects, and while it reads
                with self.subTest(said, error=type(error).__name__), \
                        mock.patch('urllib.request.urlopen', side_effect=error):
                    with self.assertRaises(forge_market.MarketError) as raised:
                        forge_market.fetch(where)
                    self.assertEqual(str(raised.exception), said)

    def test_the_kept_copy_says_why_it_is_shown(self):
        self.publish()
        self.assertNotIn('could not be read', self.ok('search').stdout)
        kept = self.root / 'state' / 'forge' / 'skills-index.json'
        copy = json.loads(kept.read_text(encoding='utf-8'))
        kept.write_text(json.dumps(dict(copy, fetched=copy['fetched'] - 2 * 3600)), encoding='utf-8')
        self.index_file.unlink()
        note = 'The index could not be read just now, so this is the copy fetched 2 hours ago: '
        found = self.ok('search').stdout.splitlines()
        self.assertRegex(found[0], r'1 of 1 skills \(index fetched 2 hours ago\)$')
        self.assertTrue(found[1].startswith(note), found[1])
        self.assertIn(f'  note     {note}', self.ok('install', 'tidy', '--dry-run').stdout)

    def test_one_reason_for_every_file_is_said_once(self):
        entry = self.publish()
        with mock.patch.object(forge_market, 'fetch', side_effect=forge_market.MarketError('GitHub cannot be reached')):
            with self.assertRaises(forge_market.MarketError) as raised:
                forge_market.download(entry, self.root / 'staged')
        self.assertEqual(str(raised.exception), 'tidy: 3 of 3 files could not be fetched or failed their check: GitHub cannot be reached')

    def test_an_entry_not_pinned_yet_is_listed_but_not_installed(self):
        self.publish()
        self.entries['fresh'] = {'name': 'fresh', 'repo': 'acme/fresh', 'path': '.', 'license': 'MIT',
                                 'harnesses': ['claude'], 'tags': ['new']}
        self.write_index()
        found = self.ok('search', 'new')
        self.assertIn('fresh', found.stdout)
        self.assertIn('not pinned yet', found.stdout)
        result = self.cli('install', 'fresh', '--yes')
        self.assertEqual(result.returncode, 1)
        self.assertIn('not pinned', result.stderr)

    def test_in_a_repository_pi_and_kimi_share_the_folder_that_others_read(self):
        repo = self.root / 'a repository'
        repo.mkdir()

        def places(*names):
            return {t['root'].relative_to(repo).as_posix(): t['for'] for t in forge_market.targets(names, self.env, self.home, repo)}
        # pi loads it from there only once the user trusts the project, and would then find a second copy in its own folder
        self.assertEqual(places('codex', 'pi', 'kimi'), {'.agents/skills': ['codex', 'pi', 'kimi']})
        self.assertEqual(places('pi'), {'.agents/skills': ['pi']})
        self.assertEqual(places('kimi'), {'.kimi-code/skills': ['kimi']})

    def test_one_copy_per_harness_folder_and_no_harness_sees_two(self):
        env = dict(self.env)
        plan = forge_market.targets(forge_skills.HARNESSES, env, self.home)
        roots = {str(t['root']): t['for'] for t in plan}
        self.assertEqual(roots, {
            str(self.folder('.claude', 'skills')): ['claude', 'opencode', 'grok'],
            str(self.folder('.openclaude', 'skills')): ['openclaude'],
            str(self.folder('.codex', 'skills')): ['codex'],
            str(self.folder('.gemini', 'config', 'skills')): ['antigravity'],
            str(self.folder('.pi', 'agent', 'skills')): ['pi'],
            str(self.folder('.kimi-code', 'skills')): ['kimi'],
            str(self.folder('.copilot', 'skills')): ['copilot'],
            str(self.folder('.qwen', 'skills')): ['qwen'],
            str(self.folder('.vibe', 'skills')): ['vibe']})
        env['OPENCODE_DISABLE_CLAUDE_CODE_SKILLS'] = '1'
        plan = forge_market.targets(['claude', 'opencode'], env, self.home)
        self.assertEqual([str(t['root']) for t in plan],
                         [str(self.folder('.claude', 'skills')), str(self.root / 'config' / 'opencode' / 'skills')])


class InstallTests(Market):

    def test_install_puts_the_skill_where_claude_codex_and_opencode_load_it(self):
        self.publish()
        dry = self.ok('install', 'tidy', '--dry-run')
        for text in ('tidy 1.0.0', 'license MIT', 'acme/skills, skills/tidy at 111111111111', 'nothing in them runs'):
            self.assertIn(text, dry.stdout)
        self.assertFalse(self.folder('.claude', 'skills', 'tidy').exists())   # a dry run writes nothing
        result = self.ok('install', 'tidy')
        self.assertIn('Installed tidy 1.0.0 for claude, codex, opencode.', result.stdout)
        claude, codex = self.folder('.claude', 'skills', 'tidy'), self.folder('.codex', 'skills', 'tidy')
        for copy in (claude, codex):
            self.assertEqual((copy / 'reference' / 'notes.md').read_bytes(), b'# Notes\n')
            self.assertEqual(self.manifest(copy)['commit'], '1' * 40)
            self.assertEqual(forge_market.changed_files(copy, self.manifest(copy)['files']), [])
            if os.name != 'nt':
                self.assertTrue(os.stat(copy / 'scripts' / 'run.sh').st_mode & stat.S_IXUSR)
                self.assertFalse(os.stat(copy / 'SKILL.md').st_mode & stat.S_IXUSR)
        self.assertEqual(self.manifest(claude)['harnesses'], ['claude', 'opencode'])
        self.assertFalse(self.folder('.config', 'opencode', 'skills').exists())  # opencode reads ~/.claude/skills
        self.assertEqual(list(self.home.rglob(MARKER)), [])                      # nothing a skill ships ran
        self.assertEqual([p.name for p in self.folder('.claude').iterdir()], ['skills'])  # no staging left behind
        entry = self.catalogue_entry('tidy')
        self.assertEqual(entry['source']['kind'], 'marketplace')
        self.assertEqual((entry['source']['commit'], entry['source']['version']), ('1' * 40, '1.0.0'))
        self.assertEqual(entry['source']['name'], 'tidy')        # what forge-ui passes to update and remove
        self.assertLessEqual({'claude', 'codex', 'opencode'}, set(entry['harnesses']))
        self.assertIn('marketplace acme/skills 1.0.0', self.ok('list', '--no-project').stdout)

    def test_a_file_that_fails_its_check_installs_nothing(self):
        self.publish()
        self.raw.joinpath('acme', 'skills', '1' * 40, 'skills', 'tidy', 'reference', 'notes.md').write_bytes(b'# Changed\n')
        result = self.cli('install', 'tidy', '--yes')
        self.assertEqual(result.returncode, 1, result.stdout)
        self.assertIn('reference/notes.md', result.stderr)
        self.assertIn('nothing was installed', result.stderr)
        self.assertFalse(self.folder('.claude', 'skills', 'tidy').exists())
        self.assertFalse(self.folder('.codex', 'skills', 'tidy').exists())

    def test_a_folder_installed_by_hand_is_never_replaced_without_force(self):
        self.publish()
        mine = self.folder('.claude', 'skills', 'tidy')
        mine.mkdir(parents=True)
        (mine / 'SKILL.md').write_text('---\nname: tidy\ndescription: my own\n---\nMine.\n')
        result = self.cli('install', 'tidy', '--yes')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('installed by hand', result.stdout)
        self.assertIn('--force', result.stdout)
        self.assertEqual((mine / 'SKILL.md').read_text(), '---\nname: tidy\ndescription: my own\n---\nMine.\n')
        self.assertFalse((mine / '.forge-skill.json').exists())
        self.assertTrue((self.folder('.codex', 'skills', 'tidy') / '.forge-skill.json').exists())  # the rest went in
        self.ok('install', 'tidy', '--force')
        self.assertEqual(self.manifest(mine)['commit'], '1' * 40)
        self.assertNotIn('Mine.', (mine / 'SKILL.md').read_text())

    @unittest.skipIf(os.name == 'nt', 'symlinks need privileges on Windows')
    def test_a_link_is_replaced_only_with_force_and_its_target_is_left_alone(self):
        self.publish()
        elsewhere = self.root / 'elsewhere'
        elsewhere.mkdir()
        (elsewhere / 'SKILL.md').write_text('---\nname: tidy\ndescription: linked\n---\n')
        link = self.folder('.claude', 'skills', 'tidy')
        link.parent.mkdir(parents=True)
        os.symlink(str(elsewhere), str(link))
        self.assertEqual(self.cli('install', 'tidy', '--yes', '--harness', 'claude').returncode, 1)
        self.assertTrue(link.is_symlink())
        self.ok('install', 'tidy', '--force', '--harness', 'claude')
        self.assertFalse(link.is_symlink())
        self.assertEqual(sorted(p.name for p in elsewhere.iterdir()), ['SKILL.md'])

    def test_no_harness_on_path_asks_for_one(self):
        self.publish(harnesses=['grok'])
        result = self.cli('install', 'tidy', '--yes')
        self.assertEqual(result.returncode, 1)
        self.assertIn('--harness', result.stderr)
        self.ok('install', 'tidy', '--harness', 'grok')
        self.assertTrue(self.folder('.grok', 'skills', 'tidy', 'SKILL.md').exists())

    def test_forge_s_own_name_and_unknown_skills_are_refused(self):
        self.publish()
        self.assertIn("forge's own skill", self.cli('install', 'forge', '--yes').stderr)
        missing = self.cli('install', 'tid', '--yes')
        self.assertEqual(missing.returncode, 1)
        self.assertIn('did you mean tidy', missing.stderr)

    def test_search_marks_what_is_installed_and_reads_the_cache_offline(self):
        self.publish()
        self.publish(name='lint', tags=('quality',))
        self.assertNotIn('tidy', self.ok('search', 'quality').stdout)
        self.ok('install', 'tidy')
        data = json.loads(self.ok('search', '--json').stdout)
        installed = {s['name']: [i['version'] for i in s['installed']] for s in data['skills']}
        self.assertEqual(installed, {'lint': [], 'tidy': ['1.0.0', '1.0.0']})
        self.index_file.unlink()                       # offline: the hour-old cache still answers
        offline = self.ok('search', '--refresh')
        self.assertIn('could not be read just now', offline.stdout)
        self.assertIn('[installed]', offline.stdout)


class UpdateTests(Market):

    def move(self, version='1.1.0', body='Tidy up, better.\n'):
        return self.publish(commit='2' * 40, version=version, files=self.files('tidy', body))

    def test_update_follows_the_index_to_its_new_commit(self):
        self.publish()
        self.ok('install', 'tidy')
        self.move()
        check = self.ok('update', '--check')
        self.assertIn('tidy  1.0.0 -> 1.1.0  has a newer version', check.stdout)
        self.assertEqual(self.manifest(self.folder('.claude', 'skills', 'tidy'))['commit'], '1' * 40)  # --check writes nothing
        result = self.ok('update')
        self.assertIn('tidy  1.0.0 -> 1.1.0  updated', result.stdout)
        for copy in (self.folder('.claude', 'skills', 'tidy'), self.folder('.codex', 'skills', 'tidy')):
            self.assertEqual(self.manifest(copy)['commit'], '2' * 40)
            self.assertIn('better', (copy / 'SKILL.md').read_text())
        self.assertEqual(self.catalogue_entry('tidy')['source']['version'], '1.1.0')
        self.assertIn('up to date', self.ok('update').stdout)
        self.assertEqual(list(self.home.rglob(MARKER)), [])

    def test_a_copy_changed_since_it_was_installed_is_left_alone(self):
        self.publish()
        self.ok('install', 'tidy')
        edited = self.folder('.codex', 'skills', 'tidy', 'SKILL.md')
        edited.write_text(edited.read_text() + 'My own rule.\n')
        self.move()
        result = self.cli('update')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('updated where it was unchanged', result.stdout)
        self.assertIn('changed since it was installed (SKILL.md)', result.stdout)
        self.assertIn('My own rule.', edited.read_text())
        self.assertEqual(self.manifest(self.folder('.claude', 'skills', 'tidy'))['commit'], '2' * 40)
        self.ok('update', '--force')
        self.assertNotIn('My own rule.', edited.read_text())

    def test_a_skill_gone_from_the_index_is_kept(self):
        self.publish()
        self.ok('install', 'tidy')
        del self.entries['tidy']
        self.publish(name='lint')
        self.assertIn('no longer in the marketplace index; kept as installed', self.ok('update').stdout)
        self.assertTrue(self.folder('.claude', 'skills', 'tidy', 'SKILL.md').exists())

    def test_the_end_of_run_notice_tells_once_a_day(self):
        self.publish()
        self.ok('install', 'tidy')
        self.move()
        on = dict(FORGE_UPDATE_CHECK='on')
        self.assertEqual(self.ok('notice', FORGE_UPDATE_CHECK='off').stdout, '')
        self.assertEqual(self.ok('notice', CI='true', **on).stdout, '')
        self.assertFalse((self.root / 'state' / 'forge' / 'skills-check.json').exists())  # off and CI ask nothing
        first = self.ok('notice', **on)
        self.assertEqual(first.stdout, 'forge: newer versions of 1 skill from the marketplace: tidy 1.0.0 -> 1.1.0. '
                                       'forge skills update installs them\n')
        self.assertEqual(self.ok('notice', **on).stdout, '')     # the same day: no second check
        state = self.root / 'state' / 'forge' / 'skills-check.json'
        data = json.loads(state.read_text())
        data['checked'] -= 25 * 3600
        state.write_text(json.dumps(data))
        self.index_file.unlink()                                  # a day later, offline: quiet, never failing
        offline = self.cli('notice', **on)
        self.assertEqual((offline.returncode, offline.stdout, offline.stderr), (0, '', ''))

    @unittest.skipIf(os.name == 'nt', 'the runners are shell scripts')
    def test_the_runners_call_the_notice_when_a_run_ends(self):
        # The three checks run side by side; each says its line on stderr, whole, and none can fail the run.
        skill, tmp = self.root / 'skill', self.root / 'tmp'
        (skill / 'scripts').mkdir(parents=True)
        tmp.mkdir()
        for name in ('version', 'skills', 'ripwire'):
            (skill / 'scripts' / f'forge-{name}.py').write_text(
                f"import sys, time\ntime.sleep(0.2)\nprint('{name}', *sys.argv[1:2])\nprint('noise', file=sys.stderr)\nsys.exit(3)\n")
        done = subprocess.run(['/bin/bash', '-c', 'set -e; SKILL_DIR="$1"; source "$2"; forge_update_notice; echo done', 'x', str(skill),
                               str(ROOT / 'scripts' / 'forge-metrics.sh')],
                              env=dict(self.env, TMPDIR=str(tmp), PATH=os.environ['PATH']), text=True, capture_output=True,
                              stdin=subprocess.DEVNULL)
        self.assertEqual((done.returncode, done.stdout), (0, 'done\n'), done.stderr)
        self.assertEqual(sorted(done.stderr.splitlines()), ['ripwire --notice', 'skills notice', 'version notice'])
        self.assertEqual(list(tmp.iterdir()), [])


class RemoveTests(Market):

    def test_remove_takes_marketplace_copies_and_leaves_one_installed_by_hand(self):
        self.publish()
        self.ok('install', 'tidy')
        mine = self.folder('.agents', 'skills', 'tidy')
        mine.mkdir(parents=True)
        (mine / 'SKILL.md').write_text('---\nname: tidy\ndescription: mine\n---\n')
        result = self.ok('remove', 'tidy')
        self.assertIn('Removed ~/.claude/skills/tidy', result.stdout.replace(os.sep, '/'))
        self.assertIn('was not installed from the marketplace', result.stdout)
        self.assertFalse(self.folder('.claude', 'skills', 'tidy').exists())
        self.assertFalse(self.folder('.codex', 'skills', 'tidy').exists())
        self.assertTrue((mine / 'SKILL.md').exists())
        again = self.cli('remove', 'tidy')
        self.assertEqual(again.returncode, 1)

    def test_remove_for_one_harness_says_who_else_loses_it(self):
        self.publish()
        self.ok('install', 'tidy')
        result = self.ok('remove', 'tidy', '--harness', 'opencode')
        self.assertIn('claude', result.stdout.split('read the same folder')[0])
        self.assertTrue(self.folder('.codex', 'skills', 'tidy').exists())
        self.assertFalse(self.folder('.claude', 'skills', 'tidy').exists())

    def test_a_changed_copy_is_removed_only_with_force(self):
        self.publish()
        self.ok('install', 'tidy', '--harness', 'codex')
        (self.folder('.codex', 'skills', 'tidy') / 'extra.md').write_text('mine\n')
        self.assertEqual(self.cli('remove', 'tidy').returncode, 1)
        self.assertTrue(self.folder('.codex', 'skills', 'tidy', 'extra.md').exists())
        self.ok('remove', 'tidy', '--force')
        self.assertFalse(self.folder('.codex', 'skills', 'tidy').exists())


if __name__ == '__main__':
    unittest.main()
