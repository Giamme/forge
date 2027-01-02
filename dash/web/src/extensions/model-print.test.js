// How a print of a stamp looks and how it comes about: that its walls are as straight as they are drawn, that the light on a round
// edge stays even beside a brush, that a hand need not wait for its prints and leaves the body of the file all the same, and that the
// picture shows beforehand where the print will lie.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { finish as drawn } from '../../../extensions/model/geo/body.js'
import { change, remove, rename } from '../../../extensions/model/doc/edit.js'
import { filled, readStrictly } from '../../../extensions/model/doc/fields.js'
import { begin, bodyOf, close, dab, finish, goOn, start, stroke } from '../../../extensions/model/geo/brush.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { unrolled } from '../../../extensions/model/geo/unroll.js'
import { RAD, cross, dot, tangent, unit } from '../../../extensions/model/geo/vec.js'
import { ACROSS, FACE, calmed, drapedOver, dyed } from '../../../extensions/model/view/draped.js'
import { Shown } from '../../../extensions/model/geo/shown.js'
import { Touch } from '../../../extensions/model/view/touch.js'
import { Tray } from '../../../extensions/model/view/tray.js'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { opened } from './model-hand-kit.js'
import { healthOf } from './model-health.js'
import { letter, picture, pngOf } from './model-picture-kit.js'

afterEach(() => vi.restoreAllMocks())

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const done = (of, kind, said = {}, context = {}) => step(of, { kind, ...filled(CHANGES[kind].fields, readStrictly(CHANGES[kind].fields, said)) }, context)
const ball = (edge = 0.03) => done(make('sphere', { radius: 0.5 }), 'remesh', { edge })
const bytes = (of) => JSON.stringify([of.points, of.faces, of.uvs, of.crease])
const evenly = (list) => Math.sqrt(list.reduce((sum, n) => sum + n * n, 0) / list.length)

function sound(of) {
  const { faults, rims } = healthOf(of)
  expect(faults).toEqual([])
  expect(rims).toBe(0)
}

// A square block, turned so that none of its walls goes with the mesh, and the head of a bolt.
const ASKEW = 17 * RAD
const askew = (x, y) => [x * Math.cos(ASKEW) + y * Math.sin(ASKEW), y * Math.cos(ASKEW) - x * Math.sin(ASKEW)]
const block = (u, v) => (0.28 - Math.max(...askew(u - 0.5, v - 0.5).map(Math.abs))) / 0.008 + 0.5
const bolt = (u, v) => {
  const [x, y] = [u * 2 - 1, v * 2 - 1]
  const turn = ((Math.atan2(y, x) % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)
  return Math.max(0.35 * Math.min(1, Math.max(0, (0.9 - Math.hypot(x, y)) / 0.04)), Math.min(1, Math.max(0, (0.62 / Math.cos(turn - Math.PI / 6) - Math.hypot(x, y)) / 0.05)))
}
const pictures = { 'block.png': await picture(block, { size: 512 }), 'bolt.png': await picture(bolt, { size: 512 }), 'letter.png': await picture(letter) }

function stroked(of, said) {
  const state = begin(of)
  stroke(state, said, { pictures })
  return bodyOf(state)
}

describe('a steep print', () => {
  // aside is how far the faces of the four walls look to the side, in degrees, by how large they are.
  const aside = ({ points, faces }, high) => {
    const place = (i) => points.slice(i * 3, i * 3 + 3)
    let [sum, all] = [0, 0]
    for (const face of faces) {
      for (let i = 1; i < face.length - 1; i++) {
        const [a, b, c] = [face[0], face[i], face[i + 1]].map(place)
        const y = (a[1] + b[1] + c[1]) / 3 - 0.1
        const [p, q] = askew((a[0] + b[0] + c[0]) / 3, -(a[2] + b[2] + c[2]) / 3).map(Math.abs)
        // On a wall, and not at a corner of the block.
        if (y < high * 0.15 || y > high * 0.85 || Math.max(p, q) > 0.129 || Math.min(p, q) > 0.09) continue
        const way = cross(b.map((n, k) => n - a[k]), c.map((n, k) => n - a[k]))
        const size = Math.hypot(...way)
        const [e, f] = askew(way[0], -way[2])
        const off = Math.asin(Math.min(1, Math.abs(p > q ? f : e) / size)) / RAD
        sum += off * off * size
        all += size
      }
    }
    return Math.sqrt(sum / all)
  }

  it.each([[0.04, 2], [0.1, 2]])('of %s m has walls as straight as they are drawn', (height, most) => {
    const out = stroked(make('box', { size: [1, 0.2, 1] }), { brush: 'stamp', file: 'block.png', at: [0, 0.1, 0], radius: 0.2, height })
    sound(out)
    expect(aside(out, height)).toBeLessThan(most)
  })

  it('has no more faces on two sides of a mirror than two prints have', () => {
    const said = { brush: 'stamp', file: 'letter.png', at: [0.32, 0.3, 0.24], radius: 0.12 }
    const of = ball(0.04)
    const [one, both] = [{}, { mirror: ['x'] }].map((more) => stroked(of, { ...said, ...more }).faces.length - of.faces.length)
    expect(both / one).toBeLessThan(2.5)
  })
})

describe('the light on a round edge', () => {
  // uneven is how far it looks elsewhere than in the mean along the edge, in degrees, on the round itself.
  const uneven = (of) => {
    const { positions, normals, index } = drawn(of)
    const tree = new Tree(Float64Array.from(positions), Uint32Array.from(index))
    return evenly([20, 32, 44].flatMap((a) => {
      const seen = Array.from({ length: 160 }, (_, n) => {
        tree.nearest(-0.38 + (0.76 * (n + 0.5)) / 160, 0.22 + 0.08 * Math.sin(a * RAD), 0.42 + 0.08 * Math.cos(a * RAD), 1)
        const look = [0, 0, 0]
        for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) look[k] += normals[index[tree.found * 3 + j] * 3 + k] * tree.parts[j]
        return unit(look)
      })
      const mean = unit([0, 1, 2].map((k) => seen.reduce((sum, look) => sum + look[k], 0)))
      return seen.map((look) => Math.acos(Math.min(1, dot(look, mean))) / RAD)
    }))
  }

  it.each([
    ['a stamp', { brush: 'stamp', file: 'bolt.png', at: [0.1, 0.3, 0.3], radius: 0.09, height: 0.03 }],
    ['a stroke of draw with detail', { brush: 'draw', path: [[-0.2, 0.3, 0.33], [0.1, 0.3, 0.33]], radius: 0.08, detail: 0.005 }],
  ])('stays even beside %s', (_, said) => {
    const out = stroked(make('box', { size: [1, 0.6, 1], bevel: 0.08 }), said)
    sound(out)
    expect(uneven(out)).toBeLessThan(0.6)
  })
})

describe('a hand that does not wait for its prints', () => {
  const LINE = [[0.1, 0.3, 0.39], [0.2, 0.3, 0.35], [0.3, 0.3, 0.27], [0.4, 0.1, 0.28]]
  // A clock by calls: now and then the time is over.
  const clock = (each) => {
    let n = 0
    return () => ++n % each === 0
  }

  it.each(Object.entries({ 'side by side': {}, 'strewn about': { scatter: 0.6, vary: 0.7, seed: 3 }, 'on both sides': { mirror: ['x'], scatter: 0.4 } }))('leaves the body of the file, to the last bit: %s', (_, more) => {
    const of = ball(0.05)
    const state = begin(of)
    const live = start(state, { brush: 'stamp', file: 'letter.png', radius: 0.09, ...more }, { pictures, later: true })
    const isOver = clock(3)
    let bits = 0
    for (const place of LINE) {
      dab(live, place)
      goOn(live, isOver)
      bits++
    }
    expect(live.waiting.length).toBeGreaterThan(1)
    for (; live.waiting.length; bits++) close(live, isOver)
    expect(bits).toBeGreaterThan(20)
    const { stroke: told } = finish(live)
    sound(bodyOf(state))
    expect(bytes(stroked(of, JSON.parse(JSON.stringify(told))))).toBe(bytes(bodyOf(state)))
  })

  it('sees each one once all of it is there', () => {
    const state = begin(ball(0.05))
    const shown = new Shown(state)
    const live = start(state, { brush: 'stamp', file: 'letter.png', radius: 0.09 }, { pictures, later: true })
    const isOver = clock(4)
    for (const place of LINE) shown.follow(dab(live, place))
    let [seen, left] = [0, live.waiting.length]
    while (live.waiting.length) {
      const told = close(live, isOver)
      if (live.waiting.length === left) expect(told).toEqual({ points: [], faces: null })
      else seen++
      left = live.waiting.length
      shown.follow(told)
    }
    expect(seen).toBeGreaterThan(2)
    const anew = new Shown(state)
    for (let i = 0; i < state.count * 3; i++) if (!state.gone[Math.floor(i / 3)]) expect(shown.positions[i]).toBe(anew.positions[i])
  })
})

describe('the picture before it is pressed in', () => {
  // off is how far each place of the picture lies from where the print itself will have it, as a part of its radius.
  const off = (of, place, radius) => {
    const state = begin(of)
    const touch = new Touch(state)
    const near = (...all) => touch.near(...all)
    const { at, corners, looks } = near(place, 1)
    const list = Array.from({ length: state.count }, (_, i) => i).filter((i) => Math.hypot(...at.map((n, k) => state.points[i * 3 + k] - n)) < radius * 1.8)
    const laid = unrolled(state, { place: at, corners, list, size: radius * 0.2, up: [0, 1, 0] })
    const look = calmed(near, at, looks, radius)
    const up = tangent([0, 1, 0], look)
    const cloth = drapedOver(near, { at, looks: look, right: cross(up, look), up, half: [radius, radius] })
    const slots = new Map(list.map((i, l) => [i, l]))
    const out = []
    for (let n = 0; n < ACROSS * ACROSS; n++) {
      const hit = near(cloth.at.subarray(n * 3, n * 3 + 3), radius)
      const spot = [0, 1].map((k) => hit.corners.reduce((sum, i, c) => sum + laid.spots[slots.get(i) * 2 + k] * hit.parts[c], 0) / radius)
      out.push(Math.hypot(spot[0] - ((n % ACROSS) / (ACROSS - 1)) * 2 + 1, spot[1] - (Math.floor(n / ACROSS) / (ACROSS - 1)) * 2 + 1))
    }
    return out
  }
  const onBall = (x, y) => [x, y, Math.sqrt(0.25 - x * x - y * y)]
  const fine = ball(0.015)

  it.each([
    ['a ball', () => fine, onBall(0.1, 0.2), 0.2],
    ['the round edge of a box', () => done(make('box', { size: [1, 1, 1], bevel: 0.08 }), 'remesh', { edge: 0.02 }), [0.48, 0.1, 0.48], 0.2],
    ['a body with pores', () => done(fine, 'displace', { pattern: 'rough', size: 0.05, height: 0.01, detail: 0 }), onBall(0.1, 0.2), 0.2],
    ['the wall of a bolt that is there', () => stroked(fine, { brush: 'stamp', file: 'bolt.png', at: onBall(0, 0.1), radius: 0.1 }), onBall(0.062, 0.1), 0.1],
  ])('lies where the print will, on %s', (_, of, place, radius) => {
    expect(evenly(off(of(), place, radius))).toBeLessThan(0.04)
  })

  it('is put into the view by the places of the cloth', () => {
    const face = new Uint8ClampedArray(FACE * FACE * 4)
    for (let i = 0; i < FACE * FACE; i++) face.set([255, 255, 255, i < (FACE * FACE) / 2 ? 200 : 0], i * 4) // light in its upper half
    const spots = Array.from({ length: ACROSS * ACROSS }, (_, n) => [10 + (n % ACROSS) * 2, 50 - Math.floor(n / ACROSS) * 2])
    const { x, y, width, height, data } = dyed([{ spots, face }], { width: 100, height: 100 })
    expect([x, y, width, height]).toEqual([10, 18, 32, 32])
    const at = (px, py) => data[((py - y) * width + px - x) * 4 + 3]
    expect([at(26, 22), at(26, 30), at(26, 38), at(26, 46)]).toEqual([200, 200, 0, 0])
    expect(dyed([{ spots: spots.map(() => null), face }], { width: 100, height: 100 })).toBe(null)
  })
})

describe('in the view', () => {
  const BALL = { name: 'Ball', shape: 'sphere', radius: 0.5, modifiers: [{ kind: 'remesh', edge: 0.03 }] }
  const WAY = [[300, 290], [340, 300], [390, 300], [440, 310], [500, 300]]
  const view = async () => {
    const it_ = await opened([BALL], { way: 'sculpt' })
    it_.put('textures/letter.png', pngOf(128, 128, letter))
    it_.ways.change({ brush: 'stamp', file: 'textures/letter.png', along: true, size: 40 })
    await vi.waitFor(() => expect(it_.ways.hand.picture).toBeTruthy())
    await it_.rest()
    // Each look at the clock takes 6 ms: so there is time for hardly more than a bit of one print from picture to picture.
    let now = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 6))
    return { ...it_, skip: (ms) => (now += ms), strokes: async () => (await it_.kept()).modifiers.at(-1).strokes }
  }

  it('prints wait while the brush goes on, show where they will lie, and are in the model once all are pressed in', async () => {
    const { ways, drag, rest, strokes, studio } = await view()
    drag(WAY)
    const { late } = ways.hand
    const waits = late.waiting.length
    expect(waits).toBeGreaterThan(1)
    expect(ways.busy && studio.doc.hand).toBe(true)
    const [cloth] = late.waiting.map((print) => ways.hand.waits(print))
    for (let n = 0; n < ACROSS * ACROSS; n += 40) expect(Math.hypot(...cloth.at.subarray(n * 3, n * 3 + 3))).toBeCloseTo(0.5, 1)
    await rest()
    expect(ways.busy || studio.doc.hand).toBe(false)
    expect(await strokes()).toHaveLength(1)
    const { points } = done(ball(0.03), 'sculpt', { strokes: await strokes() }, { pictures: { 'textures/letter.png': studio.heights.of('textures/letter.png') } })
    ways.held.ready(true)
    expect([...ways.held.state.points]).toEqual(points)
  })

  it('do not wait for the pictures where each of those takes long, and say how far they are', async () => {
    const { ways, drag, rest, stage, strokes, skip } = await view()
    const { hand } = ways
    const wake = stage.wake.bind(stage)
    const [said, later] = [vi.spyOn(ways, 'says'), vi.spyOn(hand, 'later')]
    // shares is how often it goes on with its prints until all are there, where a picture of the view takes so many ms each time.
    const shares = async (picture, places) => {
      vi.spyOn(stage, 'wake').mockImplementation(() => (skip(picture), wake()))
      for (const spy of [said, later]) spy.mockClear()
      drag(places)
      await rest()
      return later.mock.calls.length
    }
    const quick = await shares(1, WAY)
    expect(quick).toBeGreaterThan(9)
    expect(await shares(200, WAY.map(([x, y]) => [x, y + 90]))).toBeLessThan(quick / 3)
    const words = said.mock.calls.map(([text]) => text)
    expect(words.length).toBeGreaterThan(0)
    for (const text of words) expect(text).toMatch(/^\d+ of \d+ prints are pressed in\. Escape takes them back$/)
    expect(new Set(words).size).toBe(words.length)
    expect(ways.told).toBe(null)
    // Nor does it stay there while the brush is still down, once all that was asked for so far is pressed in.
    Object.assign(hand, { since: { from: 0, said: words[0] } })
    ways.says(words[0])
    hand.goesOn({ waits: false })
    expect([ways.told, hand.since]).toEqual([null, null])
    expect(await strokes()).toHaveLength(2)
  })

  it('one that is mirrored shows on the other side too before it is pressed in, left for right as it comes out there', async () => {
    const { ways } = await view()
    const { hand } = ways
    ways.change({ along: false, mirror: ['x'], turned: 20 })
    ways.point({ x: 470, y: 260 })
    const how = [hand.at, 0.1, 20]
    const own = hand.cloth(...how)
    const [other, ...more] = hand.mirroredCloths(...how)
    expect(more).toEqual([])
    expect(hand.mirroredCloths(...how)[0]).toBe(other) // it is laid once, and not anew for each picture of the view
    const off = own.at.map((n, i) => Math.abs((i % 3 ? n : -n) - other.at[i]))
    expect(hand.at.at[0]).toBeGreaterThan(0.1)
    expect(Math.max(...off)).toBeLessThan(0.004)
    const over = document.createElement('div')
    render(html`<svg>${hand.over()}</svg>`, over)
    expect(over.querySelectorAll('.ring.far')).toHaveLength(1)
    ways.change({ mirror: [] })
    render(html`<svg>${hand.over()}</svg>`, over)
    expect(over.querySelectorAll('.ring.far')).toHaveLength(0)
  })

  it('where another body lies in front it shows faintly, and the strip says which that is', async () => {
    const boss = { name: 'Boss', shape: 'cylinder', radius: 0.12, height: 0.1, position: [0.25, 0, 0.6], rotation: [90, 0, 0], material: 'Brass' }
    const over = async (look) => {
      const it_ = await opened([BALL, boss], { way: 'sculpt', materials: { Brass: look } })
      const { ways, stage } = it_
      it_.put('textures/letter.png', pngOf(128, 128, letter))
      ways.change({ brush: 'stamp', file: 'textures/letter.png', along: false, size: 120 })
      await vi.waitFor(() => expect(ways.hand.picture).toBeTruthy())
      stage.go({ turn: 0, lift: 0 }, { fast: true })
      await it_.rest()
      ways.held.ready(true)
      return [[0.25, 0, 0.65], [0.1, 0.1, 0.48], [-0.3, 0.1, 0.4]].map((place) => {
        const [x, y] = stage.spot(place)
        ways.point({ x, y })
        const { hand } = ways
        const { at } = hand
        expect(at.at[2]).toBeGreaterThan(0.3) // it is on the ball, whatever lies in front of that
        const hidden = hand.behind(at.copy, hand.cloth(at, hand.radius(at), 0)).filter(Boolean).length / (ACROSS * ACROSS)
        const strip = document.createElement('div')
        render(new Tray(ways.studio, document.body.appendChild(document.createElement('div'))).wrong(), strip)
        return [ways.front, hidden, strip.textContent.trim()]
      })
    }
    const [behind, half, beside] = await over({ color: '#c0a050' })
    expect(behind).toEqual(['Boss', expect.any(Number), 'Boss lies in front here. The brush goes through it, to Ball.'])
    expect(behind[1]).toBeGreaterThan(0.4)
    expect(half[0]).toBe(null)
    expect(half[1]).toBeGreaterThan(0.1)
    expect(half[1]).toBeLessThan(behind[1])
    expect(beside).toEqual([null, 0, expect.not.stringContaining('in front')])
    expect((await over({ color: '#c0a050', opacity: 0.4 })).map(([front, hidden]) => [front, hidden])).toEqual([[null, 0], [null, 0], [null, 0]])
  })

  it('what comes next has them pressed in first, and Escape takes all of them back', async () => {
    const { ways, drag, rest, strokes, key, own, studio } = await view()
    drag(WAY)
    expect(ways.busy).toBe(true)
    drag([[400, 200], [440, 200]])
    await rest()
    expect(await strokes()).toHaveLength(2)
    drag(WAY.map(([x, y]) => [x, y + 90]))
    expect(ways.busy).toBe(true)
    key('Escape')
    expect(ways.busy).toBe(false)
    await rest()
    expect(own().modifiers.at(-1).strokes).toHaveLength(2)
    // A step back that is asked for meanwhile is that of the stroke that is just ending.
    drag(WAY.map(([x, y]) => [x, y + 90]))
    const back = studio.back()
    await rest()
    await back
    expect(own().modifiers.at(-1).strokes).toHaveLength(2)
  })

  it('a change of the body that comes meanwhile stands on all of them', async () => {
    const { ways, drag, rest, own, studio, toasts } = await view()
    const begun = () => {
      drag(WAY)
      expect(ways.busy).toBe(true)
    }
    // By a field of the pane, say.
    begun()
    studio.edit('Taper', (scene) => change(scene, 'Ball', { modifiers: [...own().modifiers, { kind: 'taper', to: 0.6 }] }))
    await rest()
    expect(own().modifiers.map(({ kind }) => kind)).toEqual(['remesh', 'sculpt', 'taper'])
    expect(own().modifiers[1].strokes).toHaveLength(1)
    // Whoever changes the scene otherwise has pressed something for that, somewhere else in the page.
    begun()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    studio.commit(rename(studio.doc.scene, 'Ball', 'Globe'), 'Rename', { pick: ['Globe'] })
    await rest()
    const [globe] = studio.scene.objects
    expect([globe.name, globe.modifiers.map(({ kind }) => kind)]).toEqual(['Globe', ['remesh', 'sculpt', 'taper', 'sculpt']])
    expect(toasts).toEqual([])
  })

  it('what was printed on a body that somebody took away meanwhile is told of in words', async () => {
    const { ways, drag, rest, studio, toasts } = await view()
    drag(WAY)
    expect(ways.busy).toBe(true)
    studio.commit(remove(studio.doc.scene, ['Ball']), 'Delete')
    await rest()
    expect(studio.scene.objects).toEqual([])
    expect(toasts).toEqual(['Ball is not there any more, and what the brush did last went with it'])
  })

  it('a click is a click, whatever the pointer did after a stroke was taken back', async () => {
    const { ways, drag, frame, rest, strokes, key } = await view()
    const keys = { pointerType: 'mouse', pressure: 0.5, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }
    for (const brush of ['draw', 'stamp']) {
      ways.change({ brush, along: false })
      await rest()
      drag(WAY.slice(0, 2), { up: false })
      key('Escape')
      for (const [x, y] of WAY.slice(2)) ways.move(null, keys, () => ({ x, y }))
      frame()
      ways.release(false)
      drag([[350, 250]])
      await rest()
      const last = (await strokes()).at(-1)
      expect([last.brush, last.path]).toEqual([brush, undefined])
      expect(last.turn ?? 0).toBe(0)
    }
    expect(await strokes()).toHaveLength(2)
  })

  it('the body stays to be seen where a print did nothing, and why is said', async () => {
    const { ways, drag, frame, rest, own, stage, studio } = await view()
    studio.edit('Mask', (scene) => change(scene, 'Ball', { modifiers: [...own().modifiers, { kind: 'mark', select: { near: [0, 0, 0.5], radius: 0.6 } }] }))
    await rest()
    ways.held.ready(true)
    ways.change({ along: false })
    drag([[400, 300]])
    frame()
    await rest()
    expect(ways.told).toBe('Nothing was done there: all of it lies under the mask')
    const [{ mesh }] = stage.world.nodes.get('Ball')
    const { index, attributes } = mesh.geometry
    expect(mesh.geometry.userData.live).toBeUndefined()
    expect(Math.max(...index.array)).toBeLessThan(attributes.position.count)
  })

  it('leaving the way does not lose them', async () => {
    const { ways, drag, rest, strokes } = await view()
    drag(WAY)
    expect(ways.busy).toBe(true)
    ways.go('objects')
    await rest()
    expect(await strokes()).toHaveLength(1)
  })

  it.each(['draw', 'stamp'])('the first stroke on a body shows while the brush is down: %s', async (brush) => {
    const { ways, drag, frame, stage } = await view()
    ways.change({ brush, along: false })
    drag(WAY.slice(0, 3), { up: brush === 'stamp' })
    frame()
    frame()
    const [{ mesh }] = stage.world.nodes.get('Ball')
    expect(ways.held.live).toBeTruthy()
    expect(mesh.geometry).toBe(ways.held.live.form)
    ways.release(false)
  })
})
