// The Run map (E3): without WebGL, as in jsdom, the panel says so and draws the plan flat, wave by wave;
// a block picks its task and shows the task picked elsewhere; 2D chosen on purpose needs no note. The
// replay plays the run again on the flat plan; View sets what the stage draws.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runDetail } from '@/test/runs'
import { DEFAULT_LAYERS, DEFAULT_OVERLAY } from '@/lib/runmap'
import RunMapPanel, { ViewMenu } from './run-map'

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

  it('keeps the replay speed in the settings', async () => {
    const m = await renderPanel(<RunMapPanel />, { values: { ...PICKED, 'runmap.drawing': '2d' } })
    m.send('run:k1', runDetail())
    await userEvent.click(await screen.findByRole('button', { name: 'Replay speed ×60' }, { timeout: 5000 }))
    expect(m.saved.get('runmap.speed')).toBe(600)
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
    await userEvent.click(within(screen.getByRole('group', { name: 'Height' })).getByRole('menuitemradio', { name: 'tokens' }))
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
