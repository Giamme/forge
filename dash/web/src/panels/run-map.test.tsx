// The Run map (E3): without WebGL, as in jsdom, the panel says so and draws the plan flat, wave by wave;
// a block picks its task and shows the task picked elsewhere; 2D chosen on purpose needs no note.
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail } from '@/test/runs'
import RunMapPanel from './run-map'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const PICKED = { selection: { run: 'k1', task: null } }
const block = (id: string) =>
  within(screen.getByRole('list', { name: 'The plan, wave by wave' }))
    .getAllByRole('button')
    .find((b) => b.textContent?.includes(id))

describe('Run map', () => {
  it('draws the plan flat and says why when there is no WebGL', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: PICKED })
    expect(screen.getByText('Reading the run.')).toBeInTheDocument()
    m.send('run:k1', runDetail())
    expect(screen.getByRole('status')).toHaveTextContent(
      'No 3D map here: WebGL is not available in this browser. The plan is drawn flat.',
    )
    const waves = within(screen.getByRole('list', { name: 'The plan, wave by wave' })).getAllByRole('listitem')
    expect(waves.map((wave) => wave.firstElementChild?.textContent)).toEqual(['Wave 1', 'Wave 2'])
    expect(screen.getByRole('button', { name: '3D' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Execution' })).not.toBeInTheDocument()
    expect(document.querySelector('canvas')).toBeNull()
  })

  it("opens the picked task's session", async () => {
    const m = await renderPanel(<RunMapPanel />, { values: PICKED })
    const openPanel = vi.spyOn(m.store, 'openPanel')
    m.send('run:k1', runDetail())
    expect(screen.getByRole('button', { name: 'Session' })).toBeDisabled()
    await userEvent.click(block('tests')!)
    await userEvent.click(screen.getByRole('button', { name: 'Session' }))
    expect(openPanel).toHaveBeenCalledWith('session')
  })

  it('picks a task from its block and shows the task picked elsewhere', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: PICKED })
    m.send('run:k1', runDetail())
    await userEvent.click(block('tests')!)
    expect(m.store.selection.get()).toEqual({ run: 'k1', task: 'tests' })
    expect(block('tests')).toHaveAttribute('aria-pressed', 'true')
    m.store.selection.pickTask('token-model')
    expect(await screen.findByRole('button', { name: /token-model/, pressed: true })).toBeInTheDocument()
    expect(block('tests')).toHaveAttribute('aria-pressed', 'false')
  })

  it('needs no note when 2D is the choice', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d' } })
    m.send('run:k1', runDetail())
    expect(screen.getByRole('list', { name: 'The plan, wave by wave' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
