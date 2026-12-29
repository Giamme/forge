// A project with more files than are read at once: every folder has its share, the rest is there by name until somebody
// looks closer, and two states of it still differ only in what was changed.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { nearIn, restIn } from '../../../internal/extensions/builtin/architecture/ai/ask.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { changesOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { findingsOf } from '../../../internal/extensions/builtin/architecture/map/health.js'
import { linkWords, overviewWords } from '../../../internal/extensions/builtin/architecture/map/words.js'
import { Keep } from '../../../internal/extensions/builtin/architecture/read/keep.js'
import { planOf } from '../../../internal/extensions/builtin/architecture/read/scan.js'
import { isShared, sharesOf } from '../../../internal/extensions/builtin/architecture/read/shares.js'
import { Inspector } from '../../../internal/extensions/builtin/architecture/view/inspector.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { factsOf } from '../../../internal/extensions/builtin/architecture/view/paint.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { linksIn } from './read-project.js'

const line = (length, of) => Array.from({ length }, (_, i) => of(i))

describe('the share of a folder', () => {
  const paths = [...line(100, (i) => `big/f${i}.js`), ...line(30, (i) => `mid/f${i}.js`), ...line(3, (i) => `small/f${i}.js`)]
  const taken = (paths, shares) => Map.groupBy(paths.filter((path) => isShared(path, shares)), (path) => path.split('/')[0])

  it('is as much as any other’s, and all of a small one', () => {
    const shares = sharesOf(paths, 40)
    expect([shares.code.get('small'), shares.code.get('big') * 100, shares.code.get('mid') * 30]).toEqual([1, expect.closeTo(18.5), expect.closeTo(18.5)])
    const all = taken(paths, shares)
    expect(all.get('small')).toHaveLength(3)
    // A lot is drawn for each file, so it is about that many.
    for (const folder of ['big', 'mid']) expect(Math.abs(all.get(folder).length - 18.5)).toBeLessThan(9)
  })
  it('is all of it where the project is small enough', () => {
    expect(sharesOf(paths, 133)).toBeNull()
    expect(isShared('any/where.js', null)).toBe(true)
  })
  it('goes down the folders: what is deep in a small one is read whole too', () => {
    const deep = [...line(60, (i) => `big/f${i}.js`), 'small/a/b/c.js', 'small/a/d.js']
    const shares = sharesOf(deep, 20)
    expect(['small/a/b', 'small/a'].map((folder) => shares.code.get(folder))).toEqual([1, 1])
    expect(shares.code.get('big') * 60).toBeCloseTo(18)
  })
  it('begins with what stands for the folder, and leaves tests for last', () => {
    const more = [...paths, 'big/index.js', 'big/package.json', ...line(9, (i) => `tests/t${i}.test.js`)]
    const shares = sharesOf(more, 40)
    expect(['big/index.js', 'big/package.json', 'tests/t1.test.js'].map((path) => isShared(path, shares))).toEqual([true, true, false])
    // With room to spare they come too.
    expect(isShared('tests/t1.test.js', sharesOf(more, 143))).toBe(true)
  })
  it('has the same files in every state of the project, and in a new folder as many as in the one it is in', () => {
    const shares = sharesOf(paths, 40)
    const [had, now] = [taken(paths, shares), taken([...paths, ...line(40, (i) => `big/new/n${i}.js`)], shares)]
    expect(now.get('mid')).toEqual(had.get('mid'))
    expect(had.get('big').every((path) => now.get('big').includes(path))).toBe(true)
    expect(now.get('big').length - had.get('big').length).toBeLessThan(20)
    expect(isShared('fresh/a.js', shares)).toBe(true)
  })
})

// A shop of three folders: in each a file uses the next one, and all of web use core/index.js.
const SHOP = {
  ...Object.fromEntries(line(30, (i) => [`web/p${i}.js`, `import './p${(i + 1) % 30}.js'\nimport '../core/index.js'\n// ${'x'.repeat(40)}\n`])),
  ...Object.fromEntries(line(20, (i) => [`core/c${i}.js`, `export const c${i} = ${i}\n`])),
  'core/index.js': "export { c1 } from './c1.js'\n",
  'tools/make.js': "import '../core/index.js'\n",
}
const LIMIT = { files: 14, named: 100 }

let repo
let at
beforeAll(() => {
  repo = tinyRepo()
  at = { first: repo.commit(SHOP, 'First') }
  // The second commit changes files of which most are there by name only, and brings one more.
  at.second = repo.commit({ 'web/p3.js': "import '../tools/make.js'\n", 'web/p4.js': SHOP['web/p4.js'].replace('./p5.js', './p9.js'), 'web/fresh.js': "import './p3.js'\n", 'core/c7.js': null }, 'Second')
}, 30_000)
afterAll(() => repo.end())

const small = (limit = LIMIT) => {
  const reading = Object.getOwnPropertyDescriptor(Desk.prototype, 'reading').get
  vi.spyOn(Desk.prototype, 'reading', 'get').mockImplementation(function () {
    return { ...reading.call(this), plan: (paths) => (this.plan ??= planOf(paths, limit)) }
  })
}
let bridge
let desk
beforeEach(async () => {
  small()
  bridge = { ...fakeBridge({}, { base64: true }).bridge, ...gitBridge(repo.folder, manifest) }
  desk = new Desk(bridge)
  await desk.open()
})
afterEach(() => vi.restoreAllMocks())
const byName = (state) => [...state.facts].filter(([, said]) => said.unread).map(([path]) => path)

describe('a state of it', () => {
  it('has every file, and says of those it did not read no more than their names and about how long they are', async () => {
    const state = await desk.state(at.first)
    expect([state.files.size, state.left]).toEqual([52, 0])
    expect(state.unread).toBe(byName(state).length)
    expect(state.files.size - state.unread).toBeGreaterThan(6)
    expect(state.files.size - state.unread).toBeLessThan(26)
    expect(state.facts.get('tools/make.js').unread).toBeUndefined()
    const [path] = byName(state).filter((one) => one.startsWith('web/'))
    expect(state.facts.get(path)).toMatchObject({ unread: true, uses: [], names: [], offers: [] })
    expect(state.facts.get(path).lines).toBeGreaterThan(1)
    expect(state.facts.get(path).lines).toBeLessThan(8)
  })
  it('leaves out what there is no place for, and says how much', async () => {
    vi.restoreAllMocks()
    small({ files: 14, named: 30 })
    const state = await desk.state(at.first)
    expect(state.files.size + state.left).toBe(52)
    expect(state.left).toBeGreaterThan(10)
  })
  it('grows where somebody looks closer, for good', async () => {
    const state = await desk.state(at.first)
    const late = byName(state).filter((path) => path.startsWith('web/'))
    const had = state.links.length
    const [facts, asked] = [state.facts, bridge.asked.length]
    expect(await desk.more([state], late)).toBe(true)
    expect([byName(state).some((path) => path.startsWith('web/')), state.facts === facts, bridge.asked.length - asked]).toEqual([false, false, 1])
    expect(state.links.length).toBeGreaterThan(had)
    expect(linksIn(state)).toEqual(expect.arrayContaining(['web/p0.js -> web/p1.js', 'web/p29.js -> web/p0.js']))
    expect(await desk.more([state], late)).toBe(false)
    // Another state has them read too, though nobody looked closer there.
    expect(byName(await desk.state(at.second)).filter((path) => late.includes(path))).toEqual([])
  })
  it('takes a file off that turns out to be written by a program', async () => {
    const made = tinyRepo()
    try {
      const commit = made.commit({ ...SHOP, ...Object.fromEntries(line(40, (i) => [`gen/g${i}.js`, `// Code generated by a program. DO NOT EDIT.\nexport const g = ${i}\n`])) })
      const other = new Desk({ ...fakeBridge({}, { base64: true }).bridge, ...gitBridge(made.folder, manifest) })
      await other.open()
      const state = await other.state(commit)
      const late = byName(state).filter((path) => path.startsWith('gen/'))
      expect(late.length).toBeGreaterThan(10)
      await other.more([state], late)
      expect([...state.files.keys()].filter((path) => path.startsWith('gen/'))).toEqual([])
    } finally {
      made.end()
    }
  })
})

describe('two states of it', () => {
  it('are read as far as each other, so that nothing looks new or gone that was only not read', async () => {
    const both = await desk.between({ from: at.first, to: at.second })
    const { before, after } = both
    // Whatever changed is read on both sides.
    for (const path of ['web/p3.js', 'web/p4.js']) expect([before, after].map((state) => !!state.facts.get(path).unread)).toEqual([false, false])
    expect([!!after.facts.get('web/fresh.js').unread, !!before.facts.get('core/c7.js').unread]).toEqual([false, false])
    const same = (state) => byName(state).filter((path) => before.files.has(path) && after.files.has(path))
    expect(same(before)).toEqual(same(after))
    const atlas = desk.atlas({ ...both, name: 'shop' })
    const links = atlas.links.filter((link) => link.was).map(({ was, from, to }) => `${was} ${from} -> ${to}`)
    expect(links.sort()).toEqual(['gone web/p3.js -> core/index.js', 'gone web/p3.js -> web/p4.js', 'gone web/p4.js -> web/p5.js', 'new web/fresh.js -> web/p3.js', 'new web/p3.js -> tools/make.js', 'new web/p4.js -> web/p9.js'])
    expect(atlas.root.count).toEqual({ new: 1, gone: 1 })
    expect(changesOf(atlas).length).toBeGreaterThan(0)
  })
})

describe('the map of it', () => {
  it('says how much of a part was read, and finds nothing in what was not', async () => {
    const state = await desk.state(at.first)
    const atlas = desk.atlas({ after: state, name: 'shop' })
    const [web, core] = ['web', 'core'].map((id) => atlas.get(id))
    expect([atlas.root.files, atlas.root.unread]).toEqual([52, state.unread])
    expect(web.unread + core.unread).toBe(state.unread)
    expect(factsOf(web, 'languages')).toBe(`30 files · ${30 - web.unread} read`)
    expect(factsOf({ ...web, unread: 30 }, 'languages')).toBe('30 files · not read')
    // Nothing uses most of these files, as far as one can see.
    expect(findingsOf(atlas).map(({ kind }) => kind)).not.toContain('alone')
    expect(overviewWords(atlas, { of: 'web' })).toContain(`Of these ${30 - web.unread} were read`)
    expect(linkWords(atlas, 'core', 'tools')).toContain('uses')
    expect(linkWords(atlas, 'web/p0.js', 'tools')).toMatch(/^Nothing in the code that was read joins /)
  })
  it('has what an AI asks about read before it answers', async () => {
    const state = await desk.state(at.first)
    const project = { id: 'p1', name: 'shop' }
    const atlas = desk.atlas({ after: state, name: 'shop' })
    const more = await restIn(desk, project, atlas, ['web', ''])
    expect([more.get('web').unread, more.get('core').unread]).toEqual([0, atlas.get('core').unread])
    expect(await restIn(desk, project, more, ['web'])).toBe(more)
    expect((await nearIn(desk, project, more, ['core'])).root.unread).toBe(0)
  })
})

describe('what is kept of it', () => {
  const words = (i) => ({ lines: i, says: [`${Math.sin(i)}${Math.cos(i)}`.repeat(3)] })
  // Files of some eight each.
  const small = { share: 1_000 }
  const writing = async (bridge, keep, names) => {
    const put = vi.spyOn(bridge.files, 'put')
    names.forEach((name, i) => keep.set(name, words(i)))
    await keep.save()
    const paths = put.mock.calls.map(([{ path }]) => path.split('/').at(-1))
    put.mockRestore()
    return paths
  }
  const line = (count, from = 0) => Array.from({ length: count }, (_, i) => `one${from + i}`)
  const later = async (bridge, more) => {
    const keep = new Keep(bridge, { ...small, ...more })
    await keep.load()
    return keep
  }

  it('is as much as there is room for, the same each time, and what one asked for goes before the rest', async () => {
    const { bridge } = fakeBridge({}, { base64: true })
    const room = { most: 3_000 }
    const keep = new Keep(bridge, { ...small, ...room })
    await writing(bridge, keep, line(400))
    const first = [...(await later(bridge, room)).all.keys()]
    expect(first.length).toBeGreaterThan(20)
    expect(first.length).toBeLessThan(400)
    await writing(bridge, keep, line(60, 400))
    const second = await later(bridge, room)
    expect([...second.all.keys()].slice(0, first.length)).toEqual(first)
    // Another day only two of them are asked for, and many others.
    for (const name of ['one3', 'one5']) expect(second.get(name).lines).toBe(Number(name.slice(3)))
    await writing(bridge, second, line(400, 1000))
    expect([...(await later(bridge, room)).all.keys()].slice(0, 4)).toEqual(['one3', 'one5', 'one1000', 'one1001'])
    const { entries } = await bridge.files.list({ folder: '~own', path: 'read', deep: true })
    expect(entries.filter(({ dir }) => !dir).reduce((sum, { size }) => sum + size, 0)).toBeLessThanOrEqual(room.most)
  })
  it('takes no more writing than there is new, and loses no more than the one file that cannot be read', async () => {
    const { bridge, put } = fakeBridge({}, { base64: true })
    const keep = new Keep(bridge, small)
    const all = await writing(bridge, keep, line(50))
    expect(all).toEqual(all.map((_, i) => `facts-${i}.bin`))
    expect(all.length).toBeGreaterThan(5)
    const last = all.length - 1
    // The last file has room for another, and the next begins a new one.
    expect(await writing(bridge, keep, ['a'])).toEqual([`facts-${last}.bin`])
    expect(await writing(bridge, keep, line(8, 100))).toEqual([`facts-${last}.bin`, `facts-${last + 1}.bin`])
    const names = [...line(50), 'a', ...line(8, 100)]
    expect([...(await later(bridge)).all.keys()].sort()).toEqual(names.toSorted())
    put(`${await keep.place()}/facts-2.bin`, new Uint8Array([1, 2, 3]))
    const next = await later(bridge)
    const lost = names.filter((name) => !next.all.has(name))
    expect(lost).toEqual(keep.pieces[2].names)
    // Its number is the next that is taken.
    expect(await writing(bridge, next, line(8, 200))).toContain('facts-2.bin')
    expect((await later(bridge)).all.size).toBe(names.length - lost.length + 8)
  })
})

describe('the page over it', () => {
  const COUNT = 1_700
  let large
  let studio
  let hands
  beforeAll(() => {
    large = tinyRepo()
    const files = Object.fromEntries(line(COUNT, (i) => [`parts/m${i % 17}/f${i}.js`, `import './f${i < 17 ? i + 17 : i - 17}.js'\n`]))
    large.commit({ ...files, 'app/main.js': "import '../parts/m0/f0.js'\n" }, 'First')
    large.commit({ 'app/main.js': "import '../parts/m1/f1.js'\n" }, 'Second')
  }, 60_000)
  afterAll(() => large.end())
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
    vi.restoreAllMocks()
    small({ files: 900, named: 5_000 })
    const { bridge: own } = fakeBridge({}, { base64: true })
    hands = gitBridge(large.folder, manifest)
    const forge = { ...own, ...hands, project: { get: async () => ({ id: 'p1', name: 'many', root: '/many' }) }, ui: { ...own.ui, toast: vi.fn(async () => {}) } }
    studio = new Studio(forge, { paint: () => {} })
    const view = document.createElement('div')
    Object.defineProperties(view, { clientWidth: { value: 900 }, clientHeight: { value: 600 } })
    studio.map = new MapView(view, { look: () => studio.look() })
    studio.map.now = () => {} // nothing is painted here
  })
  afterEach(() => {
    studio.clear()
    vi.unstubAllGlobals()
  })
  const pane = () => {
    const el = document.createElement('div')
    new Inspector(studio, el).draw()
    return el.textContent.replace(/\s+/g, ' ')
  }
  const rest = async (what = () => !studio.work && !studio.early) => {
    while (!what()) await new Promise((done) => setTimeout(done, 5))
  }

  it('shows by the names of its files before they are read, and goes on with that after something else', async () => {
    vi.restoreAllMocks()
    small({ files: 5_000, named: 5_000 })
    const early = []
    await studio.open({ id: 'p1', name: 'many' }, {
      first: () => {
        early.push([studio.early, studio.atlas.root.files, studio.atlas.links.length, hands.asked.includes('blobs')])
        // Somebody does not wait for it.
        void studio.compareWith({ id: 'two', title: 'Two', from: 'HEAD~1', to: 'HEAD', direct: true })
      },
    })
    expect(early).toEqual([[true, COUNT + 1, 0, false]])
    await rest(() => studio.compare && !studio.work)
    expect([studio.sketch, studio.early, studio.compare.changes.length > 0]).toEqual([true, false, true])
    studio.leaveCompare()
    await rest()
    expect([studio.sketch, studio.atlas.root.files, studio.atlas.root.unread]).toEqual([false, COUNT + 1, 0])
    expect(studio.atlas.links.length).toBeGreaterThan(COUNT - 10)
  })
  it('reads the rest of a part where one asks for it, and a small one when it is picked', async () => {
    await studio.open({ id: 'p1', name: 'many' })
    await rest()
    const { files, unread } = studio.atlas.root
    expect([files, unread > 400, unread < files]).toEqual([COUNT + 1, true, true])
    studio.pick(['parts'])
    expect(pane()).toMatch(/of its files are read\.\s*Read the rest/)
    studio.pick(['parts/m3'])
    await rest(() => studio.atlas.get('parts/m3').unread === 0)
    expect(studio.atlas.get('parts/m4').unread).toBeGreaterThan(0)
    await studio.readRest('parts')
    expect([studio.atlas.root.unread, studio.picked]).toEqual([0, ['parts/m3']])
    expect(pane()).not.toContain('Read the rest')
  })
})
