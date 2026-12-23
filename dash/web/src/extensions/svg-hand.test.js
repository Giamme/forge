// What a hand does on SVG Studio's canvas: the pen, the points of a shape, and moving things. The canvas has nothing to
// see on it here: a drag is what its tools ask of it, done by the test.
import { describe, expect, it, vi } from 'vitest'
import { move } from '../../../internal/extensions/builtin/svg/view/gestures.js'
import { Pen } from '../../../internal/extensions/builtin/svg/view/pen.js'
import { Points, without } from '../../../internal/extensions/builtin/svg/view/points.js'
import { read, runs, write } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const ZOOM = 4

// handOn is a hand on a drawing 100 units wide that shows four times as large.
async function handOn(body) {
  const { bridge } = fakeBridge({ 'art.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>` })
  const studio = studioOn({ ...bridge, ui: { ...bridge.ui, toast: vi.fn() } })
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
  let held = null
  const canvas = {
    studio,
    el: document.createElement('div'),
    stage: { at: { x: 0, y: 0, zoom: ZOOM }, set: vi.fn(), view: (x, y) => ({ x: x * ZOOM, y: y * ZOOM }), world: ({ clientX, clientY }) => ({ x: clientX / ZOOM, y: clientY / ZOOM }) },
    scene: { el: () => null },
    fit: vi.fn(),
    under: null, // the id of what is under the pointer
    item: () => studio.doc.drawing.byId(canvas.under)?.key ?? null,
    drag: (event, how) => (held = { ...how, from: canvas.stage.world(event) }),
  }
  canvas.pen = new Pen(canvas)
  canvas.points = new Points(canvas)
  studio.canvas = canvas
  await studio.open('art.svg')
  const event = ([x, y], keys = {}) => ({ clientX: x * ZOOM, clientY: y * ZOOM, button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, ...keys })
  const down = (at, keys) => (studio.tool === 'pen' ? canvas.pen.down(event(at, keys)) : studio.tool === 'points' ? canvas.points.down(event(at, keys)) : move(canvas, event(at, keys), { click: () => {} }))
  const hand = {
    studio,
    canvas,
    pick: (id) => studio.pick([studio.doc.drawing.byId(id).key]),
    click: (at, keys) => {
      held = null
      down(at, keys)
      held?.click?.()
    },
    drag: (from, to, { shift = false, alt = false, free = false } = {}) => {
      down(from, { shiftKey: shift, altKey: alt, ctrlKey: free })
      held.move({ start: held.from, to: { x: to[0], y: to[1] }, x: to[0] - from[0], y: to[1] - from[1], shift, alt, free })
      held.drop()
    },
    // The drawing's last element as it is written, and one by its id.
    last: () => studio.doc.drawing.source(studio.doc.drawing.root.kids.filter((kid) => kid.kind === 'element').at(-1)),
    of: (id) => studio.doc.drawing.source(studio.doc.drawing.byId(id)),
  }
  return hand
}
const d = (source) => source.match(/ d="([^"]*)"/)?.[1]

describe('the pen', () => {
  it('puts corners and curves, and closes on the first point', async () => {
    const hand = await handOn('')
    hand.studio.tool = 'pen'
    hand.click([10, 10])
    hand.drag([30, 10], [40, 20])
    hand.click([30, 40])
    hand.click([10, 10])
    expect(d(hand.last())).toBe('M10 10s10-10 20 0 0 30 0 30z')
    expect(hand.canvas.pen.works).toBe(false)
  })

  it('ends on its last point, and a second press in one place is no second point', async () => {
    const hand = await handOn('<rect id="a" x="50" y="50" width="4" height="4"/>')
    hand.studio.tool = 'pen'
    hand.click([10, 10])
    hand.click([10, 10])
    expect(hand.canvas.pen.points).toHaveLength(1)
    // There is no line of one place.
    hand.canvas.pen.end()
    expect(hand.last()).toBe(hand.of('a'))
    hand.click([10, 10])
    hand.click([30, 10])
    hand.click([30, 30])
    hand.click([30, 30])
    expect(d(hand.last())).toBe('M10 10h20v20')
    expect(hand.canvas.pen.works).toBe(false)
  })

  it('pulls the last point anew with a drag from it', async () => {
    const hand = await handOn('')
    hand.studio.tool = 'pen'
    hand.click([10, 10])
    hand.click([30, 10])
    hand.drag([30, 10], [30, 20])
    hand.click([50, 10])
    hand.canvas.pen.end()
    expect(d(hand.last())).toBe('M10 10s20-10 20 0 20 0 20 0')
  })
})

describe('the points tool', () => {
  it('puts a point on a circle and on a curve with one handle, which look as they did', async () => {
    const hand = await handOn('<circle id="sun" cx="50" cy="50" r="20"/><path id="hill" d="M10 90Q50 50 90 90z"/>')
    hand.studio.tool = 'points'
    hand.pick('sun')
    const at = Math.SQRT1_2 * 20
    hand.click([50 + at, 50 + at])
    expect(runs(read(d(hand.of('sun'))))[0].points).toHaveLength(5)
    expect(hand.canvas.points.on.size).toBe(1)
    hand.pick('hill')
    hand.click([50, 70])
    const [{ points }] = runs(read(d(hand.of('hill'))))
    expect(points.map((p) => [p.x, p.y])).toEqual([[10, 90], [50, 70], [90, 90]])
  })

  it('goes to another shape with a click, and picks points with a drag that begins on it', async () => {
    const hand = await handOn('<rect id="sky" width="100" height="100"/><path id="roof" d="M20 40L40 20L60 40"/>')
    hand.studio.tool = 'points'
    hand.pick('roof')
    hand.canvas.under = 'sky'
    hand.drag([15, 35], [45, 15])
    expect(hand.studio.called(hand.studio.picked)).toBe('roof')
    expect([...hand.canvas.points.on]).toEqual(['0.1'])
    hand.click([80, 80])
    expect(hand.studio.called(hand.studio.picked)).toBe('sky')
  })

  it('has a straight side line up as it is moved', async () => {
    const hand = await handOn('<path id="roof" d="M20 40h20v20h-20z"/><rect id="wall" x="60" y="70" width="10" height="10"/>')
    hand.studio.tool = 'points'
    hand.pick('roof')
    hand.drag([30, 60], [30.3, 69.4])
    expect(d(hand.of('roof'))).toBe('M20 40h20v30H20z')
    hand.drag([30, 70], [33.33, 75.55], { free: true })
    expect(d(hand.of('roof'))).not.toBe('M20 40h20v30H20z')
  })

  it('keeps the form of a line that a point goes from', () => {
    const middle = (all) => write(without(runs(read(all)), new Set(['0.1'])).flatMap(({ points: [a, b] }) => [['M', a.x, a.y], a.out || b.in ? ['C', ...(a.out ?? [a.x, a.y]), ...(b.in ?? [b.x, b.y]), b.x, b.y] : ['L', b.x, b.y]]), 1)
    // Halves of one curve are the curve again, and a corner is cut off.
    expect(middle('M0 0C0 10 5 15 10 15S20 10 20 0')).toBe('M0 0c0 20 20 20 20 0')
    expect(middle('M0 0L10 10L20 0')).toBe('M0 0h20')
  })
})

describe('a thing that is moved', () => {
  it('goes by whole units from where it was, which keeps its numbers as round as they were', async () => {
    const hand = await handOn('<circle id="sun" cx="50" cy="50" r="7.25"/>')
    hand.pick('sun')
    hand.drag([50, 50], [62.4, 39.3])
    expect(hand.of('sun')).toBe('<circle id="sun" cx="62" cy="39" r="7.25"/>')
    hand.drag([62, 39], [70.33, 39], { free: true })
    expect(hand.of('sun')).toBe('<circle id="sun" cx="70.4" cy="39" r="7.25"/>')
  })
})
