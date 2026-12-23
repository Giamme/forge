// The Models screen (H2, board 15): the implementers and reviewers tables, counted by forge-ui's own
// modelstats.js from /api/models, the filters they share, and the picked model's panel.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { forgetSharedScan } from '@/lib/model-scan'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import ModelPanel from './model'
import ModelsPanel from './models'
import ReviewersPanel from './reviewers'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  forgetSharedScan()
  FakeWebSocket.all = []
})

const DAY = 86400
const now = Date.now() / 1000
const REPO = '/work/repos/payments-api'

interface A {
  alias: string
  effort: string
  outcome: 'pass' | 'fail'
  gate?: boolean
  timed_out?: boolean
}

function task(id: string, difficulty: string, attempts: A[], extra: Record<string, unknown> = {}) {
  return {
    run: 'r1',
    task: id,
    kind: 'plan',
    repo: REPO,
    repo_root: REPO,
    difficulty,
    created: now - 5 * DAY,
    explored: false,
    final_status: 'MERGED',
    accepted: false,
    escalations: [],
    attempts: attempts.map((a, i) => ({
      n: i + 1,
      alias: a.alias,
      spec: `${a.alias}:${a.effort}`,
      source: 'execution',
      outcome: a.outcome,
      reason: null,
      gate: a.gate ?? false,
      gate_fail: false,
      model_s: 300,
      duration_s: 320,
      tokens: { input: 1000, cached: 0, output: 200 },
      timed_out: a.timed_out ?? false,
    })),
    ...extra,
  }
}

const sonnet = (outcome: 'pass' | 'fail'): A => ({ alias: 'sonnet', effort: 'high', outcome })
const haiku = (outcome: 'pass' | 'fail', more: Partial<A> = {}): A => ({ alias: 'haiku', effort: 'medium', outcome, ...more })

function review(task: string, kind: string, alias: string, verdict: string, findings: Record<string, number>, agreement: string | null = null) {
  return {
    run: 'r1',
    task,
    n: 1,
    kind,
    alias,
    spec: `${alias}:xhigh`,
    verdict,
    findings: { P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: 0, worst: null, ...findings },
    duration_s: 100,
    tokens: { input: 500, cached: 0, output: 50 },
    agreement,
    primary_alias: null,
    repo_root: REPO,
  }
}

const FACTS = {
  generated: now,
  runs: 2,
  truncated: false,
  warnings: [],
  recommended: { profile: 'balanced', source: 'docs/models.md', dwarf: { low: 'haiku:xhigh', medium: 'sonnet:medium', high: 'opus:high' } },
  tasks: [
    task('t1', 'medium', [sonnet('pass')]),
    task('t2', 'medium', [sonnet('pass')]),
    task('t3', 'medium', [sonnet('pass')]),
    task('t4', 'medium', [sonnet('pass')]),
    task('t5', 'medium', [sonnet('pass')]),
    task('t6', 'medium', [sonnet('fail'), sonnet('pass')]),
    task('t7', 'low', [haiku('pass', { gate: true })]),
    task('t8', 'low', [haiku('fail'), sonnet('pass')], { escalations: [{ n: 1, from: 'haiku:medium', to: 'sonnet:high' }] }),
    task('t9', 'low', [haiku('fail', { timed_out: true })], { accepted: true }),
    // an old run, outside the last 30 days
    { ...task('t10', 'high', [sonnet('fail')]), run: 'r0', created: now - 200 * DAY },
  ],
  reviews: [
    review('t1', 'primary', 'opus', 'PASS', { P2: 1 }),
    review('t2', 'primary', 'opus', 'PASS', { P2: 1 }),
    review('t3', 'primary', 'opus', 'PASS', {}),
    review('t4', 'primary', 'opus', 'FAIL', { P1: 2 }),
    review('t1', 'shadow', 'sonnet', 'PASS', {}, 'agree'),
    review('t4', 'shadow', 'sonnet', 'PASS', {}, 'disagree'),
  ],
}

const OUTCOMES = {
  horizon_days: 14,
  min_landed: 10,
  survives_at: 0.8,
  reviewers: [{ reviewer: 'opus', landed: 12, did_not_hold: 2, reverted: 1, rewritten: 1, enough: true, rate: 2 / 12, ci: [0.05, 0.45] }],
}

const routes = { '/api/models': FACTS, '/api/models/reviewers': OUTCOMES }

const rowsOf = (label: string) =>
  within(screen.getByLabelText(label, { selector: 'table' }))
    .getAllByRole('row')
    .filter((row) => row.hasAttribute('data-row'))

const row = (label: string, id: string) => {
  const found = rowsOf(label).find((r) => r.getAttribute('data-row') === id)
  if (!found) throw new Error(`no row ${id} in ${label}`)
  return found
}

const cells = (r: HTMLElement) =>
  within(r)
    .getAllByRole('gridcell')
    .slice(1)
    .map((cell) => cell.textContent)

describe('Models', () => {
  it('ranks the implementers by the low end of their interval, with what came after the first try', async () => {
    await renderPanel(<ModelsPanel />, { routes })
    await screen.findByLabelText('Implementers', { selector: 'table' })
    expect(rowsOf('Implementers').map((r) => r.getAttribute('data-row'))).toEqual(['sonnet', 'haiku'])
    const s = row('Implementers', 'sonnet')
    // 5 of 7 first tries passed (the old task failed), and its two later attempts are retries
    expect(within(s).getByRole('img', { name: /^71 percent, 95 percent interval \d+ to \d+$/ })).toBeInTheDocument()
    expect(within(s).getByText('high')).toBeInTheDocument() // the efforts it ran at
    const h = row('Implementers', 'haiku')
    // tasks, first try, the same by difficulty, retries, moved up, timeouts, accepted, median time, tokens
    expect(cells(h)).toEqual(['3', 'Not enough data · 1/3', '1/3', '—', '—', '0', '1', '1', '1 gate · 1 you', '5m00s', '3.6k'])
    expect(cells(s).slice(2)).toEqual(['—', '83%5/6', '0/1', '2', '0', '0', '0 gate · 0 you', '5m00s', '11k'])
    expect(screen.getByText(/forge picks models on purpose/)).toBeInTheDocument()
    expect(screen.getByText('10 of 10 tasks · 12 attempts · 2 runs')).toBeInTheDocument()
  })

  it('counts again when a run ends', async () => {
    const m = await renderPanel(<ModelsPanel />, { routes })
    m.send('runs', { runs: [runSummary({ key: 'k1' })] })
    await screen.findByLabelText('Implementers', { selector: 'table' })
    const asked = () => m.fetch.mock.calls.filter(([path]) => path === '/api/models').length
    const before = asked()
    m.send('runs', { runs: [runSummary({ key: 'k1', updated: now })] }) // it goes on
    expect(asked()).toBe(before)
    m.send('runs', { runs: [runSummary({ key: 'k1', task_count: 1, counts: { MERGED: 1 } })] })
    await waitFor(() => expect(asked()).toBe(before + 1))
  })

  it('filters by period and difficulty, kept in the settings', async () => {
    const m = await renderPanel(<ModelsPanel />, { routes })
    await screen.findByLabelText('Implementers', { selector: 'table' })
    fireEvent.click(screen.getByRole('button', { name: '30 days' }))
    expect(m.saved.get('models.filter')).toEqual({ project: '', difficulty: '', days: 30, exploratoryOnly: false })
    expect(within(row('Implementers', 'sonnet')).getByRole('img', { name: /^83 percent/ })).toBeInTheDocument()
    fireEvent.click(within(screen.getByRole('group', { name: 'Difficulty' })).getByRole('button', { name: /^Low/ }))
    expect(m.saved.get('models.filter')).toMatchObject({ difficulty: 'low', days: 30 })
    expect(within(row('Implementers', 'sonnet')).getByText('No outcome yet')).toBeInTheDocument() // only a retry on a low task
    expect(screen.getByText('3 of 10 tasks · 4 attempts · 1 run')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveDisplayValue('all projects')
    expect(within(screen.getByRole('combobox', { name: 'Project' })).getByRole('option', { name: 'payments-api' })).toHaveValue(REPO)
  })

  it('shows a row in the Model panel when picked, and opens it on Enter', async () => {
    const m = await renderPanel(<ModelsPanel />, { routes })
    await screen.findByLabelText('Implementers', { selector: 'table' })
    const open = vi.spyOn(m.store, 'openPanel')
    fireEvent.click(row('Implementers', 'haiku'))
    expect(m.saved.get('models.picked')).toBe('haiku')
    fireEvent.doubleClick(row('Implementers', 'sonnet'))
    expect(m.saved.get('models.picked')).toBe('sonnet')
    expect(open).toHaveBeenCalledWith('model')
  })
})

describe('the columns of the two tables', () => {
  it('has a key that says which there are, for the ones a narrow window leaves out', async () => {
    await renderPanel(<ModelsPanel />, { routes })
    await userEvent.click(await screen.findByRole('button', { name: /^Columns/ }))
    expect(await screen.findByRole('menuitemcheckbox', { name: /^Median time/ })).toBeInTheDocument()
    cleanup()
    await renderPanel(<ReviewersPanel />, { routes })
    await userEvent.click(await screen.findByRole('button', { name: /^Columns/ }))
    expect(await screen.findByRole('menuitemcheckbox', { name: /^Later undone/ })).toBeInTheDocument()
  })
})

describe('Reviewers', () => {
  it("reports each reviewer as forge-ui's reviewers table does", async () => {
    await renderPanel(<ReviewersPanel />, { routes })
    await screen.findByLabelText('Reviewers', { selector: 'table' })
    expect(rowsOf('Reviewers').map((r) => r.getAttribute('data-row'))).toEqual(['opus', 'sonnet'])
    const o = row('Reviewers', 'opus')
    expect(within(o).getByText('4 primary')).toBeInTheDocument()
    expect(within(o).getByRole('img', { name: '3 pass, 1 fail' })).toBeInTheDocument()
    expect(within(o).getByText('1.0')).toBeInTheDocument() // findings a review
    expect(within(o).getByText('2 of 12')).toBeInTheDocument() // passed, later undone
    const s = row('Reviewers', 'sonnet')
    expect(within(s).getByText('2 shadow')).toBeInTheDocument()
    expect(within(s).getByText('50%')).toBeInTheDocument() // agreed with the primary
    expect(screen.getByText('every review forge knows')).toBeInTheDocument()
  })

  it("counts with the Models panel's filters", async () => {
    const values = { 'models.filter': { project: '', difficulty: 'low', days: 0, exploratoryOnly: false } }
    await renderPanel(<ReviewersPanel />, { routes, values })
    await screen.findByLabelText('Reviewers', { selector: 'table' })
    expect(screen.getByText('No review with a recorded model matches these filters.')).toBeInTheDocument()
    expect(screen.getByText('counted with the filters of the Models panel')).toBeInTheDocument()
  })
})

describe('Model', () => {
  it('shows the picked model by difficulty and what came after its misses', async () => {
    const m = await renderPanel(<ModelPanel />, { routes, values: { 'models.picked': 'haiku' } })
    const tiers = within(await screen.findByRole('region', { name: 'First try, by difficulty' })).getAllByRole('listitem')
    expect(tiers.map((tier) => tier.textContent)).toEqual([
      'Low1 of 3 passed, too few for a shareThe built-in profile picks it here, at xhigh.',
      'MediumNot runThe built-in profile picks sonnet:medium here.',
      'HighNot runThe built-in profile picks opus:high here.',
    ])
    const after = screen.getByRole('region', { name: 'After a miss' })
    const line = (name: string) => within(after).getByText(name).closest('div') as HTMLElement
    expect(within(line('Moved up to sonnet high')).getByText('1')).toBeInTheDocument()
    expect(within(line('Accepted by the severity gate')).getByText('1')).toBeInTheDocument()
    expect(within(line('Accepted by you')).getByText('1')).toBeInTheDocument()
    expect(after).toHaveTextContent('Never retried on the same model.')
    fireEvent.click(screen.getByRole('button', { name: 'Open its runs' }))
    expect(window.location.hash).toBe('#/runs/all/table?model=haiku')
    expect([...m.saved.keys()].filter((k) => k.startsWith('runs.filter.'))).toEqual([])
  })

  it('shows the top of the board when no model is picked, with its share and interval', async () => {
    await renderPanel(<ModelPanel />, { routes })
    const tiers = await screen.findByRole('region', { name: 'First try, by difficulty' })
    expect(within(tiers).getByRole('img', { name: /^83 percent, 95 percent interval/ })).toBeInTheDocument()
    expect(within(tiers).getByText('5/6')).toBeInTheDocument()
  })

  it('names the model an alias stands for, and the harnesses here that run it', async () => {
    const row = (harness: string, here: boolean) => ({ ...SCAN.catalog![0], key: `m@${harness}`, alias: 'haiku', model: 'claude-haiku-5-5', harness, here })
    const scan = { ...SCAN, catalog: [row('claude', true), row('openclaude', false), row('opencode', false)] }
    await renderPanel(<ModelPanel />, { routes: { ...routes, '/app/models': scan }, values: { 'models.picked': 'haiku' } })
    const pane = await screen.findByText('claude-haiku-5-5')
    expect(pane.closest('[data-slot=model-here]')).toHaveTextContent('claude-haiku-5-5on claudeAlso runs on openclaude and opencode, not on this machine.')
  })

  it('says so of a model no run has used', async () => {
    await renderPanel(<ModelPanel />, { routes, values: { 'models.picked': 'fable' } })
    expect(await screen.findByText('No run of forge has used fable for a task yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open its runs' })).toBeNull()
  })
})
