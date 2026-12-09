"""The Skills and Agents screens, and a task's agent and skills in Controls (#239), in a real browser (Chromium through
Python Playwright, skipped without it).

The real forge CLI answers every request, in a home folder made for each test: two skills in its ~/.claude/skills,
no agent yet, and a marketplace whose index and files are read from the test's own folder, so nothing reaches the
network. Development-only: nothing here runs in forge itself.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from forge_ui import reader
import run_fixture as F
import test_browser as tb       # a module import: `from test_browser import Page` would run that class here too

SKILL = '---\nname: {name}\ndescription: {description}\n---\n# {name}\n\nUse it well.\n'
COMMIT = '7' * 40


def setUpModule():
    tb.setUpModule()


def tearDownModule():
    tb.tearDownModule()


@unittest.skipUnless(tb.sync_playwright, 'install Python Playwright to run browser checks')
class AgentsAndSkills(unittest.TestCase):
    """A live plan (plan-rich: docs failed, server not started) and a fresh home and server per test."""
    open, assertClean = tb.Page.open, tb.Page.assertClean

    def setUp(self):
        self.temp = temp = tempfile.TemporaryDirectory(prefix='forge-ui-agents-')        # _serve cleans it up on its skip paths
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.home = home = base / 'home'
        for name, description in (('pdf', 'Read and write PDF files'), ('lint', 'House lint rules')):
            folder = home / '.claude' / 'skills' / name
            folder.mkdir(parents=True)
            (folder / 'SKILL.md').write_text(SKILL.format(name=name, description=description))
        self.market(base)
        self.plan = F.make_plan(base / 'p')
        (self.plan / 'scheduler.live').write_text(json.dumps({'pid': os.getpid()}))        # a live scheduler: this process
        self.key = reader.run_key(self.plan)
        env = {'HOME': str(home), 'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_STATE_HOME': str(home / '.local' / 'state'),
               'XDG_CACHE_HOME': str(home / '.cache'), 'XDG_DATA_HOME': str(home / '.local' / 'share'),
               'FORGE_DATASET': 'off', 'FORGE_CONTROL_DOCTOR': 'true', 'FORGE_UPDATE_CHECK': 'off',
               'FORGE_SKILLS_INDEX': str(base / 'index.json'), 'FORGE_SKILLS_RAW': (base / 'raw').as_uri()}
        patch = mock.patch.dict(os.environ, env)
        patch.start()
        self.addCleanup(patch.stop)
        for name in ('CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GROK_HOME', 'FORGE_DATA_HOME'):
            os.environ.pop(name, None)                 # patch.stop puts them back
        tb._serve(self, reader.Catalog(plans=[self.plan], registry=False))
        self.addCleanup(lambda: (self.server.shutdown(), self.server.server_close(), self.thread.join(timeout=2)))

    def market(self, base):
        """The marketplace: one skill, tidy, pinned at COMMIT, its file laid out as raw.githubusercontent.com serves it."""
        body = b'---\nname: tidy\ndescription: Tidy things up\n---\n# tidy\n'
        target = base / 'raw' / 'acme' / 'skills' / COMMIT / 'skills' / 'tidy' / 'SKILL.md'
        target.parent.mkdir(parents=True)
        target.write_bytes(body)
        entry = {'name': 'tidy', 'description': 'Tidy things up', 'repo': 'acme/skills', 'path': 'skills/tidy', 'license': 'MIT',
                 'harnesses': ['claude'], 'tags': ['cleanup'], 'version': '1.0.0', 'commit': COMMIT, 'updated': '2026-12-09',
                 'files': [{'path': 'SKILL.md', 'size': len(body), 'sha1': hashlib.sha1(b'blob %d\0' % len(body) + body).hexdigest()}]}
        (base / 'index.json').write_text(json.dumps({'version': 1, 'skills': [entry]}))

    def confirm(self, page, scope, text=None, answer='Confirm'):
        strip = scope + ' .ui-confirm'
        page.wait_for_selector(strip)
        if text is not None:
            self.assertEqual(page.text_content(strip + ' .ui-confirm-text'), text)
        page.click(f'{strip} button:text-is("{answer}")')

    def test_an_agent_made_on_the_agents_screen_runs_a_task_of_the_plan(self):
        page = self.open(cdn=False, view='2d')
        page.goto(self.url + '#/agents')
        page.wait_for_selector('#agents-view .agents-empty')
        self.assertIn('No agents yet', page.text_content('#agents-view .agents-empty'))
        page.click('#agents-view button:text-is("New agent")')
        page.fill('#agent-name', 'ui')
        page.fill('#agent-description', 'Front-end work')
        page.wait_for_selector('#agents-view button[aria-label="Add pdf"]')     # the catalogue: the home's two skills
        self.assertEqual(page.locator('#agents-view .agent-pick').count(), 2)
        page.fill('#agents-view input[aria-label="Find a skill to add"]', 'PDF')
        self.assertEqual(page.locator('#agents-view .agent-pick').count(), 1)
        page.click('#agents-view button[aria-label="Add pdf"]')
        self.assertEqual(page.locator('#agents-view .agent-chosen .skill-chip .mono').all_text_contents(), ['pdf'])
        self.assertEqual(page.locator('#agents-view button[aria-label="Add pdf"]').count(), 0, 'a chosen skill leaves the picker')
        page.check('#agents-view .agent-roles input[value=dwarf]')
        page.fill('#agent-instructions', 'Keep the page small.\n')
        page.click('#agents-view form.agent-editor button:text-is("Create")')
        page.wait_for_selector('#agents-view tr.agent-row[data-agent=ui]')
        self.assertIn('Saved ui', page.text_content('#agents-view .agents-outcome'))
        self.assertEqual(page.locator('#agents-view form.agent-editor').count(), 0)
        row = '#agents-view tr.agent-row[data-agent=ui]'
        self.assertIn('pdf', page.text_content(row + ' .agent-skills'))
        self.assertIn('implementer', page.text_content(row))
        page.wait_for_selector(row + ' .agent-check.is-ok')
        saved = list((self.home / '.config' / 'forge' / 'agents').iterdir())
        self.assertEqual([p.stem for p in saved], ['ui'])

        # the run takes it in Controls: task docs's implementer
        page.goto(self.url + '#/runs/' + self.key + '/tasks/docs')
        select = '#inspector [data-row=agent-dwarf] select'
        page.wait_for_selector(select + ' option[value=ui]', state='attached')
        self.assertIsNone(page.get_attribute(select + ' option[value=ui]', 'disabled'))
        self.assertEqual(page.locator('#inspector [data-row=agent-qa] select option[value=ui]').count(), 0, 'meant for the implementer only')
        page.select_option(select, 'ui')
        page.click('#inspector [data-row=agent-dwarf] button:text-is("Apply")')
        self.confirm(page, '#inspector [data-row=agent-dwarf]', "Run task `docs`'s implementer with agent `ui`? Takes effect at its next attempt")
        page.wait_for_selector('#inspector [data-row=agent-dwarf] .ui-outcome.ok')
        self.assertEqual((self.plan / 'tasks' / 'docs' / 'agent').read_text().split(), ['dwarf=ui'])
        frozen = json.loads((self.plan / 'agents.json').read_text())['agents']['ui']
        self.assertEqual([s['name'] for s in frozen['skills']], ['pdf'])
        now = page.text_content('#inspector [data-row=agent-dwarf] .ctl-agent-now')
        self.assertIn('ui', now)
        self.assertIn('set for this task', now)
        self.assertIn('isolated · pdf', now)
        self.assertEqual(page.input_value(select), 'ui')

        # agents per difficulty: the low tier's task that has not started (server) takes it too
        page.click('.details-btn')
        tier = '#inspector [data-row=agents-low]'
        page.wait_for_selector(tier + ' select option[value=ui]', state='attached')
        self.assertIn('1 of 2 not started', page.text_content(tier))
        page.select_option(tier + ' label:has-text("Implementer") select', 'ui')
        page.click(tier + ' button:text-is("Apply")')
        self.confirm(page, tier)
        page.wait_for_selector(tier + ' .ui-outcome.ok')
        self.assertEqual((self.plan / 'tasks' / 'server' / 'agent').read_text().split(), ['dwarf=ui'])
        self.assertIn('ui', page.text_content(tier + ' .ctl-tier-now'))

        # deleting the agent asks first; the plan keeps its own copy
        page.goto(self.url + '#/agents')
        page.wait_for_selector(row)
        page.click(row + ' button:text-is("Delete")')
        self.confirm(page, row, answer='Cancel')
        self.assertTrue(saved[0].exists(), 'cancelled: nothing was deleted')
        page.click(row + ' button:text-is("Delete")')
        page.wait_for_selector(row + ' .ui-confirm.danger')
        self.confirm(page, row)
        page.wait_for_selector('#agents-view .agents-empty')
        self.assertFalse(saved[0].exists())
        self.assertIn('ui', json.loads((self.plan / 'agents.json').read_text())['agents'])
        self.assertClean(page)

    def test_a_tasks_skills_are_forced_blocked_and_dropped_as_chips(self):
        page = self.open(cdn=False, view='2d')
        page.goto(self.url + '#/runs/' + self.key + '/tasks/docs')
        row = '#inspector [data-row=skills]'
        page.wait_for_selector(row + ' input')
        self.assertIn('none', page.text_content(row + ' .ctl-chips'))
        page.wait_for_selector(row + ' datalist option[value=lint]', state='attached')     # the catalogue's names
        page.fill(row + ' input', 'lint')
        page.click(row + ' button:text-is("Force")')
        self.confirm(page, row, "For task `docs`: force `lint`? Takes effect at its next attempt; a block beats a force")
        page.wait_for_selector(row + ' .skill-chip.is-forced')
        page.fill(row + ' input', 'pdf')
        page.select_option(row + ' select', 'qa')
        page.click(row + ' button:text-is("Block")')
        self.confirm(page, row)
        page.wait_for_selector(row + ' .skill-chip.is-blocked')
        self.assertEqual((self.plan / 'tasks' / 'docs' / 'skills').read_text().split(), ['+lint', 'qa:-pdf'])
        chip = row + ' .skill-chip.is-blocked'
        self.assertEqual([page.text_content(chip + ' ' + part) for part in ('.skill-chip-sign', '.mono', '.skill-chip-role')], ['block', 'pdf', 'reviewer'])
        self.assertIn('reviewer: forced lint · blocked pdf', page.text_content(row + ' .ctl-status'))
        # the task's read-only section says the same
        info = '#inspector .skills-info'
        self.assertIn('lint', page.text_content(info + ' .skill-chip.is-forced'))
        # a chip's × drops its line, after a confirm
        page.click(row + ' button[aria-label="Drop +lint"]')
        self.confirm(page, row, "For task `docs`: drop the line for `lint`? Takes effect at its next attempt")
        page.wait_for_function("() => !document.querySelector('#inspector [data-row=skills] .skill-chip.is-forced')")
        self.assertEqual((self.plan / 'tasks' / 'docs' / 'skills').read_text().split(), ['qa:-pdf'])
        # a skill the catalogue does not hold is refused by the CLI, in words, and nothing changes
        page.fill(row + ' input', 'nope')
        page.click(row + ' button:text-is("Force")')
        self.confirm(page, row)
        page.wait_for_selector(row + ' .ui-outcome.bad')
        self.assertIn('nope', page.text_content(row + ' .ui-outcome'))
        self.assertEqual((self.plan / 'tasks' / 'docs' / 'skills').read_text().split(), ['qa:-pdf'])
        self.assertClean(page)

    def test_installing_and_removing_a_skill_ask_first_and_the_matrix_follows(self):
        page = self.open(cdn=False, view='2d')
        page.goto(self.url + '#/skills')
        table = '#skills-view .skills-table'
        page.wait_for_selector(table + ' tr:has-text("pdf")')
        pdf = page.text_content(table + ' tr:has-text("pdf") >> nth=0')
        self.assertIn('folder ~/.claude/skills/pdf', pdf, 'the home folder reads as ~, as forge skills list prints it')
        page.click('#skills-view .skills-tabs a:text-is("Marketplace")')
        card = '#skills-view article.market-entry[data-name=tidy]'
        page.wait_for_selector(card)
        self.assertIn('not installed', page.text_content(card))
        page.click(card + ' button:text-is("Install…")')
        page.wait_for_selector(card + ' .market-targets li:has-text("~/.claude/skills/tidy")')
        self.assertTrue(page.is_checked(card + ' .market-harnesses input[value=claude]'))
        page.click(card + ' .market-install button:text-is("Install")')
        self.confirm(page, card, answer='Cancel')
        target = self.home / '.claude' / 'skills' / 'tidy'
        self.assertFalse(target.exists(), 'cancelled: nothing was installed')
        page.click(card + ' .market-install button:text-is("Install")')
        page.wait_for_selector(card + ' .ui-confirm')
        self.assertIn('Install tidy 1.0.0 (MIT) into ~/.claude/skills/tidy?', page.text_content(card + ' .ui-confirm-text'))
        self.confirm(page, card)
        page.wait_for_selector('#skills-view .skills-outcome:has-text("Installed tidy")')
        self.assertTrue((target / 'SKILL.md').is_file())
        page.wait_for_selector(card + ' .market-state:text-is("installed")')
        page.click('#skills-view .skills-tabs a:text-is("Installed")')
        page.wait_for_selector(table + ' tr:has-text("tidy")')
        tidy = table + ' tr:has-text("tidy")'
        self.assertIn('marketplace acme/skills 1.0.0', page.text_content(tidy))
        self.assertEqual(page.text_content(tidy + ' .skill-cell.is-yes >> nth=0'), 'yes')
        page.click(tidy + ' button:text-is("Remove")')
        page.wait_for_selector('#skills-view .skills-outcome .ui-confirm.danger')
        self.confirm(page, '#skills-view .skills-outcome')
        page.wait_for_selector('#skills-view .skills-outcome:has-text("Removed tidy")')
        self.assertFalse(target.exists())
        page.wait_for_function("() => ![...document.querySelectorAll('#skills-view .skills-table tr')].some(r => r.textContent.includes('tidy'))")
        self.assertClean(page)

    def test_a_read_only_server_shows_the_same_without_the_controls(self):
        (self.plan / 'agents.json').write_text(json.dumps({
            'roles': {'dwarf': {'low': 'ui'}}, 'skills': {},
            'agents': {'ui': {'name': 'ui', 'mode': 'isolated', 'fallback': 'refuse', 'roles': ['dwarf'], 'level': 'user',
                              'description': '', 'instructions': '', 'skills': [{'name': 'pdf'}]}}}))
        (self.plan / 'tasks' / 'docs' / 'skills').write_text('+lint\nqa:-pdf\n')
        page = self.open(cdn=False, view='2d')
        page.route('**/api/health', lambda route: route.fulfill(json={'app': 'forge-ui', 'version': None, 'build': 'x', 'pid': 1, 'controls': False}))
        page.goto(self.url + '#/runs/' + self.key + '/tasks/docs')
        info = '#inspector .skills-info'
        page.wait_for_selector(info)
        text = page.text_content(info)
        self.assertIn("the plan's agent for low tasks", text)
        self.assertIn('isolated · pdf', text)
        self.assertIn('lint', page.text_content(info + ' .skill-chip.is-forced'))
        self.assertIn('pdf', page.text_content(info + ' .skill-chip.is-blocked'))
        self.assertEqual(page.locator('#inspector [data-row=agent-dwarf] select').count(), 0)
        page.goto(self.url + '#/agents')
        page.wait_for_selector('#agents-view .agents-empty')
        self.assertTrue(page.is_hidden('#agents-view button:text-is("New agent")'))
        self.assertIn('Read-only', page.text_content('#agents-view'))
        page.goto(self.url + '#/skills/market')
        page.wait_for_selector('#skills-view article.market-entry[data-name=tidy]')
        self.assertEqual(page.locator('#skills-view article.market-entry button').count(), 0)
        self.assertIn('Read-only', page.text_content('#skills-view'))
        self.assertClean(page)


if __name__ == '__main__':
    unittest.main()
