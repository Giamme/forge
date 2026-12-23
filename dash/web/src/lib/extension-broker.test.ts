import { afterEach, describe, expect, it, vi } from 'vitest'
import { brokerCall, longCall } from './extension-broker'

// A websocket of the app's, with the app's part played by the test.
class AppSocket {
  static all: AppSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  readonly sent: string[] = []
  closed = 0
  constructor(readonly url: string) {
    AppSocket.all.push(this)
  }
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.closed++
  }
}

const answered = (body: unknown, status = 200) => vi.fn(async (_path: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))

function stub(answer = answered({ result: { keys: [] } })) {
  AppSocket.all = []
  vi.stubGlobal('WebSocket', AppSocket)
  vi.stubGlobal('fetch', answer)
  return answer
}

afterEach(() => vi.unstubAllGlobals())

describe('a call to the broker', () => {
  it('that is quick, or that the page carries out, is a request', async () => {
    const fetch = stub()
    expect(await brokerCall('user:ci', '/p', 'store.keys', { scope: 'global' })).toEqual({ result: { keys: [] } })
    await brokerCall('user:ci', '/p', 'ui.confirm', { title: 'Sure?' })
    expect(fetch.mock.calls.map(([path, init]) => [path, init?.method, JSON.parse(String(init?.body)).method])).toEqual([
      ['/app/extensions/call', 'POST', 'store.keys'],
      ['/app/extensions/call', 'POST', 'ui.confirm'],
    ])
    expect(AppSocket.all).toEqual([])
  })

  it.each(['act', 'net.fetch', 'runs.control'])('that waits for a program or a host leaves the browser’s few connections alone: %s', async (method) => {
    const fetch = stub()
    const done = brokerCall('user:ci', '/p', method, { name: 'runs' }, { confirmed: true })
    const [socket] = AppSocket.all
    expect(socket.url).toMatch(/^ws:\/\/.+\/app\/extensions\/call$/)
    expect(socket.sent).toEqual([])
    socket.onopen?.()
    expect(socket.sent.map((call) => JSON.parse(call))).toEqual([{ key: 'user:ci', project: '/p', method, params: { name: 'runs' }, confirmed: true }])
    socket.onmessage?.({ data: '{"status": 200, "body": {"result": {"stdout": "[]", "code": 0}}}' })
    expect(await done).toEqual({ result: { stdout: '[]', code: 0 } })
    expect(socket.closed).toBe(1)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('a long call', () => {
  function begin(signal?: AbortSignal) {
    stub()
    const done = longCall('{}', signal)
    AppSocket.all[0]?.onopen?.()
    return { socket: AppSocket.all[0], done }
  }

  it('that the app refuses says why', async () => {
    const { socket, done } = begin()
    socket.onmessage?.({ data: '{"status": 400, "body": {"error": "bad project", "detail": "/gone is not a folder"}}' })
    await expect(done).rejects.toMatchObject({ kind: 'unavailable', message: '/gone is not a folder' })
  })

  it('ends with its signal, and ends the program with it', async () => {
    const ended = new AbortController()
    const { socket, done } = begin(ended.signal)
    ended.abort()
    await expect(done).rejects.toMatchObject({ kind: 'cancelled' })
    expect(socket.closed).toBe(1)
    const never = begin(ended.signal)
    await expect(never.done).rejects.toMatchObject({ kind: 'cancelled' })
    expect(never.socket).toBeUndefined()
  })

  it('that breaks off, or that a stopped app never took, does not wait for ever', async () => {
    const { socket, done } = begin()
    socket.onclose?.()
    await expect(done).rejects.toMatchObject({ kind: 'unavailable', message: 'the app did not answer: the call broke off' })
  })
})
