// Two states of a project compared, and said in words: what is told, in which order, with which lines as evidence.
import { describe, expect, it } from 'vitest'
import { tell } from '../../../internal/extensions/builtin/architecture/desk.js'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { changesOf, headline, placeOf, unmappedWords, wordsOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { partsOf } from '../../../internal/extensions/builtin/architecture/map/sketch.js'
import { grouped, markdownOf, noteKey, placesOf } from '../../../internal/extensions/builtin/architecture/map/told.js'
import { lampOf } from '../../../internal/extensions/builtin/architecture/view/changes.js'
import { readProject } from './read-project.js'

const SHOP = {
  'web/pages/cart.ts': "import { price } from '../../core/price'",
  'web/pages/home.ts': "import '../parts/card'",
  'web/parts/card.ts': 'export const card = 1',
  'core/price.ts': "import { read } from '../store/read'\nexport const price = 1",
  'core/tax.ts': 'export const tax = 1',
  'store/read.ts': 'export const read = 1',
  'store/write.ts': 'export const write = 1',
}
// compare answers what a project's change says; a file set to null is gone.
function compare(change, { files = SHOP, moved = {}, book, tests } = {}) {
  const next = Object.fromEntries(Object.entries({ ...files, ...change }).filter(([, text]) => text !== null))
  return new Atlas({ before: readProject(files, { commit: 'a'.repeat(40) }), after: readProject(next, { commit: 'b'.repeat(40) }), moved: new Map(Object.entries(moved)), name: 'shop', book: tidy(book), tests })
}
const said = (atlas) => changesOf(atlas).map((one) => `${one.tone ? `${one.tone}: ` : ''}${wordsOf(atlas, one.say)}`)
const placesIn = (atlas, i = 0) => placesOf(changesOf(atlas)[i].at)

describe('links', () => {
  it('are told where they are new, at the highest level, with the lines that make them', () => {
    const atlas = compare({ 'web/pages/cart.ts': "import { price } from '../../core/price'\nimport { read } from '../../store/read'", 'web/pages/home.ts': "import '../parts/card'\nimport '../../store/write'" })
    expect(said(atlas)).toEqual(['web now uses store'])
    expect(placesIn(atlas)).toEqual(['web/pages/cart.ts:2', 'web/pages/home.ts:2'])
    expect(headline(atlas)).toBe('1 new link')
  })
  it('between parts that had one are small', () => {
    const atlas = compare({ 'web/pages/home.ts': "import '../parts/card'\nimport '../../core/price'" })
    expect(said(atlas)).toEqual(['1 new link between parts that were joined before'])
    expect(headline(atlas)).toBe('The same parts and links; only small things inside them')
  })
  it('that are gone, or carry types only, say so', () => {
    expect(said(compare({ 'core/price.ts': 'export const price = 1' }))).toEqual(['core no longer uses store'])
    expect(said(compare({ 'web/parts/card.ts': "import type { Read } from '../../store/read'\nexport const card = 1" }))).toEqual(['web now uses store, for its types only'])
  })
  it('say by what they are made where no import makes them', () => {
    const files = { 'tools/find.py': 'import os', 'bin/run.sh': 'echo 1', 'app/models/order.rb': 'class Order\nend', 'app/services/pay.rb': 'class Pay\nend' }
    expect(said(compare({ 'tools/find.py': "import os\nos.system('bin/run.sh')" }, { files }))).toEqual(['tools now uses bin, by its name in a text'])
    // Rails needs no word of an import: the name of the class is one.
    expect(said(compare({ 'app/services/pay.rb': 'class Pay\n  def call = Order.create\nend' }, { files })).filter((one) => /uses/.test(one))).toEqual(['services now uses models'])
  })
  it('of a folder that only holds others are told by the one it is about', () => {
    const files = { 'apps/web/cart.ts': '', 'apps/admin/list.ts': '', 'services/api/main.ts': '', 'services/mail/send.ts': '', 'core/tax.ts': '' }
    const one = compare({ 'apps/web/cart.ts': "import '../../services/mail/send'" }, { files })
    expect(said(one)).toEqual(['web now uses mail'])
    expect(changesOf(one)[0]).toMatchObject({ parts: ['apps/web', 'services/mail'], road: { from: 'apps/web', to: 'services/mail' } })
    expect(said(compare({ 'apps/web/cart.ts': "import '../../services/mail/send'", 'apps/admin/list.ts': "import '../../services/api/main'" }, { files }))).toEqual(['apps now uses services'])
  })
  it('over an address say so', () => {
    const files = { ...SHOP, 'store/routes.ts': "router.get('/orders', list)" }
    expect(said(compare({ 'web/pages/cart.ts': "import { price } from '../../core/price'\nfetch('/orders')" }, { files }))).toEqual(['web now uses store, over its addresses'])
  })
  it('without an import are no news where nobody touched their ends', () => {
    // A second file that answers alike leaves it open which is meant, and what very many take is no message any more.
    const cart = "import { price } from '../../core/price'\nfetch('/orders')"
    const files = { ...SHOP, 'web/pages/cart.ts': cart, 'store/routes.ts': "router.get('/orders', list)" }
    const second = compare({ 'core/routes.ts': "router.get('/orders', list)" }, { files })
    expect([second.links.filter(({ from, to }) => from === 'web/pages/cart.ts' && to.endsWith('routes.ts')), said(second).filter((one) => /uses/.test(one))]).toEqual([[], []])
    // Seen from the other end of time the call leads somewhere again, and that is none either.
    const first = compare({ 'core/routes.ts': null }, { files: { ...files, 'core/routes.ts': "router.get('/orders', list)" } })
    expect(said(first).filter((one) => /uses/.test(one))).toEqual([])
    expect(first.links.find(({ from, to }) => from === 'web/pages/cart.ts' && to === 'store/routes.ts')).toMatchObject({ was: '', before: [{ line: 2 }], after: [{ line: 2 }] })
    // Where the call is answered by another file now, one is gone and the other is new.
    expect(said(compare({ 'core/routes.ts': "router.get('/orders', list)", 'store/routes.ts': 'export const none = 1' }, { files })).filter((one) => /uses/.test(one))).toEqual(['web no longer uses store, over its addresses'])

    const taker = "window.addEventListener('cart:changed', () => {})"
    const many = { ...SHOP, 'web/pages/cart.ts': "window.dispatchEvent(new CustomEvent('cart:changed'))", ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`parts/p${i}/on.ts`, taker])) }
    expect(compare({}, { files: many }).links.filter(({ kind }) => kind === 'sent')).toHaveLength(12)
    expect(said(compare({ 'parts/p12/on.ts': taker }, { files: many })).filter((one) => /uses/.test(one))).toEqual([])
    expect(said(compare({ 'parts/p11/on.ts': null }, { files: { ...many, 'parts/p12/on.ts': taker } })).filter((one) => /uses/.test(one))).toEqual([])
  })
})

describe('parts', () => {
  it('that are new or gone are told with who uses them', () => {
    const atlas = compare({ 'mail/send.ts': "import '../core/tax'", 'mail/text/en.ts': '', 'core/price.ts': "import { read } from '../store/read'\nimport '../mail/send'\nexport const price = 1", 'web/parts/card.ts': null, 'web/pages/home.ts': '' })
    expect(said(atlas)).toEqual(['bad: core and mail now need each other', 'New part mail, used by core', 'parts in web is gone'])
    expect(headline(atlas)).toBe('1 new circle, 1 new part, 1 part gone')
    expect(placeOf(atlas)).toBe('')
  })
  it('that nothing uses yet say so', () => {
    expect(said(compare({ 'mail/send.ts': '' }))).toEqual(['New part mail, used by nothing yet'])
  })
  it('that moved are the same', () => {
    const { 'store/read.ts': read, 'store/write.ts': write } = SHOP
    const atlas = compare({ 'store/read.ts': null, 'store/write.ts': null, 'keeper/read.ts': read, 'keeper/write.ts': write, 'core/price.ts': "import { read } from '../keeper/read'\nexport const price = 1" }, { moved: { 'store/read.ts': 'keeper/read.ts', 'store/write.ts': 'keeper/write.ts' } })
    expect(said(atlas)).toEqual(['store moved to keeper'])
  })
  it('of one file: a new name, or another folder', () => {
    const { 'core/tax.ts': tax } = SHOP
    expect(said(compare({ 'core/tax.ts': null, 'core/vat.ts': tax }, { moved: { 'core/tax.ts': 'core/vat.ts' } }))).toEqual(['tax.ts is called vat.ts now'])
    expect(said(compare({ 'core/tax.ts': null, 'store/tax.ts': tax }, { moved: { 'core/tax.ts': 'store/tax.ts' } }))).toEqual(['tax.ts moved from core to store'])
  })
  it('leave out tests, unless they are shown', () => {
    const change = { 'web/pages/cart.test.ts': "import '../../store/read'" }
    expect(said(compare(change))).toEqual([])
    expect(headline(compare(change))).toBe('The architecture stays as it is')
    expect(headline(compare({}))).toBe('Nothing changed')
    expect(said(compare(change, { tests: true }))).toEqual(['web now uses store'])
  })
})

describe('circles', () => {
  it('are told by the way that goes over what is new', () => {
    const atlas = compare({ 'store/read.ts': "import '../web/parts/card'\nexport const read = 1" })
    const [cycle] = changesOf(atlas)
    expect(wordsOf(atlas, cycle.say)).toMatch(/ → .* → .* → .* is a circle now$/)
    expect([...cycle.parts].sort()).toEqual(['core', 'store', 'web'])
    expect(placesOf(cycle.at)).toEqual(['store/read.ts:1'])
  })
  it('that are gone are good', () => {
    const files = { ...SHOP, 'store/read.ts': "import '../core/tax'\nexport const read = 1" }
    expect(said(compare({ 'store/read.ts': 'export const read = 1' }, { files }))).toEqual(['good: core and store no longer need each other', 'store no longer uses core'])
  })
  it('need code that runs: a type closes none', () => {
    expect(said(compare({ 'store/read.ts': "import type { Tax } from '../core/tax'\nexport const read = 1" }))).toEqual(['store now uses core, for its types only'])
  })
})

describe('layers and rules', () => {
  const book = {
    layers: [{ id: 'top', title: 'Pages' }, { id: 'mid', title: 'Rules' }, { id: 'low', title: 'Data' }],
    parts: { web: { layer: 'top' }, core: { layer: 'mid' }, store: { layer: 'low' } },
    rules: [{ id: 'r1', from: 'web', never: 'store', why: 'Prices are counted in core' }, { id: 'r2', only: 'store', to: 'system:postgres' }],
  }
  it('that a change breaks come first, once', () => {
    const atlas = compare({ 'store/write.ts': "import '../web/parts/card'\nexport const write = 1" }, { book: { ...book, rules: [] } })
    expect(said(atlas)[0]).toBe('bad: store now uses web, against the layers: from Data up to Pages')
    expect(placesIn(atlas)).toEqual(['store/write.ts:1'])
  })
  it('of a rule are said in its words', () => {
    const atlas = compare({ 'web/pages/cart.ts': "import '../../store/read'", 'core/tax.ts': "import 'pg'\nexport const tax = 1" }, { book })
    expect(said(atlas)).toEqual(['bad: web now uses store, against a rule', 'bad: core now uses PostgreSQL, though only store may', 'Talks to PostgreSQL now, from tax.ts', 'web no longer uses core'])
    expect(headline(atlas)).toBe('2 broken rules, 1 new system, 1 link gone')
  })
  it('that were broken before tell what is new alone', () => {
    const files = { ...SHOP, 'web/pages/cart.ts': "import '../../store/read'", 'core/tax.ts': "import 'pg'\nexport const tax = 1" }
    const atlas = compare({ 'web/pages/home.ts': "import '../../store/read'", 'core/price.ts': "import { read } from '../store/read'\nimport 'pg'\nexport const price = 1", 'core/duty.ts': "import 'pg'\nexport const tax = 1", 'core/tax.ts': null }, { files, book, moved: { 'core/tax.ts': 'core/duty.ts' } })
    expect(said(atlas).slice(0, 2)).toEqual(['bad: web uses store in 1 new place, against a rule', 'bad: core uses PostgreSQL in 1 new place, though only store may'])
    expect([placesIn(atlas, 0), placesIn(atlas, 1)]).toEqual([['web/pages/home.ts:1'], ['core/price.ts:2']])
  })
  it('name the parts they were made for, however deep, and say the rule where it is of others', () => {
    const files = { 'apps/web/cart.ts': '', 'apps/admin/list.ts': '', 'services/api/main.ts': '', 'services/api/store/db.ts': '', 'services/mail/send.ts': '' }
    const change = { 'apps/web/cart.ts': "import '../../services/api/store/db'" }
    const rule = (from, never) => said(compare(change, { files, book: { rules: [{ id: 'r', from, never }] } }))[0]
    expect(rule('apps/web', 'services/api/store')).toBe('bad: web now uses store, against a rule')
    expect(rule('apps', 'services')).toBe('bad: web now uses services/api, against the rule apps never uses services')
    const layered = { layers: [{ id: 'low', title: 'Data' }, { id: 'top', title: 'Pages' }], parts: { 'apps/web': { layer: 'top' }, 'services/api/store': { layer: 'low' } } }
    expect(said(compare(change, { files, book: layered }))[0]).toBe('bad: web now uses store, against the layers: from Pages up to Data')
  })
  it('that hold again are good', () => {
    const files = { ...SHOP, 'web/pages/cart.ts': "import '../../store/read'" }
    const atlas = compare({ 'web/pages/cart.ts': '' }, { files, book })
    expect(said(atlas)).toEqual(['good: The rule holds again: web never uses store', 'web no longer uses store'])
    expect(headline(atlas)).toBe('1 rule holds again, 1 link gone')
  })
})

describe('the rest', () => {
  it('tells systems, packages, addresses, tables and settings', () => {
    const files = { ...SHOP, 'package.json': '{ "name": "shop", "dependencies": { "react": "18.2.0", "left-pad": "1" } }' }
    const atlas = compare({ 'package.json': '{ "name": "shop", "dependencies": { "react": "19.0.0", "stripe": "17" } }', 'store/write.ts': "import Stripe from 'stripe'\nrouter.post('/pay', pay)\nexport const pays = pgTable('pays', {})\nprocess.env.STRIPE_KEY" }, { files })
    expect(said(atlas)).toEqual(['Talks to Stripe now, from write.ts', 'Answers 1 new address: POST /pay', 'Stores 1 new table: pays', '1 package in another version: react 19.0.0', '1 new package: stripe', '1 package less: left-pad', 'Reads 1 new setting: STRIPE_KEY'])
    expect(headline(atlas)).toBe('1 new system')
  })
  it('holds the packages of each manifest against what it asked for itself', () => {
    const pack = (react, more = '') => `{ "name": "x", "dependencies": { "react": "${react}"${more} } }`
    const files = { ...SHOP, 'web/package.json': pack('19.0.0'), 'core/package.json': pack('17.0.2'), 'package.json': pack('18.1.0') }
    const news = (change, some = files) => said(compare(change, { files: some })).filter((one) => /package/.test(one))
    // The same manifests, read in another order.
    expect(news({}, files)).toEqual([])
    expect(said(new Atlas({ before: readProject(files), after: readProject(Object.fromEntries(Object.entries(files).reverse())), moved: new Map(), name: 'shop', book: tidy() }))).toEqual([])
    expect(news({ 'core/package.json': pack('18.3.0') })).toEqual(['1 package in another version: react 18.3.0'])
    expect(changesOf(compare({ 'core/package.json': pack('18.3.0') }, { files }))[0].packages).toEqual([{ name: 'react', kind: 'npm', path: 'core/package.json', version: '18.3.0', was: '17.0.2' }])
    // One manifest more that asks for a version of its own changes nothing for the others.
    expect(news({ 'mail/package.json': pack('16.0.0') })).toEqual([])
    // The only one there was stands elsewhere now.
    const only = { ...SHOP, 'web/package.json': pack('18.1.0') }
    expect([news({ 'web/package.json': null, 'package.json': pack('18.2.0') }, only), news({ 'web/package.json': null, 'package.json': pack('19.0.0') }, only)]).toEqual([[], ['1 package in another version: react 19.0.0']])
  })
  it('tells a file that grew much, or shrank', () => {
    const lines = (n) => 'x\n'.repeat(n)
    expect(said(compare({ 'core/tax.ts': lines(1300) }, { files: { ...SHOP, 'core/tax.ts': lines(900) } }))).toEqual(['tax.ts grew from 900 lines to 1,300'])
    expect(said(compare({ 'core/tax.ts': lines(100) }, { files: { ...SHOP, 'core/tax.ts': lines(900) } }))).toEqual(['good: tax.ts went from 900 lines to 100'])
  })
  it('says when nothing of the architecture changed', () => {
    const atlas = compare({ 'core/tax.ts': 'export const tax = 2' })
    expect(tell(atlas)).toEqual({ words: 'The architecture stays as it is', bad: 0, good: 0, count: 0, files: 1 })
    expect(placeOf(atlas)).toBe('core')
  })
})

describe('as it is read', () => {
  const atlas = compare({ 'store/read.ts': "import '../core/tax'\nexport const read = 1", 'web/pages/cart.ts': "import { price } from '../../core/price'\nimport { read } from '../../store/read'" })
  const changes = changesOf(atlas)
  it('names what changed and has no place on the map', () => {
    const files = { ...SHOP, 'README.md': 'A shop', 'web/logo.png': 'one', 'docs/old.md': 'old', 'docs/same.md': 'same', 'core/price.test.ts': "import './price'" }
    const change = { 'README.md': 'A new shop', 'web/logo.png': 'other', 'docs/old.md': null, 'NEWS.md': 'new', 'core/price.test.ts': 'let a' }
    const atlas = compare(change, { files })
    expect(atlas.unmapped.map(({ path, was }) => `${was} ${path}`)).toEqual(['new NEWS.md', 'changed README.md', 'changed core/price.test.ts', 'gone docs/old.md', 'changed web/logo.png'])
    expect(headline(atlas)).toBe('The architecture stays as it is')
    expect(unmappedWords(atlas)).toBe('5 files changed that are not on the map, such as NEWS.md.')
    // A test is on it when it shows the tests, and a file that only moved is one file.
    const [tests, moved] = [compare(change, { files, tests: true }), compare({ 'docs/old.md': null, 'docs/new.md': 'old' }, { files, moved: { 'docs/old.md': 'docs/new.md' } })]
    expect([tests.root.changed, unmappedWords(tests)]).toEqual([1, '4 more files changed that are not on the map, such as NEWS.md.'])
    expect([moved.unmapped, unmappedWords(moved)]).toEqual([[{ path: 'docs/new.md', was: 'changed', from: 'docs/old.md' }], '1 file changed that is not on the map: new.md.'])
    expect(unmappedWords(compare({ 'README.md': 'x', 'docs/old.md': 'y' }, { files }))).toBe('2 files changed that are not on the map: README.md and old.md.')
    expect([compare({}, { files }).unmapped, unmappedWords(compare({}, { files }))]).toEqual([[], ''])
    // As Markdown they have their paths.
    const text = (change) => { const some = compare(change, { files }); return markdownOf({ compare: { title: 'x', headline: headline(some), changes: changesOf(some), from: 'main', to: 'words', one: 'a'.repeat(40), two: 'b'.repeat(40) }, atlas: some, book: tidy() }) }
    expect(text({ 'docs/old.md': null })).toContain('From `main` to `words`, 1 file changed that is not on the map: `docs/old.md`.')
    expect(text({ 'docs/old.md': null, 'core/tax.ts': 'export const tax = 2' })).toContain('From `main` to `words`, 1 file changed. 1 more file changed that is not on the map: `docs/old.md`.')
  })
  it('stands in groups, those that want a look first', () => {
    expect(grouped(changes).map(({ title, own }) => [title, own.length])).toEqual([['Look at these first', 1], ['Parts and links', 2]])
    expect(tell(atlas)).toEqual({ words: '1 new circle, 2 new links', first: 'store and core now need each other', bad: 1, good: 0, count: 3, files: 2 })
  })
  it('is written as Markdown, with its note and its places', () => {
    const one = 'a'.repeat(40)
    const two = 'b'.repeat(40)
    const book = tidy({ notes: { [noteKey({ one, two })]: { text: 'Why it is so.', by: 'Architect' } } })
    expect(markdownOf({ compare: { title: 'Read the tax', headline: headline(atlas), changes, from: 'main', to: two, one, two, now: false }, atlas, book })).toBe(`## Architecture: Read the tax

**1 new circle, 2 new links.** From \`main\` to \`bbbbbbbb\`, 2 files changed.

Why it is so.

### Look at these first

- store and core now need each other (\`store/read.ts:1\`)

### Parts and links

- store now uses core (\`store/read.ts:1\`)
- web now uses store (\`web/pages/cart.ts:2\`)
`)
  })
  it('gives the reason of a rule that is broken', () => {
    const one = 'a'.repeat(40)
    const book = tidy({ rules: [{ id: 'r1', from: 'web', never: 'store', why: 'Prices are counted in core.' }] })
    const broken = compare({ 'web/pages/cart.ts': "import '../../store/read'" }, { book })
    expect(markdownOf({ compare: { title: 'x', headline: '', changes: changesOf(broken), from: 'main', to: 'web', one, two: one, now: true }, atlas: broken, book })).toContain('- web now uses store, against a rule (`web/pages/cart.ts:1`). Prices are counted in core.\n')
  })
  it('has the parts a small picture shows', () => {
    expect(partsOf(atlas, changes).sort()).toEqual(['core', 'store', 'web'])
    expect(partsOf(atlas, changes, 2).sort()).toEqual(['core', 'store'])
  })
})

describe('a run of forge in the list of what can be compared', () => {
  it('has the lamp that the app gives it: amber is for one at work now', () => {
    const run = (counts, more) => lampOf({ counts, task_count: 3, ...more })
    expect([run({ RUNNING: 1, PENDING: 2 }), run({ MERGED: 3 }, { at_work: { command: 'verify', at: 1 } })]).toEqual(['amber', 'amber'])
    expect([run({ PENDING: 3 }, { approval: 'waiting' }), run({ MERGED: 2, NEEDS_INPUT: 1 })]).toEqual(['hollow-red', 'hollow-red'])
    expect([run({ MERGED: 2, FAIL: 1 }), run({ MERGED: 2, NOCHANGES: 1 }), run({ MERGED: 1, PENDING: 2 })]).toEqual(['red', 'green', 'hollow-amber'])
  })
})
