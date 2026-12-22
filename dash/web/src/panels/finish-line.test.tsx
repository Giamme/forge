// Finish line (E14): how a run ended, and its keys: Retro, Handoff, Details, Export and Delete, the
// delete only after its dry run.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail, task } from '@/test/runs'
import FinishLinePanel from './finish-line'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000

// A finished run: both tasks merged, verified, reviewed.
function finishedRun() {
  return runDetail({
    counts: { MERGED: 2 },
    verification_status: 'PASS',
    verification: { status: 'PASS', command: 'pytest -q', state: null, mode: null },
    tasks: [task(), task({ id: 'tests', title: 'Tests' })],
    timeline: { started: T0, ended: T0 + 2280, runs: [], verifications: [] },
    final_review: {
      name: 'final-review',
      source: 'run',
      at: T0 + 2200,
      published: true,
      verdict: 'PASS',
      state: 'done',
      spec: 'opus:high',
      threshold: 'P2',
      outdated: false,
      merged_since: [],
      findings: { P0: 0, P1: 0, P2: 0, P3: 1, unlabelled: 0, plausible: 0, confirmed: 1, worst: 'P3' },
      execution: null,
      started: T0 + 2000,
      ended: T0 + 2200,
      duration_s: 200,
    },
    retro: { text: '# Retro\nThe tests lane was slow.', notes: 3, user: 1, forge: 2, unsure: 0, verified: 1, claimed: 2, blocking: 0 },
    handoff: { driver: null, notes: [{ at: T0 + 2300, actor: 'claude', text: 'Docs still name the old flag.' }], notes_total: 1 },
  })
}

function prepared(body: { kind: string; dry_run?: boolean }, id = 'c1'): CommandState {
  const line = `forge runs rm /runs/k1 ${body.dry_run ? '--dry-run' : '--yes'}`
  return { id, kind: body.kind, run: 'k1', line, copy: line, state: 'prepared', output: [], prepared: 1, timeout: 900, dry_run: body.dry_run }
}

async function panel(run = finishedRun()) {
  const bodies: { kind: string; dry_run?: boolean }[] = []
  const h = await renderPanel(<FinishLinePanel />, {
    values: { selection: { run: 'k1', task: null } },
    routes: {
      'POST /app/commands': (body: { kind: string; dry_run?: boolean }) => {
        bodies.push(body)
        return prepared(body, `c${bodies.length}`)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'runs.rm', dry_run: true }), state: 'running' },
      'POST /app/commands/c2/run': { ...prepared({ kind: 'runs.rm' }, 'c2'), state: 'running' },
    },
  })
  h.send('run:k1', run)
  await screen.findByRole('heading', { level: 2 })
  return { h, bodies }
}

describe('Finish line', () => {
  it('says how the run ended', async () => {
    await panel()
    expect(screen.getByRole('heading', { level: 2, name: 'Finished' })).toBeInTheDocument()
    expect(screen.getByText(/payments-api · 2 of 2 merged · 38m · ended/)).toBeInTheDocument()
    expect(screen.getByText('Every task merged')).toBeInTheDocument()
    expect(screen.getByText('Passed')).toBeInTheDocument()
    expect(screen.getByText('pytest -q')).toBeInTheDocument()
    expect(screen.getByText('Pass')).toBeInTheDocument()
    expect(screen.getByText('opus:high · 1 finding, worst P3')).toBeInTheDocument()
  })

  it('shows the retro, the handoff and the details, one at a time, the retro first', async () => {
    await panel()
    const retro = screen.getByRole('region', { name: 'Retro' })
    expect(within(retro).getByText('3 notes · 1 you can fix · 2 forge can fix')).toBeInTheDocument()
    expect(within(retro).getByText(/The tests lane was slow/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Handoff' }))
    expect(screen.queryByRole('region', { name: 'Retro' })).toBeNull()
    const handoff = screen.getByRole('region', { name: 'Handoff' })
    expect(within(handoff).getByText('No session drives this run now.')).toBeInTheDocument()
    expect(within(handoff).getByText('Docs still name the old flag.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Details' }))
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByText('/home/me/.forge/runs/k1')).toBeInTheDocument()
    expect(within(details).getByText('45 min')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('opens on the details of a run with no retro and no note', async () => {
    await panel(runDetail())
    expect(screen.getByRole('region', { name: 'Details' })).toBeInTheDocument()
  })

  it('leaves a handoff note through the confirm dialog', async () => {
    const { bodies } = await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Handoff' }))
    await userEvent.type(screen.getByLabelText('A note for the next session'), 'Check the docs flag first.')
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByText('Leave this note for the next session?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'handoff.note', run: 'k1', text: 'Check the docs flag first.' }])
  })

  it('keeps a note you are writing while another page shows', async () => {
    const { h } = await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Handoff' }))
    await userEvent.type(screen.getByLabelText('A note for the next session'), 'Check the docs')
    h.comeBack()
    expect(await screen.findByLabelText('A note for the next session')).toHaveValue('Check the docs')
  })

  it('exports with texts and full paths left out unless asked for', async () => {
    await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Export' }))
    const dialog = await screen.findByRole('alertdialog')
    const link = within(dialog).getByRole('button', { name: 'Export' })
    expect(link).toHaveAttribute('href', '/api/runs/k1/export?texts=0&paths=0')
    expect(link).toHaveAttribute('download')
    await userEvent.click(within(dialog).getByLabelText(/Prompts, reports, logs and diffs/))
    await userEvent.click(within(dialog).getByLabelText(/Hide local paths/))
    expect(link).toHaveAttribute('href', '/api/runs/k1/export?texts=1&paths=1')
    expect(within(dialog).getByText(/Share this file only with people who may read/)).toBeInTheDocument()
  })

  it('deletes only after its dry run, with the choices made', async () => {
    const { h, bodies } = await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const choices = await screen.findByRole('alertdialog')
    await userEvent.click(within(choices).getByLabelText(/Remove its worktrees/))
    await userEvent.click(within(choices).getByRole('button', { name: 'Dry run' }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByText('Delete this run?')).toBeInTheDocument())
    expect(bodies).toEqual([{ kind: 'runs.rm', run: 'k1', archive: true, worktrees: true, branches: false, dry_run: true }])
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Dry run' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    expect(bodies).toHaveLength(1) // nothing but the dry run so far
    h.event('command:c1', { ...prepared({ kind: 'runs.rm', dry_run: true }), state: 'done', exit: 0, output: [{ stream: 'out', text: 'forge runs rm: dry run, nothing was changed\n' }] })
    await waitFor(() => expect(bodies).toHaveLength(2))
    expect(bodies[1]).toEqual({ kind: 'runs.rm', run: 'k1', archive: true, worktrees: true, branches: false })
    const del = await within(screen.getByRole('alertdialog')).findByRole('button', { name: 'Delete' })
    expect(del).toHaveAttribute('data-variant', 'destructive')
  })

  it('keeps Delete off while the run is at work', async () => {
    await panel(runDetail())
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(screen.getByRole('heading', { level: 2, name: 'Still at work' })).toBeInTheDocument()
  })
})
