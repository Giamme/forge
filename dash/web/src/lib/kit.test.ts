// The extensions' kit (#363), as a page gets it at ./~kit/: its elements in the DOM, and its bridge
// client over a port, with the app's part played by the test. The kit is plain JavaScript served as it
// is, so it is loaded here from its folder.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { frameChords } from '@/workbench/keys'

interface Kit {
  forge: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  ForgeError: new (kind: string, message: string) => Error & { kind: string }
}

let kit: Kit
let app: MessagePort
let near: MessagePort // the kit's end of it
const calls: { id: number; method: string; params: unknown }[] = []
const askers: (() => void)[] = []
let listened: { name: string; listener: (event: unknown) => void }[] // to what in its window the kit does

beforeAll(async () => {
  // The kit asks its parent (here the window itself) for the hello; the test answers with a port.
  const asked = new Promise<string>((resolve) => {
    window.addEventListener('message', function ready(event) {
      if (event.data?.forge === 'ready') {
        window.removeEventListener('message', ready)
        resolve(event.data.nonce)
      }
    })
  })
  const listen = vi.spyOn(window, 'addEventListener')
  kit = (await import('../../../internal/extensions/kit/forge-kit.js')) as unknown as Kit
  listened = listen.mock.calls.map(([name, listener]) => ({ name, listener: listener as (event: unknown) => void }))
  listen.mockRestore()
  const nonce = await asked
  const channel = new MessageChannel()
  app = channel.port1
  near = channel.port2
  near.addEventListener('message', ({ data }) => data === 'is that all?' && near.postMessage('that was all'))
  app.onmessage = (event) => {
    if (event.data === 'that was all') return askers.shift()!()
    const data = event.data as { id: number; method: string; params: unknown }
    if (data.id !== undefined) calls.push(data)
  }
  const hello = {
    jsonrpc: '2.0',
    method: 'hello',
    params: { nonce, version: 1, extension: { id: 'x', name: 'X' }, panel: 'p', keys: frameChords(), theme: { mode: 'light', palette: 'slate', tokens: { module: 'white', 'bad name': 'x' } }, permissions: {}, settings: {} },
  }
  window.dispatchEvent(new MessageEvent('message', { data: hello, source: window, ports: [channel.port2] }))
  await kit.forge.hello
})

afterAll(() => app.close())

const answer = (id: number, result: unknown) => app.postMessage({ jsonrpc: '2.0', id, result })

// heard waits until the kit has heard all that it was told, and all has come that it said. A timeout cannot tell: on a
// slow machine it ends first.
const heard = () => new Promise<void>((done) => (askers.push(done), app.postMessage('is that all?')))

// shown says whether somebody sees the page, and waits until the kit has heard it.
const shown = (visible: boolean) =>
  new Promise<void>((done) => {
    const off = kit.forge.on('visible.changed', () => {
      off()
      done()
    })
    app.postMessage({ jsonrpc: '2.0', method: 'visible.changed', params: { visible } })
  })

// A page has eight calls on their way at most: what a test leaves without an answer would hold the next one's back.
afterEach(async () => {
  await shown(true)
  for (await heard(); calls.length; await heard()) for (const { id } of calls.splice(0)) answer(id, {})
})

describe("the kit's client", () => {
  it('sets the theme from the hello', () => {
    const root = document.documentElement
    expect(root.style.getPropertyValue('--fd-module')).toBe('white')
    expect(root.style.getPropertyValue('--fd-bad name')).toBe('')
    expect(root.dataset.theme).toBe('light')
    expect(root.dataset.palette).toBe('slate')
  })

  it('has a function per method, in both spellings, and act(name, fields)', async () => {
    expect(typeof kit.forge.runs.list).toBe('function')
    expect(kit.forge.ui.startRun).toBe(kit.forge.ui.start_run)
    const done = kit.forge.act('pr-view', { number: '1' })
    await vi.waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'act', params: { name: 'pr-view', fields: { number: '1' } } }))
    answer(calls.at(-1)!.id, { ok: true })
    expect(await done).toEqual({ ok: true })
  })

  it('asks for the bytes that a read prints by an option of act, which stays one of the call', async () => {
    const done = kit.forge.act('picture', { at: 'abc:a.png' }, { base64: true, signal: new AbortController().signal })
    await vi.waitFor(() => expect(calls.at(-1)!.params).toEqual({ name: 'picture', fields: { at: 'abc:a.png' }, base64: true }))
    answer(calls.at(-1)!.id, { data: '//4AAQ==' })
    expect(await done).toEqual({ data: '//4AAQ==' })
  })

  it('sends 8 calls at once and queues the rest', async () => {
    calls.length = 0
    const all = Array.from({ length: 10 }, (_, i) => kit.forge.store.get({ key: `k${i}` }))
    await vi.waitFor(() => expect(calls).toHaveLength(8))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toHaveLength(8)
    answer(calls[0].id, { found: false })
    await vi.waitFor(() => expect(calls).toHaveLength(9))
    for (const c of calls.slice(1)) answer(c.id, { found: false })
    await vi.waitFor(() => expect(calls).toHaveLength(10))
    answer(calls[9].id, { found: false })
    expect(await Promise.all(all)).toHaveLength(10)
  })

  it('says what this frame can run a model on, with the memory of the computer', async () => {
    const adapter = { info: { vendor: 'apple', architecture: 'metal-3', isFallbackAdapter: false }, features: new Set(['shader-f16']), limits: { maxBufferSize: 4096, maxStorageBufferBindingSize: 2048 } }
    vi.stubGlobal('navigator', { ...navigator, gpu: { requestAdapter: async () => adapter } })
    onTestFinished(() => void vi.unstubAllGlobals())
    const card = { gpu: true, software: false, name: 'Apple graphics card', half: true, buffer: 4096, binding: 2048 }
    const asks = async (says: (id: number) => void) => {
      calls.length = 0
      const device = kit.forge.models.device()
      await vi.waitFor(() => expect(calls.at(-1)?.method).toBe('models.list'))
      says(calls.at(-1)!.id)
      return device
    }
    const known = await asks((id) => answer(id, { models: [], memory: 8 }))
    expect(known).toMatchObject({ ...card, memory: 8 })
    const unknown = await asks((id) => app.postMessage({ jsonrpc: '2.0', id, error: { code: -32000, message: 'the app is away', data: { kind: 'unavailable' } } }))
    expect(unknown).toMatchObject(card)
    expect(unknown).not.toHaveProperty('memory')
    const named = async (info: Record<string, string>) => {
      Object.assign(adapter, { info })
      return (await asks((id) => answer(id, { models: [] }))).name
    }
    expect(await named({ vendor: 'nvidia', architecture: 'lovelace', description: '' })).toBe('NVIDIA graphics card')
    expect(await named({ vendor: 'nvidia', description: 'NVIDIA GeForce RTX 3070' })).toBe('NVIDIA GeForce RTX 3070')
    expect(await named({ vendor: 'apple', architecture: 'apple', description: 'apple' })).toBe('Apple graphics card') // as Safari has it
    expect(await named({ vendor: '' })).toBe('graphics card')
  })

  it('says how many threads WebAssembly can have: one where threads share no memory', async () => {
    vi.stubGlobal('navigator', { ...navigator, gpu: undefined, hardwareConcurrency: 8 })
    onTestFinished(() => void vi.unstubAllGlobals())
    expect(await kit.forge.models.device()).toMatchObject({ gpu: false, wasm: true, threads: 1 })
    vi.stubGlobal('crossOriginIsolated', true)
    expect(await kit.forge.models.device()).toMatchObject({ gpu: false, wasm: true, threads: 8 })
  })

  it('ends a call that cannot be sent, and goes on with the others', async () => {
    calls.length = 0
    // As many as are on their way at once, and one more: none of them keeps its place.
    for (let i = 0; i < 9; i++) await expect(kit.forge.store.set({ key: 'k', value: () => i })).rejects.toMatchObject({ kind: 'invalid' })
    const deep = Array.from({ length: 300 }).reduce((inner) => [inner], 'x')
    await expect(kit.forge.state.set({ state: deep })).rejects.toMatchObject({ kind: 'invalid', message: 'the parameters of a state.set call nest over 200 levels deep' })
    const done = kit.forge.store.keys()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    answer(calls[0].id, { keys: [] })
    expect(await done).toEqual({ keys: [] })
  })

  it('rejects with the kind of error the app gave', async () => {
    const done = kit.forge.runs.list()
    await vi.waitFor(() => expect(calls.at(-1)?.method).toBe('runs.list'))
    app.postMessage({ jsonrpc: '2.0', id: calls.at(-1)!.id, error: { code: -32003, message: 'no', data: { kind: 'permission' } } })
    await expect(done).rejects.toMatchObject({ name: 'ForgeError', kind: 'permission' })
  })

  it('finishes what the page has begun once it is left, and says when that is done', async () => {
    const told: { more: boolean; unsaved: boolean }[] = []
    const was = app.onmessage!
    app.onmessage = (event) => (event.data?.method === 'left' ? told.push(event.data.params) : was.call(app, event))
    let now = performance.now() + 60_000 // nobody has typed for long
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const left = vi.fn()
    const off = kit.forge.on('page.left', left)
    const field = document.body.appendChild(document.createElement('textarea'))
    const leave = () => {
      told.length = 0
      app.postMessage({ jsonrpc: '2.0', method: 'page.left', params: {} })
    }
    const [writing, over] = [{ more: true, unsaved: false }, { more: false, unsaved: false }]
    try {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', ctrlKey: true, bubbles: true })) // the app's own key
      await vi.waitFor(() => expect(calls.at(-1)?.method).toBe('ui.key'))
      answer(calls.at(-1)!.id, {})
      const next = kit.forge.state.get() // answered after it
      await vi.waitFor(() => expect(calls.at(-1)?.method).toBe('state.get'))
      answer(calls.at(-1)!.id, {})
      await next
      now += 200
      // What a page that is left asks for in vain need not be caught by it, nor by a script of it that still starts.
      const reason = Object.assign(new Error('nobody sees this page any more'), { kind: 'cancelled' })
      const caught = () => [new Event('unhandledrejection', { cancelable: true }), new Event('error', { cancelable: true })].map((event) => !window.dispatchEvent(Object.assign(event, { reason, error: reason })))
      expect(caught()).toEqual([false, false])
      leave()
      await vi.waitFor(() => expect(told).toEqual([over]))
      expect(left).toHaveBeenCalledTimes(1)
      expect(caught()).toEqual([true, true])

      // What was typed is written once the hands rest: the field is left, and the page waits for that.
      field.focus()
      field.dispatchEvent(new InputEvent('input', { bubbles: true }))
      leave()
      await vi.waitFor(() => expect(told).toEqual([writing]))
      expect(document.activeElement).toBe(document.body)
      now += 900
      await new Promise((resolve) => setTimeout(resolve, 120))
      expect(told).toHaveLength(1)
      const written = kit.forge.files.write({ folder: 'notes', path: 'a.md', text: 'tea' })
      now += 5000
      await new Promise((resolve) => setTimeout(resolve, 120))
      expect(told).toHaveLength(1)
      answer(calls.at(-1)!.id, { version: 'v2' })
      await written
      now += 200
      await vi.waitFor(() => expect(told).toEqual([writing, over]))

      // A page that says that it is not saved may try again.
      const says = async (dirty: boolean) => {
        const said = kit.forge.panel.set({ dirty })
        await vi.waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'panel.set', params: { dirty } }))
        answer(calls.at(-1)!.id, {})
        await said
        now += 200
      }
      await says(true)
      leave()
      await vi.waitFor(() => expect(told).toEqual([{ more: true, unsaved: true }]))
      await says(false)
      await vi.waitFor(() => expect(told.at(-1)).toEqual(over))
    } finally {
      off()
      field.remove()
      clock.mockRestore()
      app.onmessage = was
    }
  })

  it('changes what is stored, or a file, as it is at that moment, and asks again when somebody else was faster', async () => {
    // The app's part: a value and a file with their versions, written by somebody else once.
    const there: Record<string, { said: unknown; version: string } | undefined> = { list: { said: ['a'], version: 'v1' } }
    const late: Record<string, unknown> = { list: ['a', 'b'], 'today.md': '- tea\n' }
    const was = app.onmessage
    app.onmessage = (event) => {
      const { id, method, params } = event.data as { id: number; method: string; params: { key?: string; path?: string; value?: unknown; text?: string; version?: string } }
      const name = (params.key ?? params.path)!
      const refuse = (kind: string) => app.postMessage({ jsonrpc: '2.0', id, error: { code: -32000, message: kind, data: { kind } } })
      const now = there[name]
      if (method === 'store.get') answer(id, now ? { found: true, value: now.said, version: now.version } : { found: false, version: '' })
      else if (method === 'files.read') {
        if (!now) refuse('unavailable')
        else answer(id, now.said instanceof Uint8Array ? { data: 'eA==', version: now.version } : { text: now.said, version: now.version })
      } else {
        if (name in late) {
          there[name] = { said: late[name], version: 'theirs' }
          delete late[name]
        }
        if ((there[name]?.version ?? '') !== params.version) return refuse('changed')
        there[name] = { said: params.value ?? params.text, version: `${params.version}+` }
        answer(id, {})
      }
    }
    const { store, files } = kit.forge
    expect(await store.update({ key: 'list' }, (list: string[] = []) => [...list, 'c'])).toEqual(['a', 'b', 'c'])
    expect(there.list!.said).toEqual(['a', 'b', 'c'])
    // What is changed in place is written too, and undefined leaves it.
    await store.update({ key: 'list' }, (list: string[]) => (list.push('d'), list))
    expect(there.list!.said).toEqual(['a', 'b', 'c', 'd'])
    expect(await store.update({ key: 'list' }, () => undefined)).toEqual(['a', 'b', 'c', 'd'])
    expect(await store.update({ key: 'new' }, (value: unknown) => ({ was: value ?? 'nothing' }))).toEqual({ was: 'nothing' })
    const today = { folder: 'notes', path: 'today.md' }
    expect(await files.update(today, (text = '') => `${text}- milk\n`)).toBe('- tea\n- milk\n')
    expect(there['today.md']!.said).toBe('- tea\n- milk\n')
    there['cat.png'] = { said: new Uint8Array(1), version: 'v1' }
    await expect(files.update({ folder: 'notes', path: 'cat.png' }, () => 'words')).rejects.toThrow('cat.png is not a text')
    await expect(
      store.update({ key: 'list' }, () => {
        throw new Error('no more')
      }),
    ).rejects.toThrow('no more')
    app.onmessage = was
  })

  it('has the bridge for one project, whose every call names it, also those that a change is made of', async () => {
    const said: unknown[] = []
    const was = app.onmessage
    app.onmessage = (event) => {
      const { id, method, project } = event.data as { id: number; method: string; project?: string }
      said.push([method, project])
      answer(id, method === 'files.read' ? { text: '- tea\n', version: 'v1' } : method === 'store.get' ? { found: false, version: '' } : {})
    }
    const own = kit.forge.for({ id: 'shop', name: 'Shop', root: '/src/shop' })
    await own.files.update({ folder: 'notes', path: 'today.md' }, (text: string) => `${text}- milk\n`)
    await own.store.update({ key: 'list', scope: 'project' }, () => ['a'])
    await own.ui.openers()
    expect(said.splice(0)).toEqual([['files.read', 'shop'], ['files.write', 'shop'], ['store.get', 'shop'], ['store.set', 'shop'], ['ui.openers', 'shop']])
    // Without a project it is the bridge as it always is, which works in the picked one.
    await kit.forge.for(null).files.read({ folder: 'notes', path: 'today.md' })
    await kit.forge.files.read({ folder: 'notes', path: 'today.md' })
    expect(said).toEqual([['files.read', undefined], ['files.read', undefined]])
    app.onmessage = was
  })

  it('hands events to their listeners, and the theme to the page', async () => {
    const heard = vi.fn()
    const off = kit.forge.on('visible.changed', heard)
    app.postMessage({ jsonrpc: '2.0', method: 'visible.changed', params: { visible: false } })
    app.postMessage({ jsonrpc: '2.0', method: 'theme.changed', params: { mode: 'dark', palette: 'forge', tokens: { module: 'black' } } })
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ visible: false }))
    await vi.waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
    off()
  })

  it('leaves the newest theme as the page’s name for when it is loaded again, but not in the place of a word of the page’s own', async () => {
    const root = document.documentElement
    app.postMessage({ jsonrpc: '2.0', method: 'theme.changed', params: { mode: 'light', palette: 'ember', tokens: { module: 'white' } } })
    await vi.waitFor(() => expect(root.dataset.palette).toBe('ember'))
    onTestFinished(() => void (window.name = ''))
    expect(window.name).toBe('')
    const leaves = () => (window.dispatchEvent(new Event('beforeunload')), window.name)
    expect(JSON.parse(leaves())).toEqual({ mode: 'light', palette: 'ember', tokens: { module: 'white' } })
    window.name = 'page 3'
    expect(leaves()).toBe('page 3')
  })

  it('begins what is asked from outside once the page has the keyboard, and Tab lands on its last control', async () => {
    document.body.innerHTML = '<button id="one">One</button><button id="two">Two</button>'
    for (const el of document.querySelectorAll('button')) el.getClientRects = () => [{}] as unknown as DOMRectList // jsdom lays nothing out
    const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const told: string[] = []
    const heard = vi.fn()
    const offs = [kit.forge.on('command.run', ({ id }: { id: string }) => told.push(id)), kit.forge.on('visible.changed', heard)]
    const say = (method: string, params: unknown) => app.postMessage({ jsonrpc: '2.0', method, params })

    say('command.run', { id: 'new' })
    say('focus.entered', { from: 'end' })
    say('visible.changed', { visible: true })
    await vi.waitFor(() => expect(heard).toHaveBeenCalled())
    expect(told).toEqual([])
    expect(document.activeElement).toBe(document.body)
    window.dispatchEvent(new Event('focus'))
    expect(told).toEqual(['new'])
    expect(document.activeElement?.id).toBe('two')

    // Another part of the app kept the keys: it is told all the same, a moment later.
    say('command.run', { id: 'open' })
    await vi.waitFor(() => expect(told).toEqual(['new', 'open']))

    // With the keys in hand, at once.
    has.mockReturnValue(true)
    say('focus.entered', { from: 'start' })
    say('command.run', { id: 'save' })
    say('visible.changed', { visible: false })
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2))
    expect(told).toEqual(['new', 'open', 'save'])
    expect(document.activeElement?.id).toBe('one')
    for (const off of offs) off()
    has.mockRestore()
    document.body.innerHTML = ''
  })

  it('starts a section’s page again when what it is about changed, unless the page follows it', async () => {
    const reload = vi.fn()
    const own = Object.getOwnPropertyDescriptor(globalThis, 'location')!
    Object.defineProperty(globalThis, 'location', { configurable: true, value: { reload } })
    const changed = (status: string) => app.postMessage({ jsonrpc: '2.0', method: 'context.changed', params: { context: { run: 'k1', status } } })
    const heard = vi.fn()
    const off = kit.forge.on('context.changed', heard)
    changed('running')
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ context: { run: 'k1', status: 'running' } }))
    expect(reload).not.toHaveBeenCalled()
    off()
    changed('done')
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce())
    Object.defineProperty(globalThis, 'location', own)
  })

  it('answers what the app asks of a piece with its handler, in the rows’ own project', async () => {
    const answers: { id: number; result?: unknown; error?: { message: string } }[] = []
    const was = app.onmessage
    app.onmessage = (event) => {
      const data = event.data as (typeof answers)[number] & { method?: string }
      if (data.method) was?.call(app, event)
      else answers.push(data)
    }
    kit.forge.pieces.handle('out', async (rows: { run: string }[]) => rows.map(({ run }) => (run === 'k1' ? { lamp: 'green', text: 'live' } : null)))
    app.postMessage({ jsonrpc: '2.0', id: 901, method: 'piece.state', params: { piece: 'out', rows: [{ run: 'k1' }, { run: 'k2' }] } })
    await vi.waitFor(() => expect(answers.find((a) => a.id === 901)?.result).toEqual({ states: [{ lamp: 'green', text: 'live' }, null] }))
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    kit.forge.pieces.handle('down', async () => {
      throw new Error('no network')
    })
    app.postMessage({ jsonrpc: '2.0', id: 902, method: 'piece.state', params: { piece: 'down', rows: [{}] } })
    await vi.waitFor(() => expect(answers.find((a) => a.id === 902)?.error?.message).toBe('no network'))
    said.mockRestore()
    app.onmessage = was
  })

  it('tells a tool who asks it, and in which talk of the app', async () => {
    const heard: unknown[] = []
    kit.forge.tools.handle('who', (_input: unknown, { by, talk, changes }: { by: string; talk: string; changes: boolean }) => void heard.push([by, talk, changes]))
    const ask = (id: number, params: object) => app.postMessage({ jsonrpc: '2.0', id, method: 'tool.call', params: { tool: 'who', input: {}, ...params } })
    ask(911, { by: 'Writer', talk: 'c7', changes: true })
    ask(912, {})
    await vi.waitFor(() => expect(heard).toEqual([['Writer', 'c7', true], ['', '', false]]))
  })

  it('tells what it catches of the page’s own mistakes, and not what a tool says no with', async () => {
    const shown = vi.spyOn(console, 'error').mockImplementation(() => {})
    const heard: { id?: number; method?: string; params?: { message: string; where: string }; error?: { message: string } }[] = []
    const listen = (event: MessageEvent) => heard.push(event.data as never)
    app.addEventListener('message', listen)
    const stop = kit.forge.on('files.changed', ({ gone }: { gone: string[] }) => gone.length)
    app.postMessage({ jsonrpc: '2.0', method: 'files.changed', params: { paths: ['a.md'] } })
    kit.forge.pieces.handle('odd', () => {
      throw new Error('no rows today')
    })
    kit.forge.tools.handle('odd', ({ which }: { which: string }) => {
      if (which === 'no') throw new Error('There is no drawing no.')
      return (undefined as unknown as string[]).length
    })
    app.postMessage({ jsonrpc: '2.0', id: 901, method: 'piece.state', params: { piece: 'odd', rows: [{}] } })
    app.postMessage({ jsonrpc: '2.0', id: 902, method: 'tool.call', params: { tool: 'odd', input: { which: 'no' } } })
    app.postMessage({ jsonrpc: '2.0', id: 903, method: 'tool.call', params: { tool: 'odd', input: { which: 'one' } } })
    await vi.waitFor(() => expect(heard.filter((one) => one.error)).toHaveLength(3))
    expect(heard.find((one) => one.id === 902)?.error?.message).toBe('There is no drawing no.')
    const problems = heard.filter((one) => one.method === 'problem').map((one) => one.params!)
    expect(problems.map((one) => one.message)).toEqual([
      expect.stringMatching(/^files\.changed: TypeError: /),
      'the piece odd: Error: no rows today',
      expect.stringMatching(/^the tool odd: TypeError: /),
    ])
    expect(shown).toHaveBeenCalledTimes(4)
    stop()
    app.removeEventListener('message', listen)
    shown.mockRestore()
  })

  describe('talks to a local program', () => {
    let seen = 0
    beforeEach(() => {
      seen = calls.length
    })
    // The next call that the page makes, with its answer and what comes before that.
    const next = async (method: string) => {
      await vi.waitFor(() => expect(calls.length).toBeGreaterThan(seen))
      const { id, params, method: made } = calls[seen++]
      expect(made).toBe(method)
      return {
        id,
        params: params as Record<string, unknown>,
        says: (event: string, part: object) => app.postMessage({ jsonrpc: '2.0', method: event, params: { call: id, ...part } }),
        ends: (result: unknown = {}) => answer(id, result),
        fails: (kind: string, message: string) => app.postMessage({ jsonrpc: '2.0', id, error: { code: -32000, message, data: { kind } } }),
      }
    }
    const bytes = (text: string) => new TextEncoder().encode(text).buffer
    const words = (body: unknown) => new TextDecoder().decode(body as ArrayBuffer)

    it('with fetch: the path and its query, a body as JSON or as it is, and any status as an answer', async () => {
      const ollama = kit.forge.local('ollama')
      const asked = ollama.fetch('/api/show?verbose=1', { body: { model: 'small' }, headers: { 'X-Thing': '1' } })
      const call = await next('local.fetch')
      expect(call.params).toMatchObject({ program: 'ollama', method: 'POST', path: '/api/show', query: 'verbose=1', headers: { 'x-thing': '1', 'content-type': 'application/json' } })
      expect(words(call.params.body)).toBe('{"model":"small"}')
      call.ends({ status: 404, headers: { 'content-type': 'text/plain' }, body: bytes('no such model') })
      const response = (await asked) as Response
      expect([response.status, response.ok, response.headers.get('content-type'), await response.text()]).toEqual([404, false, 'text/plain', 'no such model'])

      const plain = ollama.fetch('/api/tags', { query: { all: true } })
      const get = await next('local.fetch')
      expect(get.params).toEqual({ program: 'ollama', method: 'GET', path: '/api/tags', query: 'all=true', headers: {} })
      get.ends({ status: 204, headers: {}, body: bytes('') })
      expect((await plain).status).toBe(204)

      const text = ollama.fetch('/api/say', { method: 'PUT', body: 'as it is', headers: { 'content-type': 'text/x-mine' } })
      const put = await next('local.fetch')
      expect(put.params).toMatchObject({ method: 'PUT', headers: { 'content-type': 'text/x-mine' } })
      expect(words(put.params.body)).toBe('as it is')
      put.ends({ status: 200, headers: {}, body: bytes('') })
      await text
    })

    it('with json: the answer read, or the program’s own words for what went wrong', async () => {
      const comfy = kit.forge.local('comfyui')
      const good = comfy.json('/queue')
      ;(await next('local.fetch')).ends({ status: 200, headers: {}, body: bytes('{"queue_running": []}') })
      expect(await good).toEqual({ queue_running: [] })
      for (const [said, heard] of [
        ['{"error": "model not found"}', 'model not found'],
        ['{"error": {"message": "no prompt", "type": "x"}}', 'no prompt'],
        ['broken', 'broken'],
        ['', 'the program answered 500'],
      ]) {
        const bad = comfy.json('/prompt')
        ;(await next('local.fetch')).ends({ status: 500, headers: {}, body: bytes(said) })
        await expect(bad).rejects.toMatchObject({ kind: 'unavailable', message: heard, status: 500 })
      }
      const page = comfy.json('/')
      ;(await next('local.fetch')).ends({ status: 200, headers: {}, body: bytes('<!doctype html>') })
      await expect(page).rejects.toMatchObject({ kind: 'invalid' })
      const none = comfy.json('/queue')
      ;(await next('local.fetch')).fails('unavailable', 'ComfyUI is not running')
      await expect(none).rejects.toMatchObject({ kind: 'unavailable', message: 'ComfyUI is not running' })
    })

    it('with stream: each line of JSON, each event, or the bytes, as they come', async () => {
      const heard: unknown[] = []
      const read = async (path: string) => {
        heard.length = 0
        for await (const part of kit.forge.local('ollama').stream(path, { body: {} })) heard.push(part)
      }
      const chat = read('/api/chat')
      const lines = await next('local.stream')
      lines.says('local.answer', { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
      lines.says('local.part', { text: '{"message": {"content": "Hel"}}' })
      await vi.waitFor(() => expect(heard).toEqual([{ message: { content: 'Hel' } }]))
      lines.says('local.part', { text: '{"done": true, "error": null}' })
      lines.ends()
      await chat
      expect(heard).toHaveLength(2)

      const events = read('/v1/chat')
      const sse = await next('local.stream')
      sse.says('local.answer', { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
      sse.says('local.part', { event: 'message.delta', text: '{"content": "Hel"}', id: '7' })
      sse.says('local.part', { text: 'a word' })
      sse.says('local.part', { text: '[DONE]' })
      sse.ends()
      await events
      expect(heard).toEqual([
        { event: 'message.delta', data: { content: 'Hel' }, id: '7' },
        { event: 'message', data: 'a word' },
      ])

      const sound = read('/speak')
      const wav = await next('local.stream')
      wav.says('local.answer', { status: 200, headers: { 'content-type': 'audio/wav' } })
      wav.says('local.part', { bytes: Uint8Array.of(1, 2).buffer })
      wav.ends()
      await sound
      expect(heard).toEqual([Uint8Array.of(1, 2)])
    })

    it('and a stream that goes wrong says why: before it, in the middle, or as the app ends it', async () => {
      const read = async () => {
        for await (const part of kit.forge.local('ollama').stream('/api/chat', { body: {} })) void part
      }
      const refused = read()
      const no = await next('local.stream')
      no.says('local.answer', { status: 404, headers: { 'content-type': 'application/json' } })
      no.says('local.part', { text: '{"error": "model not found"}' })
      no.ends()
      await expect(refused).rejects.toMatchObject({ message: 'model not found', status: 404 })

      const broken = read()
      const half = await next('local.stream')
      half.says('local.answer', { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
      half.says('local.part', { text: '{"n": 1}' })
      half.says('local.part', { text: '{"error": "out of memory"}' })
      await expect(broken).rejects.toMatchObject({ message: 'out of memory' })

      const ended = read()
      const time = await next('local.stream')
      time.says('local.answer', { status: 200, headers: {} })
      time.fails('timeout', 'nothing came')
      await expect(ended).rejects.toMatchObject({ kind: 'timeout' })
      half.fails('cancelled', 'the call was cancelled')
    })

    it('and ends the call when the loop is left, or its signal says so', async () => {
      const cancels: unknown[] = []
      const listen = (event: MessageEvent) => {
        if (event.data?.method === 'cancel') cancels.push(event.data.params.id)
      }
      app.addEventListener('message', listen)
      const left = (async () => {
        for await (const part of kit.forge.local('ollama').stream('/api/chat', { body: {} })) return part
      })()
      const one = await next('local.stream')
      one.says('local.answer', { status: 200, headers: { 'content-type': 'application/x-ndjson' } })
      one.says('local.part', { text: '{"n": 1}' })
      expect(await left).toEqual({ n: 1 })
      await vi.waitFor(() => expect(cancels).toEqual([one.id]))
      one.fails('cancelled', 'the call was cancelled')

      const stop = new AbortController()
      const given = (async () => {
        for await (const part of kit.forge.local('ollama').stream('/api/chat', { body: {}, signal: stop.signal })) void part
      })()
      const two = await next('local.stream')
      stop.abort()
      await vi.waitFor(() => expect(cancels).toEqual([one.id, two.id]))
      two.fails('cancelled', 'the call was cancelled')
      await expect(given).rejects.toMatchObject({ kind: 'cancelled' })
      app.removeEventListener('message', listen)
      // A signal that is over already: nothing goes out.
      const before = calls.length
      await expect(kit.forge.local('ollama').fetch('/api/tags', { signal: stop.signal })).rejects.toMatchObject({ kind: 'cancelled' })
      expect(calls).toHaveLength(before)
    })
  })

  it('searches the page for the app, unless the page takes the key for a search of its own', async () => {
    const box = make('<p>a run</p><p>the run</p>')
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10) // jsdom measures nothing
    const answers = new Map<number, unknown>()
    const was = app.onmessage
    app.onmessage = (event) => {
      const { id, result } = event.data as { id: number; result?: unknown }
      if (result) answers.set(id, result)
      else was?.call(app, event)
    }
    let id = 950
    const find = async (params: object) => {
      const mine = ++id
      app.postMessage({ jsonrpc: '2.0', id: mine, method: 'page.find', params })
      await vi.waitFor(() => expect(answers.has(mine)).toBe(true))
      return answers.get(mine)
    }
    vi.spyOn(document, 'hasFocus').mockReturnValue(true) // the app gives the page the keys first
    calls.length = 0
    expect(await find({ open: true })).toEqual({ own: false })
    expect(await find({ words: 'run', to: 'here' })).toMatchObject({ count: 2, at: 0, went: true })
    expect(await find({ words: 'run', to: 'next' })).toMatchObject({ count: 2, at: 1, went: true })
    expect(await find({ over: true })).toEqual({})
    const opens = vi.fn((event: KeyboardEvent) => event.ctrlKey && event.key === 'f' && event.preventDefault())
    document.addEventListener('keydown', opens)
    expect(await find({ open: true })).toEqual({ own: true })
    expect(opens).toHaveBeenCalledOnce()
    document.removeEventListener('keydown', opens)
    await heard()
    expect(calls).toEqual([]) // a press that the app asked for does not come back to it
    app.onmessage = was
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    vi.mocked(document.hasFocus).mockRestore()
    box.remove()
  })

  it('sends a chord the page did not use to the app, and leaves typing alone', async () => {
    calls.length = 0
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'ui.key', params: { key: 'k', ctrl: true, repeat: false } }))
    answer(calls.at(-1)!.id, { handled: true })
    const input = document.createElement('input')
    document.body.append(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }))
    // Text picked anywhere on the page can be copied.
    const copy = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true })
    document.body.dispatchEvent(copy)
    expect(copy.defaultPrevented).toBe(false)
    const used = new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', ctrlKey: true, bubbles: true, cancelable: true })
    used.preventDefault()
    document.body.dispatchEvent(used)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls).toHaveLength(1)
    input.remove()
  })

  it('hands the app its own keys and leaves the browser its, a field too, and on a Mac all but those with Cmd', async () => {
    const box = make('<textarea></textarea><p tabindex="0">Here</p><div></div><h1>A name</h1>')
    const field = box.querySelector('textarea')!
    const text = box.querySelector('p')!
    const name = box.querySelector('h1')!
    Object.defineProperty(name, 'isContentEditable', { value: true }) // jsdom does not know it
    const inside = document.createElement('input')
    box.querySelector('div')!.attachShadow({ mode: 'open' }).append(inside)
    // stays says that the kit leaves a key to the browser, and does not hand it to the app.
    const stays = (key: string, more: KeyboardEventInit, el: Element = field) => {
      const event = new KeyboardEvent('keydown', { key, ...more, bubbles: true, cancelable: true, composed: true })
      el.dispatchEvent(event)
      return !event.defaultPrevented
    }
    const ctrl = { ctrlKey: true }
    for (const key of ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Insert', 'a', 'Z']) expect(stays(key, ctrl), key).toBe(true)
    expect(stays('ArrowLeft', { ...ctrl, shiftKey: true }), 'a word is picked').toBe(true)
    expect(stays('ArrowLeft', ctrl, inside), 'a field in a shadow').toBe(true)
    expect(stays('\u044f', { ...ctrl, code: 'KeyZ' }), 'undo on a Russian keyboard').toBe(true)
    const [k, b, left, right] = ['KeyK', 'KeyB', 'ArrowLeft', 'ArrowRight'].map((code) => ({ code }))
    for (const at of [field, inside, text]) {
      expect(stays('k', { ...ctrl, ...k }, at), 'the palette').toBe(false)
      expect(stays('b', { ...ctrl, ...b }, at), 'the sidebar').toBe(false)
      expect(stays('ArrowRight', { altKey: true, shiftKey: true, ...right }, at), 'the next panel').toBe(false)
      expect(stays('ArrowLeft', { ...ctrl, altKey: true, shiftKey: true, ...left }, at), 'a tab goes left').toBe(false)
      expect(stays('ArrowLeft', { altKey: true, ...left }, at), 'back').toBe(false)
      expect(stays('+', { ...ctrl, code: 'BracketRight' }, at), 'larger, on an Italian keyboard').toBe(false)
      expect(stays('*', { ...ctrl, shiftKey: true, code: 'BracketRight' }, at), 'another sign of that key').toBe(true)
      for (const key of ['r', 'f', 'p', 'c', 'v']) expect(stays(key, { ...ctrl, code: `Key${key.toUpperCase()}` }, at), key).toBe(true)
      expect(stays('s', { ...ctrl, code: 'KeyS' }, at), 'the page as a file').toBe(false)
    }
    expect(stays('z', { ...ctrl, code: 'KeyZ' }, text), 'undo, outside of a field').toBe(false)
    expect(stays('\u044f', { ...ctrl, code: 'KeyZ' }, text), 'undo on a Russian keyboard, outside of a field').toBe(false)
    expect(stays('b', { ...ctrl, ...b }, name), 'bold').toBe(true)
    expect(stays('k', { ...ctrl, ...k }, name), 'the palette').toBe(false)
    expect(stays('2', { ...ctrl, code: 'Digit2' }, name), 'the second area').toBe(false)
    Object.defineProperty(name, 'contentEditable', { value: 'plaintext-only' })
    expect(stays('b', { ...ctrl, ...b }, name), 'the sidebar, where no word can be bold').toBe(false)
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
    expect(stays('@', { altKey: true, code: 'KeyL' }), '@ on a German keyboard').toBe(true)
    expect(stays('ArrowLeft', { altKey: true, ...left }), 'a word to the left').toBe(true)
    expect(stays('k', { ...ctrl, ...k }), 'to the end of the line').toBe(true)
    expect(stays('ArrowLeft', { metaKey: true, ...left }), 'the begin of the line').toBe(true)
    expect(stays('k', { metaKey: true, ...k }), 'the palette on a Mac').toBe(false)
    expect(stays('q', { metaKey: true, code: 'KeyQ' }, text), 'to quit').toBe(true)
    platform.mockRestore()
    // An extension with a key of its own is turned on, and off again.
    const own = { altKey: true, shiftKey: true, code: 'KeyG' }
    const told = (keys: unknown[]) => (app.postMessage({ jsonrpc: '2.0', method: 'keys.changed', params: { keys } }), heard())
    expect(stays('G', own, text)).toBe(true)
    await told([...frameChords(), { code: 'KeyG', alt: true, shift: true }])
    expect(stays('G', own, text)).toBe(false)
    await told(frameChords())
    expect(stays('G', own, text)).toBe(true)
    box.remove()
  })

  it('has a field being typed in take its value before a key of the header is pressed', async () => {
    const box = make('<input value="4"><p tabindex="0">Here</p>')
    const input = box.querySelector('input')!
    const said: string[] = []
    input.addEventListener('blur', () => said.push(`typed ${input.value}`))
    const off = kit.forge.on('panel.action', ({ id }: { id: string }) => said.push(`pressed ${id}`))
    input.focus()
    input.value = '40'
    app.postMessage({ jsonrpc: '2.0', method: 'panel.action', params: { id: 'save' } })
    await vi.waitFor(() => expect(said).toEqual(['typed 40', 'pressed save']))
    // What is no field keeps the focus.
    box.querySelector('p')!.focus()
    app.postMessage({ jsonrpc: '2.0', method: 'panel.action', params: { id: 'undo' } })
    await vi.waitFor(() => expect(said.at(-1)).toBe('pressed undo'))
    expect(document.activeElement).toBe(box.querySelector('p'))
    off()
    box.remove()
  })

  it('runs the entry that was picked in the app’s menu, a Paste with the text of the clipboard', async () => {
    const [copy, paste] = [vi.fn(), vi.fn()]
    const entries = [{ title: 'Copy', keys: 'Ctrl C', run: copy }, null, false, { paste: true, run: paste }]
    const picks = async (picked: Record<string, unknown>) => {
      const entry = kit.forge.menu({ x: 4, y: 5 }, entries)
      await heard()
      const [{ id, method, params }] = calls.splice(0)
      expect({ method, params }).toEqual({ method: 'ui.menu', params: { x: 4, y: 5, items: [{ id: '0', title: 'Copy', keys: 'Ctrl C' }, { separator: true }, { id: '1', paste: true }] } })
      answer(id, picked)
      return entry
    }
    expect(await picks({ picked: '1', text: '<svg/>' })).toBe(entries[3])
    expect(paste.mock.calls).toEqual([['<svg/>']])
    expect(await picks({ picked: '0' })).toBe(entries[0])
    expect(copy.mock.calls).toEqual([[entries[0]]])
    expect(await picks({ picked: null })).toBeNull()
    expect([copy, paste].map((run) => run.mock.calls.length)).toEqual([1, 1])
  })

  describe('does a press that the browser gave to the app', () => {
    const NAMES = ['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu']
    const WHOLE = ['pointerdown 0', 'mousedown 1', 'focus', 'pointerup 0', 'mouseup 1', 'click 1']
    const PLAIN = WHOLE.filter((name) => name !== 'focus') // on what takes no focus
    const heard: string[] = []
    let box: HTMLElement
    let shadow: ShadowRoot
    let at: Element | null // what is where the press was
    const asked = vi.fn()
    beforeEach(() => {
      box = make('<label><input type="checkbox"> On</label><button disabled><b>Send</b></button><textarea></textarea><p>Text</p><section></section>')
      // An element with a page of its own inside, as a library's may be.
      shadow = box.querySelector('section')!.attachShadow({ mode: 'open' })
      shadow.innerHTML = '<button><span>Run</span></button>'
      heard.length = 0
      asked.mockClear()
      const listen = (el: Element) => NAMES.forEach((name) => el.addEventListener(name, (event) => heard.push(name === 'focus' ? name : `${name} ${(event as MouseEvent).detail}${(event as MouseEvent).shiftKey ? ' shift' : ''}`)))
      ;[find('input'), find('button'), find('p'), shadow.querySelector('button')!].forEach(listen)
      Object.assign(document, { elementFromPoint: (x: number, y: number) => (asked(x, y), at) })
      Object.assign(shadow, { elementFromPoint: () => shadow.querySelector('span') })
      // jsdom makes events for its own window only, which vitest hides.
      const { window: own } = (globalThis as unknown as { jsdom: { window: Window & typeof globalThis } }).jsdom
      vi.spyOn(document, 'defaultView', 'get').mockReturnValue(own)
    })
    afterEach(() => {
      vi.restoreAllMocks()
      Reflect.deleteProperty(document, 'elementFromPoint')
      box.remove()
    })
    const find = (selector: string) => box.querySelector<HTMLElement>(selector)!
    // hears is what the app says that it heard on what is there.
    const hears = async (type: string, on: Element | null, more: object = {}) => {
      at = on
      heard.length = 0
      const said = new Promise((done) => {
        const off = kit.forge.on('press.passed', () => (off(), done(null)))
      })
      app.postMessage({ jsonrpc: '2.0', method: 'press.passed', params: { type, button: 0, times: 1, x: 0.25, y: 0.5, ...more } })
      await said
      return [...heard]
    }
    // own is what this page hears from the browser itself, which jsdom makes no event of.
    const own = (type: string, moved = 0) => {
      heard.length = 0
      const event = { isTrusted: true, button: 0, clientX: innerWidth / 4 + moved, clientY: innerHeight / 2 }
      for (const { name, listener } of listened) if (name === type) listener(event)
      return [...heard]
    }

    it('all of it: on what is at its place, which gets the focus as a press gives it', async () => {
      expect(await hears('mousedown', find('input'))).toEqual([])
      expect(await hears('click', find('input'))).toEqual(WHOLE)
      expect(asked.mock.calls).toEqual([[innerWidth / 4, innerHeight / 2]])
      expect((find('input') as HTMLInputElement).checked).toBe(true)
      // In an element's own page: what was pressed stands in the key that takes the focus.
      expect(await hears('click', find('section'))).toEqual(WHOLE)
      expect(shadow.activeElement).toBe(shadow.querySelector('button'))
      expect(await hears('dblclick', find('section'), { times: 2 })).toEqual(['dblclick 2'])
      expect(await hears('contextmenu', find('p'), { button: 2 })).toEqual(['pointerdown 0', 'mousedown 1', 'pointerup 0', 'mouseup 1', 'contextmenu 1'])
      // A field is written in from then on, until a press on what takes no focus.
      await hears('click', find('textarea'))
      expect(await hears('click', find('b'))).toEqual([])
      expect(document.activeElement).toBe(find('textarea'))
      await hears('click', find('p'))
      expect(document.activeElement).toBe(document.body)
      expect(await hears('click', null)).toEqual([])
    })

    it('whose way up came here, whichever is heard first', async () => {
      await hears('mousedown', find('p'))
      expect(own('mouseup')).toEqual(PLAIN)
      expect(own('mouseup')).toEqual([])
      expect(await hears('mousedown', find('p'))).toEqual(PLAIN)
      // The second of two, with a key held.
      await hears('mousedown', find('p'), { times: 2, shift: true })
      expect(own('mouseup').slice(-2)).toEqual(['click 2 shift', 'dblclick 2 shift'])
    })

    it('but not one that is this page’s own, nor a drag, nor a way up from long ago', async () => {
      own('mousedown')
      expect(own('mouseup')).toEqual([])
      expect(await hears('mousedown', find('p'))).toEqual([])
      expect(own('mouseup', 5)).toEqual([])
      await hears('mousedown', find('p'))
      expect(await hears('click', find('p'), { y: 0.6 })).toEqual([])
      const now = performance.now()
      own('mouseup')
      vi.spyOn(performance, 'now').mockReturnValue(now + 1500)
      expect(await hears('mousedown', find('p'))).toEqual([])
    })
  })

  it('leaves a paste with the middle button, as Linux has it, to the fields', () => {
    const box = make('<p>Here</p><input><div contenteditable="true"><b>there</b></div>')
    const pressed = (selector: string, type: string, button = 1) =>
      box.querySelector(selector)!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }))
    for (const type of ['pointerup', 'auxclick']) {
      expect([pressed('p', type), pressed('p', type, 2), pressed('input', type), pressed('b', type)], type).toEqual([false, true, true, true])
    }
    box.remove()
  })

  it('keeps the browser from opening a file or a link that is let go of where nothing takes it', () => {
    const box = make('<p>Here</p><input type="file"><textarea></textarea><div>Not here</div>')
    const drop = (selector: string, types = ['Files'], name = 'drop') => {
      const event = Object.assign(new Event(name, { bubbles: true, cancelable: true }), { dataTransfer: { types, dropEffect: 'copy' } })
      box.querySelector(selector)!.dispatchEvent(event)
      return [event.defaultPrevented, event.dataTransfer.dropEffect]
    }
    expect(drop('p')).toEqual([true, 'none'])
    expect(drop('p', ['Files'], 'dragover')).toEqual([true, 'none'])
    expect(drop('p', ['Files'], 'dragenter')).toEqual([true, 'copy']) // what takes it is not refused what is let go of right then
    expect(drop('p', ['text/plain'])).toEqual([false, 'copy'])
    expect(drop('input')).toEqual([false, 'copy'])
    expect(drop('p', ['text/uri-list', 'text/html'])).toEqual([true, 'none']) // a file in WebKit on Linux
    for (const link of [['text/plain', 'text/uri-list'], ['text/uri-list']]) {
      expect([drop('p', link), drop('input', link), drop('textarea', link)]).toEqual([[true, 'none'], [true, 'none'], [false, 'copy']])
    }
    box.querySelector('div')!.addEventListener('drop', (event) => event.preventDefault())
    expect(drop('div')).toEqual([true, 'copy'])
    box.remove()
  })
})

function make(html: string): HTMLElement {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.append(box)
  return box
}

// jsdom lays nothing out and moves no focus with Tab: seen here is where the kit puts it, and where it leaves that to
// the browser.
describe('the keyboard in a page', () => {
  let box: HTMLElement
  const el = (id: string) => box.querySelector<HTMLElement>(`#${id}`)!
  const here = () => document.activeElement!.id || 'nothing'
  const page = (html: string) => (box = make(html))
  const tab = async (from?: string, shiftKey = false, key = 'Tab') => {
    if (from) el(from).focus()
    const before = calls.length
    const event = new KeyboardEvent('keydown', { key, code: 'Tab', shiftKey, bubbles: true, cancelable: true })
    document.activeElement!.dispatchEvent(event)
    await heard()
    const handed = calls.slice(before)
    for (const { id } of handed) answer(id, { handled: true })
    return handed.length ? `the app ${JSON.stringify([handed[0].method, (handed[0].params as { shift: boolean }).shift])}` : event.defaultPrevented ? here() : 'the browser'
  }
  const back = (from: string) => tab(from, true)
  it('does not take it back by itself: not at once, and not while nobody sees the page', async () => {
    page('<input id="own"><input id="other">')
    let now = performance.now()
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    onTestFinished(() => (clock.mockRestore(), has.mockRestore()))
    const goes = (id: string) => (el(id).focus(), here())
    const loses = () => {
      away()
      window.dispatchEvent(new Event('blur'))
      now += 20
    }
    expect(goes('own')).toBe('own')
    // The person goes on to a field of the app, and this one wants the keyboard back whenever it loses it.
    loses()
    expect(goes('own')).toBe('nothing')
    expect(again()).toBe('own') // the page has it again
    // Another field, or the same one later, is a thing of its own, and so is what a frame in the page had.
    loses()
    expect(goes('other')).toBe('other')
    loses()
    now += 400
    expect(goes('other')).toBe('other')
    loses()
    has.mockReturnValue(true)
    expect(goes('other')).toBe('other')
    // Somebody comes back with a press as soon as they left.
    has.mockReturnValue(false)
    loses()
    expect(goes('other')).toBe('nothing')
    el('other').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(goes('other')).toBe('other')
    // Each press of theirs brings it, also one that the page keeps the browser from following up.
    const comes = vi.spyOn(window, 'focus').mockImplementation(() => {})
    const told = vi.spyOn(window, 'postMessage').mockImplementation(() => {}) // the app hears of the press, too
    const presses = () => {
      for (const { name, listener } of listened) if (name === 'pointerdown') listener({ isTrusted: true, button: 1, clientX: 0, clientY: 0, target: el('other') })
    }
    presses()
    expect(comes).toHaveBeenCalledOnce()
    has.mockReturnValue(true)
    presses()
    expect(comes).toHaveBeenCalledOnce()
    expect(told).toHaveBeenCalledTimes(2)
    comes.mockRestore()
    told.mockRestore()
    has.mockReturnValue(false)

    await shown(false)
    expect(goes('own')).toBe('other')
    await shown(true)
    expect(goes('own')).toBe('own')
  })

  // Chrome lets no page do so that nobody pressed in, whatever it asks for.
  it('does not take it in any browser while the person writes elsewhere: what asked for it has it once it comes', () => {
    page('<input id="own"><input id="other">')
    const has = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    let pressed = false
    Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ isActive: pressed }) })
    const said = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'userActivation')!
    Reflect.deleteProperty(MessageEvent.prototype, 'userActivation') // only Chrome has it
    onTestFinished(() => {
      has.mockRestore()
      Reflect.deleteProperty(navigator, 'userActivation')
      Object.defineProperty(MessageEvent.prototype, 'userActivation', said)
    })
    const goes = (id: string) => (el(id).focus(), here())
    const comes = () => {
      has.mockReturnValue(true)
      return again()
    }
    const goesOn = () => {
      away()
      has.mockReturnValue(false)
      window.dispatchEvent(new Event('blur'))
    }
    // A board comes up as the app starts, and another one that an AI made.
    expect([goes('own'), goes('other')]).toEqual(['nothing', 'nothing'])
    expect(comes()).toBe('other')
    // It counts once, and the page may do as it likes while it has the keyboard, or somebody just pressed in it.
    expect(goes('own')).toBe('own')
    goesOn()
    expect(comes()).toBe('own')
    goesOn()
    pressed = true
    expect(goes('other')).toBe('other')
    // What is not there any more gets nothing, and neither does what waits when the person presses something else.
    goesOn()
    pressed = false
    expect(goes('own')).toBe('nothing')
    el('own').remove()
    expect(comes()).toBe('other')
    goesOn()
    box.append(Object.assign(document.createElement('input'), { id: 'late' }))
    expect(goes('late')).toBe('nothing')
    box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(comes()).toBe('nothing')
  })

  // The app takes the keyboard out of the page for a menu of its own, and gives it back to the page's window.
  const away = () => (document.activeElement as HTMLElement).blur()
  const again = () => {
    window.dispatchEvent(new Event('focus'))
    return here()
  }

  beforeAll(() => {
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  })
  afterAll(() => void vi.restoreAllMocks())
  afterEach(() => box.remove())

  it('goes on to the app past the last control and before the first', async () => {
    page('<button id="first"></button><input id="last"><p id="beside" tabindex="-1"></p>')
    expect([await tab('first'), await tab('last'), await tab('beside')]).toEqual(['the browser', 'the app ["ui.key",false]', 'the app ["ui.key",false]'])
    expect([await back('beside'), await back('last'), await back('first')]).toEqual(['the browser', 'the browser', 'the app ["ui.key",true]'])
    // WebKit on Linux has no name for Shift and Tab.
    expect(await tab('first', true, 'Unidentified')).toBe('the app ["ui.key",true]')
  })

  it('is the field’s alone while a word is composed: the Enter that takes it sends nothing', () => {
    page('<input id="own">')
    const heard = vi.fn()
    window.addEventListener('keydown', heard, true)
    box.addEventListener('keydown', heard)
    onTestFinished(() => window.removeEventListener('keydown', heard, true))
    const press = (key: string, more: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
      el('own').dispatchEvent(event)
      return event.defaultPrevented
    }
    expect([press('Enter', { isComposing: true }), press('Escape', { isComposing: true }), press('Enter', { keyCode: 229 })]).toEqual([false, false, false])
    expect(heard).not.toHaveBeenCalled()
    press('Enter', { keyCode: 13 })
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('stops where one writes too, though its tabIndex does not say so', async () => {
    page('<button id="first"></button><div id="script" contenteditable="plaintext-only"></div>')
    Object.defineProperty(el('script'), 'isContentEditable', { value: true }) // jsdom does not know it
    expect(await tab('first')).toBe('the browser')
    el('script').tabIndex = -1 // jsdom gives the keys to nothing else, and takes it for no stop
    el('script').focus()
    el('script').removeAttribute('tabindex')
    expect([await back(''), await tab()]).toEqual(['the browser', 'the app ["ui.key",false]'])
  })

  it('goes from a key into the small panel that it opened, and on from there', async () => {
    page(`<button id="key"></button><button id="next"></button>
      <fd-popover id="panel" style="display: block"><input id="one"><button id="two"></button><fd-popover id="inner" style="display: block"><button id="deep"></button></fd-popover></fd-popover>`)
    const shown = vi.fn()
    for (const [panel, key] of [['panel', 'key'], ['inner', 'one']]) {
      const popover = el(panel) as HTMLElement & { open: (from: Element) => void }
      popover.showPopover = shown
      popover.open(el(key))
      expect(shown).toHaveBeenLastCalledWith({ source: el(key) })
    }
    expect([await tab('key'), await tab('one'), await tab('deep'), await tab('two'), await tab('next')]).toEqual(['one', 'deep', 'two', 'next', 'the app ["ui.key",false]'])
    expect([await back('next'), await back('two'), await back('deep'), await back('one'), await back('key')]).toEqual(['two', 'deep', 'one', 'key', 'the app ["ui.key",true]'])
  })

  it('goes round in a dialog that has the page to itself, and not in another', async () => {
    page('<button id="under"></button><dialog id="asks" tabindex="-1" open><button id="yes"></button><button id="no"></button></dialog><button id="after"></button>')
    expect(await tab('no')).toBe('the browser')
    Object.assign(el('asks'), { matches: () => true })
    expect([await tab('yes'), await tab('no'), await back('yes'), await back('asks')]).toEqual(['the browser', 'yes', 'no', 'no'])
  })

  it('has what had it again after a menu or a question of the app', async () => {
    page('<button id="first"><i id="mark"></i></button><input id="last">')
    el('first').focus()
    away()
    expect(here()).toBe('nothing')
    expect(again()).toBe('first')
    // A press puts it where it lands, and nowhere else before that.
    away()
    el('last').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(again()).toBe('nothing')
    el('first').focus()
    el('mark').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    away()
    expect(again()).toBe('first')
    // Who left with Tab, or left the field, has let go of it.
    await tab('last')
    away()
    expect(again()).toBe('nothing')
    el('last').focus()
    document.hasFocus = () => true
    away()
    await new Promise((done) => setTimeout(done))
    delete (document as { hasFocus?: unknown }).hasFocus
    expect(again()).toBe('nothing')
  })
})

describe("the kit's elements", () => {
  it('say their state in words', () => {
    const box = make('<fd-lamp state="hollow-red"></fd-lamp><fd-strip states="green green amber off"></fd-strip>')
    expect(box.querySelector('fd-lamp')!.getAttribute('aria-label')).toBe('needs you')
    const strip = box.querySelector('fd-strip')!
    expect(strip.getAttribute('aria-label')).toBe('4 tasks: 2 done, 1 running, 1 pending')
    expect(strip.querySelectorAll('i')).toHaveLength(4)
    expect(strip.textContent).toBe('2/4')
    box.remove()
  })

  it('make a key a native button, and a field a labelled control', () => {
    const box = make('<fd-button variant="primary" disabled>Approve</fd-button><fd-field label="Branch" error="Not a branch"><input></fd-field>')
    const button = box.querySelector('fd-button > button') as HTMLButtonElement
    expect(button.textContent).toBe('Approve')
    expect(button.disabled).toBe(true)
    box.querySelector('fd-button')!.removeAttribute('disabled')
    expect(button.disabled).toBe(false)
    const input = box.querySelector('input')!
    expect((box.querySelector('fd-field > label') as HTMLLabelElement).htmlFor).toBe(input.id)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('Not a branch')
    box.remove()
  })

  it('give tabs their roles and arrow keys', () => {
    const box = make('<fd-tabs><section data-tab="Open">a</section><section data-tab="Closed">b</section></fd-tabs>')
    const tabs = [...box.querySelectorAll('[role=tab]')] as HTMLButtonElement[]
    const panels = [...box.querySelectorAll('[role=tabpanel]')] as HTMLElement[]
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(panels.map((p) => p.hidden)).toEqual([false, true])
    const changed = vi.fn()
    box.querySelector('fd-tabs')!.addEventListener('change', (e) => changed((e as CustomEvent).detail.tab))
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(panels.map((p) => p.hidden)).toEqual([true, false])
    expect(changed).toHaveBeenCalledWith('Closed')
    box.remove()
  })

  it('open the links of a text in the browser: with the middle button, Ctrl or ⌘ also what the page would show itself', async () => {
    const box = make('<fd-markdown></fd-markdown>')
    const text = box.querySelector('fd-markdown') as HTMLElement & { text: string; reference: unknown }
    text.reference = ({ number }: { number: number }) => ({ href: `https://example.com/issues/${number}` })
    text.text = 'See #12 and [the guide](https://example.com/guide)'
    const itself = vi.fn((event: Event) => event.preventDefault())
    text.addEventListener('reference', itself)
    const [issue, guide] = box.querySelectorAll('a')
    const aside = (link: Element, button = 1) => link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }))
    const held = (init: MouseEventInit) => issue!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
    const from = calls.length
    const opened = () => calls.slice(from).map(({ params }) => (params as { url: string }).url)
    guide!.click()
    issue!.click()
    await vi.waitFor(() => expect(opened()).toEqual(['https://example.com/guide']))
    expect(itself).toHaveBeenCalledOnce()
    aside(issue!)
    held({ ctrlKey: true })
    held({ metaKey: true })
    const twelve = 'https://example.com/issues/12'
    await vi.waitFor(() => expect(opened()).toEqual(['https://example.com/guide', twelve, twelve, twelve]))
    aside(guide!, 2) // the right button's menu is no press on it
    aside(text)
    aside(guide!)
    await vi.waitFor(() => expect(opened()).toHaveLength(5))
    await heard()
    expect(opened().slice(4)).toEqual(['https://example.com/guide'])
    expect(itself).toHaveBeenCalledOnce()
    box.remove()
  })

  it('draw what a page hands them as text, never as HTML', () => {
    const box = make('<fd-table></fd-table><fd-list></fd-list><fd-markdown></fd-markdown><fd-diff></fd-diff>')
    const evil = '<img src=x onerror="window.hit=1">'
    const table = box.querySelector('fd-table') as HTMLElement & { columns: unknown; rows: unknown }
    table.columns = [{ key: 'a', title: evil }]
    table.rows = [{ a: evil }]
    const list = box.querySelector('fd-list') as HTMLElement & { items: unknown }
    const picked = vi.fn()
    list.addEventListener('select', (e) => picked((e as CustomEvent).detail.id))
    list.items = [{ id: 'r1', title: evil, meta: '1/2', lamp: 'green' }]
    ;(box.querySelector('fd-markdown') as HTMLElement & { text: string }).text = `# Hi ${evil}\n\n**b** and [a link](https://example.com/x) and [no](javascript:alert(1))\n\n- one\n- two`
    ;(box.querySelector('fd-diff') as HTMLElement & { text: string }).text = `@@ -1 +1 @@\n-${evil}\n+ok`
    expect(box.querySelectorAll('img')).toHaveLength(0)
    expect(box.querySelector('td')!.textContent).toBe(evil)
    expect(box.querySelector('fd-markdown h2')!.textContent).toBe(`Hi ${evil}`)
    expect([...box.querySelectorAll('fd-markdown a')].map((a) => a.getAttribute('href'))).toEqual(['https://example.com/x'])
    expect(box.querySelectorAll('fd-markdown li')).toHaveLength(2)
    expect([...box.querySelectorAll('fd-diff > div')].map((d) => d.getAttribute('data-line'))).toEqual(['hunk', 'del', 'add'])
    ;(box.querySelector('fd-list button') as HTMLButtonElement).click()
    expect(picked).toHaveBeenCalledWith('r1')
    expect(box.querySelector('fd-list button')!.getAttribute('aria-current')).toBe('true')
    box.remove()
  })

  it('keep a log to its last 2,000 lines', () => {
    const box = make('<fd-log></fd-log>')
    const log = box.querySelector('fd-log') as HTMLElement & { append(text: string): void }
    log.append(Array.from({ length: 2100 }, (_, i) => `line ${i}`).join('\n'))
    expect(log.childElementCount).toBe(2000)
    expect(log.firstElementChild!.textContent).toBe('line 100')
    box.remove()
  })
})

// components.json is what `forge dash ext schema` tells an author about the elements: the tags
// elements.js, controls.js and ramp.js define, each attribute an element watches, and each property it has.
describe("the kit's list of elements", () => {
  it('is the elements as they are', async () => {
    // @ts-expect-error -- plain JavaScript, which a page imports by its address
    await import('../../../internal/extensions/kit/ramp.js')
    const { components } = (await import('../../../internal/extensions/kit/components.json')).default as {
      components: { tag: string; attributes?: Record<string, string>; properties?: Record<string, string>; methods?: Record<string, string> }[]
    }
    const listed = components.map((c) => c.tag).sort()
    expect(listed).toHaveLength(29)
    for (const c of components) {
      const element = customElements.get(c.tag) as (CustomElementConstructor & { observedAttributes?: string[] }) | undefined
      expect(element, c.tag).toBeDefined()
      for (const name of element!.observedAttributes ?? []) expect(Object.keys(c.attributes ?? {}), `${c.tag} [${name}]`).toContain(name)
      for (const name of Object.keys(c.properties ?? {})) expect(name in element!.prototype, `${c.tag}.${name}`).toBe(true)
      for (const name of Object.keys(c.methods ?? {})) expect(name.replace(/\(.*$/, '') in element!.prototype, `${c.tag}.${name}`).toBe(true)
      // What a page or its templates do to any element, remove() say, does the same to these. Two are meant: the focus goes
      // to the control inside, and a log takes lines.
      const own = Object.getOwnPropertyNames(element!.prototype).filter((name) => !['constructor', 'focus', 'append'].includes(name) && name in HTMLElement.prototype)
      expect(own, c.tag).toEqual([])
    }
  })
})
