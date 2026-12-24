// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestError } from './api'
import { ForgeData } from './forgedata'
import { arr, int, obj, str } from './shape'
import type { Socket } from './socket'

// The socket as the store uses it: the test delivers messages and sees what was asked again.
class FakeSocket {
  handlers = new Map<string, (data: unknown) => void>()
  subscribed: string[] = []
  stopped: string[] = []
  again: string[] = []
  subscribe(topic: string, handler: (data: unknown) => void) {
    this.subscribed.push(topic)
    this.handlers.set(topic, handler)
    return () => {
      this.stopped.push(topic)
      this.handlers.delete(topic)
    }
  }
  resubscribe(topic: string) {
    this.again.push(topic)
  }
  deliver(topic: string, data: unknown) {
    this.handlers.get(topic)?.(data)
  }
}

const Run = obj('Run', { key: str, tasks: arr(obj('Task', { id: str, status: str })), n: int })

const RUN = { key: 'k1', n: 1, tasks: [{ id: 'a', status: 'RUNNING' }, { id: 'b', status: 'PENDING' }] }

let socket: FakeSocket
let clock: number

function store(options: ConstructorParameters<typeof ForgeData>[1] = {}) {
  return new ForgeData(socket as unknown as Socket, { now: () => clock, ...options })
}

beforeEach(() => {
  socket = new FakeSocket()
  clock = 10_000
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ForgeData streams', () => {
  it('takes the whole answer, then its changes, keeping what did not change', () => {
    const data = store()
    const seen = vi.fn()
    data.watch('run:k1', Run, seen)
    expect(data.stream('run:k1').loading).toBe(true)
    socket.deliver('run:k1', { seq: 1, at: 5, full: RUN })
    const first = data.stream('run:k1').value as typeof RUN
    expect(first).toEqual(RUN)
    expect(data.updatedAt('run:k1')).toBe(5)

    socket.deliver('run:k1', { seq: 2, at: 7, ops: [{ op: 'replace', path: '/tasks/0/status', value: 'MERGED' }] })
    const second = data.stream('run:k1').value as typeof RUN
    expect(second.tasks[0].status).toBe('MERGED')
    expect(second.tasks[1]).toBe(first.tasks[1])
    expect(seen).toHaveBeenCalledTimes(2)

    // Nothing changed: only the time the data was read moves, and no panel re-renders.
    socket.deliver('run:k1', { seq: 2, at: 9 })
    expect(data.stream('run:k1').value).toBe(second)
    expect(data.updatedAt('run:k1')).toBe(9)
    expect(seen).toHaveBeenCalledTimes(2)
    expect(data.mismatches()).toEqual([])
  })

  it('asks for the whole answer again after a missed change, and waits for it', () => {
    const data = store()
    data.watch('run:k1', Run, () => {})
    // A change before any whole answer (a page that came back within the socket's linger) cannot be applied.
    socket.deliver('run:k1', { seq: 4, at: 1, ops: [{ op: 'replace', path: '/n', value: 2 }] })
    expect(socket.again).toEqual(['run:k1'])
    socket.deliver('run:k1', { seq: 4, at: 2, full: RUN })
    socket.deliver('run:k1', { seq: 6, at: 3, ops: [{ op: 'replace', path: '/n', value: 3 }] }) // seq 5 was missed
    expect(socket.again).toEqual(['run:k1']) // asked less than 2 s ago: not again yet
    expect((data.stream('run:k1').value as typeof RUN).n).toBe(1)
    clock += 2500
    socket.deliver('run:k1', { seq: 7, at: 4, ops: [{ op: 'replace', path: '/n', value: 4 }] })
    expect(socket.again).toEqual(['run:k1', 'run:k1'])
    socket.deliver('run:k1', { seq: 7, at: 5, full: { ...RUN, n: 4 } })
    expect((data.stream('run:k1').value as typeof RUN).n).toBe(4)
    // A change that does not fit the answer it has is a missed change too.
    clock += 2500
    socket.deliver('run:k1', { seq: 8, at: 6, ops: [{ op: 'replace', path: '/gone', value: 1 }] })
    expect(socket.again).toHaveLength(3)
  })

  it('says when a run is gone, and takes it back when it returns', () => {
    const data = store()
    data.watch('run:k1', Run, () => {})
    socket.deliver('run:k1', { seq: 1, at: 1, full: RUN })
    socket.deliver('run:k1', { seq: 1, at: 2, error: 'not found' })
    expect(data.stream('run:k1')).toEqual({ error: 'not found', loading: false })
    socket.deliver('run:k1', { seq: 1, at: 3, full: RUN })
    expect(data.stream('run:k1').value).toEqual(RUN)
    expect(data.stream('run:k1').error).toBeUndefined()
  })

  it('lists answers that do not have their shape, until they do or nobody watches', () => {
    const data = store({ linger: 100 })
    const stop = data.watch('run:k1', Run, () => {})
    const told = vi.fn()
    data.watchMismatches(told)
    socket.deliver('run:k1', { seq: 1, at: 1, full: { ...RUN, n: 'one' } })
    expect(data.mismatches()).toEqual([{ source: 'run:k1', problems: ['n: expected an integer, got string'] }])
    socket.deliver('run:k1', { seq: 2, at: 2, ops: [{ op: 'replace', path: '/n', value: 1 }] })
    expect(data.mismatches()).toEqual([])
    socket.deliver('run:k1', { seq: 3, at: 3, ops: [{ op: 'remove', path: '/key' }] })
    expect(data.mismatches()[0].problems).toEqual(['key: missing'])
    stop()
    vi.advanceTimersByTime(150)
    expect(data.mismatches()).toEqual([])
    expect(told).toHaveBeenCalledTimes(4)
    socket.deliver('run:k1', 'not a message')
    expect(data.mismatches()).toEqual([]) // nobody subscribed: the socket does not deliver it
  })

  it('gives the panels a stand-in for what does not fit, and applies the changes to the answer as it came', () => {
    const data = store()
    data.watch('run:k1', Run, () => {})
    const live = () => data.stream('run:k1').value as typeof RUN
    socket.deliver('run:k1', { seq: 1, at: 1, full: { key: 'k1', n: null, tasks: [RUN.tasks[0], null, { id: 'c' }] } })
    expect(live()).toEqual({ key: 'k1', n: 0, tasks: [RUN.tasks[0], { id: 'c', status: '' }] })
    const kept = live().tasks[0]
    // /tasks/2 is the third row of what forge sent, the second one here.
    socket.deliver('run:k1', { seq: 2, at: 2, ops: [{ op: 'add', path: '/tasks/2/status', value: 'PENDING' }] })
    expect(live().tasks).toEqual([RUN.tasks[0], { id: 'c', status: 'PENDING' }])
    expect(live().tasks[0]).toBe(kept)
    expect(socket.again).toEqual([])
    socket.deliver('run:k1', { seq: 3, at: 3, ops: [{ op: 'remove', path: '/tasks/1' }, { op: 'replace', path: '/n', value: 2 }] })
    expect(live()).toEqual({ key: 'k1', n: 2, tasks: [RUN.tasks[0], { id: 'c', status: 'PENDING' }] })
    expect(data.mismatches()).toEqual([])
  })

  it('keeps the last answer over one of another kind altogether, and says so', () => {
    const data = store()
    data.watch('run:k1', Run, () => {})
    socket.deliver('run:k1', { seq: 1, at: 1, full: RUN })
    socket.deliver('run:k1', { seq: 2, at: 2, full: [] })
    expect(data.stream('run:k1')).toEqual({ value: RUN, error: 'forge gave an answer this app cannot read', loading: false })
    expect(data.mismatches()).toEqual([{ source: 'run:k1', problems: ['the answer: expected Run, got a list'] }])
    socket.deliver('run:k1', { seq: 3, at: 3, full: RUN })
    expect(data.stream('run:k1')).toEqual({ value: RUN, loading: false })
  })

  it('keeps a topic a moment for a panel that comes straight back', () => {
    const data = store({ linger: 100 })
    const stop = data.watch('runs', Run, () => {})
    stop()
    vi.advanceTimersByTime(50)
    const again = data.watch('runs', Run, () => {})
    vi.advanceTimersByTime(500)
    expect(socket.subscribed).toEqual(['runs'])
    expect(socket.stopped).toEqual([])
    again()
    vi.advanceTimersByTime(150)
    expect(socket.stopped).toEqual(['runs'])
    expect(data.stream('runs').loading).toBe(true)
  })

  it('starts from what a topic had last, for a page one comes back to', () => {
    const data = store({ linger: 100, last: 2 })
    const visit = (topic: string, answer?: unknown) => {
      const stop = data.watch(topic, Run, () => {})
      if (answer) socket.deliver(topic, answer)
      stop()
      vi.advanceTimersByTime(150)
    }
    visit('run:k1', { seq: 7, at: 1, full: RUN })
    const before = data.stream('run:k1')
    expect(before).toEqual({ value: RUN, loading: false })
    const seen = vi.fn()
    data.watch('run:k1', Run, seen)
    expect(data.stream('run:k1')).toBe(before)
    expect(data.answer('run:k1')).toBeUndefined() // forge has not answered yet
    // A change to an answer it did not see has nothing to stand on: only a whole answer does.
    socket.deliver('run:k1', { seq: 9, at: 2, ops: [{ op: 'replace', path: '/n', value: 9 }] })
    expect(socket.again).toEqual(['run:k1'])
    expect(seen).not.toHaveBeenCalled()
    socket.deliver('run:k1', { seq: 9, at: 3, full: { ...RUN, n: 9 } })
    expect((data.stream('run:k1').value as typeof RUN).n).toBe(9)
    expect(data.answer('run:k1')).toBe(data.stream('run:k1'))

    // One that is gone by now says so, and has nothing to come back to. The oldest are forgotten.
    visit('run:k2', { seq: 1, at: 1, full: RUN })
    visit('run:k2', { seq: 1, at: 2, error: 'not found' })
    expect(data.stream('run:k2').loading).toBe(true)
    for (const key of ['run:k3', 'run:k4', 'run:k5']) visit(key, { seq: 1, at: 1, full: RUN })
    expect(['run:k3', 'run:k4', 'run:k5'].map((key) => data.stream(key).loading)).toEqual([true, false, false])
  })
})

describe('ForgeData reads', () => {
  const Detail = obj('Detail', { id: str })

  function answers() {
    const pending: { path: string; signal: AbortSignal; resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = []
    const get = (path: string, signal: AbortSignal) => new Promise<unknown>((resolve, reject) => pending.push({ path, signal, resolve, reject }))
    return { pending, get }
  }
  const settled = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }

  it('reads once for every panel that asks for the same answer, and again when it changes', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const version = { status: 'RUNNING' }
    data.watchRead('/api/runs/k1/tasks/a', () => {})
    data.watchRead('/api/runs/k1/tasks/a', () => {})
    data.read('/api/runs/k1/tasks/a', Detail, version)
    data.read('/api/runs/k1/tasks/a', Detail, version)
    expect(pending).toHaveLength(1)
    pending[0].resolve({ id: 'a' })
    await Promise.resolve()
    const first = data.readState('/api/runs/k1/tasks/a')
    expect(first).toEqual({ value: { id: 'a' }, loading: false })
    data.read('/api/runs/k1/tasks/a', Detail, version)
    expect(pending).toHaveLength(1)

    // A newer version: read again. Nobody waits for the older one any more, whose answer, late, is dropped.
    data.read('/api/runs/k1/tasks/a', Detail, { status: 'MERGED' })
    data.read('/api/runs/k1/tasks/a', Detail, { status: 'MERGED', again: true })
    expect(pending.map(({ signal }) => signal.aborted)).toEqual([false, true, false])
    pending[2].resolve({ id: 'a' })
    pending[1].resolve({ id: 'old' })
    await Promise.resolve()
    expect(data.readState('/api/runs/k1/tasks/a')).toBe(first) // equal answer: same identity
  })

  it('says why a read failed, keeps the last answer, and reads again when asked', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    data.read('/api/runs/k1/tasks/zz', Detail)
    pending[0].reject(new RequestError(404, 'task not found'))
    await Promise.resolve()
    await Promise.resolve()
    expect(data.readState('/api/runs/k1/tasks/zz')).toEqual({ error: 'not found', loading: false })
    data.read('/api/runs/k1/tasks/zz', Detail)
    expect(pending).toHaveLength(1)
    data.read('/api/runs/k1/tasks/zz', Detail, undefined, true)
    pending[1].resolve({ id: 7 })
    await Promise.resolve()
    expect(data.readState('/api/runs/k1/tasks/zz').value).toEqual({ id: '7' }) // as a panel can read it
    expect(data.mismatches()).toEqual([{ source: '/api/runs/k1/tasks/zz', problems: ['id: expected a string, got number'] }])
  })

  it('refreshes an answer that was asked for before a time, and keeps it until the new one is there', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    data.watchRead('/app/config', () => {})
    data.refresh('/app/config', clock) // nobody asked for it yet: there is nothing to refresh
    expect(pending).toHaveLength(0)
    data.read('/app/config', Detail, 1)
    clock += 100
    data.refresh('/app/config', clock) // the answer on its way was asked for before
    expect(pending).toHaveLength(1)
    pending[0].resolve({ id: 'a' })
    await Promise.resolve()
    expect(data.readState('/app/config').value).toEqual({ id: 'a' })
    expect(pending).toHaveLength(2)
    pending[1].resolve({ id: 'b' })
    await Promise.resolve()
    expect(data.readState('/app/config').value).toEqual({ id: 'b' })
    data.refresh('/app/config', clock)
    expect(pending).toHaveLength(2)
    data.refresh('/app/config', clock + 1)
    expect(pending).toHaveLength(3)
    expect(data.readState('/app/config')).toEqual({ value: { id: 'b' }, loading: false })
    pending[2].resolve({ id: 'c' })
    await Promise.resolve()
    expect(data.readState('/app/config').value).toEqual({ id: 'c' })
    data.read('/app/config', Detail, 1) // the version it was read for is still the panel's
    expect(pending).toHaveLength(3)
  })

  // A browser has six connections to the app. With five of them held by one slow answer, asked for at each visit, the
  // whole app stood still.
  it('never has two requests for the same answer, however often one comes back to it while forge takes its time', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const leave = data.watchRead('/app/setup', () => {})
    data.read('/app/setup', Detail)
    for (let visit = 0; visit < 5; visit++) {
      clock += 5000
      data.refresh('/app/setup', clock - 2000)
    }
    expect(pending).toHaveLength(1)
    expect(pending[0].signal.aborted).toBe(false) // it comes, and shows
    pending[0].resolve({ id: 'first' })
    await settled()
    expect(data.readState('/app/setup').value).toEqual({ id: 'first' })
    expect(pending).toHaveLength(2) // once for all five

    // Nobody looks when that one is there: the next who does has it read again.
    clock += 5000
    data.refresh('/app/setup', clock)
    leave()
    pending[1].resolve({ id: 'second' })
    await settled()
    expect(pending).toHaveLength(2)
    data.read('/app/setup', Detail)
    expect(pending).toHaveLength(3)
  })

  it('tells who waits for a read that another took the place of when that one ended', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const ended = vi.fn()
    void data.read('/app/chats', Detail, 1).then(ended)
    void data.read('/app/chats', Detail, 2)
    pending[0].reject(new DOMException('The user aborted a request.', 'AbortError'))
    await settled()
    expect(ended).not.toHaveBeenCalled()
    expect(data.readState('/app/chats')).toEqual({ loading: true })
    pending[1].resolve({ id: 'c' })
    await vi.waitFor(() => expect(ended).toHaveBeenCalled())
    expect(data.readState('/app/chats').value).toEqual({ id: 'c' })
  })

  it('tells when a read ended, well or not, to everyone who asked for it', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const ended = vi.fn()
    const path = '/api/runs/k1/executions/e1/transcript'
    const first = data.read(path, Detail, 1).then(ended)
    const same = data.read(path, Detail, 1).then(ended)
    expect(pending).toHaveLength(1)
    await Promise.resolve()
    expect(ended).not.toHaveBeenCalled()
    pending[0].reject(new Error('forge-ui is down'))
    await Promise.all([first, same])
    expect(ended).toHaveBeenCalledTimes(2)
    expect(data.readState(path).error).toBe('forge-ui is down')
    // Read for that version already: nothing to wait for.
    await data.read(path, Detail, 1)
    expect(pending).toHaveLength(1)
  })

  // The app is there before forge's data server is, by seconds on a slow computer: a page that is open by then is
  // refused, and asks again by itself.
  it('asks again for what was refused while forge started, once it runs', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const seen = vi.fn()
    socket.deliver('status', { data_server: { state: 'starting' } })
    data.watchRead('/api/projects', seen)
    data.read('/api/projects', Detail)
    pending[0].reject(new RequestError(503, 'the data server is not running'))
    await settled()
    expect(data.readState('/api/projects')).toEqual({ error: 'the data server is not running', loading: false })
    socket.deliver('status', { data_server: { state: 'starting' } })
    expect(pending).toHaveLength(1)

    socket.deliver('status', { data_server: { state: 'up' } })
    expect(pending).toHaveLength(2)
    pending[1].resolve({ id: 'all' })
    await settled()
    expect(data.readState('/api/projects')).toEqual({ value: { id: 'all' }, loading: false })
    expect(seen).toHaveBeenCalledTimes(2)

    // What was answered stays as it is when forge's data server starts anew; what went in the middle does not.
    data.watchRead('/api/runs/k1/tasks/a', () => {})
    data.read('/api/runs/k1/tasks/a', Detail, 1)
    pending[2].reject(new RequestError(502, 'the data server did not answer'))
    await settled()
    socket.deliver('status', { data_server: { state: 'up' } })
    expect(pending.map((one) => one.path)).toEqual(['/api/projects', '/api/projects', '/api/runs/k1/tasks/a', '/api/runs/k1/tasks/a'])
    pending[3].resolve({ id: 'a' })
    await settled()
    data.read('/api/runs/k1/tasks/a', Detail, 1)
    expect(pending).toHaveLength(4)
  })

  it('asks once more when forge came up while its refusal was on the way, and not for ever', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    data.watchRead('/api/projects', () => {})
    data.read('/api/projects', Detail)
    socket.deliver('status', { data_server: { state: 'up' } })
    expect(pending).toHaveLength(1) // it may still be answered
    pending[0].reject(new TypeError('Failed to fetch'))
    await settled()
    expect(pending).toHaveLength(2)
    pending[1].reject(new RequestError(503, 'the data server is not running'))
    await settled()
    expect(pending).toHaveLength(2)
    expect(data.readState('/api/projects').error).toBe('the data server is not running')
  })

  it('leaves what forge did answer, and what nobody looks at until somebody does', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    data.watchRead('/api/runs/k1/tasks/zz', () => {})
    data.read('/api/runs/k1/tasks/zz', Detail)
    pending[0].reject(new RequestError(404, 'task not found'))
    const stop = data.watchRead('/api/projects', () => {})
    data.read('/api/projects', Detail)
    pending[1].reject(new RequestError(503, 'the data server is not running'))
    await settled()
    stop()
    socket.deliver('status', { data_server: { state: 'up' } })
    expect(pending).toHaveLength(2)
    data.read('/api/projects', Detail)
    expect(pending).toHaveLength(3)
  })

  it('asks again for an answer that is still being counted, until it is whole or nobody looks', async () => {
    const { pending, get } = answers()
    const data = store({ get })
    const List = obj('List', { n: int })
    const stop = data.watchRead('/api/projects', () => {})
    data.read('/api/projects', List, 1)
    pending[0].resolve({ n: 1, counting: true })
    await settled()
    expect(data.readState('/api/projects').value).toEqual({ n: 1, counting: true }) // shown meanwhile
    vi.advanceTimersByTime(1499)
    expect(pending).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(pending).toHaveLength(2)
    pending[1].resolve({ n: 1, counting: true }) // the very same: still not whole
    await settled()
    vi.advanceTimersByTime(1500)
    expect(pending).toHaveLength(3)
    pending[2].resolve({ n: 2 })
    await settled()
    vi.advanceTimersByTime(60_000)
    expect(pending).toHaveLength(3)

    data.read('/api/projects', List, 2)
    pending[3].resolve({ n: 3, counting: true })
    await settled()
    stop()
    vi.advanceTimersByTime(60_000)
    expect(pending).toHaveLength(4) // nobody looks
    data.watchRead('/api/projects', () => {})
    data.read('/api/projects', List, 2) // the same version, and yet not the whole answer
    expect(pending).toHaveLength(5)
  })

  // Each answer that is waited for holds one of the browser's six connections.
  describe('of pages that one has left', () => {
    function pages() {
      const { pending, get } = answers()
      const data = store({ get })
      const show = (id: string) => {
        const leave = data.watchRead(`/x/${id}`, () => {})
        const read = data.read(`/x/${id}`, Detail)
        return { leave, read }
      }
      const waited = () => pending.filter(({ signal }) => !signal.aborted).map(({ path }) => path.slice(3))
      return { data, pending, show, waited }
    }

    it('are waited for no more, but for the two newest', async () => {
      const { data, pending, show, waited } = pages()
      const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(show)
      show('e')
      const other = data.read('/x/other', Detail) // no panel shows it, but somebody waits for it
      for (const one of [b, a, c, d]) one.leave()
      await vi.advanceTimersByTimeAsync(300)
      expect(waited()).toEqual(['c', 'd', 'e', 'other'])
      pending.forEach(({ signal, reject }) => signal.aborted && reject(signal.reason))
      await Promise.all([a.read, b.read]) // who asked hears that it is over

      show('c') // comes back to one that is on its way still, and to one that is not
      show('a')
      expect(waited()).toEqual(['c', 'd', 'e', 'other', 'a'])
      pending.forEach(({ path, resolve }) => resolve({ id: path }))
      await other
      expect(['a', 'c', 'd', 'e', 'other'].map((id) => data.readState(`/x/${id}`).value)).toEqual(['a', 'c', 'd', 'e', 'other'].map((id) => ({ id: `/x/${id}` })))
      expect(data.readState('/x/b').loading).toBe(true)
    })

    it('go on for the next page that shows them too', async () => {
      const { pending, show, waited } = pages()
      const before = ['a', 'b', 'c', 'd'].map(show)
      before.forEach(({ leave }) => leave())
      show('a')
      await vi.advanceTimersByTimeAsync(300)
      expect(waited()).toEqual(['a', 'c', 'd'])
      expect(pending).toHaveLength(4)
    })
  })

  it('drops the oldest answers nobody watches past those it keeps', async () => {
    const { pending, get } = answers()
    const data = store({ get, keep: 2 })
    for (const id of ['a', 'b', 'c']) {
      const stop = data.watchRead(`/x/${id}`, () => {})
      data.read(`/x/${id}`, Detail)
      stop()
    }
    expect(pending.map(({ signal }) => signal.aborted)).toEqual([true, false, false])
    pending.forEach((p) => p.resolve({ id: p.path }))
    await Promise.resolve()
    expect(data.readState('/x/a').loading).toBe(true) // dropped
    expect(data.readState('/x/b').value).toEqual({ id: '/x/b' })
    expect(data.readState('/x/c').value).toEqual({ id: '/x/c' })
  })
})
