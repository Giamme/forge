import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appSocketURL, Socket } from './socket'

// A WebSocket the test drives: it opens, delivers and closes when told to.
class FakeSocket {
  static all: FakeSocket[] = []
  readyState = 0
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.readyState = 3
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  deliver(message: unknown) {
    this.onmessage?.({ data: JSON.stringify(message) })
  }
  drop() {
    this.readyState = 3
    this.onclose?.()
  }
}

const last = () => FakeSocket.all[FakeSocket.all.length - 1]

function start(linger = 1000) {
  const socket = new Socket('ws://app/app/ws', (url) => new FakeSocket(url) as unknown as WebSocket, [10, 20], linger)
  socket.start()
  return socket
}

beforeEach(() => {
  FakeSocket.all = []
  vi.stubGlobal('WebSocket', { OPEN: 1 })
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Socket', () => {
  it('subscribes once open and hands each event to its handlers', () => {
    const socket = start()
    const seen: unknown[] = []
    socket.subscribe('status', (data) => seen.push(data))
    expect(socket.state).toBe('connecting')
    last().open()
    expect(socket.state).toBe('open')
    expect(last().sent).toEqual([{ type: 'subscribe', topics: ['status'] }])
    last().deliver({ type: 'hello', data: { app: 'forge-dash' } })
    last().deliver({ type: 'event', topic: 'status', data: { n: 1 } })
    last().deliver({ type: 'event', topic: 'other', data: { n: 2 } })
    expect(socket.hello).toEqual({ app: 'forge-dash' })
    expect(seen).toEqual([{ n: 1 }])
    expect(socket.lastEvent('status')).toEqual({ n: 1 })
  })

  it('keeps which app the page came from, beside the one that answers now', () => {
    const socket = start()
    last().open()
    last().deliver({ type: 'hello', data: { build: 'one' } })
    last().drop()
    vi.advanceTimersByTime(10)
    last().open()
    last().deliver({ type: 'hello', data: { build: 'two' } })
    expect(socket.came).toEqual({ build: 'one' })
    expect(socket.hello).toEqual({ build: 'two' })
  })

  it('gives a new handler the last event at once', () => {
    const socket = start()
    socket.subscribe('status', () => {})
    last().open()
    last().deliver({ type: 'event', topic: 'status', data: 'up' })
    const handler = vi.fn()
    socket.subscribe('status', handler)
    expect(handler).toHaveBeenCalledWith('up')
    expect(last().sent).toHaveLength(1) // the topic was subscribed already
  })

  it('reconnects after a drop, waiting longer each time, and subscribes again', () => {
    const socket = start()
    socket.subscribe('status', () => {})
    socket.subscribe('prefs', () => {})
    last().open()
    last().drop()
    expect(socket.state).toBe('closed')
    expect(FakeSocket.all).toHaveLength(1)
    vi.advanceTimersByTime(10)
    expect(FakeSocket.all).toHaveLength(2)
    last().drop() // never opened
    vi.advanceTimersByTime(19)
    expect(FakeSocket.all).toHaveLength(2)
    vi.advanceTimersByTime(1)
    expect(FakeSocket.all).toHaveLength(3)
    last().open()
    expect(socket.state).toBe('open')
    expect(last().sent).toEqual([{ type: 'subscribe', topics: ['status', 'prefs'] }])
    last().drop()
    vi.advanceTimersByTime(10) // the waits start again after a connection that opened
    expect(FakeSocket.all).toHaveLength(4)
  })

  it('ignores a connection it has replaced', () => {
    const socket = start()
    const handler = vi.fn()
    socket.subscribe('status', handler)
    const first = last()
    first.open()
    first.drop()
    vi.advanceTimersByTime(10)
    first.deliver({ type: 'event', topic: 'status', data: 'stale' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('keeps a topic for a moment after its last handler goes', () => {
    const socket = start(1000)
    const stop = socket.subscribe('status', () => {})
    last().open()
    last().deliver({ type: 'event', topic: 'status', data: 1 })
    stop()
    const again = vi.fn()
    socket.subscribe('status', again) // a re-render subscribing again
    expect(again).toHaveBeenCalledWith(1)
    vi.advanceTimersByTime(2000)
    expect(last().sent).toEqual([{ type: 'subscribe', topics: ['status'] }])
  })

  it('unsubscribes a topic nobody reads once the moment has passed', () => {
    const socket = start(1000)
    const stop = socket.subscribe('status', () => {})
    last().open()
    last().deliver({ type: 'event', topic: 'status', data: 1 })
    stop()
    stop() // twice is harmless
    vi.advanceTimersByTime(999)
    expect(last().sent).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(last().sent).toEqual([
      { type: 'subscribe', topics: ['status'] },
      { type: 'unsubscribe', topics: ['status'] },
    ])
    expect(socket.lastEvent('status')).toBeUndefined()
  })

  it('stops for good', () => {
    const socket = start()
    const changes = vi.fn()
    socket.onChange(changes)
    last().open()
    socket.stop()
    expect(socket.state).toBe('closed')
    vi.advanceTimersByTime(10_000)
    expect(FakeSocket.all).toHaveLength(1)
    expect(changes).toHaveBeenCalled()
  })
})

describe('Socket, for stream topics and a hidden tab', () => {
  it('asks for a topic again, so its reader starts from the snapshot', () => {
    const socket = start()
    socket.subscribe('run:k1', () => {})
    last().open()
    last().deliver({ type: 'event', topic: 'run:k1', data: { seq: 1 } })
    socket.resubscribe('run:k1')
    socket.resubscribe('run:other') // not subscribed: nothing to ask
    expect(socket.lastEvent('run:k1')).toBeUndefined()
    expect(last().sent).toEqual([
      { type: 'subscribe', topics: ['run:k1'] },
      { type: 'unsubscribe', topics: ['run:k1'] },
      { type: 'subscribe', topics: ['run:k1'] },
    ])
  })

  it('says when the tab is hidden or shown, again on a new connection', () => {
    const socket = start()
    last().open()
    socket.setHidden(true)
    socket.setHidden(true)
    expect(last().sent).toEqual([{ type: 'visibility', hidden: true }])
    last().drop()
    vi.advanceTimersByTime(10)
    last().open()
    expect(last().sent).toEqual([{ type: 'visibility', hidden: true }])
    socket.setHidden(false)
    expect(last().sent).toEqual([{ type: 'visibility', hidden: true }, { type: 'visibility', hidden: false }])
  })
})

describe('appSocketURL', () => {
  it('follows the page: ws for http, wss for https', () => {
    expect(appSocketURL({ protocol: 'http:', host: '127.0.0.1:8766' } as Location)).toMatch(/^ws:\/\/127\.0\.0\.1:8766\/app\/ws\?/)
    expect(appSocketURL({ protocol: 'https:', host: 'example.test' } as Location)).toMatch(/^wss:\/\/example\.test\/app\/ws\?/)
  })

  it('names the page by a mark that it keeps', () => {
    const [first, second] = [appSocketURL(), appSocketURL()].map((url) => new URL(url).searchParams.get('page'))
    expect(first).toMatch(/^[\da-f-]{36}$/)
    expect(second).toBe(first)
  })
})
