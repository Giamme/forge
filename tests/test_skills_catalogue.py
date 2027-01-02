"""The skill catalogue (#235): a fake home with skills folders for every harness, symlinks, plugins, a
name clash, a broken link and folders a harness skips; the frontmatter reader; the forge skills CLI;
the setup question; and that scanning writes nothing outside forge's config."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest

import dataset_isolation  # noqa: F401  (throwaway config and data homes for this process)

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_skills  # noqa: E402

CLI = ROOT / 'scripts' / 'forge-skills.py'

try:
    import pty
    import termios
except ImportError:   # Windows
    pty = termios = None


def skill(folder: Path, name, description='does a thing', body='Use it well.\n', front=None):
    folder.mkdir(parents=True, exist_ok=True)
    if front is None:
        front = f'name: {name}\ndescription: {description}\n' if name else f'description: {description}\n'
    (folder / 'SKILL.md').write_text(f'---\n{front}---\n{body}', encoding='utf-8')
    return folder


def link(target: Path, at: Path):
    at.parent.mkdir(parents=True, exist_ok=True)
    os.symlink(str(target), str(at), target_is_directory=True)


def aged(root: Path) -> Path:
    """Everything below root as written a minute ago: a clock that ticks coarsely puts no file after a scan of now."""
    then = time.time() - 60
    for top, dirs, files in os.walk(root, topdown=False):
        for name in dirs + files:
            full = os.path.join(top, name)
            if os.path.exists(full):
                os.utime(full, (then, then))
    return root


def tree(root: Path) -> dict:
    """Every path below root with its type, size and mtime: what a scan must leave as it was."""
    out = {}
    for top, dirs, files in os.walk(root, followlinks=False):
        for name in dirs + files:
            full = os.path.join(top, name)
            info = os.lstat(full)
            out[os.path.relpath(full, root)] = (info.st_mode, info.st_size, info.st_mtime_ns)
    return out


class Home(unittest.TestCase):
    """A fake user: HOME, a config home of forge's own, and an env with no harness settings."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.home = self.root / 'home'
        self.config = self.root / 'config'
        self.home.mkdir()
        self.config.mkdir()
        self.env = {k: v for k, v in os.environ.items()
                    if not k.startswith(('FORGE_', 'XDG_', 'OPENCODE_', 'GROK_', 'CODEX_', 'CLAUDE_')) and k != 'CI'}
        self.env.update(HOME=str(self.home), USERPROFILE=str(self.home), XDG_CONFIG_HOME=str(self.config))

    def scan(self, **env):
        merged = dict(self.env, **env)
        return forge_skills.scan(env=merged, home=self.home, repo=None)

    def entry(self, catalogue, name):
        hits = [e for e in catalogue['skills'] if e['name'] == name]
        self.assertEqual(len(hits), 1, [e['id'] for e in catalogue['skills']])
        return hits[0]

    def cli(self, *args, env=None, cwd=None):
        merged = dict(self.env, **(env or {}))
        return subprocess.run([sys.executable, str(CLI), *args], env=merged, cwd=str(cwd or self.root),
                              capture_output=True, text=True, timeout=120)


class PagesTests(Home):
    """`forge skills list --as-saved`, which forge's pages ask with: nobody tells them that something changed."""

    def test_the_list_follows_the_folders_and_the_harnesses_and_is_the_saved_one_otherwise(self):
        folder, path = self.home / '.claude' / 'skills', self.root / 'bin'
        path.mkdir()
        skill(folder / 'one', 'one')

        def listed(*how):
            done = self.cli('list', '--json', *how, env={'PATH': str(path)})
            self.assertEqual(done.returncode, 0, done.stderr)
            return json.loads(done.stdout)

        def names(catalogue):
            return {e['name']: e['description'] for e in catalogue['skills']}

        self.assertEqual(self.cli('scan', '--no-project', '--quiet', env={'PATH': str(path)}).returncode, 0)
        saved = listed()
        self.assertEqual(listed('--as-saved'), saved)   # nothing changed: not scanned again
        skill(folder / 'two', 'two')
        self.assertEqual(listed(), saved)   # the command line says how old its list is
        self.assertEqual(names(listed('--as-saved')), {'one': 'does a thing', 'two': 'does a thing'})
        skill(folder / 'two', 'two', 'does another thing')
        self.assertEqual(names(listed('--as-saved'))['two'], 'does another thing')
        shutil.rmtree(folder / 'one')
        now = listed('--as-saved')
        self.assertEqual(names(now), {'two': 'does another thing'})
        self.assertFalse(now['installed']['codex'])
        codex = path / ('codex.cmd' if os.name == 'nt' else 'codex')
        codex.write_text('')
        codex.chmod(0o755)
        self.assertTrue(listed('--as-saved')['installed']['codex'])
        self.assertEqual(listed('--as-saved'), listed())

    def test_a_repository_that_the_saved_one_does_not_cover_is_scanned_for_that_answer_only(self):
        repo = self.root / 'repo'
        subprocess.run(['git', 'init', '-q', str(repo)], check=True)
        skill(self.home / '.claude' / 'skills' / 'mine', 'mine')
        skill(repo / '.claude' / 'skills' / 'tokens', 'tokens')
        self.assertEqual(self.cli('scan', '--no-project', '--quiet').returncode, 0)

        def names(*how):
            done = self.cli('list', '--json', *how)
            self.assertEqual(done.returncode, 0, done.stderr)
            return sorted(e['name'] for e in json.loads(done.stdout)['skills'])

        self.assertEqual(names('--as-saved', '--repo', str(repo)), ['mine', 'tokens'])
        self.assertEqual(names('--repo', str(repo)), ['mine', 'tokens'])
        self.assertEqual(self.cli('show', 'tokens', '--repo', str(repo)).returncode, 0)
        self.assertEqual((names(), names('--as-saved')), (['mine'], ['mine']))
        # one that covers it is the saved one, followed as ever
        self.assertEqual(self.cli('scan', '--repo', str(repo), '--quiet').returncode, 0)
        self.assertEqual(names('--as-saved'), ['mine', 'tokens'])
        skill(repo / '.claude' / 'skills' / 'sizes', 'sizes')
        self.assertEqual(names('--as-saved', '--repo', str(repo)), ['mine', 'sizes', 'tokens'])
        self.assertEqual(names('--as-saved'), ['mine', 'sizes', 'tokens'])

    def test_a_skill_from_the_future_does_not_scan_each_time(self):
        made = skill(self.home / '.claude' / 'skills' / 'one', 'one')
        aged(self.root)
        os.utime(made / 'SKILL.md', (4102444800, 4102444800))   # 2100, as an archive with a wrong clock leaves it
        catalogue = self.scan()
        self.assertFalse(forge_skills.changed(catalogue, env=self.env, home=self.home))
        time.sleep(0.05)   # more than a tick of the clock
        (made / 'reference.md').write_text('More.\n')
        self.assertTrue(forge_skills.changed(catalogue, env=self.env, home=self.home))


@unittest.skipIf(os.name == 'nt', 'POSIX symlinks; the Windows junction case is JunctionTests')
class CatalogueTests(Home):
    def populate(self):
        h = self.home
        shared = skill(self.root / 'src' / 'reviewer', 'reviewer', 'reviews a diff')
        link(shared, h / '.claude' / 'skills' / 'reviewer')
        link(shared, h / '.codex' / 'skills' / 'reviewer')
        link(shared, h / '.agents' / 'skills' / 'reviewer')
        skill(h / '.claude' / 'skills' / 'pdf', 'pdf', 'fills PDF forms')
        skill(h / '.codex' / 'skills' / 'pdf', 'pdf', 'reads PDFs aloud', body='A different skill.\n')
        skill(self.config / 'opencode' / 'skills' / 'oc-only', 'oc-only')   # XDG_CONFIG_HOME moves opencode's
        skill(h / '.codex' / 'skills' / 'group' / 'nested', 'nested')
        skill(h / '.claude' / 'skills' / 'group' / 'deep', 'deep')
        skill(h / '.claude' / 'skills' / 'loose-yaml', None, front='name: loose-yaml\ndescription: Use when: X\n')
        skill(h / '.gemini' / 'skills' / 'gem-loose', 'gem-loose')
        os.symlink(str(self.root / 'nowhere'), str(h / '.claude' / 'skills' / 'gone'))
        (h / '.claude' / 'skills' / 'notes').mkdir()   # a folder with no SKILL.md is not a skill
        return shared

    def test_one_entry_per_skill_with_the_harnesses_that_load_it(self):
        self.populate()
        catalogue = self.scan()
        reviewer = self.entry(catalogue, 'reviewer')
        self.assertEqual(sorted(reviewer['harnesses']), ['claude', 'codex', 'copilot', 'grok', 'kimi', 'opencode', 'pi', 'qwen', 'vibe'])
        self.assertEqual(len(reviewer['paths']), 1)
        self.assertEqual(len(reviewer['installs']), 3)
        self.assertEqual(reviewer['source']['kind'], 'link')
        self.assertEqual(reviewer['clash'], [])
        self.assertEqual(sorted(self.entry(catalogue, 'oc-only')['harnesses']), ['opencode'])

    def test_two_skills_with_one_name_are_two_entries_flagged_as_a_clash(self):
        self.populate()
        catalogue = self.scan()
        pdfs = [e for e in catalogue['skills'] if e['name'] == 'pdf']
        self.assertEqual(len(pdfs), 2)
        self.assertNotEqual(pdfs[0]['hash'], pdfs[1]['hash'])
        self.assertEqual(pdfs[0]['clash'], [pdfs[1]['id']])
        self.assertEqual(pdfs[1]['clash'], [pdfs[0]['id']])
        # opencode reads both ~/.claude/skills and ~/.agents/skills, but only the claude copy is there
        self.assertEqual(sorted(h for e in pdfs for h in e['harnesses']), ['claude', 'codex', 'grok', 'opencode'])

    def test_a_copy_with_the_same_content_is_the_same_skill(self):
        skill(self.home / '.claude' / 'skills' / 'twin', 'twin')
        skill(self.home / '.codex' / 'skills' / 'twin', 'twin')
        catalogue = self.scan()
        twin = self.entry(catalogue, 'twin')
        self.assertEqual(len(twin['paths']), 2)
        self.assertEqual(twin['clash'], [])
        self.assertIn('claude', twin['harnesses'])
        self.assertIn('codex', twin['harnesses'])

    def test_opencode_sees_claude_skills_unless_turned_off(self):
        self.populate()
        self.assertIn('opencode', self.entry(self.scan(), 'reviewer')['harnesses'])
        for setting in ('OPENCODE_DISABLE_CLAUDE_CODE_SKILLS', 'OPENCODE_DISABLE_CLAUDE_CODE'):
            catalogue = self.scan(**{setting: '1'})
            pdf_claude = [e for e in catalogue['skills'] if e['name'] == 'pdf' and 'claude' in e['harnesses']][0]
            self.assertNotIn('opencode', pdf_claude['harnesses'], setting)
            self.assertIn(setting, pdf_claude['skipped']['opencode'])
            # reviewer is also linked into ~/.agents/skills, which this setting leaves on
            self.assertIn('opencode', self.entry(catalogue, 'reviewer')['harnesses'])
        catalogue = self.scan(OPENCODE_DISABLE_EXTERNAL_SKILLS='1')
        self.assertNotIn('opencode', self.entry(catalogue, 'reviewer')['harnesses'])

    def test_each_harness_skips_what_its_rules_skip(self):
        self.populate()
        catalogue = self.scan()
        nested = self.entry(catalogue, 'nested')
        self.assertEqual(sorted(nested['harnesses']), ['codex'])      # codex reads any depth
        deep = self.entry(catalogue, 'deep')
        self.assertEqual(sorted(deep['harnesses']), ['opencode'])      # claude reads one level
        self.assertIn('2 folders deep', deep['skipped']['claude'])
        loose = self.entry(catalogue, 'loose-yaml')
        self.assertIn('claude', loose['harnesses'])                    # claude reads it anyway
        self.assertNotIn('opencode', loose['harnesses'])
        self.assertIn('not valid YAML', loose['skipped']['opencode'])

    def test_names_follow_each_harness(self):
        # claude names a skill by its folder, codex and opencode by the frontmatter name
        skill(self.root / 'src' / 'real-name', 'fancy', 'x')
        link(self.root / 'src' / 'real-name', self.home / '.claude' / 'skills' / 'linked-as')
        link(self.root / 'src' / 'real-name', self.home / '.agents' / 'skills' / 'linked-as')
        entry = self.entry(self.scan(), 'fancy')
        self.assertEqual(entry['harnesses']['claude']['name'], 'linked-as')
        self.assertEqual(entry['harnesses']['codex']['name'], 'fancy')
        self.assertEqual(entry['harnesses']['opencode']['name'], 'fancy')
        self.assertEqual(forge_skills.find(self.scan(), 'linked-as')[0]['id'], entry['id'])

    def test_plugins_load_only_when_enabled(self):
        h = self.home
        claude_plugin = h / '.claude' / 'plugins' / 'cache' / 'mkt' / 'tools' / '1.2.0'
        (claude_plugin / '.claude-plugin').mkdir(parents=True)
        (claude_plugin / '.claude-plugin' / 'plugin.json').write_text('{"name": "tools", "version": "1.2.0"}')
        skill(claude_plugin / 'skills' / 'lint', 'lint')
        off_plugin = h / '.claude' / 'plugins' / 'cache' / 'mkt' / 'off' / '1.0.0'
        skill(off_plugin / 'skills' / 'quiet', 'quiet')
        (h / '.claude' / 'plugins' / 'installed_plugins.json').write_text(json.dumps({'version': 2, 'plugins': {
            'tools@mkt': [{'scope': 'user', 'installPath': str(claude_plugin), 'version': '1.2.0'}],
            'off@mkt': [{'scope': 'user', 'installPath': str(off_plugin), 'version': '1.0.0'}]}}))
        (h / '.claude' / 'settings.json').write_text(json.dumps({'enabledPlugins': {'tools@mkt': True, 'off@mkt': False}}))
        codex_plugin = h / '.codex' / 'plugins' / 'cache' / 'mkt' / 'cx' / '0.3.0'
        (codex_plugin / '.codex-plugin').mkdir(parents=True)
        (codex_plugin / '.codex-plugin' / 'plugin.json').write_text('{"name": "cx", "skills": "./skills/"}')
        skill(codex_plugin / 'skills' / 'fmt', 'fmt')
        (h / '.codex' / 'config.toml').write_text('model = "x"\n\n[plugins."cx@mkt"]\nenabled = true\n')
        catalogue = self.scan()
        lint = self.entry(catalogue, 'tools:lint')
        self.assertEqual(lint['harnesses']['claude']['name'], 'tools:lint')
        self.assertEqual(lint['source'], {'kind': 'plugin', 'plugin': 'tools@mkt', 'version': '1.2.0', 'harness': 'claude'})
        quiet = self.entry(catalogue, 'off:quiet')
        self.assertEqual(quiet['harnesses'], {})
        self.assertIn('not enabled', quiet['skipped']['claude'])
        fmt = self.entry(catalogue, 'cx:fmt')
        self.assertEqual(sorted(fmt['harnesses']), ['codex'])
        (h / '.codex' / 'config.toml').write_text('[plugins."cx@mkt"]\nenabled = false\n')
        self.assertEqual(self.entry(self.scan(), 'cx:fmt')['harnesses'], {})
        (h / '.codex' / 'config.toml').write_bytes('# caf\u00e9\n[plugins."cx@mkt"]\nenabled = true\n'.encode('latin-1'))
        self.assertEqual(self.entry(self.scan(), 'cx:fmt')['harnesses'], {}, 'codex cannot read it either')

    def test_codex_bundled_skills_are_not_listed(self):
        system = self.home / '.codex' / 'skills' / '.system'
        skill(system / 'imagegen', 'imagegen')
        (system / '.codex-system-skills.marker').write_text('x')
        skill(self.home / '.codex' / 'skills' / '.mine', 'mine')
        catalogue = self.scan()
        self.assertEqual([e['name'] for e in catalogue['skills']], ['mine'])
        self.assertIn('dot', self.entry(catalogue, 'mine')['skipped']['codex'])

    def test_broken_links_and_unseen_skills_reach_the_doctor(self):
        self.populate()
        catalogue = self.scan()
        self.assertEqual([Path(b['path']).name for b in catalogue['broken']], ['gone'])
        self.assertIn('claude', catalogue['broken'][0]['readers'])
        unseen = [e['name'] for e in forge_skills.unseen(catalogue)]
        self.assertEqual(unseen, ['gem-loose'])
        text = '\n'.join(forge_skills.doctor_lines(catalogue))
        self.assertIn('gem-loose', text)
        self.assertIn('antigravity ignores loose skills', text)
        self.assertIn('broken link', text)
        self.assertIn('clash', text)
        self.assertIn('pdf', text)

    def test_the_doctor_says_what_mends_the_links_that_forge_made(self):
        """A new Node brings folders of its own (nvm), and the agents' links lead to the old ones: gone with it, or an older forge."""
        here = (ROOT / 'VERSION').read_text().strip()
        for name, number in (('old', '0.1'), ('same', here)):
            skill(self.root / name, 'forge', description=f'forge {number}')
            (self.root / name / 'VERSION').write_text(f'{number}\n')
        for agent, leads in (('.claude', 'old'), ('.codex', 'nowhere'), ('.openclaude', 'same')):
            (self.home / agent / 'skills').mkdir(parents=True)
            os.symlink(str(self.root / leads), str(self.home / agent / 'skills' / 'forge'))
        lines = [line for line in forge_skills.doctor_lines(self.scan()) if '`forge install`' in line]
        self.assertEqual(len(lines), 2, lines)
        self.assertRegex(lines[0], r'^broken link  .*\.codex/skills/forge -> .*nowhere \(read by codex\): `forge install` mends it$')
        self.assertRegex(lines[1], r'^other forge  .*\.claude/skills/forge is forge 0\.1 \(read by claude.*\), and this is %s: ' % re.escape(here))

    def test_project_folders_count_for_the_repository_in_hand(self):
        repo = self.root / 'repo'
        skill(repo / '.claude' / 'skills' / 'house-style', 'house-style')
        skill(repo / '.agents' / 'skills' / 'house-tests', 'house-tests')
        catalogue = forge_skills.scan(env=self.env, home=self.home, repo=repo)
        style = self.entry(catalogue, 'house-style')
        self.assertEqual(style['harnesses']['claude']['kind'], 'project')
        self.assertIn('opencode', style['harnesses'])
        self.assertEqual(sorted(self.entry(catalogue, 'house-tests')['harnesses']),
                         ['antigravity', 'codex', 'copilot', 'grok', 'kimi', 'opencode', 'qwen', 'vibe'])
        self.assertEqual(forge_skills.scan(env=self.env, home=self.home, repo=None)['skills'], [])

    def test_pi_loads_a_repositorys_skills_only_where_the_user_trusts_it(self):
        repo = self.root / 'work' / 'app'
        skill(repo / '.pi' / 'skills' / 'house-pi', 'house-pi')
        skill(repo / '.kimi-code' / 'skills' / 'house-kimi', 'house-kimi')
        agent = self.home / '.pi' / 'agent'
        agent.mkdir(parents=True)

        def loaded():
            catalogue = forge_skills.scan(env=self.env, home=self.home, repo=repo)
            self.assertEqual(sorted(self.entry(catalogue, 'house-kimi')['harnesses']), ['kimi'])
            return 'pi' in self.entry(catalogue, 'house-pi')['harnesses']
        self.assertFalse(loaded())
        # the nearest decision counts, and a folder above it answers for what is in it
        above, here = (os.path.realpath(str(p)) for p in (repo.parent, repo))
        for trust, want in (({above: True}, True), ({above: True, here: False}, False), ({here: True}, True), ({here: 'yes'}, False)):
            (agent / 'trust.json').write_text(json.dumps(trust))
            self.assertEqual(loaded(), want, trust)
        (agent / 'trust.json').unlink()
        (agent / 'settings.json').write_text(json.dumps({'defaultProjectTrust': 'always'}))
        self.assertTrue(loaded())

    def test_kimi_skips_a_skill_without_a_name_that_pi_calls_by_its_folder(self):
        folder = self.home / '.agents' / 'skills' / 'half'
        folder.mkdir(parents=True)
        (folder / 'SKILL.md').write_text('---\ndescription: no name\n---\nx\n')
        entry = next(e for e in self.scan()['skills'] if any(p.endswith('half') for p in e['paths']))
        self.assertIn('pi', entry['harnesses'])
        self.assertNotIn('kimi', entry['harnesses'])

    def test_env_overrides_move_the_folders(self):
        skill(self.root / 'cc' / 'skills' / 'moved', 'moved')
        skill(self.root / 'cx' / 'skills' / 'moved-cx', 'moved-cx')
        catalogue = self.scan(CLAUDE_CONFIG_DIR=str(self.root / 'cc'), CODEX_HOME=str(self.root / 'cx'))
        self.assertEqual(sorted(self.entry(catalogue, 'moved')['harnesses']), ['claude'])
        self.assertEqual(sorted(self.entry(catalogue, 'moved-cx')['harnesses']), ['codex'])

    def test_scanning_writes_nothing_outside_forge_config(self):
        self.populate()
        before = tree(self.root)
        done = self.cli('scan', '--no-project')
        self.assertEqual(done.returncode, 0, done.stderr)
        after = tree(self.root)
        new = sorted(set(after) - set(before))
        self.assertEqual(new, [os.path.join('config', 'forge'), os.path.join('config', 'forge', 'skills.json')])
        # the config home itself gains the forge folder; everything else is as it was
        self.assertEqual({k: v for k, v in after.items() if k in before and k != 'config'},
                         {k: v for k, v in before.items() if k != 'config'})

    def test_cli_scan_list_show(self):
        self.populate()
        done = self.cli('scan', '--no-project')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('reviewer', done.stdout)
        self.assertIn('pdf  (clash)', done.stdout)
        saved = json.loads((self.config / 'forge' / 'skills.json').read_text())
        self.assertEqual(saved['version'], 1)
        self.assertIsInstance(saved['scanned_at'], float)
        listed = json.loads(self.cli('list', '--json', '--harness', 'codex').stdout)
        self.assertEqual(sorted(e['name'] for e in listed['skills']), ['nested', 'pdf', 'reviewer'])
        table = self.cli('list', '--harness', 'opencode')
        self.assertIn('oc-only', table.stdout)
        self.assertIn('skipped', table.stdout)
        shown = self.cli('show', 'reviewer')
        self.assertEqual(shown.returncode, 0, shown.stderr)
        self.assertIn('loaded by', shown.stdout)
        self.assertIn('~/.claude/skills/reviewer -> ', shown.stdout)
        both = json.loads(self.cli('show', 'pdf', '--json').stdout)
        self.assertEqual(len(both), 2)
        missing = self.cli('show', 'reviewr')
        self.assertEqual(missing.returncode, 1)
        self.assertIn('did you mean reviewer', missing.stderr)
        self.assertEqual(self.cli('list', '--harness', 'nope').returncode, 2)

    def test_list_builds_the_catalogue_when_there_is_none(self):
        skill(self.home / '.claude' / 'skills' / 'solo', 'solo')
        done = self.cli('list', '--no-project')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('no catalogue yet', done.stdout)
        self.assertTrue((self.config / 'forge' / 'skills.json').is_file())

    def test_a_saved_catalogue_in_another_shape_counts_as_none(self):
        kept = self.root / 'skills.json'
        for skills in ({}, ['x'], [7, None], [{}], [{'id': 'pdf#1', 'name': 'pdf'}]):
            kept.write_text(json.dumps({'version': 1, 'skills': skills}), encoding='utf-8')
            self.assertIsNone(forge_skills.load(kept), skills)
        self.populate()
        forge_skills.save(self.scan(), kept)
        self.assertTrue(forge_skills.load(kept)['skills'])

    def test_a_scan_is_new_enough_until_a_folder_or_a_link_changes(self):
        shared = self.populate()

        def changed(catalogue):
            return forge_skills.changed(catalogue, env=self.env, home=self.home)

        aged(self.root)
        catalogue = self.scan()
        self.assertFalse(changed(catalogue))
        (self.home / '.claude' / 'skills' / 'gone').unlink()   # the broken link
        self.assertTrue(changed(catalogue))
        catalogue = self.scan()
        self.assertFalse(changed(catalogue))
        time.sleep(0.05)   # more than a tick of the clock
        skill(shared, 'reviewer', 'reviews a pull request')   # where the links lead
        self.assertTrue(changed(catalogue))
        self.env['OPENCODE_DISABLE_CLAUDE_CODE_SKILLS'] = '1'   # a folder that one harness reads no more
        self.assertTrue(changed(self.scan() | {'roots': catalogue['roots']}))
        for part in ('skills', 'roots', 'broken'):   # one that something else wrote
            self.assertTrue(changed(self.scan() | {part: [{}]}), part)

    def test_the_skills_are_shown_when_the_list_cannot_be_kept(self):
        skill(self.home / '.claude' / 'skills' / 'solo', 'solo')
        self.config.mkdir(exist_ok=True)
        (self.config / 'forge').write_text('a file where the folder goes, as good as a full disk')
        done = self.cli('list', '--no-project', '--json')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual([e['name'] for e in json.loads(done.stdout)['skills']], ['solo'])
        self.assertRegex(done.stderr, r'the list of skills was not kept in .*skills\.json: ')
        quiet = self.cli('scan', '--no-project', '--quiet')
        self.assertEqual((quiet.returncode, quiet.stdout.strip()), (0, 'forge skills: 1 skills found'))

    def test_doctor_without_a_catalogue_scans_but_saves_nothing(self):
        skill(self.home / '.gemini' / 'skills' / 'gem-loose', 'gem-loose')
        done = self.cli('doctor', '--no-project')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('no catalogue saved yet', done.stdout)
        self.assertIn('gem-loose', done.stdout)
        self.assertFalse((self.config / 'forge' / 'skills.json').exists())

    def test_launcher_routes_skills_and_doctor(self):
        done = subprocess.run(['bash', str(ROOT / 'forge'), 'skills'], env=self.env, capture_output=True, text=True,
                              timeout=60)
        self.assertEqual(done.returncode, 2)
        self.assertIn('scan', done.stderr)
        usage = subprocess.run(['bash', str(ROOT / 'forge'), '--help'], env=self.env, capture_output=True, text=True,
                               timeout=60).stdout
        self.assertIn('  skills ', usage)
        self.assertIn('  doctor ', usage)


@unittest.skipIf(os.name == 'nt' or pty is None, 'the question is asked on a pseudo-terminal')
class SetupQuestionTests(Home):
    def setUp(self):
        super().setUp()
        skill(self.home / '.claude' / 'skills' / 'solo', 'solo')
        (self.config / 'forge').mkdir()
        (self.config / 'forge' / 'setup.json').write_text(json.dumps({'version': 1, 'done_at': 1, 'prefs': {}}))
        self.work = self.root / 'work'
        self.work.mkdir()

    def after_install(self, answer, env=None):
        master, slave = pty.openpty()
        attrs = termios.tcgetattr(slave)
        attrs[3] &= ~termios.ECHO
        termios.tcsetattr(slave, termios.TCSANOW, attrs)
        proc = subprocess.Popen([sys.executable, str(ROOT / 'scripts' / 'forge-setup.py'), '--after-install'],
                                cwd=str(self.work), env=dict(self.env, **(env or {})), stdin=slave,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        os.close(slave)
        os.write(master, (answer + '\n').encode())
        try:
            out, _ = proc.communicate(timeout=120)
        finally:
            os.close(master)
        return proc.returncode, out

    def test_a_later_install_offers_the_scan_and_prints_the_table(self):
        rc, out = self.after_install('')
        self.assertEqual(rc, 0, out)
        self.assertIn('Catalogue the skills', out)
        self.assertIn('solo', out)
        self.assertTrue((self.config / 'forge' / 'skills.json').is_file())
        rc, out = self.after_install('')   # a fresh catalogue: not asked again
        self.assertNotIn('Catalogue the skills', out)

    def test_no_means_no_scan(self):
        rc, out = self.after_install('n')
        self.assertEqual(rc, 0, out)
        self.assertIn('skipped', out)
        self.assertFalse((self.config / 'forge' / 'skills.json').exists())

    def test_never_asked_under_ci(self):
        rc, out = self.after_install('', env={'CI': 'true'})
        self.assertEqual(rc, 0, out)
        self.assertNotIn('Catalogue the skills', out)


class FrontmatterTests(unittest.TestCase):
    def parse(self, text):
        return forge_skills.parse_frontmatter(text)

    def test_plain_quoted_and_block_values(self):
        data, problems = self.parse('name: pdf\ndescription: "Fill \\"forms\\""\nlicense: \'MIT\'\n'
                                    'metadata:\n  version: 1.4.0\n  author: x\n'
                                    'long: >\n  folded\n  text\n\n  next\nkeep: |\n  a\n  b\n'
                                    'tags: [a, b]\nlist:\n  - one\n  - two\n')
        self.assertEqual(problems, [])
        self.assertEqual(data['name'], 'pdf')
        self.assertEqual(data['description'], 'Fill "forms"')
        self.assertEqual(data['license'], 'MIT')
        self.assertEqual(data['metadata'], {'version': '1.4.0', 'author': 'x'})
        self.assertEqual(data['long'], 'folded text\n\nnext')
        self.assertEqual(data['keep'], 'a\nb')
        self.assertEqual(data['tags'], ['a', 'b'])
        self.assertEqual(data['list'], ['one', 'two'])

    def test_what_a_strict_parser_rejects(self):
        for text, word in (('description: Use when: X\n', '": "'), ('description: "never closed\n', 'never closed'),
                           ('name: a\nname: b\n', 'twice'), ('description: @x\n', 'cannot start'),
                           ('description: x\n\tmore\n', 'tab'), ('just text\n', 'key: value'),
                           ('description: x\n  when: y\n', '": "')):
            _data, problems = self.parse(text)
            self.assertTrue(problems and word in problems[0], (text, problems))

    def test_a_multi_line_plain_value(self):
        data, problems = self.parse('description: one\n  two\n  three\nname: x\n')
        self.assertEqual(problems, [])
        self.assertEqual(data['description'], 'one two three')

    def test_read_skill_and_version_from_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = skill(Path(tmp) / 's', None, front='name: s\ndescription: d\nmetadata:\n  version: "2.0"\n')
            info = forge_skills.read_skill(str(folder))
            self.assertEqual((info['name'], info['description'], info['version']), ('s', 'd', '2.0'))
            (folder / 'SKILL.md').write_text('no frontmatter here\n')
            info = forge_skills.read_skill(str(folder))
            self.assertFalse(info['frontmatter'])
            (folder / 'SKILL.md').write_text('---\nname: s\n')
            self.assertIn('closing', forge_skills.read_skill(str(folder))['problem'])

    @unittest.skipUnless(hasattr(os, 'mkfifo'), 'no pipes here')
    def test_a_link_to_what_is_no_file_is_not_read(self):
        # A cloned repository can bring a link to a device, whose reading never ends; a pipe stands in for it.
        with tempfile.TemporaryDirectory() as tmp:
            folder, found = skill(Path(tmp) / 's', 's'), []
            os.mkfifo(str(Path(tmp) / 'device'))
            os.symlink(str(Path(tmp) / 'device'), str(folder / forge_skills.MANIFEST))
            reading = threading.Thread(target=lambda: found.append(forge_skills.read_skill(str(folder))), daemon=True)
            reading.start()
            reading.join(20)
            self.assertTrue(found, 'it waits for the other end of the pipe')
            self.assertEqual((found[0]['name'], found[0]['manifest'], found[0]['problem']), ('s', None, None))

    def test_hash_ignores_forge_files_and_line_ends(self):
        with tempfile.TemporaryDirectory() as tmp:
            a = skill(Path(tmp) / 'a', 'x', body='line one\nline two\n')
            b = Path(tmp) / 'b'
            b.mkdir()
            lf = (a / 'SKILL.md').read_bytes().replace(b'\r\n', b'\n')   # write_text wrote CRLF on Windows
            (b / 'SKILL.md').write_bytes(lf.replace(b'\n', b'\r\n'))
            (b / '.forge-skill.json').write_text('{}')
            self.assertEqual(forge_skills.content_hash(str(a)), forge_skills.content_hash(str(b)))
            (b / 'extra.md').write_text('more')
            self.assertNotEqual(forge_skills.content_hash(str(a)), forge_skills.content_hash(str(b)))


@unittest.skipUnless(os.name == 'nt', 'Windows junctions')
class JunctionTests(Home):
    def test_a_skill_linked_by_a_junction_is_one_entry(self):
        import _winapi
        shared = skill(self.root / 'src' / 'reviewer', 'reviewer', 'reviews a diff')
        for parent in (self.home / '.claude' / 'skills', self.home / '.codex' / 'skills'):
            parent.mkdir(parents=True)
            _winapi.CreateJunction(str(shared), str(parent / 'reviewer'))
        catalogue = self.scan()
        reviewer = self.entry(catalogue, 'reviewer')
        self.assertEqual(len(reviewer['paths']), 1)
        self.assertEqual(len(reviewer['installs']), 2)
        self.assertIn('claude', reviewer['harnesses'])
        self.assertIn('codex', reviewer['harnesses'])


if __name__ == '__main__':
    unittest.main()
