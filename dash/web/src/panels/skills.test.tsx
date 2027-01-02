// The Skills screen (H3, board 16): the skills by folder with the picked one in full beside them, the doctor's
// result, the marketplace's cards, and an install that runs only after its dry run was shown.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import type { PageTab } from '@/workbench/pages'
import { WorkbenchStore } from '@/workbench/store'
import SkillInstallPanel from './skill-install'
import SkillMarketPanel from './skill-market'
import SkillsPanel from './skills'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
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
  scanned_at: now - 10 * 86400 - 20,
  installed: { claude: true, openclaude: false, codex: true, opencode: true, antigravity: false, grok: false, pi: false, kimi: false, copilot: false, qwen: false, vibe: false },
  evidence: { claude: 'probed claude 2.1', openclaude: 'docs', codex: 'probed codex 0.1', opencode: 'probed opencode 1.1', antigravity: 'docs', grok: 'docs' },
  broken: [],
  skills: [
    {
      id: 'test-driven-development#aa',
      name: 'test-driven-development',
      description: 'Tests first',
      harnesses: loads('test-driven-development', 'claude', 'codex'),
      skipped: { opencode: 'opencode reads only <folder>/<name>/SKILL.md; this one is 3 folders deep' },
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

const AGENTS = {
  repo: null,
  shadowed: [],
  agents: [
    { name: 'backend', level: 'user', skills: ['test-driven-development'] },
    { name: 'frontend', level: 'user', skills: ['db-migrations'] },
  ],
}

// The page as it stands: the list, and the Skill pane beside it.
const Page = () => (
  <>
    <SkillsPanel />
    <SkillInstallPanel />
  </>
)

function prepared(id: string, body: { kind: string }): CommandState {
  return { id, kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 300 }
}

async function render(ui: React.ReactNode, values: Record<string, unknown> = {}, routes: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/api/skills': CATALOGUE,
      '/api/skills/market': MARKET,
      '/api/agents': AGENTS,
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body.dry_run ? 'dry' : 'real', body as { kind: string })
      },
      'POST /app/commands/dry/run': { ...prepared('dry', { kind: 'skills.install' }), state: 'running' },
      ...routes,
    },
  })
  return { h, bodies }
}

const option = (name: RegExp) => within(screen.getByRole('listbox', { name: 'Installed skills' })).getByRole('option', { name })
const detail = (name: string) => screen.getByRole('region', { name: `Skill ${name}` })

describe('Skills', () => {
  it('lists each skill under its folder with the harnesses that load it, and shows the picked one in full', async () => {
    await render(<Page />)
    const list = await screen.findByRole('listbox', { name: 'Installed skills' })
    const groups = within(list).getAllByRole('group')
    expect(groups.map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual([
      '~/.claude/skills2No harness reads it',
      '~/notes1No harness reads it',
    ])
    const tdd = option(/^test-driven-development/)
    // a cell for each harness on PATH: grok is not, so what it would do is not here
    expect(within(tdd).getByTitle(/codex loads it/)).toHaveTextContent('codex loads')
    expect(within(tdd).getByTitle(/^opencode reads only .*3 folders deep$/)).toHaveTextContent('opencode skips')
    expect(within(tdd).queryByText(/grok/)).toBeNull()
    expect(within(tdd).getByText('Update')).toBeInTheDocument()
    expect(within(option(/^db-migrations/)).getByText('Clash')).toBeInTheDocument()
    expect(within(option(/^release-notes/)).getByText('Not loaded')).toBeInTheDocument()
    // the first skill is picked: its harnesses, where it is and where it came from
    const picked = await screen.findByRole('region', { name: 'Skill db-migrations' })
    expect(within(picked).getByText('Another skill answers to the same name.')).toBeInTheDocument()
    fireEvent.click(tdd)
    const full = detail('test-driven-development')
    expect(within(full).getByText('Tests first')).toBeInTheDocument()
    expect(within(full).getByText('marketplace obra/superpowers v1.0.0')).toBeInTheDocument()
    // forge's reason names the harness itself: said of it once
    expect(within(full).getByText('Reads only <folder>/<name>/SKILL.md; this one is 3 folders deep')).toBeInTheDocument()
    expect(within(full).getByText('Not on PATH here: openclaude, antigravity, grok, pi, kimi, copilot, qwen and vibe.')).toBeInTheDocument()
    expect(within(full).getByRole('button', { name: 'Update to v1.1.0' })).toBeInTheDocument()
    expect(within(full).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })

  it('names the agents that carry the picked skill, each a link to it', async () => {
    const { h } = await render(<Page />)
    fireEvent.click(await screen.findByRole('option', { name: /^test-driven-development/ }))
    const link = await within(detail('test-driven-development')).findByRole('link', { name: 'backend' })
    expect(within(detail('test-driven-development')).queryByRole('link', { name: 'frontend' })).toBeNull()
    fireEvent.click(link)
    expect(h.store.address()).toMatchObject({ path: ['library', 'agents', 'list'], query: { agent: 'user:backend' } })
  })

  it('opens the pane of the skill on Enter and on a double click', async () => {
    const { h } = await render(<SkillsPanel />)
    const list = await screen.findByRole('listbox', { name: 'Installed skills' })
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.keyDown(list, { key: 'Enter' })
    fireEvent.doubleClick(option(/^release-notes/))
    expect(open.mock.calls).toEqual([['skill-install'], ['skill-install']])
    expect(option(/^release-notes/)).toHaveAttribute('aria-selected', 'true')
  })

  it('moves through the list with the arrow keys, and filters to what needs a look', async () => {
    await render(<Page />)
    const list = await screen.findByRole('listbox', { name: 'Installed skills' })
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    expect(option(/^test-driven-development/)).toHaveAttribute('aria-selected', 'true')
    expect(list).toHaveAttribute('aria-activedescendant', option(/^test-driven-development/).id)
    fireEvent.keyDown(list, { key: 'End' })
    expect(detail('release-notes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Needs a look/ }))
    // db-migrations clashes, opencode skips test-driven-development, release-notes loads nowhere
    expect(within(list).getAllByRole('option')).toHaveLength(3)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter skills' }), { target: { value: 'release' } })
    expect(within(list).getAllByRole('option').map((o) => o.id.split('-skill-')[1])).toEqual(['release-notes_bb'])
  })

  it("carries the doctor's result in the foot: the catalogue's age and what is not on PATH", async () => {
    await render(<SkillsPanel />)
    await screen.findByRole('listbox', { name: 'Installed skills' })
    expect(screen.getByText('Catalogue scanned 10 days ago (stale), 3 skills')).toBeInTheDocument()
    expect(screen.getByText('Not on PATH here: openclaude, antigravity, grok, pi, kimi, copilot, qwen, vibe.')).toBeInTheDocument()
  })

  it('removes a marketplace skill through its command, asked first', async () => {
    const { bodies } = await render(<Page />)
    await screen.findByRole('listbox', { name: 'Installed skills' })
    fireEvent.click(option(/^test-driven-development/))
    fireEvent.click(within(detail('test-driven-development')).getByRole('button', { name: 'Remove' }))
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
    fireEvent.click(screen.getByRole('button', { name: 'changelogger' }))
    expect(h.saved.get('skills.picked')).toBe('changelogger')
    expect(open).toHaveBeenCalledWith('skill-install')
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it("asks for the install from a card's own key, also of the skill that is open already, with what its pane has ticked", async () => {
    const { bodies } = await render(
      <>
        <SkillMarketPanel />
        <SkillInstallPanel />
      </>,
      { 'skills.picked': 'changelogger' },
    )
    const codex = within(await screen.findByRole('group', { name: 'For' })).getByRole('checkbox', { name: /^codex/ })
    await waitFor(() => expect(codex).toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: 'Install changelogger' }))
    const first = await screen.findByRole('alertdialog', { name: 'Install changelogger v0.1.0 for claude, codex?' })
    expect(within(first).getByText('Dry run first')).toBeInTheDocument()
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fireEvent.click(codex)
    fireEvent.click(screen.getByRole('button', { name: 'Install changelogger' }))
    await screen.findByRole('alertdialog', { name: 'Install changelogger v0.1.0 for claude?' })
    expect(bodies).toEqual([
      { kind: 'skills.install', name: 'changelogger', harnesses: ['claude', 'codex'], force: false, dry_run: true },
      { kind: 'skills.install', name: 'changelogger', harnesses: ['claude'], force: false, dry_run: true },
    ])
  })

  it('asks for the update of a skill that has one, and for a harness when none is ticked', async () => {
    const { bodies } = await render(
      <>
        <SkillMarketPanel />
        <SkillInstallPanel />
      </>,
      { 'skills.picked': 'changelogger' },
      { '/api/skills': { ...CATALOGUE, installed: {} } },
    )
    await screen.findByRole('group', { name: 'For' })
    expect(screen.getByText('Tick a harness to install it for.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Install' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Install changelogger' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Update test-driven-development' }))
    await screen.findByRole('alertdialog', { name: 'Update test-driven-development to v1.1.0?' })
    expect(bodies).toEqual([{ kind: 'skills.update', names: ['test-driven-development'] }])
  })

  it('keeps its cards, and the keys, while it reads the index again, and says when that failed', async () => {
    let answer = (_: unknown) => {}
    const { h } = await render(<SkillMarketPanel />, {}, { 'GET /api/skills/market?refresh=1': () => new Promise((resolve) => (answer = resolve)) })
    await screen.findByRole('list', { name: 'Marketplace skills' })
    const key = screen.getByRole('button', { name: 'Read the index again' })
    key.focus()
    fireEvent.click(key)
    expect(screen.getByText('Reading it again')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(key).toHaveFocus()
    await act(async () => answer({ ...MARKET, cached: true, error: 'no network' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The index could not be read just now, so this is the copy from earlier: No network.')
    expect(screen.queryByText('Reading it again')).toBeNull()
    expect(key).toHaveFocus()
    // the copy that is read next, and after each install, says nothing of it
    await waitFor(() => expect(h.fetch.mock.calls.filter(([path]) => path === '/api/skills/market')).toHaveLength(2))
    expect(h.fetch.mock.calls.filter(([path]) => path === '/api/skills/market?refresh=1')).toHaveLength(1)
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('says in words that nothing answered, and brings the cards with Try again', async () => {
    const detail = 'forge skills: could not read the marketplace index: GitHub cannot be reached. This computer seems to be offline, or GitHub is down (no such host)'
    let answer = (_: unknown) => {}
    const away = () => new Response(JSON.stringify({ error: 'refused', detail }), { status: 409 })
    const market = vi.fn(async (): Promise<unknown> => away())
    const both = (
      <>
        <SkillMarketPanel />
        <SkillInstallPanel />
      </>
    )
    await render(both, { 'skills.picked': 'changelogger' }, { 'GET /api/skills/market': market })
    expect(await screen.findByText('The marketplace could not be read')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('GitHub cannot be reached. This computer seems to be offline, or GitHub is down (no such host).')
    expect(screen.getByRole('alert').textContent).not.toMatch(/forge skills|index/)
    expect(screen.getByText('The marketplace could not be read, so there is nothing to show of changelogger.')).toBeInTheDocument() // the pane beside it
    // still away: the key stands where it was, and has the keyboard still
    const key = screen.getByRole('button', { name: 'Try again' })
    key.focus()
    market.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    fireEvent.click(key)
    expect(key).toHaveTextContent('Trying…')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    await act(async () => answer(away()))
    await waitFor(() => expect(key).toHaveTextContent('Try again'))
    expect(key).toHaveFocus()
    market.mockImplementation(async () => MARKET)
    fireEvent.click(key)
    expect(await screen.findByRole('list', { name: 'Marketplace skills' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Read the index again' })).toHaveFocus())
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
    expect(screen.getByRole('group', { name: 'Command' })).toHaveTextContent('forge skills install changelogger --harness claude --harness codex')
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

  it('ticks the harnesses that are here also when they are known later than the skill, and leaves what one ticked', async () => {
    let answer = (_: unknown) => {}
    await render(<SkillInstallPanel />, { 'skills.picked': 'changelogger' }, { 'GET /api/skills': () => new Promise((resolve) => (answer = resolve)) })
    const box = (name: RegExp) => within(screen.getByRole('group', { name: 'For' })).getByRole('checkbox', { name })
    await screen.findByRole('group', { name: 'For' })
    expect(box(/^claude/)).not.toBeChecked()
    act(() => answer(CATALOGUE))
    await waitFor(() => expect(box(/^claude/)).toBeChecked())
    fireEvent.click(box(/^codex/))
    expect(box(/^claude/)).toBeChecked()
    expect(box(/^codex/)).not.toBeChecked()
  })

  it('asks for a pick when none is made', async () => {
    vi.spyOn(WorkbenchStore.prototype, 'frontTab').mockReturnValue({ id: 'marketplace', title: 'Marketplace', panel: 'skill-market' } as PageTab)
    await render(<SkillInstallPanel />)
    expect(await screen.findByText('Pick a skill in the marketplace: what it holds and how it would install show here.')).toBeInTheDocument()
  })
})
