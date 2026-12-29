// What a hand does on SVG Studio's canvas: the pen, the points of a shape, and moving things. The canvas has nothing to
// see on it here: a drag is what its tools ask of it, done by the test.
import { describe, expect, it, vi } from 'vitest'
import { command } from '../../../internal/extensions/builtin/svg/view/commands.js'
import { move } from '../../../internal/extensions/builtin/svg/view/gestures.js'
import { Pen } from '../../../internal/extensions/builtin/svg/view/pen.js'
import { Ramp } from '../../../internal/extensions/builtin/svg/view/ramp.js'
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
    hits: () => [canvas.item()].filter(Boolean),
    drag: (event, how) => (held = { ...how, from: canvas.stage.world(event) }),
  }
  canvas.pen = new Pen(canvas)
  canvas.points = new Points(canvas)
  canvas.ramp = new Ramp(canvas)
  studio.canvas = canvas
  await studio.open('art.svg')
  const event = ([x, y], keys = {}) => ({ clientX: x * ZOOM, clientY: y * ZOOM, button: 0, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, ...keys })
  const down = (at, keys) => {
    const tool = { pen: canvas.pen, points: canvas.points, gradient: canvas.ramp }[studio.tool]
    return tool ? tool.down(event(at, keys)) : move(canvas, event(at, keys), { click: () => {} })
  }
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
      held.move({ event: event(to), start: held.from, to: { x: to[0], y: to[1] }, x: to[0] - from[0], y: to[1] - from[1], shift, alt, free })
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

  it('has a point be one with the first while it is pulled onto that', async () => {
    const hand = await handOn('<path id="sail" d="M10 10L50 10L50 50L20 40Z"/>')
    hand.pick('sail')
    hand.studio.tool = 'points'
    const { canvas } = hand
    const { drag } = canvas
    const seen = []
    canvas.drag = (event, how) => drag(event, { ...how, move: (at) => [how.move(at), seen.push(canvas.points.places())] })
    hand.drag([20, 40], [30, 30], { free: true })
    hand.drag([30, 30], [10, 10], { free: true })
    // What the pane says of the point in between, which is no more there of its own.
    expect(seen).toEqual([[{ x: 30, y: 30 }], []])
    expect(runs(read(d(hand.of('sail'))))[0].points.map((p) => [p.x, p.y])).toEqual([[10, 10], [50, 10], [50, 50]])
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

  it('keeps to one side with Shift, and leaves a copy with Alt, which Ctrl D goes on from', async () => {
    const hand = await handOn('<rect id="post" x="10" y="10" width="4" height="30"/>')
    hand.pick('post')
    hand.drag([12, 20], [18.2, 23], { shift: true })
    expect(hand.of('post')).toBe('<rect id="post" x="16" y="10" width="4" height="30"/>')
    hand.drag([18, 20], [30.1, 24], { shift: true, alt: true })
    command('duplicate').run(hand.studio)
    command('duplicate').run(hand.studio)
    expect(hand.studio.doc.text.match(/ x="\d+" y="\d+"/g)).toEqual([' x="16" y="10"', ' x="28" y="10"', ' x="40" y="10"', ' x="52" y="10"'])
  })

  it('takes nothing along that is locked', async () => {
    const hand = await handOn('<rect id="sky" width="100" height="100" data-locked=""/><circle id="sun" cx="50" cy="50" r="7"/>')
    hand.studio.pick(['sky', 'sun'].map((id) => hand.studio.doc.drawing.byId(id).key))
    hand.drag([50, 50], [60, 50])
    expect([hand.of('sky'), hand.of('sun')]).toEqual(['<rect id="sky" width="100" height="100" data-locked=""/>', '<circle id="sun" cx="60" cy="50" r="7"/>'])
  })

  it('stands as far from the last of a row as those are apart, also with the edge of something else near', async () => {
    const at = (x, y = 40) => `<rect x="${x}" y="${y}" width="6" height="6"/>`
    // Two are 14 apart; the third belongs at 48, and the left edge of a sign below is at 49.
    const hand = await handOn(`${at(20)}${at(34)}<rect x="49" y="80" width="30" height="9"/><rect id="third" x="60" y="40" width="6" height="6"/>`)
    hand.pick('third')
    hand.drag([63, 43], [51.2, 43])
    expect(hand.of('third')).toBe('<rect id="third" x="48" y="40" width="6" height="6"/>')
    // Nearer to that edge it takes the edge.
    hand.drag([51, 43], [51.9, 43])
    expect(hand.of('third')).toBe('<rect id="third" x="49" y="40" width="6" height="6"/>')
  })
})

describe('the gradient tool', () => {
  const stops = (hand) => hand.canvas.ramp.here().stops.map(({ at, color }) => `${at} ${color}`)

  it('paints a shape from one place to another, and picks what a press is on', async () => {
    const hand = await handOn('<rect id="a" x="10" y="10" width="40" height="20" fill="#06c"/><rect id="b" x="60" y="10" width="20" height="20"/>')
    hand.studio.tool = 'gradient'
    hand.canvas.under = 'a'
    // With nothing picked a drag is for what is under it.
    hand.drag([10, 20], [50, 20])
    expect(hand.studio.called(hand.studio.picked)).toBe('a')
    expect(hand.of('a')).toContain('fill="url(#gradient)"')
    expect(hand.of('gradient')).toContain('x1="0" y1=".5" x2="1" y2=".5"')
    expect(stops(hand)).toEqual(['0 #99c2eb', '1 #06c'])
    // Drawn anew it is the same gradient, straight across the way it goes in a shape that is wide too.
    hand.drag([10, 10], [30, 30])
    expect(hand.of('gradient')).toContain('x1="0" y1="0" x2=".8" y2=".4"')
    hand.canvas.under = 'b'
    hand.click([70, 20])
    expect(hand.studio.called(hand.studio.picked)).toBe('b')
    expect(hand.canvas.ramp.here()).toBe(null)
  })

  it('has its ends and stops pulled, and takes and loses a stop', async () => {
    const hand = await handOn('<defs><linearGradient id="g" x2="1"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect id="a" x="10" y="10" width="40" height="20" fill="url(#g)"/>')
    hand.studio.tool = 'gradient'
    hand.pick('a')
    hand.drag([50, 10], [40, 10.4])
    expect(hand.of('g')).toContain('<linearGradient id="g" x2=".75">')
    // A press on the line is one more stop, of the colour that is there.
    hand.click([25, 10])
    expect([stops(hand), hand.studio.stop]).toEqual([['0 #000', '0.5 #808080', '1 #fff'], 1])
    // Its chip goes along the line, past the others too.
    const [, { cx, cy }] = hand.canvas.ramp.on(hand.canvas.ramp.here()).chips
    hand.drag([cx / ZOOM, cy / ZOOM], [cx / ZOOM + 9, cy / ZOOM + 3])
    expect(stops(hand)[1]).toBe('0.8 #808080')
    const key = (name, more = {}) => hand.canvas.ramp.press({ key: name, shiftKey: false, ...more }, { ArrowLeft: -1, ArrowRight: 1 }[name] ?? 0)
    key('ArrowRight', { shiftKey: true })
    key('ArrowLeft')
    expect(stops(hand)[1]).toBe('0.89 #808080')
    key('Delete')
    expect(stops(hand)).toEqual(['0 #000', '1 #fff'])
    key('Delete')
    // One is left to paint with.
    expect(key('Delete')).toBe(true)
    expect(stops(hand)).toHaveLength(1)
  })

  it('moves a round one by its middle, and makes it larger by its edge', async () => {
    const hand = await handOn('<defs><radialGradient id="g"><stop stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient></defs><circle id="a" cx="50" cy="50" r="20" fill="url(#g)"/>')
    hand.studio.tool = 'gradient'
    hand.pick('a')
    hand.drag([50, 50], [40, 45])
    expect(hand.of('g')).toContain('cx=".25" cy=".375">')
    hand.drag([60, 45], [40, 75])
    expect(hand.of('g')).toContain('cx=".25" cy=".375" r=".75"')
    // Its edge stays where the hand has put it.
    expect(hand.canvas.ramp.here().to.map((v) => Math.round(v))).toEqual([40, 75])
  })
})
