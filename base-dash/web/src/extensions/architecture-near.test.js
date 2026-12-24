// The map from near by, where one sees the code of a function: what one looks at stays in the view while the map stands
// up, turns and lies flat again, its file keeps its name, what leaves the window says where it goes, and all of it can be
// saved as a drawing.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { enter } from '../../../internal/extensions/builtin/architecture/map/things.js'
import { bowed, sharesFrom, sharesOf } from '../../../internal/extensions/builtin/architecture/view/bows.js'
import { cameraOf } from '../../../internal/extensions/builtin/architecture/view/camera.js'
import { press } from '../../../internal/extensions/builtin/architecture/view/commands.js'
import { heightsOf } from '../../../internal/extensions/builtin/architecture/view/heights.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { Painter } from '../../../internal/extensions/builtin/architecture/view/paint.js'
import { SvgPen } from '../../../internal/extensions/builtin/architecture/view/pen.js'
import { Scene } from '../../../internal/extensions/builtin/architecture/view/scene.js'
import { Solid } from '../../../internal/extensions/builtin/architecture/view/solid.js'
import { CARD } from '../../../internal/extensions/builtin/architecture/view/written.js'
import { deskOf, readProject } from './read-project.js'

const VIEW = join(import.meta.dirname, '../../../internal/extensions/builtin/architecture/view')
const SELL = `import { price } from '../core/price.js'

export function sell(cart) {
  if (!cart.length) return null
  return cart.map((one) => price(one))
}

export const sum = (all) =>  all.reduce((a, b) => a + b, 0)
`
const FILES = {
  'web/sell.js': SELL,
  'web/page.js': `import { sell } from './sell.js'\n${'let a\n'.repeat(60)}`,
  'core/price.js': "import { read } from '../store/read.js'\n\nexport function price(one) {\n  return read(one).cents\n}\n",
  'core/tax.js': 'let a\n'.repeat(9),
  'store/read.js': "import pg from 'pg'\n\nexport const read = (one) => pg.query(one)\n",
}
const LAYERS = { layers: [{ id: 'top', title: 'Pages' }, { id: 'mid', title: 'Rules' }, { id: 'low', title: 'Data' }], parts: { web: { layer: 'top' }, core: { layer: 'mid' }, store: { layer: 'low' } } }
const [SOLD, PRICE] = ['web/sell.js#sell', 'core/price.js#price']
const COLOURS = { dark: true, sans: 'sans-serif', mono: 'monospace', ...Object.fromEntries('desk module module2 key field rule rule2 strong ink ink2 muted green amber red add addInk del delInk warnInk chart1 chart2 chart3 chart4 chart5 chart6 ground road street uses used usesInk usedInk newLine goneLine stageLine'.split(' ').map((name, i) => [name, `#${String(100000 + i * 7919).slice(0, 6)}`])) }
const size = { width: 900, height: 600 }
const near = (one, two, by = 6) => one.forEach((value, i) => expect(value).toBeCloseTo(two[i], by))

let desk
beforeAll(async () => {
  // What a canvas gives, and jsdom lacks.
  const nothing = () => {}
  const pen = new Proxy({ measureText: (text) => ({ width: text.length * 6 }), getImageData: () => ({ data: [40, 50, 60, 255] }), createLinearGradient: () => ({ addColorStop: nothing }), createRadialGradient: () => ({ addColorStop: nothing }) }, { get: (own, key) => own[key] ?? nothing, set: () => true })
  HTMLCanvasElement.prototype.getContext = () => pen
  vi.stubGlobal('Path2D', class { addPath() {} moveTo() {} lineTo() {} rect() {} arc() {} ellipse() {} roundRect() {} closePath() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} })
  desk = await deskOf()
})
// entered is the project with what is in its files on the map.
async function entered() {
  const atlas = new Atlas({ after: readProject(FILES), name: 'shop', book: tidy(LAYERS) })
  enter(atlas, await desk.insides(atlas, ['web/sell.js', 'core/price.js', 'store/read.js']))
  return atlas
}

describe('what one looks at', () => {
  let map
  const pass = (ms = 3000) => vi.advanceTimersByTime(ms)
  // sees says whether all of a part is in the view.
  const sees = (id) => {
    const { x, y, width, height } = map.frame(id)
    return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height
  }
  // Here the map moves, by a clock that these tests turn.
  beforeEach(async () => {
    const atlas = await entered()
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const el = document.createElement('div')
    Object.defineProperties(el, { clientWidth: { value: size.width }, clientHeight: { value: size.height } })
    map = new MapView(el, { look: () => ({ picked: [], lit: null, mode: '', calm: true, heights: heightsOf(map.scene.atlas, 'lines') }) })
    map.now = () => {} // nothing is painted here
    map.colours = COLOURS
    map.show(new Scene(atlas, {}))
    map.fit('', { smooth: false })
  })
  afterEach(() => vi.useRealTimers())

  it('is in the view in the end where the map stands up in the same moment as one goes there', () => {
    const [up, go] = [() => map.rise(true), () => map.arrive(SOLD, PRICE)]
    for (const [name, moves] of [['up first', [up, go]], ['there first', [go, up]], ['up on the way', [go, () => pass(120), up]], ['there while it rises', [up, () => pass(300), go]]]) {
      map.rise(false)
      map.fit('', { smooth: false })
      pass()
      for (const move of moves) move()
      pass()
      expect([name, map.camera.flat, map.tilting, map.flying, sees(PRICE)]).toEqual([name, false, null, 0, true])
      // And nobody has moved it: turning it still goes round that.
      expect(map.left).toBe(false)
      map.rise(false)
      pass()
      expect([name, map.camera.flat, sees(PRICE)]).toEqual([name, true, true])
    }
  })
  it('stays there while one stands the map up by hand, tilts and turns it, and lies it down again', () => {
    map.fit(SOLD, { smooth: false })
    map.halt({ hand: true })
    map.stage.set({ ...map.stage.at, x: map.stage.at.x + 30, y: map.stage.at.y - 20 })
    expect(map.left).toBe(true)
    const { id, x, y } = map.looked
    expect(id).toBe(SOLD)
    // Each time it is the roof of that function there, however high it stands over the sheet.
    const holds = () => near(map.put(x, y, map.reach(SOLD)[1]), map.middle, 3)
    for (const move of [() => map.rise(true), () => map.nudge({ tilt: 0.3 }), () => map.nudge({ yaw: 0.8 }), () => map.nudge({ yaw: -2.4, tilt: -0.5 }), () => map.rise(false)]) {
      move()
      for (let i = 0; i < 5; i++) {
        pass(150)
        holds()
      }
      pass()
      holds()
    }
    expect(map.camera.flat).toBe(true)
  })
  it('stays there while the layers come together and go apart', () => {
    map.show(new Scene(map.scene.atlas, { layers: true }))
    map.rise(true)
    pass()
    map.fit('store', { smooth: false })
    map.halt({ hand: true })
    map.stage.set({ ...map.stage.at, x: map.stage.at.x + 25 })
    map.whole = null
    const { id, x, y } = map.looked
    expect(map.scene.atlas.chain(id)).toContain('store')
    const from = map.scene.apart
    for (const to of [from ? 0 : 1, from]) {
      map.spread(to)
      pass()
      expect(map.scene.apart).toBe(to)
      near(map.put(x, y, map.looked.z), map.middle, 3)
      expect(map.looked.id).toBe(id)
    }
  })
  it('is there again when one comes back to it, also from another side', () => {
    map.fit(SOLD, { smooth: false })
    map.halt({ hand: true })
    map.stage.set({ ...map.stage.at, zoom: map.stage.at.zoom * 1.1 })
    map.whole = null
    const { place } = map
    expect(place.seen.id).toBe(SOLD)
    map.fit('', { smooth: false })
    map.back(place, { smooth: false })
    expect(map.stage.at).toEqual(place.at)
    map.rise(true)
    pass()
    map.fit('', { smooth: false })
    map.back(place, { smooth: false })
    expect([map.looked.id, map.stage.at.zoom]).toEqual([SOLD, place.at.zoom])
    // What was seen whole is so again.
    map.fit('web', { smooth: false })
    const { place: whole } = map
    map.fit(PRICE, { smooth: false })
    map.back(whole, { smooth: false })
    expect([map.whole, sees('web')]).toEqual(['web', true])
  })
  it('is what is picked with the key for that: a part, several of them, or both ends of a line', () => {
    const F = { key: 'f', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }
    const studio = { atlas: map.scene.atlas, scene: map.scene, map, view: {}, attempt: (work) => work(), go: (id) => map.fit(id) }
    for (const solid of [false, true]) {
      map.rise(solid)
      pass()
      for (const [picked, road, ids] of [[['core'], null, ['core']], [['web', 'core/tax.js'], null, ['web', 'core/tax.js']], [[], { from: 'core', to: 'store' }, ['core', 'store']]]) {
        map.fit('web/sell.js', { smooth: false })
        expect(ids.every(sees)).toBe(false)
        expect(press({ ...studio, picked, road }, F)).toBe(true)
        pass()
        expect([solid, ids, ids.every(sees)]).toEqual([solid, ids, true])
        // It stays so where the view gets another size.
        expect([].concat(map.whole)).toEqual(ids)
      }
    }
  })
  it('is held by the small map too, which goes to what stands at a place and not to the ground under it', () => {
    const { x, y, width, height } = map.scene.at('core')
    const [px, py] = [x + width / 2, y + height / 2]
    map.rise(true)
    pass()
    expect(map.heightAt(-50, -50)).toBe(0)
    map.centre({ x: px, y: py, z: map.heightAt(px, py) })
    near(map.put(px, py, map.reach('core')[1]), map.middle)
    // Among what stands in an open folder it is that part, or its floor.
    map.fit('core', { smooth: false })
    const price = map.scene.at('core/price.js')
    expect(map.heightAt(price.x + 1, price.y + 1)).toBe(map.isOpen('core/price.js') ? map.scene.floorOf('core/price.js') : map.reach('core/price.js')[1])
    expect(map.heightAt(x + 1, y + 1)).toBe(map.scene.floorOf('core'))
  })
})

describe('the code of a function', () => {
  // written is the map around some parts as SVG, and the words on it; zoom has them smaller or larger than they fit.
  const written = (atlas, ids, { yaw = 0, tilt = 0, zoom = 1, look = {} } = {}) => {
    const scene = new Scene(atlas, {})
    const camera = cameraOf({ yaw, tilt })
    const pen = new SvgPen(size, COLOURS)
    const painter = new (camera.flat ? Painter : Solid)({ width: 0, height: 0 }, pen)
    const whole = scene.view(ids, { x: 0, y: 0, ...size }, camera)
    const at = { zoom: whole.zoom * zoom, x: size.width / 2 - (size.width / 2 - whole.x) * zoom, y: size.height / 2 - (size.height / 2 - whole.y) * zoom }
    painter.draw({ scene, at, camera, size, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', marks: new Map(), calm: true, heights: heightsOf(atlas, 'lines'), ...look } })
    const said = pen.text()
    const page = new DOMParser().parseFromString(said, 'image/svg+xml')
    expect(page.querySelector('parsererror')).toBeNull()
    expect(said).not.toMatch(/NaN|undefined/)
    return { painter, page, scene, camera, texts: [...page.querySelectorAll('text')] }
  }
  it('is saved as a drawing, with the spaces between its words, lying flat and standing up', async () => {
    const atlas = await entered()
    for (const how of [{}, { yaw: 0.5, tilt: 0.9 }]) {
      const { texts } = written(atlas, [SOLD], how)
      // The pieces of a line, one for each ink. SVG drops the spaces at the ends of a text: each begins with its word.
      const code = texts.filter((one) => one.getAttribute('font-family') === 'monospace')
      const row = code.filter((one) => one.getAttribute('y') === code[0].getAttribute('y'))
      expect(row.map((one) => one.textContent)).toEqual(['export', 'function', 'sell(cart) {'])
      const [first, second, third] = row.map((one) => Number(one.getAttribute('x')))
      const letter = Number(row[0].getAttribute('font-size')) * CARD.letter
      expect(second - first).toBeCloseTo('export '.length * letter, 1)
      expect(third - second).toBeCloseTo('function'.length * letter + 6, 1) // 6 is how wide a space is in these tests
      for (const one of code) expect(one.textContent).toBe(one.textContent.trim())
      // And of two in a row it drops one.
      const [gap] = code.filter((one) => one.textContent.includes('  '))
      expect([gap.textContent.slice(0, 16), gap.getAttribute('xml:space')]).toEqual(['sum = (all) =>  ', 'preserve'])
    }
    // From further away its lines are strips, a path for each ink.
    const { page, texts } = written(atlas, [SOLD], { zoom: 0.45 })
    expect(texts.map((one) => one.textContent)).toEqual(expect.arrayContaining(['sell', 'sum']))
    expect(texts.some((one) => one.textContent === 'function')).toBe(false)
    expect([...page.querySelectorAll('path')].filter((one) => /^(M[-\d.]+ [-\d.]+h[\d.]+v[\d.]+h-[\d.]+z)+$/.test(one.getAttribute('d'))).length).toBeGreaterThan(3)
  })
  it('and all else that is painted asks nothing of a pen that the one for drawings cannot do', () => {
    const asked = new Set(readdirSync(VIEW).filter((name) => ['paint.js', 'solid.js', 'glyphs.js', 'bows.js', 'written.js'].includes(name)).flatMap((name) => [...readFileSync(join(VIEW, name), 'utf8').matchAll(/\bctx\.(\w+)\(/g)].map(([, call]) => call)))
    expect(asked.size).toBeGreaterThan(20)
    // These read or write dots, for the colours of a theme and for one picture over another.
    for (const call of ['getImageData', 'putImageData', 'drawImage']) asked.delete(call)
    const pen = new SvgPen(size, COLOURS)
    expect([...asked].filter((call) => typeof pen[call] !== 'function')).toEqual([])
  })
  it('hides nothing of the name of its file, which stands on a post where there is no room for it', async () => {
    const atlas = await entered()
    let [lying, posts] = [0, 0]
    for (const tilt of [0.2, 0.5, 0.87, 1.1, 1.25]) for (const yaw of [-0.6, 0, 0.5, 1.2, 2.6]) for (const zoom of [0.8, 1.6]) {
      const { painter, texts, scene } = written(atlas, ['web/sell.js'], { yaw, tilt, zoom })
      const [name, more] = texts.filter((one) => one.textContent === 'sell.js')
      expect(more).toBeUndefined()
      if (!name?.hasAttribute('transform')) {
        posts++
        continue
      }
      lying++
      const [a, b, c, d, e, f] = name.getAttribute('transform').match(/-?[\d.]+/g).map(Number)
      const [x, y, long, high] = ['x', 'y', 'textLength', 'font-size'].map((key) => Number(name.getAttribute(key)))
      // Where the letters stand, and half way up: none of these places is on a block of what is in the file.
      const blocks = scene.atlas.get('web/sell.js').parts.map((id) => painter.cards.get(id))
      for (const share of [0, 0.5, 1]) for (const up of [0, high * 0.35]) {
        const [px, py] = [a * (x + long * share) + c * (y - up) + e, b * (x + long * share) + d * (y - up) + f]
        const seen = [px - painter.at.x, py - painter.at.y]
        expect(blocks.some(({ at, low, high: top }) => painter.camera.meets(at, low, top, ...seen)), `from ${yaw}, ${tilt}, zoom ${zoom}`).toBe(false)
      }
    }
    expect(lying).toBeGreaterThan(20)
    expect(posts).toBeGreaterThan(0)
  })
  it('of a walkthrough leaves out what the file counts, for the numbers of its steps', async () => {
    const atlas = await entered()
    const flow = { flow: { steps: [{ to: SOLD, says: 'a' }] }, step: 0 }
    const words = (look) => written(atlas, ['web/sell.js'], { yaw: 0.5, tilt: 0.9, look }).texts.map((one) => one.textContent)
    expect(words({})).toEqual(expect.arrayContaining([expect.stringMatching(/8 lines$/)]))
    expect(words({ flow })).not.toEqual(expect.arrayContaining([expect.stringMatching(/8 lines$/)]))
    expect(words({ flow })).toContain('1')
  })
})

describe('a bow that leaves the window', () => {
  const box = (x, y, width, height) => ({ x, y, width, height })
  // painted is a painter that has drawn once: it knows its window.
  const painted = (free) => {
    const scene = new Scene(new Atlas({ after: readProject(FILES), name: 'shop', book: tidy(LAYERS) }), {})
    const pen = new SvgPen(size, COLOURS)
    const painter = new Painter({ width: 0, height: 0 }, pen)
    painter.draw({ scene, at: scene.view([''], { x: 0, y: 0, ...size }), size, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', marks: new Map(), calm: true } })
    if (free) painter.free = free
    return { painter, pen }
  }
  it('has more places for its number the longer it is, from its middle on', () => {
    for (const long of [10, 200, 900, 60_000]) {
      const all = sharesOf(long)
      expect(all[0]).toBe(0.5)
      expect(all.map((share) => Math.abs(share - 0.5))).toEqual(all.map((share) => Math.abs(share - 0.5)).sort((a, b) => a - b))
      expect(all.every((share) => share > 0 && share < 1)).toBe(true)
      // Over the first dots of it no two lie far from each other.
      const first = all.map((share) => share * long).filter((far) => far <= Math.min(700, long / 2)).sort((a, b) => a - b)
      if (long > 300) for (let i = 1; i < first.length; i++) expect(first[i] - first[i - 1]).toBeLessThan(140)
    }
    expect(sharesOf(60_000).length).toBeLessThan(100)
  })
  it('has that number where one sees a piece of it, off the cards it passes', () => {
    const { painter } = painted()
    for (const far of [3000, 20_000, 90_000]) {
      const along = bowed([420, 200], [far / 2 + 60, far / 3], [far, far / 2])
      const card = box(560, 240, 160, 120)
      const [x, y] = painter.calm(along, [card], [], 20)
      expect(painter.within([x, y])).toBe(true)
      expect(x + 11 < card.x || x - 11 > card.x + card.width || y + 11 < card.y || y - 11 > card.y + card.height, `${far} dots long`).toBe(true)
    }
  })
  it('has the name of what it leads to off that number, over or under the bow where there is no room beside it', () => {
    const { painter } = painted()
    const id = 'store/read.js'
    const clear = ({ x, y, width }, [a, b]) => a + 10 <= x || a - 10 >= x + width || b + 10 <= y - 11 || b - 10 >= y + 11
    for (const from of [300, 700, 800, 850]) {
      const along = bowed([from, 300], [3000, 340], [6000, 300])
      const number = painter.calm(along, [], [], 20)
      const names = []
      painter.beyond(along, id, [number], names)
      expect(names).toHaveLength(1)
      const [name] = names
      expect(name.x).toBeGreaterThanOrEqual(0)
      expect(name.x + name.width).toBeLessThanOrEqual(size.width)
      expect(clear(name, number), `from ${from}`).toBe(true)
      // On the bow where it can, else close to it.
      expect(Math.abs(name.y - 300)).toBeLessThan(from < 700 ? 20 : 40)
    }
  })
  it('is looked at every few dots as far as a window reaches, however long it is', () => {
    for (const long of [3, 200, 900, 60_000]) {
      const all = sharesFrom(long)
      expect([all[0], all.at(-1)]).toEqual([0, 1])
      const steps = all.slice(1).map((share, i) => (share - all[i]) * long)
      expect(Math.min(...steps)).toBeGreaterThan(0)
      expect(Math.max(...steps.filter((_, i) => all[i] * long < 1700))).toBeLessThan(6.01)
    }
    expect(sharesFrom(60_000).length).toBeLessThan(500)
  })
  it('has that name off the card it comes from, also where the card stands low and the bow is long', () => {
    const off = ({ x, y, width }, card) => x + width < card.x || x > card.x + card.width || y + 11 < card.y || y - 11 > card.y + card.height
    // What lies over the window ends some way under the card, or only just.
    for (const [low, under] of [[60, true], [100, false]]) {
      const { painter } = painted({ bottom: low })
      const card = box(420, 380, 160, under ? 108 : 98)
      const foot = card.y + card.height
      for (const far of [900, 4000, 60_000]) {
        const names = []
        painter.beyond(bowed([500, foot], [500 - far / 3, foot + far / 2], [500 - far, foot + far]), 'store/read.js', [], names, card)
        expect(names).toHaveLength(1)
        const [name] = names
        expect(off(name, card), `${far} dots long`).toBe(true)
        expect(name.y).toBeLessThan(size.height - low)
        if (under) expect(name.y).toBeGreaterThan(foot)
        else expect(Math.abs(name.y - foot)).toBeLessThan(12)
      }
    }
  })
  it('hands over that card on a walkthrough', () => {
    const { painter } = painted()
    const said = vi.spyOn(painter, 'beyond')
    const scene = painter.scene
    const steps = [{ to: 'web/sell.js', says: 'a' }, { from: 'web/sell.js', to: 'core/price.js', says: 'b' }, { from: 'core/price.js', to: 'store/read.js', says: 'c', systems: ['system:postgres'] }]
    painter.draw({ scene, at: scene.view(['store/read.js'], { x: 0, y: 0, ...size }), size, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', marks: new Map(), calm: true, flow: { flow: { steps }, step: 2 } } })
    expect(said.mock.calls.map(([, id]) => id).sort()).toEqual(['core/price.js', 'system:postgres'])
    for (const [along, , , , card] of said.mock.calls) {
      const [x, y] = along(0)
      expect(x).toBeGreaterThanOrEqual(card.x - 1)
      expect(x).toBeLessThanOrEqual(card.x + card.width + 1)
      expect(y).toBeGreaterThanOrEqual(card.y - 1)
      expect(y).toBeLessThanOrEqual(card.y + card.height + 1)
    }
  })
})
