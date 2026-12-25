// A panel whose code did not come says so, and shows once the app is back.
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LiveProvider } from '@/lib/live'
import { FakeWebSocket, fakeSocket } from '@/test/fakes'
import { panelBody } from './panel-body'
import { PANEL_BY_ID } from './panels'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const LOST = new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1:8765/assets/run-map-1.js')

async function show(load: () => Promise<{ default: () => React.JSX.Element }>) {
  const Body = panelBody(load)
  const socket = fakeSocket()
  render(
    <LiveProvider socket={socket}>
      <Body def={PANEL_BY_ID['run-map']} waits={<p>loading</p>} />
    </LiveProvider>,
  )
  await wait(0)
  return Body
}
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const Map = () => <p>The map</p>

it('a panel shows as soon as its code is there, and at once the next time', async () => {
  const load = vi.fn(() => Promise.resolve({ default: Map }))
  const Body = await show(load)
  expect(screen.getByText('The map')).toBeInTheDocument()
  render(<Body def={PANEL_BY_ID['run-map']} waits={<p>loading</p>} />)
  expect(screen.queryByText('loading')).toBeNull()
  expect(screen.getAllByText('The map')).toHaveLength(2)
  expect(load).toHaveBeenCalledTimes(1)
})

it('a panel shows although its code got lost at first', async () => {
  const load = vi.fn<() => Promise<{ default: typeof Map }>>().mockRejectedValueOnce(LOST).mockResolvedValue({ default: Map })
  await show(load)
  expect(screen.getByText('loading')).toBeInTheDocument()
  await wait(1000)
  expect(screen.getByText('The map')).toBeInTheDocument()
})

it('one whose code does not come asks for the page to be loaded again, and shows when the app is back', async () => {
  let here = false
  await show(() => (here ? Promise.resolve({ default: Map }) : Promise.reject(LOST)))
  await wait(10_000)
  expect(screen.getByText('Run map did not load')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Load the page again' })).toBeInTheDocument()
  here = true
  act(() => FakeWebSocket.last().open())
  await wait(0)
  expect(screen.getByText('The map')).toBeInTheDocument()
})
