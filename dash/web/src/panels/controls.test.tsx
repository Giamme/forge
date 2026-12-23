// Controls (E11): the selected run's controls as forge holds them, each change through the confirm
// dialog, and read again once forge made it.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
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

const RULES = 'Rules for what is still to come'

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
  await screen.findByRole('region', { name: RULES })
  return { h, bodies }
}

const reads = (h: { fetch: { mock: { calls: unknown[][] } } }) => h.fetch.mock.calls.filter(([path]) => path === '/api/runs/k1/controls').length

describe('Controls', () => {
  it("shows the run's values as forge holds them", async () => {
    await panel()
    const bank = screen.getByRole('group', { name: 'Reviews block from' })
    expect(within(bank).getByRole('button', { name: 'P2' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/Now P0, P1 and P2 findings send a task back/)).toBeInTheDocument()
    expect(screen.getByLabelText('Time limit, in minutes')).toHaveValue('45')
    expect(screen.getByLabelText('Stronger model after')).toHaveValue('3')
    expect(screen.getByLabelText('Failed checks again')).toHaveValue('1')
    expect(screen.getByLabelText('Retries by itself')).toHaveValue('3')
    expect(screen.getByLabelText('Tasks at once')).toHaveValue('4')
    expect(screen.getByRole('switch', { name: 'Tests before a review' })).not.toBeChecked()
    const tiers = screen.getByRole('region', { name: 'Models of the tasks not started' })
    expect(within(tiers).getByText('1 of 3 has not started. A task that has keeps its model.')).toBeInTheDocument()
    // Only the tasks that wait can change: the others have their model.
    expect(within(tiers).getAllByRole('button').map((key) => key.getAttribute('aria-label'))).toEqual(['Change the low tasks'])
  })

  it('turns a rule on only once forge did', async () => {
    const { bodies } = await panel()
    await userEvent.click(screen.getByRole('switch', { name: 'Tests before a review' }))
    expect(await screen.findByText('Run the tests before each review?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'pre-review-tests', value: 'on' }])
    expect(screen.getByRole('switch', { name: 'Tests before a review', hidden: true })).not.toBeChecked()
  })

  it('asks before it changes the threshold, then reads the controls again', async () => {
    const { h, bodies } = await panel()
    const before = reads(h)
    await userEvent.click(within(screen.getByRole('group', { name: 'Reviews block from' })).getByRole('button', { name: 'P1' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Block reviews from P1 instead of P2?')).toBeInTheDocument()
    expect(within(dialog).getByText(/P0 and P1 findings will send a task back; P2 and P3 findings will not/)).toBeInTheDocument()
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
    const timeout = screen.getByLabelText('Time limit, in minutes')
    await userEvent.clear(timeout)
    await userEvent.type(timeout, 'soon{Enter}')
    expect(await screen.findByText('minutes, such as 45 or 7.5')).toBeInTheDocument()
    expect(bodies).toEqual([])
    await userEvent.clear(timeout)
    await userEvent.type(timeout, '7.5')
    await userEvent.click(screen.getByRole('button', { name: 'Set time limit, in minutes' }))
    expect(await screen.findByText('Stop each model call after 7.5 min?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'timeout', value: '450' }])
  })

  it('pauses or stops a run that runs, and marks Stop now apart', async () => {
    const { bodies } = await panel()
    const works = screen.getByRole('region', { name: 'While it runs' })
    expect(within(works).getAllByRole('button').map((key) => key.textContent)).toEqual(['Pause', 'Stop', 'Stop now'])
    const stopNow = within(works).getByRole('button', { name: 'Stop now' })
    expect(stopNow).toHaveAttribute('data-variant', 'destructive')
    await userEvent.click(stopNow)
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Stop the run now?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.stop', run: 'k1', now: true }])
    expect(await within(dialog).findByRole('button', { name: 'Stop now' })).toHaveAttribute('data-variant', 'destructive')
  })

  it('has only the keys that still do something', async () => {
    const keys = () => within(screen.getByRole('region', { name: 'While it runs' })).queryAllByRole('button').map((key) => key.textContent)
    const at = (over: Partial<Controls['run']>) => panel(controlsAnswer({ run: { ...controlsAnswer().run, ...over } }))
    await at({ drained: true })
    expect(keys()).toEqual(['Go on', 'Stop', 'Stop now'])
    cleanup()
    await at({ stopping: 'drain' })
    expect(screen.getByText('The run ends as soon as its tasks at work are done.')).toBeInTheDocument()
    expect(keys()).toEqual(['Stop now'])
    cleanup()
    await at({ stopping: 'now' })
    expect(keys()).toEqual([])
  })

  it('has no key for a run that does not run, and says which rules wait for it', async () => {
    await panel(controlsAnswer({ live: false }))
    expect(screen.queryByRole('region', { name: 'While it runs' })).toBeNull()
    expect(screen.queryByLabelText('Retries by itself')).toBeNull()
    expect(screen.queryByLabelText('Tasks at once')).toBeNull()
    expect(screen.getByLabelText('Time limit, in minutes')).toBeEnabled()
    expect(screen.getByText('Tasks at once and Retries by itself can be changed while the run is at work.')).toBeInTheDocument()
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
    await userEvent.clear(screen.getByLabelText('Time limit, in minutes'))
    await userEvent.type(screen.getByLabelText('Time limit, in minutes'), '7')
    await userEvent.click(screen.getByRole('button', { name: 'Change the low tasks' }))
    const models = () => screen.getByRole('form', { name: 'Models of the low tasks' })
    await userEvent.type(within(models()).getByLabelText('Dwarf'), 'haiku:xhigh, son')
    h.comeBack()
    await screen.findByRole('region', { name: RULES })
    expect(screen.getByLabelText('Time limit, in minutes')).toHaveValue('7')
    expect(within(models()).getByLabelText('Dwarf')).toHaveValue('haiku:xhigh, son')
  })

  it('has nothing to change in a finished run', async () => {
    const h = await renderPanel(<ControlsPanel />, {
      values: { selection: { run: 'k1', task: null } },
      routes: { '/api/runs/k1/controls': controlsAnswer({ live: false, tasks: { a: controlTask({ status: 'MERGED' }) } }) },
    })
    h.send('run:k1', runDetail())
    expect(await screen.findByText('Every task of this run is merged: there is nothing left to change.')).toBeInTheDocument()
  })

  it('says a solo run has none', async () => {
    const h = await renderPanel(<ControlsPanel />, { values: { selection: { run: 'k1', task: null } } })
    h.send('run:k1', runDetail({ kind: 'solo' }))
    expect(await screen.findByText(/A solo run has no controls/)).toBeInTheDocument()
    expect(h.fetch.mock.calls.some(([path]) => path === '/api/runs/k1/controls')).toBe(false)
  })
})
