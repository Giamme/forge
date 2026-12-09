"""Named agents (#237): the file format, validation against the skill catalogue, the two levels and the
name-clash rule, and the forge agents CLI."""
import json
import os
from pathlib import Path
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
        with mock.patch.dict(os.environ, HOME=str(self.home), XDG_CONFIG_HOME=str(self.config)):
            checked = forge_agents.check(forge_agents.new('ui', skills=['fresh']), forge_skills.load())
        self.assertEqual(checked['errors'], [])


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


class LauncherTests(AgentHome):
    def test_launcher_routes_agents(self):
        done = subprocess.run(['bash', str(ROOT / 'forge'), 'agents', 'list'], env=self.env, cwd=str(self.repo),
                              capture_output=True, text=True, timeout=60)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('No agents yet', done.stdout)


if __name__ == '__main__':
    unittest.main()
