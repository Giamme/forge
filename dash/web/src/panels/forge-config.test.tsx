// forge configuration (H7, board 20 right): every key `forge config show` prints with where it comes from,
// an edit that shows the command it runs and goes through the confirm dialog, values from the
// environment shown and never edited, and the default profile.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import ForgeConfigPanel from './forge-config'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const REPO = '/code/payments-api'
const gate = (mode: string, over: Record<string, unknown> = {}) => ({ mode, source: 'default', provider: null, model: null, skip: null, forced: false, ...over })

const SHOW = {
  registry: { path: '/opt/forge/registry.tsv', overridden: false, rows: [{ alias: 'sol' }, { alias: 'astra' }] },
  jev: { path: '/cfg/forge/jev.json', exists: false, enabled: false },
  decide: {
    repo: REPO,
    user_path: '/cfg/forge/decide.json',
    gates: {
      drift: gate('off'),
      findings: gate('shadow', { source: 'user', provider: 'ollama', model: 'qwen3' }),
    },
  },
  features: {
    retro: 'off',
    brief: 'off',
    'brief.scope': 'task',
    'brief.model': null,
    summaries: 'on',
    'summaries.model': 'haiku:medium',
    'storage.compact': 'auto',
    'storage.warn-gb': '20',
  },
  profiles: {
    default: { name: null, level: null },
    profiles: [
      { name: 'balanced', level: 'builtin', shadowed: [], default: false },
      { name: 'lite', level: 'builtin', shadowed: [], default: false },
    ],
  },
  repo: {
    path: REPO,
    files: {
      verify: { exists: true, content: 'pytest -q\n' },
      setup: { exists: false, content: null },
      'verify-subset': { exists: true, content: 'pytest -q {files}\n' },
    },
  },
  dataset: { path: '/data/forge/dataset', enabled: true },
  env: { FORGE_TIMEOUT: '2700' },
}

const PROJECTS = { projects: [{ id: 'p1', name: 'payments-api', root: REPO, exists: true, runs: 3, live: 0 }] }

function prepared(id: string, kind: string): CommandState {
  return { id, kind, line: `forge ${kind}`, copy: `forge ${kind}`, state: 'prepared', output: [], prepared: 1, timeout: 60 }
}

async function render(values: Record<string, unknown> = { 'config.project': 'p1' }) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(<ForgeConfigPanel />, {
    values,
    routes: {
      '/api/projects': PROJECTS,
      '/app/config?project=p1': SHOW,
      '/app/config': { ...SHOW, repo: undefined },
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared('c1', String(body.kind))
      },
      'POST /app/commands/c1/run': { ...prepared('c1', 'config.set'), state: 'running' },
    },
  })
  return { h, bodies }
}

const grid = () => screen.getByLabelText('forge configuration', { selector: 'table' })
const row = (id: string) => {
  const found = within(grid())
    .getAllByRole('row')
    .find((r) => r.getAttribute('data-row') === id)
  if (!found) throw new Error(`no row ${id}`)
  return found
}
const cells = (id: string) => within(row(id)).getAllByRole('gridcell').map((c) => c.textContent)

describe('forge configuration', () => {
  it('lists every key with its value and where it comes from', async () => {
    await render()
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    expect(cells('repo.verify')).toEqual(['repo.verify', 'pytest -q', '.forge'])
    expect(cells('repo.setup')).toEqual(['repo.setup', '—', 'not set'])
    expect(cells('summaries.model')).toEqual(['summaries.model', 'haiku:medium', 'user'])
    expect(cells('storage.compact')).toEqual(['storage.compact', 'auto', 'default'])
    expect(cells('decide.gate.findings')).toEqual(['decide.gate.findings', 'shadow · ollama/qwen3', 'user'])
    expect(cells('env:FORGE_TIMEOUT')).toEqual(['FORGE_TIMEOUT', '2700', 'environment'])
    expect(cells('registry')).toEqual(['registry', '2 rows', '/opt/forge/registry.tsv'])
  })

  it("edits a repository's key with the command it runs, and reads the configuration again after", async () => {
    const { h, bodies } = await render()
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    fireEvent.click(row('repo.verify'))
    const edit = screen.getByRole('region', { name: 'Edit' })
    const field = within(edit).getByRole('textbox', { name: 'Verify command' })
    expect(field).toHaveValue('pytest -q')
    expect(within(edit).getByRole('button', { name: 'Set' })).toBeDisabled()
    fireEvent.change(field, { target: { value: 'pytest -q -x' } })
    expect(within(edit).getByText(`forge config set repo.verify 'pytest -q -x' --repo ${REPO}`)).toBeInTheDocument()
    fireEvent.click(within(edit).getByRole('button', { name: 'Set' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Set repo.verify?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.set', key: 'repo.verify', value: 'pytest -q -x', project: 'p1' }]))
    const reads = () => h.fetch.mock.calls.filter(([path]) => path === '/app/config?project=p1').length
    const before = reads()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Set' }))
    h.event('command:c1', { ...prepared('c1', 'config.set'), state: 'done', exit: 0 })
    await waitFor(() => expect(reads()).toBeGreaterThan(before))
  })

  it('keeps a value half written while another page shows', async () => {
    const { h } = await render()
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    fireEvent.click(row('repo.verify'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Verify command' }), { target: { value: 'pytest -q -' } })
    h.comeBack()
    expect(await screen.findByRole('textbox', { name: 'Verify command' })).toHaveValue('pytest -q -')
  })

  it("sets a gate's mode, a user key that names no repository", async () => {
    const { bodies } = await render()
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    fireEvent.click(row('decide.gate.drift'))
    const edit = screen.getByRole('region', { name: 'Edit' })
    expect(within(edit).getByRole('combobox', { name: 'Which' })).toHaveValue('0')
    fireEvent.change(within(edit).getByRole('combobox', { name: 'Mode' }), { target: { value: 'shadow' } })
    expect(within(edit).getByText('forge config set decide.gate.drift shadow')).toBeInTheDocument()
    expect(within(edit).queryByRole('button', { name: 'Unset' })).toBeNull()
    fireEvent.click(within(edit).getByRole('button', { name: 'Set' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'config.set', key: 'decide.gate.drift', value: 'shadow' }]))
  })

  it('shows what comes from the environment without an edit', async () => {
    await render()
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    fireEvent.click(row('env:FORGE_TIMEOUT'))
    const edit = screen.getByRole('region', { name: 'Edit' })
    expect(within(edit).getByText('set in the environment the app started with')).toBeInTheDocument()
    expect(within(edit).queryByRole('button')).toBeNull()
  })

  it('makes a profile the default, and lists no repository key without a repository', async () => {
    const { bodies } = await render({})
    await screen.findByLabelText('forge configuration', { selector: 'table' })
    expect(within(grid()).getAllByRole('row').some((r) => r.getAttribute('data-row')?.startsWith('repo.'))).toBe(false)
    const profiles = screen.getByRole('region', { name: /Profiles/ })
    expect(within(profiles).getByText('Profiles · none is the default')).toBeInTheDocument()
    fireEvent.click(within(profiles).getByRole('button', { name: 'Make default: balanced' }))
    expect(await screen.findByText('Use balanced by default?')).toBeInTheDocument()
    await waitFor(() => expect(bodies).toEqual([{ kind: 'profile.use', name: 'balanced' }]))
  })
})
