// The map that stands up: from where one looks at it, how high its parts are, the floors its layers lie on, what is under
// the pointer there, and what is drawn of it with the pen that writes shapes.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { between, cameraOf, DEEPEST, LOWEST, standsFor, turned } from '../../../internal/extensions/builtin/architecture/view/camera.js'
import { fitted } from '../../../internal/extensions/builtin/architecture/view/glyphs.js'
import { HEIGHT, heightsOf, lowered } from '../../../internal/extensions/builtin/architecture/view/heights.js'
import { Lights } from '../../../internal/extensions/builtin/architecture/view/lights.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { SvgPen } from '../../../internal/extensions/builtin/architecture/view/pen.js'
import { edgesOf, still } from '../../../internal/extensions/builtin/architecture/view/picture.js'
import { Scene } from '../../../internal/extensions/builtin/architecture/view/scene.js'
import { crosses, ordered, Solid, topOf } from '../../../internal/extensions/builtin/architecture/view/solid.js'
import { spotOfParts } from '../../../internal/extensions/builtin/architecture/view/spot.js'
import { readProject } from './read-project.js'

const lines = (n) => 'let a\n'.repeat(n)
const FILES = {
  'web/a.js': `import '../core/b.js'\n${lines(40)}`,
  'web/c.js': lines(4),
  'core/b.js': `import '../store/d.js'\n${lines(9)}`,
  'core/e.js': '',
  'store/d.js': "import 'pg'",
  'store/f.js': '',
}
const LAYERS = { layers: [{ id: 'top', title: 'Pages' }, { id: 'mid', title: 'Rules' }, { id: 'low', title: 'Data' }], parts: { web: { layer: 'top' }, core: { layer: 'mid' }, store: { layer: 'low' } } }
const atlasOf = (files = FILES, book = LAYERS, more = {}) => new Atlas({ after: readProject(files), name: 'shop', book: tidy(book), ...more })
const COLOURS = { dark: true, sans: 'sans-serif', mono: 'monospace', ...Object.fromEntries('desk module module2 key field rule rule2 strong ink ink2 muted green amber red add addInk del delInk warnInk chart1 chart2 chart3 chart4 chart5 chart6 ground road street uses used usesInk usedInk newLine goneLine stageLine'.split(' ').map((name, i) => [name, `#${String(100000 + i * 7919).slice(0, 6)}`])) }
const near = (one, two) => one.forEach((value, i) => expect(value).toBeCloseTo(two[i], 6))

beforeAll(() => {
  // What a canvas gives, and jsdom lacks.
  const nothing = () => {}
  const pen = new Proxy({ measureText: (text) => ({ width: text.length * 6 }), getImageData: () => ({ data: [40, 50, 60, 255] }), createLinearGradient: () => ({ addColorStop: nothing }), createRadialGradient: () => ({ addColorStop: nothing }) }, { get: (own, key) => own[key] ?? nothing, set: () => true })
  HTMLCanvasElement.prototype.getContext = () => pen
  vi.stubGlobal('Path2D', class { addPath() {} moveTo() {} lineTo() {} arc() {} ellipse() {} roundRect() {} closePath() {} })
  vi.stubGlobal('ResizeObserver', class { observe() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true })) // reduced motion: everything is where it goes at once
})

describe('the camera', () => {
  it('leaves the sheet as it is from right above', () => {
    const camera = cameraOf()
    expect(camera.flat).toBe(true)
    near(camera.put(30, 40, 500), [30, 40])
    expect(camera.around({ x: 1, y: 2, width: 3, height: 4 }, 0, 90)).toEqual({ x: 1, y: 2, width: 3, height: 4 })
  })
  it('finds the place on the sheet that it shows somewhere, at any height', () => {
    for (const [yaw, tilt] of [[0.5, 0.9], [2.4, 0.3], [-1.2, DEEPEST], [Math.PI, 1]]) {
      const camera = cameraOf({ yaw, tilt })
      for (const z of [0, 35]) near(camera.take(...camera.put(120, -46, z), z), [120, -46])
      // What stands higher is seen higher up.
      expect(camera.put(0, 0, 10)[1]).toBeLessThan(camera.put(0, 0, 0)[1])
      const box = { x: 10, y: 20, width: 100, height: 50 }
      const { x, y, width, height } = camera.around(box, 0, 40)
      for (const [px, py, z] of [[10, 20, 0], [110, 20, 40], [110, 70, 0], [10, 70, 40]]) {
        const [sx, sy] = camera.put(px, py, z)
        expect(sx).toBeGreaterThanOrEqual(x - 1e-6)
        expect(sx).toBeLessThanOrEqual(x + width + 1e-6)
        expect(sy).toBeGreaterThanOrEqual(y - 1e-6)
        expect(sy).toBeLessThanOrEqual(y + height + 1e-6)
      }
    }
  })
  it('knows a block by its roof and by its walls', () => {
    const camera = cameraOf({ yaw: 0.5, tilt: 0.9 })
    const box = { x: 0, y: 0, width: 100, height: 60 }
    expect(camera.meets(box, 0, 50, ...camera.put(50, 30, 50))).toBe(true)
    expect(camera.meets(box, 0, 50, ...camera.put(50, 60, 20))).toBe(true) // the wall in front
    expect(camera.meets(box, 0, 50, ...camera.put(100, 30, 20))).toBe(true) // the one at the side
    expect(camera.meets(box, 0, 50, ...camera.put(50, 30, 90))).toBe(false)
    expect(camera.meets(box, 0, 50, ...camera.put(160, 30, 0))).toBe(false)
  })
  it('turns the shorter way, and words only when another side is clearly better', () => {
    expect(between({ yaw: 3, tilt: 1 }, { yaw: -3, tilt: 0.5 }, 1).yaw).toBeCloseTo(3 + (Math.PI * 2 - 6))
    expect(between({ yaw: 0, tilt: 0 }, { yaw: 0.5, tilt: 0.9 }, 0.5)).toEqual({ yaw: 0.25, tilt: 0.45 })
    expect([0, 0.5, 0.85, 1, 1.57, 3.1, -1.5].map((yaw) => turned(yaw, 0))).toEqual([0, 0, 0, 1, 1, 2, 3])
    expect(turned(0.72, 1)).toBe(1) // it keeps the one it had
  })
  it('looks more from above in a window that is higher than wide', () => {
    const [tall, wide] = [standsFor(0.7), standsFor(1.8)]
    expect(tall.tilt).toBeLessThan(wide.tilt)
    expect(tall.yaw).toBeLessThan(wide.yaw)
    for (const { tilt } of [tall, wide]) expect(tilt > LOWEST && tilt < DEEPEST).toBe(true)
  })
})

describe('how high a part stands', () => {
  const atlas = atlasOf()
  it('says how large it is beside the others of its folder', () => {
    const { of } = heightsOf(atlas, 'lines')
    expect(of('web')).toBe(1)
    expect(of('core')).toBeCloseTo(Math.sqrt(atlas.get('core').lines / atlas.get('web').lines))
    expect(of('web/a.js')).toBe(1)
    expect(of('web/c.js')).toBeLessThan(0.5)
  })
  it('grows ever less from near by, to twice its full height', () => {
    expect([lowered(10, 1), lowered(HEIGHT.most, 1)]).toEqual([10, HEIGHT.most])
    const seen = [1, 2, 4, 40].map((unit) => lowered(HEIGHT.most, unit) * unit)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(seen.at(-1)).toBeLessThan(HEIGHT.most * 2)
    // The larger one stays the higher one.
    expect(lowered(30, 9)).toBeLessThan(lowered(60, 9))
  })
  it('says how much uses it, and how often it changes', () => {
    const used = heightsOf(atlas, 'used')
    expect([used.of('web'), used.of('core')]).toEqual([0, 1])
    const busy = heightsOf(atlas, 'busy', { history: { turns: new Map([['core/e.js', 9], ['web/a.js', 4]]) } })
    expect([busy.of('core'), busy.of('web'), busy.of('store')]).toEqual([1, 2 / 3, 0])
    expect(heightsOf(atlasOf(), 'busy').of('core')).toBe(0) // the history is still being read
  })
  it('says in a comparison how much of it changed', () => {
    const both = new Atlas({ before: readProject(FILES), after: readProject({ ...FILES, 'core/e.js': lines(30), 'store/f.js': lines(2) }), name: 'shop', book: tidy({}) })
    const { of } = heightsOf(both, 'changes')
    expect(of('core')).toBe(1)
    expect(of('store')).toBeGreaterThan(0)
    expect(of('store')).toBeLessThan(1)
    expect(of('web')).toBe(0)
  })
})

describe('the floors of the layers', () => {
  const scene = new Scene(atlasOf(), { layers: true })
  it('lie one under the other, the first one highest, with their parts', () => {
    expect(scene.floors.map((floor) => floor.title)).toEqual(['Pages', 'Rules', 'Data', 'Outside'])
    expect(scene.floors.map((floor) => floor.parts)).toEqual([['web'], ['core'], ['store'], ['system:postgres']])
    const lifts = scene.floors.map((floor) => scene.liftOf(floor.parts[0]))
    expect(lifts).toEqual([3, 2, 1, 0].map((n) => n * HEIGHT.step))
    for (const [i, floor] of scene.floors.entries()) {
      if (i) expect(floor.from).toBe(scene.floors[i - 1].to)
      const box = scene.inside('').boxes.get(floor.parts[0])
      expect(floor.from).toBeLessThan(box.y)
      expect(floor.to).toBeGreaterThan(box.y + box.height)
    }
    // What stands in a part stands on that part's floor.
    expect(scene.groundOf('web/a.js')).toBeGreaterThan(scene.liftOf('web'))
  })
  it('have each its piece of a road, which goes down the wall between two', () => {
    const pieces = scene.floors.flatMap((floor, i) => floor.roads.filter(({ road }) => road === 'web\ncore').map((piece) => ({ i, ...piece })))
    expect(pieces.map(({ i, first = false, last = false, falls = 0 }) => [i, first, last, falls])).toEqual([[0, true, false, 0], [1, false, true, 1]])
    expect(pieces[0].points.at(-1)).toEqual(pieces[1].points[0])
    expect(pieces[1].points[0][1]).toBe(scene.floors[1].from)
  })
  it('are one floor where nobody wants them apart, and none without layers', () => {
    expect(new Scene(atlasOf(), { layers: true, apart: 0 }).liftOf('web')).toBe(0)
    const plain = new Scene(atlasOf())
    expect([plain.floors, plain.liftOf('web')]).toEqual([[], 0])
  })
})

describe('the map that stands up', () => {
  const size = { width: 900, height: 600 }
  const view = (atlas, { layers = false, look = {}, yaw = 0.5, tilt = 0.9 } = {}) => {
    const el = document.createElement('div')
    Object.defineProperties(el, { clientWidth: { value: size.width }, clientHeight: { value: size.height } })
    const map = new MapView(el, { look: () => ({ picked: [], lit: null, mode: '', heights: heightsOf(map.scene.atlas, 'lines'), ...look }) })
    map.colours = COLOURS
    map.show(new Scene(atlas, { layers }))
    map.fit('')
    map.turn({ yaw, tilt })
    return map
  }
  const middleOf = (map, id) => {
    const { x, y, width, height } = map.scene.at(id)
    return map.put(x + width / 2, y + height / 2, map.reach(id)[1])
  }
  it('shows all of the project, and has the part that one sees under the pointer', () => {
    for (const [yaw, layers] of [[0.5, false], [2.2, false], [-2.6, true], [0.5, true]]) {
      const map = view(atlasOf(), { yaw, layers })
      const all = map.frame('')
      expect(all.x).toBeGreaterThanOrEqual(0)
      expect(all.x + all.width).toBeLessThanOrEqual(size.width)
      for (const id of ['web', 'core', 'store']) expect(map.at(...middleOf(map, id)).part, `${id} from ${yaw}`).toBe(id)
      expect(map.at(2, 2).part).toBeNull()
    }
  })
  it('forgets where it was on its way to once that is no longer there, and turns where it is', () => {
    const { 'web/a.js': _, 'web/c.js': __, ...rest } = FILES
    for (const [over, whole] of [['store', null], ['web', '']]) {
      const map = view(atlasOf())
      map.fit(over)
      map.whole = 'web' // a flight there has begun
      map.show(new Scene(atlasOf(rest)))
      // Over another part it stays there; over the one that is gone it shows what held that one.
      expect(map.whole).toBe(whole)
      map.face({ yaw: 0.8, tilt: 0.7 })
      expect(Object.values(map.place.at).every(Number.isFinite)).toBe(true)
    }
  })
  it('gives the one in front where two stand in one line', () => {
    const map = view(atlasOf(), { tilt: DEEPEST })
    const parts = ordered(map.scene.atlas.root.parts, map.scene.inside(''), map.camera)
    const [px, py] = middleOf(map, parts.at(-1))
    expect(map.at(px, py).part).toBe(parts.at(-1))
    const back = ordered(map.scene.atlas.root.parts, map.scene.inside(''), cameraOf({ yaw: 0.5 + Math.PI, tilt: 1 }))
    expect(back).toEqual([...parts].reverse())
  })
  it('keeps what is in the middle there while one turns it, and finds the neighbour one sees', () => {
    const map = view(atlasOf())
    map.whole = null
    const { id, x, y, z } = map.looked
    map.nudge({ yaw: 0.8 })
    near(map.put(x, y, z), map.middle)
    expect(map.looked).toEqual({ id, x, y, z })
    expect(map.camera.yaw).toBeCloseTo(1.3)
    map.nudge({ tilt: 9 })
    expect(map.camera.tilt).toBe(DEEPEST)
    expect(map.wayOf('down')).toBe('right') // a quarter turn on, down is where right was
    map.rise(false)
    expect([map.camera.flat, map.standing, map.wayOf('down')]).toEqual([true, false, 'down'])
  })
  it('is turned by one finger, and zoomed and moved by two: what the first had begun is over', () => {
    const map = view(atlasOf())
    document.body.append(map.el)
    map.el.setPointerCapture = () => {}
    const picked = (map.on.pick = vi.fn())
    const finger = (type, pointerId, clientX, clientY) => map.el.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch', clientX, clientY, button: 0, bubbles: true }))
    const now = () => [map.camera.yaw, map.camera.tilt, map.stage.at.zoom, map.stage.at.x, map.stage.at.y]
    finger('pointerdown', 1, 400, 300)
    finger('pointermove', 1, 440, 300)
    const turned = now()
    expect(turned[0]).toBeLessThan(0.5)
    finger('pointerdown', 2, 540, 300)
    expect(map.el.hasAttribute('data-panning')).toBe(false)
    const [, , zoom, x, y] = turned
    // Twice as far from each other, round the place in the middle of them.
    finger('pointermove', 1, 390, 300)
    finger('pointermove', 2, 590, 300)
    for (const [i, value] of [turned[0], turned[1], zoom * 2, 490 - (490 - x) * 2, 300 - (300 - y) * 2].entries()) expect(now()[i]).toBeCloseTo(value, 6)
    // One goes up: the other does nothing, and neither of them picks what lies under it.
    const both = now()
    finger('pointerup', 2, 590, 300)
    finger('pointermove', 1, 300, 200)
    finger('pointerup', 1, 300, 200)
    expect(now()).toEqual(both)
    expect(picked).not.toHaveBeenCalled()
    // The next one alone turns it again.
    finger('pointerdown', 3, 400, 300)
    finger('pointermove', 3, 360, 300)
    finger('pointerup', 3, 360, 300)
    expect(now()[0]).toBeGreaterThan(both[0])
    map.el.remove()
  })
  it('stands as it did when the page is opened again, or as at first', () => {
    const map = view(atlasOf())
    map.stand({ yaw: -1, tilt: 0.6 })
    expect([map.camera.yaw, map.camera.tilt]).toEqual([-1, 0.6])
    for (const odd of [undefined, {}, { yaw: 1, tilt: 9 }, { yaw: 'x', tilt: 1 }]) {
      map.stand(odd)
      expect([map.camera.yaw, map.camera.tilt]).toEqual(Object.values(standsFor(map.shape)))
    }
  })

  const drawn = (atlas, { layers = false, look = {}, yaw = 0.5, tilt = 0.9, zoom = null, aside = 0 } = {}) => {
    const scene = new Scene(atlas, { layers })
    const camera = cameraOf({ yaw, tilt })
    const pen = new SvgPen(size, COLOURS)
    const painter = new Solid({ width: 0, height: 0 }, pen)
    const at = scene.view([zoom ?? ''], { x: 0, y: 0, ...size }, camera)
    at.x += aside
    painter.draw({ scene, at, camera, size, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', calm: true, heights: heightsOf(scene.atlas, 'lines'), ...look } })
    const said = pen.text()
    const page = new DOMParser().parseFromString(said, 'image/svg+xml')
    expect(page.querySelector('parsererror')).toBeNull()
    expect(said).not.toMatch(/NaN|undefined/)
    return { painter, page, words: [...page.querySelectorAll('text')].map((one) => one.textContent) }
  }
  it('names its parts on their roofs and its layers on their floors, from every side', () => {
    for (const yaw of [0.5, 1.8, 3.3, 5]) {
      expect(drawn(atlasOf(), { yaw }).words).toEqual(expect.arrayContaining(['web', 'core', 'store', 'PostgreSQL']))
      expect(drawn(atlasOf(), { yaw, layers: true }).words).toEqual(expect.arrayContaining(['Pages', 'Rules', 'Data', 'Outside', 'web']))
    }
  })
  it('writes each of them once, from however high one looks', () => {
    const count = (words) => ['web', 'core', 'store', 'PostgreSQL', 'a.js', 'c.js'].map((name) => words.filter((one) => one === name).length)
    for (const tilt of [LOWEST, 0.2, 0.42, 0.6, 0.9, DEEPEST]) {
      expect([tilt, count(drawn(atlasOf(), { tilt }).words)]).toEqual([tilt, [1, 1, 1, 1, 0, 0]])
      expect([tilt, count(drawn(atlasOf(), { tilt, zoom: 'web' }).words).slice(-2)]).toEqual([tilt, [1, 1]])
    }
  })
  it('opens a folder one is near to, and has what is in it stand on its floor', () => {
    const { painter, words } = drawn(atlasOf(), { zoom: 'web' })
    expect(words).toEqual(expect.arrayContaining(['web', 'a.js', 'c.js']))
    expect(painter.cards.get('web/a.js').low).toBeGreaterThan(painter.cards.get('web').low)
    expect(painter.cards.get('web/a.js').high).toBeGreaterThan(painter.cards.get('web/c.js').high)
  })
  it('has the name of an open folder stand on a post where a block hides it', () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`store/${i}.js`, lines(90)]))
    const atlas = atlasOf({ ...FILES, ...files })
    const name = (high) => [...drawn(atlas, { zoom: 'store', look: { heights: { of: () => high } } }).page.querySelectorAll('text')].filter((one) => one.textContent === 'store')
    // On the floor it leans as the floor does, on a post it looks at who reads it.
    expect(name(0).map((one) => one.hasAttribute('transform'))).toEqual([true])
    expect(name(1).map((one) => one.hasAttribute('transform'))).toEqual([false])
    expect(crosses({ x: 10, y: 10, width: 20, height: 10 }, [0, 0], [30, 30])).toBe(true)
    expect(crosses({ x: 10, y: 10, width: 20, height: 10 }, [0, 0], [9, 9])).toBe(false)
    expect(crosses({ x: 10, y: 10, width: 20, height: 10 }, [0, 15], [30, 0])).toBe(true)
    expect(crosses({ x: 10, y: 10, width: 20, height: 10 }, [0, 5], [30, 0])).toBe(false)
    const roof = [[0, 10], [40, 20], [30, 40], [-10, 30]]
    expect([topOf(roof, 0, 40), topOf(roof, 20, 60), topOf(roof, 50, 60)]).toEqual([10, 15, Infinity])
  })
  it('counts the letters that hang down there, such as the g of a name', () => {
    const before = vi.spyOn(Solid.prototype, 'before')
    const { painter } = drawn(atlasOf(), { zoom: 'web' })
    const [card, places] = before.mock.calls.find(([{ id }]) => id === 'web')
    before.mockRestore()
    const { size: high, y } = painter.signOf(card)
    for (const [, low] of places) expect(low - card.at.y).toBeGreaterThan(y + high * 0.5)
  })
  it('has such a flag whole where the edge of the window would cut it', () => {
    const atlas = atlasOf({ ...FILES, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`store/${i}.js`, lines(90)])) })
    const flag = (aside) => drawn(atlas, { zoom: 'store', aside, look: { heights: { of: () => 1 } } }).painter.signs[0]
    const { x, width } = flag(0)
    for (const out of [2, 30, width - 10]) {
      expect(flag(-x - out).x, `${out} out on the left`).toBe(6)
      expect(flag(size.width - x - width + out).x, `${out} out on the right`).toBeCloseTo(size.width - 6 - width, 6)
    }
    // Where its corner is far from the window, it does not come along.
    expect(flag(-x - width - 40).x).toBeCloseTo(-width - 40, 6)
  })
  it('has such a flag fly to the other side of its post where it would lie over another name', () => {
    const atlas = atlasOf({ ...FILES, ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`store/${i}.js`, lines(90)])) })
    const near = { zoom: 'store', look: { heights: { of: () => 1 } } }
    const flag = (covers) => {
      const asked = vi.spyOn(Solid.prototype, 'covers').mockImplementation(covers)
      const [one] = drawn(atlas, near).painter.signs
      asked.mockRestore()
      return one
    }
    const { x, width } = flag(() => 0)
    const post = x + 5
    expect(flag((box) => (box.x > post - 10 ? 6 : 0)).x).toBeCloseTo(post + 5 - width, 6)
    // It stays where it is no better there.
    expect(flag(() => 6).x).toBeCloseTo(x, 6)
    // What it would lie over are the roofs of what is shut, and the other flags.
    const { painter } = drawn(atlas, near)
    const [left, top, wide, high] = Object.values(painter.roof({ card: painter.cards.get('core') }))
    const all = painter.covers(painter.signs[0])
    expect(all).toBeGreaterThan(20)
    expect(painter.covers({ x: left + wide / 2 - 3, y: top + high / 2 - 3, width: 6, height: 6 })).toBe(all)
    expect(painter.covers({ x: left - 60, y: top - 60, width: 20, height: 20 })).toBe(0)
  })
  it('has that name over the steps of a flow that pass there, and their numbers off it', () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`store/${i}.js`, lines(90)]))
    const flow = { steps: [{ to: 'store/0.js', says: 'a' }, { from: 'store/0.js', to: 'store/9.js', says: 'b' }, { from: 'store/9.js', to: 'store/2.js', says: 'c' }] }
    const { painter, page } = drawn(atlasOf({ ...FILES, ...files }), { zoom: 'store', look: { heights: { of: () => 1 }, flow: { flow, step: null } } })
    const [sign] = painter.signs
    expect(painter.signs).toHaveLength(1)
    const all = [...page.querySelectorAll('path, text')]
    const words = (one) => all.findIndex((it) => it.textContent === one)
    const bows = all.map((it, i) => (/Q/i.test(it.getAttribute('d') ?? '') && it.getAttribute('fill') === 'none' ? i : -1)).filter((i) => i >= 0)
    expect(bows.length).toBeGreaterThan(1)
    expect(words('store')).toBeGreaterThan(Math.max(...bows))
    expect(words('store')).toBeLessThan(words('2'))
    for (const number of ['2', '3']) {
      const [x, y] = ['x', 'y'].map((name) => Number(all[words(number)].getAttribute(name)))
      expect(x < sign.x || x > sign.x + sign.width || y < sign.y || y > sign.y + sign.height).toBe(true)
    }
  })
  it('sends what one looks at through the air, from the block that shows it', () => {
    const atlas = atlasOf()
    const lit = spotOfParts(atlas, atlas, ['core'])
    const { painter } = drawn(atlas, { look: { lit, picked: ['core'] } })
    expect(painter.aired().map(({ from, to, way }) => [from, to, way]).sort()).toEqual([['core', 'store', 'uses'], ['web', 'core', 'used']])
    expect(painter.trails).toHaveLength(2)
    const [x, y] = painter.trails[0].at(0.5)
    expect(Math.min(painter.trails[0].at(0)[1], painter.trails[0].at(1)[1])).toBeGreaterThan(y)
    expect(Number.isFinite(x)).toBe(true)
  })
  it('has many of them thinner and fainter than a few', () => {
    const drew = (files) => {
      const atlas = atlasOf({ ...FILES, ...files })
      const bow = vi.spyOn(Solid.prototype, 'bow')
      drawn(atlas, { zoom: 'web', look: { lit: spotOfParts(atlas, atlas, ['core']), picked: ['core'] } })
      const all = bow.mock.calls.map(([, , how]) => how)
      bow.mockRestore()
      return { count: all.length, width: Math.max(...all.map(({ width }) => width)), alpha: Math.max(...all.map(({ alpha }) => alpha)) }
    }
    const few = drew({})
    const many = drew(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`web/page${i}.js`, "import '../core/b.js'\n"])))
    expect(few.count).toBeLessThan(6)
    expect(few.width).toBeGreaterThanOrEqual(1.3)
    expect(many.count).toBeGreaterThan(50)
    expect(many.width).toBeLessThan(few.width * 0.75)
    expect(many.alpha).toBeLessThan(few.alpha * 0.8)
    expect(many.alpha).toBeGreaterThan(few.alpha * 0.45)
  })
  it('sends what came and went through the air in a comparison, and marks what is wrong there', () => {
    const both = new Atlas({ before: readProject(FILES), after: readProject({ ...FILES, 'web/a.js': "import '../store/d.js'" }), name: 'shop', book: tidy(LAYERS) })
    const wrong = { links: new Set(both.links.filter((link) => link.was === 'new')), kept: new Map() }
    const ways = (show) => drawn(both, { look: { mode: 'changes', show, wrong } }).painter.aired().map(({ from, to, way, wrong: bad }) => [from, to, way, bad]).sort()
    expect(ways('both')).toEqual([['web', 'core', 'gone', false], ['web', 'store', 'new', true]])
    expect(ways('before')).toEqual([['web', 'core', 'gone', false]])
    expect(ways('after')).toEqual([['web', 'store', 'new', true]])
  })
  it('shows a flow from roof to roof, with the numbers of its steps', () => {
    const flow = { steps: [{ to: 'web', says: 'a' }, { from: 'web', to: 'core', says: 'b' }, { from: 'core', to: 'store', says: 'c' }] }
    expect(drawn(atlasOf(), { look: { flow: { flow, step: null } } }).words).toEqual(expect.arrayContaining(['1', '2', '3']))
  })
  it('has the number of a step that stays on a block at its corner to the right, off the name of its folder', () => {
    const flow = { flow: { steps: [{ to: 'web/a.js', says: 'a' }] }, step: null }
    const browAt = (yaw, tilt = 0.9) => {
      const { painter } = drawn(atlasOf(), { look: { flow }, zoom: 'web', yaw, tilt })
      const one = painter.shown('web/a.js')
      return { brow: painter.brow(one), corners: painter.corners(one), box: painter.roof(one) }
    }
    const { brow, corners } = browAt(0.5)
    near(brow.map(Math.round), corners.reduce((a, b) => (b[0] > a[0] ? b : a)).map(Math.round))
    // Turned a little, it moves a little, also where another corner becomes the one to the right.
    for (let yaw = -0.4; yaw < 0.4; yaw += 0.02) {
      const [one, two] = [browAt(yaw), browAt(yaw + 0.02)]
      expect(Math.hypot(one.brow[0] - two.brow[0], one.brow[1] - two.brow[1])).toBeLessThan(one.box.width * 0.3)
    }
    // Lying down it is where the flat map has it.
    const flat = browAt(0, 0.02)
    near(flat.brow.map(Math.round), [flat.box.x + 14, flat.box.y - 5].map(Math.round))
  })
})

describe('a still picture', () => {
  // dots are what a canvas gives of a picture with one box drawn on it.
  const dots = (width, height, box) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = box?.y; y < box?.y + box?.height; y++) for (let x = box.x; x < box.x + box.width; x++) data[(y * width + x) * 4 + 3] = 9
    return { data, width, height }
  }
  it('knows where something is drawn on it', () => {
    for (const box of [{ x: 3, y: 2, width: 4, height: 5 }, { x: 0, y: 0, width: 12, height: 9 }, { x: 11, y: 8, width: 1, height: 1 }]) expect(edgesOf(dots(12, 9, box))).toEqual(box)
    expect(edgesOf(dots(12, 9))).toBeNull()
  })
  it('is cut to what is on it where that is asked for, with an edge around it, and no smaller than it may be', () => {
    const cut = (box, least = { width: 100, height: 80 }) => {
      const [puts, read] = [[], vi.fn((x, y, width, height) => dots(width, height, box))]
      const pen = new Proxy({ measureText: (text) => ({ width: text.length * 6 }), getImageData: read, putImageData: (all, x, y, left, top, width, height) => puts.push({ x: x + left, y: y + top, width, height }) }, { get: (own, key) => own[key] ?? (() => {}), set: () => true })
      const canvas = still({ width: 0, height: 0, getContext: () => pen }, atlasOf(), { size: { width: 400, height: 300 }, scale: 2, only: ['web', 'core'], colours: COLOURS, least })
      // Its dots are read once: a browser takes a while for so many.
      expect(read).toHaveBeenCalledTimes(least ? 1 : 0)
      return [canvas.width, canvas.height, ...puts]
    }
    // 28 on each side, in dots of which each has two.
    expect(cut({ x: 300, y: 100, width: 200, height: 300 })).toEqual([312, 412, { x: 56, y: 56, width: 200, height: 300 }])
    expect(cut({ x: 390, y: 290, width: 20, height: 20 })).toEqual([200, 160, { x: 90, y: 70, width: 20, height: 20 }])
    // What is drawn as far as the edges stays as it is.
    expect(cut({ x: 0, y: 200, width: 800, height: 100 })).toEqual([800, 212, { x: 0, y: 56, width: 800, height: 100 }])
    expect(cut({ x: 300, y: 100, width: 200, height: 300 }, null)).toEqual([800, 600])
    expect(cut(undefined)).toEqual([800, 600]) // nothing is on it
  })
})

describe('the lights on the links', () => {
  it('run for a while, and again for other links', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    const lights = new Lights(document.createElement('div'))
    const trails = [{ at: (t) => [t * 100, 0], long: 100, colour: '#fff' }]
    const how = { size: { width: 10, height: 10 }, scale: 1 }
    lights.follow(trails, 'one', how)
    vi.advanceTimersByTime(400)
    expect(lights.drawn).toBe(true)
    vi.advanceTimersByTime(9000)
    expect([lights.drawn, lights.asked]).toEqual([false, 0])
    lights.follow(trails, 'one', how) // the map was only drawn again
    expect(lights.asked).toBe(0)
    lights.follow(trails, 'two', how)
    vi.advanceTimersByTime(200)
    expect(lights.drawn).toBe(true)
    lights.follow([], '', how)
    expect([lights.drawn, lights.asked]).toEqual([false, 0])
    vi.useRealTimers()
  })
})

describe('a name in its place', () => {
  const ctx = { measureText: (text) => ({ width: text.length * Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)[1]) * 0.5 }) }
  const fit = (text, more) => fitted(ctx, { sans: 'test-sans' }, text, { width: 100, height: 40, most: 20, ...more })
  it('stands in one line where it can, and in two where that makes it larger', () => {
    expect(fit('core')).toEqual({ size: 20, rows: ['core'], whole: true })
    expect(fit('Ordering.Infrastructure').rows).toEqual(['Ordering.', 'Infrastructure'])
    expect(fit('EventBusRabbitMQ').rows).toEqual(['EventBus', 'RabbitMQ'])
    expect(fit('payment processor').rows).toEqual(['payment', 'processor'])
  })
  it('is cut only when it is too long in the smallest letters', () => {
    const cut = fit('averyveryverylongnamewithoutanyplacetobreakit', { least: 9 })
    expect(cut).toMatchObject({ size: 9, whole: false })
    expect(cut.rows[0]).toMatch(/…$/)
    expect(fit('averyveryverylongnamex.ts', { least: 9, short: ['averyveryverylongnamex'] })).toMatchObject({ rows: ['averyveryverylongnamex'], whole: false })
  })
  it('that people know as it is does not break inside', () => {
    expect(fit('PostgreSQLPostgreSQL', { known: true }).rows).toHaveLength(1)
    expect(fit('Google Cloud Storage', { known: true }).rows).toEqual(['Google Cloud', 'Storage'])
  })
})
