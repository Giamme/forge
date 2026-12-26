// How a project grew: the stops chosen from its life, the one map all of them stand on, what is said of each, and the
// film that goes from one to the next. The commits are real ones, in a small repository of their own.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { countsOf, everOf, gap, lasting, movesOf, releasesOf, spread, storyOf } from '../../../internal/extensions/builtin/architecture/map/past.js'
import { Git } from '../../../internal/extensions/builtin/architecture/read/git.js'
import { Keep } from '../../../internal/extensions/builtin/architecture/read/keep.js'
import { markOf, nameOf } from '../../../internal/extensions/builtin/architecture/view/film.js'
import { toTell } from '../../../internal/extensions/builtin/architecture/view/goal.js'
import { heightsOfPast } from '../../../internal/extensions/builtin/architecture/view/heights.js'
import { Inspector } from '../../../internal/extensions/builtin/architecture/view/inspector.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { Scene } from '../../../internal/extensions/builtin/architecture/view/scene.js'
import { absent, atStop, story } from '../../../internal/extensions/builtin/architecture/view/story.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { day } from '../../../internal/extensions/builtin/architecture/view/words.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { readProject } from './read-project.js'

const lines = (n) => 'let a\n'.repeat(n)
const line = (n) => Array.from({ length: n }, (_, i) => ({ commit: `c${i}`, time: i * 1000 }))
const words = (say) => say.map((word) => word.name ?? word).join('')

describe('the stops', () => {
  it('stand evenly over a life, and at a release that is not far', () => {
    expect(spread(line(4), 9)).toEqual([0, 1, 2, 3])
    expect(spread(line(101), 5)).toEqual([0, 25, 50, 75, 100])
    expect(spread(line(101), 5, new Map([['c21', 'v1'], ['c62', 'v2'], ['c80', 'v3']]))).toEqual([0, 21, 50, 80, 100])
    // The first and the last are always among them.
    expect(spread(line(101), 3, new Map([['c1', 'v1'], ['c99', 'v2']]))).toEqual([0, 50, 100])
  })
  it('are called by the releases, not by every tag', () => {
    const tag = (name, commit) => ({ kind: 'tag', name, commit })
    expect(Object.fromEntries(releasesOf([tag('v1.2', 'a'), tag('nightly', 'b'), tag('1.3.0', 'c'), { kind: 'branch', name: 'v9.9', commit: 'd' }]))).toEqual({ a: 'v1.2', c: '1.3.0' })
    // Of two on one commit the shorter; where nothing goes by a number, all of them.
    expect(releasesOf([tag('v1.2', 'a'), tag('v1.2.0-final', 'a')]).get('a')).toBe('v1.2')
    expect(releasesOf([tag('summer', 'a')]).get('a')).toBe('summer')
  })
  it('lie as far apart as there is new between them; a file that moved is not a new one', () => {
    const one = readProject({ 'a/x.js': 'let x', 'a/y.js': 'let y' })
    expect(gap(one, one)).toBe(0)
    const more = gap(one, readProject({ 'a/x.js': 'let x', 'a/y.js': 'let y', 'a/z.js': '' }))
    const moved = gap(one, readProject({ 'b/x.js': 'let x', 'a/y.js': 'let y' }))
    const changed = gap(one, readProject({ 'a/x.js': 'let x = 1', 'a/y.js': 'let y' }))
    expect(more).toBeGreaterThan(moved * 3)
    expect(moved).toBeCloseTo(changed)
    expect(gap(one, readProject({ 'a/x.js': 'let x' }))).toBeGreaterThan(changed * 3)
  })
  it('are named by the hour where two share a day', () => {
    const at = (time, name = '') => ({ time: Date.parse(time) / 1000, name })
    const stops = [at('2026-03-01T09:30:00Z'), at('2026-03-01T17:05:00Z'), at('2026-04-02T10:00:00Z'), at('2026-04-02T12:00:00Z', 'v2')]
    expect(stops.map((_, i) => markOf(stops, i))).toEqual([expect.stringMatching(/^\d\d:\d\d$/), expect.stringMatching(/^\d\d:\d\d$/), expect.stringMatching(/^\d\d:\d\d$/), 'v2'])
    expect([markOf([stops[0], stops[2]], 0), nameOf(stops[3]), nameOf(stops[0])]).toEqual(['', 'v2', day(stops[0].time)])
  })
  it('say how long it took', () => {
    expect([3, 20, 100, 800].map((days) => lasting(days * 86400))).toEqual(['3 days', expect.stringMatching(/week|days/), '3 months', '2 years'])
  })
})

describe('all that was ever there', () => {
  const states = [
    { 'a/x.js': "import '../b/y.js'", 'b/y.js': '', tools: '' },
    { 'a/x.js': 'let x', 'b/y.js': '', 'c.js': "import 'pg'" },
    { 'c.js': "import './c/d.js'", 'c/d.js': '', 'a/x.js': 'let x = 2' },
  ].map((files) => readProject(files))
  const ever = everOf(states)
  it('has each file and each link once, as it was last', () => {
    expect([...ever.files.keys()].sort()).toEqual(['a/x.js', 'b/y.js', 'c.js', 'c/d.js'])
    expect(ever.files.get('a/x.js').blob).toContain('x = 2')
    expect(ever.links.map(({ from, to }) => `${from} > ${to}`).sort()).toEqual(['a/x.js > b/y.js', 'c.js > c/d.js'])
    expect([...ever.wires.systems.keys()]).toEqual([...states[1].wires.systems.keys()])
  })
  it('takes for a folder what was a file before', () => {
    const both = everOf([readProject({ 'lib/run': '', 'lib/run.js': '' }), readProject({ 'lib/run.js/a.js': '' })])
    expect([...both.files.keys()]).toEqual(['lib/run.js/a.js'])
  })
  it('gives each part one place, from the first stop to the last', () => {
    const all = new Atlas({ after: ever, name: 'shop' })
    const scene = new Scene(all)
    const at = states.map((after, i) => new Scene(new Atlas({ after, before: states[i - 1] ?? readProject({}), name: 'shop', like: all }), { like: scene }))
    for (const one of at) for (const id of one.atlas.parts.keys()) if (!one.atlas.get(id).outside) expect(one.at(id), id).toEqual(scene.at(id))
    // A folder with one thing in it stays a folder at a stop, where another came or will come.
    expect(at[2].atlas.parts.has('b')).toBe(true)
    expect(at[2].atlas.get('b').was).toBe('gone')
    expect(at[0].atlas.parts.has('c')).toBe(false)
  })
  it('has heights that go up and down with the lines, against the largest there ever was', () => {
    const all = new Atlas({ after: everOf([readProject({ 'a/x.js': lines(100), 'b/y.js': lines(10) })]), name: 'shop' })
    const heights = heightsOfPast(all, 1, (id) => ({ a: [10, 100], b: [10, 10] })[id] ?? [0, 0])
    const before = heightsOfPast(all, 0, (id) => ({ a: [10, 100], b: [10, 10] })[id] ?? [0, 0])
    expect(heights.of('a')).toBeGreaterThan(before.of('a'))
    expect(heights.of('b')).toBe(before.of('b'))
  })
})

// A shop that began with a script, got a core and a site, moved its core, closed a circle and opened it again.
let repo
let at
const rate = (n) => `export const rate = ${n}\n${lines(8)}`
beforeAll(() => {
  repo = tinyRepo()
  at = {}
  at.readme = repo.commit({ 'README.md': '# Shop' }, 'A word')
  at.script = repo.commit({ 'run.js': lines(3) }, 'It runs')
  at.core = repo.commit({ 'core/price.js': `import './rate.js'\n${lines(12)}`, 'core/rate.js': rate(1) }, 'Prices')
  repo.git('tag', 'v0.1')
  at.word = repo.commit({ 'README.md': '# The shop' }, 'A better word')
  at.site = repo.commit({ 'web/page.js': "import '../core/price.js'\n", 'web/card.js': "import 'pg'\nexport const card = 1\n", 'web/list.js': '' }, 'A site')
  at.circle = repo.commit({ 'core/rate.js': `import '../web/card.js'\n${rate(2)}`, 'web/card.js': "import 'pg'\nimport '../core/price.js'\n" }, 'A circle')
  repo.git('tag', 'v0.2')
  repo.git('mv', 'core', 'shop')
  at.moved = repo.commit({ 'web/page.js': "import '../shop/price.js'\n", 'web/card.js': "import 'pg'\nexport const card = 1\n", 'shop/rate.js': rate(2) }, 'The core gets a better name')
  at.last = repo.commit({ 'web/list.js': lines(40) }, 'A longer list')
}, 30_000)
afterAll(() => repo.end())

let project
let forge
beforeEach(() => {
  project = fakeBridge({}, { base64: true })
  forge = { ...project.bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, ui: { ...project.bridge.ui, toast: vi.fn(async () => {}) } }
})
const pastOf = async (commit = at.last) => {
  const desk = new Desk(forge)
  await desk.open()
  const past = await desk.past(commit)
  return { desk, past, how: { book: desk.book.data, tests: false, packages: false, name: 'shop' } }
}

describe('a life that is read', () => {
  it('has its commits from the first to the last, in pages', async () => {
    const all = await new Git(forge).commits(at.last)
    expect(all.map(({ commit }) => commit)).toEqual(Object.values(at))
    expect(all.every(({ time }, i) => !i || time > all[i - 1].time)).toBe(true)
  })
  it('begins with the first code, and passes over what changed nothing on the map', async () => {
    const { past } = await pastOf()
    expect(past.stops.map(({ commit }) => commit)).toEqual(Object.values(at))
    const news = []
    await past.read({ news: () => news.push(past.stops.length), work: (done, of) => expect(done).toBeLessThanOrEqual(of) })
    expect(past.stops.map(({ commit }) => commit)).toEqual([at.script, at.core, at.site, at.circle, at.moved, at.last])
    expect(past.stops.map(({ name, since }) => [name, since])).toEqual([['', 2], ['v0.1', 1], ['', 2], ['v0.2', 1], ['', 1], ['', 1]])
    expect(news.length).toBe(Object.keys(at).length)
    // It is the same life for whoever asks again.
    const again = await past.read()
    expect(again).toBeUndefined()
    expect(past.ready).toBe(true)
  })
  it('can be stopped, and goes on where it was', async () => {
    const { desk, past } = await pastOf()
    const abort = new AbortController()
    await expect(past.read({ signal: abort.signal, news: () => past.stops.filter(({ state }) => state).length === 3 && abort.abort(new DOMException('enough', 'AbortError')) })).rejects.toThrow('enough')
    expect(past.ready).toBe(false)
    const had = past.stops.filter(({ state }) => state).map(({ state }) => state)
    await past.read()
    expect(past.stops.map(({ state }) => state)).toEqual(expect.arrayContaining(had.filter((state) => past.stops.some((stop) => stop.state === state))))
    expect(await desk.past(at.last)).toBe(past)
  })
  it('asks git once for each content, and keeps apart what only an older commit had', async () => {
    const { desk, past } = await pastOf()
    await past.read()
    // What the last commit holds is kept with what is there now, the rest apart; both are still being written.
    await Promise.all([desk.keep.save(), desk.keepsPast.save()])
    expect(project.paths().filter((path) => path.endsWith('/past-0.bin'))).toHaveLength(1)
    const asked = forge.asked.length
    const other = new Desk(forge)
    await other.open()
    await (await other.past(at.last)).read()
    // Trees, the line and the tags are asked for again; no file is.
    expect(forge.asked.slice(asked).filter((name) => /blob|text|show|cat/.test(name))).toEqual([])
  })
  it('has one map for all of it, each stop against the one before', async () => {
    const { past, how } = await pastOf()
    await past.read()
    const of = async (i) => past.at(i, how)
    expect((await of(0)).get('run.js').was).toBe('new')
    expect((await of(1)).get('core').was).toBe('new')
    expect((await of(2)).get('core').was ?? '').toBe('')
    // The files that moved are known by where they were.
    const moved = await of(4)
    expect(moved.nowAt('core/price.js')).toBe('shop/price.js')
    expect(past.lines('web')).toEqual([0, 0, 3, 3, 3, 43])
    expect(past.files('')).toEqual([1, 3, 6, 6, 6, 6])
    expect(past.grew(5, await of(5))).toEqual([{ id: 'web', by: 40 }])
    // Made once, as long as one looks at it the same way.
    expect(await of(4)).toBe(moved)
    expect(await past.at(4, { ...how, tests: true })).not.toBe(moved)
  })
  it('says in a few words what happened at each', async () => {
    const { past, how } = await pastOf()
    await past.read()
    const said = []
    for (const i of past.stops.keys()) said.push(words(storyOf(past, i, await past.at(i, how))))
    expect(said).toEqual(['It began with run.js', 'New: core', 'New: web. Talks to PostgreSQL', 'core uses web', 'core moved to shop', 'web grew by 40 lines'])
    const counts = await Promise.all([...past.stops.keys()].map(async (i) => countsOf(await past.at(i, how))))
    expect(counts.map(({ circles }) => circles)).toEqual([0, 0, 0, 1, 0, 0])
    expect(counts.map(({ imports }) => imports)).toEqual([0, 1, 2, 4, 2, 2])
    expect(counts.map(({ systems }) => systems)).toEqual([0, 0, 1, 1, 1, 1])
  })
  it('takes what git says of moved files as a map does', () => {
    const { moved, sizes } = movesOf([{ state: 'moved', from: 'a.js', path: 'b.js', more: 1, less: 2 }, { state: 'new', path: 'c.js', more: 3, less: 0 }])
    expect([...moved]).toEqual([['a.js', 'b.js']])
    expect([...sizes]).toEqual([['b.js', [1, 2]], ['c.js', [3, 0]]])
  })
})

describe('what is kept of it', () => {
  it('stands under what the project keeps of today, and is written when all is read', async () => {
    const { bridge } = fakeBridge({}, { base64: true })
    const today = new Keep(bridge)
    today.set('one', { lines: 1 })
    const own = new Keep(bridge, { name: 'past', under: today })
    own.held = true
    own.set('two', { lines: 2 })
    expect([own.get('one'), own.get('two'), own.get('three')]).toEqual([{ lines: 1 }, { lines: 2 }, undefined])
    await own.save()
    expect((await bridge.files.list({ folder: '~own', deep: true })).entries).toEqual([])
    own.held = false
    await own.save()
    const later = new Keep(bridge, { name: 'past' })
    await later.load()
    expect([...later.all.keys()]).toEqual(['two'])
  })
})

describe('the film', () => {
  const size = { width: 900, height: 600 }
  let studio
  let calm
  beforeEach(async () => {
    calm = true
    vi.stubGlobal('matchMedia', () => ({ matches: calm, addEventListener() {} }))
    HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    studio = new Studio(forge, { paint: () => {} })
    const el = document.createElement('div')
    Object.defineProperties(el, { clientWidth: { value: size.width }, clientHeight: { value: size.height } })
    studio.map = new MapView(el, { look: () => studio.look() })
    studio.map.now = () => {} // nothing is painted here
    await studio.open({ id: 'p1', name: 'shop' })
    studio.whole()
    studio.note = vi.fn()
  })
  afterEach(() => {
    studio.clear()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('shows the last stop to who wants no motion, and goes from one to the next', async () => {
    await studio.film.open()
    const { past } = studio.film
    expect([studio.film.at, studio.film.timer, studio.view.tab]).toEqual([past.stops.length - 1, 0, 'changes'])
    expect(studio.compare).toMatchObject({ direct: true, from: at.moved, to: at.last })
    await studio.film.step(-1)
    expect([studio.film.at, studio.atlas.nowAt('core/price.js')]).toEqual([4, 'shop/price.js'])
    await studio.film.choose(0)
    // Before the first there was nothing, and git has a name for that.
    expect(studio.compare).toMatchObject({ from: repo.git('hash-object', '-t', 'tree', '--stdin'), to: at.script, called: ['nothing', nameOf(past.stops[0])] })
    await studio.film.step(-1)
    expect(studio.film.at).toBe(0)
  })
  it.each(['sha1', 'sha256'])('shows what a file at the first stop came with, in a repository of %s', async (names) => {
    const own = tinyRepo(`--object-format=${names}`)
    try {
      own.commit({ 'run.js': 'let a\n' })
      own.commit({ 'core/price.js': 'let b\n' })
      forge.act = gitBridge(own.folder, manifest).act
      await studio.open({ id: 'p2', name: 'own' })
      await studio.film.open()
      await studio.film.choose(0)
      const { one, two } = studio.compare
      expect(await studio.desk.git.diff(one, two, 'run.js', 'run.js')).toContain('+let a')
    } finally {
      own.end()
    }
  })
  it('keeps what one follows, also over the stops at which it is not there', async () => {
    studio.pick(['web'])
    await studio.film.open()
    expect([studio.picked, studio.film.lost]).toEqual([['web'], null])
    await studio.film.go(0)
    expect([studio.picked, studio.film.lost]).toEqual([[], ['web']])
    // Beside the map stands what it will be.
    const beside = document.createElement('div')
    render(absent(new Inspector(studio, document.createElement('div')), studio.film.away), beside)
    expect(beside.textContent).toContain('web')
    expect(beside.textContent).toContain('Not there yet')
    await studio.film.go(2)
    expect([studio.picked, studio.film.lost, studio.film.away]).toEqual([['web'], null, null])
  })
  it('lets go of what is switched off, and follows the file of a function', async () => {
    studio.set({ tests: true })
    studio.picked = ['web/card.js#card']
    await studio.film.open({ at: at.script })
    expect([studio.film.at, studio.film.lost, studio.film.away]).toEqual([0, ['web/card.js'], 'web/card.js'])
    studio.film.lost = ['web/card.test.js']
    expect(studio.film.away).toBeNull()
  })
  it('goes to the last stop before a commit, and stays there', async () => {
    calm = false
    await studio.film.open({ at: at.word })
    const { past } = studio.film
    expect([past.stops[studio.film.at].commit, studio.film.timer]).toEqual([at.core, 0])
    await studio.film.open({ at: true })
    expect(studio.film.at).toBe(0)
  })
  it('gives back the project as it was looked at before', async () => {
    studio.set({ tab: 'health' })
    studio.map.fit('web')
    const { place } = studio.map
    await studio.film.open()
    await studio.film.go(1)
    expect(studio.atlas.get('web')).toBeNull()
    studio.leaveCompare()
    expect([studio.film.on, studio.compare, studio.view.tab, studio.atlas.get('web').was ?? '']).toEqual([false, null, 'health', ''])
    expect(studio.map.place).toEqual(place)
  })
  it('gives it back in the list one asks for', async () => {
    await studio.film.open()
    studio.film.leave('flows')
    expect([studio.film.on, studio.view.tab]).toEqual([false, 'flows'])
  })
  it('reads no further once somebody leaves', async () => {
    const { film: own } = studio
    const { act } = forge
    forge.act = async (name, fields) => {
      const answer = await act(name, fields)
      if (own.reading) studio.leaveCompare()
      return answer
    }
    await expect(own.open()).rejects.toMatchObject({ name: 'AbortError' })
    forge.act = act
    expect([own.on, studio.atlas.files.size]).toEqual([false, 6])
    await own.open()
    expect(own.shown).toBe(true)
  })
  it('comes only where nothing else is asked for before it opens, and in the place of what was asked for before', async () => {
    const pair = { id: 'x', title: 'The core', from: at.script, to: at.core }
    await Promise.all([studio.film.open(), studio.compareWith(pair)])
    expect([studio.film.on, studio.compare.title]).toEqual([false, 'The core'])
    const other = studio.compareWith({ ...pair, id: 'y', title: 'A word', from: at.core, to: at.word }).catch((error) => error.name)
    await studio.film.open()
    expect(await other).toBe('AbortError')
    expect([studio.film.shown, studio.compare.icon]).toEqual([true, 'history'])
    // Asked for twice it opens once.
    studio.film.leave()
    await Promise.all([studio.film.open(), studio.film.open()])
    expect(studio.film.shown).toBe(true)
  })
  it('has the view go along until somebody moves it', async () => {
    await studio.film.open()
    await studio.film.go(0)
    expect(studio.map.whole).toEqual(['run.js'])
    await studio.film.go(2)
    expect(studio.map.whole).toEqual(expect.arrayContaining(['core', 'web', 'run.js']))
    // It goes on doing so when the map is laid out in another way, or is turned.
    studio.set({ layers: true })
    expect(studio.film.leads).toBe(true)
    studio.set({ solid: true })
    studio.map.nudge({ yaw: 0.4 })
    expect(studio.film.leads).toBe(true)
    studio.map.halt({ hand: true })
    expect(studio.film.leads).toBe(false)
    const { at: stage } = studio.map.stage
    await studio.film.go(0)
    expect(studio.map.stage.at).toEqual(stage)
    studio.whole()
    expect(studio.film.leads).toBe(true)
    // Whoever goes to a part keeps it too.
    studio.map.fit('run.js')
    expect(studio.film.leads).toBe(false)
  })
  it('plays from the first stop to the last, and rests there', async () => {
    calm = false
    await studio.film.open({ play: true })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    studio.film.play()
    expect(studio.film.at).toBe(0)
    const { length } = studio.film.past.stops
    for (let i = 1; i < length; i++) {
      await vi.advanceTimersByTimeAsync(1500)
      expect(studio.film.at).toBe(i)
    }
    await vi.advanceTimersByTimeAsync(1500)
    expect([studio.film.at, studio.film.timer]).toEqual([length - 1, 0])
    // It begins again from there.
    studio.film.toggle()
    await vi.advanceTimersByTimeAsync(10)
    expect([studio.film.at, !!studio.film.timer]).toEqual([0, true])
    studio.film.toggle()
    expect(studio.film.timer).toBe(0)
  })
  it('tells every stop in words, with where circles came and went', async () => {
    await studio.film.open()
    await vi.waitFor(() => expect(studio.film.told.filter(Boolean).length).toBe(studio.film.past.stops.length), { timeout: 5000 })
    expect([0, 1, 2, 3, 4, 5].map((i) => studio.film.more(i).circles)).toEqual([0, 0, 0, 1, -1, 0])
    const el = document.createElement('div')
    el.scrollIntoView = () => {}
    Element.prototype.scrollIntoView ??= () => {}
    render(story(studio, () => null), el)
    expect(el.querySelector('h2').textContent).toMatch(/^From 1 to 6 files in /)
    const rows = [...el.querySelectorAll('.stops > li')]
    expect(rows.map((row) => row.querySelector('.said').textContent.trim())).toEqual(['It began with run.js', 'New: core', 'New: web. Talks to PostgreSQL', 'core uses web', 'core moved to shop', 'web grew by 40 lines'])
    expect(rows.map((row) => row.dataset.bad !== undefined)).toEqual([false, false, false, true, false, false])
    expect([rows[3].textContent.includes('1 more circle'), rows[4].textContent.includes('1 circle less')]).toEqual([true, true])
    expect(el.querySelector('[aria-current=step]').closest('li')).toBe(rows[5])
    rows[1].querySelector('.stop').click()
    await vi.waitFor(() => expect(studio.film.at).toBe(1))
    // The Architect is asked with the same stops.
    expect(toTell(studio.film)).toContain(`(v0.1), ${at.core.slice(0, 9)}: New: core`)
  })
  it('has the numbers of a stop beside the map', async () => {
    await studio.film.open()
    await studio.film.go(3)
    const el = document.createElement('div')
    render(atStop({ studio, section: (title, what) => [title, what], some: (_name, all, line) => all.map(line) }), el)
    const rows = Object.fromEntries([...el.querySelectorAll('.numbers > div')].map((row) => [row.querySelector('dt').textContent, row.querySelector('dd').textContent]))
    expect(rows).toMatchObject({ Files: '6', Imports: '4', 'Other systems': '1', Circles: '1' })
    expect(rows).not.toHaveProperty('Broken rules')
    expect(el.querySelector('.who').textContent).toContain('v0.2')
  })
  it('compares a stop with now', async () => {
    studio.readChanged = async () => {} // what the comparison goes on to read is not looked at here
    await studio.film.open()
    await studio.film.go(1)
    await studio.film.compare()
    expect(studio.film.on).toBe(false)
    expect(studio.compare).toMatchObject({ title: 'Since v0.1', from: at.core, direct: true })
    expect(studio.atlas.get('web').was).toBe('new')
  })
  it('does nothing for a project with one commit, and says so', async () => {
    studio.desk.past = async () => ({ line: [{ commit: at.last, time: 1 }] })
    await studio.film.open()
    expect(studio.film.on).toBe(false)
    expect(studio.note).toHaveBeenCalledWith(expect.stringContaining('one commit'), 'info')
  })
})
