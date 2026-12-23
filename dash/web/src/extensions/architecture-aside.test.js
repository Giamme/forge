// The reading beside the page: threads that look into the files and tell what commits changed. Here worker.js runs in
// this thread, and hears and says only what can be copied, as between two.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Aside } from '../../../internal/extensions/builtin/architecture/aside.js'
import { Desk, tell } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Git } from '../../../internal/extensions/builtin/architecture/read/git.js'
import { lookAll } from '../../../internal/extensions/builtin/architecture/read/scan.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const LONG = 400_000 // of a file, so that a few are worth a thread
const FILES = {
  ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`web/p${i}.js`, `import '../core/c${i}.js'\nexport function page${i}() {}\n// ${'x'.repeat(LONG)}\n`])),
  ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`core/c${i}.js`, `export const c${i} = ${i}\n`])),
  'package.json': '{ "name": "shop", "dependencies": { "pg": "8" } }',
}

let repo
let head
let hear // what worker.js does with a message
let page // who hears what it says
beforeAll(async () => {
  repo = tinyRepo()
  repo.commit(FILES, 'First')
  head = repo.commit({ 'core/c1.js': "import '../web/p1.js'\nexport const c1 = 1\n" }, 'Second')
  vi.stubGlobal('addEventListener', (_, work) => (hear = work))
  vi.stubGlobal('postMessage', (data) => page?.onmessage?.({ data: structuredClone(data) }))
  await import('../../../internal/extensions/builtin/architecture/worker.js')
}, 30_000)
afterAll(() => {
  repo.end()
  vi.unstubAllGlobals()
})

let bridge
let git
let files
beforeEach(async () => {
  bridge = { ...fakeBridge({}, { base64: true }).bridge, ...gitBridge(repo.folder, manifest) }
  git = new Git(bridge)
  files = (await git.tree(head)).map(({ blob, size, path }) => ({ blob, size, paths: [path] }))
})
// thread starts worker.js for a page.
const thread = () => {
  const all = []
  return {
    all,
    start: () => {
      page = { ended: false, heard: [], postMessage: (data) => (page.heard.push(data), hear({ data: structuredClone(data) })), terminate: () => (page.ended = true) }
      all.push(page)
      return page
    },
  }
}
// slow is a thread that keeps its orders until it is told to go on.
const slow = () => {
  const all = []
  const start = () => {
    const one = { orders: [], stopped: [], ended: false, terminate: () => (one.ended = true) }
    one.postMessage = (data) => (data.stop ? one.stopped.push(data.id) : one.orders.push(data))
    one.answer = (done = []) => one.onmessage({ data: { id: one.orders.shift().id, done } })
    all.push(one)
    return one
  }
  return { all, start }
}
const looked = async (looks, more = {}) => {
  const out = new Map()
  await looks({ git, files, say: (blob, said) => out.set(blob, said), ...more })
  return out
}
const order = (aside, what, more = {}) => aside.run(what, what, { bridge, ...more })

describe('what files say', () => {
  it('is the same whoever looks, and the thread asks for them through the page', async () => {
    const { all, start } = thread()
    const [here, there] = [await looked(lookAll), await looked(new Aside(start).looks)]
    expect(there).toEqual(here)
    expect(here.size).toBe(files.length)
    expect(all).toHaveLength(1)
    expect(all[0].heard.map(({ what }) => what).filter(Boolean)).toEqual(['look'])
    // The answer of git came back to it.
    expect(all[0].heard.some(({ ask, done }) => ask && done?.stdout?.includes('page1'))).toBe(true)
  })
  it('is read here where that is little', async () => {
    const { all, start } = thread()
    files = files.filter(({ size }) => size < 1000)
    expect((await looked(new Aside(start).looks)).size).toBe(6)
    expect(all).toHaveLength(0)
  })
  it('is read here where no thread comes up, and none is asked for again', async () => {
    const here = await looked(lookAll)
    const refuses = vi.fn(() => {
      throw new Error('no workers here')
    })
    const aside = new Aside(refuses)
    expect(await looked(aside.looks)).toEqual(here)
    expect(await looked(aside.looks)).toEqual(here)
    expect(refuses).toHaveBeenCalledTimes(1)
    expect(await looked(new Aside().looks)).toEqual(here)
    // One that comes up and then can't be run gives its orders back.
    const { all, start } = slow()
    const broken = new Aside(start)
    const asked = looked(broken.looks)
    all[0].onerror({ preventDefault() {} })
    expect(await asked).toEqual(here)
    expect(all[0].ended).toBe(true)
  })
})

describe('the threads', () => {
  it('have two orders each, and the others wait in line', async () => {
    const { all, start } = slow()
    const aside = new Aside(start, { hands: 2 })
    const done = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => order(aside, name))
    const said = () => all.map(({ orders }) => orders.map(({ what }) => what).join(''))
    expect(said()).toEqual(['ac', 'bd'])
    all[1].answer('B')
    expect([await done[1], said()]).toEqual(['B', ['ac', 'de']])
    all[0].answer('A')
    expect([await done[0], said(), aside.line]).toEqual(['A', ['cf', 'de'], []])
  })
  it('go when there is nothing left to do for a while, and come back', async () => {
    vi.useFakeTimers()
    try {
      const { all, start } = slow()
      const aside = new Aside(start, { hands: 1 })
      const one = order(aside, 'a')
      vi.advanceTimersByTime(60_000)
      expect(all[0].ended).toBe(false)
      all[0].answer()
      await one
      vi.advanceTimersByTime(60_000)
      expect([all[0].ended, aside.hands]).toEqual([true, []])
      void order(aside, 'b')
      expect(all).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })
  it('stop with what nobody waits for any more, and what is in line is not begun', async () => {
    const { all, start } = slow()
    const aside = new Aside(start, { hands: 1 })
    const [one, two] = [new AbortController(), new AbortController()]
    const asked = [order(aside, 'a', { signal: one.signal }), order(aside, 'b'), order(aside, 'c', { signal: two.signal })]
    const ends = Promise.allSettled([asked[0], asked[2]])
    two.abort(new Error('enough'))
    one.abort(new Error('enough'))
    expect((await ends).map(({ reason }) => reason.message)).toEqual(['enough', 'enough'])
    expect([all[0].stopped, aside.line]).toEqual([[1], []])
    // One that is over before it is given is not given at all.
    await expect(order(aside, 'd', { signal: one.signal })).rejects.toThrow('enough')
    expect(all[0].orders.map(({ what }) => what)).toEqual(['a', 'b'])
  })
})

describe('what a commit changed', () => {
  const pair = { from: 'HEAD~1', to: 'HEAD', direct: true }
  it('is told in the same words, with what people wrote on the map', async () => {
    const desk = new Desk(bridge, { aside: new Aside(thread().start) })
    await desk.open()
    await desk.book.change({ title: 'Name it', edits: [[['parts', 'core', 'title'], 'The core']] })
    const here = tell(desk.atlas(await desk.between(pair)))
    expect(here).toMatchObject({ count: expect.any(Number), files: 1 })
    expect(JSON.stringify(here)).toContain('The core')
    expect(await desk.aside.told(desk, pair)).toEqual(here)
  })
  it('is left to the page where no thread comes up', async () => {
    const desk = new Desk(bridge)
    await desk.open()
    expect(await new Aside().told(desk, pair)).toBeNull()
  })
  it('that can’t be told says why, and of which kind the fault is', async () => {
    const desk = new Desk(bridge, { aside: new Aside(thread().start) })
    await desk.open()
    await expect(desk.aside.told(desk, { from: 'nowhere', to: 'HEAD' })).rejects.toThrow('This project has no branch, tag or commit nowhere')
    bridge.act = async () => {
      throw Object.assign(new Error('git is not here'), { kind: 'missing' })
    }
    await expect(new Aside(thread().start).told(desk, { from: 'HEAD~1', to: 'HEAD' })).rejects.toMatchObject({ kind: 'missing' })
  })
})
