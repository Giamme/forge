// What is worth mending: circles and the lightest way to cut them, broken rules and layers, hubs, long files, links
// only the history shows; what somebody accepted is not said again.
import { describe, expect, it } from 'vitest'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { cyclesOf, knots, order, round } from '../../../internal/extensions/builtin/architecture/map/cycles.js'
import { acceptedOf, findingsOf, KIND_TITLES, LEVEL_TITLES } from '../../../internal/extensions/builtin/architecture/map/health.js'
import { plainWords } from '../../../internal/extensions/builtin/architecture/map/rules.js'
import { hiddenLinks, turnsOf } from '../../../internal/extensions/builtin/architecture/map/together.js'
import { readProject } from './read-project.js'

const atlasOf = (files, book = {}, more = {}) => new Atlas({ after: readProject(files), name: 'shop', book: tidy(book), ...more })
const say = (atlas, one) => `${one.level} ${one.kind}: ${plainWords(atlas, one.say)}`
const found = (atlas, history) => findingsOf(atlas, history).map((one) => say(atlas, one))
const next = (links) => {
  const map = new Map()
  for (const link of links.split(' ')) map.get(link[0])?.push(link[1]) ?? map.set(link[0], [link[1]])
  return map
}

describe('circles', () => {
  it('are the groups that all reach each other', () => {
    expect(knots([...'abcdef'], next('ab bc ca cd de ed ef')).map((group) => [...group].sort().join(''))).toEqual(['de', 'abc'])
    expect(knots([...'abc'], next('ab bc'))).toEqual([])
    // Many in a row do not go too deep.
    const row = Array.from({ length: 20_000 }, (_, i) => i)
    expect(knots(row, new Map(row.map((i) => [i, [(i + 1) % row.length]])))[0]).toHaveLength(20_000)
  })
  it('have a shortest way round, or one that goes over what is new', () => {
    const ways = next('ab ba bc ca')
    expect(round([...'abc'], ways)).toEqual(['a', 'b'])
    expect(round([...'abc'], ways, [{ from: 'c', to: 'a' }])).toEqual(['c', 'a', 'b'])
  })
  it('are cut where it is lightest', () => {
    expect(order([...'abc'], [{ from: 'a', to: 'b', weight: 9 }, { from: 'b', to: 'c', weight: 9 }, { from: 'c', to: 'a', weight: 1 }])).toEqual(['a', 'b', 'c'])
    const atlas = atlasOf({ 'web/a.js': "import '../core/a'\nimport '../core/b'", 'web/b.js': "import '../core/a'", 'core/a.js': '', 'core/b.js': "import '../web/b'" })
    const [cycle] = cyclesOf(atlas)
    expect(cycle).toMatchObject({ id: 'cycle core web', over: '', way: ['core', 'web'] })
    expect(cycle.cut.map(({ from, to }) => [from, to])).toEqual([['core', 'web']])
    const [one] = findingsOf(atlas)
    expect(say(atlas, one)).toBe('high cycle: core and web need each other')
    expect(plainWords(atlas, one.mend)).toBe('Cut core → web: 1 line. Move what they share into a part of its own, or hand it in.')
    expect(one.at).toEqual([{ path: 'core/b.js', line: 1, side: 'after', kind: '' }])
  })
  it('of files in one folder matter less', () => {
    expect(found(atlasOf({ 'core/a.js': "import './b'", 'core/b.js': "import './a'", 'web/x.js': '' }))).toEqual(['low cycle: a.js and b.js need each other'])
  })
})

describe('rules', () => {
  const files = { 'web/a.js': "import '../store/a'\nimport 'pg'", 'store/a.js': "import '../web/b'\nimport 'pg'", 'web/b.js': '', 'compose.yaml': 'services:\n  web:\n    build: ./web\n    depends_on: [db]\n  db:\n    image: postgres' }
  const book = { layers: [{ id: 'top', title: 'Pages' }, { id: 'low', title: 'Data' }], parts: { web: { layer: 'top' }, store: { layer: 'low' } }, rules: [{ id: 'pg', only: 'store', to: 'system:postgres', why: 'One place talks to it' }] }
  it('are said with how many lines break them, and why they are there', () => {
    const atlas = atlasOf(files, book)
    expect(found(atlas)).toEqual(['high rule: Against the layers: from Data up to Pages, 1 time', 'high rule: Only store uses PostgreSQL, but 1 line does', 'high cycle: store and web need each other'])
    const rule = findingsOf(atlas).find(({ id }) => id === 'rule pg')
    expect(rule).toMatchObject({ why: 'One place talks to it', at: [{ path: 'web/a.js', line: 2 }] })
  })
  it('that somebody accepts are not said again, but listed with the reason', () => {
    const atlas = atlasOf(files, { ...book, accepted: { 'rule pg': 'Until the summer', 'cycle core web': 'old' } })
    expect(findingsOf(atlas).map(({ id }) => id)).not.toContain('rule pg')
    expect(acceptedOf(atlas).map(({ id, why, one }) => [id, why, one?.kind ?? null])).toEqual([['rule pg', 'Until the summer', 'rule'], ['cycle core web', 'old', null]])
  })
  it('tell what stands in no layer', () => {
    expect(found(atlasOf({ ...files, 'mail/a.js': '', 'store/a.js': '', 'web/a.js': '' }, { ...book, rules: [] }))).toEqual(['low layer: 1 part is in no layer: mail'])
  })
})

describe('other findings', () => {
  it('a package that goes past what another exports', () => {
    const atlas = atlasOf({ 'a/package.json': '{ "name": "a" }', 'a/x.js': "import '../b/src/deep'", 'b/package.json': '{ "name": "b" }', 'b/src/deep.js': '', 'b/index.js': '' })
    expect(found(atlas)).toEqual(['mid door: a reaches into the files of b, 1 time'])
  })
  it('a hub, and a long file that changes all the time', () => {
    const files = { 'core/hub.js': Array.from({ length: 11 }, (_, i) => `import './low/${i}'`).join('\n') + '\nx'.repeat(1000) }
    for (let i = 0; i < 13; i++) Object.assign(files, { [`web/${i}.js`]: "import '../core/hub'", [`core/low/${i}.js`]: '' })
    const atlas = atlasOf(files)
    expect(found(atlas)).toEqual(['low long: hub.js has 1,011 lines', 'low hub: hub.js is used by 13 files and uses 11 others'])
    const history = turnsOf(Array.from({ length: 9 }, () => ({ time: 5, files: [['core/hub.js', 3]] })))
    expect(found(atlas, history)).toContain('mid long: hub.js has 1,011 lines and changed in 9 of the last 9 commits')
  })
  it('files that nothing uses, but not those that are run by themselves', () => {
    const long = 'export const a = 1\n'.repeat(14)
    const files = { 'web/main.js': "import './a'", 'web/a.js': '', 'web/b.js': '', 'web/c.js': '', 'web/left.js': long, 'web/main2.js': `#!/usr/bin/env node\n${long}`, 'web/d.js': "import './c'\nimport './b'\nimport './main2'", 'scripts/run.js': long, 'web/x.config.js': long }
    expect(found(atlasOf(files))).toEqual(['low alone: Nothing uses left.js'])
  })
  it('packages in no manifest, and imports that lead nowhere', () => {
    const atlas = atlasOf({ 'package.json': '{ "dependencies": { "react": "19" }, "devDependencies": { "@types/node": "1" } }', 'web/a.js': "import 'react'\nimport 'lodash'\nimport '~kit/a.js'\nimport '~kit/b.js'\nimport '~kit/c.js'" })
    expect(found(atlas)).toEqual(['low unlisted: 2 packages are imported and in no package.json: lodash, ~kit'])
    const lost = atlasOf({ 'web/a.js': "import './kit/a'\nimport './kit/b'\nimport './kit/c'" })
    expect(found(lost)).toEqual(['low lost: 3 imports lead nowhere the scan can see, 3 of them to kit/'])
    expect(findingsOf(lost)[0]).toMatchObject({ start: 'kit/', at: [{ path: 'web/a.js', line: 1, text: './kit/a' }, { line: 2 }, { line: 3 }] })
  })
  it('words on the map about parts that are gone', () => {
    const atlas = atlasOf({ 'web/a.js': '' }, { parts: { web: { title: 'Pages' }, old: { title: 'Old' } }, flows: [{ id: 'x', title: 'X', steps: [{ from: 'person:Buyer', to: 'web' }, { from: 'web', to: 'gone.js' }] }] })
    expect(found(atlas)).toEqual(['low stale: The map still speaks of 2 parts that are gone: old, gone.js'])
  })
  it('and nothing of parts with words that somebody left off the map', () => {
    const atlas = atlasOf({ 'web/a.js': '', 'scripts/dev/start.js': '' }, { hidden: ['scripts'], parts: { scripts: { title: 'Scripts' }, 'scripts/dev': { about: 'Starts it.' } } })
    expect(atlas.at('scripts')).toBe(null)
    expect(found(atlas)).toEqual([])
  })
  it('have a title for each kind and level', () => {
    expect(Object.keys(KIND_TITLES)).toHaveLength(11)
    expect(LEVEL_TITLES.high).toBe('Mend these first')
  })
})

describe('what the history says', () => {
  const commit = (...paths) => ({ time: 9, files: paths.map((path) => [path, 1]) })
  it('counts the commits of a file, and of two together, large commits left out', () => {
    const history = turnsOf([commit('a', 'b'), commit('b', 'a', 'c'), commit(...Array.from({ length: 50 }, (_, i) => `x${i}`), 'a', 'b')])
    expect([history.turns.get('a'), history.pairs.get('a\nb'), history.commits, history.since]).toEqual([3, 2, 3, 9])
  })
  it('finds files that change together and that nothing joins', () => {
    const atlas = atlasOf({ 'web/a.js': "import '../core/b'", 'core/b.js': '', 'core/c.js': '', 'store/d.js': '' })
    const history = turnsOf([...Array.from({ length: 7 }, () => commit('web/a.js', 'core/b.js', 'core/c.js')), ...Array.from({ length: 5 }, () => commit('web/a.js', 'store/d.js')), commit('core/c.js')])
    expect(hiddenLinks(atlas, history)).toEqual([{ from: 'core/c.js', to: 'web/a.js', times: 7, of: 8 }])
    expect(found(atlas, history)).toEqual(['low together: c.js and a.js changed together 7 of 8 times, and nothing joins them'])
    expect(hiddenLinks(atlas, null)).toEqual([])
  })
})
