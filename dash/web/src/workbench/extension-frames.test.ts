// The frames of an extension in two of the app's pages: what one says the other hears, and a background page that runs
// in one answers what the other asks.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BridgeHost } from '@/lib/bridge-host'
import type { Socket } from '@/lib/socket'

type Frames = typeof import('./extension-frames')
type Handler = (data: unknown) => void

// Two pages are two copies of the modules, each with a socket that hands what it says to the other's.
const pages: { frames: Frames; quiet: () => void }[] = []
let lines: { topic: string; handler: Handler; page: number }[] = []

async function open(page: number): Promise<Frames> {
  vi.resetModules()
  const windows = await import('@/lib/windows')
  const frames = await import('./extension-frames')
  const socket = {
    subscribe(topic: string, handler: Handler) {
      const line = { topic, handler, page }
      lines.push(line)
      return () => (lines = lines.filter((one) => one !== line))
    },
    say(topic: string, data: unknown) {
      const carried: unknown = JSON.parse(JSON.stringify(data))
      queueMicrotask(() => lines.filter((one) => one.page !== page && one.topic === topic).forEach((one) => one.handler(carried)))
      return true
    },
  }
  const quiet = windows.talkOver(socket as unknown as Socket)
  pages.push({ frames, quiet })
  return frames
}

const host = (over: Partial<BridgeHost> = {}) => ({ emit: vi.fn(), ask: vi.fn(), ...over }) as unknown as BridgeHost & { emit: ReturnType<typeof vi.fn>; ask: ReturnType<typeof vi.fn> }

beforeEach(() => {
  lines = []
})
afterEach(() => {
  for (const { quiet } of pages.splice(0)) quiet()
  vi.useRealTimers()
})

it('tell each other what an extension says, whichever page they are in', async () => {
  const [one, two] = [await open(1), await open(2)]
  const [here, beside, there, other] = [host(), host(), host(), host()]
  one.joined({ key: 'a', panel: 'main', host: here })
  one.joined({ key: 'a', panel: 'detail', host: beside })
  const leave = two.joined({ key: 'a', panel: 'main', host: there })
  two.joined({ key: 'b', panel: 'main', host: other })
  one.tellFrames('a', 'bus.message', { topic: 'done' }, here)
  expect(beside.emit).toHaveBeenCalledWith('bus.message', { topic: 'done' })
  await vi.waitFor(() => expect(there.emit).toHaveBeenCalledWith('bus.message', { topic: 'done' }))
  expect(here.emit).not.toHaveBeenCalled()
  expect(other.emit).not.toHaveBeenCalled()
  const app = vi.fn()
  two.appHears(app)
  one.tellApp('a', 'pieces.changed', { piece: 'x' })
  await vi.waitFor(() => expect(app).toHaveBeenCalledWith('a', 'pieces.changed', { piece: 'x' }))
  leave()
  one.tellFrames('a', 'store.changed', {})
  await Promise.resolve()
  expect(there.emit).toHaveBeenCalledTimes(1)
})

it('ask the background page, in the page that runs it', async () => {
  const [one, two] = [await open(1), await open(2)]
  const { BridgeError } = await import('@/lib/bridge-host') // the second page's
  const background = host()
  background.ask.mockResolvedValueOnce({ states: [null] }).mockRejectedValueOnce(new BridgeError('permission', 'not that'))
  two.joined({ key: 'a', panel: two.BACKGROUND, host: background })
  await expect(one.askBackground('a', 'piece.state', { piece: 'x' }, { project: '/p' })).resolves.toEqual({ states: [null] })
  expect(background.ask).toHaveBeenCalledWith('piece.state', { piece: 'x' }, { timeout: 30_000, scope: { project: '/p' } })
  await expect(one.askBackground('a', 'piece.state', {}, { project: '/p' })).rejects.toMatchObject({ kind: 'permission', message: 'not that' })
})

it('say at once that the background page did not start, in whichever page it was to run', async () => {
  const [one, two] = [await open(1), await open(2)]
  vi.useFakeTimers()
  const [waits, asked] = [two.frameOf('a', two.BACKGROUND, 10_000), two.askBackground('a', 'piece.state', {}, { project: '/p' })]
  const refused = expect(asked).rejects.toMatchObject({ kind: 'unavailable', message: 'its background page did not start: bg.js:3: a mistake' })
  two.didNotStart('a', two.BACKGROUND, 'bg.js:3: a mistake')
  await expect(waits).resolves.toBeNull()
  await refused
  await expect(two.frameOf('a', two.BACKGROUND, 10_000)).resolves.toBeNull()
  await expect(one.askBackground('a', 'piece.state', {}, { project: '/p' })).rejects.toMatchObject({ message: 'its background page did not start: bg.js:3: a mistake' })
  // Once it is loaded again, who asks waits for it as for any other.
  const background = host()
  background.ask.mockResolvedValue({ states: [] })
  two.didNotStart('a', two.BACKGROUND, null)
  const again = two.askBackground('a', 'piece.state', {}, { project: '/p' })
  two.joined({ key: 'a', panel: two.BACKGROUND, host: background })
  await expect(again).resolves.toEqual({ states: [] })
})

it('say so when no page runs it', async () => {
  const one = await open(1)
  vi.useFakeTimers()
  const asked = one.askBackground('a', 'piece.state', {}, { project: '/p', timeout: 500 })
  const refused = expect(asked).rejects.toMatchObject({ kind: 'unavailable' })
  await vi.advanceTimersByTimeAsync(10_001)
  await refused
})
