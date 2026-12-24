// The SVG studio's editor, without its pictures: what the keys and commands do to the open drawing, where a hand's
// places line up, and how code is read.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Bar } from '../../../internal/extensions/builtin/svg/view/bar.js'
import { command, paste, press, TOOLS } from '../../../internal/extensions/builtin/svg/view/commands.js'
import { Code, elementAt, tokens } from '../../../internal/extensions/builtin/svg/view/code.js'
import { copyFor } from '../../../internal/extensions/builtin/svg/view/files.js'
import { sized } from '../../../internal/extensions/builtin/svg/view/frame.js'
import { Inspector } from '../../../internal/extensions/builtin/svg/view/inspector.js'
import { Layers } from '../../../internal/extensions/builtin/svg/view/layers.js'
import { cutRun, put, rounded, smoothAt, without } from '../../../internal/extensions/builtin/svg/view/points.js'
import { along, gridOf, keylinesOf, placesOf, spotAt, stepOf } from '../../../internal/extensions/builtin/svg/view/snaps.js'
import { editWords, linesOf, partsOf, setPart } from '../../../internal/extensions/builtin/svg/view/text.js'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { partsApart } from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { read, runs, write } from '../../../internal/extensions/builtin/svg/geo/path.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const page = (body, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${more}>${body}</svg>`
const shapes = '<rect id="a" x="2" y="2" width="4" height="4"/><circle id="b" cx="12" cy="12" r="2"/><g id="g"><path id="c" d="M1 20h4"/><path id="d" d="M8 20h4"/></g>'

let studio
let copied
// open has a drawing open in a studio that has a canvas with nothing to see on it.
async function open(text) {
  const { bridge } = fakeBridge({ 'art.svg': text })
  copied = null
  studio = studioOn({ ...bridge, ui: { ...bridge.ui, copy: async ({ text }) => void (copied = text), toast: vi.fn(async () => {}) } })
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
  studio.canvas = { pen: { works: false }, ramp: { press: () => false }, points: { pick: vi.fn(), on: new Set(), picked: [], shape: () => null }, stage: { at: { x: 0, y: 0, zoom: 10 }, set: vi.fn(), zoomIn: vi.fn() }, scene: { el: () => null }, fit: vi.fn() }
  await studio.open('art.svg')
}
const body = () => studio.doc.text.slice(studio.doc.drawing.root.head, studio.doc.drawing.root.tail)
const pick = (...ids) => studio.pick(ids.map((id) => studio.doc.drawing.byId(id).key))
const picked = () => studio.nodes.map((node) => studio.called([node.key]))
const key = (key, { ctrl = false, shift = false, alt = false } = {}) => press(studio, new KeyboardEvent('keydown', { key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === ']' ? 'BracketRight' : key === '[' ? 'BracketLeft' : '', ctrlKey: ctrl, shiftKey: shift, altKey: alt }))

describe('the open drawing', () => {
  beforeEach(() => open(page(shapes)))

  it('keeps its keys with Ctrl or Alt from the app also while they can do nothing', () => {
    studio.pick([])
    const { text } = studio.doc
    expect([key('E', { alt: true, shift: true }), key('g', { ctrl: true })]).toEqual([true, true])
    expect(key('q')).toBe(false)
    expect(studio.doc.text).toBe(text)
  })

  it('loses, groups and orders what is picked by their keys', () => {
    pick('a', 'b')
    expect(key('g', { ctrl: true })).toBe(true)
    expect(body()).toBe('<g><rect id="a" x="2" y="2" width="4" height="4"/><circle id="b" cx="12" cy="12" r="2"/></g><g id="g"><path id="c" d="M1 20h4"/><path id="d" d="M8 20h4"/></g>')
    expect(picked()).toEqual(['a group'])
    key('G', { ctrl: true, shift: true })
    expect(body()).toBe(shapes)
    expect(picked()).toEqual(['a', 'b'])
    pick('a')
    key(']', { ctrl: true })
    expect(body()).toMatch(/^<circle[^>]*><rect[^>]*><g id="g">/)
    key(']')
    expect(body()).toMatch(/<\/g><rect[^>]*>$/)
    key('[')
    expect(body()).toBe(shapes)
    key('Delete')
    expect(body()).toBe(shapes.slice(shapes.indexOf('<circle')))
    expect(studio.picked).toEqual([])
    // With nothing picked there is nothing to delete.
    expect(key('Delete')).toBe(false)
  })

  it('moves with the arrows, many of them one step back', async () => {
    pick('a')
    for (const name of ['ArrowRight', 'ArrowRight', 'ArrowDown']) key(name)
    key('ArrowLeft', { shift: true })
    expect(body()).toContain('<rect id="a" x="-2" y="2.5" width="4" height="4"/>')
    await studio.back(true)
    expect(body()).toBe(shapes)
  })

  it('says in its line for as long as it lasts, and in no notice, that the file did not get a change', async () => {
    const [float, strip] = [document.createElement('div'), document.createElement('div')]
    const bar = new Bar(studio, float, strip)
    const { files } = studio.bridge
    const { write } = files
    files.write = async () => Promise.reject(Object.assign(new Error('art.svg could not be written: the disk is full'), { kind: 'unavailable' }))
    pick('a')
    key('ArrowRight')
    key('g', { ctrl: true })
    await vi.waitFor(() => expect(studio.unwritten).toBeTruthy())
    bar.draw()
    expect(strip.textContent.trim()).toBe('art.svg could not be written: the disk is full. The change is kept here, and tried again.')
    files.write = write
    await studio.steps.owing[0].owed.again()
    bar.draw()
    expect([studio.unwritten, strip.textContent.trim(), studio.bridge.ui.toast.mock.calls]).toEqual([null, '', []])
  })

  it('is copied as it is, right after a change and right after Undo', async () => {
    const entry = () => studio.library.entry('art.svg')
    await studio.library.text(entry())
    pick('a')
    key('ArrowRight')
    await studio.doc.saved
    await copyFor(studio, entry(), 'dark')
    expect(body()).toContain('<rect id="a" x="2.5"')
    await studio.open('art.svg')
    await studio.back(true)
    await copyFor(studio, entry(), 'light')
    expect(body()).toContain('<rect id="a" x="2"')
  })

  it('is gone through with Tab, Enter and Shift Enter', () => {
    key('a', { ctrl: true })
    expect(picked()).toEqual(['a', 'b', 'g'])
    pick('g')
    key('Enter')
    expect(picked()).toEqual(['d'])
    key('Tab')
    expect(picked()).toEqual(['c'])
    key('Enter', { shift: true })
    expect(picked()).toEqual(['g'])
    key('Escape')
    expect(picked()).toEqual([])
  })

  it('takes up a tool by its key, but only those that change nothing while it is locked', () => {
    for (const { id, keys } of TOOLS.filter((one) => !/ /.test(one.keys))) {
      key(keys.toLowerCase())
      expect(studio.tool).toBe(id)
    }
    studio.use('select')
    studio.locked = true
    pick('a')
    key('r')
    expect(studio.tool).toBe('select')
    expect(key('Delete')).toBe(false)
    key('h')
    expect(studio.tool).toBe('hand')
  })

  it('gives what is picked to the clipboard as a drawing of its size, and takes it back where it was', async () => {
    pick('b')
    key('c', { ctrl: true })
    await vi.waitFor(() => expect(copied ?? body()).toBeTruthy())
    const own = page('<circle id="b" cx="12" cy="12" r="2"/>')
    paste(studio, own)
    expect(body()).toBe(`${shapes}<circle id="b-2" cx="12" cy="12" r="2"/>`)
    expect(picked()).toEqual(['b-2'])
    // One of another size lands in the middle, in the paint it said of itself.
    paste(studio, '<svg viewBox="0 0 10 10" fill="red"><path d="M0 0h10v10z"/></svg>')
    expect(body()).toMatch(/<g fill="red" transform="translate\(7 7\)"><path d="M0 0h10v10z"\/><\/g>$/)
    paste(studio, 'Look: <rect width="4" height="4"/>'.slice(6))
    expect(body()).toMatch(/<rect width="4" height="4"\/>$/)
    expect(() => paste(studio, 'only words')).toThrow('There is no SVG')
    expect(() => paste(studio, '<svg></svg>')).toThrow('There is nothing in the SVG')
  })

  it('copies what is picked in its place, and the copy of a copy that was moved as far on again', async () => {
    pick('b')
    key('d', { ctrl: true })
    expect(body()).toBe(shapes.replace('<g id="g">', '<circle id="b-2" cx="12" cy="12" r="2"/>$&'))
    expect(picked()).toEqual(['b-2'])
    for (let i = 0; i < 4; i++) key('ArrowRight')
    key('ArrowDown', { shift: true })
    key('d', { ctrl: true })
    key('d', { ctrl: true })
    expect(body().match(/cx="[^"]*" cy="[^"]*"/g)).toEqual(['cx="12" cy="12"', 'cx="14" cy="17"', 'cx="16" cy="22"', 'cx="18" cy="27"'])
    // Something else that is copied begins in its own place again.
    pick('a')
    key('d', { ctrl: true })
    expect(body()).toMatch(/^(<rect id="a(-2)?" x="2" y="2" width="4" height="4"\/>){2}/)
    // So does a copy whose original is gone.
    pick('b')
    key('d', { ctrl: true })
    const [copy] = studio.picked
    pick('b')
    key('Delete')
    studio.pick([copy])
    key('ArrowRight')
    key('d', { ctrl: true })
    expect(body().match(/cx="12.5" cy="12"/g)).toHaveLength(2)
  })

  it('takes a style from one shape to others, each for itself', async () => {
    await open(page(`<rect id="a" x="2" y="2" width="4" height="4" fill="#c33" stroke="#111" stroke-width="2" opacity=".5"/><g id="g" fill="#36c"><path id="c" d="M1 20h4"/><circle id="d" r="2"/></g><text id="t" font-size="7" y="9">Hi</text>`))
    expect(command('dress').when(studio)).toBe(false)
    pick('a')
    key('c', { ctrl: true, alt: true })
    pick('g')
    key('v', { ctrl: true, alt: true })
    const own = 'stroke="#111" stroke-width="2" opacity="0.5"'
    const source = (id) => studio.doc.drawing.source(studio.doc.drawing.byId(id))
    expect(source('c')).toMatch(/fill="#c33"/)
    for (const id of ['c', 'd']) for (const said of own.split(' ')) expect(source(id).replace('".5"', '"0.5"'), id).toContain(said)
    expect(source('g')).toMatch(/^<g id="g" fill="#36c">/)
    // A text takes the paint and keeps its size; from another text it takes that as well.
    pick('t')
    key('v', { ctrl: true, alt: true })
    expect(source('t')).toMatch(/font-size="7".*fill="#c33"/)
    // Pasted on what looks so already, it changes nothing.
    const { text } = studio.doc
    key('v', { ctrl: true, alt: true })
    expect(studio.doc.text).toBe(text)
    // A plain shape takes away what the other has said.
    await open(page('<rect id="a" width="4" height="4"/><circle id="b" r="2" fill="#c33" opacity=".5"/>'))
    pick('a')
    key('c', { ctrl: true, alt: true })
    pick('b')
    key('v', { ctrl: true, alt: true })
    expect(source('b')).toBe('<circle id="b" r="2"/>')
  })

  it('shows as much of what is picked as a number key says, two of them soon after each other as one number', async () => {
    const opacity = () => /opacity="([^"]*)"/.exec(studio.doc.drawing.source(studio.nodes[0]))?.[1] ?? '1'
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      pick('a')
      key('4')
      expect(Number(opacity())).toBe(0.4)
      key('5')
      expect(Number(opacity())).toBe(0.45)
      vi.advanceTimersByTime(900)
      key('9')
      expect(Number(opacity())).toBe(0.9)
      vi.advanceTimersByTime(900)
      key('0')
      expect(opacity()).toBe('1')
      key('0')
      expect(Number(opacity())).toBe(0)
      // The second key counts by itself once something else is picked.
      pick('b')
      key('7')
      pick('a')
      key('3')
      expect(Number(opacity())).toBe(0.3)
    } finally {
      vi.useRealTimers()
    }
    pick()
    expect(key('4')).toBe(false)
  })

  it('shows what is being changed, and is as it was when that is let go', async () => {
    pick('a')
    studio.edit('Move it', (draft) => draft.do((change, drawing) => change.set(drawing.byId('a'), 'x', '9')), { live: true })
    expect(studio.doc.shown.byId('a').attrs.find((one) => one.name === 'x').value).toBe('9')
    expect(body()).toBe(shapes)
    studio.doc.show(null)
    expect(studio.doc.shown).toBe(studio.doc.drawing)
  })
})

describe('a copy and its original', () => {
  const leaf = '<path id="leaf" fill="green" d="M4 4h4v4z"/>'
  beforeEach(() => open(page(`${leaf}<use id="one" href="#leaf" x="8"/><use id="two" href="#leaf" y="8"/><path id="other" d="M20 20h2"/>`)))
  const can = (id) => command(id).when(studio)
  const sections = () => {
    const el = document.createElement('div')
    new Inspector(studio, el, {}).draw()
    return [...el.querySelectorAll('h3')].map((one) => one.textContent.trim())
  }

  it('lead to each other, and a copy can be detached', () => {
    pick('one')
    expect([can('original'), can('detach'), can('copies')]).toEqual([true, true, false])
    command('original').run(studio)
    expect(picked()).toEqual(['leaf'])
    expect([can('original'), can('detach'), can('copies')]).toEqual([false, false, true])
    command('copies').run(studio)
    expect(picked()).toEqual(['one', 'two'])
    command('detach').run(studio)
    expect(body()).toBe(`${leaf}<path id="one" fill="green" d="M12 4h4v4z"/><path id="two" fill="green" d="M4 12h4v4z"/><path id="other" d="M20 20h2"/>`)
    expect(picked()).toEqual(['one', 'two'])
  })

  it('say so in the pane, where a copy has no paint that its original says itself', () => {
    pick('one')
    expect(sections()).toEqual(['A copy of leaf', 'Line', 'Look'])
    pick('leaf')
    expect(sections()).toEqual(expect.arrayContaining(['2 copies follow it', 'Fill', 'Line']))
    pick('other')
    expect(sections().join()).not.toMatch(/cop(y|ies)/)
  })

  it('stay in sight in the layers when a group comes around what is moved', () => {
    const layers = new Layers(studio, document.createElement('div'))
    pick('leaf')
    layers.draw()
    key('ArrowRight')
    layers.draw()
    expect(body()).toMatch(/^<g transform="translate\([.\d]+\)"><path id="leaf"/)
    const rows = layers.rows(studio.doc.drawing)
    expect(rows.map((row) => row.title)).toContain('leaf')
  })

  it('are picked in the layers from the one where a range began, whichever was picked first', () => {
    const layers = new Layers(studio, document.createElement('div'))
    const rows = layers.rows(studio.doc.drawing)
    const ids = rows.map((row) => row.id)
    studio.pick([ids[0], ids[2]])
    layers.pick({ id: ids[3], range: true, from: ids[2] }, rows)
    expect(studio.picked).toEqual(ids.slice(2, 4))
    layers.pick({ id: ids[1], range: true, from: 'one that is gone' }, rows)
    expect(studio.picked).toEqual(ids.slice(1, 3))
  })
})

describe('drawing the page', () => {
  it('draws all of it when that is asked for at once, whatever waits', () => {
    const drawn = []
    const studio = studioOn(fakeBridge({}).bridge, { draw: (part) => drawn.push(part) })
    studio.draw('canvas')
    studio.now()
    expect(drawn).toEqual(['canvas'])
    studio.draw('canvas') // the canvas has just been moved, and is drawn with the next picture
    studio.now('all')
    expect(drawn).toEqual(['canvas', 'all'])
    studio.draw()
    studio.draw('canvas')
    studio.now()
    expect(drawn).toEqual(['canvas', 'all', 'all'])
  })
})

describe('a path of parts', () => {
  it('comes apart with its holes', () => {
    const ring = 'M0 0h10v10H0zm2 2v6h6V2z'
    const drawing = new Drawing(page(`<path id="p" d="${ring}M14 0h4v4h-4z"/>`))
    expect(partsApart(drawing, drawing.byId('p')).map((part) => write(part))).toEqual([ring, 'M14 0h4v4h-4z'])
    const line = new Drawing(page(`<path id="p" fill="none" stroke="red" d="${ring}"/>`))
    expect(partsApart(line, line.byId('p'))).toHaveLength(2)
  })

  it('keeps every hole with what it is cut from, however the path says it', () => {
    const parts = (d, more = '') => {
      const drawing = new Drawing(page(`<path id="p"${more} d="${d}"/>`))
      return partsApart(drawing, drawing.byId('p')).map((part) => write(part))
    }
    const even = ' fill-rule="evenodd"'
    // A ring of arcs goes far beyond the points that its commands name.
    const arcs = 'M10 0a5 10 0 010 20 5 10 0 010-20zm0 5a3 5 0 000 10 3 5 0 000-10z'
    expect(parts(arcs)).toEqual([arcs])
    // Under evenodd a hole may go the same way round, and what stands in the hole is a part of its own.
    const [square, hole, island] = ['M0 0h20v20H0z', 'M4 4h12v12H4z', 'M8 8h4v4H8z']
    expect(parts(square + hole + island, even)).toEqual(['M0 0h20v20H0zm4 4h12v12H4z', island])
    // Where only the way round counts, the same three show as one.
    expect(parts(square + hole + island)).toHaveLength(1)
    // Two that stand side by side share a box, but no more.
    expect(parts('M0 0h20L0 20zM20 6v14H6z')).toHaveLength(2)
  })
})

describe('where a hand is', () => {
  const canvas = (zoom, more = {}) => ({ studio: { snaps: true, keylines: false, doc: { drawing: new Drawing(page(shapes)) }, ...more }, stage: { at: { zoom } } })

  it('is said as finely as a pixel shows', () => {
    expect([0.4, 1, 8, 16, 33, 250].map(stepOf)).toEqual([2, 1, 0.1, 0.05, 0.02, 0.002])
    expect([2, 8, 30].map(gridOf)).toEqual([null, 1, 0.5])
  })

  it('lines up with the edges and middles of the others, then with whole units', () => {
    const at = canvas(20)
    const places = placesOf(at)
    expect(spotAt(at, { x: 6.2, y: 13.9 }, places)).toMatchObject({ x: 6, y: 14 })
    expect(spotAt(at, { x: 8.1, y: 8.28 }, places)).toMatchObject({ x: 8, y: 8 })
    expect(spotAt(at, { x: 6.2, y: 13.9 }, places, { free: true })).toMatchObject({ x: 6.2, y: 13.9 })
    expect(spotAt(canvas(20, { snaps: false }), { x: 6.21, y: 13.9 }, places).x).toBeCloseTo(6.2)
  })

  it('stays on one of eight ways with Shift, and lines up along it', () => {
    const at = canvas(20)
    const from = { x: 4, y: 9 }
    expect(along(at, from, { x: 9.93, y: 9.4 }, placesOf(at))).toMatchObject({ x: 10, y: 9 })
    expect(along(at, from, { x: 4.3, y: 1.1 }, placesOf(at))).toMatchObject({ x: 4, y: 1 })
    const { x, y } = along(at, from, { x: 9.1, y: 13.7 }, placesOf(at))
    expect([x - from.x, y - from.y]).toEqual([5, 5])
  })

  it('has the keylines of a square drawing', () => {
    expect(keylinesOf({ x: 0, y: 0, width: 48, height: 48 })).toMatchObject({ circle: { x: 4, y: 4, width: 40 }, boxes: [{ x: 6, width: 36, height: 36 }, { width: 32, height: 40 }, { width: 40, height: 32 }] })
    expect(keylinesOf({ x: 0, y: 0, width: 48, height: 20 })).toBe(null)
  })

  it('sizes a box by a side, in its proportions, or from the middle', () => {
    const box = { x: 0, y: 0, width: 10, height: 20 }
    expect(sized(box, 'e', { x: 5, y: 9 })).toEqual({ x: 0, y: 0, width: 15, height: 20 })
    expect(sized(box, 'nw', { x: 2, y: 4 })).toEqual({ x: 2, y: 4, width: 8, height: 16 })
    expect(sized(box, 'se', { x: 10, y: 0 }, { even: true })).toEqual({ x: 0, y: 0, width: 20, height: 40 })
    expect(sized(box, 'e', { x: 5, y: 0 }, { alt: true })).toEqual({ x: -5, y: 0, width: 20, height: 20 })
  })
})

describe('the points of a path', () => {
  const run = (d) => runs(read(d))[0]

  it('are smooth or a corner', () => {
    const [, middle] = run('M0 0C0 4 4 8 8 8S16 4 16 0').points
    expect(smoothAt(middle)).toBe(true)
    expect(smoothAt(run('M0 0L8 8L16 0').points[1])).toBe(false)
    const round = rounded({ x: 8, y: 8 }, { x: 2, y: 8 }, { x: 14, y: 8 })
    expect([round.in, round.out]).toEqual([[6, 8], [10, 8]])
    expect(rounded({ x: 0, y: 0 }, null, { x: 3, y: 0 })).toMatchObject({ in: null, out: [1, 0] })
  })

  it('go away one by one, and the run with its last', () => {
    const all = runs(read('M0 0h4v4h-4zM9 9h4'))
    expect(without(all, new Set(['0.1'])).map((one) => one.points.length)).toEqual([3, 2])
    expect(without(all, new Set(['0.0', '0.1']))[0].closed).toBe(false)
    expect(without(all, new Set(['1.0']))).toHaveLength(1)
  })

  it('part a run where it is cut', () => {
    const square = run('M0 0h4v4h-4z')
    const [line, ...none] = cutRun(square, [1])
    expect(none).toEqual([])
    expect([line.closed, line.points.map((p) => [p.x, p.y])]).toEqual([false, [[4, 0], [4, 4], [0, 4], [0, 0], [4, 0]]])
    expect(cutRun(square, [0, 2]).map((one) => one.points.length)).toEqual([3, 3])
    expect(cutRun(run('M0 0h4h4h4'), [0, 2]).map((one) => one.points.length)).toEqual([3, 2])
  })

  it('stay in the words of their shape as long as it can say them', () => {
    const draft = new Draft(new Drawing(page('<line id="l" x1="0" y1="0" x2="4" y2="4"/><polygon id="p" points="0,0 4,0 4,4"/>')))
    const [l, p] = ['l', 'p'].map((id) => draft.drawing.byId(id).key)
    put(draft, l, [{ closed: false, points: [{ x: 1, y: 0 }, { x: 5, y: 4 }] }])
    put(draft, p, [{ closed: true, points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 4, y: 4 }] }])
    expect(draft.drawing.source(draft.get(l))).toBe('<line id="l" x1="1" y1="0" x2="5" y2="4"/>')
    expect(draft.drawing.source(draft.get(p))).toBe('<polygon id="p" points="0,0 6,0 4,4"/>')
    put(draft, p, [{ closed: false, points: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 4, y: 4 }] }])
    expect(draft.drawing.source(draft.get(p))).toBe('<path id="p" d="M0 0h6L4 4"/>')
  })
})

describe('the words of a text', () => {
  it('are lines, or parts in their order that keep the room between them', () => {
    const draft = new Draft(new Drawing(page('<text id="t" y="9"><title>Our sign</title>Harbour <tspan font-weight="700">Tea</tspan> shop</text><text id="l">One<tspan x="0" dy="1.2em">Two</tspan></text>')))
    const [t, l] = ['t', 'l'].map((id) => draft.drawing.byId(id))
    expect([linesOf(l), linesOf(t)]).toEqual([['One', 'Two'], null])
    expect(partsOf(t).map(({ words, holder }) => [words, holder.name])).toEqual([['Harbour', 'text'], ['Tea', 'tspan'], ['shop', 'text']])
    setPart(draft, t.key, 0, ' Dock & quay ')
    setPart(draft, t.key, 2, 'house')
    expect(draft.drawing.source(draft.get(t.key))).toBe('<text id="t" y="9"><title>Our sign</title>Dock &amp; quay <tspan font-weight="700">Tea</tspan> house</text>')
  })

  it('are written over in the pane when their parts look different, the one under the pointer first', async () => {
    await open(page('<text id="t" y="9">Harbour <tspan id="b" font-weight="700">Tea</tspan></text>'))
    studio.onpart = vi.fn()
    const [t, b] = ['t', 'b'].map((id) => studio.doc.drawing.byId(id).key)
    const canvas = { studio, ...studio.canvas }
    editWords(canvas, t, { at: b })
    editWords(canvas, t)
    expect(studio.onpart.mock.calls).toEqual([[1], [0]])
    expect(studio.editing).toBeFalsy()
  })
})

describe('code', () => {
  it('is read into its parts, all of it and in order, whatever is wrong with it', () => {
    const say = (text) => tokens(text).map(({ kind, from, to }) => [kind, text.slice(from, to)])
    expect(say('<g id="a">x</g><!-- c -->')).toEqual([['tag', '<g'], ['name', 'id'], ['tag', '='], ['value', '"a"'], ['tag', '>'], ['text', 'x'], ['tag', '</g'], ['tag', '>'], ['note', '<!-- c -->']])
    expect(say('<g id="a <path d="M0"/')).toEqual([['tag', '<g'], ['name', 'id'], ['tag', '='], ['value', '"a <path d="'], ['name', 'M0'], ['value', '"/']])
    for (const text of ['<', '<<<', '<a b=>', "<a b='", '<!-- ', '<![CDATA[ x', '</', 'a > b < c', '<?xml version="1.0"?><svg/>']) {
      const all = tokens(text)
      expect(all.every((one, i) => one.from >= (all[i - 1]?.to ?? 0) && one.to > one.from)).toBe(true)
      expect(text.replace(/\s/g, '')).toBe(all.map(({ from, to }) => text.slice(from, to)).join('').replace(/\s/g, ''))
    }
  })

  it('takes in what an AI changes in the drawing while a person types in it', async () => {
    await open(page(shapes))
    const code = new Code(studio, document.createElement('div'))
    code.field.scrollTo = () => {}
    code.draw()
    const type = (from, to) => {
      code.field.value = code.field.value.replace(from, to)
      code.type('insertText')
    }
    const theirs = (from, to) => studio.doc.commit(new Drawing(studio.doc.text.replace(from, to)), { title: 'Theirs', by: 'Claude' })
    type('r="2"', 'r="3"')
    await theirs('M8 20h4', 'M8 20h9')
    code.draw()
    code.flush()
    await studio.doc.saved
    expect(studio.doc.text).toBe(page(shapes.replace('r="2"', 'r="3"').replace('M8 20h4', 'M8 20h9')))
    expect(code.field.value).toBe(studio.doc.text)
    // Also while what is typed does not read, for as long as it takes; at the same place what is typed stays.
    type('<g id="g">', '<g id="g')
    code.flush()
    expect(code.wrong).not.toBeNull()
    await theirs('M8 20h9', 'M8 20h2')
    await theirs('<g id="g">', '<g id="h">')
    type('<g id="g<path', '<g id="all"><path')
    code.flush()
    await studio.doc.saved
    expect(studio.doc.text).toBe(page(shapes.replace('r="2"', 'r="3"').replace('M8 20h4', 'M8 20h2').replace('id="g"', 'id="all"')))
    expect(code.wrong).toBeNull()
  })

  it('knows which element a place is in', () => {
    const drawing = new Drawing(page('<g id="g"><path id="p" d="M0 0"/></g>'))
    const at = (words) => elementAt(drawing, drawing.text.indexOf(words) + 1)
    expect([at('<g'), at('M0'), at('</g')].map((node) => node.attrs[0].value)).toEqual(['g', 'p', 'g'])
    expect(elementAt(drawing, 0)).toBe(drawing.root)
  })
})
