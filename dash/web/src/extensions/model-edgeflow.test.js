// The light mesh over a sculpt in a hand: lines drawn on the sculpt that its edges follow, faces laid one by one, and points
// that stay on the surface. Each time a hand lets go there is one change in the file and one step to undo, it is the text that
// the tools of an AI write, and both sides of a mirror are alike. The eye and the bodies are the real ones, only the painter is
// a stand-in: there is no WebGL here.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { find } from '../../../extensions/model/doc/scene.js'
import { bodyIn } from '../../../extensions/model/geo/build.js'
import { measured } from '../../../extensions/model/geo/flow/measure.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { distance } from '../../../extensions/model/geo/vec.js'
import { command, press } from '../../../extensions/model/view/commands.js'
import { Goodness } from '../../../extensions/model/view/goodness.js'
import { oddIn } from '../../../extensions/model/view/meshing.js'
import { partedAt } from '../../../extensions/model/view/tracing.js'
import { wayCommand } from '../../../extensions/model/view/way-commands.js'
import { opened } from './model-hand-kit.js'
import { project, serve, worker } from './model-kit.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

// A trunk with a waist, the same on both sides, and a light mesh over it.
const TRUNK = { name: 'Trunk high', shape: 'lathe', profile: [[0, -0.7], [0.3, -0.65], [0.22, 0], [0.32, 0.5], [0, 0.7]], high: true, modifiers: [{ kind: 'remesh', edge: 0.05 }] }
const FLOW = { kind: 'flow', over: 'Trunk high', faces: 240, mirror: ['x'] }
const LIGHT = { name: 'Trunk', shape: 'mesh', looksOf: ['Trunk high'], modifiers: [FLOW] }
const EMPTY = { name: 'Trunk', shape: 'mesh', points: [], faces: [], looksOf: ['Trunk high'] }

// open has the light body in the way Mesh, its sculpt ready beneath it. On gives places of the view for places of the sculpt.
async function open(light = LIGHT, tools = {}, high = TRUNK) {
  const lab = await opened([light, high], { way: 'mesh' })
  const { ways, stage, rest, studio } = lab
  if (Object.keys(tools).length) ways.change(tools)
  ways.hand.beneath.ready(true)
  await rest()
  const { hand } = ways
  const spot = (p) => stage.spot(hand.beneath.ground.near(p).at)
  const drag = (places, keys) => lab.drag(places.map(spot), keys)
  const click = async (p) => {
    const [x, y] = spot(p)
    hand.point({ x, y })
    lab.drag([[x, y]])
  }
  const own = () => studio.doc.scene.objects[0]
  const steps = async () => (await rest(), (studio.doc.steps.list ?? []).filter(({ undone }) => !undone).length)
  const made = async () => {
    await rest()
    ways.held.ready(true)
    lab.frame()
    return hand.of
  }
  return { ...lab, hand, spot, drag, click, own, steps, made, last: () => own().modifiers.at(-1), told: () => ways.told }
}

// byTool is what a tool of an AI makes of the same model.
async function byTool(light, name, input) {
  const lab = project({ 'models/box/scene.json': JSON.stringify({ forge_model: 1, objects: [light, TRUNK] }) })
  serve(lab)
  const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: null, shown: null })
  await tools[name]({ look: false, model: 'box', object: 'Trunk', places: 'body', ...input }, { ...lab.bridge, by: 'Claude Code' })
  return find(lab.scene('box'), 'Trunk').object
}

const at = ({ points }, i) => Array.from(points.slice(i * 3, i * 3 + 3))
const all = (of) => Array.from({ length: of.points.length / 3 }, (_, i) => at(of, i))
// alike says that every point has another one on the other side of the middle.
function alike(of, near = 1e-6) {
  const list = all(of)
  return list.every(([x, y, z]) => list.some((q) => distance(q, [-x, y, z]) < near))
}
const offOf = ({ ground }, of) => Math.max(...all(of).map((p) => distance(p, ground.near(p).at)))
// alongs is how near the edges of a mesh come to a line, at most over its places, in edges of the mesh.
function besides(of, points) {
  const { edges } = netOf(of)
  const long = edges.reduce((sum, { a, b }) => sum + distance(at(of, a), at(of, b)), 0) / edges.length
  return Math.max(...points.map((p) => Math.min(...edges.map(({ a, b }) => {
    const [from, to] = [at(of, a), at(of, b)]
    const way = to.map((n, k) => n - from[k])
    const part = Math.max(0, Math.min(1, way.reduce((sum, n, k) => sum + n * (p[k] - from[k]), 0) / way.reduce((sum, n) => sum + n * n, 0)))
    return distance(p, from.map((n, k) => n + way[k] * part))
  })))) / long // prettier-ignore
}

describe('a line that goes through the middle', () => {
  const RING = Array.from({ length: 8 }, (_, i) => [Math.round(Math.sin((i * Math.PI) / 4) * 1000) / 1000 || 0, Math.round(Math.cos((i * Math.PI) / 4) * 1000) / 1000 || 0, 0])

  it.each([0, 1, 3, 4])('is cut in two halves where it has a place in it, wherever it begins: at %i', (from) => {
    const pieces = partedAt({ points: [...RING.slice(from), ...RING.slice(0, from)], closed: true }, 0)
    expect(pieces).toHaveLength(2)
    for (const { points, closed } of pieces) {
      expect(closed).toBe(false)
      expect([points[0], points.at(-1)].map(([x, y]) => [x, Math.abs(y)])).toEqual([[0, 1], [0, 1]])
      expect(points).toHaveLength(5)
      expect(new Set(points.slice(1, -1).map(([x]) => Math.sign(x))).size).toBe(1)
    }
  })

  it('stays whole where it only touches the middle', () => {
    const points = RING.map(([x, y]) => [x + 1, y, 0])
    expect(partedAt({ points, closed: true }, 0)).toEqual([{ points, closed: true }])
  })
})

describe('a line that the edges follow', () => {
  const DOWN = [[0.12, 0.35, 0.3], [0.13, 0.2, 0.3], [0.12, 0.05, 0.3], [0.1, -0.1, 0.3], [0.12, -0.3, 0.3]]

  it('is drawn by a drag, as few places and one step, and the mesh has edges along it on both sides', async () => {
    const { drag, own, steps, made, hand, studio } = await open()
    drag(DOWN)
    const [flow, ...more] = own().modifiers
    expect(more).toEqual([])
    expect(flow).toEqual({ ...FLOW, lines: [{ path: expect.any(Array) }] })
    const [{ path }] = flow.lines
    expect(path.length).toBeLessThan(DOWN.length + 1)
    expect(path.flat().every((n) => `${n}`.length <= 7)).toBe(true)
    expect(await steps()).toBe(1)
    const of = await made()
    const [line] = hand.pen.lyingOf('lines', flow.lines[0])
    expect(besides(of, line.points)).toBeLessThan(0.15)
    expect(besides(of, line.points.map(([x, y, z]) => [-x, y, z]))).toBeLessThan(0.15)
    expect(alike(of)).toBe(true)
    await studio.back()
    expect(own().modifiers).toEqual([FLOW])
  })

  it('is the text that the tool flow writes for the same line', async () => {
    const { drag, own } = await open()
    drag(DOWN)
    expect(await byTool(LIGHT, 'flow', { add: own().modifiers[0].lines })).toEqual(own())
  })

  it('goes on in the mirror from where it comes to the middle, and closes where it began', async () => {
    const { drag, own } = await open()
    drag([[0.02, 0.4, 0.3], [0.1, 0.3, 0.3], [0.16, 0.2, 0.3]])
    expect(own().modifiers[0].lines[0].path[0][0]).toBe(0)
    // One round the middle, drawn on both sides, is its one half.
    const ring = Array.from({ length: 17 }, (_, i) => [Math.sin((i / 16) * 2 * Math.PI) * 0.12, Math.cos((i / 16) * 2 * Math.PI) * 0.12 - 0.2, 0.3])
    drag(ring)
    const half = own().modifiers[0].lines[1]
    expect(half.closed).toBeUndefined()
    expect([half.path[0][0], half.path.at(-1)[0]]).toEqual([0, 0])
    expect(half.path.slice(1, -1).every(([x]) => x > 0)).toBe(true)
    // One beside it is all of it.
    drag(ring.map(([x, y, z]) => [x * 0.4 + 0.12, y * 0.4 + 0.3, z]))
    expect(own().modifiers[0].lines[2].closed).toBe(true)
  })

  it('goes round a limb by one press, level where it crosses the middle, or as one drags across', async () => {
    const { click, drag, own, steps, made, hand } = await open(LIGHT, { pen: 'ring' })
    await click([0.1, 0, 0.3])
    const [{ ring, way }] = own().modifiers[0].lines
    expect(ring[1]).toBeCloseTo(0, 1)
    expect(way[0]).toBe(0) // it is the same on both sides
    expect(Math.abs(way[1])).toBeGreaterThan(0.95)
    expect(await steps()).toBe(1)
    const of = await made()
    expect(besides(of, hand.pen.lyingOf('lines', own().modifiers[0].lines[0])[0].points)).toBeLessThan(0.15)
    drag([[0.02, 0.3, 0.3], [0.1, 0.33, 0.3], [0.2, 0.36, 0.25]])
    expect(own().modifiers[0].lines[1].way.every((n) => Math.abs(n) < 0.99)).toBe(true)
  })

  it('goes round the limb also near its end, where the surface looks down', async () => {
    const { click, own, hand } = await open(LIGHT, { pen: 'ring' }, { name: 'Trunk high', shape: 'capsule', radius: 0.3, height: 1.4, high: true, modifiers: TRUNK.modifiers })
    await click([0.1, -0.52, 0.29])
    const [line] = own().modifiers[0].lines
    const [{ points }] = hand.pen.lyingOf('lines', line)
    expect(Math.min(...points.map(([, , z]) => z))).toBeLessThan(-0.15) // it comes by at the back
  })

  it('lies in rings about a place by a drag from its middle outward, as many as somebody says', async () => {
    const { drag, own, steps, made } = await open(LIGHT, { pen: 'round', rings: 1 })
    drag([[0.13, 0.3, 0.3], [0.17, 0.3, 0.3], [0.22, 0.3, 0.25]])
    const [line] = own().modifiers[0].lines
    expect(line).toEqual({ round: expect.any(Array), radius: expect.any(Number), rings: 1 })
    expect(line.radius).toBeGreaterThan(0.08)
    expect(line.radius).toBeLessThan(0.16)
    expect(await steps()).toBe(1)
    expect(alike(await made())).toBe(true)
  })

  it('is picked by a press, changed by its dots and its rim, bent, and taken away, each as one step', async () => {
    const { click, drag, own, steps, hand, ways, key } = await open({ ...LIGHT, modifiers: [{ ...FLOW, lines: [{ path: [[0.1, 0.3, 0.27], [0.1, 0, 0.2], [0.1, -0.3, 0.24]] }, { round: [0.15, 0.45, 0.28], radius: 0.08 }] }] })
    const { lines } = own().modifiers[0]
    const [line] = hand.pen.lyingOf('lines', lines[0])
    ways.change({ pen: 'pick' })
    await click(line.points[Math.round(line.points.length * 0.25)])
    expect(await steps()).toBe(0)
    expect(hand.pen.chosen).toMatchObject({ list: 'lines', i: 0 })
    drag([hand.pen.knobs[2].at, [0.2, -0.32, 0.2]])
    const [{ path }, second] = own().modifiers[0].lines
    expect(path.slice(0, 2)).toEqual(lines[0].path.slice(0, 2))
    expect(path[2][0]).toBeGreaterThan(0.15)
    expect(second).toEqual(lines[1])
    expect(await steps()).toBe(1)
    // The line itself, taken between two dots, gets one there.
    const [bent] = hand.pen.lyingOf('lines', { path })
    drag([bent.points[Math.round(bent.points.length * 0.25)], [0.18, 0.15, 0.2]])
    expect(own().modifiers[0].lines[0].path).toHaveLength(4)
    expect(await steps()).toBe(2)
    hand.pen.choose('lines', 1)
    drag([hand.pen.knobs.find(({ id }) => id === 'radius').at, [0.15, 0.3, 0.28]])
    expect(own().modifiers[0].lines[1].radius).toBeGreaterThan(0.12)
    expect(await steps()).toBe(3)
    expect(key('Delete')).toBe(true)
    expect(own().modifiers[0].lines).toHaveLength(1)
    expect(await steps()).toBe(4)
    hand.pen.drop({ list: 'lines', i: 0 })
    expect(own().modifiers).toEqual([FLOW]) // and no empty list stays behind
  })

  it('may be taken back while the pointer is on it', async () => {
    const { drag, spot, hand, studio, frame, made } = await open()
    drag(DOWN)
    await made()
    const [x, y] = spot(hand.pen.lyingOf('lines', hand.pen.change.lines[0])[0].points[5])
    hand.point({ x, y })
    expect(hand.pen.over_).toMatchObject({ i: 0 })
    await studio.back()
    expect(() => frame()).not.toThrow()
  })

  it('says what is wrong with one that is too short, and writes nothing', async () => {
    const { drag, own, toasts } = await open()
    drag([[0.1, 0.1, 0.3], [0.115, 0.1, 0.3]])
    expect(own().modifiers).toEqual([FLOW])
    expect(toasts.at(-1)).toMatch(/shorter than a face: drag further/i)
  })

  it('says why no ring lies there, and writes nothing', async () => {
    const { drag, own, told } = await open(LIGHT, { pen: 'round', rings: 12 })
    drag([[0.13, 0.3, 0.3], [0.17, 0.3, 0.3], [0.19, 0.3, 0.25]])
    expect(own().modifiers).toEqual([FLOW])
    expect(told()).toMatch(/ring/)
  })
})

describe('a light body that was made in another way', () => {
  const LINE = [[0.12, 0.35, 0.3], [0.13, 0.1, 0.3], [0.12, -0.2, 0.3]]

  it('is made along lines from the first one on, with about as many faces', async () => {
    const { drag, own, steps, made } = await open({ ...LIGHT, modifiers: [{ kind: 'lighter', over: 'Trunk high', triangles: 400 }] }, { part: 'flow' })
    drag(LINE)
    expect(own().modifiers).toEqual([{ kind: 'flow', over: 'Trunk high', faces: 200, mirror: ['x'], lines: [{ path: expect.any(Array) }] }])
    expect(await steps()).toBe(1)
    expect((await made()).faces.every((face) => face.length === 4)).toBe(true)
  })

  it('follows no lines where it has its form by itself, and says what to do', async () => {
    const { drag, own, told, hand, studio } = await open({ name: 'Trunk', shape: 'box', size: [0.4, 1, 0.4], looksOf: ['Trunk high'] }, { part: 'flow' })
    expect(wayCommand('flow-line').when(studio)).toBe(false)
    expect(wayCommand('lay-quad').when(studio)).toBe(true)
    drag(LINE)
    expect(own().modifiers).toBeUndefined()
    expect(told()).toMatch(/has its form by itself: lay faces on it/)
    expect(hand.hint).toMatch(/follows no lines/)
  })

  it('is alike on both sides or not, as one step, in the text of the tool', async () => {
    const { own, steps, studio, hand } = await open()
    await wayCommand('both-sides').run(studio)
    expect(own().modifiers).toEqual([{ kind: 'flow', over: 'Trunk high', faces: 240 }])
    expect(hand.axes).toEqual([])
    expect(await steps()).toBe(1)
    await wayCommand('both-sides').run(studio)
    expect(own().modifiers).toEqual([FLOW])
  })
})

describe('how many faces, and where they are smaller', () => {
  it('is a place by a drag, as the tool writes it, with smaller faces there also when their size is left to it', async () => {
    const { drag, own, steps, made } = await open(LIGHT, { pen: 'dense' })
    const long = (of) => {
      const near = netOf(of).edges.filter(({ a }) => distance(at(of, a), [0.13, 0.3, 0.27]) < 0.1)
      return near.reduce((sum, { a, b }) => sum + distance(at(of, a), at(of, b)), 0) / near.length
    }
    const before = long(await made())
    drag([[0.13, 0.3, 0.3], [0.2, 0.3, 0.3], [0.24, 0.3, 0.2]])
    const { dense } = own().modifiers[0]
    expect(dense).toEqual([{ at: expect.any(Array), radius: expect.any(Number) }]) // twice is what is meant when nothing is said
    expect(await steps()).toBe(1)
    expect(before / long(await made())).toBeGreaterThan(1.4)
    expect(await byTool(LIGHT, 'flow', { dense })).toEqual(own())
  })

  it('has as many faces as one says, with a budget that fits them', async () => {
    const { ways, own, made, hand, studio, steps } = await open({ ...LIGHT, budget: 600 })
    const { setFaces } = await import('../../../extensions/model/view/about-flow.js')
    await setFaces(hand, 500)
    expect(own().modifiers[0].faces).toBe(500)
    expect(Math.abs((await made()).faces.length / 500 - 1)).toBeLessThan(0.2)
    expect(own().budget).toBeGreaterThanOrEqual(1000)
    expect(await steps()).toBe(1)
    expect(await byTool({ ...LIGHT, budget: 600 }, 'flow', { faces: 500 })).toEqual(own())
    expect(studio.doc.scene.objects[1]).toMatchObject(TRUNK)
    expect(ways.hand.part).toBe('flow')
  })
})

describe('faces laid by hand', () => {
  const Z = 0.3
  const QUAD = [[0.05, 0.2, Z], [0.15, 0.2, Z], [0.15, 0.3, Z], [0.05, 0.3, Z]]
  const laid = async (tools) => open(EMPTY, { part: 'lay', ...tools })

  it('makes a face of four presses, the other side too, as the tool mesh lays it', async () => {
    const { click, own, steps, made, hand } = await laid({ lays: 'quad' })
    for (const p of QUAD) await click(p)
    expect(own().modifiers).toEqual([{ kind: 'lay', over: 'Trunk high', faces: [{ quad: expect.any(Array) }, { quad: expect.any(Array) }] }])
    const [{ quad }, other] = own().modifiers[0].faces
    expect(other.quad).toEqual(quad.map(([x, y, z]) => [-x || 0, y, z]))
    expect(await steps()).toBe(1)
    const of = await made()
    expect(of.faces).toHaveLength(2)
    expect(offOf(hand.beneath, of)).toBeLessThan(1e-4)
    expect(await byTool(EMPTY, 'mesh', { ops: own().modifiers })).toEqual(own())
  })

  it('goes to the points that are there, and pulls an open edge out into the next face', async () => {
    const { click, drag, own, steps, made } = await laid({ lays: 'quad' })
    for (const p of QUAD) await click(p)
    await made()
    // Two corners come near to two that are there.
    for (const p of [[0.153, 0.203, Z], [0.24, 0.2, 0.2], [0.24, 0.3, 0.2], [0.147, 0.297, Z]]) await click(p)
    let of = await made()
    expect(of.points.length / 3).toBe(12) // six on each side: the two share an edge
    drag([[0.1, 0.302, Z], [0.1, 0.35, Z], [0.1, 0.4, Z]])
    of = await made()
    expect(of.faces).toHaveLength(6)
    expect(of.points.length / 3).toBe(16)
    expect(own().modifiers).toHaveLength(1) // all of it stands in one change, piece after piece
    expect(await steps()).toBe(3)
    expect(alike(of, 5e-3)).toBe(true) // as alike as the sculpt is on its two sides
  })

  it('takes a corner back, and all that is begun with Escape', async () => {
    const { click, hand, key, own } = await laid({ lays: 'quad' })
    for (const p of QUAD.slice(0, 3)) await click(p)
    key('Backspace')
    expect(hand.pen.corners).toHaveLength(2)
    key('Escape')
    expect(hand.pen.corners).toHaveLength(0)
    expect(hand.ways.way).toBe('mesh')
    expect(own().modifiers).toBeUndefined()
  })

  it.each([
    ['a row of faces along a drag', { lays: 'strip', width: 0.08 }, [[0.15, 0.4, Z], [0.15, 0.2, Z], [0.14, 0, Z], [0.15, -0.2, Z]], { strip: expect.any(Array), width: 0.08 }, 2],
    ['a band about a place', { lays: 'round', width: 0.04 }, [[0.14, 0.3, Z], [0.18, 0.3, Z], [0.21, 0.3, 0.2]], { ring: expect.any(Array), radius: expect.any(Number), width: 0.04 }, 2, { strip: expect.any(Array), closed: true, width: 0.04, count: expect.any(Number) }],
    ['a band across a limb', { lays: 'ring', width: 0.08 }, [[0.02, 0, Z], [0.1, 0, Z], [0.2, 0, 0.1]], { ring: expect.any(Array), way: expect.any(Array), width: 0.08 }, 1],
  ])('lays %s, shown before one lets go', async (_, tools, places, piece, sides, other = piece) => {
    const { drag, hand, frame, ways, own, steps, made } = await laid(tools)
    drag(places, { up: false })
    frame()
    const { made: trial } = hand.pen.trial
    ways.release(false)
    expect(own().modifiers[0].faces).toEqual([piece, other].slice(0, sides))
    expect(await steps()).toBe(1)
    const of = await made()
    expect(of.faces).toHaveLength(trial.faces.length * sides)
    // What was shown is what lies there.
    expect(Math.max(...trial.points.map((p) => Math.min(...all(of).map((q) => distance(p, q)))))).toBeLessThan(2e-3)
    expect(offOf(hand.beneath, of)).toBeLessThan(1e-4)
    expect(alike(of, 5e-3)).toBe(true) // as alike as the sculpt is on its two sides
  })

  it('goes round a limb by one press, and fills a field between four corners', async () => {
    const { click, ways, own, made, steps } = await laid({ lays: 'ring', width: 0.08 })
    await click([0.1, 0, Z])
    expect(own().modifiers[0].faces).toEqual([{ ring: expect.any(Array), way: expect.any(Array), width: 0.08 }])
    const band = (await made()).faces.length
    ways.change({ lays: 'patch', along: 3, across: 2 })
    for (const p of [[0.05, 0.25, Z], [0.2, 0.25, Z], [0.2, 0.4, Z], [0.05, 0.4, Z]]) await click(p)
    expect((await made()).faces.length).toBe(band + 12)
    expect(await steps()).toBe(2)
  })

  it('fills a field along the open edges that are there, and along a side that is drawn', async () => {
    const { click, drag, ways, own, made, hand } = await laid({ lays: 'strip', width: 0.06 })
    drag([[0.12, 0.35, Z], [0.12, 0.2, Z], [0.12, 0.05, Z]])
    const row = await made()
    // The outer side of the row, from above: of the two points at each height the one further out.
    const high = all(row).filter(([x]) => x > 0).toSorted((a, b) => b[1] - a[1])
    const right = high.filter((_, i) => i % 2 === 0).map((p, i) => [p, high[i * 2 + 1]].toSorted((a, b) => b[0] - a[0])[0])
    expect(right.length).toBeGreaterThan(3)
    ways.change({ lays: 'patch' })
    await click(right[0])
    await click(right.at(-1))
    await click([0.23, right.at(-1)[1], 0.1])
    // The last side but one is drawn: a drag from the corner before.
    drag([[0.23, right.at(-1)[1], 0.1], [0.215, 0.12, 0.2], [0.205, 0.17, 0.2], [0.2, 0.22, 0.2], [0.21, 0.27, 0.2], [0.24, right[0][1], 0.1]])
    const { patch } = own().modifiers[0].faces.at(-2)
    expect(patch[0]).toHaveLength(right.length)
    expect(patch[2].length).toBeGreaterThan(2)
    const of = await made()
    const field = (of.faces.length - row.faces.length) / 2
    expect(field % (right.length - 1)).toBe(0) // as many faces along it as the row has
    // It hangs together with the row: what was its open side has faces on both sides now.
    const { edges } = netOf(of)
    const seam = edges.filter(({ a, b }) => [a, b].every((i) => right.some((p) => distance(at(of, i), p) < 1e-4)))
    expect(seam).toHaveLength(right.length - 1)
    expect(seam.every(({ faces }) => faces.length === 2)).toBe(true)
    expect(hand.pen.corners).toHaveLength(0)
  })

  it('says why a face cannot lie on another, shows where, and writes nothing', async () => {
    const { click, own, made, told, hand } = await laid({ lays: 'quad' })
    for (const p of QUAD) await click(p)
    await made()
    const before = own()
    for (const p of [[0.07, 0.215, Z], [0.135, 0.215, Z], [0.135, 0.285, Z], [0.07, 0.285, Z]]) await click(p)
    expect(own()).toEqual(before)
    expect(told()).toBeTruthy()
    expect(told()).not.toMatch(/\[/)
    expect(hand.pen.corners.length).toBeLessThan(4)
  })

  it('says that a band would lie on its own mirror', async () => {
    const { drag, own, told } = await laid({ lays: 'round', width: 0.05 })
    drag([[0.08, 0.3, Z], [0.14, 0.3, Z], [0.2, 0.3, Z]])
    expect(own().modifiers).toBeUndefined()
    expect(told()).toMatch(/other side of the middle.*make it smaller/)
  })

  it('goes back to what was there when it is taken back before it is made', async () => {
    const { click, studio, made, own } = await laid({ lays: 'quad' })
    for (const p of QUAD) await click(p)
    await studio.back()
    expect((await made()).faces).toHaveLength(0)
    expect(own().modifiers).toBeUndefined()
  })
})

describe('points that stay on the sculpt', () => {
  const pointed = async (tools = {}) => {
    const lab = await open(LIGHT, { part: 'edit', kind: 'points', ...tools })
    const list = all(lab.hand.of)
    const i = list.reduce((best, p, k) => (distance(p, [0.14, 0.2, 0.22]) < distance(list[best], [0.14, 0.2, 0.22]) ? k : best), 0)
    Object.assign(lab.hand, { picked: new Set([i]) })
    return { ...lab, i, from: list[i] }
  }

  it('moves one over the surface, and its other in the mirror, as one step', async () => {
    const { drag, own, steps, made, hand, from, i } = await pointed()
    drag([from, [from[0] + 0.03, from[1] + 0.03, from[2]]], { target: document.body })
    const [, one, two, ...more] = own().modifiers
    expect(more).toEqual([])
    expect(one).toMatchObject({ kind: 'move', on: 'Trunk high' })
    expect(two).toEqual({ ...one, select: { near: one.select.near.with(0, -one.select.near[0]) }, by: one.by.with(0, -one.by[0]) })
    expect(await steps()).toBe(1)
    const of = await made()
    expect(distance(at(of, i), from)).toBeGreaterThan(0.02)
    expect(offOf(hand.beneath, of)).toBeLessThan(2e-3)
    expect(distance(at(of, i), hand.beneath.ground.near(at(of, i)).at)).toBeLessThan(1e-5)
    expect(alike(of, 5e-3)).toBe(true) // as alike as the sculpt is on its two sides
  })

  it('leaves the surface, and the other side, where somebody wants that', async () => {
    const { drag, own, from, ways } = await pointed({ stays: false, both: false })
    ways.change({ part: 'edit' })
    drag([from, [from[0] + 0.03, from[1] + 0.03, from[2]]], { target: document.body })
    const [, one, ...more] = own().modifiers
    // Lines that are mirrored have both sides alike, whatever the switch said before.
    expect(more).toHaveLength(0)
    expect(one).not.toHaveProperty('on')
  })

  it('moves a loop round the middle in one change, and mirrors what goes across it where both sides are picked', async () => {
    const { own, hand, made, studio } = await pointed()
    const { of } = hand
    const [axis] = hand.axes
    // Two points that are each other's mirror.
    const [i] = hand.picked
    const j = all(of).findIndex((p) => distance(p, at(of, i).with(axis, -at(of, i)[axis])) < 1e-6)
    hand.picked = new Set([i, j])
    expect(hand.saying({ kind: 'move', by: [0, 0.02, 0] })).toEqual([{ kind: 'move', select: expect.any(Object), by: [0, 0.02, 0], on: 'Trunk high' }])
    const across = hand.saying({ kind: 'move', by: [0.02, 0, 0] })
    expect(across.map(({ by }) => by[0]).toSorted()).toEqual([-0.02, 0.02])
    await hand.apply('Apart', across, { after: 'same' })
    expect(own().modifiers).toHaveLength(3)
    expect(alike(await made(), 5e-3)).toBe(true)
    await studio.back()
    expect(own().modifiers).toEqual([FLOW])
  })

  it('divides, deletes and merges on both sides', async () => {
    const { hand, own, made, studio, steps } = await pointed({ kind: 'faces' })
    const before = hand.of.faces.length
    const pick = () => (hand.picked = new Set([hand.of.faces.findIndex((face) => face.every((k) => hand.of.points[k * 3] > 0.05))]))
    pick()
    await wayCommand('divide').run(studio)
    expect(own().modifiers).toHaveLength(2)
    expect((await made()).faces.length).toBe(before + 6)
    pick()
    let items
    studio.bridge.menu = (_, list) => void (items = list)
    await wayCommand('remove').run(studio)
    await items[0].run()
    await vi.waitFor(() => expect(own().modifiers).toHaveLength(3))
    expect((await made()).faces.length).toBe(before + 4)
    pick()
    await wayCommand('remove').run(studio)
    await items.at(-1).run()
    await vi.waitFor(() => expect(own().modifiers.at(-1).kind).toBe('merge'))
    expect(own().modifiers.slice(3).map(({ kind, how }) => [kind, how])).toEqual([['merge', 'one'], ['merge', 'one']]) // one point a side, not one of both
    expect((await made()).faces.length).toBeLessThan(before + 4)
    expect(alike(hand.of, 5e-3)).toBe(true)
    expect(await steps()).toBe(3)
  })

  it('slides one along its edges and evens points out, both on the surface', async () => {
    const { own, steps, made, hand, from, i, spot, stage, studio, frame } = await pointed()
    const [x, y] = spot(from)
    stage.hands.at = { x, y }
    await wayCommand('slide').run(studio)
    studio.gesture.to(x + 3, y - 14)
    frame()
    studio.gesture.end()
    const [, one, two] = own().modifiers
    expect(one).toMatchObject({ kind: 'slide', on: 'Trunk high', part: expect.any(Number) })
    expect(two).toMatchObject({ kind: 'slide', to: one.to.with(0, -one.to[0] || 0), part: one.part })
    expect(await steps()).toBe(1)
    let of = await made()
    expect(distance(at(of, i), from)).toBeGreaterThan(0.005)
    expect(alike(of, 5e-3)).toBe(true) // as alike as the sculpt is on its two sides
    await wayCommand('relax').run(studio)
    expect(own().modifiers.at(-1)).toMatchObject({ kind: 'relax', on: 'Trunk high' })
    of = await made()
    expect(alike(of, 5e-3)).toBe(true)
    expect(distance(at(of, i), hand.beneath.ground.near(at(of, i)).at)).toBeLessThan(1e-5)
    expect(await steps()).toBe(2)
  })
})

describe('how good it is', () => {
  it('is told with the numbers that the tool has', async () => {
    const { hand, studio, made, rest } = await open()
    const of = await made()
    const goodness = new Goodness(studio)
    goodness.look(hand)
    await vi.waitFor(() => expect(goodness.look(hand).far).toBeTruthy())
    await rest()
    const found = goodness.look(hand)
    const own = measured(bodyIn(studio.builder.of(find(studio.scene, 'Trunk').object, studio.scene)), hand.beneath.dense, [0])
    expect(found).toMatchObject({ faces: own.faces, quads: own.quads })
    expect(found.fewer + found.more).toBe(own.odd.filter(({ edges, rim }) => (rim ? edges > 3 : edges !== 4)).length)
    expect(found.far.mean).toBeCloseTo(own.mean, 6)
    expect(found.far.most).toBeCloseTo(own.most, 6)
    expect(oddIn(of).length).toBeGreaterThan(0)
  })
})

describe('the way in', () => {
  const start = async (objects) => {
    const lab = await opened(objects)
    // Getting the sculpt ready goes on from picture to picture, which come here when somebody asks for them.
    const begin = async (id) => {
      let done = false
      const all = Promise.resolve(command(id).run(lab.studio)).finally(() => (done = true))
      while (!done) {
        lab.frame()
        await new Promise((next) => setTimeout(next, 5))
      }
      await all
      await lab.rest()
      return lab.studio.doc.scene
    }
    return { ...lab, begin }
  }

  it('begins a light mesh over a sculpt, alike on both sides, as one step, and goes on with the one that is there', async () => {
    const { begin, studio } = await start([{ ...TRUNK, high: undefined }])
    const scene = await begin('edge-flow')
    const [high, light] = scene.objects
    expect(high).toMatchObject({ name: 'Trunk high', high: true })
    expect(light).toMatchObject({ name: 'Trunk', shape: 'mesh', looksOf: ['Trunk high'], modifiers: [{ kind: 'flow', over: 'Trunk high', faces: 3000, mirror: ['x'] }] })
    expect([high.hidden, light.hidden]).toEqual([undefined, undefined]) // one sees both
    expect(studio.doc.steps.list).toHaveLength(1)
    expect([studio.picked, studio.ways.way, studio.ways.hand.part]).toEqual([['Trunk'], 'mesh', 'flow'])
    studio.ways.leave()
    studio.pick(['Trunk high'])
    expect((await begin('edge-flow')).objects).toHaveLength(2)
    expect(studio.doc.steps.list).toHaveLength(1)
    expect(studio.picked).toEqual(['Trunk'])
  })

  it('leaves the mirror out where the two sides differ, and begins with nothing for who lays all of it', async () => {
    const { begin, studio } = await start([{ ...TRUNK, high: undefined, modifiers: [...TRUNK.modifiers, { kind: 'bend', angle: 60 }] }])
    const scene = await begin('lay-light')
    expect(scene.objects[1]).toMatchObject({ points: [], faces: [] })
    expect(scene.objects[1].modifiers).toBeUndefined()
    expect(studio.ways.hand.part).toBe('lay')
    expect(studio.ways.hand.axes).toEqual([])
  })

  it('shows the edges of the light mesh with both and with it alone, and not over the sculpt alone', async () => {
    const { studio, hand, rest } = await open()
    const seen = async (which) => (await command(`see-${which}`).run(studio), await rest(), hand.group.visible)
    expect(await seen('high')).toBe(false)
    expect(await seen('both')).toBe(true)
    expect(hand.seen).toBeGreaterThan(0) // as deep in the sculpt as they are still seen
    expect(await seen('light')).toBe(true)
    expect(hand.seen).toBe(0)
  })

  it('works on the light mesh also while only the sculpt shows, and Escape leaves at last', async () => {
    const { studio, ways, hand, own, drag } = await open()
    await command('see-high').run(studio)
    expect(own().hidden).toBe(true)
    expect(ways.way).toBe('mesh')
    drag([[0.12, 0.35, 0.3], [0.13, 0.1, 0.3], [0.12, -0.2, 0.3]])
    expect(own().modifiers[0].lines).toHaveLength(1)
    hand.pen.stop()
    press(studio, { key: 'Escape', code: 'Escape' })
    expect(ways.way).not.toBe('mesh')
  })
})
