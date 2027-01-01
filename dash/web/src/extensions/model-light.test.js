// The light that a model is shown in: that a few far lamps give what a whole sky gives, how a studio hangs about a thing and goes
// round with the eye, what a camera has soft; and a sheet of several views, as the page and the tool make it. What it looks like is
// for the pass in a browser: here the painter is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { worldSay } from '../../../extensions/model/ai/words.js'
import { aroundOf } from '../../../extensions/model/doc/scene.js'
import { Maker } from '../../../extensions/model/geo/make.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { exportMenu } from '../../../extensions/model/view/menu.js'
import { litFor, shapeOf, sheetOf, shotsOf } from '../../../extensions/model/view/sheet.js'
import { openShowing } from '../../../extensions/model/view/showing.js'
import { SKIES, lampsOf } from '../../../extensions/model/view/skies.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { World } from '../../../extensions/model/view/world.js'
import { built, project, sceneOf, serve, worker } from './model-kit.js'

const { taken, Painter } = vi.hoisted(() => {
  const taken = []
  class Painter {
    colours = { back: '#112233' }
    soft = true
    patch() {}
    dispose() {}
    picture(world, eye, { width, height, samples, walks }) {
      taken.push({ eye: eye.state, size: [width, height], samples, walks: Boolean(walks), world: world.scene.world })
      return Object.assign(document.createElement('canvas'), { width, height })
    }
  }
  return { taken, Painter }
})
vi.mock('../../../extensions/model/view/painter.js', () => ({ Painter, SAMPLES: 96 }))

// pen writes down what is written on a canvas, which jsdom has none of.
const words = []
const pen = () => new Proxy({ measureText: () => ({ width: 10 }), getImageData: (_, __, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), fillText: (text) => void words.push(text) }, { get: (own, key) => own[key] ?? (() => {}), set: () => true })

const until = (does) => vi.waitFor(does, { timeout: 4000 })
beforeEach(() => {
  taken.length = words.length = 0
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(pen)
  HTMLCanvasElement.prototype.toBlob = function (done) { done(new Blob([new Uint8Array(1234)], { type: 'image/png' })) }
})
afterEach(() => vi.restoreAllMocks())

const SIDES = { top: [0, 1, 0], front: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0], back: [0, 0, -1], under: [0, -1, 0] }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
// shed is how much light a wall that looks one way gets of some lamps, and given of all the sky.
const shed = (lamps, side) => lamps.reduce((sum, { from, colour }) => sum + Math.max(dot(from, side), 0) * Math.max(...colour), 0) / lamps.length
function given(sky, side) {
  let sum = 0
  for (let i = 0; i < 20_000; i++) {
    const up = 1 - (2 * (i + 0.5)) / 20_000
    const flat = Math.sqrt(1 - up * up)
    const d = [Math.cos(i * 2.39996) * flat, up, Math.sin(i * 2.39996) * flat]
    sum += Math.max(dot(d, side), 0) * Math.max(...(sky.lamp ?? sky.at)(d))
  }
  return (sum / 20_000) * 4 * Math.PI
}

describe('the lamps that stand for a sky', () => {
  it('give every side what the sky gives it, the nearer the more there are, and each has a place of its own in the row', () => {
    for (const [name, sky] of Object.entries(SKIES)) {
      if (name === 'none') continue
      for (const [count, near] of [[14, 0.3], [48, 0.1], [96, 0.06]]) {
        const lamps = lampsOf(sky, count)
        expect(lamps, name).toHaveLength(count)
        expect(lamps.map(({ at }) => at).sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i))
        const all = Object.values(SIDES).map((side) => given(sky, side))
        const most = Math.max(...all)
        Object.values(SIDES).forEach((side, i) => expect(Math.abs(shed(lamps, side) - all[i]) / most, `${name}, ${count} lamps, side ${i}`).toBeLessThan(near))
      }
    }
    expect(lampsOf(SKIES.none, 96)).toEqual([])
  })

  it('come so that the first few already light all sides, and are the same each time', () => {
    const lamps = lampsOf(SKIES.soft, 96)
    const first = lamps.slice(0, 12)
    for (const side of Object.values(SIDES)) expect(shed(first, side) / shed(lamps, side)).toBeGreaterThan(0.5)
    expect(lampsOf(SKIES.soft, 96)).toEqual(lamps)
  })
})

describe('a dark studio', () => {
  const sky = SKIES.dark
  const whole = (side) => given(sky, side) + Math.max(dot(sky.key.from, side), 0) * sky.key.power

  it('has a bright top, a front half as bright and a side in the dark, and its key is there to be mirrored', () => {
    const [top, front, left, right] = ['top', 'front', 'left', 'right'].map((one) => whole(SIDES[one]))
    expect(front / top).toBeGreaterThan(0.4)
    expect(front / top).toBeLessThan(0.65)
    expect(right / front).toBeLessThan(0.45)
    expect(left).toBeGreaterThan(right * 2)
    // What shines sees the key itself, while the light of it comes from the key and not once more from the sky.
    expect(Math.max(...sky.at(sky.key.from))).toBeGreaterThan(15)
    expect(Math.max(...sky.lamp(sky.key.from))).toBeLessThan(1)
  })

  it('goes round a thing with the eye, so that its key is always on the left, before it or beside it', async () => {
    const { aside } = await vi.importActual('../../../extensions/model/view/painter.js')
    const turned = ([x, , z], degrees) => (Math.atan2(x, z) * 180) / Math.PI + degrees
    for (let eye = -360; eye <= 360; eye += 7) {
      const off = ((((turned(sky.key.from, aside(eye, sky.key.from)) - eye + 180) % 360) + 360) % 360) - 180
      expect(off, `the eye at ${eye}`).toBeGreaterThanOrEqual(-80.001)
      expect(off, `the eye at ${eye}`).toBeLessThanOrEqual(-24.999)
    }
    expect(aside(0, sky.key.from)).toBe(0) // from the front it hangs as it is
  })

  it('brings its floor and its wall along, unless the world says others', () => {
    expect(aroundOf({ light: 'dark' })).toMatchObject({ ground: 'concrete', background: 'sky', strength: 1 })
    expect(aroundOf({ light: 'dark', ground: 'none' })).toMatchObject({ ground: 'none', background: 'sky' })
    expect(aroundOf()).toMatchObject({ light: 'studio', ground: 'shadow', background: 'plain' })
    expect(worldSay({ light: 'dark' })).toBe('The world: light dark, turn 0, strength 1, exposure 1, ground concrete, background sky')
  })
})

describe('a camera', () => {
  const seen = async (camera, more = []) => {
    const scene = sceneOf([{ name: 'Block', shape: 'box', size: [1, 1, 1], position: [0, 0.5, 0] }, ...more, { name: 'Eye', camera: true, position: [0, 0.5, 3], ...camera }])
    const world = new World(await built(scene), {})
    world.show(scene, {})
    return world.lensOf('Eye')
  }

  it('has all clear until it says blur, and then what it looks at, or the place that it says', async () => {
    expect(await seen({ look: 'Block' })).toMatchObject({ fov: 35, blur: 0, focus: 0 })
    expect((await seen({ look: 'Block', blur: 0.5 })).focus).toBeCloseTo(3, 5)
    expect((await seen({ look: [0, 0.5, 0.5], blur: 0.5 })).focus).toBeCloseTo(2.5, 5)
    expect((await seen({ blur: 0.5 })).focus).toBeCloseTo(3, 5) // the middle of all there is
    expect((await seen({ blur: 0.5, focus: 1.25 })).focus).toBe(1.25)
  })
})

// ---- a sheet

const CRATE = { format: 'forge-model', version: 1, title: 'Old crate', objects: [{ name: 'Box', shape: 'box', size: [2, 1, 1], position: [0, 0.5, 0] }, { name: 'Near', camera: true, position: [1, 1, 2], look: 'Box', blur: 0.4 }] }

describe('a sheet', () => {
  const tools = async (scene) => ({ painter: new Painter(), builder: await built(scene), pictures: { texture: () => null, missing: () => [] } })

  it('has sides that stand on a floor, cameras, and places of its own, which are soft behind and before', () => {
    expect(shotsOf(CRATE, ['corner', 'front', 'Near', { at: [0, 1, 0], wide: 0.4, caption: 'The seam' }, { turn: 60 }])).toEqual([
      { caption: 'corner', view: { turn: 34, lift: 22 } },
      { caption: 'Front', view: { turn: 0, lift: 6 } },
      { caption: 'Near', view: 'Near' },
      { caption: 'The seam', view: { at: [0, 1, 0], wide: 0.4, blur: 0.35 } },
      { caption: '', view: { turn: 60 } },
    ])
    expect(() => shotsOf(CRATE, ['attic'])).toThrow('There is no view attic')
  })

  it('has pictures as wide for their height as the thing is from there', () => {
    const points = [[-1, 0, -0.5], [1, 0, -0.5], [-1, 1, 0.5], [1, 1, 0.5]].flat()
    const from = (view) => [{ view }]
    expect(shapeOf(points, from({ turn: 0, lift: 0 }))).toBe(1.5) // 2 by 1, and no wider than that
    expect(shapeOf(points, from({ turn: 90, lift: 0 }))).toBeCloseTo(1, 5)
    expect(shapeOf([], [])).toBe(1.3)
  })

  it('is in the dark studio where the model says no light, and in its own where it does', () => {
    expect(litFor({ objects: [] }).world).toEqual({ light: 'dark' })
    const own = { objects: [], world: { light: 'day', ground: 'floor', turn: 40 } }
    expect(litFor(own)).toBe(own)
    expect(litFor(own, 'dark').world).toEqual({ light: 'dark', turn: 40 }) // its ground went with its light
  })

  it('writes what each side is, what the model is called, and how large it is', async () => {
    const scene = sceneOf(CRATE.objects)
    const made = sheetOf(await tools(scene), scene, { views: ['corner', 'front'], width: 1200, title: 'Old crate' })
    expect(words).toEqual(['CORNER', 'OLD CRATE', 'FRONT', '2 × 1 × 1 m  ·  12 triangles'])
    expect(taken).toHaveLength(2)
    expect(taken.every(({ walks, world, size }) => walks && world.light === 'dark' && size[0] === 598)).toBe(true)
    expect(made.canvas.width).toBe(1199)
    words.length = 0
    sheetOf(await tools(scene), scene, { views: ['Near'], title: '', captions: false, frame: false, facts: false })
    expect(words).toEqual([])
    expect(taken.at(-1)).toMatchObject({ walks: false, eye: { fov: 35, blur: 0.4 } }) // as the camera stands, so the light
    const shared = await tools(scene)
    expect(() => sheetOf(shared, scene, { views: [] })).toThrow('a sheet has 1 to 9 views, not 0')
    expect(() => sheetOf(shared, scene, { views: Array(10).fill('front') })).toThrow('1 to 9 views')
  })
})

const LAMP = { 'models/crate/scene.json': JSON.stringify(CRATE) }

describe('an AI', () => {
  function desk() {
    const lab = project(LAMP)
    serve(lab)
    const picture = vi.fn(async () => ({ type: 'image' }))
    const tools = toolsOf(deskOf({ worker, makes: () => new Maker(), coats: () => new Brush() }), { picture, starter: null, shown: null })
    return { ...lab, picture, call: (input) => tools.export(input, { ...lab.bridge, by: 'Claude Code' }) }
  }

  it('writes a sheet beside the model, and sees it', async () => {
    const { call, picture, paths } = desk()
    const [said] = [].concat(await call({ model: 'crate', as: 'sheet', views: ['corner', 'Near', { at: [0, 1, 0.5], wide: 0.3 }], light: 'day' }))
    expect(JSON.stringify(said)).toMatch(/models\/crate\/crate-sheet\.png is written: 1 KB, a sheet of 3 views, 1920 by \d+, for whoever is to see the model/)
    expect(picture).toHaveBeenCalledOnce()
    expect(paths()).toContain('models/crate/crate-sheet.png')
    expect(taken.map(({ world }) => world.light)).toEqual(['day', 'day', 'day'])
    expect(words).toContain('OLD CRATE')
  })

  it('hears that what is for a sheet does nothing to another file', async () => {
    const { call, paths } = desk()
    await expect(call({ model: 'crate', views: ['front'] })).rejects.toThrow('views, title and light are for a sheet: say as: "sheet"')
    await expect(call({ model: 'crate', as: 'sheet', views: ['attic'] })).rejects.toThrow('There is no view attic')
    expect(paths()).toEqual(['models/crate/scene.json'])
  })
})

describe('the dialog', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) }
  })
  afterEach(() => document.querySelectorAll('dialog').forEach((one) => one.close()))

  async function opened({ readOnly = false } = {}) {
    const lab = project(LAMP)
    serve(lab)
    Object.assign(lab.bridge, { worker })
    const saved = []
    lab.bridge.ui = { ...lab.bridge.ui, save: async (file) => void saved.push(file) }
    const studio = new Studio(lab.bridge, { readOnly })
    const rests = []
    studio.stage = { painter: new Painter(), shape: 4 / 3, through: null, goal: { target: [0, 0.2, 0], turn: 71, lift: 22, far: 2, fov: 32, flat: false }, rest: (on) => rests.push(on), focus() {}, begin() {}, end() {}, see() {}, update() {}, changed() {}, world: { nodes: new Map() } } // prettier-ignore
    studio.say = () => {}
    await studio.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
    await studio.open('models/crate')
    const dialog = openShowing(studio)
    const key = (name) => [...dialog.querySelectorAll('button')].find((one) => one.textContent.trim() === name)
    const ready = () => until(() => expect(key('Download').disabled).toBe(false))
    const chosen = () => [...dialog.querySelectorAll('.views [aria-pressed=true]')].map((one) => one.textContent)
    return { ...lab, studio, dialog, key, ready, chosen, saved, rests }
  }

  it('shows a small one at once, and another with each choice', async () => {
    const { dialog, key, ready, chosen, rests } = await opened()
    expect([dialog.hasAttribute('open'), rests, key('Download').disabled]).toEqual([true, [true], true])
    await ready()
    expect(chosen()).toEqual(['From a corner', 'Front', 'Right'])
    expect(taken.map(({ size }) => size[0])).toEqual([318, 318, 318])
    expect(words).toContain('OLD CRATE')
    for (const name of ['Front', 'Right', 'As you see it', 'Near']) key(name).click()
    await until(() => expect(taken.slice(-3).map(({ eye }) => [Math.round(eye.turn), eye.blur ?? 0])).toEqual([[34, 0], [71, 0], [27, 0.4]]))
    await ready()
    key('As you see it').click()
    key('Near').click()
    expect(key('From a corner').disabled).toBe(true) // the last one stays
  })

  it('takes it large for the project, as a step that can be taken back, and for a download', async () => {
    const { dialog, key, ready, studio, paths, rests } = await opened()
    await ready()
    key('Into the project').click()
    await until(() => expect(dialog.isConnected).toBe(false))
    expect(taken.at(-1).size[0]).toBe(638)
    expect(paths()).toContain('models/crate/crate-sheet.png')
    expect(rests).toEqual([true, false])
    await studio.back()
    expect(paths()).toEqual(['models/crate/scene.json'])
    const again = await opened({ readOnly: true })
    await again.ready()
    expect(again.key('Into the project').disabled).toBe(true)
    again.key('Download').click()
    await until(() => expect(again.saved.map(({ name, data }) => [name, data.length])).toEqual([['crate-sheet.png', 1234]]))
  })

  it('says why when none comes of it, and is in the menu where there is something to be seen', async () => {
    const { studio, dialog } = await opened()
    dialog.close()
    studio.stage.painter.picture = () => { throw new Error('The card is full') }
    const next = openShowing(studio)
    await until(() => expect(next.querySelector('fd-empty')?.getAttribute('description')).toBe('The card is full.'))
    delete studio.stage.painter.picture
    next.querySelector('fd-empty button').click()
    await until(() => expect(next.querySelector('fd-empty')).toBeNull())
    const entry = () => exportMenu(studio).find((one) => one?.title === 'Sheet of several views…')
    expect(entry().disabled).toBe(false)
    studio.stage.problem = 'webgl'
    expect(entry().disabled).toBe(true)
  })
})
