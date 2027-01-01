// Pictures pressed into a body, and strokes that leave its fine detail as it is, by numbers: how high a print is and where it
// lies, that nothing is smeared over a round form, what sixteen bits are for, that a hand and the file give the same body,
// and how deep the pores of a ball are after its form was changed beneath them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { check } from '../../../extensions/model/doc/check.js'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { repictured } from '../../../extensions/model/doc/lacks.js'
import { filesOf } from '../../../extensions/model/doc/scene.js'
import { finish as meshOf } from '../../../extensions/model/geo/body.js'
import { BRUSHES, HOLDS, KEEPERS, begin, bodyOf, close, dab, finish, start, stroke } from '../../../extensions/model/geo/brush.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { heightsOf, reliefOf } from '../../../extensions/model/geo/picture.js'
import { formOf } from '../../../extensions/model/geo/riding.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { unrolled } from '../../../extensions/model/geo/unroll.js'
import { RAD } from '../../../extensions/model/geo/vec.js'
import { Tray } from '../../../extensions/model/view/tray.js'
import { opened } from './model-hand-kit.js'
import { healthOf } from './model-health.js'
import { built, project, sceneOf, serve, worker } from './model-kit.js'
import { dome, letter, palettePng, picture, pngOf, ramp, ring } from './model-picture-kit.js'

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}, context = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) }, context)
const slab = () => make('box', { size: [1, 0.2, 1] })
const ball = (edge = 0.03) => done(make('sphere', { radius: 0.5 }), 'remesh', { edge })
const bytes = (of) => JSON.stringify([of.points, of.faces, of.uvs, of.crease])
const placesOf = ({ points }) => Array.from({ length: points.length / 3 }, (_, i) => points.slice(i * 3, i * 3 + 3))
const middleOf = (list) => list.toSorted((a, b) => a - b)[list.length >> 1]

const pictures = {
  'dome.png': await picture(dome),
  'dome8.png': await picture(dome, { depth: 8 }),
  'ring.png': await picture(ring(0.8), { size: 512 }),
  'ramp.png': await picture(ramp, { size: 512 }),
  'ramp8.png': await picture(ramp, { size: 512, depth: 8 }),
  'letter.png': await picture(letter),
  'both.png': await picture((u, v) => 0.5 + 0.5 * (dome(u * 2, v) - dome(u * 2 - 1, v))),
  'lines.png': await picture((u, v) => (dome(u, v) > 0 ? 0.5 + 0.5 * Math.cos(u * 2 * Math.PI * 40) : 0), { size: 512 }),
}

function stroked(of, ...list) {
  const state = begin(of)
  for (const said of list) stroke(state, said, { pictures })
  return bodyOf(state)
}

function sound(of) {
  const { faults, rims } = healthOf(of)
  expect(faults).toEqual([])
  expect(rims).toBe(0)
}

// lone counts the points that have no other one, to the last bit, where the mirror has it.
function lone(of) {
  const all = new Set(placesOf(of).map((p) => p.map((n) => n + 0).join()))
  return placesOf(of).filter(([x, y, z]) => !all.has([-x + 0, y + 0, z + 0].join())).length
}

describe('a picture', () => {
  it('is read as its file has it: sixteen bits to the last one, in lines or laced, and eight evened out by half a step at most', async () => {
    const at = (u, v) => 0.5 + 0.4 * Math.sin(u * 9 + v * 4)
    const [full, laced, few] = await Promise.all([{}, { laced: true }, { depth: 8 }].map((how) => picture(at, { size: 60, high: 41, ...how })))
    expect([full.width, full.height]).toEqual([60, 41])
    let [worst, off] = [0, 0]
    for (let y = 0; y < 41; y++) {
      for (let x = 0; x < 60; x++) {
        const want = at((x + 0.5) / 60, 1 - (y + 0.5) / 41)
        worst = Math.max(worst, Math.abs(full.data[y * 60 + x] - want))
        off = Math.max(off, Math.abs(few.data[y * 60 + x] - Math.round(want * 255) / 255))
      }
    }
    expect(worst).toBeLessThan(0.51 / 65535 + 1e-7)
    expect([...laced.data]).toEqual([...full.data])
    expect(off).toBeLessThan(0.51 / 255)
  })

  it('has no height that is no number, also where a dot has a colour that the file does not tell', async () => {
    const { data } = await heightsOf({ bytes: palettePng(3, 2, [[255, 255, 255], [128, 128, 128]], [0, 1, 7, 255, 1, 0]) })
    expect([...data].map((n) => Math.round(n * 255))).toEqual([255, 128, 0, 0, 128, 255])
  })

  it('has its ground where its rim is, and says what is wrong with it', async () => {
    expect(['dome.png', 'both.png'].map((name) => reliefOf(pictures[name]).ground)).toEqual([0, 0.5])
    expect(reliefOf(await picture((u, v) => 1 - dome(u, v))).ground).toBe(1)
    await expect(heightsOf({ bytes: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]) })).rejects.toThrow()
    expect(() => stroked(slab(), { brush: 'stamp', at: [0, 0.1, 0], radius: 0.2 })).toThrow('file: which picture of the project')
    expect(() => stroked(slab(), { brush: 'stamp', file: 'gone.png', at: [0, 0.1, 0], radius: 0.2 })).toThrow('gone.png is not at hand')
    expect(() => stroked(slab(), { brush: 'draw', file: 'dome.png', at: [0, 0.1, 0], radius: 0.2 })).toThrow('a picture is for stamp and pattern, and not for draw')
  })

  it('does nothing where it is clear', async () => {
    const half = { 'half.png': await picture(() => 1, { size: 64, solid: (u) => (u > 0.5 ? 1 : 0) }) }
    const state = begin(slab())
    stroke(state, { brush: 'stamp', file: 'half.png', at: [0, 0.1, 0], radius: 0.2, height: 0.02 }, { pictures: half })
    const tops = placesOf(bodyOf(state)).filter(([, y]) => y > 0.1001)
    expect(tops.length).toBeGreaterThan(50)
    expect(Math.min(...tops.map(([x]) => x))).toBeGreaterThan(-0.02)
  })
})

describe('a stamp', () => {
  it('is as high as it says at each place of the picture, and only there', () => {
    for (const [file, most] of [['dome.png', 0.0001], ['both.png', 0.0003]]) {
      const relief = reliefOf(pictures[file])
      const out = stroked(slab(), { brush: 'stamp', file, at: [0.1, 0.1, -0.05], radius: 0.2, height: 0.02 })
      sound(out)
      let worst = 0
      for (const [x, y, z] of placesOf(out)) {
        if (y < 0.075 || Math.max(Math.abs(x), Math.abs(z)) > 0.499) continue
        const [u, v] = [(x - 0.1) / 0.4 + 0.5, (-0.05 - z) / 0.4 + 0.5]
        const inside = u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98
        if (inside) worst = Math.max(worst, Math.abs(y - 0.1 - relief.at(u, v, 1 / 256) * 0.02))
        else if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) expect(y).toBeCloseTo(0.1, 9)
      }
      expect(worst, file).toBeLessThan(most)
    }
  })

  it('stands upright and reads from left to right, and turns to the left', () => {
    const front = make('box', { size: [1, 1, 0.2] })
    const raised = (more) => placesOf(stroked(front, { brush: 'stamp', file: 'letter.png', at: [0, 0, 0.1], radius: 0.25, height: 0.02, ...more })).filter(([, , z]) => z > 0.115)
    // The stem of the F is on its left, and its long bar is at the top right.
    const has = (list, x, y) => list.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.03)
    const up = raised()
    expect([has(up, -0.11, -0.15), has(up, 0.1, 0.16), has(up, 0.1, -0.15)]).toEqual([true, true, false])
    const left = raised({ turn: 90 })
    expect([has(left, 0.15, -0.11), has(left, -0.16, 0.1), has(left, 0.15, 0.1)]).toEqual([true, true, false])
  })

  it('is not smeared over a ball: a ring lies as far from its middle all round as on a flat side', () => {
    const c = [0.2, 0.3, 0.36].map((n) => n / Math.hypot(0.2, 0.3, 0.36))
    for (const r of [0.15, 0.45]) {
      const out = stroked(ball(0.025), { brush: 'stamp', file: 'ring.png', at: [0.2, 0.3, 0.36], radius: r, height: 0.02 })
      const bins = new Map()
      const side = [c[2], 0, -c[0]].map((n) => n / Math.hypot(c[0], c[2]))
      const up = [c[1] * side[2] - c[2] * side[1], c[2] * side[0] - c[0] * side[2], c[0] * side[1] - c[1] * side[0]]
      const dot = (a, b) => a.reduce((sum, n, k) => sum + n * b[k], 0)
      for (const p of placesOf(out)) {
        const long = Math.hypot(...p)
        const by = Math.max(0, long - 0.51) ** 2
        if (!by) continue
        const key = Math.round(Math.atan2(dot(p, up), dot(p, side)) / (Math.PI / 6)) % 12
        const bin = bins.get(key) ?? { sum: 0, all: 0 }
        bin.sum += Math.acos(dot(p, c) / long) * 0.5 * by
        bin.all += by
        bins.set(key, bin)
      }
      const far = [...bins.values()].map(({ sum, all }) => sum / all / r)
      expect(far.length).toBeGreaterThan(11)
      for (const one of far) expect(Math.abs(one / 0.8 - 1), `r ${r}`).toBeLessThan(0.02)
    }
  })

  it.each([[1024, 16], [512, 32], [32, 512]])('is whole where it is as narrow as a seam: %s by %s', async (size, high) => {
    // A line along the middle, half as wide as the picture is narrow.
    const [seam, long] = [Math.min(size, high) / Math.max(size, high), size > high ? 0 : 2]
    const line = await picture((u, v) => (Math.abs((size > high ? v : u) - 0.5) < 0.25 ? 1 : 0), { size, high })
    const state = begin(slab())
    stroke(state, { brush: 'stamp', file: 'line.png', at: [0, 0.1, 0], radius: 0.2, height: 0.004 }, { pictures: { 'line.png': line } })
    const out = bodyOf(state)
    sound(out)
    const up = placesOf(out).filter(([, y]) => y > 0.1036)
    // It stands all along the picture, no more than some hundredths of that from one of its points to the next, and nowhere beside it.
    const along = up.map((p) => p[long]).toSorted((a, b) => a - b)
    expect([along[0], along.at(-1)].map(Math.abs)).toEqual([expect.closeTo(0.2, 1), expect.closeTo(0.2, 1)])
    expect(Math.max(...along.slice(1).map((n, i) => n - along[i]))).toBeLessThan(0.02)
    expect(Math.max(...up.map((p) => Math.abs(p[2 - long])))).toBeLessThan(seam * 0.2 * 0.6)
  })

  // A cup without a floor: 20 cm wide, its wall 6 mm thick, with its lower rim at -0.05.
  const WALL = 0.006
  const cup = (edge) => done(make('lathe', { profile: [[0.1, 0.05], [0.1, -0.05]], wall: WALL }), 'remesh', { edge })

  it('goes round a thin rim as a sticker does: what comes up inside is what hangs over, less the wall itself', () => {
    const state = begin(cup(0.003))
    const place = [0, -0.035, 0.1] // 15 mm above the rim
    const { at, corners } = state.nearest(place)
    const list = Array.from({ length: state.count }, (_, i) => i).filter((i) => Math.hypot(...at.map((n, k) => state.points[i * 3 + k] - n)) < 0.06)
    const { spots } = unrolled(state, { place: at, corners, list, size: 0.008, up: [0, 1, 0] })
    const inside = list.flatMap((i, l) => (Math.hypot(state.points[i * 3], state.points[i * 3 + 2]) < 0.1 - WALL * 0.9 && Math.abs(state.points[i * 3]) < 0.004 ? [[state.points[i * 3 + 1] + 0.05, -spots[l * 2 + 1]]] : []))
    expect(inside.length).toBeGreaterThan(10)
    for (const [high, far] of inside) if (high > WALL) expect(Math.abs(far - (0.015 + WALL + high))).toBeLessThan(0.0026)
  })

  it('stays on the side of a thin wall that was pointed at, also where the mesh is coarse and goes round once it is finer', () => {
    const of = make('lathe', { profile: [[0.06, 0.105], [0.1, 0.06], [0.115, 0], [0.11, -0.05]], wall: 0.001, segments: 48 })
    for (const more of [{ at: [0.05, 0.03, 0.0965] }, { path: [[0.03, 0.03, 0.103], [0.05, 0.03, 0.0965]] }, { at: [0.05, 0.03, 0.0965], mirror: ['x'] }]) {
      const state = begin(of)
      const { moved: { from, to } } = stroke(state, { brush: 'stamp', file: 'dome.png', radius: 0.02, height: 0.004, ...more }, { pictures })
      expect(Math.hypot(to[0], to[2]) - Math.hypot(from[0], from[2])).toBeGreaterThan(0.003)
      sound(bodyOf(state))
    }
  })

  it('of a long strip stays on its own side of a thin plate, and with a mirror each side has its own', async () => {
    const [long, wide, deep] = [0.3, 0.05, 0.008]
    const strip = { 'strip.png': await picture((u, v) => (v > 0.2 && v < 0.8 && (u * 12) % 1 < 0.4 ? 1 : 0), { size: 768, high: 96 }) }
    const plate = done(make('box', { size: [long, wide, deep] }), 'remesh', { edge: 0.002 })
    const engraved = (more) => {
      const state = begin(plate)
      stroke(state, { brush: 'stamp', file: 'strip.png', at: [0, 0, deep / 2], radius: 0.12, height: -0.0007, ...more }, { pictures: strip })
      const out = bodyOf(state)
      sound(out)
      return placesOf(out)
    }
    const one = engraved()
    const isUnder = ([x, y]) => Math.abs(x) < 0.13 && Math.abs(y) < 0.018
    expect(Math.min(...one.filter((p) => p[2] > 0 && isUnder(p)).map(([, , z]) => z))).toBeCloseTo(deep / 2 - 0.0007, 5)
    // The back and the narrow sides are as they were, and no finer.
    const was = placesOf(plate)
    for (const isThere of [([, , z]) => z < 0.0005 - deep / 2, ([, y]) => Math.abs(y) > wide / 2 - 0.0005]) expect(one.filter(isThere).map(String).toSorted()).toEqual(was.filter(isThere).map(String).toSorted())
    const both = engraved({ mirror: ['z'] })
    const all = new Set(both.map(([x, y, z]) => `${x} ${y} ${z + 0}`))
    expect(both.filter(([x, y, z]) => !all.has(`${x} ${y} ${-z + 0}`))).toEqual([])
    const deepest = (list, side) => list.filter((p) => p[2] * side > 0 && isUnder(p) && Math.abs(p[2]) < deep / 2 - 0.00069)
    for (const side of [1, -1]) expect(Math.abs(deepest(both, side).length / deepest(one, 1).length - 1)).toBeLessThan(0.1)
  })

  it('that goes all about a rod ends where it meets itself, and has each side there as it is drawn', async () => {
    const [round, r, high] = [0.01, 0.06, 0.0005]
    const strip = { 'strip.png': await picture((u, v) => (v > 0.2 && v < 0.8 && (u * 12 + v) % 1 < 0.4 ? 1 : 0), { size: 768, high: 96 }) }
    const relief = reliefOf(strip['strip.png'])
    const state = begin(done(make('cylinder', { radius: round, height: 0.04, segments: 64 }), 'remesh', { edge: 0.001 }))
    stroke(state, { brush: 'stamp', file: 'strip.png', at: [0, 0, round], radius: r, height: high }, { pictures: strip })
    const out = bodyOf(state)
    sound(out)
    let [off, all] = [0, 0]
    for (const [x, y, z] of placesOf(out)) {
      const [turn, far] = [Math.atan2(x, z), Math.hypot(x, z) - round]
      if (Math.abs(y) > 0.006 || Math.abs(turn) < 2 || Math.abs(turn) > Math.PI - 0.06) continue
      all++
      // What a wall is between is as good as it gets: a point may be a hair to this or that side of it.
      const near = [-1, 0, 1].map((k) => relief.at((turn * round + k * 0.0003) / (2 * r) + 0.5, y / (r / 4) + 0.5, 0) * high)
      if (far < Math.min(...near) - high * 0.1 || far > Math.max(...near) + high * 0.1) off++
    }
    expect(all).toBeGreaterThan(300)
    expect(off / all).toBeLessThan(0.03)
  })

  it('has walls as straight where somebody says how fine it is as where it finds that itself', async () => {
    const bar = { 'bar.png': await picture((u) => (Math.abs(u - 0.5) < 0.2 ? 1 : 0), { size: 512 }) }
    const [high, half, turn] = [0.02, 0.2 * 0.4, 17]
    // How high it is along the middle of a wall, from place to place: of one that is ragged as good as anything.
    const off = (more) => {
      const state = begin(slab())
      stroke(state, { brush: 'stamp', file: 'bar.png', at: [0, 0.1, 0], radius: 0.2, height: high, turn, ...more }, { pictures: bar })
      const out = bodyOf(state)
      sound(out)
      const { positions, index } = meshOf(out)
      const tree = new Tree(positions, index)
      const [cos, sin] = [Math.cos(turn * RAD), Math.sin(turn * RAD)]
      const tops = Array.from({ length: 200 }, (_, i) => {
        const along = (i / 199 - 0.5) * 0.3
        tree.ray(half * cos - along * sin, 1, -(half * sin + along * cos), 0, -1, 0)
        return (0.9 - tree.far) / high
      })
      return Math.max(...tops) - Math.min(...tops)
    }
    expect(off({})).toBeLessThan(0.25)
    for (const detail of [0.01, 0.006]) expect(off({ detail }), `detail ${detail}`).toBeLessThan(0.25)
  })

  it('tells how much of its picture shows where the mesh is too coarse for that, and how fine one would do', () => {
    const plate = done(slab(), 'remesh', { edge: 0.05 })
    const lacks = (kind, said) => done(plate, kind, said, { pictures }).told.at(-1).lacks
    const print = (more) => ({ strokes: [{ brush: 'stamp', at: [0, 0.1, 0], radius: 0.1, height: 0.001, ...more }] })
    expect(lacks('sculpt', print({ file: 'letter.png' }))).toBeUndefined()
    const few = lacks('sculpt', print({ file: 'lines.png' }))
    expect(few).toMatchObject({ file: 'lines.png', shows: expect.any(Number), faces: expect.any(Number) })
    expect(few.shows).toBeLessThan(0.85)
    expect(few.needs).toBeLessThan(few.edge)
    expect(lacks('sculpt', print({ file: 'lines.png', detail: few.needs }))).toBeUndefined()
    // A mesh that is to stay as it is shows less of all.
    expect(lacks('sculpt', print({ file: 'letter.png', detail: 0 })).shows).toBeLessThan(0.8)
    // One that lies all over goes by the edges there, for the brush as for the change.
    const all = lacks('sculpt', { strokes: [{ brush: 'pattern', file: 'lines.png', at: [0, 0.1, 0], radius: 0.15, size: 0.1, height: 0.001 }] })
    expect(all.shows).toBeLessThan(0.85)
    const over = { file: 'lines.png', size: 0.1, height: 0.001, detail: 0.01 }
    const wide = lacks('displace', over)
    expect(wide.shows).toBeLessThan(0.5)
    expect(wide.size).toBeGreaterThan(over.size)
    expect(lacks('displace', { ...over, size: wide.size })).toBeUndefined()
  })

  it('has no steps, from eight bits as from sixteen', () => {
    // A slope of 0.1 over 0.4 has steps of 0.0004 where eight bits are taken as they are.
    const off = (file) => {
      const out = stroked(slab(), { brush: 'stamp', file, ground: 0, at: [0, 0.1, 0], radius: 0.2, height: 0.1 })
      return Math.max(...placesOf(out).flatMap(([x, y, z]) => (y > 0.1001 && Math.abs(x) < 0.15 && Math.abs(z) < 0.15 ? [Math.abs(y - 0.1 - (x / 0.4 + 0.5) * 0.1)] : [])))
    }
    expect(off('ramp.png')).toBeLessThan(0.00001)
    expect(off('ramp8.png')).toBeLessThan(0.0001)
  })

  it('lies side by side along a path, goes its way or stays upright, and differs where it is told to', () => {
    const go = (more) => {
      const state = begin(slab())
      return stroke(state, { brush: 'stamp', file: 'dome.png', path: [[-0.3, 0.1, 0], [0.3, 0.1, 0]], radius: 0.05, height: 0.01, ...more }, { pictures }) // prettier-ignore
    }
    expect([go(), go({ spacing: 1 }), go({ spacing: 6 })].map(({ prints }) => prints)).toEqual([7, 13, 3])
    const tops = (more) => placesOf(stroked(slab(), { brush: 'stamp', file: 'dome.png', path: [[-0.3, 0.1, 0], [0.3, 0.1, 0]], spacing: 4, radius: 0.05, height: 0.01, ...more })).filter(([, y]) => y > 0.1) // prettier-ignore
    expect(Math.max(...tops().map(([, y]) => y))).toBeCloseTo(0.11, 4)
    expect(Math.max(...tops({ scatter: 2 }).map(([, , z]) => Math.abs(z)))).toBeGreaterThan(0.07)
    expect(Math.max(...tops({ vary: 1 }).map(([, y]) => y))).toBeLessThan(0.1101)
    expect(bytes(stroked(slab(), { brush: 'stamp', file: 'letter.png', path: [[-0.2, 0.1, 0], [0.2, 0.1, 0]], radius: 0.05 }))).not.toBe(bytes(stroked(slab(), { brush: 'stamp', file: 'letter.png', path: [[-0.2, 0.1, 0], [0.2, 0.1, 0]], radius: 0.05, follow: false }))) // prettier-ignore
  })
})

// ---- the same by a hand and by the file

// byHand does a stroke as a hand in the view does it: place after place, each with what the pen presses.
function byHand(of, { path, at, radius, ...said }, presses) {
  const live = start(of, { ...said, radius }, { pictures })
  const places = path ?? [at]
  places.forEach((place, i) => dab(live, place, presses ? { radius: radius * presses[i] } : undefined))
  close(live)
  return finish(live)
}

const LINE = [[0.1, 0.3, 0.39], [0.2, 0.3, 0.35], [0.3, 0.3, 0.27], [0.4, 0.1, 0.28]] // prettier-ignore
const STAMPED = {
  'one print': { at: [0.25, 0.3, 0.31], turn: 20 },
  'prints along a path': { path: LINE },
  'prints that are thrown about': { path: LINE, scatter: 0.6, vary: 0.7, spacing: 1.3, seed: 4 },
  'prints that stay upright, into it': { path: LINE, follow: false, strength: -0.8, falloff: 'soft' },
}

describe('a hand and the file', () => {
  const same = (of, said) => {
    const state = begin(of)
    const { stroke: told } = byHand(state, said)
    const hand = bodyOf(state)
    expect(bytes(hand)).not.toBe(bytes(of))
    expect(bytes(stroked(of, JSON.parse(JSON.stringify(told))))).toBe(bytes(hand))
    return hand
  }

  it.each(Object.entries(STAMPED))('give the same body to the last bit: %s', (_, more) => {
    sound(same(ball(0.05), { brush: 'stamp', file: 'letter.png', radius: 0.09, ...more }))
  })

  it('do so with a picture that is laid again and again', () => {
    sound(same(ball(0.04), { brush: 'pattern', file: 'dome.png', path: LINE, radius: 0.12, size: 0.07, turn: 30 }))
  })

  it.each(KEEPERS)('do so with %s that keeps what is fine', (brush) => {
    const more = HOLDS.includes(brush) ? { at: [0.25, 0.3, 0.31], ...{ grab: { by: [0.05, 0.12, 0.08] }, twist: { angle: 60 } }[brush] } : { path: LINE }
    const of = done(ball(0.03), 'displace', { pattern: 'rough', size: 0.09, height: 0.01, detail: 0.03 })
    const out = same(of, { brush, radius: 0.18, keep: 0.14, ...more })
    expect(out.faces).toEqual(of.faces)
    sound(out)
  })

  it('do so on both sides of a mirror', () => {
    const of = ball(0.04)
    expect(lone(of)).toBe(0)
    for (const said of [{ brush: 'stamp', file: 'letter.png', radius: 0.1, path: LINE, scatter: 0.4 }, { brush: 'grab', at: [0.2, 0.3, 0.35], radius: 0.25, by: [0.05, 0, 0.1], keep: 0.15 }, { brush: 'smooth', path: LINE, radius: 0.2, keep: 0.15 }]) {
      const out = stroked(of, { ...said, mirror: ['x'] })
      expect(bytes(out)).not.toBe(bytes(of))
      expect(lone(out), said.brush).toBe(0)
      sound(out)
    }
  })
})

// ---- what is fine stays as it is

// PORES are dents of 4 mm in a ball of one metre, some 5 cm apart.
const WAVE = (2 * Math.PI) / 0.05
const dent = ([x, y, z]) => -0.004 * Math.max(0, Math.sin(x * WAVE) * Math.sin(y * WAVE) * Math.sin(z * WAVE))
function pored() {
  const even = ball(0.0125)
  const deep = placesOf(even).map((p) => dent(p.map((n) => (n / Math.hypot(...p)) * 0.5)))
  const of = { ...even, points: placesOf(even).flatMap((p, i) => p.map((n) => n * (1 + deep[i] / Math.hypot(...p)))) }
  // Each pore with the points round it that lie in none.
  const rest = placesOf(of)
  const near = (p, q, far) => Math.abs(p[2] - q[2]) < far && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < far
  const pores = deep.flatMap((n, i) => (n < -0.0032 && rest[i][2] > 0.2 ? [{ i, round: rest.flatMap((q, j) => (deep[j] > -0.0002 && near(rest[i], q, 0.028) ? [j] : [])) }] : [])).filter(({ round }) => round.length > 7)
  return { even, of, pores }
}

// depth is how far each pore lies below the plane that fits what is round it best.
function depth(of, pores) {
  const at = placesOf(of)
  return pores.map(({ i, round }) => {
    const middle = [0, 1, 2].map((k) => round.reduce((sum, j) => sum + at[j][k], 0) / round.length)
    const rows = [0, 1, 2].map((a) => [0, 1, 2].map((b) => round.reduce((sum, j) => sum + (at[j][a] - middle[a]) * (at[j][b] - middle[b]), 0)))
    const all = rows[0][0] + rows[1][1] + rows[2][2]
    let way = middle.map((n, k) => n + 1e-3 * k)
    for (let n = 0; n < 100; n++) {
      const next = [0, 1, 2].map((a) => all * way[a] - rows[a].reduce((sum, one, b) => sum + one * way[b], 0))
      way = next.map((one) => one / Math.hypot(...next))
    }
    const out = way.reduce((sum, n, k) => sum + n * middle[k], 0) < 0 ? -1 : 1
    return at[i].reduce((sum, n, k) => sum + (n - middle[k]) * way[k] * out, 0)
  })
}

const FORMS = {
  grab: { at: [0, 0, 0.5], radius: 0.35, by: [0, 0.1, 0.25] },
  draw: { path: [[-0.2, 0, 0.45], [0.2, 0, 0.45]], radius: 0.2, height: 0.08 },
  clay: { at: [0, 0, 0.5], radius: 0.2 },
  inflate: { at: [0, 0, 0.5], radius: 0.25 },
  smooth: { path: [[-0.2, 0, 0.45], [0.2, 0, 0.45]], radius: 0.25 },
  flatten: { at: [0, 0, 0.5], radius: 0.25 },
  scrape: { at: [0, 0, 0.5], radius: 0.25, height: -0.02 },
  fill: { at: [0, 0, 0.5], radius: 0.25 },
  twist: { at: [0, 0, 0.5], radius: 0.35, angle: 60 },
  grow: { at: [0, 0, 0.3], radius: 0.35 },
  pinch: { path: [[-0.2, 0, 0.45], [0.2, 0, 0.45]], radius: 0.2 },
  crease: { path: [[-0.2, 0, 0.45], [0.2, 0, 0.45]], radius: 0.15, height: 0.04 },
} // prettier-ignore

describe('a stroke that keeps what is fine', () => {
  const { even, of, pores } = pored()
  const [was, flat] = [of, even].map((one) => depth(one, pores))
  // kept is how deep the pores that went along are, as a part of how deep they were. What the form itself bends about them is
  // told by the same stroke on the ball without pores.
  const kept = (said) => {
    const [out, bent] = [of, even].map((one) => stroked(one, said))
    const [now, by] = [out, bent].map((one) => depth(one, pores))
    const [from, to] = [of, out].map(placesOf)
    return pores.flatMap(({ i }, n) => (Math.hypot(...from[i].map((x, k) => x - to[i][k])) > 0.003 ? [(now[n] - by[n]) / (was[n] - flat[n])] : []))
  }

  it('is measured on pores that are there', () => {
    expect(pores.length).toBeGreaterThan(40)
    expect(middleOf(was)).toBeLessThan(-0.003)
  })

  it('goes by a finer form on a leg that is thinner than what is kept, which would be a needle otherwise', () => {
    const table = done(make('lathe', { profile: [[0, 0.3], [0.2, 0.3], [0.2, 0.25], [0.02, 0.2], [0.02, -0.3], [0, -0.3]] }), 'remesh', { edge: 0.008 })
    const isLeg = (state, i) => Math.abs(state.ground[i * 3 + 1] + 0.1) < 0.12
    const [bare, on] = [begin(table), begin(table)]
    // Its form is a leg as well,
    const { base } = formOf(bare, 0.12)
    const legs = Array.from({ length: bare.count }, (_, i) => i).filter((i) => isLeg(bare, i))
    expect(middleOf(legs.map((i) => Math.hypot(base[i * 3], base[i * 3 + 2])))).toBeGreaterThan(0.007)
    // and all of it that is under the brush goes outward from there, without any of it being torn away.
    stroke(on, { brush: 'inflate', path: [[0.02, 0, 0], [0.02, -0.2, 0]], radius: 0.06, keep: 0.12 }, {})
    for (const i of legs) {
      for (let c = on.head[i]; c >= 0; c = on.next[c]) {
        const j = on.corners[on.after(c)]
        const [now, was] = [on.points, on.ground].map((p) => Math.hypot(...[0, 1, 2].map((k) => p[i * 3 + k] - p[j * 3 + k])))
        expect(now).toBeLessThan(Math.max(was, 0.004) * 4)
      }
    }
    sound(bodyOf(on))
  })

  it('does not tear a plate that is thinner than what is kept, with prints on it that are much finer than the rest', () => {
    const plate = stroked(make('cylinder', { radius: 0.3, height: 0.04, bevel: 0.01, segments: 96 }), ...[0, 1, 2, 3, 4, 5].map((n) => ({ brush: 'stamp', file: 'ring.png', at: [0.235 * Math.cos(n), 0.02, 0.235 * Math.sin(n)], radius: 0.035, height: 0.003 })))
    const pull = { brush: 'grab', at: [0, 0.02, 0], by: [0, 0.08, 0], radius: 0.3 }
    const [kept, plain] = [stroked(plate, { ...pull, keep: 0.097 }), stroked(plate, pull)]
    const long = ({ points }, i, j) => Math.hypot(...[0, 1, 2].map((k) => points[i * 3 + k] - points[j * 3 + k])) + 1e-5
    // Its rim once slid in beneath them, by half of what is kept, and tore thousands of edges apart.
    let torn = 0
    for (const face of plate.faces) face.forEach((i, n) => (torn += long(kept, i, face[(n + 1) % face.length]) > 3 * long(plain, i, face[(n + 1) % face.length]) ? 1 : 0))
    expect(torn).toBeLessThan(400)
    sound(kept)
  })

  it('leaves a bulge that is drawn beneath a print as smooth right beside that as one on a bare plate', () => {
    const bulge = { brush: 'draw', at: [0, 0.1, 0], radius: 0.4, strength: 0.6 }
    const print = { brush: 'stamp', file: 'ring.png', at: [0, 0.1, 0], radius: 0.1, height: 0.01 }
    // rough is how unevenly the points beside the print look, in degrees: each against those that share an edge with it.
    const rough = (list) => {
      const state = begin(done(make('box', { size: [1, 0.2, 1] }), 'remesh', { edge: 0.02 }))
      for (const said of list) stroke(state, said, { pictures })
      const { corners, head, next, normals, points } = state
      let [sum, many] = [0, 0]
      for (let i = 0; i < state.count; i++) {
        const far = Math.hypot(points[i * 3], points[i * 3 + 2])
        if (points[i * 3 + 1] < 0.09 || far < 0.12 || far > 0.2) continue
        const mean = [0, 0, 0]
        let all = 0
        for (let c = head[i]; c >= 0; c = next[c], all++) for (let k = 0; k < 3; k++) mean[k] += normals[corners[state.after(c)] * 3 + k]
        sum += mean.reduce((far, n, k) => far + (n / all - normals[i * 3 + k]) ** 2, 0)
        many++
      }
      return (Math.sqrt(sum / many) * 180) / Math.PI
    }
    const bare = rough([bulge])
    const [without, keeping] = [rough([print, bulge]), rough([print, { ...bulge, keep: 0.25 }])]
    expect(keeping).toBeLessThan(Math.max(bare, without) * 1.3)
  })

  it.each(Object.entries(FORMS))('%s: the pores are as deep as they were', (brush, fields) => {
    const parts = kept({ brush, ...fields, keep: 0.08 })
    expect(parts.length).toBeGreaterThan(5)
    expect(Math.abs(middleOf(parts) - 1)).toBeLessThan(0.03)
  })

  it('and without it they are not', () => {
    for (const [brush, most] of [['smooth', 0.4], ['flatten', 0.7], ['pinch', 0.5], ['grab', 0.9]]) expect(middleOf(kept({ brush, ...FORMS[brush] })), brush).toBeLessThan(most)
  })

  it('is told by what smooth leaves with form: the ball, as large as it was, with none of its pores', () => {
    const form = done(of, 'smooth', { size: 0.08, form: true })
    expect(form.faces).toEqual(of.faces)
    expect(Math.abs(middleOf(depth(form, pores).map((n, i) => (n - flat[i]) / (was[i] - flat[i]))))).toBeLessThan(0.12)
    const far = placesOf(form).map((p) => Math.hypot(...p))
    expect(Math.min(...far)).toBeGreaterThan(0.493)
    expect(Math.max(...far)).toBeLessThan(0.503)
  })

  it('leaves the mesh to other strokes, and says what it cannot do', () => {
    const say = (more) => () => stroked(ball(0.05), { brush: 'draw', at: [0, 0, 0.5], radius: 0.2, ...more })
    expect(say({ keep: 0.1, detail: 0.02 })).toThrow('leaves the mesh as it is')
    expect(say({ keep: 0.4 })).toThrow('nothing would be left to shape: say less than')
    expect(say({ brush: 'pattern', keep: 0.1 })).toThrow('a pattern brings fine detail itself')
    expect(KEEPERS.every((brush) => brush in BRUSHES && !BRUSHES[brush].finer)).toBe(true)
  })
})

// ---- a picture all over, and pictures in a scene

describe('a picture in a scene', () => {
  const file = 'textures/dome.png'
  const bump = { name: 'Bump', shape: 'box', size: [1, 0.2, 1], modifiers: [{ kind: 'displace', file, size: 0.5, height: 0.02, lay: 'sides', detail: 0.02 }] }

  it('is laid from the sides, or by the places that the body has for one', async () => {
    const top = (of) => placesOf(of).filter(([, y]) => y > 0.11)
    const context = { pictures: { [file]: pictures['dome.png'] } }
    const sides = done(slab(), 'displace', { file, size: 0.5, height: 0.02, detail: 0.02 }, context)
    // Four domes to a side of one metre, each as high as it says.
    expect(Math.max(...placesOf(sides).map(([, y]) => y))).toBeCloseTo(0.12, 3)
    for (const [x, , z] of top(sides)) expect(Math.hypot(Math.abs(x) - 0.25, Math.abs(z) - 0.25)).toBeLessThan(0.2)
    const plane = done(make('plane', { size: [1, 1] }), 'finer', { edge: 0.02 })
    const laid = done(plane, 'displace', { file, lay: 'places', height: 0.02, detail: 0 }, context)
    const high = placesOf(laid).toSorted((a, b) => b[1] - a[1])[0]
    expect(high[1]).toBeCloseTo(0.02, 3)
    expect(Math.hypot(high[0], high[2])).toBeLessThan(0.02)
  })

  it('has as many triangles where it is steep as where it is flat', () => {
    const faces = (height) => stroked(slab(), { brush: 'pattern', file: 'letter.png', path: [[-0.1, 0.1, 0], [0, 0.1, 0], [0.1, 0.1, 0]], radius: 0.15, size: 0.1, height }).faces.length // prettier-ignore
    expect(faces(0.03) / faces(0.001)).toBeLessThan(1.1)
  })

  it('is among the files of the scene, has its bodies made anew when it is another one, and is missed by its name', async () => {
    const scene = sceneOf([bump, { name: 'Print', shape: 'box', size: [1, 0.2, 1], modifiers: [{ kind: 'sculpt', strokes: [{ brush: 'stamp', file, at: [0, 0.1, 0], radius: 0.2 }] }] }])
    expect([...filesOf(scene)].map((one) => one.path ?? one)).toContain(file)
    const builder = await built(scene)
    expect(builder.of(scene.objects[0], scene).error).toContain('cannot be read here')
    let own = pictures['dome.png']
    builder.pictures = { told: () => own, bring: async () => own }
    const again = async () => (await builder.ready(scene), scene.objects.map((one) => builder.of(one, scene)))
    builder.forget?.([file])
    const [first, print] = await again()
    expect([first.error, print.error]).toEqual([undefined, undefined])
    own = pictures['ring.png']
    const [next, reprint] = await again()
    expect(next.mesh).not.toBe(first.mesh)
    expect(reprint.mesh).not.toBe(print.mesh)
    // One that is gone takes only that with it which was made of it, and that is there again with the next one.
    const plainly = sceneOf([{ ...bump, modifiers: undefined }])
    own = { wrong: `${file} is not there` }
    const [bare, unprinted] = await again()
    expect([bare.error, unprinted.error]).toEqual([undefined, undefined])
    expect(bare.box).toEqual((await built(plainly)).of(plainly.objects[0], plainly).box)
    expect(unprinted.mesh.index.length).toBeGreaterThan(0)
    expect(check(scene, builder).filter(({ kind }) => kind === 'broken').map(({ say }) => say)).toEqual([expect.stringMatching(/^Bump: textures\/dome\.png is not there, so 1 change with it is left out/), expect.stringMatching(/^Print: textures\/dome\.png is not there, so 1 stroke with it is left out/)])
    own = pictures['ring.png']
    expect((await again())[1].mesh).toBe(reprint.mesh)
  })

  it('that is gone gives its place to another one, wherever the body took it', () => {
    const scene = sceneOf([{ ...bump, modifiers: [...bump.modifiers, { kind: 'sculpt', strokes: [{ brush: 'stamp', file, at: [0, 0.1, 0], radius: 0.2 }, { brush: 'stamp', file: 'textures/ring.png', at: [0, 0.1, 0], radius: 0.2 }] }], forms: { Worn: { modifiers: [{ kind: 'displace', file, height: 0.01 }] } } }])
    const [{ modifiers, forms }] = repictured(scene, 'Bump', file, 'textures/new.png').objects
    expect([modifiers[0].file, ...modifiers[1].strokes.map((one) => one.file), forms.Worn.modifiers[0].file]).toEqual(['textures/new.png', 'textures/new.png', 'textures/ring.png', 'textures/new.png'])
  })
})

// ---- through the tool, and in the view

afterEach(() => vi.unstubAllGlobals())
const BALL = { name: 'Ball', shape: 'sphere', radius: 0.5, position: [0, 0.5, 0], modifiers: [{ kind: 'remesh', edge: 0.03 }] }

describe('the tool sculpt', () => {
  const open = (objects = [BALL], more = {}) => {
    const lab = project({ 'models/thing/scene.json': JSON.stringify({ forge_model: 1, objects }), 'textures/letter.png': pngOf(128, 128, letter), 'textures/notes.txt': 'x', ...more })
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: async () => null, shown: vi.fn() })
    return { ...lab, sculpt: (input) => tools.sculpt({ model: 'thing', object: 'Ball', look: false, ...input }, { ...lab.bridge, by: 'Claude Code' }), strokes: () => lab.scene('thing').objects[0].modifiers.at(-1).strokes }
  }

  it('stamps a picture of the project, and tells what came of it', async () => {
    const { sculpt, strokes } = open()
    expect(await sculpt({ strokes: [{ brush: 'stamp', file: 'textures/letter.png', at: [0, 0.5, 0.5], radius: 0.2, height: 0.02, turn: 15 }] })).toMatch(/^1\. stamp: one print of textures\/letter\.png at \[0, 0\.5, 0\.5\]\. It goes furthest at \[[^\]]+\], by 0\.02 m/m)
    expect(strokes()).toEqual([expect.objectContaining({ brush: 'stamp', file: 'textures/letter.png', turn: 15 })])
    expect(await sculpt({ strokes: [{ brush: 'stamp', file: 'textures/letter.png', path: [[-0.3, 0.8, 0.27], [0.3, 0.8, 0.27]], radius: 0.05 }] })).toMatch(/2\. stamp: \d+ prints of textures\/letter\.png along 2 places/)
  })

  // A stamp that the project has on its shelf, and a tip there that is no picture.
  const SHELF = { 'models/shelf/tips/old-scar.json': { name: 'Old scar', tip: { file: 'textures/letter.png' } }, 'models/shelf/tips/splat.json': { name: 'Splat', tip: { form: 'splatter' } }, 'models/shelf/stencils/weave.json': { name: 'Weave', stencil: { kind: 'picture', file: 'textures/letter.png' } } }
  const shelf = Object.fromEntries(Object.entries(SHELF).map(([path, one]) => [path, JSON.stringify({ forge_shelf: 1, ...one })]))

  it('takes one off the shelf by its name, however that is written, and says which there are', async () => {
    const { sculpt, strokes } = open([BALL], shelf)
    const at = { at: [0, 0.5, 0.5], radius: 0.2 }
    expect(await sculpt({ strokes: [{ brush: 'stamp', file: ' old SCAR', ...at }] })).toContain('stamp: one print of textures/letter.png')
    await sculpt({ strokes: [{ brush: 'pattern', file: 'Weave', size: 0.1, ...at }] })
    // What is written down is the picture itself: it stays what it is when the shelf is another one.
    expect(strokes().map(({ brush, file }) => [brush, file])).toEqual([['stamp', 'textures/letter.png'], ['pattern', 'textures/letter.png']])
    await expect(sculpt({ strokes: [{ brush: 'stamp', file: 'Splat', ...at }] })).rejects.toThrow(/or one of these from the shelf: Old scar, Weave, and Splat is none/)
  })

  it('says of fine lines on a coarse mesh that they do not show, and with the detail that it names it does not', async () => {
    const lines = pngOf(512, 64, (u, v) => (v > 0.1 && v < 0.9 && u > 0.05 && u < 0.95 ? 0.5 + 0.5 * Math.cos(u * 2 * Math.PI * 100) : 0))
    const { sculpt } = open([{ name: 'Blade', shape: 'box', size: [0.05, 0.4, 0.006], modifiers: [{ kind: 'remesh', edge: 0.002 }] }], { 'textures/lines.png': lines })
    const one = { brush: 'stamp', file: 'textures/lines.png', at: [0, 0, 0.003], radius: 0.15, turn: 90, height: -0.0005 }
    const first = await sculpt({ object: 'Blade', strokes: [one] })
    const [, shows, detail] = first.match(/Blade shows only about (\d+) % of what goes up and down in textures\/lines\.png: its edges there are [\d.]+ m long, which is too coarse for it\. Detail ([\d.]+) with the stroke shows all of it, for about \d+ thousand faces\./)
    expect(Number(shows)).toBeLessThan(85)
    expect(await sculpt({ object: 'Blade', change: [{ at: 1, set: { detail: Number(detail) } }] })).not.toContain('shows only')
  })

  it('says what is wrong with a picture before anything is done', async () => {
    const { sculpt, text } = open()
    const was = text('models/thing/scene.json')
    const stamp = (file) => sculpt({ strokes: [{ brush: 'stamp', ...(file ? { file } : {}), at: [0, 0.5, 0.5], radius: 0.2 }] })
    await expect(stamp('textures/gone.png')).rejects.toThrow('textures/gone.png')
    await expect(stamp('Fancy scar')).rejects.toThrow('file takes a picture of the project by its path')
    await expect(stamp()).rejects.toThrow('file: which picture of the project')
    expect(text('models/thing/scene.json')).toBe(was)
  })

  it('has a place on a thin wall mean the outside, and says of a print that goes through it', async () => {
    const { sculpt, strokes } = open([{ name: 'Ball', shape: 'lathe', profile: [[0.02, 0.1], [0.1, 0.06], [0.1, -0.05]], wall: 0.004, modifiers: [{ kind: 'remesh', edge: 0.004 }] }])
    const stamp = (z, height) => ({ brush: 'stamp', file: 'textures/letter.png', at: [0, 0, z], radius: 0.02, height })
    const outside = await sculpt({ strokes: [stamp(0.0955, 0.002)] })
    expect(outside).toMatch(/has its place within a wall of 0\.00\d+ m or right behind it: it goes on the outside, at \[0, 0, 0.1/)
    expect(strokes()[0].at[2]).toBeCloseTo(0.1, 3)
    expect(await sculpt({ strokes: [stamp(0.09, 0.002)] })).toContain('is on the inside of Ball, which is hollow there: on the outside it would be at')
    const through = await sculpt({ strokes: [stamp(0.1, -0.005)] })
    expect(through).toContain('goes deeper than the wall, which is 0.0')
    expect(await sculpt({ strokes: [stamp(-0.1, -0.001)] })).not.toMatch(/deeper|inside/)
  })

  it('says of a picture without anything in it, and of a height of 0, that they do nothing', async () => {
    const { sculpt } = open([BALL], { 'textures/grey.png': pngOf(64, 64, () => 0.5), 'textures/white.png': pngOf(64, 64, () => 1) })
    const at = { at: [0, 0.5, 0.5], radius: 0.2 }
    for (const file of ['textures/grey.png', 'textures/white.png']) for (const brush of ['stamp', 'pattern']) await expect(sculpt({ strokes: [{ brush, file, ...at }] })).rejects.toThrow(`${file} is of one grey all over`)
    await expect(sculpt({ strokes: [{ brush: 'stamp', file: 'textures/letter.png', height: 0, ...at }] })).rejects.toThrow('height 0 does nothing')
    // White on a ground of black is a plate.
    expect(await sculpt({ strokes: [{ brush: 'stamp', file: 'textures/white.png', ground: 0, ...at }] })).toContain('one print of textures/white.png')
  })

  it('changes, drops and takes back strokes whose picture is gone, and goes on beside them', async () => {
    const { sculpt, strokes, put, bridge, emit } = open([BALL], { 'textures/next.png': pngOf(128, 128, letter) })
    const stamp = (x) => ({ brush: 'stamp', file: 'textures/letter.png', at: [x, 0.5, 0.45], radius: 0.1 })
    await sculpt({ strokes: [stamp(-0.2), stamp(0.2), { brush: 'draw', at: [0, 1, 0], radius: 0.2 }] })
    await bridge.files.remove({ folder: '.', path: 'textures/letter.png' })
    await emit('files.changed', { folder: '.', paths: ['textures/letter.png'] })
    const said = await sculpt({ change: [{ at: 1, set: { file: 'textures/next.png' } }] })
    expect(said).toMatch(/textures\/letter\.png is not there, so stroke 2 is left out: change with set \{ file \} gives it another picture/)
    expect(said).toContain('1. stamp: one print of textures/next.png')
    expect(await sculpt({ strokes: [{ brush: 'draw', at: [0, 0, 0], radius: 0.2 }] })).toContain('4. draw')
    await sculpt({ drop: [2] })
    await sculpt({ back: 1 })
    expect(strokes().map(({ brush, file }) => [brush, file])).toEqual([['stamp', 'textures/next.png'], ['draw', undefined]])
    put('textures/letter.png', pngOf(128, 128, letter))
  })

  it('keeps what is fine with all strokes of a call that shape a form, and leaves the mesh as it is', async () => {
    const { sculpt, strokes } = open()
    const said = await sculpt({ keep: 0.15, detail: 0.01, strokes: [{ brush: 'grab', at: [0, 0.5, 0.5], radius: 0.3, by: [0, 0, 0.1] }, { brush: 'pattern', at: [0, 0.9, 0.3], radius: 0.1, size: 0.05, detail: 0.02 }] }) // prettier-ignore
    expect(said).toContain('1. grab')
    expect(strokes().map(({ keep, detail }) => [keep, detail])).toEqual([[0.15, undefined], [undefined, 0.02]]) // prettier-ignore
  })

  it('has a print stand upright as the scene is seen, whatever way the body itself lies', async () => {
    const { sculpt, strokes } = open([{ ...BALL, rotation: [0, 0, 90] }])
    await sculpt({ strokes: [{ brush: 'stamp', file: 'textures/letter.png', at: [0, 0.5, 0.5], radius: 0.2 }] })
    expect(Math.abs(strokes()[0].turn)).toBeCloseTo(90, 0)
  })
})

describe('in the view', () => {
  const view = async () => {
    const it_ = await opened([{ ...BALL, position: [0, 0, 0] }], { way: 'sculpt' })
    it_.put('textures/letter.png', pngOf(128, 128, letter))
    return it_
  }
  const middle = [400, 300]

  it('a press puts a print down, a drag turns and sizes it, and the file gives the body that the hand had', async () => {
    const { ways, studio, drag, rest, kept, key } = await view()
    ways.change({ brush: 'stamp' })
    drag([middle])
    expect(ways.told).toBe('Choose a picture to stamp first')
    ways.change({ file: 'textures/letter.png' })
    // It is read as soon as it is chosen, and not when somebody presses.
    await vi.waitFor(() => expect(studio.heights.known.has('textures/letter.png')).toBe(true))
    await rest()
    drag([middle])
    await rest()
    const one = (await kept()).modifiers.at(-1).strokes
    expect(one).toEqual([expect.objectContaining({ brush: 'stamp', file: 'textures/letter.png' })])
    expect(one[0].turn).toBeUndefined()
    drag([middle, [450, 300], [540, 300]])
    await rest()
    const [, two] = (await kept()).modifiers.at(-1).strokes
    expect(two.turn).toBeCloseTo(-90, -1)
    expect(two.radius).toBeGreaterThan(one[0].radius)
    ways.held.ready(true)
    const held = [...ways.held.state.points]
    const { points } = done(ball(0.03), 'sculpt', { strokes: (await kept()).modifiers.at(-1).strokes }, { pictures: { 'textures/letter.png': studio.heights.of('textures/letter.png') } })
    expect(held.length).toBe(points.length)
    expect(Math.max(...held.map((n, i) => Math.abs(n - points[i])))).toBe(0)
    key('z', { ctrlKey: true })
  })

  it('of a picture that is finer than the mesh gets, the hand hears how much shows, and which Detail shows all of it', async () => {
    const { ways, drag, rest, put } = await view()
    put('textures/lines.png', pngOf(256, 256, (u, v) => (dome(u, v) > 0 ? 0.5 + 0.5 * Math.cos(u * 2 * Math.PI * 40) : 0)))
    ways.change({ brush: 'stamp', file: 'textures/lines.png' })
    await vi.waitFor(() => expect(ways.hand.picture).toBeTruthy())
    await rest()
    drag([middle])
    await rest()
    expect(ways.told).toMatch(/^Only about \d+ % of what goes up and down in the picture shows, as the mesh is too coarse for it\. A Detail of [\d.]+ m, in More about the brush, shows all of it$/)
  })

  it('a radius that somebody typed is that of the print, however near they look, and the field follows the eye', async () => {
    const { ways, stage, studio, drag, rest, kept, key } = await view()
    const el = document.createElement('div')
    document.body.append(el)
    const tray = new Tray(studio, el)
    const field = () => (tray.draw(), Number(el.querySelector('fd-number').value))
    const last = async () => (await kept()).modifiers.at(-1).strokes.at(-1)
    tray.draw()
    el.querySelector('fd-number').dispatchEvent(new CustomEvent('change', { detail: { value: 0.12 } }))
    for (const far of [stage.goal.far, stage.goal.far / 2, stage.goal.far * 1.5]) {
      stage.go({ far }, { fast: true })
      await rest()
      drag([middle])
      await rest()
      expect([(await last()).radius, field()]).toEqual([0.12, 0.12])
    }
    key(']')
    expect(field()).toBeGreaterThan(0.12)
    // One that goes by the view is as large there as before, and says how long that is now.
    ways.change({ size: 60 })
    const [draws, was] = [vi.spyOn(studio, 'draw'), field()]
    stage.go({ far: stage.goal.far / 2 }, { fast: true })
    await rest()
    await vi.waitFor(() => expect(draws).toHaveBeenCalledWith('panes'))
    expect(field() / was).toBeCloseTo(0.5, 1)
  })

  it('works on the forms while the level says so, and shows them alone', async () => {
    const { ways, drag, rest, kept, key } = await view()
    key('PageUp', { code: 'PageUp' })
    expect(ways.set.sculpt.level).toBe(3)
    ways.change({ level: 0, brush: 'draw' })
    const { keep } = ways.hand
    expect(keep).toBeGreaterThan(0.06)
    key('w')
    expect(ways.held.live.plain).not.toBe(null)
    drag([middle, [430, 310], [460, 320]])
    await rest()
    expect((await kept()).modifiers.at(-1).strokes).toEqual([expect.objectContaining({ brush: 'draw', keep })])
    key('w')
    expect(ways.held.live.plain).toBe(null)
    ways.change({ level: 4 })
    drag([middle, [430, 310]])
    await rest()
    expect((await kept()).modifiers.at(-1).strokes.at(-1).keep).toBeUndefined()
  })
})
