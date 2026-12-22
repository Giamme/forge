// Controls (E11): the selected run's controls as forge holds them, each change through the confirm
// dialog, and read again once forge made it.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { Controls } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { controlsAnswer, controlTask, runDetail } from '@/test/runs'
import ControlsPanel from './controls'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function panel(controls: Controls = controlsAnswer(), run = runDetail()) {
  const bodies: unknown[] = []
  const h = await renderPanel(<ControlsPanel />, {
    values: { selection: { run: 'k1', task: null } },
    routes: {
      '/api/runs/k1/controls': controls,
      '/api/agents?run=k1': { agents: [{ name: 'backend', roles: ['dwarf'] }, { name: 'broken', error: 'unreadable' }] },
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
      'POST /app/commands/c1/run': { ...prepared({ kind: 'x' }), state: 'running' },
    },
  })
  h.send('run:k1', run)
  await screen.findByRole('region', { name: 'The whole run' })
  return { h, bodies }
}

const reads = (h: { fetch: { mock: { calls: unknown[][] } } }) => h.fetch.mock.calls.filter(([path]) => path === '/api/runs/k1/controls').length

describe('Controls', () => {
  it("shows the run's values as forge holds them", async () => {
    await panel()
    expect(screen.getByText('Live')).toBeInTheDocument()
    const bank = screen.getByRole('group', { name: 'Reviews block from' })
    expect(within(bank).getByRole('button', { name: 'P2' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('P0, P1 and P2 fail a review')).toBeInTheDocument()
    expect(screen.getByLabelText('Timeout')).toHaveValue('45')
    expect(screen.getByLabelText('Escalate after')).toHaveValue('3')
    expect(screen.getByLabelText('Verify retries')).toHaveValue('1')
    expect(screen.getByLabelText('Retry budget')).toHaveValue('3')
    expect(screen.getByLabelText('At once')).toHaveValue('4')
    expect(within(screen.getByRole('group', { name: 'Tests before review' })).getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true')
    const tiers = screen.getByRole('region', { name: 'Tasks that have not started' })
    expect(within(tiers).getByText('1 of 3')).toBeInTheDocument()
    expect(within(tiers).getByRole('button', { name: 'Change the low tasks' })).toBeEnabled()
    expect(within(tiers).getByRole('button', { name: 'Change the medium tasks' })).toBeDisabled()
    expect(within(tiers).queryByText('High')).toBeNull() // a tier with no task
  })

  it('asks before it changes the threshold, then reads the controls again', async () => {
    const { h, bodies } = await panel()
    const before = reads(h)
    await userEvent.click(within(screen.getByRole('group', { name: 'Reviews block from' })).getByRole('button', { name: 'P1' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Block reviews from P1 instead of P2?')).toBeInTheDocument()
    expect(within(dialog).getByText(/P0 and P1 findings will fail a review; P2 and P3 findings will not/)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'P1' }])
    // Not changed until forge made it: the pressed key stays (behind the dialog, hidden from the tree).
    const behind = screen.getByRole('group', { name: 'Reviews block from', hidden: true })
    expect(within(behind).getByRole('button', { name: 'P2', hidden: true })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(h.fetch.mock.calls.some(([path]) => path === '/app/commands/c1/run')).toBe(true))
    h.event('command:c1', { ...prepared({ kind: 'control.set' }), state: 'done', exit: 0 })
    await waitFor(() => expect(reads(h)).toBeGreaterThan(before))
  })

  it('sets a value typed in minutes, in seconds, and checks it first', async () => {
    const { bodies } = await panel()
    const timeout = screen.getByLabelText('Timeout')
    await userEvent.clear(timeout)
    await userEvent.type(timeout, 'soon{Enter}')
    expect(await screen.findByText('minutes, such as 45 or 7.5')).toBeInTheDocument()
    expect(bodies).toEqual([])
    await userEvent.clear(timeout)
    await userEvent.type(timeout, '7.5')
    await userEvent.click(screen.getByRole('button', { name: 'Set timeout' }))
    expect(await screen.findByText('Stop each model call after 7.5 min?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'timeout', value: '450' }])
  })

  it('drains or stops a live run, and marks Stop now apart', async () => {
    const { bodies } = await panel()
    const stopNow = screen.getByRole('button', { name: 'Stop now' })
    expect(stopNow).toHaveAttribute('data-variant', 'destructive')
    await userEvent.click(stopNow)
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Stop the run now?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.stop', run: 'k1', now: true }])
    expect(await within(dialog).findByRole('button', { name: 'Stop now' })).toHaveAttribute('data-variant', 'destructive')
  })

  it('says why a control is off when no scheduler runs the plan', async () => {
    await panel(controlsAnswer({ live: false, run: { ...controlsAnswer().run, retry_budget: null } }))
    expect(screen.getByText('Not running')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Drain' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Stop now' })).toBeDisabled()
    expect(screen.getByText('no scheduler runs this plan')).toBeInTheDocument() // the state line says why, once
    expect(screen.getByLabelText('Retry budget')).toBeDisabled()
    expect(screen.getByLabelText('At once')).toBeDisabled()
    expect(screen.getByLabelText('Timeout')).toBeEnabled()
    expect(screen.getByText('Retry budget and At once change only while the run is live.')).toBeInTheDocument()
  })

  it('changes the models and the agents of the tasks that have not started', async () => {
    const { bodies } = await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Change the low tasks' }))
    const models = screen.getByRole('form', { name: 'Models of the low tasks' })
    await userEvent.type(within(models).getByLabelText('Dwarf'), 'haiku:xhigh, sonnet')
    await userEvent.click(within(models).getByRole('button', { name: 'Apply models' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Use dwarf haiku:xhigh,sonnet for the 1 low task that has not started?')).toBeInTheDocument()
    expect(within(dialog).getByText(/A pool is handed out in task order/)).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.models', run: 'k1', tier: 'low', dwarf: 'haiku:xhigh,sonnet' }])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    const agents = screen.getByRole('form', { name: 'Agents of the low tasks' })
    const options = within(agents).getAllByRole('option', { hidden: true }).map((o) => o.textContent)
    expect(options).toContain('backend')
    expect(options).not.toContain('broken') // an agent with errors is not offered
    await userEvent.selectOptions(within(agents).getByLabelText('Dwarf agent'), 'backend')
    await userEvent.click(within(agents).getByRole('button', { name: 'Apply agents' }))
    expect(await screen.findByText('Use agent backend for the dwarf in the 1 low task that has not started?')).toBeInTheDocument()
    expect(bodies[1]).toEqual({ kind: 'control.agents', run: 'k1', tier: 'low', dwarf: 'backend' })
  })

  it('keeps a value and the models you are writing while another page shows', async () => {
    const { h } = await panel()
    await userEvent.clear(screen.getByLabelText('Timeout'))
    await userEvent.type(screen.getByLabelText('Timeout'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Change the low tasks' }))
    const models = () => screen.getByRole('form', { name: 'Models of the low tasks' })
    await userEvent.type(within(models()).getByLabelText('Dwarf'), 'haiku:xhigh, son')
    h.comeBack()
    await screen.findByRole('region', { name: 'The whole run' })
    expect(screen.getByLabelText('Timeout')).toHaveValue('7')
    expect(within(models()).getByLabelText('Dwarf')).toHaveValue('haiku:xhigh, son')
  })

  it('has nothing to change in a finished run, and no controls for a solo run', async () => {
    const merged = { a: controlTask({ status: 'MERGED' }) }
    await panel(controlsAnswer({ live: false, tasks: merged }))
    expect(screen.getByText(/The run has finished: every task merged/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Timeout')).toBeNull()
  })

  it('says a solo run has none', async () => {
    const h = await renderPanel(<ControlsPanel />, { values: { selection: { run: 'k1', task: null } } })
    h.send('run:k1', runDetail({ kind: 'solo' }))
    expect(await screen.findByText(/A solo run has no controls/)).toBeInTheDocument()
    expect(h.fetch.mock.calls.some(([path]) => path === '/api/runs/k1/controls')).toBe(false)
  })
})
