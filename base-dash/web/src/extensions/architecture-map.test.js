// The map's own data: the parts of a project at every level, the links between them, what they are called, and the
// same project by its layers.
import { describe, expect, it } from 'vitest'
import { Atlas, LIBRARIES } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { score, search } from '../../../internal/extensions/builtin/architecture/map/find.js'
import { layered } from '../../../internal/extensions/builtin/architecture/map/layered.js'
import { aboutOf, briefly, closed, isCalled, labelOf, many, packOf, titleOf } from '../../../internal/extensions/builtin/architecture/map/names.js'
import { layerOf } from '../../../internal/extensions/builtin/architecture/map/rules.js'
import { aroundOf, glanceOf, sketch } from '../../../internal/extensions/builtin/architecture/map/sketch.js'
import { iconOf, languagesOf, sortOf } from '../../../internal/extensions/builtin/architecture/map/sorts.js'
import { filesBetween, wayBetween } from '../../../internal/extensions/builtin/architecture/map/ways.js'
import { readProject } from './read-project.js'

const SHOP = {
  'package.json': '{ "name": "shop", "dependencies": { "pg": "8", "react": "19" } }',
  'README.md': '# Shop\n\nA shop that sells things to people.\n',
  'web/package.json': '{ "name": "@shop/web", "description": "What people see" }',
  'web/src/pages/cart.tsx': "import 'react'\nimport { price } from '../../../core/src/price'\nimport { Card } from '../parts/card'\nfetch('/orders')",
  'web/src/pages/cart.test.tsx': "import './cart'",
  'web/src/parts/card.tsx': "import type { Price } from '../../../core/src/price'\nexport const Card = 1",
  'web/src/app.tsx': "import './pages/cart'",
  'web/vite.config.ts': '',
  'core/src/price.ts': "import { db } from '../../store/db/index'\nexport const price = 1\nexport type Price = 1",
  'core/src/tax.ts': "import { price } from './price'\nexport const tax = 1",
  'store/db/index.ts': "import 'pg'\nexport const db = 1\nexport const orders = pgTable('orders', {})",
  'store/db/fast.ts': "import 'pg'",
  'store/routes/orders.ts': "import { tax } from '../../core/src/tax'\nimport '../db/index'\nrouter.get('/orders', list)",
}
const atlasOf = (files, more = {}) => new Atlas({ after: readProject(files), name: 'shop', ...more, book: tidy(more.book) })
const roadsIn = (atlas, id) => atlas.inside(id).roads.map((road) => `${titleOf(atlas, road.from)} -> ${titleOf(atlas, road.to)}`).sort()

describe('the parts', () => {
  it('are folders inside folders, down to files, with their sums', () => {
    const atlas = atlasOf(SHOP)
    expect(atlas.root.parts).toEqual(['core/src', 'store', 'web', 'system:postgres'])
    expect(atlas.get('web')).toMatchObject({ kind: 'folder', files: 4, deep: 1, over: '', source: ['web/src'], parts: ['web/src/pages', 'web/src/parts', 'web/src/app.tsx', 'web/vite.config.ts'] })
    expect(atlas.get('store/db')).toMatchObject({ files: 2, lines: 4, languages: { ts: 4 } })
    expect(atlas.get('web/src/pages/cart.test.tsx')).toBeNull()
    expect(atlasOf(SHOP, { tests: true }).get('web/src/pages/cart.test.tsx')).toMatchObject({ kind: 'file' })
  })
  it('stand for the folders that were joined with them', () => {
    const atlas = atlasOf(SHOP)
    expect([atlas.at('core'), atlas.at('core/src'), atlas.at('web/src'), atlas.at('nope'), atlas.at('')]).toEqual(['core/src', 'core/src', 'web', null, ''])
    expect(atlas.foldersOf('core/src')).toEqual(['core/src', 'core'])
    expect(atlas.chain('web/src/parts/card.tsx')).toEqual(['', 'web', 'web/src/parts', 'web/src/parts/card.tsx'])
    expect(atlas.under('store')).toEqual(['store/db/fast.ts', 'store/db/index.ts', 'store/routes/orders.ts'])
    expect([atlas.holds('web', 'web/src/app.tsx'), atlas.holds('', 'web'), atlas.holds('web/src/app.tsx', 'web')]).toEqual([true, true, false])
  })
  it('leave out what somebody hid, and show the packages when they are asked for', () => {
    expect(atlasOf(SHOP, { book: { hidden: ['store/routes'] } }).get('store/routes')).toBeNull()
    const atlas = atlasOf(SHOP, { packages: true })
    expect(atlas.get(LIBRARIES).parts).toEqual(['package:npm:pg', 'package:npm:react'])
    expect(atlas.get('package:npm:react')).toMatchObject({ kind: 'package', name: 'react', outside: true })
  })
})

describe('the links', () => {
  it('between files are links between all that hold them', () => {
    const atlas = atlasOf(SHOP)
    expect(roadsIn(atlas, '')).toEqual(['core -> store', 'store -> PostgreSQL', 'store -> core', 'web -> core', 'web -> store'])
    expect(roadsIn(atlas, 'web')).toEqual(['pages -> parts', 'web/app.tsx -> pages'])
    const { streets } = atlas.inside('web')
    expect(streets.map(({ part, way, road }) => [part, way, road]).sort()).toEqual([
      ['web/src/pages', 'out', 'web\ncore/src'],
      ['web/src/pages', 'out', 'web\nstore'],
      ['web/src/parts', 'out', 'web\ncore/src'],
    ])
  })
  it('say their kind, their lines and the names they take', () => {
    const atlas = atlasOf(SHOP)
    const road = atlas.road('web', 'core/src')
    expect(road).toMatchObject({ kind: '', soft: false, weight: 2 })
    expect(road.links.map(({ from, kind, soft }) => [from, kind, soft]).sort()).toEqual([['web/src/pages/cart.tsx', '', false], ['web/src/parts/card.tsx', 'type', true]])
    expect(atlas.links.find(({ from, to }) => from === 'web/src/pages/cart.tsx' && to === 'core/src/price.ts').after).toEqual([{ line: 2, kind: '', names: ['price'], from: 'web/src/pages/cart.tsx', to: 'core/src/price.ts', text: undefined, answered: undefined }])
    expect(atlas.road('web', 'store')).toMatchObject({ kind: 'call' })
    expect(atlas.road('store', 'web')).toBeNull()
  })
  it('are summed by the other end, the most used first', () => {
    const atlas = atlasOf(SHOP)
    expect(atlas.neighbours('core/src', 'to').map(({ part }) => part)).toEqual(['web', 'store'])
    expect(atlas.neighbours('core/src/price.ts', 'to').map(({ part }) => part)).toEqual(['web', 'core/src/tax.ts'])
  })
  it('take in what somebody wrote down', () => {
    const atlas = atlasOf(SHOP, { book: { links: [{ from: 'core', to: 'web', about: 'sends events' }] } })
    expect(atlas.road('core/src', 'web')).toMatchObject({ kind: 'said', links: [{ after: [{ text: 'sends events' }] }] })
  })
  it('lead from one part to another through files', () => {
    const atlas = atlasOf(SHOP)
    expect(filesBetween(atlas, 'web/src/app.tsx', 'store')).toEqual(['web/src/app.tsx', 'web/src/pages/cart.tsx', 'store/routes/orders.ts'])
    expect(wayBetween(atlas, 'web/src/parts', 'store/db')).toEqual(['web', 'core/src', 'store'])
    expect(filesBetween(atlas, 'store/db', 'web')).toBeNull()
  })
})

describe('what is outside', () => {
  it('is a part beside the project’s own, with the files that use it', () => {
    const [postgres] = atlasOf(SHOP).outside()
    expect(postgres).toMatchObject({ id: 'system:postgres', title: 'PostgreSQL', sort: 'database', was: '' })
    expect(postgres.at.map(({ path, line }) => `${path}:${line}`)).toEqual(['store/db/fast.ts:1', 'store/db/index.ts:1'])
  })
})

describe('names', () => {
  it('come from the map, else from the folder that says something', () => {
    const atlas = atlasOf({ ...SHOP, 'store/src/api/a.ts': '', 'store/src/api/b.ts': '' }, { book: { parts: { core: { title: 'Prices', about: 'What a thing costs' }, 'store/db': { icon: 'zap' } } } })
    expect([titleOf(atlas, ''), titleOf(atlas, 'core/src'), titleOf(atlas, 'web'), titleOf(atlas, 'web/src/app.tsx'), titleOf(atlas, 'system:postgres')]).toEqual(['shop', 'Prices', 'web', 'web/app.tsx', 'PostgreSQL'])
    // api alone says little, so the folder over it is said too, but not on its card inside that folder.
    expect([titleOf(atlas, 'store/src/api'), labelOf(atlas, 'store/src/api')]).toEqual(['store/api', 'api'])
    // Nor does a name that several have, unless somebody gave one of them another.
    const twins = atlasOf({ 'web/shop/teas.ts': '', 'web/a.ts': '', 'core/teas.ts': '', 'core/b.ts': '' }, { book: { parts: { core: { title: 'Prices' } } } })
    expect(['web/shop/teas.ts', 'core/teas.ts', 'web/a.ts'].map((id) => titleOf(twins, id))).toEqual(['shop/teas.ts', 'Prices/teas.ts', 'a.ts'])
    expect([labelOf(twins, 'core/teas.ts'), isCalled(twins, 'core/teas.ts', 'Teas.ts'), isCalled(twins, 'core/teas.ts', 'prices/teas.ts'), isCalled(twins, 'web/a.ts', 'web')]).toEqual(['teas.ts', true, true, false])
    expect(many(1, 'file')).toBe('1 file')
    expect(many(1240, 'file')).toBe('1,240 files')
  })
  it('say by its number a letter that does not show or turns the others around, so that no file looks like another', () => {
    const atlas = atlasOf({ ...SHOP, 'web/src/logo\u202egpj.ts': '' })
    expect([titleOf(atlas, 'web/src/logo\u202egpj.ts'), labelOf(atlas, 'web/src/logo\u202egpj.ts')]).toEqual(['logo<U+202E>gpj.ts', 'logo<U+202E>gpj.ts'])
  })
  it('says its name in fewer letters where a card has no room: without what those beside it begin with too', () => {
    const skills = new Atlas({ after: readProject({ 'skills/forge-design/a.js': '', 'skills/forge-design/b.js': '', 'skills/forge-review.py': '', 'skills/forge-voice.js': '', 'skills/plan.js': '', 'web/a-b.js': '', 'web/c.js': '' }), book: tidy({ parts: { 'skills/forge-voice.js': { title: 'What it says' } } }) })
    expect(['skills/forge-design', 'skills/forge-review.py', 'skills/plan.js', 'skills/forge-voice.js', 'web/a-b.js'].map((id) => briefly(skills, id))).toEqual([['…design'], ['forge-review', '…review'], ['plan'], [], ['a-b']])
  })
  it('are said of joined folders by either path', () => {
    const atlas = atlasOf(SHOP, { book: { parts: { core: { title: 'Prices' }, 'core/src': { about: 'x' } } } })
    expect(atlas.said('core/src')).toEqual({ title: 'Prices', about: 'x' })
    expect([atlas.keyOf('core/src'), atlas.keyOf('web'), atlasOf(SHOP).keyOf('core/src')]).toEqual(['core/src', 'web', 'core'])
  })
  it('of joined folders go to the one they are meant for, and stay there when another comes beside it', () => {
    const api = { 'web/a.ts': '', 'services/api/src/main.ts': '', 'services/api/src/store/db.ts': '' }
    const [one] = [atlasOf(api)]
    expect(one.root.parts).toEqual(['services/api/src', 'web'])
    expect(one.keyOf('services/api/src')).toBe('services/api')
    const book = { parts: { [one.keyOf('services/api/src')]: { title: 'Order desk' } } }
    const two = atlasOf({ ...api, 'services/mail/src/main.ts': '' }, { book })
    expect(two.get('services').parts.map((id) => titleOf(two, id))).toEqual(['Order desk', 'mail'])
    // Words that were said of the outer one stay where they are.
    expect(atlasOf(api, { book: { parts: { services: { title: 'Services' } } } }).keyOf('services/api/src')).toBe('services')
    const java = atlasOf({ 'web/a.ts': '', 'orders/src/main/java/com/acme/orders/A.java': 'class A {}', 'orders/src/main/java/com/acme/orders/B.java': 'class B {}', 'src/shop/a.py': '', 'src/shop/b.py': '' })
    expect(java.root.parts.map((id) => java.keyOf(id))).toEqual(['orders', 'src/shop', 'web'])
  })
  it('tell what a part is for, from the map or its own files', () => {
    const atlas = atlasOf(SHOP, { book: { parts: { store: { about: 'Keeps things' } } } })
    expect([aboutOf(atlas, 'store'), aboutOf(atlas, 'web'), aboutOf(atlas, ''), aboutOf(atlas, 'core/src')]).toEqual([
      { text: 'Keeps things', from: 'map' },
      { text: 'What people see', from: 'web/package.json', line: 0 },
      { text: 'A shop that sells things to people.', from: 'README.md', line: 0 },
      { text: '', from: '' },
    ])
    expect([packOf(atlas, 'web'), packOf(atlas, 'core/src')]).toEqual(['@shop/web', ''])
  })
  it('end a sentence of others before the next one', () => {
    expect(['Sells tea', 'Sells tea.', 'Sells what? ', 'See "Tea."', 'Sells tea (and more)', '茶を売る。'].map(closed)).toEqual(['Sells tea.', 'Sells tea.', 'Sells what?', 'See "Tea."', 'Sells tea (and more).', '茶を売る。'])
  })
  it('and from the papers that list it, the nearest first', () => {
    const papers = {
      'README.md': `${SHOP['README.md']}\n- \`core\`: works out the prices\n- \`web/src/app.tsx\`: the way in\n- \`store/db\`: said from afar\n- \`gone/away\`: is not there\n`,
      'CLAUDE.md': '# Notes\n\n```\nshop/\n├── core/    # said by the second paper\n└── web/     # said by its own package too\n```\n',
      'store/README.md': '- [db](./db): where all is kept\n',
    }
    const atlas = atlasOf({ ...SHOP, ...papers })
    expect(['core/src', 'web/src/app.tsx', 'store/db', 'web'].map((id) => aboutOf(atlas, id))).toEqual([
      { text: 'Works out the prices', from: 'README.md', line: 5 },
      { text: 'The way in', from: 'README.md', line: 6 },
      { text: 'Where all is kept', from: 'store/README.md', line: 1 },
      { text: 'What people see', from: 'web/package.json', line: 0 },
    ])
  })
  it('come with an icon', () => {
    const atlas = atlasOf(SHOP)
    expect(['', 'web', 'store', 'store/db', 'web/src/app.tsx', 'system:postgres'].map((id) => iconOf(atlas, id))).toEqual(['boxes', 'monitor', 'database', 'database', 'file-code', 'database'])
    expect(sortOf(atlasOf({ 'x/a.sql': '\n\n', 'x/b.sql': '', 'y.js': '' }), 'x')).toBe('data')
    expect(languagesOf({ languages: { ts: 30, css: 10 } })).toEqual([{ id: 'ts', title: 'TypeScript', share: 0.75 }, { id: 'css', title: 'CSS', share: 0.25 }])
  })
})

describe('by its layers', () => {
  const book = { layers: [{ id: 'top', title: 'Pages' }, { id: 'low', title: 'Data' }], parts: { web: { layer: 'top' }, 'store/routes': { layer: 'top' }, store: { layer: 'low' }, gone: { layer: 'no such' } } }
  it('a part is in its own, or in that of the folder over it', () => {
    const atlas = atlasOf(SHOP, { book })
    expect(['web/src/app.tsx', 'store/db', 'store/routes/orders.ts'].map((id) => layerOf(atlas, id).title)).toEqual(['Pages', 'Data', 'Pages'])
    expect(layerOf(atlas, 'core/src')).toBeNull()
  })
  it('a part of another layer than its folder stands beside it, and the folder keeps the rest', () => {
    const atlas = atlasOf(SHOP, { book })
    const by = layered(atlas)
    expect(by.root.parts).toEqual(['core/src', 'store', 'web', 'system:postgres', 'store/routes'])
    expect(by.get('store')).toMatchObject({ rest: true, files: 2, parts: ['store/db'] })
    expect([labelOf(by, 'store'), labelOf(by, 'store/routes')]).toEqual(['store (rest)', 'store/routes'])
    expect(by.standing('store')).toEqual(['store', 'store/routes'])
    expect(roadsIn(by, '')).toContain('routes -> store')
    expect(atlas.get('store').files).toBe(3)
  })
})

describe('looking for something', () => {
  it('takes the whole word first, then its beginning, then the letters in order', () => {
    const all = ['cart', 'cartItem', 'shopCart', 'discarted', 'c-a-r-t'].map((text) => score(text, 'cart'))
    expect(all).toEqual([...all].sort((a, b) => b - a))
    expect(score('store', 'cart')).toBe(0)
  })
  it('finds parts, names, addresses and tables', () => {
    const atlas = atlasOf(SHOP, { book: { parts: { store: { title: 'Keeper' } } } })
    expect(search(atlas, 'keep').parts.map(({ id }) => id)).toEqual(['store'])
    expect(search(atlas, 'store/r').parts[0].id).toBe('store/routes')
    expect(search(atlas, 'orders').names.map(({ path, line, what }) => [path, line, what])).toEqual([['store/db/index.ts', 3, ''], ['store/db/index.ts', 3, 'table'], ['store/routes/orders.ts', 3, 'address']])
    expect(search(atlas, ' ')).toEqual({ parts: [], names: [] })
  })
})

describe('a few parts alone', () => {
  it('keep the roads between them, whatever their levels', () => {
    const atlas = atlasOf(SHOP)
    const small = sketch(atlas, ['store/db', 'web', 'core/src', 'web', 'nope'])
    expect(small.root.parts).toEqual(['store/db', 'web', 'core/src'])
    expect(roadsIn(small, '')).toEqual(['core -> db', 'web -> core'])
    expect(aroundOf(atlas, 'core/src')).toEqual(['core/src', 'web', 'store', 'store'])
  })
  it('show a project at a glance: what is in its large folders, while they stay few', () => {
    const atlas = atlasOf(SHOP)
    expect(glanceOf(atlas)).toEqual(['core/src', 'store/db', 'store/routes', 'web/src/pages', 'web/src/parts', 'system:postgres'])
    expect(glanceOf(atlas, 4)).toEqual(['core/src', 'store', 'web', 'system:postgres'])
  })
  it('show a small project by its files, those that have most to do with each other when they are many', () => {
    const files = { 'src/app.js': "import { log } from './log.js'\nimport { all } from './store.js'", 'src/log.js': 'export const log = 1', 'src/store.js': "import { log } from './log.js'\nexport const all = 2" }
    expect(glanceOf(atlasOf(files))).toEqual(['src/app.js', 'src/log.js', 'src/store.js'])
    expect(glanceOf(atlasOf({ ...files, 'index.js': "import './src/app.js'" }))).toEqual(['src/app.js', 'index.js', 'src/log.js', 'src/store.js'])
    const alone = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`src/a${i}.js`, 'export const a = 1']))
    expect(glanceOf(atlasOf({ ...alone, ...files }), 3)).toEqual(['src/app.js', 'src/log.js', 'src/store.js'])
    expect(glanceOf(atlasOf({ 'src/log.js': 'export const log = 1' }))).toHaveLength(1)
  })
})

describe('two states', () => {
  const before = readProject(SHOP, { commit: 'c1' })
  const { 'store/routes/orders.ts': orders, 'core/src/tax.ts': tax, ...rest } = SHOP
  const after = readProject({ ...rest, 'store/api/orders.ts': orders, 'core/src/price.ts': 'export const price = 2\nexport type Price = 1', 'mail/send.ts': "import { price } from '../core/src/price'", 'mail/text.ts': '' }, { commit: 'c2' })
  const moved = new Map([['store/routes/orders.ts', 'store/api/orders.ts']])
  const atlas = new Atlas({ before, after, moved, sizes: new Map([['core/src/price.ts', [1, 2]]]), name: 'shop', book: tidy({}) })
  it('mark what is new, gone, changed or moved', () => {
    expect(['mail', 'core/src/tax.ts', 'core/src/price.ts', 'core/src', 'web'].map((id) => atlas.get(id).was)).toEqual(['new', 'gone', 'changed', 'changed', ''])
    expect(atlas.get('store/api/orders.ts')).toMatchObject({ moved: 'store/routes/orders.ts', was: 'changed' })
    expect(atlas.get('store/routes')).toBeNull()
    expect(atlas.get('core/src/price.ts')).toMatchObject({ more: 1, less: 2 })
    expect(atlas.get('mail').count).toEqual({ new: 2, gone: 0 })
  })
  it('mark their links, those of a file that moved being the same', () => {
    expect(atlas.road('store', 'core/src')).toMatchObject({ was: 'gone' })
    expect(atlas.road('mail', 'core/src')).toMatchObject({ was: 'new' })
    expect(atlas.road('web', 'core/src')).toMatchObject({ was: '' })
    expect(atlas.links.find(({ from, to }) => from === 'store/api/orders.ts' && to === 'store/db/index.ts').was).toBe('')
  })
})
