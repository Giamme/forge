"""Named agents (#237): the file format, validation against the skill catalogue, the two levels and the
name-clash rule, and the forge agents CLI."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import dataset_isolation  # noqa: F401  (throwaway config and data homes for this process)

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_agents  # noqa: E402
import forge_skills  # noqa: E402

CLI = ROOT / 'scripts' / 'forge-agents.py'


def skill(folder: Path, name, description='does a thing'):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: {description}\n---\nUse it.\n', encoding='utf-8')
    return folder


class AgentHome(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root / 'home'
        self.config = self.root / 'config'
        self.repo = self.root / 'repo'
        for d in (self.home, self.config, self.repo):
            d.mkdir()
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(('FORGE_', 'XDG_', 'OPENCODE_', 'GROK_', 'CODEX_', 'CLAUDE_')) and k != 'CI'}
        self.env.update(HOME=str(self.home), USERPROFILE=str(self.home), XDG_CONFIG_HOME=str(self.config))
        skill(self.home / '.claude' / 'skills' / 'impeccable', 'impeccable', 'design that holds up')
        skill(self.home / '.agents' / 'skills' / 'make-interfaces-feel-better', 'make-interfaces-feel-better')
        skill(self.home / '.claude' / 'skills' / 'pdf', 'pdf', 'fills forms')
        skill(self.home / '.codex' / 'skills' / 'pdf', 'pdf', 'reads aloud')
        skill(self.home / '.gemini' / 'skills' / 'loose', 'loose')

    def cli(self, *args, cwd=None):
        return subprocess.run([sys.executable, str(CLI), *args], env=self.env, cwd=str(cwd or self.repo),
                              capture_output=True, text=True, timeout=120)

    def catalogue(self):
        return forge_skills.scan(env=self.env, home=self.home)


class FormatTests(unittest.TestCase):
    def test_render_and_parse_round_trip(self):
        agent = forge_agents.new('ui', 'Builds UIs: "nice" ones', ['impeccable', 'pdf#abcd1234'], 'additive',
                                 ['dwarf'], 'additive', 'Line one.\n\nLine two: with a colon.')
        text = forge_agents.render(agent)
        self.assertTrue(text.startswith('---\nname: ui\n'))
        back = forge_agents.parse(text)
        for key in ('name', 'description', 'skills', 'mode', 'roles', 'fallback', 'instructions'):
            self.assertEqual(back[key], agent[key], key)
        self.assertEqual(back['yaml_problems'], [])

    def test_defaults_and_unknown_fields(self):
        agent = forge_agents.parse('---\nname: x\nskills: [a, b]\ncolour: blue\n---\n')
        self.assertEqual((agent['mode'], agent['fallback'], agent['roles']), ('isolated', 'refuse', []))
        self.assertEqual(agent['skills'], ['a', 'b'])
        self.assertEqual(agent['extra'], ['colour'])
        with self.assertRaises(forge_agents.AgentError):
            forge_agents.parse('no frontmatter')


class ValidationTests(AgentHome):
    def check(self, **fields):
        agent = forge_agents.new(fields.pop('name', 'ui'), **fields)
        return forge_agents.check(agent, self.catalogue(), rescan=False)

    def test_skills_resolve_against_the_catalogue(self):
        checked = self.check(skills=['impeccable', 'make-interfaces-feel-better'])
        self.assertEqual(checked['errors'], [])
        self.assertEqual([s['name'] for s in checked['skills']], ['impeccable', 'make-interfaces-feel-better'])
        self.assertTrue(checked['skills'][0]['path'].endswith(os.path.join('.claude', 'skills', 'impeccable')))

    def test_unknown_skills_are_refused_with_the_closest_names(self):
        checked = self.check(skills=['impecable'])
        self.assertEqual(checked['errors'], ['unknown skill impecable (closest: impeccable)'])

    def test_a_name_two_skills_share_needs_an_id(self):
        checked = self.check(skills=['pdf'])
        self.assertIn('names 2 different skills', checked['errors'][0])
        cat = self.catalogue()
        pinned = [e['id'] for e in cat['skills'] if e['name'] == 'pdf'][0]
        self.assertEqual(self.check(skills=[pinned])['errors'], [])

    def test_a_skill_no_harness_loads_is_a_note(self):
        checked = self.check(skills=['loose'])
        self.assertEqual(checked['errors'], [])
        self.assertIn('no harness loads loose', checked['warnings'][0])

    def test_fields_are_checked(self):
        errors = self.check(name='Bad Name', mode='strict', roles=['boss'], fallback='maybe')['errors']
        self.assertEqual(len(errors), 4, errors)

    def test_a_missing_skill_triggers_one_rescan(self):
        cat = self.catalogue()
        forge_skills.save(cat)   # the saved catalogue predates the new skill
        skill(self.home / '.claude' / 'skills' / 'fresh', 'fresh')
        # Path.home() reads USERPROFILE on Windows, HOME elsewhere
        with mock.patch.dict(os.environ, HOME=str(self.home), USERPROFILE=str(self.home), XDG_CONFIG_HOME=str(self.config)):
            checked = forge_agents.check(forge_agents.new('ui', skills=['fresh']), forge_skills.load())
        self.assertEqual(checked['errors'], [])


class NowTests(AgentHome):
    """What a person is told of an agent is about the skills that are here now, not those of the last scan."""

    def test_the_list_and_the_check_miss_a_skill_that_was_deleted_since_the_scan(self):
        name = forge_skills.scan(env=self.env, home=self.home)['skills'][0]['name']
        done = self.cli('create', 'keeper', '--skill', name)
        self.assertEqual(done.returncode, 0, done.stderr)

        def errors():
            listed = json.loads(self.cli('list', '--json', '--check').stdout)['agents'][0]['check']['errors']
            return listed, self.cli('check', 'keeper').returncode, self.cli('show', 'keeper').returncode

        self.assertEqual(errors(), ([], 0, 0))
        for path in forge_skills.load(self.config / 'forge' / 'skills.json')['skills'][0]['paths']:
            shutil.rmtree(path)
        listed, checked, shown = errors()
        self.assertIn(f'unknown skill {name}', listed[0])
        self.assertEqual((checked, shown), (1, 1))

    def test_a_repositorys_agent_may_use_a_skill_of_the_repository_which_the_saved_scan_does_not_cover(self):
        skill(self.repo / '.claude' / 'skills' / 'tokens', 'tokens')
        catalogue = str(ROOT / 'scripts' / 'forge-skills.py')
        subprocess.run([sys.executable, catalogue, 'scan', '--no-project', '--quiet'], env=self.env, check=True, capture_output=True)
        saved = self.config / 'forge' / 'skills.json'
        before = saved.read_text()
        self.assertEqual(self.cli('create', 'painter', '--level', 'repo', '--skill', 'tokens').returncode, 0)
        agent = json.loads(self.cli('list', '--json', '--check').stdout)['agents'][0]
        self.assertEqual((agent['check']['errors'], [s['name'] for s in agent['check']['skills']]), ([], ['tokens']))
        self.assertEqual(self.cli('check', 'painter').returncode, 0)
        shown = json.loads(self.cli('show', 'painter', '--json').stdout)
        self.assertEqual(shown['check']['errors'], [])
        self.assertEqual(saved.read_text(), before, 'what the saved catalogue covers is as it was')


class LevelTests(AgentHome):
    def test_create_show_and_where_each_skill_is_installed(self):
        done = self.cli('create', 'ui', '--skill', 'impeccable', '--skill', 'make-interfaces-feel-better', '--role', 'dwarf')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertTrue((self.config / 'forge' / 'agents' / 'ui.md').is_file())
        shown = self.cli('show', 'ui')
        self.assertEqual(shown.returncode, 0, shown.stderr)
        self.assertTrue(shown.stdout.startswith('ui  (user agent, '), shown.stdout)
        self.assertIn('impeccable', shown.stdout)
        self.assertIn('~/.claude/skills/impeccable', shown.stdout)
        self.assertIn('~/.agents/skills/make-interfaces-feel-better', shown.stdout)
        self.assertIn('roles        dwarf', shown.stdout)
        self.assertIn('openclaude   refused', shown.stdout)

    def test_an_agent_that_is_a_link_is_saved_where_it_leads_but_not_a_repositorys(self):
        kept = self.root / 'dots.md'
        for level, folder in (('repo', self.repo / '.forge' / 'agents'), ('user', self.config / 'forge' / 'agents')):
            folder.mkdir(parents=True)
            (folder / 'ui.md').symlink_to(kept)               # what a repository brings can lead anywhere
            done = self.cli('create', 'ui', '--skill', 'impeccable', '--level', level)
            self.assertEqual((done.returncode, (folder / 'ui.md').is_symlink(), kept.exists()), (0, level == 'user', level == 'user'), done.stderr)
        self.assertIn('impeccable', kept.read_text())

    def test_unknown_skill_refused_and_nothing_saved(self):
        done = self.cli('create', 'ui', '--skill', 'impecable')
        self.assertEqual(done.returncode, 2)
        self.assertIn('closest: impeccable', done.stderr)
        self.assertFalse((self.config / 'forge' / 'agents' / 'ui.md').exists())

    def test_the_repository_agent_wins_and_both_commands_say_so(self):
        self.assertEqual(self.cli('create', 'ui', '--skill', 'impeccable').returncode, 0)
        made = self.cli('create', 'ui', '--skill', 'make-interfaces-feel-better', '--level', 'repo')
        self.assertEqual(made.returncode, 0, made.stderr)
        self.assertIn('this one is the one in use', made.stdout)
        self.assertTrue((self.repo / '.forge' / 'agents' / 'ui.md').is_file())
        shown = self.cli('show', 'ui')
        self.assertIn('repository', shown.stdout)
        self.assertIn('shadows the user agent', shown.stdout)
        self.assertIn('make-interfaces-feel-better', shown.stdout)
        listed = json.loads(self.cli('list', '--json').stdout)['agents']
        self.assertEqual([(a['name'], a['level']) for a in listed], [('ui', 'repo')])
        # outside the repository the user agent is the one in use
        elsewhere = self.root / 'elsewhere'
        elsewhere.mkdir()
        self.assertIn('impeccable', self.cli('show', 'ui', cwd=elsewhere).stdout)
        removed = self.cli('remove', 'ui')
        self.assertEqual(removed.returncode, 0, removed.stderr)
        self.assertIn('user agent ui', removed.stdout)
        self.assertFalse((self.repo / '.forge' / 'agents' / 'ui.md').exists())

    def test_edit_flags(self):
        self.cli('create', 'ui', '--skill', 'impeccable')
        done = self.cli('edit', 'ui', '--add-skill', 'make-interfaces-feel-better', '--mode', 'additive',
                        '--description', 'UI work', '--instructions', 'Keep it small.')
        self.assertEqual(done.returncode, 0, done.stderr)
        agent = forge_agents.read(self.config / 'forge' / 'agents' / 'ui.md')
        self.assertEqual(agent['skills'], ['impeccable', 'make-interfaces-feel-better'])
        self.assertEqual((agent['mode'], agent['description'], agent['instructions']),
                         ('additive', 'UI work', 'Keep it small.'))
        self.assertEqual(self.cli('edit', 'ui', '--remove-skill', 'nope').returncode, 2)
        self.assertEqual(self.cli('edit', 'ui').returncode, 2)
        self.assertEqual(self.cli('edit', 'ui', '--skill', 'impecable').returncode, 2)
        self.assertEqual(forge_agents.read(self.config / 'forge' / 'agents' / 'ui.md')['skills'],
                         ['impeccable', 'make-interfaces-feel-better'])

    def test_check_and_create_refuses_a_second_one(self):
        self.cli('create', 'ui', '--skill', 'impeccable')
        self.assertEqual(self.cli('create', 'ui', '--skill', 'pdf').returncode, 2)
        (self.config / 'forge' / 'agents' / 'broken.md').write_text('---\nname: broken\nskills: [ghost]\n---\n')
        checked = self.cli('check', '--json')
        self.assertEqual(checked.returncode, 1)
        data = json.loads(checked.stdout)
        self.assertEqual(data['ui']['errors'], [])
        self.assertIn('unknown skill ghost', data['broken']['errors'][0])


class JsonTests(AgentHome):
    """What forge-ui's Agents screen reads (#239): list --json --check, the outcome of a change as JSON, and
    instructions on stdin."""

    def test_create_with_json_prints_the_saved_agent_and_its_check(self):
        done = subprocess.run([sys.executable, str(CLI), 'create', 'ui', '--skill', 'impeccable', '--role', 'dwarf',
                               '--instructions-file', '-', '--json', '--no-project'], env=self.env, cwd=str(self.repo),
                              input='Keep it small.\n--force is just text.\n', capture_output=True, text=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        data = json.loads(done.stdout)
        self.assertEqual((data['ok'], data['action'], data['agent']['name'], data['agent']['level']), (True, 'created', 'ui', 'user'))
        self.assertEqual(data['agent']['instructions'], 'Keep it small.\n--force is just text.')
        self.assertEqual(data['check']['errors'], [])
        self.assertEqual((data['other'], data['in_use']), (None, 'user'))

    def test_a_refused_save_prints_its_check_on_stdout_too(self):
        done = self.cli('create', 'ui', '--skill', 'impecable', '--json')
        self.assertEqual(done.returncode, 2)
        data = json.loads(done.stdout)
        self.assertEqual((data['ok'], data['agent']['name']), (False, 'ui'))
        self.assertIn('impecable', data['check']['errors'][0])
        self.assertIn('not saved', done.stderr)
        self.assertFalse((self.config / 'forge' / 'agents' / 'ui.md').exists())
        self.assertEqual(self.cli('create', 'ui', '--level', 'repo', '--no-project', '--json').returncode, 2,
                         'a repository agent needs a repository')

    def test_list_json_checks_each_agent_and_names_the_user_agents_the_repository_hides(self):
        self.assertEqual(self.cli('create', 'ui', '--skill', 'impeccable').returncode, 0)
        self.assertEqual(self.cli('create', 'ui', '--skill', 'pdf#' + '0' * 8, '--level', 'repo').returncode, 2)
        self.assertEqual(self.cli('create', 'ui', '--skill', 'make-interfaces-feel-better', '--level', 'repo').returncode, 0)
        (self.config / 'forge' / 'agents' / 'ghost.md').write_text('---\nname: ghost\nskills: [ghost]\n---\n')
        listed = json.loads(self.cli('list', '--json', '--check').stdout)
        self.assertEqual(listed['repo'], str(self.repo.resolve()))
        agents = {a['name']: a for a in listed['agents']}
        self.assertEqual((agents['ui']['level'], agents['ui']['check']['errors']), ('repo', []))
        self.assertIn('unknown skill ghost', agents['ghost']['check']['errors'][0])
        self.assertEqual([(a['name'], a['level']) for a in listed['shadowed']], [('ui', 'user')])
        self.assertTrue(listed['shadowed'][0]['shadowed_by'].endswith(os.path.join('.forge', 'agents', 'ui.md')))
        mine = json.loads(self.cli('list', '--json', '--no-project').stdout)
        self.assertEqual((mine['repo'], mine['shadowed']), (None, []))
        self.assertEqual(sorted((a['name'], a['level']) for a in mine['agents']), [('ghost', 'user'), ('ui', 'user')])
        self.assertNotIn('check', mine['agents'][0], 'only with --check')

    def test_one_file_that_cannot_be_read_hides_no_other_agent(self):
        self.assertEqual(self.cli('create', 'ui', '--skill', 'impeccable').returncode, 0)
        agents = self.config / 'forge' / 'agents'
        (agents / 'latin.md').write_bytes('---\nname: latin\ndescription: caf\u00e9\n---\n'.encode('latin-1'))
        (agents / 'plain.md').write_text('no header here\n')
        done = self.cli('list', '--json', '--check', '--no-project')
        self.assertEqual(done.returncode, 0, done.stderr)
        listed = {a['name']: a for a in json.loads(done.stdout)['agents']}
        self.assertEqual(listed['ui']['check']['errors'], [])
        self.assertIn('it is not UTF-8 text', listed['latin']['error'])
        self.assertIn('no frontmatter', listed['plain']['error'])
        self.assertEqual(self.cli('remove', 'latin', '--json').returncode, 0)
        self.assertFalse((agents / 'latin.md').exists())

    def test_instructions_that_are_not_utf_8_are_refused_in_words(self):
        notes = self.root / 'notes.txt'
        notes.write_bytes('caf\u00e9'.encode('latin-1'))
        done = self.cli('create', 'ui', '--skill', 'impeccable', '--instructions-file', str(notes))
        self.assertEqual(done.returncode, 2, done.stderr)
        self.assertIn('it is not UTF-8 text', done.stderr)
        self.assertNotIn('Traceback', done.stderr)

    def test_remove_with_json_says_which_agent_is_in_use_now(self):
        self.cli('create', 'ui', '--skill', 'impeccable')
        self.cli('create', 'ui', '--skill', 'make-interfaces-feel-better', '--level', 'repo')
        done = self.cli('remove', 'ui', '--level', 'repo', '--json')
        self.assertEqual(done.returncode, 0, done.stderr)
        data = json.loads(done.stdout)
        self.assertEqual((data['ok'], data['action'], data['agent']['level']), (True, 'removed', 'repo'))
        self.assertEqual(data['in_use']['level'], 'user')
        self.assertFalse((self.repo / '.forge' / 'agents' / 'ui.md').exists())


class LauncherTests(AgentHome):
    def test_launcher_routes_agents(self):
        done = subprocess.run(['bash', str(ROOT / 'forge'), 'agents', 'list'], env=self.env, cwd=str(self.repo),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('No agents yet', done.stdout)


if __name__ == '__main__':
    unittest.main()
