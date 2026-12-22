import { afterEach, expect, it, vi } from 'vitest'
import { FakeWebSocket, fakeSocket } from '@/test/fakes'
import { MOST_SAID } from './socket'
import { hearWindows, talkOver, tellWindows } from './windows'

afterEach(() => vi.unstubAllGlobals())

const page = () => {
  const socket = fakeSocket()
  const quiet = talkOver(socket)
  socket.start()
  const ws = FakeWebSocket.last()
  ws.open()
  return { socket, ws, quiet: () => (quiet(), socket.stop()) }
}

it('says something to the app’s other pages, and hears what they say', () => {
  const heard = vi.fn()
  const stop = hearWindows('frames', heard) // before there is a socket: a panel mounts before the page's effects run
  const { ws, quiet } = page()
  expect(ws.sent).toEqual([{ type: 'subscribe', topics: ['windows/frames'] }])
  expect(tellWindows('frames', { n: 1 })).toBe(true)
  expect(ws.sent.at(-1)).toEqual({ type: 'say', topic: 'windows/frames', data: { n: 1 } })
  ws.deliver({ type: 'said', topic: 'windows/frames', data: { n: 2 } })
  expect(heard.mock.calls).toEqual([[{ n: 2 }]])
  stop()
  ws.deliver({ type: 'said', topic: 'windows/frames', data: { n: 3 } })
  expect(heard).toHaveBeenCalledTimes(1)
  quiet()
  expect(tellWindows('frames', {})).toBe(false)
})

it('gives one that comes later nothing of what was said before', () => {
  const { ws, quiet } = page()
  const first = hearWindows('frames', () => {})
  ws.deliver({ type: 'said', topic: 'windows/frames', data: 1 })
  const late = vi.fn()
  const second = hearWindows('frames', late)
  expect(late).not.toHaveBeenCalled()
  first()
  second()
  quiet()
})

it('calls a handler once, however often it was asked to listen, until all of them left', () => {
  const { ws, quiet } = page()
  const heard = vi.fn()
  const [one, two] = [hearWindows('activity', heard), hearWindows('activity', heard)]
  const say = () => ws.deliver({ type: 'said', topic: 'windows/activity', data: null })
  say()
  expect(heard).toHaveBeenCalledTimes(1)
  one()
  one() // a second time says nothing
  say()
  expect(heard).toHaveBeenCalledTimes(2)
  two()
  say()
  expect(heard).toHaveBeenCalledTimes(2)
  quiet()
})

it('does not send what the app would not read', () => {
  const { ws, quiet } = page()
  const before = ws.sent.length
  expect(tellWindows('frames', 'x'.repeat(MOST_SAID + 1000))).toBe(false)
  expect(ws.sent).toHaveLength(before)
  ws.readyState = 3
  expect(tellWindows('frames', 1)).toBe(false)
  quiet()
})
