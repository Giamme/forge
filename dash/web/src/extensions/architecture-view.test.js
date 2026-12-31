// How the map is laid out and what of it is lit; what is taken along of it; and the words and keys of the page. What
// is drawn on the canvas is tried in a browser (e2e/extensions.mjs).
import { readFileSync } from 'node:fs'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { ICONS } from '../../../internal/extensions/kit/icons.js'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { Book, tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { beside, bowed, piece } from '../../../internal/extensions/builtin/architecture/view/bows.js'
import { changesOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { findingsOf } from '../../../internal/extensions/builtin/architecture/map/health.js'
import { cameraOf } from '../../../internal/extensions/builtin/architecture/view/camera.js'
import { chord, command, COMMANDS, press } from '../../../internal/extensions/builtin/architecture/view/commands.js'
import { dots, drawnAt } from '../../../internal/extensions/builtin/architecture/view/dots.js'
import { Fields } from '../../../internal/extensions/builtin/architecture/view/fields.js'
import { flowText } from '../../../internal/extensions/builtin/architecture/view/flows.js'
import { Forms } from '../../../internal/extensions/builtin/architecture/view/forms.js'
import { goalOf, startOf } from '../../../internal/extensions/builtin/architecture/view/goal.js'
import { give } from '../../../internal/extensions/builtin/architecture/view/hand.js'
import { meet, pullOf, toNewPull, toPull } from '../../../internal/extensions/builtin/architecture/view/meet.js'
import { iconOfChange } from '../../../internal/extensions/builtin/architecture/view/icons.js'
import { inkOf } from '../../../internal/extensions/builtin/architecture/view/ink.js'
import { place } from '../../../internal/extensions/builtin/architecture/view/layout.js'
import { Painter } from '../../../internal/extensions/builtin/architecture/view/paint.js'
import { Parts } from '../../../internal/extensions/builtin/architecture/view/parts.js'
import { SvgPen } from '../../../internal/extensions/builtin/architecture/view/pen.js'
import { around } from '../../../internal/extensions/builtin/architecture/view/picture.js'
import { known, learn, look, pictureOf, plainPictureOf } from '../../../internal/extensions/builtin/architecture/view/pictures.js'
import { architectureOf, mermaidOf, save, svgOf } from '../../../internal/extensions/builtin/architecture/view/save.js'
import { Scene } from '../../../internal/extensions/builtin/architecture/view/scene.js'
import { lensOf, marksOf, spotFor, wrongOf } from '../../../internal/extensions/builtin/architecture/view/spot.js'
import { Theirs } from '../../../internal/extensions/builtin/architecture/view/theirs.js'
import { wishOf } from '../../../internal/extensions/builtin/architecture/view/wish.js'
import { address, ago, evidence, within } from '../../../internal/extensions/builtin/architecture/view/words.js'
import { fakeBridge } from './fake-bridge.js'
import { readProject } from './read-project.js'

const FILES = {
  'web/pages/cart.js': "import '../../core/price.js'\nimport '../parts/card.js'",
  'web/parts/card.js': '',
  'core/price.js': "import '../store/read.js'",
  'core/tax.js': '',
  'core/price.test.js': "import './price.js'",
  'store/read.js': "import 'pg'",
  'store/write.js': '',
  'docs/a.js': '',
}
const BOOK = {
  layers: [{ id: 'top', title: 'Pages' }, { id: 'low', title: 'Data' }],
  parts: { web: { layer: 'top', title: 'Site' }, store: { layer: 'low' } },
  flows: [{ id: 'buy', title: 'Buying', about: 'By card', steps: [{ to: 'web/pages', says: 'Opens' }, { from: 'web/pages', to: 'core/price.js', says: 'Asks', where: 'web/pages/cart.js:1' }] }],
  rules: [{ id: 'r', from: 'web', never: 'store', why: 'So it is' }],
}
const atlasOf = (files = FILES, book = BOOK, more = {}) => new Atlas({ after: readProject(files), name: 'shop', book: tidy(book), ...more })
const inside = (outer, inner) => inner.x >= outer.x - 1e-6 && inner.y >= outer.y - 1e-6 && inner.x + inner.width <= outer.x + outer.width + 1e-6 && inner.y + inner.height <= outer.y + outer.height + 1e-6

const COLOURS = { dark: true, sans: 'sans-serif', mono: 'monospace', ...Object.fromEntries('desk module module2 key field rule rule2 strong ink ink2 muted green amber red add addInk del delInk warnInk chart1 chart2 chart3 chart4 chart5 chart6 ground road street uses used usesInk usedInk newLine goneLine stageLine'.split(' ').map((name, i) => [name, `#${String(100000 + i * 7919).slice(0, 6)}`])) }

beforeAll(() => {
  // What a canvas gives the pen that writes SVG, and jsdom lacks: the width of words, a colour's parts, shapes.
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
  vi.stubGlobal('Path2D', class { addPath() {} moveTo() {} lineTo() {} arc() {} ellipse() {} roundRect() {} closePath() {} })
})

describe('the layout', () => {
  const items = (names) => [...names].map((id) => ({ id, width: 100, height: 60 }))
  const roads = (all) => all.split(' ').map((one) => ({ id: one, from: one[0], to: one[1], weight: 1 }))
  it('stands who uses over what it uses, with roads that lead down', () => {
    const { boxes, roads: lines, width, height } = place(items('abcd'), roads('ab bc ac cd'), { aspect: 0.4 })
    expect(['a', 'b', 'c', 'd'].map((id) => boxes.get(id).y)).toEqual(['a', 'b', 'c', 'd'].map((id) => boxes.get(id).y).sort((x, y) => x - y))
    for (const box of boxes.values()) expect(inside({ x: 0, y: 0, width, height }, box)).toBe(true)
    for (const [id, line] of lines) {
      const [from, to] = [boxes.get(id[0]), boxes.get(id[1])]
      expect(line.up).toBe(false)
      expect(line.points[0][1]).toBeCloseTo(from.y + from.height)
      expect(line.points.at(-1)[1]).toBeCloseTo(to.y)
    }
  })
  it('leads the road that closes a circle back up', () => {
    const { roads: lines } = place([...'abc'].map((id) => ({ id, width: 300, height: 60 })), [...roads('ab bc'), { id: 'ca', from: 'c', to: 'a', weight: 0.2 }], { aspect: 0.4 })
    expect([...lines].filter(([, line]) => line.up).map(([id]) => id)).toEqual(['ca'])
  })
  it('lays nothing over another, and is always the same', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, width: 80 + (i % 5) * 30, height: 50 + (i % 3) * 20 }))
    const links = Array.from({ length: 110 }, (_, i) => ({ id: `r${i}`, from: `n${(i * 7) % 45}`, to: `n${(i * 13 + 5) % 45}`, weight: 1 + (i % 4) }))
    const one = place(many, links)
    const boxes = [...one.boxes.values()]
    expect(boxes).toHaveLength(60)
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(boxes[i].x + boxes[i].width <= boxes[j].x + 1e-6 || boxes[j].x + boxes[j].width <= boxes[i].x + 1e-6 || boxes[i].y + boxes[i].height <= boxes[j].y + 1e-6 || boxes[j].y + boxes[j].height <= boxes[i].y + 1e-6).toBe(true)
    const two = place([...many].reverse(), [...links].reverse())
    const where = ({ boxes }) => [...boxes].map(([id, { x, y }]) => `${id} ${x.toFixed(3)} ${y.toFixed(3)}`).sort()
    expect(where(two)).toEqual(where(one))
  })
  it('keeps layers in their order, whatever uses what', () => {
    const { rows, boxes } = place([...'abc'].map((id, i) => ({ id, width: 90, height: 50, band: [2, 0, 1][i] })), roads('ab bc'))
    expect(rows.map((row) => row.band)).toEqual([0, 1, 2])
    expect([...'bca'].map((id) => boxes.get(id).row)).toEqual([0, 1, 2])
  })
  it('takes one part, or none', () => {
    expect(place(items('a'), []).boxes.get('a')).toMatchObject({ x: 0, y: 0 })
    expect(place([], []).boxes.size).toBe(0)
  })
})

describe('the sheet', () => {
  it('has each part inside the one that holds it, at any depth', () => {
    const atlas = atlasOf()
    const scene = new Scene(atlas)
    for (const part of atlas.parts.values()) if (part.over !== null) expect(inside(scene.at(part.over), scene.at(part.id))).toBe(true)
  })
  it('knows where to stand to see some parts', () => {
    const scene = new Scene(atlasOf())
    const clear = { x: 100, y: 0, width: 800, height: 600 }
    const { zoom, x, y } = scene.view(['core', 'store'], clear)
    for (const id of ['core', 'store']) {
      const at = scene.at(id)
      expect(inside(clear, { x: x + at.x * zoom, y: y + at.y * zoom, width: at.width * zoom, height: at.height * zoom })).toBe(true)
    }
  })
  it('leads what is in a folder to the side where its road is, however deep it lies', () => {
    // store asks web back, which closes a circle: one of its roads leads up, out at the head of a folder and in at the
    // foot of the other.
    const scene = new Scene(atlasOf({ ...FILES, 'store/read.js': "import '../web/parts/card.js'" }, {}))
    const { roads } = scene.inside('')
    expect([...roads.values()].map(({ up }) => up).sort()).toEqual([false, false, true])
    let seen = 0
    for (const id of ['web', 'web/pages', 'web/parts', 'core', 'store']) {
      for (const { road, way } of scene.atlas.inside(id).streets) {
        const line = roads.get(road)
        if (!line || line.side) continue // the two ends meet within web, or beside each other
        const { y, low } = scene.door(id, road, way)
        expect([id, way, low, y]).toEqual([id, way, line.up ? way === 'in' : way === 'out', low ? 1 : 0])
        seen++
      }
    }
    expect(seen).toBe(6)
  })
  it('stands by its layers when it is asked to and there are some', () => {
    const scene = new Scene(atlasOf(), { layers: true })
    expect(scene.inside('').rows.map((row) => row.band)).toEqual([0, 1, 2, 3])
    expect(new Scene(atlasOf(FILES, {}), { layers: true }).layers).toBe(false)
  })
  it('leaves the names of its layers as much room as they need at the left, and no more', () => {
    const book = { ...BOOK, layers: [{ id: 'top', title: 'Pages' }, { id: 'low', title: 'What is kept in the end' }] }
    const scene = new Scene(atlasOf(FILES, book), { layers: true })
    const { width, height } = scene.whole
    const [bare, named] = [new Scene(atlasOf()), scene].map((one) => one.view([''], { x: 0, y: 0, width: 500, height: 2000 }))
    // The names stand 10 px from the edge, 7 px a letter: beside the first part of each layer.
    const free = (at, ids) => Math.min(...scene.names(ids).map(({ start, room }) => at.x + start * at.zoom - room))
    expect(free(named)).toBeCloseTo(0)
    expect(named.x + width * named.zoom).toBeCloseTo(480)
    expect(named.y + (height * named.zoom) / 2).toBeCloseTo(1000)
    expect(bare.x).toBeCloseTo(20)
    // In a wide window the whole stands in the middle all the same.
    const wide = scene.view([''], { x: 0, y: 0, width: 4000, height: 500 })
    expect(wide.x + (width * wide.zoom) / 2).toBeCloseTo(2000)
    // In a narrow one the parts stay large enough to be read.
    expect(scene.view([''], { x: 0, y: 0, width: 200, height: 2000 }).zoom).toBeCloseTo(((200 - 16) / width) * 0.76)
    // Of a few parts it is their layers that count, right of what lies over the map there.
    expect(free(scene.view(['store', 'web'], { x: 300, y: 0, width: 500, height: 2000 }), ['store', 'web']) - 300).toBeGreaterThanOrEqual(-1e-6)
  })
})

describe('what is lit', () => {
  const atlas = atlasOf()
  it('is a part with all it uses and all that use it', () => {
    const spot = spotFor(atlas, atlas, { parts: ['core'] })
    expect([[...spot.uses].map(({ to }) => to), [...spot.used].map(({ from }) => from)]).toEqual([['store/read.js'], ['web/pages/cart.js']])
    expect([...spot.parts].sort()).toEqual(['', 'core', 'core/price.js', 'store', 'store/read.js', 'web', 'web/pages', 'web/pages/cart.js'])
  })
  it('is a road, or a step of a flow, or nothing', () => {
    expect([...spotFor(atlas, atlas, { road: { from: 'web', to: 'core' } }).uses]).toHaveLength(1)
    expect([...spotFor(atlas, atlas, { step: BOOK.flows[0].steps[1] }).whole]).toEqual(['web/pages', 'core/price.js'])
    expect(spotFor(atlas, atlas, { parts: [''] })).toBeNull()
  })
  it('marks what is found, and what a change does wrong', () => {
    const bad = atlasOf({ ...FILES, 'store/read.js': "import '../web/parts/card.js'" })
    const { marks, bad: fault } = marksOf(bad, findingsOf(bad).filter(({ kind }) => kind === 'rule'))
    expect(marks.get('store')).toBe('high')
    // Each road the line goes on, and each street that leads to it, but no other.
    const painter = new Painter({ width: 0, height: 0 }, new SvgPen({ width: 10, height: 10 }, COLOURS))
    const red = (id) => { const { roads, streets } = bad.inside(id); return [...roads, ...streets].filter((road) => painter.isAtFault(road, fault)).map(({ part, from, to }) => (part ? `${id}: ${part}` : `${from} > ${to}`)) }
    expect(['', 'store', 'web', 'web/parts'].flatMap(red)).toEqual(['store > web', 'store: store/read.js', 'web: web/parts', 'web/parts: web/parts/card.js'])
    const both = new Atlas({ before: readProject(FILES), after: bad.after, name: 'shop', book: tidy(BOOK) })
    expect([...wrongOf(changesOf(both)).links].map(({ from, to }) => [from, to])).toEqual([['store/read.js', 'web/parts/card.js']])
  })
  it('has a colour by language, by change, by tests and by layer', () => {
    const history = { turns: new Map([['core/price.js', 9]]), commits: 12 }
    const tint = (lens, id) => lensOf(atlas, lens, { colours: COLOURS, history })?.tint(id)?.[0] ?? null
    expect([tint('language', 'web'), tint('busy', 'core'), tint('busy', 'web'), tint('tests', 'core/price.js'), tint('tests', 'store/read.js'), tint('tests', 'web/pages/cart.js')]).toEqual([COLOURS.chart1, COLOURS.amber, null, COLOURS.green, COLOURS.green, COLOURS.red])
    expect([tint('layer', 'web/pages'), tint('layer', 'core'), lensOf(atlas, '', { colours: COLOURS })]).toEqual([COLOURS.chart1, null, null])
    expect(lensOf(atlas, 'busy', { colours: COLOURS, history: null }).legend).toEqual([{ title: 'Reading the history' }])
  })
  it('is framed so that a file is seen in its folder', () => {
    expect(around(atlas, ['web/pages/cart.js'])).toEqual(['web/pages'])
    expect(around(atlas, ['web'])).toEqual(['web'])
    expect(around(atlas, ['web/pages/cart.js', 'core/price.js'])).toEqual(['web', 'core'])
    expect(around(atlas, ['web/pages/cart.js', 'web/parts/card.js'])).toEqual(['web/pages', 'web/parts'])
    expect(around(atlas, ['core/price.js', 'core/tax.js'])).toEqual(['core'])
  })
})

describe('a flow on the map', () => {
  const [from, side, to] = [[0, 100], [200, 0], [400, 100]]
  const card = (x, y, width = 40, height = 40) => ({ x, y, width, height })
  it('goes behind the cards it only passes, right from their sides on', () => {
    expect(beside(from, side, to, [])).toEqual([[0, 1]])
    // Under the bow, within the room it takes, and far away.
    expect(beside(from, side, to, [card(180, 90), card(900, 900)])).toEqual([[0, 1]])
    const at = bowed(from, side, to)
    const [first, last] = beside(from, side, to, [card(180, 30)])
    expect([first[0], last[1]]).toEqual([0, 1])
    expect([at(first[1])[0], at(last[0])[0]]).toEqual([180, 220])
    // Two that lie over each other are one gap, and one at its very beginning leaves no piece there.
    expect(beside(from, side, to, [card(180, 30), card(200, 30)]).map(([a, b]) => [at(a)[0], at(b)[0]].map(Math.round))).toEqual([[0, 180], [240, 400]])
    expect(beside(from, side, to, [card(-10, 60, 60, 60)]).map(([a, b]) => [at(a)[0], at(b)[0]].map(Math.round))).toEqual([[50, 400]])
    // Straight up as well, where it never comes nearer to a side.
    expect(beside([10, 0], [10, 50], [10, 100], [card(0, 40, 20, 20)])).toEqual([[0, 0.4], [0.6, 1]])
  })
  it('is the same bow in its pieces', () => {
    const at = bowed(from, side, to)
    const [start, pull, end] = piece(from, side, to, 0.25, 0.75)
    expect([start, end]).toEqual([at(0.25), at(0.75)])
    for (const share of [0.2, 0.5, 0.9]) bowed(start, pull, end)(share).forEach((value, k) => expect(value).toBeCloseTo(at(0.25 + share / 2)[k], 9))
  })
  it('strikes out no name, and its numbers keep off each other', () => {
    const files = { 'a/a.js': "import '../b/b.js'\nimport '../c/c.js'", 'b/b.js': "import '../c/c.js'", 'c/c.js': '' }
    const scene = new Scene(atlasOf(files, {}))
    const size = { width: 700, height: 900 }
    const at = scene.view([''], { x: 0, y: 0, ...size })
    const pen = new SvgPen(size, COLOURS)
    const [bows, numbers] = [[], []]
    const { quadraticCurveTo, fillText } = pen
    let last = null
    pen.moveTo = function (x, y) { last = [x, y]; return SvgPen.prototype.moveTo.call(this, x, y) }
    pen.quadraticCurveTo = function (...way) { if (this.lineWidth > 1) bows.push([last, way.slice(0, 2), way.slice(2)]); return quadraticCurveTo.apply(this, way) }
    pen.fillText = function (text, x, y) { if (this.textAlign === 'center') numbers.push([x, y]); return fillText.call(this, text, x, y) }
    const flow = { steps: [{ to: 'a' }, { from: 'a', to: 'c' }, { from: 'a', to: 'b' }, { from: 'b', to: 'c' }] }
    const painter = new Painter({ width: 0, height: 0 }, pen)
    painter.draw({ scene, at, size, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', marks: new Map(), calm: true, flow: { flow, step: null } } })
    expect(bows.length).toBeGreaterThanOrEqual(3)
    const cards = [...painter.closed.values()]
    expect(cards).toHaveLength(3)
    for (const bow of bows) for (let i = 1; i < 40; i++) {
      const [x, y] = bowed(...bow)(i / 40)
      expect(cards.some((one) => x > one.x + 1 && x < one.x + one.width - 1 && y > one.y + 1 && y < one.y + one.height - 1)).toBe(false)
    }
    expect(numbers).toHaveLength(4)
    for (const [i, [x, y]] of numbers.entries()) for (const [a, b] of numbers.slice(i + 1)) expect(Math.hypot(a - x, b - y)).toBeGreaterThan(18)
  })
})

describe('the dots of a canvas', () => {
  it('are as many as the screen has where the app itself draws the page smaller, as WebKit has it', () => {
    vi.stubGlobal('devicePixelRatio', 2)
    expect(dots()).toBe(2)
    drawnAt({ scale: 0.9 })
    expect(dots()).toBeCloseTo(1.8)
    // An app from before says nothing of it.
    drawnAt({})
    expect(dots()).toBe(2)
    vi.stubGlobal('devicePixelRatio', undefined)
    expect(dots()).toBe(1)
  })
})

describe('taken along', () => {
  const atlas = atlasOf()
  const scene = new Scene(atlas)
  const size = { width: 900, height: 600 }
  const at = scene.view([''], { x: 0, y: 0, ...size })
  const box = (id) => Object.fromEntries(Object.entries(scene.at(id)).map(([key, value]) => [key, value * at.zoom + (at[key] ?? 0)]))
  const studio = { atlas, scene, book: atlas.book, project: { name: 'shop' }, title: 'shop', state: { commit: 'abcdef1234567', now: true }, findings: [], map: { size, colours: COLOURS, stage: { at }, camera: cameraOf(), frame: box }, look: () => ({ picked: [], lit: null, mode: '', marks: new Map(), calm: true }) }
  it('as Mermaid: parts in their layers, systems as stores', () => {
    const said = mermaidOf(studio)
    expect(said).toContain('```mermaid\nflowchart TD\n  subgraph l1["Pages"]\n')
    expect(said).toMatch(/p\d\[\("PostgreSQL"\)\]/)
    const ids = Object.fromEntries([...said.matchAll(/(p\d)[([]+"([^"]+)"/g)].map(([, id, name]) => [name, id]))
    expect(said).toContain(`  ${ids.Site} --> ${ids.core}`)
    expect(said).toContain(`  ${ids.store} --> ${ids.PostgreSQL}`)
  })
  it('as a document', () => {
    const said = architectureOf(studio)
    for (const words of ['# Architecture of shop', 'Read at commit `abcdef1234`, with what was not committed yet.', '- **Site** (`web`). Uses core.', '1. **Pages**', '- Site never uses store: So it is', '- PostgreSQL, from `store/read.js`', '### Buying']) expect(said).toContain(words)
    expect(flowText(studio, atlas.book.flows[0])).toBe('## Buying\n\nBy card\n\n1. **pages**: Opens\n2. pages → **price.js**: Asks (web/pages/cart.js:1)\n')
  })
  it('as SVG that any viewer reads', () => {
    const said = svgOf(studio)
    const page = new DOMParser().parseFromString(said, 'image/svg+xml')
    expect(page.querySelector('parsererror')).toBeNull()
    const words = [...page.querySelectorAll('text')].map((one) => one.textContent)
    for (const name of ['Site', 'core', 'store', 'docs', 'PostgreSQL']) expect(words).toContain(name)
    expect(said).not.toMatch(/NaN|undefined/)
    // Without the bare ground around the map.
    const [width, height] = ['width', 'height'].map((side) => Number(page.documentElement.getAttribute(side)))
    expect([width, height].map(Math.round)).toEqual([Math.min(size.width, Math.ceil(box('').width + 48)), Math.min(size.height, Math.ceil(box('').height + 48))])
    expect(width * height).toBeLessThan(size.width * size.height)
  })
  it('as bytes, for the app takes no text of more than a million letters', async () => {
    const files = []
    const asked = { ...studio, map: { ...studio.map, here: '' }, forge: { ui: { save: (file) => files.push(file) } }, give: (what) => what.run() }
    for (const what of ['svg', 'text']) await save(asked, what)
    expect(files.map((file) => Object.keys(file))).toEqual([['name', 'data'], ['name', 'data']])
    expect(files.map(({ name }) => name)).toEqual(['shop-architecture.svg', 'shop-architecture.md'])
    expect(files.map(({ data }) => new TextDecoder().decode(data))).toEqual([svgOf(studio), architectureOf(studio)])
  })
  it('names what a closed folder holds, the largest first, and how many more there are', () => {
    const files = { 'z.js': '', ...Object.fromEntries(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].map((name, i) => [`app/${name}.js`, 'let a\n'.repeat(20 - i)])) }
    const shut = (atlas, more) => {
      const drawn = new Scene(atlas)
      const pen = new SvgPen(size, COLOURS)
      const words = []
      pen.fillText = (text) => words.push(text)
      new Painter({ width: 0, height: 0 }, pen).draw({ scene: drawn, at: { x: 0, y: 0, zoom: 200 / drawn.at('app').width }, size, scale: 1, colours: COLOURS, look: { ...studio.look(), ...more } })
      expect(words.shift()).toBe('app')
      return words
    }
    expect(shut(atlasOf(files, {}))).toEqual(['one.js', 'two.js', 'three.js', 'four.js', 'five.js', '+4', '9 files · 144 lines', 'z.js'])
    // Of two states what came and went is said first.
    const both = new Atlas({ before: readProject({ ...files, 'app/old.js': '' }), after: readProject({ ...files, 'app/nine.js': 'let b', 'app/new.js': 'let a' }), name: 'shop', book: tidy({}) })
    expect(shut(both, { mode: 'changes', show: 'both' }).slice(0, 3)).toEqual(['new.js', 'old.js', 'nine.js'])
    expect(shut(both, { mode: 'changes', show: 'after' }).slice(0, 2)).toEqual(['new.js', 'nine.js'])
  })
  it('as the goal of a run', () => {
    const on = (more) => ({ atlas, picked: [], road: null, compare: null, ...more })
    expect(goalOf(on({ picked: ['web', 'core/price.js'] }))).toBe('In Site (`web`) and price.js (`core/price.js`): ')
    expect(goalOf(on({ road: { from: 'web', to: 'core' } }))).toBe('In what `web` uses of `core`: ')
    expect(goalOf(on(), { text: 'web and core need each other', one: { mend: ['Cut ', { part: 'web' }, '.'], at: [{ path: 'a.js', line: 3 }, { path: 'a.js', line: 3 }] } })).toBe('Mend this in the architecture, without changing what the program does: web and core need each other. Cut `web`.\n\nWhere:\n- a.js:3')
    // What a run or a branch did is mended where it is: the project may have none of it.
    const mend = { text: 'web now uses store', one: { kind: 'rule', why: 'Pages ask the core.' } }
    expect(startOf(on(), mend)).toEqual({ goal: 'Mend this in the architecture, without changing what the program does: web now uses store. Pages ask the core.' })
    expect(startOf(on({ compare: { title: 'Refunds', run: 'k1', branch: 'forge/r1-integration' } }))).toEqual({ goal: 'After Refunds: ', after: 'k1', branch: 'forge/r1-integration' })
  })
})

describe('words', () => {
  it('set a program’s text apart', () => {
    const lines = inkOf("const a = 'x' // y\n/* two\nlines */ this.const = 12", { id: 'js', comments: 'slashes' })
    expect(lines.map((line) => line.map(([words, what]) => `${what}:${words}`))).toEqual([['word:const', ': a = ', "text:'x'", ': ', 'quiet:// y'], ['quiet:/* two'], ['quiet:lines */', ': ', 'word:this', ':.const = ', 'number:12']])
    expect(inkOf('a\n\nb').map((line) => line.length)).toEqual([1, 0, 1])
  })
  it('say when something was, and what is called', () => {
    const now = 1_800_000_000_000
    expect([10, 600, 7200, 90_000, 400_000].map((s) => ago(now / 1000 - s, now))).toEqual(['just now', '10 min ago', '2 h ago', 'yesterday', '5 days ago'])
    expect(['', 'Architect', 'An AI in a terminal', 'Claude Code'].map(within)).toEqual(['the Architect', 'the Architect', 'an AI in a terminal', 'Claude Code'])
    expect(address('GET /orders/${order.id}?full=1')).toBe('GET /orders/…')
    expect(address('ANY /cart')).toBe('/cart')
  })
  it('list the lines that prove something, a file’s own together, and open them', () => {
    const studio = { atlas: {}, peek: vi.fn(), draw: vi.fn(), whole: vi.fn() }
    const at = document.createElement('div')
    const all = [{ path: 'a/x.js', line: 3, names: ['one'] }, { path: 'a/x.js', line: 9, names: ['two'] }, { path: 'a/x.js', line: 9 }, ...Array.from({ length: 14 }, (_, i) => ({ path: `b/${i}.js`, line: 1 }))]
    render(evidence(studio, all, { side: 'after' }), at)
    const [first] = at.querySelectorAll('li')
    expect(first.textContent.replace(/\s+/g, ' ').trim()).toBe('x.js:3:9 one, two')
    first.querySelector('.line').click()
    expect(studio.peek).toHaveBeenCalledWith({ path: 'a/x.js', line: 3, side: 'after' })
    expect(at.querySelector('.more').textContent).toBe('3 more')
    at.querySelector('.more').click()
    render(evidence(studio, all, { side: 'after' }), at)
    expect([at.querySelectorAll('li').length, at.querySelector('.more')]).toEqual([15, null])
    // The keys of the page go on working.
    command('whole').run(studio)
    expect(studio.whole).toHaveBeenCalled()
  })
  it('have an icon the kit knows', () => {
    const kinds = ['rule', 'cycle', 'system', 'part', 'link', 'moved', 'route', 'table', 'package', 'setting', 'size', 'small']
    for (const kind of kinds) for (const was of ['new', 'gone', 'changed']) expect(ICONS[iconOfChange({ kind, was, tone: 'good' })], `${kind} ${was}`).toBeTruthy()
    for (const one of COMMANDS) if (one.icon) expect(ICONS[one.icon], one.icon).toBeTruthy()
  })
})

describe('the picture of a part', () => {
  const read = vi.fn(async () => new Response(readFileSync('../internal/extensions/kit/lucide.json')))
  beforeAll(() => vi.stubGlobal('fetch', read))
  it('is the one of its sort, until one is chosen, and any that Lucide has', async () => {
    const atlas = atlasOf(FILES, { parts: { web: { icon: 'truck' }, core: { icon: 'lock' }, docs: { icon: 'no-such' } } })
    const drawn = () => ['web', 'core', 'store', 'docs'].map((id) => pictureOf(atlas, id))
    expect(drawn()).toEqual(['monitor', 'lock', 'database', 'book-open'])
    expect(await learn(tidy({ parts: { core: { icon: 'lock' } } }))).toBe(false)
    expect(read).not.toHaveBeenCalled()
    expect(await learn(atlas.book)).toBe(true)
    expect(drawn()).toEqual(['truck', 'lock', 'database', 'book-open'])
    expect(ICONS.truck).toMatch(/^<path/)
    expect(await learn(atlas.book)).toBe(false)
    // The app's own page has only the kit's.
    expect(['web', 'core'].map((id) => plainPictureOf(atlas, id))).toEqual(['monitor', 'lock'])
  })
  it('is found by what it shows', async () => {
    const usual = await look()
    expect(usual).toEqual(expect.arrayContaining(['database', 'shopping-cart', 'mail']))
    expect(usual.every((name) => ICONS[name])).toBe(true)
    expect((await look('money'))[0]).toBeTruthy()
    expect(await look('no such thing anywhere')).toEqual([])
    expect(await known('truck')).toEqual({ there: true, near: [] })
    expect(await known('email')).toMatchObject({ there: false, near: expect.arrayContaining(['mail']) })
  })
})

describe('the search', () => {
  it('goes by what was typed, also while that is not drawn yet', () => {
    const el = document.body.appendChild(document.createElement('div'))
    const studio = { atlas: atlasOf(), picked: [], find: '', view: {}, asked: 0, pick: vi.fn(), draw: () => (studio.asked = 1), now: () => ((studio.asked = 0), parts.draw()) }
    const parts = new Parts(studio, el)
    parts.look('price')
    studio.now()
    expect([...el.querySelectorAll('.hit')].map((key) => key.title)).toEqual(['core/price.js'])
    parts.look('card')
    parts.down(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    expect(document.activeElement.title).toBe('web/parts/card.js')
    parts.look('tax')
    parts.first()
    expect(studio.pick).toHaveBeenCalledWith(['core/tax.js'], { show: true })
    el.remove()
  })
})

describe('the fields one writes in', () => {
  let el
  let fields
  let now // what is kept
  let keep
  let fail
  const draw = () => render(html`${fields.field({ of: 'name', label: 'Name', text: now.name, needed: true, keep: (said) => keep('name', said) })}${fields.field({ of: 'about', label: 'About', rows: 2, text: now.about, keep: (said) => keep('about', said) })}`, el)
  const [name, about] = [() => el.querySelector('input'), () => el.querySelector('textarea')]
  const type = (field, text) => {
    field.focus()
    field.value = text
    field.dispatchEvent(new Event('input'))
  }
  // Leaving a field that was written in, the browser says change and then blur.
  const leave = async (field, { changed = true } = {}) => {
    if (changed) field.dispatchEvent(new Event('change'))
    field.blur()
    await new Promise((done) => setTimeout(done))
  }
  beforeEach(() => {
    el = document.body.appendChild(document.createElement('div'))
    now = { name: 'db', about: '' }
    keep = vi.fn(async (key, said) => (now = { ...now, [key]: said }))
    fail = vi.fn()
    fields = new Fields({ draw, fail })
    draw()
    return () => el.remove()
  })
  it('hold what is typed while the page is drawn anew, and what another wrote where nothing is', async () => {
    type(about(), 'Keeps the ord')
    expect(fields.writing).toBe(true)
    now = { name: 'Storage', about: 'Read from its README' }
    draw()
    expect([name().value, about().value]).toEqual(['Storage', 'Keeps the ord'])
    type(about(), ' Keeps the orders. ')
    await leave(about())
    expect(keep.mock.calls).toEqual([['about', 'Keeps the orders.']])
    expect([fields.writing, about().value]).toEqual([false, 'Keeps the orders.'])
    now = { ...now, about: '' } // taken back
    draw()
    expect(about().value).toBe('')
  })
  it('show it as it was typed until it is kept, also what is typed after that', async () => {
    let written
    keep = vi.fn(() => new Promise((done) => (written = done)))
    type(name(), 'Storage')
    await leave(name())
    draw()
    expect(name().value).toBe('Storage')
    type(name(), 'Storage of')
    now = { ...now, name: 'Storage' }
    written()
    await new Promise((done) => setTimeout(done))
    expect([name().value, fields.writing]).toEqual(['Storage of', true])
  })
  it('hold on to what could not be kept, and try again when one leaves them once more', async () => {
    const works = keep
    const wrong = new Error('The disk is full')
    keep = vi.fn(async () => Promise.reject(wrong))
    type(about(), 'Keeps the orders.')
    await leave(about())
    expect(fail).toHaveBeenCalledWith(wrong)
    expect([about().value, about().hasAttribute('data-unkept'), about().title]).toEqual(['Keeps the orders.', true, 'Not kept yet: go into it and out again to try once more'])
    keep = works
    about().focus()
    await leave(about(), { changed: false })
    expect([now.about, about().hasAttribute('data-unkept'), about().hasAttribute('title')]).toEqual(['Keeps the orders.', false, false])
  })
  it('keep nothing where nothing changed, and leave no name empty', async () => {
    type(name(), ' db ')
    await leave(name())
    type(name(), '')
    await leave(name())
    expect([keep.mock.calls.length, name().value]).toEqual([0, 'db'])
    type(about(), 'x')
    fields.fresh() // another project
    draw()
    expect(about().value).toBe('')
  })
  it('of the form for two versions are not written over when the names of the branches come', async () => {
    let come
    Object.assign(el, { open: vi.fn(), close: vi.fn() })
    const desk = { refs: () => new Promise((done) => (come = () => done([{ name: 'main', about: '' }]))), trunk: async () => ({ name: 'main' }), status: async () => ({ branch: 'feat/carts', files: [] }) }
    const forms = new Forms({ desk, map: { el, size: { width: 800 } } }, el)
    const opened = forms.open('two')
    const [from, to] = el.querySelectorAll('fd-field input')
    from.value = 'v1'
    from.dispatchEvent(new Event('input'))
    come()
    await opened
    expect([from.value, to.value]).toEqual(['v1', 'feat/carts'])
  })
})

describe('what is copied and saved', () => {
  let here // whether the page has the keyboard, at each look
  let keep
  const what = (run) => ({ ready: 'shop.svg is ready', key: 'Save it', icon: 'download', run: vi.fn(run) })
  beforeEach(() => {
    here = [true]
    keep = vi.fn()
    const has = vi.spyOn(document, 'hasFocus').mockImplementation(() => (here.length > 1 ? here.shift() : here[0]))
    return () => has.mockRestore()
  })
  it('comes at once, or when the menu it was asked in has closed', async () => {
    const file = what(async () => 'saved')
    expect(await give(file, keep)).toBe('saved')
    here = [false, false, true]
    expect(await give(file, keep)).toBe('saved')
    expect(keep).not.toHaveBeenCalled()
  })
  it('waits behind a key where the keyboard does not come, and the app is not even asked', async () => {
    here = [false]
    const file = what(async () => {})
    await give(file, keep, 50)
    expect(file.run).not.toHaveBeenCalled()
    expect(keep).toHaveBeenCalledWith(file)
  })
  it('waits behind it too when the app says no, for a press long ago; what else goes wrong is said', async () => {
    const no = (kind) => async () => Promise.reject(Object.assign(new Error('No'), { kind }))
    const late = what(no('permission'))
    await give(late, keep)
    expect(keep).toHaveBeenCalledWith(late)
    await expect(give(what(no('too_large')), keep)).rejects.toThrow('No')
    expect(keep).toHaveBeenCalledTimes(1)
  })
})

describe('keys', () => {
  const key = (name, more = {}) => ({ key: name, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more })
  it('are written one way, and each belongs to one thing', () => {
    expect([chord(key('n', { shiftKey: true })), chord(key('?', { shiftKey: true })), chord(key('Z', { metaKey: true, shiftKey: true })), chord(key('Enter', { shiftKey: true }))]).toEqual(['Shift N', '?', 'Ctrl Shift Z', 'Shift Enter'])
    const all = COMMANDS.map((one) => one.keys).filter(Boolean)
    expect(new Set(all).size).toBe(all.length)
  })
  it('do what they say, or nothing', () => {
    const studio = { atlas: atlasOf(), picked: ['web'], map: { zoomIn: vi.fn(), here: '', beside: () => 'core', firstIn: () => 'web' }, view: {}, attempt: (work) => work(), pick: vi.fn(), escape: () => true }
    expect(press(studio, key('='))).toBe(true)
    expect(studio.map.zoomIn).toHaveBeenCalled()
    expect(press(studio, key('b'))).toBe(false)
    expect(press(studio, key('ArrowRight'))).toBe(true)
    expect(studio.pick).toHaveBeenCalledWith(['core'], { show: true })
    expect(press(studio, key('x'))).toBe(false)
    expect(command('undo').when({ ...studio, readOnly: true })).toBe(false)
  })
  it('are there on a keyboard with other letters, by their places, and by what they write where that says it', () => {
    const run = vi.fn()
    const studio = { atlas: atlasOf(), picked: [], map: { zoomIn: () => run('nearer') }, view: {}, attempt: (work) => work(), set: (view) => run(JSON.stringify(view)), tab: (id) => run(id) }
    const seen = (event) => {
      run.mockClear()
      return [press(studio, event), run.mock.calls[0]?.[0]]
    }
    // Russian, Arabic: the letters say nothing here. French: the digits come with Shift.
    expect(seen(key('е', { code: 'KeyT' }))).toEqual([true, '{"tests":true}'])
    expect(seen(key('ف', { code: 'KeyT' }))).toEqual([true, '{"tests":true}'])
    expect(seen(key('&', { code: 'Digit1' }))).toEqual([true, 'parts'])
    expect(seen(key('é', { code: 'Digit2' }))).toEqual([true, 'changes'])
    // Czech: the key of the 1 writes +, which is a key of its own. Dvorak: a letter is what it says, not where it is.
    expect(seen(key('+', { code: 'Digit1' }))).toEqual([true, 'nearer'])
    expect(seen(key('y', { code: 'KeyT' }))).toEqual([false, undefined])
    expect(seen(key('.', { code: 'KeyE' }))).toEqual([false, undefined])
    expect(seen(key('&', { code: 'Digit7', shiftKey: true }))).toEqual([false, undefined])
  })
  it('take back each step they are pressed for, however quickly, and end when a held one is let go', async () => {
    const { bridge } = fakeBridge()
    const book = await Book.open(bridge)
    const told = []
    const studio = { atlas: atlasOf(), desk: { book }, picked: [], view: {}, attempt: (work) => work(), undo: () => book.undo(), redo: () => book.redo(), tell: (step, word) => told.push(step && `${word} ${step.title}`) }
    const [undo, redo] = [key('z', { ctrlKey: true }), key('Z', { ctrlKey: true, shiftKey: true })]
    // All that waits is written, and told.
    const done = () => book.next(() => {}).then(() => new Promise((next) => setTimeout(next)))
    for (const name of ['A', 'B', 'C', 'D']) void book.change({ title: name, edits: [[['parts', 'web', 'title'], name]] })
    // None of them is written yet, so there is nothing to take back as far as the keys in the header know.
    expect(command('undo').when(studio)).toBe(false)
    expect([undo, undo, redo].map((one) => press(studio, one))).toEqual([true, true, true])
    // The same key again while the last is still at work, because it is held.
    for (let i = 0; i < 20; i++) expect(press(studio, { ...redo, repeat: true })).toBe(true)
    await done()
    expect(told).toEqual(['Undone D', 'Undone C', 'Done again C'])
    expect(book.data.parts.web.title).toBe('C')
    press(studio, { ...redo, repeat: true })
    await done()
    expect([told.at(-1), book.data.parts.web.title]).toEqual(['Done again D', 'D'])
  })
})

describe('what the page is opened for', () => {
  it('is what another page says of it, and nothing that is not of its kind', () => {
    const plain = (wish) => Object.fromEntries(Object.entries(wish).filter(([, value]) => value !== undefined))
    expect(plain(wishOf(null))).toEqual({ parts: [] })
    expect(plain(wishOf({ run: 'k1', task: 'login', branch: 'forge/r1-integration', base: 'main', goal: 'Log in', status: 'done' }))).toEqual({ run: 'k1', task: 'login', branch: 'forge/r1-integration', base: 'main', parts: [] })
    expect(plain(wishOf({ branch: 'feat/x', base: 'main', commit: 'ab12', pull: 7, title: 'Say hi' }))).toEqual({ branch: 'feat/x', base: 'main', commit: 'ab12', pull: 7, title: 'Say hi', parts: [] })
    expect(plain(wishOf({ run: ['k1'], branch: {}, pull: '7', step: -1, title: 'x'.repeat(3000), parts: ['web', 3, {}], road: ['web'], file: 'web/a.js:12' }))).toEqual({ parts: ['web'], file: 'web/a.js:12' })
    expect(plain(wishOf({ part: 'web', road: ['web', 'core'] }))).toEqual({ parts: ['web'], road: ['web', 'core'] })
    expect(plain(wishOf({ way: 'POST /orders', step: 2, reach: true, past: 'ab12', solid: false }))).toEqual({ way: 'POST /orders', step: 2, reach: true, past: 'ab12', solid: false, parts: [] })
    expect(plain(wishOf({ way: 7, reach: false, past: 1, solid: 'yes' }))).toEqual({ parts: [] })
  })
  it('or two versions, called after what they are', () => {
    expect(wishOf({ compare: { from: 'v1', to: 'v2' } }).compare).toEqual({ id: 'two v1 v2', title: 'v2 against v1', icon: 'git-compare', from: 'v1', to: 'v2' })
    expect(wishOf({ compare: { from: 'v1', to: 'v2', direct: true, run: 'k1', title: 'Log in', called: ['main', 'the run'], show: 'after', step: true } }).compare).toEqual({ id: 'two v1 v2', title: 'Log in', icon: 'git-compare', from: 'v1', to: 'v2', direct: true, run: 'k1', called: ['main', 'the run'] })
    expect(wishOf({ compare: { from: 'v1' } }).compare).toBeUndefined()
  })
})

describe('the app’s GitHub', () => {
  const forge = (openers) => ({ ui: { openers: vi.fn(async () => openers), open: vi.fn(async () => ({})) } })
  it('is met where it is on', async () => {
    const on = forge({ openers: [{ id: 'github', title: 'GitHub', icon: 'git-pull-request' }] })
    expect(await meet(on)).toEqual({ github: { id: 'github', title: 'GitHub', icon: 'git-pull-request' } })
    expect(on.ui.openers).toHaveBeenCalledWith({ extension: 'github', panel: 'github' })
    expect([await meet(forge({ openers: [] })), await meet({ ui: { openers: async () => Promise.reject(new Error('no such method')) } })]).toEqual([{}, {}])
  })
  it('goes on with a branch: to its pull request, or to a new one with what the comparison says', async () => {
    const branch = { from: 'main', to: 'feat/x', branch: 'feat/x', base: 'main' }
    expect([pullOf(branch), pullOf({ ...branch, pull: 7 })]).toEqual([{ branch: 'feat/x', base: 'main' }, { branch: 'feat/x', base: 'main', pull: 7 }])
    // One commit of it, files that are not committed, and two versions of no branch have none.
    expect([pullOf({ ...branch, step: true }), pullOf({ ...branch, now: true }), pullOf({ from: 'v1', to: 'v2' }), pullOf(undefined)]).toEqual([null, null, null, null])
    const app = forge({ openers: [] })
    await toPull(app, pullOf({ ...branch, pull: 7 }), {})
    await toPull(app, pullOf(branch), { run: 'k1', title: 'Log in' })
    await toNewPull(app, pullOf(branch), { title: 'Log in\nwith a key', body: 'New part **auth**' })
    expect(app.ui.open.mock.calls.map(([asked]) => asked)).toEqual([
      { extension: 'github', panel: 'github', context: { pr: 7 } },
      { extension: 'github', panel: 'github', context: { run: 'k1', branch: 'feat/x', base: 'main', goal: 'Log in' } },
      { extension: 'github', panel: 'github', context: { newPull: { title: 'Log in', body: 'New part **auth**', branch: 'feat/x', base: 'main' } } },
    ])
    // The branch's one commit names it, or its own name in words.
    app.ui.open.mockClear()
    const gifts = { branch: 'feat/gift-cards', base: 'main' }
    await toNewPull(app, gifts, { title: 'feat/gift-cards', commits: ['Gift cards at the till'], body: '' })
    await toNewPull(app, gifts, { title: 'feat/gift-cards', commits: ['One', 'Two'], body: '' })
    expect(app.ui.open.mock.calls.map(([asked]) => asked.context.newPull.title)).toEqual(['Gift cards at the till', 'Gift cards'])
  })
})

describe('what an AI does on the open map', () => {
  let studio
  let theirs
  let fits
  beforeEach(() => {
    vi.useFakeTimers()
    fits = true
    const el = document.createElement('div')
    studio = { project: { id: 'p1' }, desk: { reread: vi.fn(async () => true) }, use: vi.fn(), draw: vi.fn(), map: { el }, fields: { writing: false }, attempt: (work) => work() }
    theirs = new Theirs(studio, { go: vi.fn(async () => {}), fits: () => fits, seen: vi.fn() })
    return () => vi.useRealTimers()
  })
  const line = () => {
    const at = document.createElement('div')
    render(theirs.line(), at)
    return at
  }
  const done = (more) => theirs.take({ project: 'p1', by: 'Architect', title: 'described web', where: { parts: ['web'] }, ...more })
  it('is told for a while, and the map goes along', async () => {
    await done()
    expect(studio.use).toHaveBeenCalled()
    expect(theirs.go).toHaveBeenCalledWith({ parts: ['web'] })
    expect(line().textContent).toContain('Architect described web')
    expect(line().querySelector('.fd-key')).toBeNull()
    vi.advanceTimersByTime(12_000)
    expect(line().textContent.trim()).toBe('')
  })
  it('gives way to what the person takes back, which is told for a moment', async () => {
    await done()
    theirs.say('Undone: Name a part', 'undo')
    expect([line().textContent.trim(), line().querySelector('fd-icon').getAttribute('name')]).toEqual(['Undone: Name a part', 'undo'])
    vi.advanceTimersByTime(4000)
    expect(line().textContent.trim()).toBe('')
  })
  it('waits with a key while a hand is on the map, or somebody is in the middle of a word', async () => {
    studio.fields.writing = true
    await done()
    expect(theirs.go).not.toHaveBeenCalled()
    studio.fields.writing = false
    studio.map.el.dispatchEvent(new Event('pointerdown'))
    await done()
    expect(theirs.go).not.toHaveBeenCalled()
    line().querySelector('.fd-key').click()
    expect(theirs.go).toHaveBeenCalledWith({ parts: ['web'] })
    expect(line().querySelector('.fd-key')).toBeNull()
    expect(line().textContent).toContain('described web')
  })
  it('keeps a file ready behind a key, however long, and gives it once', () => {
    const run = vi.fn()
    theirs.keep({ ready: 'shop.svg is ready', key: 'Save it', icon: 'download', run })
    vi.advanceTimersByTime(60_000)
    expect([line().querySelector('span').textContent, line().querySelector('.fd-key').textContent]).toEqual(['shop.svg is ready', 'Save it'])
    const key = line().querySelector('.fd-key')
    key.click()
    key.click()
    expect(run).toHaveBeenCalledTimes(1)
    expect(line().textContent.trim()).toBe('')
  })
  it('leaves what waits for the person there, until it is taken up or closed', () => {
    theirs.offer('Ship it goes against the architecture', { run: 'k1' }, 'rocket')
    vi.advanceTimersByTime(60_000)
    const key = line().querySelector('.fd-key')
    key.click()
    key.click()
    expect(theirs.go).toHaveBeenCalledTimes(1)
    expect(theirs.go).toHaveBeenCalledWith({ run: 'k1' })
    expect(theirs.told).toBeNull()
    theirs.offer('Ship it goes against the architecture', { run: 'k1' }, 'rocket')
    line().querySelector('[aria-label="Close"]').click()
    expect(theirs.told).toBeNull()
  })
  it('is answered when it asks, by a page it fits', async () => {
    await done({ ask: 'a1', title: '' })
    expect(theirs.seen).toHaveBeenCalledWith('a1')
    expect(theirs.told).toBeNull()
    fits = false
    await done({ ask: 'a2' })
    expect(theirs.seen).toHaveBeenCalledTimes(1)
    await done({ project: 'p2' })
    expect(theirs.told).toBeNull()
  })
})
