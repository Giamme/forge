import { afterEach, describe, expect, it, vi } from 'vitest'
import { WAITS } from './again'
import { brokerCall } from './extension-broker'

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

// act is a call that takes long, and nameOf which one a websocket made.
const act = (name: string, signal?: AbortSignal) => brokerCall('user:ci', '/p', 'act', { name }, { signal })
const nameOf = (socket: AppSocket) => socket.sent.map((call) => (JSON.parse(call) as { params: { name: string } }).params.name).join()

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

describe('many calls at once', () => {
  // Answers that take their time: each request holds one of the browser's six connections meanwhile.
  function slow() {
    const answers: ((answer: Response) => void)[] = []
    const fetch = stub(vi.fn(() => new Promise<Response>((done) => answers.push(done))) as unknown as ReturnType<typeof answered>)
    const asked = () => fetch.mock.calls.map(([, init]) => (JSON.parse(String(init?.body)) as { method: string }).method)
    return { asked, answer: () => answers.shift()?.(new Response('{"result": 1}')) }
  }
  const reply = (socket: AppSocket) => {
    socket.onopen?.()
    socket.onmessage?.({ data: '{"status": 200, "body": {"result": 2}}' })
  }

  it('leave the browser’s connections to the app’s page: past two, what only asks has a websocket', async () => {
    const { asked, answer } = slow()
    const calls = ['project.get', 'files.list', 'files.list', 'runs.get', 'store.get'].map((method) => brokerCall('user:ci', '/p', method, {}))
    expect(asked()).toEqual(['project.get', 'files.list'])
    expect(AppSocket.all).toHaveLength(3)
    AppSocket.all.forEach(reply)
    answer()
    answer()
    expect(await Promise.all(calls)).toEqual([1, 1, 2, 2, 2].map((result) => ({ result })))

    const next = brokerCall('user:ci', '/p', 'store.get', {})
    expect(asked()).toHaveLength(3) // there is room again
    answer()
    await next
  })

  it('that change something stay in line, whatever else is asked', async () => {
    const { asked, answer } = slow()
    const calls = ['store.set', 'files.write', 'store.set', 'bus.send', 'files.watch'].map((method) => brokerCall('user:ci', '/p', method, {}))
    expect(asked()).toEqual(['store.set', 'files.write', 'store.set', 'bus.send', 'files.watch'])
    expect(AppSocket.all).toEqual([])
    calls.forEach(answer)
    await Promise.all(calls)
  })

  it('are made again when their websocket breaks off, since they only ask', async () => {
    vi.useFakeTimers()
    try {
      const { answer } = slow()
      const [first, second, third] = ['store.get', 'store.get', 'store.get'].map((method) => brokerCall('user:ci', '/p', method, {}))
      AppSocket.all[0].onopen?.()
      AppSocket.all[0].onclose?.()
      await vi.advanceTimersByTimeAsync(WAITS[0])
      reply(AppSocket.all[1])
      expect(await third).toEqual({ result: 2 })
      answer()
      answer()
      await Promise.all([first, second])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a call that gets lost on its way', () => {
  const lost = () => vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockImplementation(answered({ result: 1 }) as typeof fetch)
  const make = async (method: string) => {
    vi.useFakeTimers()
    try {
      const done = brokerCall('user:ci', '/p', method, {}).catch((error: unknown) => error)
      await vi.advanceTimersByTimeAsync(WAITS[0])
      return await done
    } finally {
      vi.useRealTimers()
    }
  }

  it.each(['store.get', 'store.set', 'files.read', 'runs.events', 'secrets.status', 'bus.send'])('is made again when that does no harm: %s', async (method) => {
    const fetch = stub(lost() as unknown as ReturnType<typeof answered>)
    expect(await make(method)).toEqual({ result: 1 })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each(['files.write', 'files.move', 'ui.notify'])('is not when it may have done its work: %s', async (method) => {
    const fetch = stub(lost() as unknown as ReturnType<typeof answered>)
    expect(await make(method)).toMatchObject({ kind: 'unavailable', message: 'the app did not answer' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('a long call', () => {
  function begin(signal?: AbortSignal) {
    stub()
    const done = act('runs', signal)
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
    expect(AppSocket.all).toHaveLength(1)
  })

  // Chrome lets each of many new websockets of a page wait for seconds.
  it('is not opened while four others are', async () => {
    stub()
    const answer = '{"status": 200, "body": {"result": 1}}'
    const ended = new AbortController()
    const calls = Array.from({ length: 9 }, (_, i) => act(`call ${i}`, i === 5 ? ended.signal : undefined))
    const all = AppSocket.all
    expect(all).toHaveLength(4)
    all[0].onopen?.()
    expect(all).toHaveLength(5)
    all[0].onmessage?.({ data: answer }) // its place is taken already
    expect(all).toHaveLength(5)

    ended.abort() // while it waits: it is never opened
    await expect(calls[5]).rejects.toMatchObject({ kind: 'cancelled' })
    expect(all).toHaveLength(5)
    for (let i = 1; i < all.length; i++) all[i].onopen?.()
    expect(all).toHaveLength(8)
    expect(all.map(nameOf)).toEqual(['call 0', 'call 1', 'call 2', 'call 3', 'call 4', 'call 6', 'call 7', 'call 8'])
    for (const socket of all) socket.onmessage?.({ data: answer })
    calls.splice(5, 1)
    expect(await Promise.all(calls)).toEqual(Array(8).fill({ result: 1 }))
  })

  it('that is ended or lost before it is open makes room for the next', async () => {
    vi.useFakeTimers()
    try {
      stub()
      const ended = new AbortController()
      const calls = ['a', 'b', 'c', 'd', 'e', 'f'].map((call) => act(call, call === 'a' ? ended.signal : undefined))
      const all = AppSocket.all
      ended.abort()
      await expect(calls[0]).rejects.toMatchObject({ kind: 'cancelled' })
      expect(all).toHaveLength(5)
      all[1].onclose?.()
      expect(all).toHaveLength(6)
      await vi.advanceTimersByTimeAsync(WAITS[0])
      expect(all).toHaveLength(6) // the lost one asks again, and waits for its turn
      all[2].onopen?.()
      all[6].onopen?.()
      expect(nameOf(all[6])).toBe('b')
      for (const socket of all.slice(3, 6)) socket.onopen?.()
      for (const socket of all.slice(2)) socket.onmessage?.({ data: '{"status": 200, "body": {}}' })
      await Promise.all(calls.slice(1))
    } finally {
      vi.useRealTimers()
    }
  })

  it('that never reached the app is made again', async () => {
    vi.useFakeTimers()
    try {
      stub()
      const done = act('runs')
      AppSocket.all[0].onclose?.()
      await vi.advanceTimersByTimeAsync(WAITS[0])
      const [first, second] = AppSocket.all
      expect(first.sent).toEqual([])
      second.onopen?.()
      expect(nameOf(second)).toBe('runs')
      second.onmessage?.({ data: '{"status": 200, "body": {"result": 1}}' })
      expect(await done).toEqual({ result: 1 })
    } finally {
      vi.useRealTimers()
    }
  })
})
