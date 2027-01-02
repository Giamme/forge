// What a person does to one body by hand in Model's view: with brushes, on its mesh, with paint. Each time a hand lets go
// there is one change more in the file, which can be read, and one step to undo; and what the view showed meanwhile is what
// the file makes. The eye and the bodies are the real ones, only the painter is a stand-in: there is no WebGL here.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { change } from '../../../extensions/model/doc/edit.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { CHANGES, GROUPS, changed } from '../../../extensions/model/geo/change.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { pointsOf } from '../../../extensions/model/geo/select.js'
import { Brush, memoryOf } from '../../../extensions/model/paint/brush.js'
import { choiceFor, goesOn, idsOf, looped, others, shrunk, spread, turnedInto } from '../../../extensions/model/view/choosing.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { middleOf, movedBy } from '../../../extensions/model/view/pulling.js'
import { USUAL, grown, masked, saidBy } from '../../../extensions/model/view/sculpting.js'
import { WAY_COMMANDS, cleared, wayCommand } from '../../../extensions/model/view/way-commands.js'
import { Tray } from '../../../extensions/model/view/tray.js'
import { saysChoice } from '../../../extensions/model/view/wide-fields.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { ICONS } from '../../../internal/extensions/kit/icons.js'
import { opened } from './model-hand-kit.js'
import { built, one, sceneOf } from './model-kit.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const BALL = { name: 'Ball', shape: 'sphere', radius: 0.5, modifiers: [{ kind: 'remesh', edge: 0.04 }] }
const PLATE = { name: 'Plate', shape: 'box', size: [1, 0.2, 1], modifiers: [{ kind: 'loopcut', near: [0.5, 0, 0.1] }, { kind: 'loopcut', near: [0.1, 0, 0.5] }] }

const steps = ({ doc }) => doc.steps.list?.length ?? doc.steps.done?.length
// corners are the triangles of a drawn mesh, whatever their order: as texts, to a thousandth of a millimetre.
function corners({ attributes, index, drawRange }) {
  const p = attributes.position.array
  const out = []
  const count = Math.min(index.count, drawRange.count)
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index.array[i + k])
    if (a !== b && b !== c && a !== c) out.push([a, b, c].map((n) => [0, 1, 2].map((k) => (Math.round(p[n * 3 + k] * 1e6) / 1e6 || 0).toFixed(6)).join()).sort().join(' '))
  }
  return out.sort()
}
const drawn = ({ world }, name) => world.nodes.get(name)[0].mesh.geometry

describe('a brush', () => {
  const STROKE = [[360, 260], [375, 262], [390, 268], [405, 275], [420, 280], [435, 290], [450, 300]]

  it('is one stroke in the file and one step to undo, told in short', async () => {
    const { studio, ways, drag, own, rest } = await opened([BALL], { way: 'sculpt' })
        drag(STROKE)
    expect(own().modifiers.map(({ kind }) => kind)).toEqual(['remesh', 'sculpt'])
    const [stroke, ...others_] = own().modifiers[1].strokes
    expect(others_).toEqual([])
    expect(stroke).toMatchObject({ brush: 'draw' })
    expect(stroke.path.length).toBeGreaterThan(1)
    expect(stroke.path.length).toBeLessThanOrEqual(STROKE.length)
    expect(stroke.path.flat().every((n) => `${n}`.length <= 7)).toBe(true)
    await rest()
    ways.held.ready(true)
    drag(STROKE.map(([x, y]) => [x, y + 40]))
    expect(own().modifiers.at(-1).strokes.length).toBe(2) // the next one goes into the same change
    await studio.back()
    expect(own().modifiers.at(-1).strokes).toEqual([stroke])
    await studio.back()
    expect(own().modifiers).toEqual(BALL.modifiers)
  })

  it.each(['draw', 'clay', 'smooth', 'crease', 'grab', 'snake', 'pattern', 'twist', 'grow'])('shows what the file makes of it: %s', async (brush) => {
    const { stage, ways, drag, rest, own, frame } = await opened([BALL], { way: 'sculpt' })
    ways.change({ size: 90, brush, mirror: ['x'], ...(brush === 'draw' ? { detail: 0.05 } : {}) })
    const before = corners(drawn(stage, 'Ball'))
    drag(STROKE, { up: false })
    expect(corners(drawn(stage, 'Ball'))).not.toEqual(before) // it shows while the hand is down
    ways.release(false)
    frame()
    expect(ways.held.live).toBeTruthy()
    const live = corners(drawn(stage, 'Ball'))
    await rest()
    expect(own().modifiers.at(-1).strokes[0].brush).toBe(brush)
    expect(ways.held.live).toBe(null) // it is the worker's now
    expect(corners(drawn(stage, 'Ball'))).toEqual(live)
  }, 20_000)

  it('leaves nothing behind when it is taken back, or was put down beside the body', async () => {
    const { stage, ways, drag, own, studio } = await opened([BALL], { way: 'sculpt' })
    const before = corners(drawn(stage, 'Ball'))
    drag(STROKE, { up: false })
    expect(corners(drawn(stage, 'Ball'))).not.toEqual(before)
    ways.release(true)
    expect(corners(drawn(stage, 'Ball'))).toEqual(before)
    expect(own().modifiers).toEqual(BALL.modifiers)
    expect(studio.doc.hand).toBe(false)
    expect(ways.press({ x: 5, y: 5 }, { pointerType: 'mouse' }, 0)).toBe(false) // that drag turns the view
  })

  it('says that it worked on one side alone where there is nothing of the body in its mirror', async () => {
    const aside = { ...BALL, modifiers: [{ kind: 'bend', angle: 150, along: 'x' }, ...BALL.modifiers] }
    const { ways, drag, stage, own } = await opened([aside], { way: 'sculpt' })
    const over = (...at) => at.map((x) => stage.spot(ways.held.touch.near([x, 0, 0.5], 2).at))
    ways.change({ size: 60, mirror: ['x'] })
    drag(over(-0.05, -0.1))
    expect([own().modifiers.at(-1).strokes.length, ways.told ?? null]).toEqual([1, null])
    drag(over(-0.44, -0.46))
    expect(own().modifiers.at(-1).strokes.length).toBe(2)
    expect(ways.told).toBe('Only here: there is nothing of Ball on the other side, where the mirror has it. That stands at its pivot')
  })

  it('goes the other way round with Ctrl or Alt, smooths with Shift, and is lighter under a light pen', async () => {
    const { ways, drag, own } = await opened([BALL], { way: 'sculpt' })
    const last = () => own().modifiers.at(-1).strokes.at(-1)
    drag(STROKE, { ctrlKey: true })
    expect(last().strength).toBe(-1)
    drag(STROKE, { altKey: true })
    expect(last().strength).toBe(-1)
    drag(STROKE, { shiftKey: true })
    expect(last().brush).toBe('smooth')
    drag(STROKE, { pointerType: 'pen', pressure: 0.2 })
    expect(Math.max(...[last().radius].flat())).toBeLessThan(ways.hand.radius(ways.hand.at) * 0.6)
    expect(ways.press({ x: 400, y: 300 }, { pointerType: 'touch' }, 0)).toBe(false) // the hand that holds the pen turns the view
  })

  it('says so where the mesh is too coarse for it, and mends that', async () => {
    const { ways, drag, own } = await opened([{ name: 'Box', shape: 'box' }], { way: 'sculpt' })
    ways.change({ size: 40 })
    drag([[400, 300], [430, 300]])
    expect(own().modifiers).toBeUndefined()
    expect(ways.hand.coarse).toMatchObject({ kind: 'remesh' })
    ways.hand.refine()
    expect(own().modifiers).toEqual([{ kind: 'remesh', edge: expect.any(Number) }])
    expect(ways.hand.coarse).toBe(null)
  })

  it('works into a form of the body, which stays as it is at rest', async () => {
    const { studio, ways, drag, own, rest } = await opened([{ ...BALL, forms: { smile: { modifiers: [] } } }])
    ways.go('sculpt', { form: 'smile' })
    await rest()
    ways.held.ready(true)
    drag(STROKE)
    expect(own().modifiers).toEqual(BALL.modifiers)
    expect(own().forms.smile.modifiers[0].strokes.length).toBe(1)
    studio.commit(change(studio.doc.scene, 'Ball', { forms: null }), 'Without it')
    ways.look()
    expect(ways.way).toBe('objects')
  })
})

describe('somebody else', () => {
  it('who writes the same body while a brush is down is waited for, and wins: nothing is torn', async () => {
    const lab = await opened([BALL], { way: 'sculpt' })
    const { studio, ways, drag, own, rest, bridge, path } = lab
    drag([[360, 260], [390, 268]], { up: false })
    expect(studio.doc.hand).toBe(true)
    const theirs = { ...lab.scene('thing') }
    theirs.objects = [{ ...theirs.objects[0], modifiers: [...BALL.modifiers, { kind: 'taper', to: 0.5 }] }]
    await bridge.files.write({ folder: '.', path, text: `${JSON.stringify(theirs, null, 2)}\n` })
    const comes = studio.reload()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(own().modifiers).toEqual(BALL.modifiers) // not under the brush
    ways.release(false)
    await comes
    await studio.reload()
    await rest()
    const kinds = lab.scene('thing').objects[0].modifiers.map(({ kind }) => kind)
    expect(kinds.slice(0, 2)).toEqual(['remesh', 'taper'])
    expect(own().modifiers.map(({ kind }) => kind)).toEqual(kinds)
    ways.held.ready(true)
    drag([[380, 300], [400, 300]])
    expect(own().modifiers.at(-1).kind).toBe('sculpt') // and work goes on from there
  })
})

describe('what is set of a brush', () => {
  it('is said only where it is not as usual', () => {
    expect(saidBy(USUAL, 'draw', 0.12345)).toEqual({ brush: 'draw', radius: 0.123 })
    expect(saidBy({ ...USUAL, strength: 0.5, mirror: ['x'], detail: 0.02 }, 'draw', 0.1, { less: true, masked: true })).toEqual({ brush: 'draw', radius: 0.1, strength: -0.5, mirror: ['x'], detail: 0.02, mask: { not: { mark: 'mask' } } })
    expect(saidBy(USUAL, 'fill', 0.1, { less: true })).toEqual({ brush: 'scrape', radius: 0.1 })
  })

  it('goes on in the last change where that is one of strokes', () => {
    const [a, b] = [{ brush: 'draw' }, { brush: 'smooth' }]
    expect(grown(undefined, [a])).toEqual([{ kind: 'sculpt', strokes: [a] }])
    expect(grown([{ kind: 'sculpt', strokes: [a], note: 1 }], [b])).toEqual([{ kind: 'sculpt', strokes: [a, b], note: 1 }])
    expect(grown([{ kind: 'sculpt', strokes: [a] }, { kind: 'bend' }], [b]).length).toBe(3)
  })

  it('has a mask be one change however often the brush comes down, and be gone without a rest', () => {
    const near = (n) => ({ near: [n, 0, 0], radius: 0.1, soft: 0.04 })
    const { soft, ...first } = near(1)
    const { soft: _, ...second } = near(2)
    const once = masked([], near(1), false)
    expect(once).toEqual([{ kind: 'mark', select: near(1) }])
    const twice = masked(once, near(2), false)
    expect(twice).toEqual([{ kind: 'mark', select: { any: [first, second], soft } }])
    expect(masked(twice, near(3), true).at(-1)).toMatchObject({ how: 'less' })
    expect(cleared([{ kind: 'bend' }, ...twice])).toEqual([{ kind: 'bend' }])
    expect(cleared([...twice, { kind: 'sculpt' }]).at(-1)).toEqual({ kind: 'mark', select: { all: true }, value: 0, how: 'only' })
  })

  it('fades a mask out evenly: the strongest within reach counts, not the nearest', async () => {
    const { made } = await one({ ...BALL, modifiers: [{ kind: 'remesh', edge: 0.04 }, { kind: 'mark', select: { near: [0, 0, 0.5], radius: 0.1, soft: 0.1 } }] })
    const body = bodyIn(made)
    const own = pointsOf(body, { mark: 'mask', soft: 0.3 })
    const at = (i) => Math.hypot(body.points[i * 3], body.points[i * 3 + 1], body.points[i * 3 + 2] - 0.5)
    // Two points as far from the middle are meant by about as much, all round.
    const ring = [...own.keys()].filter((i) => at(i) > 0.17 && at(i) < 0.21).map((i) => own[i])
    expect(ring.length).toBeGreaterThan(15)
    expect(Math.min(...ring)).toBeGreaterThan(0.35)
    expect(Math.max(...ring) - Math.min(...ring)).toBeLessThan(0.45)
    expect(own.every((n, i) => n >= body.marks.mask[i] - 1e-9)).toBe(true)
  })
})

describe('what is picked of a mesh', () => {
  const body = async (object = PLATE) => bodyIn((await one(object)).made)

  it('is said in words that mean the very same, or in numbers', async () => {
    const of = await body()
    const net = netOf(of)
    const up = idsOf(of, 'faces', { facing: 'up' })
    expect(up.size).toBe(4)
    expect(choiceFor(of, 'faces', up)).toEqual({ facing: 'up' })
    expect(choiceFor(of, 'faces', new Set(of.faces.keys()))).toEqual({ all: true })
    expect(choiceFor(of, 'faces', new Set())).toBe(null)
    const [first] = up
    expect(choiceFor(of, 'faces', new Set([first]))).toEqual({ near: expect.any(Array) })
    const edge = [...idsOf(of, 'edges', { near: [0.25, 0.1, 0] })][0]
    const loop = looped(of, 'edges', edge)
    expect(choiceFor(of, 'edges', loop.ids, [loop.hint])).toHaveProperty('loop')
    // All that can be picked by hand finds its way back, on every kind.
    let seed = 7
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const [kind, count] of [['faces', of.faces.length], ['edges', net.edges.length], ['points', of.points.length / 3]]) {
      for (let k = 0; k < 40; k++) {
        const ids = new Set(Array.from({ length: count }, (_, i) => i).filter(() => chance() < 0.3))
        if (!ids.size) continue
        const said = choiceFor(of, kind, ids)
        expect([...idsOf(of, kind, said)].sort((a, b) => a - b), JSON.stringify(said)).toEqual([...ids].sort((a, b) => a - b))
      }
    }
  })

  it('goes by its name where it has one, and gets one when a second change follows', async () => {
    const of = await body({ ...PLATE, modifiers: [...PLATE.modifiers, { kind: 'tag', select: { near: [0.2, 0.1, 0.2] }, name: 'lid' }] })
    const lid = idsOf(of, 'faces', { tag: 'lid' })
    expect(choiceFor(of, 'faces', lid)).toEqual({ tag: 'lid' })
    const [move, dress] = [{ kind: 'move', select: { faces: [1, 2, 5], soft: 0.1 }, by: [0, 1, 0] }, { kind: 'dress', select: { faces: [1, 2, 5] }, material: 'Red' }]
    const both = goesOn([move], dress)
    expect(both).toEqual([{ kind: 'tag', select: { faces: [1, 2, 5] }, name: 'picked' }, { ...move, select: { tag: 'picked', soft: 0.1 } }, { ...dress, select: { tag: 'picked' } }])
    expect(goesOn(both, { ...dress, select: { faces: [3] } }).length).toBe(4)
    expect(goesOn([{ kind: 'subdivide' }], dress).length).toBe(2)
  })

  it('grows, shrinks, turns round, and is told as points, edges or faces', async () => {
    const of = await body()
    const up = idsOf(of, 'faces', { facing: 'up' })
    const more = spread(of, 'faces', up)
    expect(more.size).toBeGreaterThan(up.size)
    expect(shrunk(of, 'faces', more).size).toBeGreaterThanOrEqual(up.size)
    expect(others(of, 'faces', up).size).toBe(of.faces.length - up.size)
    expect(turnedInto(of, 'faces', 'points', up).size).toBe(9)
    expect([...turnedInto(of, 'points', 'faces', turnedInto(of, 'faces', 'points', up))].sort()).toEqual([...up].sort())
  })

  it('stands while it is moved where the change puts it', async () => {
    const of = await body()
    const said = { kind: 'move', select: { facing: 'up', soft: 0.4 }, by: [0.1, 0.2, 0], turn: [0, 30, 10], size: [1.5, 1, 0.5] }
    const much = pointsOf(of, said.select)
    const go = movedBy(said, middleOf(of.points, much))
    const after = changed(of, [{ ...Object.fromEntries(Object.entries(CHANGES.move.fields).map(([key, { of: usual }]) => [key, usual])), ...said }])
    much.forEach((n, i) => {
      const [p, q] = [of, after].map(({ points }) => Array.from(points.slice(i * 3, i * 3 + 3)))
      ;(n > 0 ? go(p, n) : p).forEach((x, k) => expect(x).toBeCloseTo(q[k], 6))
    })
  })

  it('becomes one change that can be read, and what came of it is picked then', async () => {
    const { ways, key, own, studio, rest } = await opened([PLATE])
    expect(key('Tab')).toBe(true)
    await rest()
    ways.held.ready(true)
    ways.work?.()
    const { hand } = ways
    hand.renew()
    hand.pick(idsOf(hand.of, 'faces', { facing: 'up' }))
    await hand.apply('Extrude', { kind: 'extrude', select: hand.choice(), by: 0.2 }, { after: 'new' })
    expect(own().modifiers.at(-1)).toEqual({ kind: 'extrude', select: { facing: 'up' }, by: 0.2 })
    await rest()
    ways.held.ready(true)
    hand.renew()
    expect(hand.picked.size).toBe(4)
    expect(hand.choice()).toEqual({ tag: 'new' })
    await studio.back()
    expect(own().modifiers).toEqual(PLATE.modifiers)
    // One that cannot be done says why, and nothing is written.
    await expect(hand.apply('Cut', { kind: 'boolean', with: 'Nobody' })).rejects.toThrow('Nobody')
    expect(own().modifiers).toEqual(PLATE.modifiers)
  })
})

describe('a face that is dragged', () => {
  it('goes with all of its corners', async () => {
    const { ways, stage, own, drag, rest, frame } = await opened([{ name: 'Box', shape: 'box', size: [1, 1, 1] }], { way: 'mesh' })
    const { hand } = ways
    hand.renew()
    const before = Array.from(hand.of.points)
    const front = hand.of.faces.findIndex((face) => face.every((i) => before[i * 3 + 2] > 0.4))
    hand.pick(new Set([front]), 'faces')
    const [x, y] = stage.spot([0, 0, 0.5])
    drag([[x, y], [x + 40, y], [x + 80, y]], { target: document.body })
    const [{ kind, by }] = own().modifiers
    expect(kind).toBe('move')
    await rest()
    ways.held.ready(true)
    frame()
    const went = Array.from({ length: before.length / 3 }, (_, i) => i).filter((i) => Math.abs(hand.of.points[i * 3] - before[i * 3] - by[0]) < 1e-5)
    expect(went.toSorted()).toEqual(hand.of.faces[front].toSorted())
  })
})

describe('a bridge', () => {
  it('makes a hole through a body, and says what to do where the two ends share a side of it', async () => {
    const cut = (near) => ({ kind: 'loopcut', near, count: 2 })
    const { studio, ways, own, rest } = await opened([{ ...PLATE, modifiers: [cut([0.5, 0, 0.1]), cut([0.1, 0, 0.5])] }], { way: 'mesh' })
    ways.held.ready(true)
    const { hand } = ways
    hand.renew()
    const between = (x) => {
      hand.pick(new Set([0.1, -0.1].flatMap((y) => [...idsOf(hand.of, 'faces', { near: [x, y, 0] })])), 'faces')
      return wayCommand('bridge').run(studio)
    }
    hand.as('faces')
    await expect(between(0.4)).rejects.toThrow('A side of the body lies between the two ends already')
    await between(0)
    expect(own().modifiers.at(-1)).toEqual({ kind: 'bridge', from: { near: [0, 0.1, 0] }, to: { near: [0, -0.1, 0] } })
    await rest()
    // Nine faces above and nine below, less one of each, twelve about it and four in the hole.
    expect(bodyIn(studio.builder.of(own(), studio.scene)).faces).toHaveLength(32)
  })
})

describe('paint', () => {
  it('is one step a stroke, and a layer that is filled has the faces that were picked', async () => {
    const { ways, paints, own, studio, rest } = await opened([PLATE], { way: 'paint' })
    await paints([[380, 300], [400, 300], [420, 300]])
    expect(own().paint.layers).toEqual([{ kind: 'strokes', strokes: [{ points: expect.any(Array), radius: expect.any(Number) }], color: '#c7382c' }])
    await rest()
    await paints([[380, 305], [420, 305]])
    expect(own().paint.layers.map(({ strokes }) => strokes.length)).toEqual([2])
    ways.change({ tool: 'fill', scope: 'side', color: '#112233' })
    await paints([[400, 300]])
    expect(own().paint.layers.at(-1)).toEqual({ kind: 'fill', color: '#112233', select: { side: expect.any(Array) } })
    await studio.back()
    await studio.back()
    await studio.back()
    expect(own().paint).toBeUndefined()
  })

  it('on chosen faces is there for the second order of a body too, whose answer went to another thread', async () => {
    const { made } = await one({ name: 'Box', shape: 'box' })
    const { Coats } = await import('../../../extensions/model/paint/coats.js')
    const brush = new Brush()
    const make = async (_, order) => {
      const done = brush.make(structuredClone(order))
      return structuredClone(done, { transfer: memoryOf(done) })
    }
    for (const color of ['#ff0000', '#00ff00']) {
      const scene = sceneOf([{ name: 'Box', shape: 'box', paint: { size: 256, layers: [{ kind: 'fill', color, select: { facing: 'front' } }] } }])
      const builder = await built(scene)
      const coats = new Coats(builder, { bytesOf: async () => null, make })
      await coats.ready(scene)
      expect(made.mesh.index.length).toBe(36)
      expect(coats.coversOf(scene.objects[0]).paint[0]).toBeCloseTo(1 / 6, 1)
    }
  })
})

describe('the ways to work', () => {
  it('are for one body that can be changed, and say why where they are not', async () => {
    const group = { name: 'Group', children: [{ name: 'In it', shape: 'box' }] }
    const { studio, ways, key } = await opened([PLATE, group, { name: 'Lit', light: 'point' }, { name: 'Held', shape: 'box', locked: true }])
    for (const [names, why] of [[[], 'Pick a body first'], [['Plate', 'Held'], 'Pick one body alone'], [['Group'], 'no body of its own'], [['Lit'], 'no body of its own'], [['Held'], 'is locked']]) {
      studio.pick(names)
      expect(ways.why()).toContain(why)
      expect(() => ways.go('sculpt')).toThrow(why)
    }
    studio.pick(['Plate'])
    expect(key('Tab')).toBe(true)
    expect(ways.way).toBe('mesh')
    expect(key('c')).toBe(true)
    expect(ways.way).toBe('sculpt')
    expect(key('Delete')).toBe(false) // the keys of the objects rest
    expect(studio.scene.objects.length).toBe(4)
    key('Escape')
    expect(ways.way).toBe('objects')
    key('p')
    studio.pick(['In it'])
    ways.look()
    expect([ways.way, ways.held.name]).toEqual(['paint', 'In it']) // another body is worked on in the same way
    studio.pick([])
    ways.look()
    expect(ways.way).toBe('objects')
  })

  it('the form that is seen alone is in clay, the strip says what it is, and it wears its own again after', async () => {
    const { ways, studio, stage, rest } = await opened([{ ...BALL, material: 'Red' }], { way: 'sculpt', materials: { Red: { color: '#ff0000' } } })
    await rest()
    const now = () => {
      const strip = document.createElement('div')
      render(new Tray(studio, document.body.appendChild(document.createElement('div'))).wrong(), strip)
      return [stage.world.nodes.get(BALL.name)[0].mesh.material.color.getHexString(), /^Only the form shows, in clay, and what is smaller than \d+ (mm|cm) is hidden/.test(strip.textContent.trim())]
    }
    expect(now()).toEqual(['ff0000', false])
    ways.change({ level: 0, bare: true })
    await rest()
    expect(now()).toEqual(['b9bcc0', true])
    ways.change({ bare: false })
    await rest()
    expect(now()).toEqual(['ff0000', false])
  })

  describe('all work on the body as the one before has left it', () => {
    const LINE = [[360, 260], [390, 268], [420, 280], [450, 300]]
    // body has what the file gives, what is in the hand, and what is drawn.
    const all = ({ ways, studio, stage, own }) => {
      const made = studio.builder.of(own(), studio.scene)
      const { points, faces, tags, crease, uvs } = bodyIn(made)
      const { held } = ways
      const { body } = held
      return { file: { points, faces, tags, crease, uvs, drawn: corners({ attributes: { position: { array: made.mesh.positions } }, index: { array: made.mesh.index, count: made.mesh.index.length }, drawRange: { count: Infinity } }) }, hand: { points: Array.from(held.state.points), faces: body.faces, tags: body.tags, crease: body.crease, uvs: body.uvs, drawn: corners(drawn(stage, 'Ball')) }, body }
    }
    // pull drags the face at the middle of the view.
    const pull = async ({ ways, drag, frame }) => {
      frame()
      ways.hand.as('faces')
      ways.hand.pick([ways.hand.find(400, 300).id])
      drag([[400, 300], [440, 300], [470, 310]], { target: document.body })
    }
    const DID = {
      'a stroke': ['sculpt', ({ drag }) => drag(LINE)],
      'a stroke that made other faces': ['sculpt', ({ ways, drag }) => (ways.change({ detail: 0.015 }), drag(LINE), ways.change({ detail: null }))],
      'a mask': ['sculpt', ({ ways, drag }) => (ways.change({ brush: 'mask' }), drag(LINE), ways.change({ brush: 'draw' }))],
      'the forms seen alone': ['sculpt', ({ ways }) => ways.change({ level: 0, bare: true })],
      'a face that was pulled': ['mesh', pull],
      'paint': ['paint', async ({ paints }) => paints(LINE)],
    }

    it.each(Object.entries(DID))('after %s', async (_, [first, does]) => {
      for (const next of ['mesh', 'sculpt', 'paint'].filter((way) => way !== first)) {
        const it_ = await opened([BALL], { way: first })
        const { ways, drag, rest, own } = it_
        await rest()
        await does(it_)
        ways.go(next) // before the worker is done with it
        await rest()
        ways.held.ready(true)
        await rest()
        const there = all(it_)
        expect(there.hand).toEqual(there.file)
        if (next === 'mesh') {
          expect(ways.hand.of).toBe(there.body)
          const { id, hit } = ways.hand.find(400, 300, 'faces')
          expect(there.body.faces[id]).toEqual(expect.arrayContaining(hit.corners))
        }
        ways.go('sculpt')
        ways.change({ level: 4, bare: false })
        await rest()
        drag(LINE.map(([x, y]) => [x, y + 60]))
        await rest()
        expect(own().modifiers.at(-1).kind).toBe('sculpt')
        const back = all(it_)
        expect(back.hand).toEqual(back.file)
      }
    })

    it.each(['a face that was pulled', 'a mask'])('and as it was, where %s is taken back at once', async (name) => {
      const [way, does] = DID[name]
      const it_ = await opened([BALL], { way })
      await it_.rest()
      await does(it_)
      await it_.studio.back()
      it_.frame()
      expect(it_.own().modifiers).toEqual(BALL.modifiers)
      const { hand, file } = all(it_)
      expect(hand).toEqual(file)
      expect(it_.ways.held.veiled).toBe(false)
    })
  })

  it('are not there where nothing can be changed', async () => {
    const { ways, key, studio } = await opened([PLATE], { readOnly: true })
    expect(studio.readOnly).toBe(true)
    key('Tab')
    key('c')
    expect(ways.way).toBe('objects')
  })

  it('have one meaning for each key, and a sign that the page knows', () => {
    for (const way of ['mesh', 'sculpt', 'paint']) {
      const keys = WAY_COMMANDS.filter((command) => command.ways?.includes(way) || !command.ways).flatMap((command) => [command.keys, command.also]).filter(Boolean)
      expect(keys.length, way).toBe(new Set(keys).size)
    }
    expect(wayCommand('extrude').ways).toEqual(['mesh'])
  })

  it('and all of the page have signs that are there to be drawn', () => {
    const at = join(import.meta.dirname, '../../../extensions/model/view')
    const named = readdirSync(at).filter((file) => file.endsWith('.js')).flatMap((file) => [...readFileSync(join(at, file), 'utf8').matchAll(/fd-icon name="([\w-]+)"|\bicon: '([\w-]+)'/g)].map(([, one, two]) => `${file}: ${one ?? two}`))
    expect(named.length).toBeGreaterThan(100)
    expect(named.filter((one) => !ICONS[one.split(': ')[1]])).toEqual([])
  })
})

describe('the pane', () => {
  const pane = async (objects, more) => {
    const lab = await opened(objects, more)
    const { studio } = lab
    if (more?.pick) studio.pick([more.pick])
    const el = document.createElement('div')
    document.body.append(el)
    const inspector = new Inspector(studio, el, { of: () => '' }, { more() {}, rename() {} })
    const draw = () => inspector.draw()
    studio.draw = draw
    draw()
    const heads = () => [...el.querySelectorAll('.done-to .folder')].map((one_) => [...one_.children].map((part) => part.textContent).join(': '))
    const button = (name) => [...el.querySelectorAll('button')].find((one_) => (one_.getAttribute('aria-label') ?? one_.textContent).trim() === name)
    return { ...lab, el, draw, heads, button }
  }
  const strokes = Array.from({ length: 42 }, (_, i) => ({ brush: i % 3 ? 'draw' : 'smooth', at: [0, 0, 0.5], radius: 0.1 }))
  const WORKED = { ...BALL, modifiers: [...BALL.modifiers, { kind: 'bend', angle: 20 }, { kind: 'sculpt', strokes }] }

  it('has all that was done to a body as a list: to read, fold, put earlier and take away', async () => {
    const { heads, button, own, draw, studio } = await pane([WORKED])
    expect(heads()).toEqual(['Even mesh: edge 0.04', 'Bend: angle 20', 'Sculpt: 42 strokes: 28 draw, 14 smooth'])
    button('Bend: before the one above').click()
    expect(own().modifiers.map(({ kind }) => kind)).toEqual(['bend', 'remesh', 'sculpt'])
    draw()
    button('Take the last one back').click()
    expect(own().modifiers[2].strokes.length).toBe(41)
    draw()
    button('Take even mesh away').click()
    expect(own().modifiers.map(({ kind }) => kind)).toEqual(['bend', 'sculpt'])
    await studio.back()
    await studio.back()
    await studio.back()
    expect(own().modifiers).toEqual(WORKED.modifiers)
  })

  it('says how many points and faces a mesh has after all that is done to it, and not those that it began with', async () => {
    const high = { name: 'Stone high', shape: 'icosphere', radius: 0.5, detail: 4, high: true, hidden: true }
    const light = { name: 'Stone', shape: 'mesh', looksOf: ['Stone high'], modifiers: [{ kind: 'lighter', over: 'Stone high', triangles: 600 }] }
    for (const object of [light, { name: 'Roof', shape: 'mesh', modifiers: [{ kind: 'subdivide', levels: 2 }] }, { name: 'Tent', shape: 'mesh' }]) {
      const { el, studio } = await pane([object, high])
      const { points, faces } = bodyIn(studio.builder.of(studio.scene.objects[0], studio.scene))
      const said = [...el.querySelectorAll('.fd-caption')].map((one_) => one_.textContent).filter((text) => /points,/.test(text))
      expect(said).toEqual([`${points.length / 3} points, ${faces.length} faces`])
      expect(faces.length === 5).toBe(object.name === 'Tent')
    }
  })

  it('shows the way that a bend really goes, and not one along itself', async () => {
    const { el, own, draw } = await pane([{ name: 'Strip', shape: 'box', size: [1, 0.1, 0.1], modifiers: [{ kind: 'bend', angle: 40, along: 'x' }] }])
    const leans = () => [...el.querySelectorAll('.done-to .row, .done-to .field')].find((one_) => /^\s*To/.test(one_.textContent)).querySelector('fd-select, fd-segmented').value
    expect(leans()).toBe('y')
    const { points } = (await one(own())).made
    expect(points).toEqual((await one({ ...own(), modifiers: [{ kind: 'bend', angle: 40, along: 'x', to: 'y' }] })).made.points)
    draw()
  })

  it('changes every field of every change there is, or says it in words', async () => {
    const some = Object.keys(CHANGES).filter((kind) => !Object.values(CHANGES[kind].fields).some((field) => field.needed && field.kind !== 'select'))
    const modifiers = some.map((kind) => ({ kind, ...(CHANGES[kind].fields.select?.needed ? { select: { facing: 'up' } } : {}) }))
    // Not all of them can be made of one body, one after the other. The pane has them nevertheless.
    const { el, heads, draw } = await pane([{ name: 'Box', shape: 'box', modifiers: modifiers.slice(0, 8) }])
    for (const folded of el.querySelectorAll('.done-to .folder[aria-expanded=false]')) folded.click()
    draw()
    expect(heads().length).toBe(8)
    for (const [i, step] of [...el.querySelectorAll('.done-to .step')].entries()) {
      const { kind } = modifiers[i]
      const names = Object.keys(CHANGES[kind].fields)
      expect(step.querySelectorAll('.field').length, kind).toBeGreaterThanOrEqual(names.length)
      expect([...step.querySelectorAll(':is(fd-number, fd-select, fd-slider, input, button)')].every((control) => control.getAttribute('label') || control.getAttribute('aria-label') || control.textContent.trim() || control.closest('fd-number, fd-select, fd-slider, fd-color')), kind).toBe(true)
    }
  })

  it('has of a piece that is laid what that piece can say, and not what the others can', async () => {
    const { el, draw } = await pane([BALL, { name: 'Light', shape: 'mesh', points: [], faces: [], modifiers: [{ kind: 'lay', over: 'Ball', faces: [{ ring: [0, 0, 0.5], radius: 0.1, width: 0.05 }, { strip: [[0.2, 0, 0.45], [0.2, 0.2, 0.4]], width: 0.05 }] }] }], { pick: 'Light' })
    for (let i = 0; i < 3; i++) {
      for (const folded of el.querySelectorAll('.done-to .folder[aria-expanded=false]')) folded.click()
      draw()
    }
    const names = [...el.querySelectorAll('.done-to .item')].map((one_) => [...one_.querySelectorAll('.field > .name')].map((name) => name.textContent))
    expect(names).toEqual([['Ring', 'Radius', 'Way', 'Width', 'Count', 'Mirror'], ['Strip', 'Closed', 'Width', 'Count', 'Mirror']])
  })

  it('offers every kind of change under its group, and those of the mesh through a pick', async () => {
    const { button, bridge, ways, own, studio, rest } = await pane([PLATE])
    let items
    bridge.menu = (_, list) => void (items = list)
    button('Add a change').click()
    const all = items.flatMap(({ title, items: inner, run }) => inner?.map((one_) => [title, one_.title, one_.run]) ?? [[title, title, run]])
    expect(all.length).toBe(Object.keys(CHANGES).length)
    expect(items.filter((one_) => one_.items).map(({ title }) => title).every((title) => Object.values(GROUPS).includes(title))).toBe(true)
    const run = (title) => all.find(([, name]) => name === title)[2]()
    run('Twist')
    expect(own().modifiers.at(-1).kind).toBe('twist')
    run('Extrude')
    expect(ways.way).toBe('mesh')
    expect(ways.told).toContain('Pick what extrude is about')
    await rest()
    ways.held.ready(true)
    ways.hand.renew()
    ways.hand.pick(idsOf(ways.hand.of, 'faces', { facing: 'up' }))
    run('Extrude')
    expect(own().modifiers.at(-1)).toMatchObject({ kind: 'extrude', select: { facing: 'up' } })
    await studio.back()
  })

  it('has the layers of the paint with the uppermost first, and hides one without losing what it was', async () => {
    const layers = [{ kind: 'fill', color: '#112233', opacity: 0.5 }, { kind: 'stroke', points: [[0, 0, 0.5]], radius: 0.1 }]
    const { button, own, draw, el } = await pane([{ ...PLATE, paint: { size: 256, layers } }])
    expect([...el.querySelectorAll('.layers .folder > b')].map((one_) => one_.textContent).slice(-2)).toEqual(['Brush stroke', 'All over'])
    button('Hide all over').click()
    expect(own().paint.layers[0]).toEqual({ ...layers[0], hidden: true })
    draw()
    button('Hide all over').click()
    expect(own().paint).toEqual({ size: 256, layers })
    draw()
    button('All over: higher').click()
    expect(own().paint.layers.map(({ kind }) => kind)).toEqual(['stroke', 'fill'])
  })

  it('has the forms of a body with how much there is of each', async () => {
    const { el, own, studio, button, draw } = await pane([{ ...BALL, forms: { smile: { value: 0.4, modifiers: [{ kind: 'move', select: { near: [0, 0, 0.5] }, by: [0, 0.1, 0] }] } } }])
    const number = el.querySelector('.form-value fd-number')
    expect(number.value).toBe(0.4)
    button('Move points for smile').click()
    expect([studio.ways.way, studio.ways.held.form]).toEqual(['mesh', 'smile'])
    draw()
    button('Take smile away').click()
    expect(own().forms).toBeUndefined()
  })
})

it('a choice is told in words that a person reads', () => {
  expect(saysChoice(null)).toBe('All of it')
  expect(saysChoice({ facing: 'up', soft: 0.1 })).toBe('What looks up, fading out over 0.1 m')
  expect(saysChoice({ near: [0, 0.5, 0] })).toBe('The one nearest to 0, 0.5, 0')
  expect(saysChoice({ not: { mark: 'mask' } })).toBe('All but the mark mask')
  expect(saysChoice({ faces: [1, 2, 3], grow: 1 })).toBe('3 faces by number, and 1 row round it')
  expect(saysChoice({ tag: 'new' })).toBe('What the change before made')
})
