// Where the page of Architecture goes when it is opened for something, by another page, an extension or an AI, and what it
// says of itself from then on: by name to the tools of an AI, in words to the Architect.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { aboutOf, openNow } from '../../../internal/extensions/builtin/architecture/view/about.js'
import { Arrivals } from '../../../internal/extensions/builtin/architecture/view/arrive.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge } from './git-bridge.js'
import { smallShop } from './small-shop.js'

const PLACE = 'api/orders/place.js#place'
let repo
let commits
beforeAll(() => {
  ;({ repo, commits } = smallShop())
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }))
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
}, 30_000)
afterAll(() => {
  repo.end()
  vi.unstubAllGlobals()
})

let studio
let arrivals
let say
let find
beforeEach(async () => {
  const { bridge } = fakeBridge()
  studio = new Studio({ ...bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, ui: { ...bridge.ui, toast: vi.fn(async () => {}) } }, { paint: () => {} })
  const el = document.createElement('div')
  Object.defineProperties(el, { clientWidth: { value: 900 }, clientHeight: { value: 600 } })
  studio.map = new MapView(el, { look: () => studio.look() })
  studio.map.now = () => {} // nothing is painted here
  // What the page adds to it (main.js).
  Object.assign(studio, { go: vi.fn(), peek: vi.fn(), seek: vi.fn(), note: vi.fn(), tab: (tab) => studio.set({ tab }) })
  await studio.open({ id: 'p1', name: 'shop' })
  studio.whole()
  ;[say, find] = [vi.fn(), vi.fn()]
  arrivals = new Arrivals(studio, { find, say })
})
afterEach(() => studio.clear())
const about = () => Object.fromEntries(aboutOf(studio).map(({ id, text }) => [id, text]))
const now = () => openNow(studio, studio.map.here)

describe('the page goes', () => {
  it('to a part, to several, and to what is between two', async () => {
    await arrivals.show({ part: 'api/pay' })
    expect(studio.picked).toEqual(['api/pay'])
    expect(now()).toMatchObject({ ref: 'now', parts: ['api/pay'], compare: null, road: null })
    expect(about()['api/pay']).toBe('Picked: `api/pay`, a folder. Uses: system:stripe. Used by: api/orders.')
    await arrivals.show({ road: ['api/orders', 'api/pay'] })
    expect(now()).toMatchObject({ parts: [], road: ['api/orders', 'api/pay'] })
    expect(about().road).toBe('Picked: what `api/orders` uses of `api/pay`:\napi/orders/place.js:2 charge')
  })
  it('into a file, to one function or several of them', async () => {
    await arrivals.show({ parts: [PLACE] })
    expect(studio.picked).toEqual([PLACE])
    expect(studio.go).toHaveBeenCalledWith(PLACE)
    expect(about()[PLACE]).toContain('Who uses it is still read.')
    await vi.waitFor(() => expect(about()[PLACE]).toBe('Picked: the function `place` in api/orders/place.js, lines 5 to 9. Uses: total (api/orders/place.js:11), charge (api/pay/charge.js:1), db (api/db/pool.js:3). Used by: POST /orders (api/routes/orders.js:5).'))
    await arrivals.show({ parts: [PLACE, 'api/pay/charge.js#charge'] })
    expect(studio.picked).toEqual([PLACE, 'api/pay/charge.js#charge'])
  })
  it('along the way from where something comes in, or from a function', async () => {
    await arrivals.show({ way: 'POST /orders' })
    expect(studio.view.tab).toBe('flows')
    expect(now().way).toEqual({ title: 'POST /orders', from: 'POST /orders', steps: 3 })
    expect(about().flow).toBe('Open: the way the code takes from POST /orders, 3 steps. All of it shows: POST /orders, place, charge')
    await arrivals.show({ way: `function ${PLACE}`, step: 1 })
    expect(now().way).toEqual({ title: 'place', from: PLACE, steps: 2, step: 2, name: 'charge', at: 'api/pay/charge.js:1' })
    expect(about().flow).toContain('At step 2: charge (api/pay/charge.js:1); from api/orders/place.js:7, await charge(cart.card, sum); Talks to Stripe')
    await arrivals.show({ way: 'DELETE /all' })
    expect(say).toHaveBeenCalledWith('Nothing that is called DELETE /all comes in here', 'info', { stays: true })
  })
  it('to what a change of a function reaches, and does not take it away when it is asked again', async () => {
    for (let i = 0; i < 2; i++) await arrivals.show({ reach: 'api/pay/charge.js#charge' })
    await vi.waitFor(() => expect(studio.radius?.done).toBe(true))
    expect(now()).toMatchObject({ parts: ['api/pay/charge.js#charge'], reach: 'api/pay/charge.js#charge' })
    expect(about().reach).toBe('The map shows how far a change of `charge` in `api/pay/charge.js:1` would be felt. Felt in 1 address. Tests that would notice: none.')
  })
  it('to two versions, and how far what changed is felt', async () => {
    const compare = { from: commits[0], to: commits[1], direct: true }
    await arrivals.show({ compare, reach: true })
    await vi.waitFor(() => expect(studio.radius?.done).toBe(true))
    expect(studio.compare.title).toBe(`${commits[1].slice(0, 8)} against ${commits[0].slice(0, 8)}`)
    expect(now()).toMatchObject({ compare: { from: commits[0], to: commits[1], direct: true }, reach: '' })
    expect(about()).toMatchObject({ compare: expect.stringContaining('compares two versions of shop'), reach: expect.stringContaining('how far the comparison is felt') })
  })
  it('to the project as it was, from its beginning on, and back from there for what it does now', async () => {
    studio.set({ solid: true })
    await arrivals.show({ parts: [PLACE] })
    await arrivals.show({ past: true, solid: false })
    expect([studio.film.at, studio.film.timer, studio.view.solid]).toEqual([0, 0, false])
    expect(now()).toMatchObject({ ref: commits[0], compare: null, past: { stop: 1, stops: 3 } })
    expect(about().past).toContain('shows how shop grew, at stop 1 of 3: its first code')
    // What is in a file has no life of its own: the file stands for it.
    expect(studio.picked).toEqual(['api/orders/place.js'])
    await arrivals.show({ past: commits[1] })
    expect(studio.film.at).toBe(1)
    // One that is not of this life stands for its end.
    await arrivals.show({ past: 'f'.repeat(40) })
    expect(studio.film.at).toBe(2)
    await arrivals.show({ way: 'POST /orders' })
    expect([studio.film.on, now().way.title]).toEqual([false, 'POST /orders'])
  })
  it('to a line of a file, and says so where the map has no such file', async () => {
    await arrivals.show({ file: 'api/orders/place.js:7' })
    expect(studio.picked).toEqual([PLACE])
    expect(studio.peek).toHaveBeenCalledWith({ path: 'api/orders/place.js', line: 7 })
    await arrivals.show({ file: 'api/none.js' })
    expect(say).toHaveBeenLastCalledWith('There is no api/none.js in this version of shop', 'info', { stays: true })
    await arrivals.show({ file: 'package.json' })
    expect(say).toHaveBeenLastCalledWith('package.json has no place of its own on the map', 'info', { stays: true })
  })
  it('to the map standing up or lying flat, whatever else of its view changes, and before it is there', () => {
    const { map } = studio
    for (const more of [{}, { packages: true }, { tests: true, floors: true }, { layers: true, groups: false }]) {
      studio.set({ solid: true, ...more })
      expect([more, map.camera.flat]).toEqual([more, false])
      studio.set({ solid: false, ...Object.fromEntries(Object.entries(more).map(([key, on]) => [key, !on])) })
      expect([more, map.camera.flat]).toEqual([more, true])
    }
    studio.clear()
    studio.set({ solid: true })
    expect(map.camera.flat).toBe(false)
  })
  it('to a list, and to words in it', async () => {
    await arrivals.show({ tab: 'health' })
    expect(studio.view.tab).toBe('health')
    await arrivals.show({ find: 'pay' })
    expect(find).toHaveBeenCalledWith('pay')
  })
})

describe('the page of one run', () => {
  it('keeps to that run', () => {
    studio.home = { id: 'run k1', run: 'k1' }
    const own = new Arrivals(studio, { scoped: true, find, say })
    expect(own.fits({ run: 'k1', task: 'tax', parts: ['api'] })).toBe(true)
    for (const other of [{ run: 'k2' }, { branch: 'x' }, { compare: { from: 'a', to: 'b' } }, { flow: 'buy' }, { way: 'POST /orders' }, { past: true }]) expect(own.fits(other)).toBe(false)
    expect(arrivals.fits({ past: true })).toBe(true)
  })
  it('has nothing to go back from before its map is there, or where its folder is gone', () => {
    const { atlas } = studio
    studio.home = { id: 'run k1', run: 'k1' }
    const compared = vi.spyOn(studio, 'compareWith').mockResolvedValue()
    studio.atlas = null
    studio.leaveCompare()
    expect(compared).not.toHaveBeenCalled()
    studio.atlas = {}
    studio.leaveCompare()
    expect(compared).toHaveBeenCalledWith(studio.home)
    studio.atlas = atlas
  })
})

it('says nothing while there is no map', () => {
  studio.atlas = null
  expect(aboutOf(studio)).toEqual([])
})
