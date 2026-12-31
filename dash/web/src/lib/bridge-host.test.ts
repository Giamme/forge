// The app's end of the bridge (#362): JSON-RPC over the frame's port, the limits, the broker asked for
// whatever needs a permission, and the page's refusals reported.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BridgeError, BridgeHost, type BrokerAnswer, type HostOptions, lastWords, type PageMethods } from './bridge-host'

interface Reply {
  id?: number | string
  result?: unknown
  error?: { code: number; message: string; data: { kind: string } }
  method?: string
  params?: unknown
}

const hosts: BridgeHost[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const h of hosts.splice(0)) h.close()
})

function setup(over: Partial<HostOptions> = {}, methods: PageMethods = {}) {
  const channel = new MessageChannel()
  const replies: Reply[] = []
  channel.port2.onmessage = (event) => replies.push(event.data as Reply)
  const broker = vi.fn(async (method: string): Promise<BrokerAnswer> => {
    void method
    return { page: true }
  })
  const report = vi.fn()
  const host = new BridgeHost(channel.port1, {
    key: `user:test-${hosts.length}-${Math.random()}`,
    broker,
    report,
    methods: { 'ui.toast': () => ({ shown: true }), 'state.get': () => ({ state: 1 }), 'runs.list': () => ({ runs: [] }), ...methods },
    activated: () => false,
    ...over,
  })
  hosts.push(host)
  const send = (message: unknown) => channel.port2.postMessage(message)
  const call = (id: number | string, method: string, params: unknown = {}) => send({ jsonrpc: '2.0', id, method, params })
  const answer = async (id: number | string) => {
    await vi.waitFor(() => expect(replies.some((r) => r.id === id)).toBe(true))
    return replies.find((r) => r.id === id)!
  }
  return { host, replies, broker, report, send, call, answer, port: channel.port2 }
}

describe('the bridge host', () => {
  it('answers a workbench method that needs nothing without asking the broker', async () => {
    const t = setup()
    t.call(1, 'ui.toast', { title: 'hi' })
    expect((await t.answer(1)).result).toEqual({ shown: true })
    expect(t.broker).not.toHaveBeenCalled()
  })

  it('asks the broker about a method with a permission, and about any name it does not know', async () => {
    const t = setup({
      broker: vi.fn(async (method: string): Promise<BrokerAnswer> =>
        method === 'runs.list' ? { error: { kind: 'permission', message: 'runs.list needs the permission runs' } } : { result: { found: false } },
      ),
    })
    t.call(1, 'runs.list')
    t.call(2, 'store.get', { key: 'a' })
    t.call(3, 'no.such')
    const refused = await t.answer(1)
    expect(refused.error).toEqual({ code: -32003, message: 'runs.list needs the permission runs', data: { kind: 'permission' } })
    expect((await t.answer(2)).result).toEqual({ found: false })
    expect((await t.answer(3)).result).toEqual({ found: false })
  })

  // Seen in the browser pass: "ForgeError: the extension is not on", an error in a page that goes away just then.
  it('leaves a call unanswered once the extension was turned off, and its page goes', async () => {
    vi.useFakeTimers()
    const t = setup({
      broker: vi.fn(async (method: string): Promise<BrokerAnswer> =>
        method === 'runs.list' ? { error: { kind: 'unavailable', message: 'the extension is not on', off: true } } : { result: { found: false } },
      ),
    })
    t.call(1, 'runs.list')
    t.call(2, 'store.get', { key: 'a' })
    await t.answer(2)
    expect(t.replies.map((reply) => reply.id)).toEqual([2])
    // A page that stays all the same is not kept waiting for ever.
    vi.advanceTimersByTime(30_000)
    expect((await t.answer(1)).error?.data.kind).toBe('timeout')
  })

  it('runs a page method the broker allowed, and says so of one still to come', async () => {
    const t = setup()
    t.call(1, 'runs.list')
    expect((await t.answer(1)).result).toEqual({ runs: [] })
    t.call(2, 'selection.pick', { run: 'r1' })
    expect((await t.answer(2)).error?.data.kind).toBe('unavailable')
  })

  it('keeps 8 calls at once per frame, and reports the ninth', async () => {
    const waiting: (() => void)[] = []
    const t = setup({}, { 'ui.toast': () => new Promise((resolve) => waiting.push(() => resolve({}))) })
    for (let id = 1; id <= 9; id++) t.call(id, 'ui.toast', { title: 'x' })
    const ninth = await t.answer(9)
    expect(ninth.error?.data.kind).toBe('busy')
    expect(t.report).toHaveBeenCalledWith('ui.toast', 'busy', expect.stringContaining('8 calls'))
    for (const done of waiting) done()
    await t.answer(1)
    t.call(10, 'ui.toast', { title: 'x' })
    await vi.waitFor(() => expect(waiting.length).toBe(9))
  })

  it('takes a file’s bytes past the size of a message, and tells the broker nothing of them', async () => {
    const put = vi.fn(() => ({ size: 3 }))
    const t = setup({}, { 'files.put': put })
    t.call(1, 'files.put', { folder: 'design', path: 'a.png', data: new Uint8Array(3 << 20) })
    expect((await t.answer(1)).result).toEqual({ size: 3 })
    expect(t.broker).toHaveBeenCalledWith('files.put', { folder: 'design', path: 'a.png', data: undefined }, expect.anything(), undefined)
    expect((put.mock.calls as unknown as [{ data: Uint8Array }][])[0][0].data.byteLength).toBe(3 << 20)
    // Any other method takes no more than a message, bytes or not.
    t.call(2, 'ui.toast', { title: 'x', data: 'x'.repeat(1 << 20) })
    expect((await t.answer(2)).error?.data.kind).toBe('too_large')
  })

  it('takes a long text that the user saves as a file, and nothing else as long beside it', async () => {
    const save = vi.fn(() => ({}))
    const t = setup({ activated: () => true }, { 'ui.save': save })
    const long = 'x'.repeat(3 << 20)
    t.call(1, 'ui.save', { name: 'map.svg', text: long })
    expect((await t.answer(1)).result).toEqual({})
    expect((save.mock.calls as unknown as [{ text: string }][])[0][0].text).toHaveLength(long.length)
    t.call(2, 'ui.save', { name: long, text: 'x' })
    expect((await t.answer(2)).error?.data.kind).toBe('too_large')
  })

  it('hands over the bytes of a local program’s call and answer, and tells the method the call’s own name', async () => {
    const heard: unknown[] = []
    const t = setup({}, {
      'local.fetch': (params, { id }) => {
        heard.push([id, (params.body as Uint8Array).byteLength])
        return { status: 200, headers: {}, body: new ArrayBuffer(3 << 20) }
      },
      'local.stream': (_params, call) => {
        const bytes = new ArrayBuffer(2 << 20)
        call.emit('local.part', { call: call.id, bytes })
        call.emit('local.part', { call: call.id, text: 'x'.repeat(2 << 20) })
        return { left: bytes.byteLength }
      },
    })
    t.call('a', 'local.fetch', { program: 'ollama', path: '/api/show', body: new Uint8Array(3 << 20) })
    const { result } = await t.answer('a')
    expect(result).toMatchObject({ status: 200, body: { byteLength: 3 << 20 } })
    expect(heard).toEqual([['a', 3 << 20]])
    expect(t.broker).toHaveBeenCalledWith('local.fetch', { program: 'ollama', path: '/api/show', body: undefined }, expect.anything(), undefined)
    t.call(2, 'local.stream', { program: 'ollama', path: '/api/chat' })
    expect((await t.answer(2)).result).toEqual({ left: 0 }) // handed over, not copied
    const told = t.replies.filter((r) => r.method)
    expect(told.map((r) => r.method)).toEqual(['local.part', 'local.part'])
    expect(told[0].params).toMatchObject({ call: 2, bytes: { byteLength: 2 << 20 } })
  })

  it('refuses a message of the page over 1 MB', async () => {
    const t = setup()
    t.call(1, 'ui.toast', { title: 'x'.repeat(1 << 20) })
    expect((await t.answer(1)).error?.data.kind).toBe('too_large')
    expect(t.report).toHaveBeenCalledWith('ui.toast', 'too_large', expect.any(String))
  })

  it('refuses parameters that nest too deep to be kept', async () => {
    const nested = (levels: number) => Array.from({ length: levels }).reduce((inner) => [inner], 'x')
    const set = vi.fn()
    const t = setup({}, { 'state.set': set })
    t.call(1, 'state.set', { state: nested(200) })
    expect((await t.answer(1)).error?.data.kind).toBe('invalid')
    expect(t.report).toHaveBeenCalledWith('state.set', 'invalid', 'the parameters of a state.set call nest over 200 levels deep')
    expect(set).not.toHaveBeenCalled()
    t.call(2, 'state.set', { state: nested(199) })
    expect((await t.answer(2)).error).toBeUndefined()
  })

  it('refuses what is small to send and has no end as JSON, in a call and in an answer', async () => {
    let twice: unknown = 'x'
    for (let i = 0; i < 60; i++) twice = [twice, twice]
    const set = vi.fn()
    const t = setup({}, { 'state.set': set })
    t.call(1, 'state.set', { state: twice })
    expect((await t.answer(1)).error?.data.kind).toBe('too_large')
    expect(set).not.toHaveBeenCalled()
    t.send({ jsonrpc: '2.0', id: 2, method: 'state.set', params: {}, more: twice }) // what nobody asked for is not looked at
    expect((await t.answer(2)).error).toBeUndefined()
    const asked = t.host.ask('piece.state', {})
    await vi.waitFor(() => expect(t.replies.some((r) => r.method === 'piece.state')).toBe(true))
    t.send({ jsonrpc: '2.0', id: t.replies.find((r) => r.method === 'piece.state')!.id, result: { states: twice } })
    await expect(asked).rejects.toMatchObject({ kind: 'invalid' })
  })

  it('hands over whatever the app answers and tells, as large as its source allows', async () => {
    // A log with colours: as JSON it would be six times as long at its escapes.
    const stdout = '\u001b[31mnot ok\u001b[0m\n'.repeat(4 << 16)
    const t = setup({ broker: vi.fn(async (): Promise<BrokerAnswer> => ({ result: { stdout, stderr: '', code: 0 } })) })
    t.call(1, 'act', { name: 'log' })
    const { result, error } = await t.answer(1)
    expect(error).toBeUndefined()
    expect((result as { stdout: string }).stdout.length).toBe(stdout.length)
    t.host.emit('runs.changed', { run: 'k1', detail: { log: stdout } })
    await vi.waitFor(() => expect(t.replies.find((r) => r.method === 'runs.changed')).toBeDefined())
  })

  it('refuses what is not a call', async () => {
    const t = setup()
    t.send({ jsonrpc: '1.0', id: 1, method: 'ui.toast' })
    t.send({ jsonrpc: '2.0', id: 2, method: 'ui.toast', params: [1, 2] })
    expect((await t.answer(1)).error?.data.kind).toBe('invalid')
    expect((await t.answer(2)).error?.data.kind).toBe('invalid')
    // A notification other than cancel, or garbage with no id, gets nothing.
    t.send({ jsonrpc: '2.0', method: 'ui.toast' })
    t.send('hello')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(t.replies).toHaveLength(2)
  })

  it('reports a script error of the page, ten at most, and answers nothing', async () => {
    const t = setup()
    t.send({ jsonrpc: '2.0', method: 'problem', params: { message: 'x is not defined', where: 'main.js:4' } })
    for (let i = 0; i < 12; i++) t.send({ jsonrpc: '2.0', method: 'problem', params: { message: `boom ${i}` } })
    await vi.waitFor(() => expect(t.report).toHaveBeenCalledTimes(10))
    expect(t.report).toHaveBeenNthCalledWith(1, 'script', 'script', 'main.js:4: x is not defined')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(t.report).toHaveBeenCalledTimes(10)
    expect(t.replies).toHaveLength(0)
  })

  it('opens links and copies only after a click in the frame', async () => {
    let active = false
    const t = setup({ activated: () => active }, { 'ui.copy': () => ({}) })
    t.call(1, 'ui.copy', { text: 'x' })
    expect((await t.answer(1)).error?.data.kind).toBe('permission')
    active = true
    t.call(2, 'ui.copy', { text: 'x' })
    expect((await t.answer(2)).result).toEqual({})
    // The page hears of a click in another process's frame a moment after the frame's message.
    active = false
    t.call(3, 'ui.copy', { text: 'x' })
    setTimeout(() => (active = true), 60)
    expect((await t.answer(3)).result).toEqual({})
  })

  it('cancels a call when asked, and ends one that takes too long', async () => {
    const t = setup({ timeout: 50 }, { 'ui.toast': () => new Promise(() => {}) })
    t.call('a', 'ui.toast', { title: 'x' })
    t.send({ jsonrpc: '2.0', method: 'cancel', params: { id: 'a' } })
    expect((await t.answer('a')).error?.data.kind).toBe('cancelled')
    t.call('b', 'ui.toast', { title: 'x' })
    expect((await t.answer('b')).error?.data.kind).toBe('timeout')
  })

  it('asks the frame something, and lets what it calls to answer work in that request’s project', async () => {
    const broker = vi.fn(async (): Promise<BrokerAnswer> => ({ result: { text: 'body {}' } }))
    const t = setup({ broker })
    t.port.onmessage = (event) => {
      const m = event.data as Reply
      t.replies.push(m)
      if (m.method === 'tool.call') {
        t.send({ jsonrpc: '2.0', id: 7, method: 'files.read', params: { folder: 'design', path: 'a.css' }, for: m.id })
      }
      if (m.id === 7 && m.result) {
        const asked = t.replies.find((r) => r.method === 'tool.call')!
        t.send({ jsonrpc: '2.0', id: asked.id, result: { content: [{ type: 'text', text: 'read it' }] } })
      }
    }
    const answer = await t.host.ask('tool.call', { tool: 'read' }, { scope: { project: '/src/other' } })
    expect(answer).toEqual({ content: [{ type: 'text', text: 'read it' }] })
    expect(broker).toHaveBeenCalledWith('files.read', { folder: 'design', path: 'a.css' }, expect.anything(), { project: '/src/other' })
    // Once the request is over, a call for it is refused: its project is not the frame's to work in.
    t.send({ jsonrpc: '2.0', id: 8, method: 'files.read', params: {}, for: t.replies.find((r) => r.method === 'tool.call')!.id })
    expect((await t.answer(8)).error?.data.kind).toBe('cancelled')
    t.send({ jsonrpc: '2.0', id: 9, method: 'files.read', params: {}, for: 'app-99' })
    expect((await t.answer(9)).error?.data.kind).toBe('cancelled')
    expect(broker).toHaveBeenCalledTimes(1)
  })

  it('changes no file of the project for a tool that only reads', async () => {
    const broker = vi.fn(async (): Promise<BrokerAnswer> => ({ result: {} }))
    const t = setup({ broker })
    // calls are what the page calls to answer the tool, each with what came of it.
    const calls: [string, object][] = [
      ['files.write', { folder: '.', path: 'a.md', text: '' }],
      ['files.remove', { folder: 'notes', path: 'a.md' }],
      ['files.read', { folder: '.', path: 'a.md' }],
      ['store.set', { key: 'seen', value: 1 }],
      ['files.write', { folder: '~own', path: 'kept.json', text: '' }],
    ]
    const came = async (reads: boolean) => {
      t.replies.length = 0
      void t.host.ask('tool.call', {}, { scope: { project: '/p', reads } }).catch(() => {})
      await vi.waitFor(() => expect(t.replies.some((r) => r.method === 'tool.call')).toBe(true))
      const asked = t.replies.find((r) => r.method === 'tool.call')!.id
      calls.forEach(([method, params], i) => t.send({ jsonrpc: '2.0', id: `${reads}-${i}`, method, params, for: asked }))
      return Promise.all(calls.map(async (_, i) => (await t.answer(`${reads}-${i}`)).error?.data.kind))
    }
    expect(await came(true)).toEqual(['permission', 'permission', undefined, undefined, undefined])
    expect(t.report.mock.calls.map(([method, kind]) => [method, kind] as unknown)).toEqual([['files.write', 'permission'], ['files.remove', 'permission']])
    expect(broker).toHaveBeenCalledTimes(3)
    expect(await came(false)).toEqual([undefined, undefined, undefined, undefined, undefined])
  })

  it('says whether the person is at the page, and never for what answers an AI', async () => {
    let at = false
    const seen: boolean[] = []
    const t = setup({ here: () => at }, { 'ui.toast': async (_params, call) => ({ here: seen.push(await call.here()) }) })
    t.call(1, 'ui.toast', { title: 'x' })
    await t.answer(1)
    // Their click in another process's page is known a moment after the page's message.
    t.call(2, 'ui.toast', { title: 'x' })
    setTimeout(() => (at = true), 60)
    await t.answer(2)
    void t.host.ask('tool.call', {}, { scope: { project: '/p' } }).catch(() => {})
    await vi.waitFor(() => expect(t.replies.some((r) => r.method === 'tool.call')).toBe(true))
    t.send({ jsonrpc: '2.0', id: 3, method: 'ui.toast', params: { title: 'x' }, for: t.replies.find((r) => r.method === 'tool.call')!.id })
    await t.answer(3)
    expect(seen).toEqual([false, true, false])
  })

  it('has a call that names its project work there, or says why it cannot', async () => {
    const broker = vi.fn(async (): Promise<BrokerAnswer> => ({ result: {} }))
    const scopeOf = vi.fn((project: string) => {
      if (project === 'gone') throw new BridgeError('cancelled', 'the project is not the picked one any more')
      return project === 'left' ? { project: '/src/left' } : undefined
    })
    const t = setup({ broker, scopeOf })
    const what = { folder: 'notes', path: 'a.md', text: 'a' }
    for (const [i, project] of ['left', 'picked', undefined, 7].entries()) t.send({ jsonrpc: '2.0', id: i, method: 'files.write', params: what, project })
    await t.answer(3)
    expect(broker.mock.calls.map((call) => (call as unknown[])[3])).toEqual([{ project: '/src/left' }, undefined, undefined, undefined])
    t.send({ jsonrpc: '2.0', id: 9, method: 'files.write', params: what, project: 'gone' })
    expect((await t.answer(9)).error).toMatchObject({ message: 'the project is not the picked one any more', data: { kind: 'cancelled' } })
    expect([broker.mock.calls.length, scopeOf.mock.calls]).toEqual([4, [['left'], ['picked'], ['gone']]])
  })

  it('has a call only read in a project that is not picked', async () => {
    const broker = vi.fn(async (method: string, params: unknown): Promise<BrokerAnswer> => (method === 'act' && (params as { name: string }).name === 'tag' ? { page: true } : { result: { text: 'read' } }))
    const act = vi.fn(() => ({ code: 0 }))
    const t = setup({ broker, methods: { act }, scopeOf: () => ({ project: '/src/garden', other: true }) })
    const ask = (id: number, method: string, params: unknown) => t.send({ jsonrpc: '2.0', id, method, params, project: 'garden' })
    ask(0, 'files.read', { folder: 'notes', path: 'a.md' })
    ask(1, 'act', { name: 'log' })
    ask(2, 'act', { name: 'tag' })
    ask(3, 'files.write', { folder: 'notes', path: 'a.md', text: 'a' })
    ask(4, 'files.write', { folder: '~own', path: 'a.md', text: 'a' })
    await t.answer(4)
    expect([(await t.answer(0)).result, (await t.answer(1)).result]).toEqual([{ text: 'read' }, { text: 'read' }])
    for (const id of [2, 3]) expect((await t.answer(id)).error).toMatchObject({ message: expect.stringContaining('there an extension only reads') as string, data: { kind: 'permission' } })
    expect(act).not.toHaveBeenCalled()
    expect(broker.mock.calls.map(([method]) => method)).toEqual(['files.read', 'act', 'act', 'files.write'])
  })

  it('gives up on a request the frame does not answer, and says why it failed', async () => {
    const t = setup()
    await expect(t.host.ask('tool.call', {}, { timeout: 30 })).rejects.toMatchObject({ kind: 'timeout' })
    await vi.waitFor(() => expect(t.replies.some((r) => r.method === 'cancel')).toBe(true))
    const failing = t.host.ask('tool.call', {})
    await vi.waitFor(() => expect(t.replies.filter((r) => r.method === 'tool.call')).toHaveLength(2))
    t.send({ jsonrpc: '2.0', id: t.replies.filter((r) => r.method === 'tool.call')[1].id, error: { code: -32000, message: 'there is no frame Login', data: { kind: 'invalid' } } })
    await expect(failing).rejects.toMatchObject({ kind: 'invalid', message: 'there is no frame Login' })
    const left = t.host.ask('tool.call', {})
    t.host.close()
    await expect(left).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('lets a page that is left write what it has begun, and ends the rest', async () => {
    let written: (answer: BrokerAnswer) => void = () => {}
    const broker = vi.fn((method: string): Promise<BrokerAnswer> => {
      if (method === 'net.fetch') return new Promise(() => {})
      return method === 'files.write' ? new Promise((done) => (written = done)) : Promise.resolve({ result: {} })
    })
    const undo = vi.fn()
    const t = setup({ broker }, { 'state.get': (_params, call) => (call.keep('x', undo), {}) })
    t.call('state', 'state.get')
    await t.answer('state')
    t.call('write', 'files.write', { folder: 'notes', path: 'a.md', text: 'tea' })
    t.call('fetch', 'net.fetch', { url: 'https://example.com' })
    await vi.waitFor(() => expect(broker).toHaveBeenCalledTimes(2))

    const told = vi.fn()
    t.host.leave(told)
    expect((await t.answer('fetch')).error?.data.kind).toBe('cancelled')
    expect(undo).toHaveBeenCalledTimes(1)
    expect(t.replies.filter((r) => r.method === 'page.left')).toHaveLength(1)
    written({ result: { version: 'v2' } })
    expect((await t.answer('write')).result).toEqual({ version: 'v2' })
    const late = ['files.read', 'store.set', 'ui.toast', 'files.watch', 'runs.list', 'state.get']
    for (const method of late) t.call(method, method, {})
    const how = await Promise.all(late.map(async (method) => (await t.answer(method)).error?.data.kind))
    expect(how).toEqual([undefined, undefined, undefined, 'cancelled', 'cancelled', 'cancelled'])
    expect(t.report).not.toHaveBeenCalled()

    for (const params of [{ more: true, unsaved: true }, { more: 'yes' }]) t.send({ jsonrpc: '2.0', method: 'left', params })
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(2))
    expect(told.mock.calls).toEqual([[{ more: true, unsaved: true }], [{ more: false, unsaved: false }]])
  })

  it('waits for what the pages write as the app ends, but for none that is stuck', async () => {
    const [writes, done, stuck, leftBefore, gone] = [setup(), setup(), setup(), setup(), setup()]
    const says = (t: typeof done, more: boolean) => t.send({ jsonrpc: '2.0', method: 'left', params: { more, unsaved: false } })
    const before = vi.fn()
    leftBefore.host.leave(before)
    says(leftBefore, true)
    await vi.waitFor(() => expect(before).toHaveBeenCalledTimes(1))
    gone.host.close()

    let over = false
    const all = lastWords().then(() => (over = true))
    for (const t of [writes, done, stuck, leftBefore]) await vi.waitFor(() => expect(t.replies.filter((r) => r.method === 'page.left')).toHaveLength(1))
    expect(gone.replies).toEqual([])
    says(writes, true)
    says(done, false)
    says(leftBefore, false)
    await vi.waitFor(() => expect(before).toHaveBeenCalledTimes(2)) // whoever waited for it still hears it
    says(writes, false)
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(over).toBe(false) // stuck may be busy
    await all
  })

  it('sends events, and undoes what a method kept when it closes', async () => {
    const undo = vi.fn()
    const t = setup({}, {
      'ui.toast': (_params, call) => {
        call.keep('x', undo)
        call.emit('theme.changed', { mode: 'dark' })
        return {}
      },
    })
    t.call(1, 'ui.toast', { title: 'x' })
    await t.answer(1)
    expect(t.replies.find((r) => r.method === 'theme.changed')?.params).toEqual({ mode: 'dark' })
    t.host.close()
    expect(undo).toHaveBeenCalledTimes(1)
    t.host.emit('visible.changed', { visible: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(t.replies.some((r) => r.method === 'visible.changed')).toBe(false)
  })
})
