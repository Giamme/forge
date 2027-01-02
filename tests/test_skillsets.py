"""Skill sets for runs (#238) and per-task force and block (#234): what each harness can do, how a plan
names its agents and a task's skill changes, and the folder, arguments, environment and prompt one
attempt gets on each harness. The dispatch and plan wiring is in test_agent_runs.py."""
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
import forge_skillset as ss  # noqa: E402

CLI = ROOT / 'scripts' / 'forge-skillset.py'
TASKS = ('# id\tdeps\tdifficulty\tfiles\tdwarf\tqa\ttitle\n'
         'a\t-\thigh\tsrc\tsol:high:codex\topus\tFirst\n'
         'b\ta\tlow\tsrc\tsol:high:openclaude\t-\tSecond\n'
         'c\t-\tlow\tsrc\tgemini\t-\tThird\n')


def skill(folder: Path, name, description='does a thing', body='Use it.'):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: {description}\n---\n{body}\n', encoding='utf-8')
    return folder


class SkillHome(unittest.TestCase):
    """A home whose harnesses load: claude impeccable, pdf (forms) and docx; codex and opencode
    make-interfaces-feel-better; codex its own pdf (aloud); no harness `loose` (~/.gemini/skills)."""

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
        skill(self.home / '.claude' / 'skills' / 'pdf', 'pdf', 'fills forms')
        skill(self.home / '.claude' / 'skills' / 'docx', 'docx', 'writes Word files')
        skill(self.home / '.codex' / 'skills' / 'pdf', 'pdf', 'reads aloud')
        skill(self.home / '.agents' / 'skills' / 'make-interfaces-feel-better', 'make-interfaces-feel-better')
        skill(self.home / '.gemini' / 'skills' / 'loose', 'loose', 'nobody loads it', 'LOOSE_BODY')
        self.run_dir = self.root / 'run'
        self.run_dir.mkdir()
        self.prompt = self.run_dir / 'prompt.md'
        self.prompt.write_text('Implement change. REQUIREMENT_SENTINEL\n', encoding='utf-8')

    def catalogue(self):
        return forge_skills.scan(env=self.env, home=self.home, repo=str(self.repo))

    def entry(self, ref, cat=None):
        found, problem = forge_agents.resolve_skill(ref, cat or self.catalogue())
        self.assertIsNone(problem)
        return found

    def spec(self, skills=('impeccable',), mode='isolated', fallback='refuse', instructions='', force=(), block=(),
             agent=True):
        cat = self.catalogue()
        frozen = None
        if agent:
            made = forge_agents.new('ui', skills=skills, mode=mode, fallback=fallback, instructions=instructions)
            checked = forge_agents.check(made, cat, rescan=False)
            self.assertEqual(checked['errors'], [])
            frozen = forge_agents.frozen(made, checked)
        forced = []
        for ref in force:
            e = self.entry(ref, cat)
            forced.append({'name': e['name'], 'id': e['id'], 'path': e['paths'][0], 'hash': e['hash'], 'asked': ref})
        return {'version': 1, 'task': 'a', 'role': 'dwarf', 'agent': frozen, 'agent_from': 'role' if agent else None,
                'force': forced, 'force_missing': [], 'block': list(block)}

    def prepare(self, spec, harness, env=None, repo=None, also=()):
        return ss.prepare(spec, harness, 'dwarf', str(self.run_dir), repo or str(self.repo), str(self.prompt),
                          env=self.env if env is None else env, also=also)

    def stage(self):
        return self.run_dir / 'dwarf.skillset'

    def how(self, record):
        return {s['name']: s['how'] for s in record['skills']}


class DecideTests(unittest.TestCase):
    def test_isolated_runs_where_the_harness_can_hide_its_own_skills(self):
        for harness in ('claude', 'codex', 'opencode'):
            self.assertEqual(ss.decide(harness, 'isolated', 'refuse'), ('isolated', None), harness)

    def test_isolated_is_refused_or_falls_back_where_it_cannot(self):
        for harness in ('openclaude', 'antigravity', 'grok'):
            with self.assertRaises(ss.Refused, msg=harness):
                ss.decide(harness, 'isolated', 'refuse')
            used, note = ss.decide(harness, 'isolated', 'additive')
            self.assertEqual(used, 'additive')
            self.assertIn('fallback', note)

    def test_a_blocked_skill_needs_a_harness_that_hides(self):
        self.assertEqual(ss.decide('claude', 'additive', 'refuse', blocked=True), ('additive', None))
        for harness in ('openclaude', 'antigravity', 'grok'):
            with self.assertRaises(ss.Refused):
                ss.decide(harness, 'additive', 'refuse', blocked=True)
            with self.assertRaises(ss.Refused):   # the additive fallback cannot keep a blocked skill away either
                ss.decide(harness, 'isolated', 'additive', blocked=True)

    def test_additive_runs_everywhere(self):
        for harness in forge_skills.HARNESSES:
            self.assertEqual(ss.decide(harness, 'additive', 'refuse'), ('additive', None))

    def test_support_text_says_what_happens(self):
        self.assertEqual(ss.support_text('grok', 'isolated'), 'refused: cannot hide its own skills (from its docs)')
        self.assertTrue(ss.support_text('openclaude', 'isolated', 'additive').startswith('runs additive (fallback)'))
        self.assertIn('its own skills hidden', ss.support_text('claude', 'isolated'))
        self.assertIn('inlined', ss.support_text('codex', 'additive'))
        self.assertEqual(len(ss.doctor_lines()), 1 + len(forge_skills.HARNESSES))


class SkillLinesTests(unittest.TestCase):
    def test_parse_roles_comments_and_blanks(self):
        lines = ['+pdf', '  -docx  # not this time', '', '# a note', 'qa:+lint', 'dwarf:-pdf#1a2b3c4d']
        self.assertEqual(ss.parse_skill_lines(lines), [(None, '+', 'pdf'), (None, '-', 'docx'), ('qa', '+', 'lint'),
                                                       ('dwarf', '-', 'pdf#1a2b3c4d')])

    def test_bad_lines_are_refused(self):
        for bad in ('pdf', '+', 'boss:+pdf', '*pdf'):
            with self.assertRaises(ValueError, msg=bad):
                ss.parse_skill_lines([bad])

    def test_a_block_beats_a_force_and_role_less_lines_count_for_both(self):
        entries = ss.parse_skill_lines(['qa:-pdf', '+pdf', '-docx', 'dwarf:+docx', '+lint'])
        self.assertEqual(ss.skill_changes(entries, 'dwarf'), (['pdf', 'lint'], ['docx']))
        self.assertEqual(ss.skill_changes(entries, 'qa'), (['lint'], ['pdf', 'docx']))


class PlanTests(SkillHome):
    def setUp(self):
        super().setUp()
        self.plan = self.root / 'plan'
        (self.plan / 'tasks').mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text(TASKS, encoding='utf-8')
        patcher = mock.patch.dict(os.environ, HOME=str(self.home), XDG_CONFIG_HOME=str(self.config))
        patcher.start()
        self.addCleanup(patcher.stop)
        for name, mode, fallback, roles in (('ui', 'isolated', 'refuse', ['dwarf']), ('wide', 'isolated', 'additive', []),
                                            ('helper', 'additive', 'refuse', [])):
            forge_agents.write(forge_agents.new(name, skills=['impeccable'], mode=mode, fallback=fallback, roles=roles),
                               forge_agents.user_dir())

    def freeze(self, *args):
        return subprocess.run([sys.executable, str(CLI), 'freeze', str(self.plan), '--repo', str(self.repo), *args],
                              env=self.env, capture_output=True, text=True, timeout=120)

    def test_freeze_keeps_agents_task_choices_and_forced_skills(self):
        done = self.freeze('--dwarf-agent', 'helper', '--dwarf-agent-high', 'wide', '--task-agent', 'b=none',
                           '--task-skills', 'a=+loose,-docx', '--task-skills', 'c=qa:-pdf')
        self.assertEqual(done.returncode, 0, done.stderr)
        data = json.loads((self.plan / 'agents.json').read_text())
        self.assertEqual(data['roles'], {'dwarf': {'any': 'helper', 'high': 'wide'}})
        self.assertEqual(sorted(data['agents']), ['helper', 'wide'])
        frozen = data['agents']['wide']['skills'][0]
        self.assertEqual(frozen['name'], 'impeccable')
        self.assertTrue(frozen['hash'].startswith('sha256:'))
        self.assertEqual(data['skills']['loose']['name'], 'loose')
        self.assertEqual((self.plan / 'tasks' / 'b' / 'agent').read_text(), 'dwarf=-\n')
        self.assertEqual((self.plan / 'tasks' / 'a' / 'skills').read_text(), '+loose\n-docx\n')
        self.assertEqual((self.plan / 'tasks' / 'c' / 'skills').read_text(), 'qa:-pdf\n')

    def test_freeze_refuses_unknown_agents_skills_and_wrong_roles(self):
        done = self.freeze('--dwarf-agent', 'uii', '--qa-agent', 'ui', '--task-skills', 'a=+nothing-like-it',
                           '--task-agent', 'zz=ui')
        self.assertEqual(done.returncode, 2)
        self.assertIn('no agent named uii (did you mean ui?)', done.stderr)
        self.assertIn('agent ui is meant for dwarf, not qa', done.stderr)
        self.assertIn('unknown skill nothing-like-it', done.stderr)
        self.assertIn('no task zz', done.stderr)

    def test_an_ambiguous_skill_must_be_named_by_its_id(self):
        done = self.freeze('--task-skills', 'a=+pdf')
        self.assertEqual(done.returncode, 2)
        self.assertIn('names 2 different skills', done.stderr)
        self.assertFalse((self.plan / 'tasks' / 'a' / 'skills').exists())   # nothing is kept from a refused freeze
        aloud = [e for e in self.catalogue()['skills'] if e['name'] == 'pdf' and 'codex' in e['harnesses']][0]
        self.assertEqual(self.freeze('--task-skills', f'a=+{aloud["id"]}').returncode, 0)
        self.assertEqual(json.loads((self.plan / 'agents.json').read_text())['skills'][aloud['id']]['name'], 'pdf')

    def test_the_task_wins_then_the_tier_then_the_role(self):
        self.assertEqual(self.freeze('--dwarf-agent', 'helper', '--dwarf-agent-low', 'none').returncode, 0)
        self.assertEqual(ss.agent_for(self.plan, 'a', 'dwarf'), ('helper', 'role'))
        self.assertEqual(ss.agent_for(self.plan, 'b', 'dwarf'), (None, 'low'))
        ss.write_task_agents(self.plan, 'b', {'dwarf': 'wide'})
        self.assertEqual(ss.agent_for(self.plan, 'b', 'dwarf'), ('wide', 'task'))
        self.assertEqual(ss.agent_for(self.plan, 'a', 'qa'), (None, None))

    def test_spec_is_none_without_an_agent_or_a_skill_change(self):
        self.assertIsNone(ss.spec(self.plan, 'a', 'dwarf'))
        self.assertEqual(self.freeze('--task-skills', 'a=+loose,-docx').returncode, 0)
        found = ss.spec(self.plan, 'a', 'dwarf')
        self.assertIsNone(found['agent'])
        self.assertEqual([s['name'] for s in found['force']], ['loose'])
        self.assertEqual(found['block'], ['docx'])
        self.assertIsNone(ss.spec(self.plan, 'b', 'dwarf'))

    def test_check_refuses_what_a_planned_harness_cannot_honour(self):
        # a: codex (hides), b: openclaude (cannot hide), c: antigravity (cannot hide)
        self.assertEqual(self.freeze('--dwarf-agent', 'ui', '--task-agent', 'c=wide',
                                     '--task-skills', 'a=-docx').returncode, 0)
        result = ss.check_plan(self.plan)
        self.assertEqual(len(result['errors']), 1, result)
        self.assertIn('b dwarf on openclaude', result['errors'][0])
        self.assertEqual(result['tasks']['a']['dwarf']['harnesses'], ['codex:isolated'])
        self.assertEqual(result['tasks']['c']['dwarf']['harnesses'], ['antigravity:additive'])
        self.assertIn('runs additive (fallback)', result['notes'][0])
        checked = subprocess.run([sys.executable, str(CLI), 'check', str(self.plan)], env=self.env,
                                 capture_output=True, text=True, timeout=120)
        self.assertEqual(checked.returncode, 3)
        self.assertIn('cannot hide its own skills', checked.stderr)

    def test_check_and_table_do_nothing_for_a_plan_without_agents(self):
        for command in ('check', 'table'):
            done = subprocess.run([sys.executable, str(CLI), command, str(self.plan)], env=self.env,
                                  capture_output=True, text=True, timeout=120)
            self.assertEqual((done.returncode, done.stdout, done.stderr), (0, '', ''), command)
        self.assertFalse((self.plan / 'agents.json').exists())

    def test_table_lines(self):
        self.assertEqual(self.freeze('--dwarf-agent', 'helper', '--dwarf-agent-high', 'wide', '--task-agent', 'b=none',
                                     '--task-skills', 'c=+loose').returncode, 0)
        lines = ss.table_lines(self.plan)
        self.assertIn('  dwarf: helper, high=wide', lines)
        self.assertIn('  agent wide (isolated, user): impeccable', lines)
        self.assertIn('  task b: dwarf=none', lines)
        self.assertIn('  task c: +loose', lines)

    def test_spec_command_writes_or_removes_the_file(self):
        out = self.root / 'dwarf.agent.json'
        out.write_text('stale')
        done = subprocess.run([sys.executable, str(CLI), 'spec', str(self.plan), 'a', 'dwarf', str(out)], env=self.env,
                              capture_output=True, text=True, timeout=120)
        self.assertEqual((done.returncode, done.stdout), (0, ''))
        self.assertFalse(out.exists())
        self.assertEqual(self.freeze('--dwarf-agent', 'ui').returncode, 0)
        done = subprocess.run([sys.executable, str(CLI), 'spec', str(self.plan), 'a', 'dwarf', str(out)], env=self.env,
                              capture_output=True, text=True, timeout=120)
        self.assertEqual(done.stdout.strip(), str(out))
        self.assertEqual(json.loads(out.read_text())['agent']['name'], 'ui')


class SeveralRepositoriesTests(PlanTests):
    """The same plan in `repo` and `api`: a and c change the first, b the second."""

    def setUp(self):
        super().setUp()
        self.api = self.root / 'api'
        subprocess.run(['git', 'init', '-q', str(self.api)], check=True)
        (self.plan / 'repos.tsv').write_text(f'repo\t{self.repo}\napi\t{self.api}\n', encoding='utf-8')
        for task in 'abc':
            (self.plan / 'tasks' / task).mkdir()
            (self.plan / 'tasks' / task / 'repo.name').write_text('api\n' if task == 'b' else 'repo\n', encoding='utf-8')

    def agent(self, repo, name, instructions, **more):
        forge_agents.write(forge_agents.new(name, instructions=instructions, mode='additive', **more), forge_agents.repo_dir(repo))

    def told(self, role='dwarf'):
        """What the agent of each task says it is."""
        return [ss.spec(self.plan, task, role)['agent']['instructions'].strip() for task in 'abc']

    def test_an_agent_and_a_skill_are_those_of_the_tasks_own_repository(self):
        for repo in (self.repo, self.api):
            self.agent(repo, 'house', f'Rules of {repo.name}.')
            skill(repo / '.claude' / 'skills' / 'checks', 'checks', f'checks of {repo.name}')
        skill(self.api / '.claude' / 'skills' / 'schema', 'schema')
        done = self.freeze('--dwarf-agent', 'house', '--task-skills', 'a=+checks,+pdf', '--task-skills', 'b=+checks,+schema',
                           '--task-skills', 'c=+schema')
        # A name that means two things in every one of them is refused as ever.
        self.assertEqual((done.returncode, done.stderr.count('names 2 different skills')), (2, 1), done.stderr)
        done = self.freeze('--dwarf-agent', 'house', '--task-skills', 'a=+checks', '--task-skills', 'b=+checks,+schema',
                           '--task-skills', 'c=+schema')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(ss.check_plan(self.plan)['errors'], [])
        self.assertEqual(self.told(), ['Rules of repo.', 'Rules of api.', 'Rules of repo.'])
        forced = {task: {one['asked']: Path(one['path']).resolve().parents[2].name for one in ss.spec(self.plan, task, 'dwarf')['force']}
                  for task in 'abc'}
        self.assertEqual(forced, {'a': {'checks': 'repo'}, 'b': {'checks': 'api', 'schema': 'api'}, 'c': {'schema': 'api'}})
        # The table names both, and each task's says which of them it has where that is not the first.
        self.assertIn('  agent api/house (additive, repo): no skills', ss.table_lines(self.plan))
        view = ss.plan_view(self.plan)['tasks']
        self.assertEqual((view['a']['dwarf'].get('kept'), view['b']['dwarf'].get('kept')), (None, 'api/house'))

    def test_named_again_it_is_read_again_in_each_of_them(self):
        self.agent(self.repo, 'house', 'One.')
        self.agent(self.api, 'house', 'Two.')
        self.assertEqual(self.freeze('--dwarf-agent', 'house').returncode, 0)
        self.agent(self.api, 'house', 'Three.')
        self.assertEqual(self.told(), ['One.', 'Two.', 'One.'])        # a plan keeps what it was approved with
        self.assertEqual(self.freeze('--task-agent', 'b=house').returncode, 0)
        self.assertEqual(self.told(), ['One.', 'Three.', 'One.'])
        # The same in both is one again; what only the second one has serves the first one's tasks too.
        (forge_agents.repo_dir(self.api) / 'house.md').unlink()
        self.assertEqual(self.freeze('--dwarf-agent', 'house', '--task-agent', 'b=house').returncode, 0)
        self.assertEqual((self.told(), sorted(ss.load_plan(self.plan)['agents'])), (['One.'] * 3, ['house']))
        self.agent(self.api, 'schema', 'Four.', roles=['qa'])
        self.assertEqual(self.freeze('--qa-agent', 'schema').returncode, 0)
        self.assertEqual(self.told('qa'), ['Four.'] * 3)
        self.assertIn('agent schema is meant for qa, not dwarf', self.freeze('--task-agent', 'a=schema').stderr)
        self.assertIn('no agent named nobody', self.freeze('--dwarf-agent', 'nobody').stderr)

    def test_one_that_cannot_be_used_in_its_repository_is_not_replaced_by_anothers(self):
        self.agent(self.repo, 'house', 'One.')
        self.agent(self.api, 'house', 'Two.', skills=['nothing-like-it'])
        done = self.freeze('--dwarf-agent', 'house')
        self.assertEqual(done.returncode, 2)
        self.assertIn('agent house: unknown skill nothing-like-it', done.stderr)
        self.assertFalse((self.plan / 'agents.json').exists())


class PrepareTests(SkillHome):
    def test_claude_isolated_stages_links_and_hides_the_rest(self):
        record = self.prepare(self.spec(skills=['impeccable', 'loose'], instructions='Be careful.'), 'claude')
        stage = self.stage()
        self.assertEqual(self.how(record), {'impeccable': 'native', 'loose': 'staged'})
        self.assertTrue((stage / '.claude' / 'skills' / 'loose' / 'SKILL.md').is_file())
        settings_path = stage / 'claude-settings.json'
        self.assertEqual(record['args'], ['--add-dir', str(stage), '--settings', str(settings_path)])
        settings = json.loads(settings_path.read_text())
        self.assertEqual(settings['skillOverrides'], {'pdf': 'off', 'docx': 'off', 'doctor': 'off',
                                                      'plugin-authoring': 'off'})
        self.assertIs(settings['disableBundledSkills'], True)
        self.assertIs(settings['syncClaudeAiSkills'], False)
        self.assertEqual(record['hidden'], ['docx', 'pdf', 'bundled skills'])
        prompt = self.prompt.read_text()
        self.assertTrue(prompt.startswith('<forge-agent name="ui">\nBe careful.\n</forge-agent>\n'), prompt)
        self.assertTrue(prompt.endswith('Implement change. REQUIREMENT_SENTINEL\n'))
        saved = json.loads((self.run_dir / 'dwarf.skills').read_text())
        self.assertEqual((saved['agent'], saved['mode'], saved['harness']), ('ui', 'isolated', 'claude'))
        self.assertEqual((stage / 'argv').read_bytes().split(b'\0')[:-1], [a.encode() for a in record['args']])
        self.assertFalse(str(stage).startswith(str(self.repo)))

    def test_claude_additive_with_a_blocked_skill_hides_only_that_one(self):
        record = self.prepare(self.spec(skills=['loose'], mode='additive', block=['docx']), 'claude')
        settings = json.loads((self.stage() / 'claude-settings.json').read_text())
        self.assertEqual(settings, {'skillOverrides': {'docx': 'off'}})
        self.assertEqual(record['hidden'], ['docx'])
        self.assertEqual(record['blocked'], ['docx'])

    def test_claude_without_changes_adds_nothing(self):
        record = self.prepare(self.spec(skills=['impeccable'], mode='additive'), 'claude')
        self.assertEqual((record['args'], record['env']), ([], []))
        self.assertFalse((self.stage() / 'claude-settings.json').exists())
        self.assertEqual(self.prompt.read_text(), 'Implement change. REQUIREMENT_SENTINEL\n')

    def test_claude_refuses_a_staged_skill_that_shares_a_hidden_ones_name(self):
        aloud = [e for e in self.catalogue()['skills'] if e['name'] == 'pdf' and 'codex' in e['harnesses']][0]
        with self.assertRaises(ss.Refused) as caught:
            self.prepare(self.spec(skills=[aloud['id']]), 'claude')
        self.assertIn('share the name', str(caught.exception))

    def test_opencode_merges_its_config_and_denies_every_other_skill(self):
        env = dict(self.env, OPENCODE_CONFIG_CONTENT=json.dumps({'model': 'x', 'skills': {'paths': ['/p']}}))
        record = self.prepare(self.spec(skills=['impeccable', 'loose']), 'opencode', env=env)
        self.assertEqual(self.how(record), {'impeccable': 'native', 'loose': 'staged'})
        self.assertTrue((self.stage() / 'loose' / 'SKILL.md').is_file())
        config = json.loads(record['env_values']['OPENCODE_CONFIG_CONTENT'])
        self.assertEqual(config['model'], 'x')
        self.assertEqual(config['skills']['paths'], ['/p', str(self.stage())])
        self.assertEqual(config['permission']['skill'], {'*': 'deny', 'impeccable': 'allow', 'loose': 'allow'})
        self.assertEqual(record['env'], ['OPENCODE_CONFIG_CONTENT'])
        env_file = (self.stage() / 'env').read_bytes()
        self.assertTrue(env_file.startswith(b'OPENCODE_CONFIG_CONTENT={') and env_file.endswith(b'\0'))

    def test_opencode_additive_denies_only_the_blocked(self):
        record = self.prepare(self.spec(skills=['impeccable'], mode='additive', block=['pdf']), 'opencode')
        config = json.loads(record['env_values']['OPENCODE_CONFIG_CONTENT'])
        self.assertEqual(config, {'permission': {'skill': {'pdf': 'deny'}}})

    def test_codex_turns_off_its_own_and_inlines_what_it_does_not_load(self):
        record = self.prepare(self.spec(skills=['impeccable', 'make-interfaces-feel-better']), 'codex')
        self.assertEqual(self.how(record), {'impeccable': 'inline', 'make-interfaces-feel-better': 'native'})
        self.assertEqual(record['args'], ['-c', 'skills.config=[{name="pdf", enabled=false}]',
                                          '-c', 'skills.bundled.enabled=false'])
        prompt = self.prompt.read_text()
        self.assertTrue(prompt.startswith('<forge-skills>\n'), prompt)
        self.assertIn('<skill name="impeccable" folder="', prompt)
        self.assertIn('description: design that holds up', prompt)
        self.assertNotIn('make-interfaces-feel-better', prompt)

    def test_grok_inlines_and_refuses_what_it_cannot_do(self):
        record = self.prepare(self.spec(skills=['loose'], mode='additive'), 'grok')
        self.assertEqual((self.how(record), record['args']), ({'loose': 'inline'}, []))
        self.assertIn('LOOSE_BODY', self.prompt.read_text())
        for spec in (self.spec(skills=['loose']), self.spec(skills=['loose'], mode='additive', block=['pdf'])):
            with self.assertRaises(ss.Refused):
                self.prepare(spec, 'grok')

    def test_pi_loads_the_staged_skills_and_no_other(self):
        record = self.prepare(self.spec(skills=['loose']), 'pi')
        folder = self.stage() / 'skills'
        self.assertEqual(record['args'], ['--no-skills', '--skill', str(folder)])
        self.assertEqual(self.how(record), {'loose': 'staged'})
        self.assertEqual([p.name for p in folder.iterdir()], ['loose'])
        self.assertNotIn('LOOSE_BODY', self.prompt.read_text())
        # beside its own, and with one of those hidden: what stays is staged as well
        record = self.prepare(self.spec(skills=['loose'], mode='additive'), 'pi')
        self.assertEqual(record['args'], ['--skill', str(folder)])
        record = self.prepare(self.spec(skills=['loose'], mode='additive', block=['make-interfaces-feel-better']), 'pi')
        self.assertEqual(record['args'], ['--no-skills', '--skill', str(folder)])
        self.assertEqual(record['hidden'], ['make-interfaces-feel-better'])
        self.assertEqual([p.name for p in folder.iterdir()], ['loose'])

    def test_kimis_folder_takes_the_place_of_its_own(self):
        folder = self.stage() / 'skills'
        record = self.prepare(self.spec(skills=['loose']), 'kimi')
        self.assertEqual((record['args'], [p.name for p in folder.iterdir()]), (['--skills-dir', str(folder)], ['loose']))
        # so an additive agent brings along those that kimi would have loaded
        record = self.prepare(self.spec(skills=['loose'], mode='additive'), 'kimi')
        self.assertEqual(record['args'], ['--skills-dir', str(folder)])
        self.assertTrue((folder / 'loose' / 'SKILL.md').is_file())
        self.assertTrue((folder / 'own' / '0' / 'make-interfaces-feel-better' / 'SKILL.md').is_file())

    def test_openclaude_runs_an_isolated_agent_additive_when_allowed(self):
        record = self.prepare(self.spec(skills=['loose'], fallback='additive'), 'openclaude')
        self.assertEqual(record['mode'], 'additive')
        self.assertIn('fallback', record['notes'][0])
        self.assertTrue((self.stage() / '.openclaude' / 'skills' / 'loose' / 'SKILL.md').is_file())
        self.assertEqual(record['args'], ['--add-dir', str(self.stage())])
        self.assertIn('fallback', ss.summary(record))

    def test_the_inline_limit_refuses_before_anything_starts(self):
        with mock.patch.dict(os.environ, FORGE_SKILLS_INLINE_MAX='10'):
            with self.assertRaises(ss.Refused) as caught:
                self.prepare(self.spec(skills=['loose'], mode='additive'), 'grok')
        self.assertIn('FORGE_SKILLS_INLINE_MAX', str(caught.exception))
        self.assertEqual(self.prompt.read_text(), 'Implement change. REQUIREMENT_SENTINEL\n')

    def test_forced_skills_join_the_agent_and_blocked_ones_leave(self):
        record = self.prepare(self.spec(skills=['impeccable', 'loose'], force=['make-interfaces-feel-better'],
                                        block=['loose']), 'claude')
        self.assertEqual(self.how(record), {'impeccable': 'native', 'make-interfaces-feel-better': 'staged'})
        self.assertEqual({s['name']: s['why'] for s in record['skills']},
                         {'impeccable': 'agent', 'make-interfaces-feel-better': 'forced'})

    def test_a_task_without_an_agent_can_still_force_a_skill(self):
        record = self.prepare(self.spec(agent=False, force=['loose']), 'claude')
        self.assertEqual((record['agent'], record['mode']), (None, 'additive'))
        self.assertEqual(self.how(record), {'loose': 'staged'})
        self.assertEqual(record['args'], ['--add-dir', str(self.stage())])

    def test_missing_and_vanished_skills_are_refused(self):
        spec = self.spec(skills=['loose'])
        with self.assertRaises(ss.Refused):
            self.prepare(dict(spec, force_missing=['ghost']), 'claude')
        shutil.rmtree(self.home / '.gemini' / 'skills' / 'loose')
        with self.assertRaises(ss.Refused) as caught:
            self.prepare(spec, 'claude')
        self.assertIn('is gone', str(caught.exception))

    def test_a_second_attempt_starts_from_a_fresh_stage(self):
        self.prepare(self.spec(skills=['loose']), 'claude')
        self.prompt.write_text('Second.\n', encoding='utf-8')
        record = self.prepare(self.spec(skills=['impeccable'], mode='additive'), 'claude')
        self.assertFalse((self.stage() / '.claude').exists())
        self.assertEqual(record['args'], [])

    def test_prepare_command_reports_a_refusal(self):
        spec_file = self.root / 'spec.json'
        spec_file.write_text(json.dumps(self.spec(skills=['loose'])))
        done = subprocess.run([sys.executable, str(CLI), 'prepare', '--spec', str(spec_file), '--harness', 'grok',
                               '--role', 'dwarf', '--run-dir', str(self.run_dir), '--prompt', str(self.prompt)],
                              env=self.env, capture_output=True, text=True, timeout=120)
        self.assertEqual(done.returncode, 3)
        self.assertIn('agent ui on grok: grok cannot hide its own skills', done.stderr)
        done = subprocess.run([sys.executable, str(CLI), 'prepare', '--spec', str(spec_file), '--harness', 'claude',
                               '--role', 'dwarf', '--run-dir', str(self.run_dir), '--repo', str(self.repo),
                               '--prompt', str(self.prompt)], env=self.env, capture_output=True, text=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn('agent ui (isolated) on claude: loose (staged)', done.stderr)
        shown = subprocess.run([sys.executable, str(CLI), 'show', str(self.run_dir / 'dwarf.skills')], env=self.env,
                               capture_output=True, text=True, timeout=60)
        self.assertTrue(shown.stdout.startswith('agent ui (isolated) on claude'), shown.stdout)


# Loads the extension forge writes for pi, as pi does, and asks it about each path; `another` is a tool it does not hold.
PI_ASKS = '''import { pathToFileURL } from "node:url";
const load = (await import(pathToFileURL(process.argv[2]).href)).default;
let ask;
load({ registerMcpServer() {}, on(_name, handler) { ask = handler; } });
const may = (toolName, path) => !(ask({ toolName, input: { path } }, { cwd: process.argv[3] }) || {}).block;
const out = { another: may("mcp__forge__x", "/") };
for (const path of JSON.parse(process.argv[4])) out[path] = may("read", path);
console.log(JSON.stringify(out));
'''


class ServersHome(SkillHome):
    def with_servers(self, **more):
        server = {'name': 'forge', 'command': ['/opt/forge dash', 'mcp', '--project', str(self.repo)],
                  'env': {'XDG_STATE_HOME': '/state'}, 'call': ['/opt/forge dash', 'ext', 'call', '{tool}', '--fields', '-'],
                  'tools': [{'name': 'design__add', 'title': 'Add a frame', 'description': 'Adds a frame.',
                             'input': {'type': 'object', 'properties': {'name': {'type': 'string'}}}},
                            {'name': 'design__look', 'title': 'Look'}]}
        return dict(self.spec(skills=['loose'], fallback='additive', instructions='You design.'), servers=[server], **more)


class ServerTests(ServersHome):
    """The tools servers of one attempt (forge run chat --setup), as each harness takes them."""

    def test_claude_gets_a_server_file_always_loaded_and_allowed_and_no_other_server(self):
        record = self.prepare(self.with_servers(), 'claude')
        file = self.stage() / 'mcp.json'
        self.assertEqual(json.loads(file.read_text()), {'mcpServers': {'forge': {
            'type': 'stdio', 'command': '/opt/forge dash', 'args': ['mcp', '--project', str(self.repo)],
            'env': {'XDG_STATE_HOME': '/state'}, 'alwaysLoad': True}}})
        self.assertEqual(record['args'][-5:], ['--mcp-config', str(file), '--strict-mcp-config', '--allowedTools', 'mcp__forge'])
        self.assertEqual(record['servers'], [{'name': 'forge', 'how': 'mcp', 'tools': ['design__add', 'design__look']}])
        self.assertIn('2 tool(s) of forge', ss.summary(record))
        # The servers' tools are the harness's to list: the prompt says nothing of them.
        self.assertNotIn('design__add', self.prompt.read_text())

    def test_openclaude_gets_the_same_without_claudes_own_key(self):
        record = self.prepare(self.with_servers(), 'openclaude')
        self.assertNotIn('alwaysLoad', json.loads((self.stage() / 'mcp.json').read_text())['mcpServers']['forge'])
        self.assertIn('--strict-mcp-config', record['args'])

    def test_an_additive_agent_keeps_the_harness_own_servers(self):
        spec = dict(self.spec(skills=['loose'], mode='additive'), servers=self.with_servers()['servers'])
        self.assertNotIn('--strict-mcp-config', self.prepare(spec, 'claude')['args'])

    def test_codex_gets_the_server_as_overrides_with_no_approval_of_its_own(self):
        args = self.prepare(self.with_servers(), 'codex')['args']
        self.assertEqual([a for a in args if a.startswith('mcp_servers')], [
            'mcp_servers.forge.command="/opt/forge dash"',
            f'mcp_servers.forge.args=["mcp", "--project", {json.dumps(str(self.repo))}]',
            'mcp_servers.forge.env={XDG_STATE_HOME="/state"}',
            'mcp_servers.forge.default_tools_approval_mode="approve"',
            f'mcp_servers.forge.tool_timeout_sec={ss.SERVER_WAIT}'])
        self.assertEqual(args.count('-c'), len(args) // 2)

    def test_opencode_gets_it_beside_the_users_own_servers(self):
        env = dict(self.env, OPENCODE_CONFIG_CONTENT=json.dumps({'mcp': {'mine': {'type': 'local', 'command': ['x']}}}))
        config = json.loads(self.prepare(self.with_servers(), 'opencode', env=env)['env_values']['OPENCODE_CONFIG_CONTENT'])
        self.assertEqual(sorted(config['mcp']), ['forge', 'mine'])
        self.assertEqual(config['mcp']['forge'], {
            'type': 'local', 'command': ['/opt/forge dash', 'mcp', '--project', str(self.repo)], 'enabled': True,
            'timeout': ss.SERVER_WAIT * 1000, 'environment': {'XDG_STATE_HOME': '/state'}})

    def test_grok_calls_the_tools_from_its_shell(self):
        record = self.prepare(self.with_servers(), 'grok')
        self.assertEqual(record['args'], [])
        prompt = self.prompt.read_text()
        command = (f'{self.stage() / "call-forge"} design__add' if not ss.WINDOWS else
                   "XDG_STATE_HOME=/state '/opt/forge dash' ext call design__add --fields -")
        self.assertIn(f'Command: {command}\n', prompt)
        self.assertIn('Input: {"type": "object", "properties": {"name": {"type": "string"}}}\n', prompt)
        self.assertIn('<tool name="design__look">\nLook\n', prompt)
        self.assertIn('from the shell', ss.summary(record))
        spec = self.with_servers()
        del spec['servers'][0]['call']
        with self.assertRaises(ss.Refused):
            self.prepare(spec, 'grok')

    def pi_setup(self):
        text = (self.stage() / 'forge-pi.mjs').read_text()
        return json.loads(next(line for line in text.splitlines() if line.startswith('const setup = '))[len('const setup = '):-1])

    def test_pi_gets_the_server_from_an_extension_of_this_run(self):
        record = self.prepare(self.with_servers(), 'pi')
        self.assertEqual(record['args'][-2:], ['--extension', str(self.stage() / 'forge-pi.mjs')])
        setup = self.pi_setup()
        server = setup['servers']['forge']
        self.assertEqual((server['command'], server['args'][0], server['env']), ('/opt/forge dash', 'mcp', {'XDG_STATE_HOME': '/state'}))
        self.assertIsNone(setup['folders'])                   # it is not held to reading

    def test_kimi_calls_the_tools_from_its_shell(self):
        self.prepare(self.with_servers(), 'kimi')
        self.assertIn('<tool name="design__look">\nLook\n', self.prompt.read_text())

    @unittest.skipIf(ss.WINDOWS, 'grok has the whole command line there')
    def test_a_call_from_the_shell_is_one_plain_word_and_reaches_no_other_tool(self):
        # grok asks before a command that sets a variable or quotes its program, and a run without a person
        # then ends: so both are inside a small program (seen with grok 1.0.116).
        program = self.root / 'forge dash'
        program.write_text('#!/bin/sh\nfor a in "$@"; do printf "%s|" "$a"; done; printf "%s|" "$XDG_STATE_HOME"; cat\n')
        program.chmod(0o755)
        spec = self.with_servers()
        spec['servers'][0].update(call=[str(program), 'ext', 'call', '{tool}', '--fields', '-', '--by', "The Designer's"],
                                  env={'XDG_STATE_HOME': '/a state/$HOME'})
        self.prepare(spec, 'grok')
        call = self.stage() / 'call-forge'
        done = subprocess.run([str(call), 'design__look'], input='{"a": 1}', capture_output=True, text=True, timeout=60)
        self.assertEqual(done.stdout, "ext|call|design__look|--fields|-|--by|The Designer's|/a state/$HOME|{\"a\": 1}", done.stderr)
        for other in ('design__remove', '', 'design__look design__add'):
            done = subprocess.run([str(call), other], input='', capture_output=True, text=True, timeout=60)
            self.assertEqual((done.returncode, done.stdout), (2, ''), other)

    def test_antigravity_is_refused_with_the_reason(self):
        with self.assertRaises(ss.Refused) as caught:
            self.prepare(self.with_servers(), 'antigravity')
        self.assertIn('no tools server for one run', str(caught.exception))

    def test_a_continued_session_is_not_told_again_who_it_is(self):
        record = self.prepare(self.with_servers(continued=True), 'grok')
        self.assertEqual(self.prompt.read_text(), 'Implement change. REQUIREMENT_SENTINEL\n')
        self.assertEqual(record['agent'], 'ui')
        record = self.prepare(self.with_servers(continued=True), 'claude')
        self.assertIn('--mcp-config', record['args'])

    def test_a_server_that_is_not_one_is_refused(self):
        good = self.with_servers()['servers'][0]
        for change in ({'name': 'Forge one'}, {'command': []}, {'command': 'forge'}, {'env': {'A B': 'x'}},
                       {'env': {'A': 1}}, {'tools': [{'name': 'a b'}]}, {'call': ['']}):
            self.assertIsNotNone(ss.server_problem(dict(good, **change)), change)
            with self.assertRaises(ss.Refused):
                self.prepare(dict(self.with_servers(), servers=[dict(good, **change)]), 'claude')
        self.assertIsNone(ss.server_problem(good))


class ReadsTests(ServersHome):
    """An agent held to reading (`"commands": "read"`): what each harness is told beside its tools."""

    def held(self, harness, env=None, **more):
        return self.prepare(self.with_servers(commands='read', **more), harness, env=env)

    def test_claude_runs_no_command_of_a_skill_and_reads_no_file_a_prompt_names(self):
        record = self.held('claude')
        settings = json.loads((self.stage() / 'claude-settings.json').read_text())
        self.assertIs(settings['disableSkillShellExecution'], True)
        self.assertIs(settings['disableBundledSkills'], True)       # still an isolated agent
        self.assertEqual(record['env_values'], {'CLAUDE_CODE_DISABLE_FILE_MENTIONS': '1'})
        self.assertEqual(record['commands'], 'read')
        self.assertTrue((self.stage() / 'reads').is_file())

    def test_an_additive_agent_is_held_as_well(self):
        spec = dict(self.spec(skills=['loose'], mode='additive'), commands='read')
        record = self.prepare(spec, 'claude')
        self.assertEqual(json.loads((self.stage() / 'claude-settings.json').read_text()), {'disableSkillShellExecution': True})
        self.assertIn('--settings', record['args'])

    def test_an_agent_that_is_not_held_is_told_nothing_of_it(self):
        for harness in ('claude', 'opencode', 'grok', 'codex'):
            with self.subTest(harness=harness):
                record = self.prepare(self.with_servers(), harness)
                self.assertEqual(record['commands'], 'any')
                self.assertFalse((self.stage() / 'reads').exists())
                self.assertNotIn('disableSkillShellExecution', (self.stage() / 'claude-settings.json').read_text()
                                 if harness == 'claude' else '')
                self.assertNotIn('"bash"', json.dumps(record['env_values']))
                self.assertNotIn('CLAUDE_CODE_DISABLE_FILE_MENTIONS', record['env_values'])
                self.assertNotIn('--deny', record['args'])

    def test_opencode_has_no_shell_no_web_and_nothing_outside(self):
        env = dict(self.env, OPENCODE_CONFIG_CONTENT=json.dumps(
            {'permission': {'bash': 'allow', 'lsp': 'allow'}, 'agent': {'plan': {'permission': 'allow', 'model': 'a/b'}}}))
        config = json.loads(self.held('opencode', env=env)['env_values']['OPENCODE_CONFIG_CONTENT'])
        plan = config['agent']['plan']
        self.assertEqual(plan['model'], 'a/b')
        for told in (config['permission'], plan['permission']):
            self.assertEqual({k: told[k] for k in ('bash', 'edit', 'webfetch', 'websearch')},
                             dict.fromkeys(('bash', 'edit', 'webfetch', 'websearch'), 'deny'))
            # The last rule that fits counts, so what is allowed comes after what is not.
            self.assertEqual(list(told['external_directory'].values()), ['deny', 'allow'])
        self.assertEqual(config['permission']['lsp'], 'allow')
        self.assertIn('forge', config['mcp'])

    def test_pi_has_the_tools_that_read_and_keeps_them_to_the_project(self):
        args = self.held('pi')['args']
        self.assertEqual(args[args.index('--tools') + 1], 'read,grep,find,ls,mcp__forge__*')
        folders = ServerTests.pi_setup(self)['folders']
        self.assertEqual(folders[:2], [str(self.repo), str(self.run_dir)])
        self.assertTrue(any(p.endswith('loose') for p in folders))
        self.assertFalse(any('.claude' in p for p in folders))
        self.assertIn('--no-mcp', self.prepare(dict(self.spec(skills=['loose']), commands='read'), 'pi')['args'])

    @unittest.skipUnless(shutil.which('node'), 'needs node')
    def test_pis_extension_refuses_a_path_outside_however_it_is_written(self):
        self.held('pi')
        (self.repo / 'in.txt').write_text('in')
        (self.root / 'out.txt').write_text('out')
        program = self.root / 'ask.mjs'
        program.write_text(PI_ASKS)
        inside = ['in.txt', '.', '@in.txt', str(self.repo / 'in.txt')]
        outside = ['../out.txt', '@../out.txt', str(self.root / 'out.txt'), '~', '~/x']
        try:
            os.symlink(self.root / 'out.txt', self.repo / 'link.txt')
            outside.append('link.txt')
        except OSError:
            pass                                              # Windows without the right to make one
        done = subprocess.run(['node', str(program), str(self.stage() / 'forge-pi.mjs'), str(self.repo), json.dumps(inside + outside)],
                              capture_output=True, text=True, timeout=60, env=self.env)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout), dict({p: True for p in inside}, **{p: False for p in outside}, another=True))

    def test_the_other_repositories_that_it_is_asked_about_are_open_to_it(self):
        other = self.root / 'the web'
        subprocess.run(['git', 'init', '-q', str(other)], check=True)
        spec, run_dir, web = self.with_servers(commands='read'), *(ss.forge_posix.host_path(str(place)) for place in (self.run_dir, other))
        config = json.loads(self.prepare(spec, 'opencode', also=[str(other)])['env_values']['OPENCODE_CONFIG_CONTENT'])
        self.assertEqual(config['permission']['external_directory'],
                         {'*': 'deny', f'{run_dir}/**': 'allow', f'{web}/**': 'allow'})
        self.prepare(spec, 'pi', also=[str(other)])
        self.assertIn(web, ServerTests.pi_setup(self)['folders'])
        if not ss.WINDOWS:
            _name, places = self.profile(self.prepare(spec, 'codex', env=self.codex(), also=[str(other)]))
            self.assertEqual({places.get(os.path.realpath(place)) for place in (other, other / '.git')}, {'read'})

    def test_kimi_says_what_it_can_still_read_and_is_refused_with_a_server(self):
        record = self.prepare(dict(self.spec(skills=['loose']), commands='read'), 'kimi')
        self.assertIn('cannot be held to the project', ' '.join(record['notes']))
        with self.assertRaises(ss.Refused) as caught:
            self.held('kimi')
        self.assertIn('no shell', str(caught.exception))

    def test_grok_runs_its_tools_and_what_reads(self):
        record = self.held('grok')
        if ss.WINDOWS:
            self.assertEqual((record['commands'], record['args']), ('any', []))
            self.assertIn('not held', ' '.join(record['notes']))
            return
        args = record['args']
        rules = {flag: [args[i + 1] for i, a in enumerate(args) if a == flag] for flag in ('--allow', '--deny')}
        self.assertEqual(sorted(rules['--allow']), [f'Bash({self.stage() / "call-forge"} *)', 'Bash(echo *)', 'Bash(printf *)'])
        for rule in ('Bash(node:*)', 'Bash(curl:*)', 'Bash(git push:*)', 'Bash(./:*)'):
            self.assertIn(rule, rules['--deny'])
        self.assertIn('only commands that read run here', self.prompt.read_text())

    def codex(self, says='', narrow=0):
        """An environment whose codex has a sandbox: it notes what it is asked, says `says` where it may read everything,
        and ends with `narrow` where it may not."""
        folder = self.root / 'codex bin'
        folder.mkdir(exist_ok=True)
        (folder / 'codex').write_text('#!/bin/sh\n[ "$1" = sandbox ] || exit 9\nprintf \'%s\\n\' "$*" >> "$ASKED"\n'
                                      'case "$*" in *\'"/"="read"\'*) printf \'%s\\n\' "$SAYS";; *) exit "$NARROW";; esac\n')
        (folder / 'codex').chmod(0o755)
        return dict(self.env, PATH=f'{folder}{os.pathsep}{self.env["PATH"]}', ASKED=str(self.root / 'asked'), SAYS=says,
                    NARROW=str(narrow))

    def profile(self, record):
        """(the name, the places) of the one profile among the arguments, or None."""
        given = record['args']
        if not any(a.startswith(('default_permissions', 'permissions')) for a in given):
            return None
        [name] = [json.loads(a.split('=', 1)[1]) for a in given if a.startswith('default_permissions=')]
        [table] = [a.split('=', 1)[1] for a in given if a.startswith(f'permissions.{name}.filesystem=')]
        self.assertEqual((table[0], table[-1]), ('{', '}'))
        entries = [entry.rsplit('=', 1) for entry in table[1:-1].split(', ')]
        return name, {json.loads(place): json.loads(may) for place, may in entries}

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_codex_reads_the_project_its_skills_and_the_programs_and_nothing_else(self):
        program, search = self.root / 'codex pkg' / 'codex', self.root / 'codex pkg' / 'rg'
        apple = self.root / 'CommandLineTools'          # what git is made of on a Mac, and only there
        program.parent.mkdir()
        for file in (program, search, apple):
            file.write_text('')
        env = self.codex(says=f'{program}\n{search}\ngit\n{self.root}/gone')
        common, loose = (os.path.realpath(place) for place in (self.repo / '.git', self.home / '.gemini' / 'skills' / 'loose'))
        names = set()
        for mac, brings in ((True, [str(apple)]), (False, [])):
            with self.subTest(mac=mac), mock.patch.object(ss, 'MAC', mac), \
                    mock.patch.object(ss, 'mac_places', return_value=[str(apple), f'{self.root}/gone']):
                record = self.held('codex', env=env)
                name, places = self.profile(record)
                self.assertEqual(places.pop(':tmpdir'), 'write')
                self.assertEqual(places, dict.fromkeys(
                    {':minimal', ':workspace_roots',
                     *(form(p) for p in (str(self.repo), common, loose, str(program), str(search), *brings)
                       for form in (str, os.path.realpath))}, 'read'))
                self.assertFalse([note for note in record['notes'] if 'held' in note])
                # It was asked outside the project, whose own settings for codex could have a say, under a name that these
                # cannot know.
                asked = (self.root / 'asked').read_text().splitlines()[-2:]
                for line in asked:
                    self.assertIn(f'-P {name} -c permissions.{name}.filesystem=', line)
                    self.assertIn(f' -C {self.stage()} -- /bin/sh -c ', line)
                self.assertRegex(name, r'^forge-reads-[0-9a-f]{8}$')
                names.add(name)
        self.assertEqual(len((self.root / 'asked').read_text().splitlines()), 4)     # twice each time
        self.assertEqual(len(names), 2)

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_a_mac_starts_codex_by_its_own_file_where_a_link_leads_to_it(self):
        env = self.codex()
        own = self.root / 'codex bin' / 'codex'
        links = self.root / "ada's links"
        links.mkdir()
        (links / 'current').symlink_to(own.parent)
        (links / 'codex').symlink_to(links / 'current' / 'codex')
        linked = dict(env, PATH=f'{links}{os.pathsep}{self.env["PATH"]}')
        for mac, given, starts in ((True, linked, True), (False, linked, False), (True, env, own.resolve() != own)):
            with self.subTest(mac=mac, links=given is linked), mock.patch.object(ss, 'MAC', mac):
                values = self.held('codex', env=given)['env_values']
                self.assertEqual('PATH' in values, starts)
                if starts:
                    first = values['PATH'].split(os.pathsep)[0]
                    self.assertEqual(values['PATH'], f'{first}{os.pathsep}{given["PATH"]}')
                    asked = subprocess.run(['/bin/sh', '-x', os.path.join(first, 'codex'), 'sandbox', 'a b'], env=given, stderr=subprocess.PIPE,
                                           stdout=subprocess.DEVNULL, text=True)
                    self.assertIn(os.path.realpath(own), asked.stderr)
                    self.assertEqual((self.root / 'asked').read_text().splitlines()[-1], 'sandbox a b')

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_a_worktree_brings_its_git_folder_and_a_name_that_reads_as_a_pattern_is_left_out(self):
        git = ['git', '-C', str(self.repo), '-c', 'user.name=a', '-c', 'user.email=a@example.invalid']
        subprocess.run([*git, 'commit', '-q', '--allow-empty', '-m', 'one'], check=True)
        tree = self.root / 'tree [1]'
        subprocess.run([*git, 'worktree', 'add', '-q', '-b', 'tree', str(tree)], check=True)
        _name, places = self.profile(self.prepare(self.with_servers(commands='read'), 'codex', env=self.codex(), repo=str(tree)))
        self.assertIn(os.path.realpath(self.repo / '.git'), places)
        self.assertFalse([place for place in places if '[' in place])
        self.assertIn(':workspace_roots', places)       # which is the project all the same

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_git_runs_where_homebrew_brought_it_and_where_the_sandbox_refuses_its_settings(self):
        brew = self.root / 'homebrew'
        program = brew / 'Cellar' / 'git' / '2.56.1' / 'bin' / 'git'
        for folder in (program.parent, brew / 'bin', brew / 'opt', brew / 'etc', brew / 'var'):
            folder.mkdir(parents=True)
        program.write_text('')
        (brew / 'bin' / 'git').symlink_to(program)
        alone = ['shell_environment_policy.set.GIT_CONFIG_GLOBAL="/dev/null"', 'shell_environment_policy.set.GIT_CONFIG_NOSYSTEM="1"']
        note = self.root / 'xcrun_db'                   # by which Apple's git finds itself
        note.write_text('')
        for mac in (True, False):
            with self.subTest(mac=mac), mock.patch.object(ss, 'MAC', mac), mock.patch.object(ss.os, 'confstr', return_value=f'{self.root}/', create=True):
                record = self.held('codex', env=self.codex(says=str(brew / 'bin' / 'git')))
                _name, places = self.profile(record)
                named = {os.path.relpath(place, form(brew)) for place in places for form in (str, os.path.realpath)}
                self.assertLessEqual({'bin', 'opt', 'Cellar'}, named)
                self.assertFalse(named & {'.', 'etc', 'var'})
                self.assertEqual(str(note) in places, mac)
                self.assertEqual([a for a in record['args'] if a.startswith('shell_environment')], alone if mac else [])

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_a_program_comes_with_its_libraries_and_not_with_what_lies_beside_them(self):
        own, home = self.root / 'conda', self.root / 'a home'
        for place in (own, home):
            for folder in ('bin', 'lib', 'libexec', 'share', 'etc'):
                (place / folder).mkdir(parents=True)
            (place / 'bin' / 'git').write_text('')
        with mock.patch.dict(os.environ, HOME=str(home)):
            for place, brings in ((own, {'bin/git', 'lib', 'libexec'}), (home, {'bin/git'})):
                with self.subTest(place=place.name):
                    _name, places = self.profile(self.held('codex', env=self.codex(says=str(place / 'bin' / 'git'))))
                    named = {os.path.relpath(one, form(place)) for one in places for form in (str, os.path.realpath)}
                    self.assertEqual({one for one in named if one[0] not in ':.'}, brings)

    def test_an_additive_agent_of_codex_reads_the_skills_that_codex_loads_itself(self):
        spec = dict(self.spec(skills=['loose'], mode='additive'), commands='read')
        with mock.patch.object(ss, 'WINDOWS', False), mock.patch.object(ss, 'codex_profile', return_value=['-c', 'x']) as asked:
            self.assertEqual(self.prepare(spec, 'codex')['args'][-2:], ['-c', 'x'])
        loose, own = (os.path.realpath(self.home / tool / 'skills' / name) for tool, name in (('.gemini', 'loose'), ('.codex', 'pdf')))
        self.assertLessEqual({loose, own}, set(asked.call_args.args[1]))
        with mock.patch.object(ss, 'WINDOWS', False), mock.patch.object(ss, 'codex_profile', return_value=[]) as asked:
            self.held('codex')
        self.assertEqual(asked.call_args.args[1], [loose])

    def test_where_codex_cannot_be_held_to_the_project_the_record_says_so(self):
        without = dict(self.env, PATH=str(self.root))
        for env in ([self.codex(narrow=1), without] if not ss.WINDOWS else [self.env]):
            record = self.held('codex', env=env)
            self.assertIsNone(self.profile(record))
            self.assertEqual(record['args'], self.prepare(self.with_servers(), 'codex')['args'])
            self.assertIn('cannot be held to the project here', ' '.join(record['notes']))
            self.assertEqual(record['commands'], 'read')

    @unittest.skipIf(ss.WINDOWS, 'codex is not held to the project there')
    def test_a_codex_that_does_not_say_what_it_can_starts_nothing(self):
        env = self.codex()
        (self.root / 'codex bin' / 'codex').write_text('#!/bin/sh\nexec sleep 30\n')
        with mock.patch.object(ss, 'CODEX_WAIT', 0.2), self.assertRaisesRegex(ss.Refused, 'did not say'):
            self.held('codex', env=env)


if __name__ == '__main__':
    unittest.main()
