// The run cloud (E4, #320) with a stand-in for forge-ui's cloud: it shows the runs Every run's filters
// keep, the layout and the shape chosen here or with the cloud's own keys, picks a run and shows its card,
// opens it in the Run layout, and keeps the runs the user moved in the settings. Without WebGL it points
// to Every run.
import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filterKey, NO_FILTER } from '@/lib/runfilter'
import type { CloudViewProps } from '@/stage/CloudView'
import { webglMissing, type Cloud } from '@/stage/load'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import RunCloudPanel from './run-cloud'

vi.mock('@/stage/load', async (original) => ({ ...(await original<typeof import('@/stage/load')>()), webglMissing: vi.fn() }))

// The stand-in keeps the props the panel gave the cloud last, and hands the panel a cloud to call.
let given: CloudViewProps | null = null
vi.mock('@/stage/CloudView', () => ({
  POSITIONS: 'forge-ui-cloud-layout-v1',
  CloudView: (props: CloudViewProps) => {
    given = props
    return <div data-testid="cloud" />
  },
}))

function fakeCloud(over: Partial<Cloud> = {}): Cloud {
  return {
    update: vi.fn(),
    setLayout: vi.fn(),
    setShape: vi.fn(),
    select: vi.fn(),
    focusProject: vi.fn(),
    focusRun: vi.fn(),
    resetView: vi.fn(),
    setInsets: vi.fn(),
    pinnedCount: () => 1,
    isPinned: (key: string) => key === 'k2',
    resetPositions: vi.fn(() => vi.fn()),
    exportPositions: vi.fn(() => ({})),
    importPositions: vi.fn(() => ({ ok: true, count: 1, errors: [] })),
    counts: vi.fn(),
    layout: 'helix',
    shape: 'blocks',
    focus: null,
    ...over,
  } as Cloud
}

beforeEach(() => {
  vi.mocked(webglMissing).mockReturnValue(null)
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWebSocket.all = []
  given = null
})

const runs = [
  runSummary({ key: 'k1', goal: 'Add auth to the payments API' }),
  runSummary({
    key: 'k2',
    goal: 'Export invoices as CSV',
    repo: '/src/billing',
    repo_root: '/src/billing',
    counts: { MERGED: 2 },
    task_count: 2,
    task_statuses: [
      { id: 'csv', status: 'MERGED', difficulty: 'easy', title: 'CSV writer', accepted: false },
      { id: 'route', status: 'MERGED', difficulty: 'easy', title: 'Export route', accepted: false },
    ],
  }),
  runSummary({ key: 'k3', kind: 'solo', goal: 'Fix the flaky login test' }),
]

async function panel(values: Record<string, unknown> = {}) {
  const h = await renderPanel(<RunCloudPanel />, { values: { [filterKey('home')]: { ...NO_FILTER, kind: 'plan' }, ...values } })
  h.send('runs', { runs })
  return h
}

const props = () => {
  if (!given) throw new Error('the cloud was not drawn')
  return given
}

describe('Run cloud', () => {
  it("shows the runs Every run's filters keep, in the layout and shape picked here", async () => {
    await panel()
    expect(await screen.findByText('2 of 3 runs')).toBeInTheDocument()
    expect(props().runs.map((run) => (run as { key: string }).key)).toEqual(['k1', 'k2'])
    expect(screen.getByRole('button', { name: 'Filters · on' })).toBeInTheDocument()
    expect(props().layout).toBe('helix')
    await userEvent.click(screen.getByRole('button', { name: 'Timeline' }))
    expect(props().layout).toBe('timeline')
    await userEvent.click(screen.getByRole('button', { name: 'Orbs' }))
    expect(props().shape).toBe('orbs')
    // The cloud's own keys (L, B) change the same choices.
    act(() => props().onLayout('galaxy'))
    expect(screen.getByRole('button', { name: 'Galaxy' })).toHaveAttribute('aria-pressed', 'true')
    act(() => props().onShape('blocks'))
    expect(screen.getByRole('button', { name: 'Blocks' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('picks a run, shows its card, and opens it in the Run layout', async () => {
    const h = await panel()
    await screen.findByText('2 of 3 runs')
    const cloud = fakeCloud()
    act(() => props().onReady(cloud))
    act(() => props().onSelect('k2'))
    expect(h.store.selection.get().run).toBe('k2')
    expect(props().sel).toBe('k2')
    const card = screen.getByRole('complementary', { name: 'Picked run' })
    expect(within(card).getByRole('heading', { name: 'Export invoices as CSV' })).toBeInTheDocument()
    expect(within(card).getByText('2 of 2 done')).toBeInTheDocument()
    expect(props().inset).toMatchObject([{ r: 324, b: 0 }])
    await userEvent.click(within(card).getByRole('button', { name: 'Go to it' }))
    expect(cloud.focusRun).toHaveBeenCalledWith('k2')
    // Put back the run the user moved, with an undo.
    await userEvent.click(within(card).getByRole('button', { name: 'Put it back' }))
    expect(cloud.resetPositions).toHaveBeenCalledWith('run', 'k2')
    expect(screen.getByRole('status')).toHaveTextContent('The run went back to its place.')
    const openRun = vi.spyOn(h.store, 'openRun')
    await userEvent.click(within(card).getByRole('button', { name: 'Open' }))
    expect(openRun).toHaveBeenCalledWith('k2')
    // A double click on a run (the cloud's open) does the same; an empty click closes the card.
    act(() => props().onOpen('k1'))
    expect(openRun).toHaveBeenLastCalledWith('k1')
    act(() => props().onSelect(null))
    expect(screen.queryByRole('complementary', { name: 'Picked run' })).toBeNull()
  })

  it('leaves the card to the Selected run panel when the page has it beside the cloud', async () => {
    const h = await panel()
    await screen.findByText('2 of 3 runs')
    const shows = vi.spyOn(h.store, 'shows').mockImplementation((id) => id === 'selected-run')
    act(() => props().onSelect('k2'))
    expect(props().sel).toBe('k2')
    expect(screen.queryByRole('complementary', { name: 'Picked run' })).toBeNull()
    expect(props().inset).toBeNull()
    shows.mockRestore()
  })

  it('keeps the runs the user moved in the settings, and puts them back from the View menu', async () => {
    const h = await panel({ 'cloud.positions': { layouts: { helix: { k1: [1, 2, 3, 100] } } } })
    await screen.findByText('2 of 3 runs')
    expect(props().positions).toEqual({ layouts: { helix: { k1: [1, 2, 3, 100] } } })
    const cloud = fakeCloud()
    act(() => props().onReady(cloud))
    // The cloud wrote a move to the browser's storage: it goes to the settings.
    localStorage.setItem('forge-ui-cloud-layout-v1', JSON.stringify({ layouts: { helix: { k1: [1, 2, 3, 100], k2: [4, 5, 6, 200] } } }))
    act(() => props().onMoved())
    expect(h.saved.get('cloud.positions')).toEqual({ layouts: { helix: { k2: [4, 5, 6, 200], k1: [1, 2, 3, 100] } } })
    await userEvent.click(screen.getByRole('button', { name: 'View: 2 moved' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Show every run again/ }))
    expect(cloud.resetView).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByRole('button', { name: 'View: 2 moved' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Put the moved runs back' }))
    expect(cloud.resetPositions).toHaveBeenCalledWith('layout')
    expect(screen.getByRole('status')).toHaveTextContent('The runs you moved went back to their places in Helix.')
  })

  it('points to Every run when the browser has no WebGL', async () => {
    vi.mocked(webglMissing).mockReturnValue('WebGL is not available in this browser.')
    const h = await panel()
    expect(await screen.findByText('WebGL is not available in this browser. Every run shows the same runs flat, by repository.')).toBeInTheDocument()
    expect(screen.queryByTestId('cloud')).toBeNull()
    const openPanel = vi.spyOn(h.store, 'openPanel')
    await userEvent.click(screen.getByRole('button', { name: 'Open Every run' }))
    expect(openPanel).toHaveBeenCalledWith('every-run')
  })
})
