// Folders with more in them than one can look over: who stands together there and what they are called, which of the
// many roads are drawn, how the map lays them out, and what the page does with a group.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from '../../../internal/extensions/kit/html.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { crowded, groupsOf, nowIn, wordsIn } from '../../../internal/extensions/builtin/architecture/map/crowds.js'
import { layered } from '../../../internal/extensions/builtin/architecture/map/layered.js'
import { labelOf, refOf, titleOf } from '../../../internal/extensions/builtin/architecture/map/names.js'
import { trunksOf } from '../../../internal/extensions/builtin/architecture/map/trunks.js'
import { cameraOf } from '../../../internal/extensions/builtin/architecture/view/camera.js'
import { command } from '../../../internal/extensions/builtin/architecture/view/commands.js'
import { Flows } from '../../../internal/extensions/builtin/architecture/view/flows.js'
import { together } from '../../../internal/extensions/builtin/architecture/view/group.js'
import { heightsOf } from '../../../internal/extensions/builtin/architecture/view/heights.js'
import { Inspector } from '../../../internal/extensions/builtin/architecture/view/inspector.js'
import { place } from '../../../internal/extensions/builtin/architecture/view/layout.js'
import { MapView } from '../../../internal/extensions/builtin/architecture/view/map.js'
import { menuOf } from '../../../internal/extensions/builtin/architecture/view/menu.js'
import { strip, wayOf } from '../../../internal/extensions/builtin/architecture/view/over.js'
import { factsOf, Painter, shows } from '../../../internal/extensions/builtin/architecture/view/paint.js'
import { SvgPen } from '../../../internal/extensions/builtin/architecture/view/pen.js'
import { Scene } from '../../../internal/extensions/builtin/architecture/view/scene.js'
import { Solid } from '../../../internal/extensions/builtin/architecture/view/solid.js'
import { Studio } from '../../../internal/extensions/builtin/architecture/view/studio.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { readProject } from './read-project.js'

const WORDS = ['lamp', 'stone', 'river', 'cloud', 'bridge', 'garden', 'winter', 'copper', 'thread', 'marble', 'harbor', 'meadow', 'lantern', 'pepper', 'saddle', 'violet']
// ring has some files use the first four of them, and what everybody uses.
const ring = (names, common, more = {}) => Object.fromEntries(names.map((name, i) => [`core/${name}.js`, `${[...[0, 1, 2].map((n) => names[(i + n) % 4]), ...common, ...(more[name] ?? [])].filter((one) => one !== name).map((one, n) => `import { a${n} } from './${one}.js'`).join('\n')}\n${'let a\n'.repeat(i ? 3 : 90)}`]))
const mail = WORDS.map((word) => `mail-${word}`)
const all = ['log', 'text', 'time']
const sends = (files) => ({ ...files, 'core/mail-lamp.js': `${files['core/mail-lamp.js']}export function send(to) {\n  return post(to)\n}\n\nfunction post(to) {\n  return to\n}\n` })
// Two kinds of work, three files all use, and four that have nothing to do with the rest; beside them a small folder.
const crowd = () => ({
  ...ring(WORDS, all),
  ...sends(ring(mail, all)),
  ...ring(['alpha', 'beta', 'gamma', 'delta', 'omega', 'sigma', 'kappa', 'theta', 'zeta', 'iota', 'rho', 'tau'], all, { alpha: ['mail-stone'], rho: ['mail-stone', 'mail-lamp'] }),
  ...Object.fromEntries(all.map((name) => [`core/${name}.js`, 'export const a = 1\n'])),
  ...Object.fromEntries(['east', 'west', 'north', 'south'].map((name) => [`core/${name}.js`, 'export const a = 1\n'])),
  'web/page.js': "import { a } from '../core/lamp.js'\nimport { b } from './view.js'\n",
  'web/view.js': "import { a } from '../core/mail-stone.js'\n",
  'docs/build.js': 'let a\n',
  'docs/serve.js': "import './build.js'\n",
})
const atlasOf = (files = crowd(), more = {}) => new Atlas({ after: readProject(files), name: 'shop', ...more })
const namesIn = (atlas, id) => atlas.get(id).parts.map((one) => labelOf(atlas, one))

describe('who stands together', () => {
  it('are those that use each other, apart from what all use and from what uses nothing', () => {
    const atlas = atlasOf()
    const groups = groupsOf(atlas, 'core')
    expect(groups.map(({ ids, title }) => [title, ids.length]).sort()).toEqual([['', 12], ['', 16], ['', 16], ['all', 3], ['alone', 4]])
    const of = (id) => groups.find(({ ids }) => ids.includes(id))
    expect(of('core/mail-lamp.js').ids.every((id) => id.startsWith('core/mail-'))).toBe(true)
    expect(of('core/lamp.js').ids).toEqual(expect.arrayContaining(['core/stone.js', 'core/violet.js']))
    expect(of('core/log.js').title).toBe('all')
    expect(of('core/east.js').ids).toHaveLength(4)
  })
  it('are the same each time, in whatever order the files come', () => {
    const files = Object.entries(crowd())
    const ids = (some) => groupsOf(atlasOf(Object.fromEntries(some)), 'core').map((group) => [...group.ids].sort().join()).sort()
    expect(ids(files)).toEqual(ids([...files].reverse()))
  })
  it('leave a folder as it is that one can look over, and one whose parts have nothing to do with each other', () => {
    const few = Object.fromEntries(Object.entries(crowd()).filter(([path]) => !path.startsWith('core/mail-')))
    expect(groupsOf(atlasOf(few), 'core')).toBeNull()
    const loose = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`page${i}.js`, i % 9 ? '' : "import './page1.js'"]))
    expect(groupsOf(atlasOf(loose), '')).toBeNull()
    const atlas = atlasOf(few)
    expect(crowded(atlas)).toBe(atlas)
  })
  it('take a file and its header for one', () => {
    const files = {}
    const others = WORDS.map((word) => `un${word}`)
    for (const [i, word] of [...WORDS, ...others].entries()) {
      const near = i < 16 ? WORDS : others
      files[`${word}.c`] = `#include "${word}.h"\n#include "${near[i % 4]}.h"\n#include "${near[(i + 1) % 4]}.h"\n`
      files[`${word}.h`] = 'int a;\n'
    }
    const groups = groupsOf(atlasOf(files), '')
    expect(groups.length).toBeGreaterThan(1)
    for (const { ids } of groups) for (const id of ids) expect(ids).toContain(id.endsWith('.c') ? id.replace(/c$/, 'h') : id.replace(/h$/, 'c'))
  })
  it('knows the words of a name', () => {
    expect(['forge-run_plan.py', 'CartPanel.tsx', 'core/deep/HTTPServer2.go', '.env'].map(wordsIn)).toEqual([['forge', 'run', 'plan'], ['cart', 'panel'], ['httpserver2'], ['env']])
  })
})

describe('the map of a crowded folder', () => {
  it('has a part for each group, between the folder and those in it', () => {
    const atlas = atlasOf()
    const map = crowded(atlas)
    expect(crowded(atlas)).toBe(map)
    expect(namesIn(map, 'core').sort()).toEqual(['On their own', 'Used all over', 'alpha, beta, delta', 'lamp, cloud, river', 'mail'])
    const id = map.get('core/mail-lamp.js').over
    const group = map.get(id)
    expect(group).toMatchObject({ kind: 'folder', group: true, over: 'core', path: 'core', name: 'mail', files: 16, deep: 2 })
    expect(group.lines).toBe(group.parts.reduce((sum, one) => sum + atlas.get(one).lines, 0))
    expect([map.chain('core/mail-lamp.js'), atlas.chain('core/mail-lamp.js')]).toEqual([['', 'core', id, 'core/mail-lamp.js'], ['', 'core', 'core/mail-lamp.js']])
    // The folder itself is as it was.
    expect(atlas.get('core').parts).toHaveLength(51)
    expect([map.get('core').files, map.get('core').parts.length]).toEqual([51, 5])
    // Roads between two groups are the sum of those between the files in them.
    const roads = map.inside('core').roads
    const both = roads.find((road) => labelOf(map, road.from).startsWith('alpha') && road.to === id)
    expect(both.links.map((link) => `${link.from} ${link.to}`).sort()).toEqual(['core/alpha.js core/mail-stone.js', 'core/rho.js core/mail-lamp.js', 'core/rho.js core/mail-stone.js'])
    expect(map.inside(id).roads.every((road) => road.from.startsWith('core/mail-') && road.to.startsWith('core/mail-'))).toBe(true)
  })
  it('knows its groups wherever one asks, and what stands there when they are gone', () => {
    const atlas = atlasOf()
    const map = crowded(atlas)
    const id = map.get('core/mail-lamp.js').over
    // The atlas of the state itself knows of them too: what one picked is asked for there.
    expect([atlas.get(id).name, atlas.at(id)]).toEqual(['mail', id])
    expect([atlas.holds(id, 'core/mail-stone.js'), atlas.holds('core', id), atlas.holds(id, 'core/lamp.js')]).toEqual([true, true, false])
    expect([map.standing(id), map.standing('core/lamp.js')]).toEqual([[id], ['core/lamp.js']])
    expect(atlas.standing(id).sort()).toEqual([...atlas.get(id).parts].sort())
    expect(atlas.linksOf(id, 'from').every((link) => link.from.startsWith('core/mail-') && !link.to.startsWith('core/mail-'))).toBe(true)
    expect(atlas.under(id)).toHaveLength(16)

    expect([nowIn(map, id), nowIn(map, 'core/lamp.js')]).toEqual([id, 'core/lamp.js'])
    expect(nowIn(atlas, id)).toBe('core')
    // With one file less the group has another id, and is found by the part that leads it.
    const files = crowd()
    delete files['core/mail-saddle.js']
    const later = crowded(atlasOf(files))
    const now = nowIn(later, id)
    expect([now !== id, later.get(now).name, later.get(now).parts.length]).toEqual([true, 'mail', 15])
    expect(nowIn(later, 'core/~gone.js~1abc')).toBeNull()
  })
  it('has the groups of another map, each with those of it that are here', () => {
    const like = crowded(atlasOf())
    const less = atlasOf(Object.fromEntries(Object.entries(crowd()).filter(([path]) => !/core\/(?:lamp|stone|river|mail-.*)\.js/.test(path))))
    const atlas = crowded(less, like)
    const groups = atlas.get('core').parts.map((id) => atlas.get(id)).filter(({ group }) => group)
    expect(groups.map(({ id }) => id).every((id) => like.parts.has(id))).toBe(true)
    // One group is gone with all in it, and what the others lead with is there.
    expect([groups.length, like.get('core').parts.length]).toEqual([4, 5])
    for (const { first, parts } of groups) expect([...first].sort()).toEqual([...parts].sort())
  })
  it('calls a group by the word its parts share, or by those the others in it use the most', () => {
    const atlas = atlasOf()
    const map = crowded(atlas)
    const groups = map.get('core').parts.map((id) => map.get(id))
    const byName = (start) => groups.find(({ name }) => name.startsWith(start))
    expect(byName('lamp').first[0]).toBe('core/lamp.js')
    expect([byName('lamp').short, byName('mail').short, byName('Used').short]).toEqual(['lamp +15', 'mail', 'Used all over'])
    // rest are those the name does not say, the most used first.
    expect(byName('lamp').rest).toHaveLength(13)
    expect(byName('Used').rest.map((id) => labelOf(map, id)).sort()).toEqual(['log.js', 'text.js', 'time.js'])
    expect([titleOf(atlas, byName('mail').id), refOf(atlas, byName('Used').id)]).toEqual(['mail', '`core/log.js`, `core/text.js`, `core/time.js`'])
    expect(refOf(atlas, byName('mail').id)).toMatch(/^`core\/mail-lamp\.js`, .* and 11 more in `core` that stand together$/)
  })
  it('stands beside the layers too, but not in their place', () => {
    const book = tidy({ layers: [{ title: 'Web', parts: ['web'] }, { title: 'Core', parts: ['core'] }] })
    const atlas = atlasOf(crowd(), { book })
    const scene = new Scene(atlas, { layers: true })
    expect(scene.atlas.root.parts.sort()).toEqual(['core', 'docs', 'web'])
    expect(scene.atlas.get('core').parts).toHaveLength(5)
    // The project itself is never parted while it stands in its layers.
    const flat = Object.fromEntries(Object.entries(crowd()).filter(([path]) => path.startsWith('core/')).map(([path, text]) => [path.replace('core/', ''), text]))
    const wide = atlasOf(flat, { book: tidy({ layers: [{ title: 'Core', parts: ['lamp.js'] }] }) })
    expect(crowded(wide).root.parts.length).toBeLessThan(10)
    expect(crowded(layered(wide)).root.parts.length).toBeGreaterThan(50)
  })
})

describe('the main roads', () => {
  const of = (atlas, id = '') => {
    const main = trunksOf(atlas, id)
    return main && atlas.inside(id).roads.filter((road) => main.has(road.id)).map(({ from, to }) => `${from} ${to}`).sort()
  }
  // Ten files that all use each other, the first of them the most.
  const knot = (n = 10) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}.js`, Array.from({ length: n }, (_, j) => (i === j ? '' : `import { ${Array.from({ length: 1 }, () => 'a').join()} } from './f${j}.js'\n${j === (i + 1) % n ? `import { b } from './f${j}.js'\nimport { c } from './f${j}.js'\nimport { d } from './f${j}.js'\n` : ''}`)).join('')]))

  it('are all of them where one can follow them', () => {
    expect(trunksOf(atlasOf(knot(5)), '')).toBeNull()
    expect(trunksOf(atlasOf(), 'web')).toBeNull()
  })
  it('are those that are more of what one of their ends uses than chance would have it', () => {
    const atlas = atlasOf(knot())
    expect(atlas.inside('').roads).toHaveLength(90)
    expect(of(atlas)).toEqual(Array.from({ length: 10 }, (_, i) => `f${i}.js f${(i + 1) % 10}.js`).sort())
  })
  it('leave each part at least the one it leans on most, and the one that leans most on it', () => {
    const files = crowd()
    const atlas = crowded(atlasOf({ ...files, ...Object.fromEntries(WORDS.map((word, i) => [`core/${word}.js`, `${files[`core/${word}.js`]}import './mail-${WORDS[(i + 3) % 16]}.js'\nimport './mail-${WORDS[(i + 7) % 16]}.js'\n`])) }))
    const id = atlas.get('core/mail-saddle.js').over
    const main = trunksOf(atlas, id)
    const { roads } = atlas.inside(id)
    expect([roads.length > 24, main.size < roads.length]).toEqual([true, true])
    for (const end of ['from', 'to']) for (const part of new Set(roads.map((road) => road[end]))) expect(roads.some((road) => road[end] === part && main.has(road.id))).toBe(true)
  })
})

describe('the room for them', () => {
  const card = (id, more = {}) => ({ id, width: 100, height: 40, ...more })
  const crosses = ({ points }, box) => points.some(([x1, y1], i) => {
    const next = points[i + 1]
    return next && Math.abs(x1 - next[0]) < 0.5 && x1 > box.x && x1 < box.x + box.width && Math.min(y1, next[1]) < box.y + box.height && Math.max(y1, next[1]) > box.y
  })
  const chain = ['a', 'b', 'c', 'd', 'e'].map((id) => card(id))
  const roads = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'e']].map(([from, to]) => ({ id: `${from}${to}`, from, to, weight: 1 }))

  it('moves nothing for a road that only shows when one looks for it, and leads it past the parts between', () => {
    const plain = place(chain, roads, { aspect: 0.2 })
    const more = place(chain, roads, { aspect: 0.2, aside: [{ id: 'ae', from: 'a', to: 'e' }, { id: 'db', from: 'd', to: 'b' }, { id: 'xx', from: 'a', to: 'gone' }] })
    expect(more.boxes).toEqual(plain.boxes)
    expect([...more.roads.keys()]).toEqual(['ab', 'bc', 'cd', 'de', 'ae', 'db'])
    for (const id of ['b', 'c', 'd']) expect(crosses(more.roads.get('ae'), more.boxes.get(id))).toBe(false)
    expect([more.roads.get('ae').up, more.roads.get('db').up]).toEqual([false, true])
    const [first, last] = [more.roads.get('ae').points[0], more.roads.get('ae').points.at(-1)]
    const [a, e] = [more.boxes.get('a'), more.boxes.get('e')]
    expect([first[1], last]).toEqual([a.y + a.height, [e.x + e.width / 2, e.y]])
  })
  it('joins two of one row at their sides, and under those between them', () => {
    const wide = place([card('a'), card('b'), card('c'), card('z')], [['a', 'z'], ['b', 'z'], ['c', 'z']].map(([from, to]) => ({ id: from + to, from, to, weight: 1 })), { aspect: 8, aside: [{ id: 'ab', from: 'a', to: 'b' }, { id: 'ca', from: 'c', to: 'a' }] })
    const row = ['a', 'b', 'c'].sort((one, two) => wide.boxes.get(one).x - wide.boxes.get(two).x)
    const beside = (one, two) => Math.abs(row.indexOf(one) - row.indexOf(two)) === 1
    expect(['ab', 'ca'].map((id) => !!wide.roads.get(id).side)).toEqual([beside('a', 'b'), beside('a', 'c')])
    expect(['ab', 'ca'].map((id) => !!wide.roads.get(id).under)).toEqual([!beside('a', 'b'), !beside('a', 'c')])
  })
  it('lays what all use under the rest, as wide as that stands and in its own shape', () => {
    const items = [...chain, card('base', { width: 120, height: 20, base: true })]
    const out = place(items, [...roads, { id: 'abase', from: 'a', to: 'base', weight: 1 }], { aspect: 1.5 })
    const base = out.boxes.get('base')
    const others = chain.map(({ id }) => out.boxes.get(id))
    expect([base.x, base.width, base.width / base.height]).toEqual([0, out.width, 6])
    for (const box of others) expect([box.y + box.height < base.y, box.x >= 0, box.x + box.width <= out.width]).toEqual([true, true, true])
    expect(out.height).toBe(base.y + base.height)
    expect(out.roads.get('abase').points.at(-1)).toEqual([base.width / 2, base.y])
    // One that is wider than all the rest has them in the middle over it.
    const wide = place([card('a'), card('base', { width: 500, height: 60, base: true })], [])
    expect([wide.boxes.get('a').x, wide.boxes.get('base').width]).toEqual([200, 500])
  })
})

// What a canvas gives, and jsdom lacks: the width of words, a colour's parts, shapes.
const canvas = () => {
  HTMLCanvasElement.prototype.getContext = () => ({ measureText: (text) => ({ width: text.length * 6 }), clearRect() {}, fillRect() {}, getImageData: () => ({ data: [40, 50, 60, 255] }) })
  vi.stubGlobal('Path2D', class { addPath() {} moveTo() {} lineTo() {} arc() {} ellipse() {} roundRect() {} closePath() {} })
}
const COLOURS = { dark: true, sans: 'sans-serif', mono: 'monospace', ...Object.fromEntries('desk module module2 key field rule rule2 strong ink ink2 muted green amber red add addInk del delInk warnInk chart1 chart2 chart3 chart4 chart5 chart6 ground road street uses used usesInk usedInk newLine goneLine stageLine'.split(' ').map((name, i) => [name, `#${String(100000 + i * 7919).slice(0, 6)}`])) }
const SIZE = { width: 1200, height: 800 }

describe('the picture of a crowded folder', () => {
  beforeAll(canvas)
  afterAll(() => vi.unstubAllGlobals())
  // Everybody uses a few of those around them: too many roads to draw them all.
  const files = crowd()
  const busy = () => ({ ...files, ...Object.fromEntries(mail.map((name, i) => [`core/${name}.js`, `${files[`core/${name}.js`]}${[1, 2, 3, 5].map((n) => `import './${mail[(i + n) % 16]}.js'\n`).join('')}import './${WORDS[i]}.js'\n`])) })
  const drawn = (atlas, id, { look = {}, solid = false, groups = true, near = id } = {}) => {
    const scene = new Scene(atlas, { groups })
    const map = scene.inside(id)
    const pen = new SvgPen(SIZE, COLOURS)
    const words = []
    const { fillText } = pen
    pen.fillText = (...all) => { words.push(all[0]); return fillText.apply(pen, all) }
    const camera = solid ? cameraOf({ yaw: 0.6, tilt: 0.9 }) : cameraOf()
    const painter = new (solid ? Solid : Painter)({ width: 0, height: 0 }, pen)
    painter.draw({ scene, camera, at: scene.view([near], { x: 0, y: 0, ...SIZE }, camera), size: SIZE, scale: 1, colours: COLOURS, look: { picked: [], lit: null, mode: '', calm: true, heights: heightsOf(scene.atlas, 'lines'), ...look } })
    expect(pen.text()).not.toMatch(/NaN|undefined/)
    return { scene, map, painter, words, roads: map.own.size, seen: [...map.own.values()].filter((road) => painter.draws(map, road)) }
  }
  it('has the names of its groups, and of the first in them', () => {
    const { words } = drawn(atlasOf(), 'core')
    for (const name of ['mail', 'On their own', 'Used all over']) expect(words).toContain(name)
    expect(words.some((word) => word.startsWith('lamp, cloud'))).toBe(true)
    expect(words).toEqual(expect.arrayContaining(['log.js', 'text.js', 'time.js', 'mail-lamp.js']))
    expect(words).toEqual(expect.arrayContaining([expect.stringMatching(/^51 files · \d+ lines$/), '4 files · 4 lines']))
  })
  it('goes over into the one without groups and back, flat and standing up', () => {
    const atlas = atlasOf()
    const { id } = crowded(atlas).get(crowded(atlas).get('core/mail-lamp.js').over)
    for (const solid of [false, true]) {
      for (const groups of [true, false]) {
        // Both maps know the groups by their names, the one without them has no place for them.
        const from = new Scene(atlas, { groups: !groups })
        expect([from.atlas.get(id).group, from.holds(id)]).toEqual([true, !groups])
        for (const t of [0.4, 1]) expect(drawn(atlas, 'core', { solid, groups, near: id, look: { morph: { from, t } } }).words).toContain('mail-lamp.js')
      }
    }
  })
  it('has the main roads of a group, and every one when one asks for them', () => {
    const atlas = atlasOf(busy())
    const { id } = crowded(atlas).get(crowded(atlas).get('core/mail-lamp.js').over)
    const main = drawn(atlas, id)
    expect([main.roads > 24, main.seen.length, main.map.main.size]).toEqual([true, main.map.main.size, main.seen.length])
    expect(main.words.some((word) => word.endsWith(`${main.seen.length} of ${main.roads} roads`))).toBe(true)
    expect(drawn(atlas, id, { look: { every: true } }).seen).toHaveLength(main.roads)
    // One that is no main road shows when it is looked at.
    const other = [...main.map.own.values()].find((road) => !main.map.main.has(road.id))
    const lit = { uses: new Set(other.links), used: new Set(), far: new Map(), kept: new Map(), parts: new Set([other.from, other.to]), whole: new Set([other.from]), dims: true }
    expect(drawn(atlas, id, { look: { lit } }).seen).toContain(other)
    expect(drawn(atlas, id, { look: { road: { over: id, id: other.id } } }).seen).toHaveLength(main.seen.length + 1)
    // And when it came, or went.
    const before = busy()
    before[other.from] = before[other.from].split('\n').filter((line) => !line.includes(`'./${other.to.replace('core/', '')}'`)).join('\n')
    const both = drawn(new Atlas({ before: readProject(before), after: readProject(busy()), name: 'shop' }), 'core', { look: { mode: 'changes', show: 'both' } })
    const within = both.scene.inside(both.scene.atlas.get(other.from).over)
    expect(within.own.get(other.id).was).toBe('new')
    expect([both.painter.draws(within, within.own.get(other.id)), within.main.has(other.id)]).toEqual([true, false])
  })
  it('names them on the map that stands up too, those that all use on their wide roof', () => {
    const { words } = drawn(atlasOf(), 'core', { solid: true })
    for (const name of ['mail', 'On their own', 'Used all over']) expect(words).toContain(name)
    expect(words.join(' ').match(/\b(log|text|time)\.js\b/g).sort()).toEqual(['log.js', 'text.js', 'time.js'])
  })
  it('says in few words how much of a part changed', () => {
    const part = { kind: 'folder', files: 16, lines: 1200, changed: 5, more: 40, less: 3, count: { new: 2, gone: 0 } }
    expect(factsOf(part, '')).toBe('16 files · 1.2k lines')
    expect(factsOf(part, '', true)).toBe('16 files')
    expect(factsOf(part, 'changes')).toBe('2 new · 3 changed')
    expect(factsOf(part, 'changes', true)).toBe('5 changed')
    expect(factsOf({ ...part, changed: 2 }, 'changes', true)).toBe('2 new')
  })
  it('opens its folders early in the film of a life, but not before one can tell what is in them', () => {
    const scene = new Scene(atlasOf())
    const part = scene.atlas.get('core')
    const box = scene.at('core')
    const at = (zoom) => ({ width: box.width * zoom, height: box.height * zoom })
    const opensAt = (near) => Array.from({ length: 60 }, (_, i) => 0.05 * (i + 1)).find((zoom) => shows(scene, part, at(zoom), box.scale * zoom, 1, near))
    expect(opensAt(0.4)).toBeLessThan(opensAt(1))
    // What is in this one is so small on its card that it opens no sooner than one can see it.
    const zoom = opensAt(0.01)
    expect(zoom * box.scale * scene.hold('core', scene.inside('').boxes.get('core')).scale).toBeGreaterThanOrEqual(0.11)
  })
})

describe('the page over a crowded folder', () => {
  let repo
  let studio
  let el
  beforeAll(() => {
    canvas()
    repo = tinyRepo()
    repo.commit(crowd())
  }, 30_000)
  afterAll(() => repo.end())
  beforeEach(async () => {
    canvas()
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {} }))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    const { bridge } = fakeBridge()
    const forge = { ...bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, ui: { ...bridge.ui, copy: vi.fn(async () => {}), toast: vi.fn(async () => {}) } }
    studio = new Studio(forge, { paint: () => {} })
    const view = document.createElement('div')
    Object.defineProperties(view, { clientWidth: { value: SIZE.width }, clientHeight: { value: SIZE.height } })
    studio.map = new MapView(view, { look: () => studio.look() })
    studio.map.now = () => {} // nothing is painted here
    await studio.open({ id: 'p1', name: 'shop' })
    studio.whole()
    el = document.createElement('div')
  })
  afterEach(() => {
    studio.clear()
    vi.unstubAllGlobals()
  })
  const group = (id) => studio.scene.atlas.get(id).over
  const pane = () => {
    new Inspector(studio, el).draw()
    return el.textContent.replace(/\s+/g, ' ')
  }

  it('says of a group what it is, who is in it and what it has to do with the others', () => {
    studio.pick([group('core/mail-lamp.js')])
    const said = pane()
    for (const words of ['mail', '16 of the 51 parts of core', 'They have more to do with each other than with the rest of core.', '16 files']) expect(said).toContain(words)
    const rows = [...el.querySelectorAll('.fd-section')].map((one) => [one.querySelector('summary').textContent.replace(/[\s\d]+$/, '').trim(), one])
    expect(rows.map(([title]) => title)).toEqual(['In it', 'Uses', 'Used by'])
    expect(rows[1][1].textContent).toContain('Used all over')
    expect(rows[2][1].textContent).toContain('alpha, beta, delta')
    // It has no name, layer or note of its own to write.
    expect(el.querySelector('fd-select, textarea, input')).toBeNull()
    studio.pick([group('core/log.js')])
    expect(pane()).toContain('Many of the other parts of core use them.')
    studio.pick([group('core/east.js')])
    expect(pane()).toContain('They have nothing to do with the other parts of core')
  })
  it('says of a road between two groups who uses whom, and goes to the road one presses', () => {
    studio.pickRoad(group('core/alpha.js'), group('core/mail-lamp.js'))
    const said = pane()
    expect(said).toContain('Who uses whom')
    const rows = [...el.querySelectorAll('.use')].filter((row) => row.textContent.includes('→'))
    expect(rows.map((row) => row.querySelector('span').textContent).sort()).toEqual(['alpha.js → mail-stone.js', 'rho.js → mail-lamp.js', 'rho.js → mail-stone.js'])
    // No rule can be made of what only the map puts together.
    expect(said).not.toContain('Never allow it')
    rows.find((row) => row.textContent.includes('rho.js → mail-lamp.js')).click()
    expect(studio.road).toEqual({ from: 'core/rho.js', to: 'core/mail-lamp.js' })
    expect(pane()).toContain('Never allow it')
  })
  it('goes out of a part into its group, then into the folder', () => {
    const out = command('out')
    studio.pick(['core/mail-lamp.js'])
    expect(out.when(studio)).toBe(true)
    out.run(studio)
    expect(studio.picked).toEqual([group('core/mail-lamp.js')])
    out.run(studio)
    expect(studio.picked).toEqual(['core'])
    out.run(studio)
    expect([studio.picked, studio.map.here]).toEqual([[], ''])
    // The way there has the group as one step more.
    studio.map.fit(group('core/mail-lamp.js'))
    render(wayOf(studio), el)
    expect([...el.querySelectorAll('li')].map((one) => one.textContent.trim())).toEqual(['shop', 'core', 'mail'])
    expect(el.querySelector('[aria-current]').title).toBe('')
  })
  it('keeps what one picked when the groups go, and has them back', () => {
    const [groups, id] = [command('groups'), group('core/mail-lamp.js')]
    expect(groups.on(studio)).toBe(true)
    studio.pick([id])
    studio.map.fit(id)
    groups.run(studio)
    expect([groups.on(studio), studio.scene.atlas.get('core').parts.length, studio.picked]).toEqual([false, 51, ['core']])
    expect(studio.map.here).toBe('core')
    groups.run(studio)
    expect(studio.scene.atlas.get('core').parts).toHaveLength(5)
    // A road between two groups has no place where all stand by themselves; one between two files keeps it.
    studio.pickRoad(group('core/alpha.js'), id)
    groups.run(studio)
    expect(studio.road).toBeNull()
    studio.pickRoad('core/rho.js', 'core/mail-lamp.js')
    groups.run(studio)
    expect(studio.road).toEqual({ from: 'core/rho.js', to: 'core/mail-lamp.js' })
  })
  it('closes the files that fill the view, and stays where they are', async () => {
    const [lamp, stone] = ['core/mail-lamp.js', 'core/mail-stone.js']
    for (const solid of [false, true]) {
      studio.set({ solid })
      await studio.enter([lamp, stone])
      expect(studio.scene.atlas.get(lamp).parts).toEqual(['When it loads', 'send', 'post'].map((id) => `${lamp}#${id}`))
      studio.map.fit(`${lamp}#send`)
      expect(studio.map.here).toBe(lamp)
      studio.leave([lamp, stone])
      expect([studio.opened, studio.scene.atlas.get(lamp).parts, studio.map.here]).toEqual([[], [], group(lamp)])
    }
  })
  it('draws every road when one asks for it', () => {
    const every = command('every')
    expect([every.on(studio), studio.look().every]).toEqual([false, false])
    every.run(studio)
    expect([every.on(studio), studio.look().every]).toEqual([true, true])
  })
  it('records a flow over parts, not over groups, and keeps what is left of it when the map changes', async () => {
    const [flows, lamp] = [new Flows(studio, el), 'core/mail-lamp.js']
    Object.assign(studio, { record: null, go: vi.fn(), say: vi.fn(async () => {}), pickStep: vi.fn() })
    studio.forge.ui.prompt = async () => ({ value: 'Send a mail' })
    const bar = () => { render(strip(studio, { flows, theirs: { line: () => '' } }), el); return el.textContent.trim().replace(/\s+/g, ' ') }
    flows.begin()
    expect(bar()).toContain('Press the part where the flow begins')
    // A group is looked into: one of those in it is meant.
    flows.take(group(lamp))
    expect([studio.go.mock.calls, studio.record.last]).toEqual([[[group(lamp)]], null])
    for (const id of [lamp, 'core/mail-stone.js', 'core/mail-river.js', 'core/log.js']) flows.take(id)
    expect(bar()).toContain('3 steps')
    flows.undo()
    expect([studio.record.last, studio.record.steps.length]).toEqual(['core/mail-river.js', 2])
    // The last file goes away meanwhile.
    const { 'core/mail-river.js': _, ...left } = crowd()
    studio.settle(studio.desk.atlas({ after: readProject(left), name: 'shop' }))
    expect(studio.record).toEqual({ flow: null, last: 'core/mail-stone.js', steps: [{ from: lamp, to: 'core/mail-stone.js' }] })
    expect(bar()).toContain('1 step')
    await flows.done()
    expect(studio.say).toHaveBeenCalledWith('Record a flow', [[['flows', 'send-a-mail'], { id: 'send-a-mail', title: 'Send a mail', steps: [{ from: lamp, to: 'core/mail-stone.js' }] }]])
    // Keys that are pressed as it is let go do nothing.
    expect(studio.record).toBeNull()
    flows.undo()
    await flows.done()
    expect(studio.say).toHaveBeenCalledTimes(1)
  })
  it('does with a group what one does with its parts, and nothing that needs a place in the project', async () => {
    const id = group('core/log.js')
    studio.pick([id])
    const titles = menuOf(studio, { part: id }).filter(Boolean).map(({ title }) => title)
    expect(titles).toEqual(expect.arrayContaining(['Look inside', 'Go out one level', 'Ask about Used all over', 'Start a run on it', 'Copy its path']))
    for (const title of ['Name it', 'Put it in the layer', 'Leave it off the map']) expect(titles).not.toContain(title)
    expect(command('hide').when(studio)).toBe(false)
    studio.copy = vi.fn()
    command('copy').run(studio)
    expect(studio.copy.mock.calls[0][0].split('\n').sort()).toEqual(['core/log.js', 'core/text.js', 'core/time.js'])
    expect(together(studio.atlas, id)).toContain('`core/log.js`')
    const road = studio.scene.atlas.road(group('core/alpha.js'), group('core/mail-lamp.js'))
    expect(menuOf(studio, { roads: [road] }).filter(Boolean).some(({ title }) => title.startsWith('Never let'))).toBe(false)
  })
})
