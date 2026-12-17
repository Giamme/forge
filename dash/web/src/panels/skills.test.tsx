// The Skills screen (H3, board 16): the matrix of skills against harnesses with the doctor's result,
// the marketplace's cards, and an install that runs only after its dry run was shown.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import SkillInstallPanel from './skill-install'
import SkillMarketPanel from './skill-market'
import SkillsPanel from './skills'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const now = Date.now() / 1000
const HOME = '/home/u'

const loads = (name: string, ...harnesses: string[]) =>
  Object.fromEntries(harnesses.map((h) => [h, { name, kind: 'user', via: [`${HOME}/.claude/skills/${name}`] }]))

const CATALOGUE = {
  home: HOME,
  repo: null,
  scanned_at: now - 10 * 86400,
  installed: { claude: true, openclaude: false, codex: true, opencode: true, antigravity: false, grok: false },
  evidence: { claude: 'probed claude 2.1', openclaude: 'docs', codex: 'probed codex 0.1', opencode: 'probed opencode 1.1', antigravity: 'docs', grok: 'docs' },
  broken: [],
  skills: [
    {
      id: 'test-driven-development#aa',
      name: 'test-driven-development',
      description: 'Tests first',
      harnesses: loads('test-driven-development', 'claude', 'codex'),
      skipped: { grok: 'grok reads only <folder>/<name>/SKILL.md; this one is 3 folders deep' },
      clash: [],
      clash_in: {},
      installs: [{ path: `${HOME}/.claude/skills/test-driven-development` }],
      source: { kind: 'marketplace', name: 'test-driven-development', commit: 'a'.repeat(40), version: 'v1.0.0', repo: 'obra/superpowers' },
      version: 'v1.0.0',
    },
    {
      id: 'release-notes#bb',
      name: 'release-notes',
      harnesses: {},
      skipped: {},
      clash: [],
      clash_in: {},
      installs: [{ path: `${HOME}/notes/release-notes`, note: null }],
      source: { kind: 'folder', path: `${HOME}/notes/release-notes` },
    },
    {
      id: 'db-migrations#cc',
      name: 'db-migrations',
      harnesses: loads('db-migrations', 'claude'),
      skipped: {},
      clash: [],
      clash_in: { claude: ['db-migrations#dd'] },
      installs: [{ path: `${HOME}/.claude/skills/db-migrations` }],
      source: { kind: 'folder', path: `${HOME}/.claude/skills/db-migrations` },
    },
  ],
}

const MARKET = {
  home: HOME,
  index: 'https://raw.githubusercontent.com/Giamme/forge-skills/main/index.json',
  fetched: now,
  cached: false,
  error: null,
  problems: [],
  skills: [
    {
      name: 'test-driven-development',
      repo: 'obra/superpowers',
      commit: 'b'.repeat(40),
      version: 'v1.1.0',
      harnesses: ['claude', 'codex'],
      installed: [{ folder: `${HOME}/.claude/skills/test-driven-development`, commit: 'a'.repeat(40), version: 'v1.0.0', readers: ['claude'] }],
    },
    { name: 'changelogger', repo: 'Giamme/changelogger', commit: 'c'.repeat(40), version: 'v0.1.0', license: 'MIT', harnesses: ['claude', 'codex', 'grok'], installed: [], file_count: 13, size: 164181 },
  ],
}

function prepared(id: string, body: { kind: string }): CommandState {
  return { id, kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 300 }
}

async function render(ui: React.ReactNode, values: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/api/skills': CATALOGUE,
      '/api/skills/market': MARKET,
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body.dry_run ? 'dry' : 'real', body as { kind: string })
      },
      'POST /app/commands/dry/run': { ...prepared('dry', { kind: 'skills.install' }), state: 'running' },
    },
  })
  return { h, bodies }
}

const row = (id: string) => {
  const found = within(screen.getByLabelText('Installed skills', { selector: 'table' }))
    .getAllByRole('row')
    .find((r) => r.getAttribute('data-row') === id)
  if (!found) throw new Error(`no row ${id}`)
  return found
}

describe('Skills', () => {
  it('shows each skill against the harnesses, where it came from, and its update', async () => {
    await render(<SkillsPanel />)
    await screen.findByLabelText('Installed skills', { selector: 'table' })
    const tdd = row('test-driven-development#aa')
    const cells = within(tdd).getAllByRole('gridcell')
    // Skill, then claude, openclaude, codex, opencode, antigravity, grok (forge's order)
    expect(cells.slice(1, 7).map((c) => c.textContent)).toEqual(['yes', '–', 'yes', '–', '–', 'skip'])
    expect(within(cells[6]).getByText('skip').closest('[title]')).toHaveAttribute('title', expect.stringContaining('3 folders deep'))
    expect(within(tdd).getByText('marketplace obra/superpowers v1.0.0')).toBeInTheDocument()
    expect(within(tdd).getByRole('button', { name: 'Update to v1.1.0' })).toBeInTheDocument()
    expect(within(tdd).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
    expect(within(row('release-notes#bb')).getByText('not from the marketplace')).toBeInTheDocument()
    expect(within(row('db-migrations#cc')).getByText('clash')).toBeInTheDocument()
  })

  it("carries the doctor's result: the catalogue's age, skills no harness loads, clashes", async () => {
    await render(<SkillsPanel />)
    const doctor = await screen.findByRole('region', { name: 'Doctor' })
    expect(within(doctor).getByText('catalogue scanned 10 days ago (stale), 3 skills')).toBeInTheDocument()
    expect(within(doctor).getByText('release-notes ~/notes/release-notes: in no folder a harness reads')).toBeInTheDocument()
    expect(within(doctor).getByText('db-migrations: more than one skill answers to it')).toBeInTheDocument()
    expect(screen.getByText('Not on PATH here: openclaude, antigravity, grok.')).toBeInTheDocument()
  })

  it('removes a marketplace skill through its command, asked first', async () => {
    const { bodies } = await render(<SkillsPanel />)
    await screen.findByLabelText('Installed skills', { selector: 'table' })
    fireEvent.click(within(row('test-driven-development#aa')).getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Remove test-driven-development (~/.claude/skills/test-driven-development)?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'skills.remove', name: 'test-driven-development' }])
  })
})

describe('Skill marketplace', () => {
  it('shows each skill with its state here, and opens one to install', async () => {
    const { h } = await render(<SkillMarketPanel />)
    const cards = await screen.findByRole('list', { name: 'Marketplace skills' })
    expect(within(cards).getAllByRole('listitem').map((c) => c.getAttribute('aria-label'))).toEqual(['test-driven-development', 'changelogger'])
    expect(within(screen.getByRole('listitem', { name: 'test-driven-development' })).getByRole('button', { name: 'Update test-driven-development' })).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.click(screen.getByRole('button', { name: 'Install changelogger' }))
    expect(h.saved.get('skills.picked')).toBe('changelogger')
    expect(open).toHaveBeenCalledWith('skill-install')
  })
})

describe('Install', () => {
  it('runs the dry run first, shows what it would write, and only then offers the install', async () => {
    const { h, bodies } = await render(<SkillInstallPanel />, { 'skills.picked': 'changelogger' })
    const boxes = await screen.findByRole('group', { name: 'For' })
    // the harnesses the entry is for that are on PATH here
    expect(within(boxes).getByRole('checkbox', { name: /^claude/ })).toBeChecked()
    expect(within(boxes).getByRole('checkbox', { name: /^codex/ })).toBeChecked()
    expect(within(boxes).getByRole('checkbox', { name: /^grok/ })).not.toBeChecked()
    expect(screen.getByText('forge skills install changelogger --harness claude --harness codex')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Install' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Dry run first')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'skills.install', name: 'changelogger', harnesses: ['claude', 'codex'], force: false, dry_run: true }])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/dry/run')).toBe(true))
    const plan = {
      name: 'changelogger',
      harnesses: ['claude', 'codex'],
      notes: ['~/.claude/skills is also read by opencode, so they load changelogger too'],
      targets: [
        { folder: `${HOME}/.claude/skills/changelogger`, for: ['claude'], readers: ['claude', 'opencode'], holder: 'none' },
        { folder: `${HOME}/.agents/skills/changelogger`, for: ['codex'], readers: ['codex'], holder: 'hand' },
      ],
    }
    h.event('command:dry', { ...prepared('dry', { kind: 'skills.install' }), state: 'done', exit: 0, output: [{ stream: 'out', text: JSON.stringify(plan) }] })
    expect(await within(dialog).findByText('Would write')).toBeInTheDocument()
    expect(within(dialog).getByText('~/.claude/skills/changelogger')).toBeInTheDocument()
    expect(within(dialog).getByText('for codex: holds a skill installed by hand: left as it is unless you replace it')).toBeInTheDocument()
    expect(within(dialog).getByText(/One folder is left as it is/)).toBeInTheDocument()
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]).toEqual({ kind: 'skills.install', name: 'changelogger', harnesses: ['claude', 'codex'], force: false })
    expect(await within(dialog).findByRole('button', { name: 'Install' })).toBeEnabled()
  })

  it('asks for a pick when none is made', async () => {
    await render(<SkillInstallPanel />)
    expect(await screen.findByText('Pick a skill in the Skill marketplace: how it would install shows here.')).toBeInTheDocument()
  })
})
