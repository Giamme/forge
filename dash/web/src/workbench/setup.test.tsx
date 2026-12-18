// The first launch (G2): three steps, each skippable, nothing written without the confirm dialog, the
// Marketplace when no harness is found, and the workbench after it.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Setup } from '@/lib/setup'
import { FakeWebSocket } from '@/test/fakes'
import { missing, report } from '@/test/harnesses'
import { renderPanel, type PanelHarness } from '@/test/panel'
import { SCAN } from '@/test/models'
import { runSummary } from '@/test/runs'
import { SetupPage } from './Setup'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const SETUP: Setup = {
  setup: {
    agents: ['claude'],
    answers: { models: 'balanced', qa_threshold: 'P2', ui: 'ask' },
    done: false,
    where: { models: { change: 'forge config profile use <name> (or --none)', stored: 'decide.json default_profile' } },
  },
  profiles: {
    default: { name: 'balanced', level: 'builtin' },
    profiles: [
      {
        name: 'balanced',
        level: 'builtin',
        default: true,
        body: { routing: { dwarf: { low: ['haiku:xhigh'], medium: ['sonnet:medium'], high: ['opus:high'] }, qa: { low: ['sonnet:medium'], medium: ['sonnet:high'], high: ['opus:high'] }, planner: 'sonnet:high' } },
      },
      { name: 'lite', level: 'builtin', default: false, body: { routing: { dwarf: { low: ['haiku:low'] }, planner: 'haiku:high' } } },
    ],
  },
}

const PREPARED = { id: 'c1', state: 'prepared', line: 'x', copy: 'x', output: [], prepared: 1, timeout: 1 }

async function render(routes: Record<string, unknown> = {}): Promise<PanelHarness> {
  const m = await renderPanel(<SetupPage />, { routes: { '/app/setup': SETUP, 'POST /app/commands': PREPARED, ...routes } })
  m.event('harnesses', report())
  return m
}

function posted(m: PanelHarness): unknown[] {
  return m.fetch.mock.calls.filter(([p, init]) => p === '/app/commands' && init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)))
}

describe('the first launch', () => {
  it('shows the harnesses found, and links forge only through the confirm dialog', async () => {
    const m = await render()
    expect(screen.getByRole('heading', { name: '5 harnesses found' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 3 · Harnesses')).toBeInTheDocument()
    const table = within(screen.getByRole('region', { name: 'Harnesses on this machine' })).getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(7)
    expect(within(table).getByText('agy is not on PATH')).toBeInTheDocument()
    expect(within(table).getByText('Reads the claude folder')).toBeInTheDocument()
    fireEvent.click(within(table).getByRole('button', { name: 'Link forge' }))
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'harness.link' }]))
    expect(m.saved.has('setup.done')).toBe(false)
  })

  it('goes step by step, back and on, and each step can be skipped', async () => {
    const m = await render()
    fireEvent.click(screen.getByRole('button', { name: /Continue to models/ }))
    expect(await screen.findByRole('heading', { name: 'Models: balanced' })).toBeInTheDocument()
    const profiles = within(screen.getByRole('region', { name: 'Model profiles' })).getByRole('table')
    expect(within(profiles).getByText('default')).toBeInTheDocument()
    expect(within(profiles).getByText('haiku:xhigh')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: '5 harnesses found' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Projects' })) // the steps in the header
    m.send('runs', { runs: [runSummary(), runSummary({ key: 'k2', updated: 1_765_900_100 }), runSummary({ key: 'k3', repo: '/src/catalog', repo_root: '/src/catalog' })] })
    expect(await screen.findByRole('heading', { name: '2 projects' })).toBeInTheDocument()
    const projects = within(screen.getByRole('region', { name: 'Projects' })).getByRole('table')
    expect(within(projects).getByText('payments-api')).toBeInTheDocument()
    expect(within(projects).getByText('2')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Open the dashboard/ }))
    expect(m.saved.get('setup.done')).toBe(true)
  })

  it('chooses a model profile only through the confirm dialog', async () => {
    const m = await render()
    fireEvent.click(screen.getByRole('button', { name: /Continue to models/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use lite' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText("Route forge's runs by lite?")).toBeInTheDocument()
    await waitFor(() => expect(posted(m)).toEqual([{ kind: 'profile.use', name: 'lite' }]))
  })

  it("says when forge's setup cannot be read, and goes on", async () => {
    await render({ 'GET /app/setup': new Response('{"error":"unavailable","detail":"forge setup show gave no answer within 30s"}', { status: 503 }) })
    fireEvent.click(screen.getByRole('button', { name: /Continue to models/ }))
    expect(await screen.findByRole('heading', { name: "forge's setup could not be read" })).toBeInTheDocument()
    expect(screen.getByText('forge setup show gave no answer within 30s')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Continue to projects/ })).toBeEnabled()
  })

  it('is skipped in one key', async () => {
    const m = await render()
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }))
    expect(m.saved.get('setup.done')).toBe(true)
  })

  it('points to the Marketplace when no harness is found, and opens it after', async () => {
    const m = await render()
    const layout = vi.spyOn(m.store, 'switchLayout')
    const open = vi.spyOn(m.store, 'openPanel')
    m.event('harnesses', report({ harnesses: ['codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok'].map((id) => missing(id)) }))
    expect(screen.getByRole('heading', { name: 'No harness found' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Open the Marketplace' }))
    expect(layout).toHaveBeenCalledWith('harnesses')
    expect(open).toHaveBeenCalledWith('marketplace')
    expect(m.saved.get('setup.done')).toBe(true)
  })

  it('shows a harness that is not installed in the Harnesses layout', async () => {
    const m = await render()
    const open = vi.spyOn(m.store, 'openPanel')
    fireEvent.click(screen.getByRole('button', { name: 'See antigravity' }))
    expect(m.saved.get('harness.picked')).toBe('antigravity')
    expect(open).toHaveBeenCalledWith('harness')
    expect(m.saved.get('setup.done')).toBe(true)
  })
})

describe('the models step', () => {
  it('lists the models this machine can run, and builds a new profile from them', async () => {
    const m = await render({ '/app/setup': { ...SETUP, models: SCAN } })
    fireEvent.click(screen.getByRole('button', { name: /Continue to models/ }))
    const found = await screen.findByRole('region', { name: 'On this machine' })
    expect(within(found).getByText('3 models you can use')).toBeInTheDocument()
    expect(within(found).getByRole('listitem', { name: 'opus' })).toBeInTheDocument()
    expect(within(found).queryByRole('listitem', { name: 'gpt-oss' })).toBeNull()
    fireEvent.click(within(found).getByRole('checkbox', { name: 'Show every model forge knows' }))
    expect(within(found).getByRole('listitem', { name: 'gpt-oss' })).toBeInTheDocument()
    // the profiles mark a model that does not run here
    const profiles = within(screen.getByRole('region', { name: 'Model profiles' })).getByRole('table')
    expect(within(profiles).getAllByText('(not on this machine)').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'New profile' }))
    const sheet = await screen.findByRole('dialog')
    fireEvent.change(within(sheet).getByRole('textbox', { name: 'Name' }), { target: { value: 'mine' } })
    fireEvent.change(within(sheet).getByRole('combobox', { name: 'Start from' }), { target: { value: '' } })
    expect(within(sheet).getByText('Pick at least one implementer.')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Pick a model for Implementer, low tasks' }))
    const picker = await screen.findByRole('listbox', { name: 'Models on this machine' })
    fireEvent.click(within(picker).getByRole('option', { name: /^sol/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }))
    expect(within(within(sheet).getByRole('group', { name: 'Implementer, low tasks' })).getByText('sol:medium:opencode')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Pick a model for Planner' }))
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Models on this machine' })).getByRole('option', { name: /^opus/ }))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Effort' })).getByRole('radio', { name: 'high' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Create profile' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Create the profile mine?')).toBeInTheDocument()
    await waitFor(() =>
      expect(posted(m)).toEqual([{ kind: 'profile.create', name: 'mine', body: { routing: { dwarf: { low: ['sol:medium:opencode'] }, planner: 'opus:high' } } }]),
    )
  })

  it('says so when this forge cannot list the models', async () => {
    await render()
    fireEvent.click(screen.getByRole('button', { name: /Continue to models/ }))
    const found = await screen.findByRole('region', { name: 'On this machine' })
    expect(within(found).getByText(/cannot list the models yet/)).toBeInTheDocument()
  })
})
