// This task (E11): the picked task's own controls, each change through the confirm dialog.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { Controls } from '@/lib/forge'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { controlsAnswer, controlTask, runDetail, task } from '@/test/runs'
import TaskControlsPanel from './task-controls'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

function prepared(body: { kind: string }): CommandState {
  return { id: 'c1', kind: body.kind, run: 'k1', line: `forge ${body.kind}`, copy: `forge ${body.kind}`, state: 'prepared', output: [], prepared: 1, timeout: 120 }
}

async function panel(pick: string | null, controls: Controls = controlsAnswer(), run = runDetail()) {
  const bodies: unknown[] = []
  const h = await renderPanel(<TaskControlsPanel />, {
    values: { selection: { run: 'k1', task: pick } },
    routes: {
      '/api/runs/k1/controls': controls,
      '/api/agents?run=k1': { agents: [{ name: 'backend', roles: ['dwarf'] }, { name: 'strict', roles: ['qa'] }] },
      '/api/skills': { skills: [{ name: 'pdf' }, { name: 'tdd' }] },
      'POST /app/commands': (body: { kind: string }) => {
        bodies.push(body)
        return prepared(body)
      },
    },
  })
  h.send('run:k1', run)
  return { h, bodies }
}

const dialogTitle = async (text: string) => within(await screen.findByRole('alertdialog')).getByText(text)

describe('This task', () => {
  it('offers the run\'s tasks to pick, in place, and shows the one picked', async () => {
    await panel(null)
    const list = await screen.findByRole('list', { name: 'Tasks to pick' })
    await userEvent.click(within(list).getByText('tests'))
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
  })

  it('has nothing to change for a merged task', async () => {
    await panel('token-model')
    expect(await screen.findByText('Merged: there is nothing left to change for this task.')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /reviews block from/ })).toBeNull()
  })

  it("shows the task's values, and sets its own threshold or follows the run's", async () => {
    const { bodies } = await panel('tests')
    expect(await screen.findByRole('heading', { name: 'tests' })).toBeInTheDocument()
    expect(screen.getByText('running · attempt 2 of 8')).toBeInTheDocument()
    const bank = screen.getByRole('group', { name: 'tests: reviews block from' })
    expect(within(bank).getByRole('button', { name: 'Plan' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('P2 from the run')).toBeInTheDocument()
    expect(screen.getByText('used 1 of 3, from the run')).toBeInTheDocument()
    await userEvent.click(within(bank).getByRole('button', { name: 'P0' }))
    expect(await dialogTitle("Block tests's reviews from P0?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'P0', task: 'tests' }])
  })

  it('drops its own threshold and budget to inherit the run’s', async () => {
    const controls = controlsAnswer({ tasks: { ...controlsAnswer().tasks, tests: controlTask({ status: 'RUNNING', qa_threshold: 'P1', retry_budget: 5, retries_used: 2 }) } })
    const { bodies } = await panel('tests', controls)
    const bank = await screen.findByRole('group', { name: 'tests: reviews block from' })
    expect(within(bank).getByRole('button', { name: 'P1' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Retry budget')).toHaveValue('5')
    expect(screen.getByText('used 2 of 5')).toBeInTheDocument()
    await userEvent.click(within(bank).getByRole('button', { name: 'Plan' }))
    expect(await dialogTitle("Let tests follow the run's threshold (P2)?")).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(screen.getByRole('button', { name: 'Inherit' }))
    expect(await dialogTitle("Let tests use the run's retry budget?")).toBeInTheDocument()
    expect(bodies).toEqual([
      { kind: 'control.set', run: 'k1', key: 'qa-threshold', value: 'inherit', task: 'tests' },
      { kind: 'control.set', run: 'k1', key: 'retry-budget', value: 'inherit', task: 'tests' },
    ])
  })

  it('pins the next full retry, says what the spec runs, and unpins it', async () => {
    const { bodies } = await panel('tests')
    const pin = await screen.findByLabelText('Model for the next full retry')
    expect(pin).toHaveAttribute('placeholder', 'sol:xhigh')
    expect(screen.getByText('next by the policy: sol:xhigh')).toBeInTheDocument()
    await userEvent.type(pin, 'opus:max')
    expect(screen.getByText('runs claude-opus-5-5 on claude')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Pin' }))
    expect(await dialogTitle("Pin tests's next full retry to opus:max?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.pin', run: 'k1', task: 'tests', spec: 'opus:max' }])
  })

  it('keeps a pin and a skill you are writing while another page shows', async () => {
    const { h } = await panel('tests')
    await userEvent.type(await screen.findByLabelText('Model for the next full retry'), 'opus:m')
    await userEvent.click(screen.getByRole('button', { name: '+ Skill' }))
    await userEvent.type(screen.getByLabelText('Skill'), 'td')
    h.comeBack()
    expect(await screen.findByLabelText('Model for the next full retry')).toHaveValue('opus:m')
    expect(screen.getByLabelText('Skill')).toHaveValue('td')
  })

  it('unpins a pinned task', async () => {
    const controls = controlsAnswer({ tasks: { ...controlsAnswer().tasks, tests: controlTask({ status: 'RUNNING', pin: 'opus:high' }) } })
    const { bodies } = await panel('tests', controls)
    await userEvent.click(await screen.findByRole('button', { name: 'Unpin' }))
    expect(await dialogTitle('Remove the pin on tests?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.unpin', run: 'k1', task: 'tests' }])
  })

  it('offers Retry now only for a task that ended without passing, in a live run', async () => {
    await panel('tests')
    await screen.findByRole('heading', { name: 'tests' })
    expect(screen.queryByRole('button', { name: 'Retry now' })).toBeNull()
  })

  it('retries a failed task on the model named', async () => {
    const run = runDetail({ tasks: [task(), task({ id: 'tests', status: 'FAIL', attempts_total: 3 })] })
    const controls = controlsAnswer({ tasks: { ...controlsAnswer().tasks, tests: controlTask({ status: 'FAIL' }) } })
    const { bodies } = await panel('tests', controls, run)
    await userEvent.type(await screen.findByLabelText('Retry now'), 'opus:high')
    await userEvent.click(screen.getByRole('button', { name: 'Retry now' }))
    expect(await dialogTitle('Retry tests now on opus:high?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.retry', run: 'k1', task: 'tests', dwarf: 'opus:high' }])
  })

  it("chooses the task's agent per role from this machine's agents", async () => {
    const { bodies } = await panel('tests')
    const dwarf = await screen.findByLabelText('Dwarf agent')
    expect(within(dwarf).getAllByRole('option').map((o) => o.textContent)).toEqual(["the plan's (none)", 'none', 'backend'])
    expect(within(screen.getByLabelText('QA agent')).getAllByRole('option').map((o) => o.textContent)).toEqual(["the plan's (none)", 'none', 'strict'])
    await userEvent.selectOptions(dwarf, 'backend')
    expect(await dialogTitle("Run tests's implementer with agent backend?")).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.agent', run: 'k1', task: 'tests', agent: 'backend', role: 'dwarf' }])
  })

  it('forces or blocks a skill, and drops a line', async () => {
    const agents = {
      roles: {},
      agents: {},
      tasks: {
        tests: {
          dwarf: { agent: null, from: null, forced: ['tdd'], blocked: [] },
          qa: { agent: null, from: null, forced: [], blocked: [] },
          skills: ['dwarf:+tdd'],
        },
      },
    }
    const { bodies } = await panel('tests', controlsAnswer({ agents }))
    const skills = await screen.findByRole('list', { name: 'Skills for tests' })
    expect(within(skills).getByText('+ tdd')).toBeInTheDocument()
    await userEvent.click(within(skills).getByRole('button', { name: 'Drop dwarf:+tdd' }))
    expect(await dialogTitle('Drop the line dwarf:+tdd from tests?')).toBeInTheDocument()
    expect(bodies).toEqual([{ kind: 'control.skills', run: 'k1', task: 'tests', drop: ['tdd'], role: 'dwarf' }])
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    await userEvent.click(within(skills).getByRole('button', { name: '+ Skill' }))
    await userEvent.type(screen.getByLabelText('Skill'), 'pdf')
    await userEvent.selectOptions(screen.getByLabelText('For'), 'qa')
    await userEvent.click(screen.getByRole('button', { name: 'Block' }))
    expect(await dialogTitle("Keep pdf away from tests's reviewer?")).toBeInTheDocument()
    expect(bodies[1]).toEqual({ kind: 'control.skills', run: 'k1', task: 'tests', block: ['pdf'], role: 'qa' })
  })
})
