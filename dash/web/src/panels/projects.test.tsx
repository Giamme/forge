// The Projects screen (H1, board 14): the projects, the picked one's findings grid (filters, boxes and
// the `forge findings` commands, asked first), and its memories (forget runs its dry run first).
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import FindingsPanel from './findings'
import MemoriesPanel from './memories'
import ProjectsPanel from './projects'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const now = Date.now() / 1000
const ID = '1a2b3c4d'

const PROJECTS = {
  projects: [
    { id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, runs: 4, live: 1, last: now - 60, checkouts: 2, open_findings: 2 },
    { id: 'deadbeef', name: 'old-site', root: '/work/old-site', exists: false, runs: 1, live: 0, last: now - 86400 * 40 },
  ],
}

const finding = (fp: string, status: string, severity: string, summary: string, extra: Record<string, unknown> = {}) => ({
  fp,
  status,
  severity,
  summary,
  location: 'payments/refunds.py:42',
  run: 'k1',
  run_id: 'r-0042',
  task: 'refund-keys',
  reviewer: 'opus:xhigh',
  at: now - 3600,
  count: 1,
  ...extra,
})

const FINDINGS = {
  id: ID,
  rows: [
    finding('aaaaaaaaaaaa', 'open', 'P1', 'Refund retries reuse the key', { count: 3 }),
    finding('bbbbbbbbbbbb', 'to-file', 'P2', 'No test for the expired key'),
    finding('cccccccccccc', 'fixed', 'P0', 'Key leaks into the log'),
    finding('dddddddddddd', 'dismissed', 'P3', 'Docstring names the old column'),
  ],
  notes: [],
}

const MEMORIES = {
  id: ID,
  sources: [{ path: '/work/payments-api/.forge/memory.md', root: true, ok: true }],
  differs: false,
  learnings: [{ category: 'trap', key: 'refund-keys', text: 'Refund keys are per merchant', count: 3, states: { '/work/payments-api': 'in_memory' } }],
  notes: [],
}

function prepared(id: string, body: { kind: string }): CommandState {
  return { id, kind: body.kind, line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function render(ui: React.ReactNode, values: Record<string, unknown> = {}) {
  const bodies: Record<string, unknown>[] = []
  const h = await renderPanel(ui, {
    values,
    routes: {
      '/api/projects': PROJECTS,
      [`/api/projects/${ID}`]: { id: ID, name: 'payments-api', root: '/work/payments-api', exists: true, live: 1, checkouts: [{ path: '/work/payments-api', exists: true, runs: 4, root: true }], runs: [] },
      [`/api/projects/${ID}/findings`]: FINDINGS,
      [`/api/projects/${ID}/memories`]: MEMORIES,
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return prepared(body.dry_run ? 'dry' : 'real', body as { kind: string })
      },
    },
  })
  return { h, bodies }
}

const rows = () =>
  within(screen.getByLabelText('payments-api findings', { selector: 'table' }))
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-row'))

describe('Projects', () => {
  it('lists the projects, live ones first, and opens one in Findings', async () => {
    const { h } = await render(<ProjectsPanel />)
    const list = await screen.findByRole('list', { name: 'Projects' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('payments-api')).toBeInTheDocument()
    expect(within(items[0]).getByText('4 runs · 1 live · 2 open findings')).toBeInTheDocument()
    expect(within(items[1]).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '1 run · folder gone')).toBeInTheDocument()
    const open = vi.spyOn(h.store, 'openPanel')
    fireEvent.doubleClick(within(items[1]).getByText('old-site'))
    expect(h.saved.get('projects.picked')).toBe('deadbeef')
    expect(open).toHaveBeenCalledWith('findings')
  })
})

describe('Findings', () => {
  it('shows the open findings first, and every state on request', async () => {
    await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    // open counts the ones kept to file
    expect(rows()).toHaveLength(2)
    expect(within(rows()[0]).getByText('Refund retries reuse the key')).toBeInTheDocument()
    expect(within(rows()[0]).getByText('3×')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    expect(rows()).toHaveLength(4)
    fireEvent.change(screen.getByRole('combobox', { name: 'Severity' }), { target: { value: 'P0' } })
    expect(rows()).toHaveLength(1)
    expect(within(rows()[0]).getByText('Fixed')).toBeInTheDocument()
  })

  it('dismisses the picked findings with a reason, through forge findings dismiss', async () => {
    const { bodies } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: No test for the expired key' }))
    expect(screen.getByText('2 findings picked')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    const reason = screen.getByLabelText('Why it needs no work')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.change(reason, { target: { value: 'covered by the gateway' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Dismiss 2 findings?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'findings.dismiss', project: ID, fps: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], reason: 'covered by the gateway' }])
  })

  it('keeps the findings picked and the reason half written while another page shows', async () => {
    const { h } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    fireEvent.change(screen.getByLabelText('Why it needs no work'), { target: { value: 'covered by' } })
    h.comeBack()
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    expect(screen.getByText('1 finding picked')).toBeInTheDocument()
    expect(screen.getByLabelText('Why it needs no work')).toHaveValue('covered by')
  })

  it('marks a finding fixed by a commit when the reason is one', async () => {
    const { bodies } = await render(<FindingsPanel />)
    await screen.findByLabelText('payments-api findings', { selector: 'table' })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pick: Refund retries reuse the key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mark fixed' }))
    fireEvent.change(screen.getByLabelText('Why, or the commit that fixed it'), { target: { value: '3f9a0c1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await screen.findByRole('alertdialog')
    expect(bodies).toEqual([{ kind: 'findings.fix', project: ID, fps: ['aaaaaaaaaaaa'], commit: '3f9a0c1' }])
  })
})

describe('Memories', () => {
  it('keeps a learning half written, a new one and a changed one, while another page shows', async () => {
    const { h } = await render(<MemoriesPanel />)
    const list = await screen.findByRole('list', { name: 'Learnings' })
    fireEvent.click(within(list).getByRole('button', { name: /Edit/ }))
    fireEvent.change(within(list).getByRole('textbox'), { target: { value: 'Refund keys are per' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const form = () => screen.findByRole('form', { name: 'Add a learning' })
    fireEvent.change(within(await form()).getByLabelText('What forge should know'), { target: { value: 'Money is integer' } })
    h.comeBack()
    expect(within(await form()).getByLabelText('What forge should know')).toHaveValue('Money is integer')
    expect(within(await screen.findByRole('list', { name: 'Learnings' })).getByRole('textbox')).toHaveValue('Refund keys are per')
  })

  it('forgets a learning only after its dry run', async () => {
    const { bodies } = await render(<MemoriesPanel />)
    const list = await screen.findByRole('list', { name: 'Learnings' })
    expect(within(list).getByText('Refund keys are per merchant')).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: /Forget/ }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Dry run first')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'memory.forget', project: ID, keys: ['trap:refund-keys'], dry_run: true }])
  })
})
