// The Run map (E3): without WebGL, as in jsdom, the panel says so and draws the run flat: the plan wave by
// wave, and the execution on the clock. A block picks its task and shows the task picked elsewhere; 2D
// chosen on purpose needs no note. The replay plays the run again on both; View sets what the stage draws.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { execution, runDetail, task } from '@/test/runs'
import { DEFAULT_LAYERS, DEFAULT_OVERLAY } from '@/lib/runmap'
import RunMapPanel, { ViewMenu } from './run-map'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const T0 = 1_765_900_000 // the builders' start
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
      'No 3D map here: WebGL is not available in this browser. The run is drawn flat.',
    )
    const waves = within(screen.getByRole('list', { name: 'The plan, wave by wave' })).getAllByRole('listitem')
    expect(waves.map((wave) => wave.firstElementChild?.textContent)).toEqual(['Wave 1', 'Wave 2'])
    expect(screen.getByRole('button', { name: '3D' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '2D' })).toHaveAttribute('aria-pressed', 'true')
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

  it('replays the run on the flat plan, and goes back to live', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d' } })
    m.send('run:k1', runDetail())
    const lamp = () => within(block('token-model')!).getByRole('img')
    expect(lamp()).toHaveAccessibleName('merged')
    // the replay waits for forge-ui's run model, then spans what the run did (jsdom cannot place the
    // slider's thumb, so Base UI keeps it hidden here)
    const slider = await screen.findByLabelText('Replay time', {}, { timeout: 5000 })
    expect(screen.getByRole('button', { name: 'Live' })).toBeDisabled()
    expect(document.querySelector('[data-slot=replay-at]')).toBeNull() // no moment while live
    slider.focus()
    await userEvent.keyboard('{Home}')
    // at the start the first attempt was at work: no task had merged
    expect(lamp()).toHaveAccessibleName('running')
    expect(document.querySelector('[data-slot=replay-at]')).toHaveTextContent(/^\+0s · /)
    await userEvent.click(screen.getByRole('button', { name: 'Live' }))
    expect(lamp()).toHaveAccessibleName('merged')
    expect(screen.getByRole('button', { name: 'Live' })).toBeDisabled()
  })

  it('draws a line from each task to what waits on it, and marks the critical path when asked', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d' } })
    const detail = runDetail()
    // tests started once token-model had merged
    detail.tasks[1].executions = [execution({ id: 'tests-dwarf-2', attempt: 2, started: T0 + 600, ended: null, state: 'running', duration_s: null })]
    m.send('run:k1', detail)
    const lines = () => screen.getByRole('list', { name: 'The plan, wave by wave' }).querySelectorAll('path').length
    expect(lines()).toBe(1)
    await waitFor(() => expect(screen.getByLabelText('Replay time')).toBeInTheDocument(), { timeout: 5000 }) // forge-ui's run model is here
    await userEvent.click(screen.getByRole('button', { name: 'Critical path' }))
    expect(lines()).toBe(2)
    expect((m.saved.get('runmap.overlay') as { critical: boolean }).critical).toBe(true)
  })

  it('draws the execution as a lane for each task, and replays it', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d', 'runmap.mode': 'exec' } })
    const detail = runDetail()
    detail.tasks[1].executions = [
      execution({ id: 'tests-dwarf-1', attempt: 1, started: T0 + 440, ended: T0 + 470, duration_s: 30 }),
      execution({ id: 'tests-qa-1', role: 'qa', attempt: 1, verdict: 'FAIL', started: T0 + 470, ended: T0 + 480, duration_s: 10 }),
      execution({ id: 'tests-dwarf-2', attempt: 2, state: 'running', started: T0 + 480, ended: null, duration_s: null }),
    ]
    m.send('run:k1', detail)
    const lanes = await screen.findByRole('list', { name: 'The run on the clock' })
    const bars = (task: string) => [...lanes.querySelectorAll(`[data-lane="${task}"] [data-bar]`)].map((bar) => (bar as HTMLElement).dataset.bar)
    expect(bars('token-model')).toEqual(['work'])
    expect(bars('tests')).toEqual(['work', 'failed', 'now'])
    expect(within(screen.getByRole('list', { name: 'What the bars say' })).getAllByRole('listitem').map((item) => item.textContent)).toContain('asks for changes, or failed')
    await userEvent.click(within(lanes).getByRole('button', { name: /^running\s*tests: try 1, work by sonnet:high, 30s; try 1, review by sonnet:high, asks for changes, 10s/ }))
    expect(m.store.selection.get().task).toBe('tests')
    // back at the start only the first task's dwarf was at work
    const slider = await screen.findByLabelText('Replay time', {}, { timeout: 5000 })
    slider.focus()
    await userEvent.keyboard('{Home}')
    expect(bars('token-model')).toEqual(['now'])
    expect(bars('tests')).toEqual([])
  })

  it('folds the night in which nothing ran, and says how long it was', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d', 'runmap.mode': 'exec' } })
    const DAWN = T0 + 1000 + 9 * 3600
    const step = (id: string, started: number, seconds: number) => execution({ id, started, ended: started + seconds, duration_s: seconds })
    const before = task({ id: 'before', deps: [], merged_at: T0 + 1000, executions: [step('d1', T0, 1000)] })
    const after = task({ id: 'after', deps: ['before'], merged_at: DAWN + 500, executions: [step('d2', DAWN, 500)] })
    m.send('run:k1', runDetail({ tasks: [before, after] }))
    const lanes = await screen.findByRole('list', { name: 'The run on the clock' })
    const lane = (id: string) => lanes.querySelector<HTMLElement>(`[data-lane="${id}"]`)!
    const left = (id: string) => parseFloat(lane(id).querySelector<HTMLElement>('[data-bar]')!.style.left)
    expect(left('before')).toBe(0)
    expect(left('after')).toBeCloseTo((1060 / 1560) * 100, 3) // the night is 4% of the 1500 seconds worked
    expect(lane('before').querySelectorAll('[data-idle]')).toHaveLength(1)
    // it did not wait for a slot, and the scale says when work went on
    expect(lane('after').querySelector('.border-dashed')).toBeNull()
    expect(screen.getByText('9h16m')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'What the bars say' })).getByText('nothing ran for 9h00m')).toBeInTheDocument()
  })

  it('replays at a speed that fits the run, and keeps the one picked in the settings', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d' } })
    m.send('run:k1', runDetail())
    await userEvent.click(await screen.findByRole('button', { name: 'Replay speed ×10' }, { timeout: 5000 }))
    expect(m.saved.get('runmap.speed')).toBe(60)
    expect(screen.getByRole('button', { name: 'Replay speed ×60' })).toBeInTheDocument()
  })

  it('has no View menu without the 3D stage', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: PICKED })
    m.send('run:k1', runDetail())
    expect(screen.queryByRole('button', { name: /^View/ })).not.toBeInTheDocument()
  })
})

describe('View menu', () => {
  it("sets the stage's marks, sizes, colours and layers, and counts what differs from forge-ui's view", async () => {
    const onLayers = vi.fn()
    const onOverlay = vi.fn()
    const { rerender } = render(<ViewMenu layers={DEFAULT_LAYERS} overlay={DEFAULT_OVERLAY} onLayers={onLayers} onOverlay={onOverlay} />)
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Critical path' }))
    expect(onOverlay).toHaveBeenLastCalledWith({ ...DEFAULT_OVERLAY, critical: true })
    await userEvent.click(within(screen.getByRole('group', { name: 'Height' })).getByRole('menuitemradio', { name: 'Tokens' }))
    expect(onOverlay).toHaveBeenLastCalledWith({ ...DEFAULT_OVERLAY, height: 'tokens' })
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Findings' }))
    expect(onLayers).toHaveBeenLastCalledWith({ ...DEFAULT_LAYERS, beacons: false })
    rerender(
      <ViewMenu layers={{ ...DEFAULT_LAYERS, beacons: false }} overlay={{ ...DEFAULT_OVERLAY, critical: true }} onLayers={onLayers} onOverlay={onOverlay} />,
    )
    expect(screen.getByRole('button', { name: 'View: 2 changed' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: "Back to forge-ui's view" }))
    expect(onLayers).toHaveBeenLastCalledWith(DEFAULT_LAYERS)
    expect(onOverlay).toHaveBeenLastCalledWith(DEFAULT_OVERLAY)
  })
})
