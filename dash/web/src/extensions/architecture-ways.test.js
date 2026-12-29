// The ways through a project: what happens from a page, an address or a command on, down to the data; and the way back,
// how far a change is felt and which tests would notice.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { feltIn, feltWords, Felt, startsOf } from '../../../internal/extensions/builtin/architecture/map/felt.js'
import { doorsOf, Found, keptOf, passesWords, titleOfDoor } from '../../../internal/extensions/builtin/architecture/map/found.js'
import { pairsOf } from '../../../internal/extensions/builtin/architecture/map/things.js'
import { markdownOf } from '../../../internal/extensions/builtin/architecture/map/told.js'
import { walk } from '../../../internal/extensions/builtin/architecture/read/walk.js'
import { lensOfFelt, spotOfFelt } from '../../../internal/extensions/builtin/architecture/view/spot.js'
import { deskOf, readProject } from './read-project.js'

const desk = await deskOf()

const SHOP = {
  'package.json': '{"name": "shop", "workspaces": ["web", "api", "money"]}',
  'web/package.json': '{"name": "@shop/web", "dependencies": {"@shop/money": "*"}}',
  'web/src/router.tsx': "import { CheckoutPage } from './pages/checkout'\nimport { CartPage } from './pages/cart'\n\nexport const pages = { '/checkout': CheckoutPage, '/cart': CartPage }\n",
  'web/src/client.ts': "export const orders = {\n  place: (cart: string) => fetch('/api/orders', { method: 'POST', body: cart }),\n}\n",
  'web/src/pages/checkout.tsx': "import { withVat } from '@shop/money'\nimport { orders } from '../client'\n\nexport function CheckoutPage({ cart }) {\n  const pay = () => orders.place(cart)\n  return <button onClick={pay}>{withVat(3)}</button>\n}\n",
  'web/src/pages/cart.tsx': "import { inCents } from '@shop/money'\n\nexport function CartPage() {\n  return <p>{inCents(3)}</p>\n}\n",
  'money/package.json': '{"name": "@shop/money", "main": "src/index.ts"}',
  'money/src/index.ts': "export { inCents } from './cents'\nexport { withVat } from './vat'\n",
  'money/src/cents.ts': 'export const inCents = (sum: number) => Math.round(sum * 100)\n',
  'money/src/vat.ts': "import { inCents } from './cents'\n\n// vatOf is what the state takes.\nexport function vatOf(sum: number) {\n  return sum * 0.2\n}\n\nexport function withVat(sum: number) {\n  return inCents(sum + vatOf(sum))\n}\n",
  'money/test/vat.test.ts': "import { withVat } from '../src/index'\n\nit('adds it', () => {\n  expect(withVat(1)).toBe(120)\n})\n",
  'api/package.json': '{"name": "@shop/api", "dependencies": {"express": "4", "pg": "8", "@shop/money": "*"}}',
  'api/src/server.ts': "import express from 'express'\nimport { place, refund } from './orders'\n\nconst app = express()\napp.post('/api/orders', async (req, res) => {\n  res.send(await place(req.body))\n})\napp.post('/api/orders/:id/refund', refund)\n",
  'api/src/orders.ts': "import { withVat } from '@shop/money'\nimport { save, move } from './db'\n\n// place takes the money, and keeps the order.\nexport async function place(cart: string) {\n  const sum = withVat(3)\n  return save(cart, sum)\n}\n\nexport async function refund(req, res) {\n  await move(req.params.id, 'refunded')\n}\n",
  'api/src/db.ts': "import { Pool } from 'pg'\n\nconst pool = new Pool()\n\nexport function save(cart: string, sum: number) {\n  return pool.query('INSERT INTO orders (cart, sum) VALUES ($1, $2)', [cart, sum])\n}\n\nexport function move(id: string, status: string) {\n  return pool.query('UPDATE orders SET status = $2 WHERE id = $1', [id, status])\n}\n",
  'api/migrations/001.sql': 'CREATE TABLE orders (\n  id uuid primary key,\n  cart text,\n  sum int\n);\n',
}
const at = (files = SHOP, commit) => readProject(files, { commit })
const mapOf = (files) => desk.atlas({ after: at(files), name: 'shop' })
const stepsOf = (flow) => flow.steps.map(({ name, data }) => [name, ...data.map(({ table, verbs, system }) => system ?? `${verbs.join('+')} ${table}`)].join(' · '))

describe('what happens from where something comes in', () => {
  it('knows the pages, addresses and commands of a project', () => {
    const atlas = mapOf()
    expect(doorsOf(atlas).map((door) => titleOfDoor(atlas, door)).sort()).toEqual(['POST /api/orders', 'POST /api/orders/:id/refund', 'Page Cart', 'Page Checkout'])
  })
  it('goes from a page over the network down to the table', async () => {
    const atlas = mapOf()
    const found = new Found(desk.deep(atlas.after))
    const door = doorsOf(atlas).find(({ kind, text }) => kind === 'page' && text === 'Checkout')
    const flow = await found.way(atlas, door)
    expect(stepsOf(flow)).toEqual(['CheckoutPage', 'orders.place', 'POST /api/orders', 'place', 'save · WRITE orders'])
    expect(flow.steps[2].via).toEqual({ kind: 'http', text: 'POST /api/orders' })
    expect(flow.steps[3].about).toBe('place takes the money, and keeps the order.')
    expect(passesWords(atlas, flow)).toBe('pages, web and api, down to PostgreSQL')
    // It is worked out once, and can be kept among the written ones.
    expect(await found.way(atlas, door)).toBe(flow)
    expect(keptOf(flow).steps[1]).toMatchObject({ from: 'web/src/pages/checkout.tsx#CheckoutPage' })
  })
})

describe('how far a change is felt', () => {
  // felt works it out between two states of the project, or for what a change of some functions would reach.
  async function felt(after, before = SHOP) {
    const [was, is] = [at(before), at(after, 'c2')]
    const atlas = desk.atlas({ before: was, after: is, moved: new Map(), sizes: new Map(), name: 'shop' })
    await desk.look(atlas, [...atlas.files.keys()].filter((path) => atlas.get(path)?.was))
    const starts = startsOf(atlas, (path) => pairsOf(desk.sides(atlas, path), true))
    return { atlas, starts, felt: await new Felt(atlas, desk.deep(is), starts).work(atlas) }
  }
  const named = (atlas, doors) => doors.map(({ door, far, was }) => `${titleOfDoor(atlas, door)} ${far}${was ? ` ${was}` : ''}`)
  const VAT = { ...SHOP, 'money/src/vat.ts': SHOP['money/src/vat.ts'].replace('sum * 0.2', 'sum * 0.22') }

  it('goes back along the calls to the pages and addresses, and hears which tests call it', async () => {
    const { atlas, starts, felt: got } = await felt(VAT)
    expect(starts.starts.map(({ id, was }) => [id, was])).toEqual([['vatOf', 'changed']])
    expect(named(atlas, got.doors)).toEqual(['Page Checkout 2', 'POST /api/orders 3'])
    expect(got.tests.map(({ path, to }) => [path, to.id])).toEqual([['money/test/vat.test.ts', 'withVat']])
    expect(got.untold).toEqual([])
    expect([got.far.get('money/src/vat.ts'), got.far.get('api/src/orders.ts'), got.far.get('api')]).toEqual([0, 2, 2])
    expect(got.far.has('web/src/pages/cart.tsx')).toBe(false)
    expect(feltIn(got)).toBe('Felt in 1 page and 1 address')
    // The way from there leads down to what changed.
    const flow = await got.flow(atlas, got.doors[0].id)
    expect(flow.steps.map(({ name }) => name)).toEqual(['CheckoutPage', 'withVat', 'vatOf'])
    expect(flow.steps[1].code).toBe('return <button onClick={pay}>{withVat(3)}</button>')
  })
  it('shows it on the map, also over a file that only hands on', async () => {
    const { atlas, felt: got } = await felt(VAT)
    const spot = spotOfFelt(atlas, atlas, got)
    expect([...spot.uses].map(({ from, to }) => `${from} > ${to}`).sort()).toEqual(['api/src/orders.ts > money/src/index.ts', 'api/src/server.ts > api/src/orders.ts', 'money/src/index.ts > money/src/vat.ts', 'web/src/client.ts > api/src/server.ts', 'web/src/pages/checkout.tsx > money/src/index.ts', 'web/src/pages/checkout.tsx > web/src/client.ts', 'web/src/router.tsx > web/src/pages/checkout.tsx'])
    expect(spot.tone).toBe('felt')
    const lens = lensOfFelt(got, { colours: { amber: '#fc0' } })
    const [, changed] = lens.tint(atlas.at('money/src'))
    const [, called] = lens.tint('api')
    expect(changed).toBeGreaterThan(called)
    expect([lens.tint('web/src/pages/cart.tsx'), lens.glows(atlas.at('money/src')), lens.glows('api')]).toEqual([null, true, false])
  })
  it('leaves out comments and spaces, and of a class what did not change', async () => {
    const { starts } = await felt({ ...SHOP, 'money/src/vat.ts': SHOP['money/src/vat.ts'].replace('// vatOf is', '// It is').replace('  return sum', '    return sum') })
    expect(starts.starts).toEqual([])
    const shop = (rate) => ({ ...SHOP, 'api/src/till.ts': `export class Till {\n  open() {\n    return 1\n  }\n  count() {\n    return ${rate}\n  }\n}\nexport const till = new Till()\n` })
    expect((await felt(shop(3), shop(2))).starts.starts.map(({ id }) => id)).toEqual(['Till.count'])
  })
  it('feels what only a text in backticks, a pattern or a long text says', async () => {
    const began = async (files, before) => (await felt({ ...SHOP, ...files }, { ...SHOP, ...before })).starts.starts.map(({ id }) => id)
    const ts = (sql, pattern, more = '') => ({ 'api/src/find.ts': `import { Pool } from 'pg'\n\nconst pool = new Pool()\n${more}\nexport const all = () => pool.query(\`\n  SELECT ${sql}\n  FROM orders\n\`)\n\nexport const isId = (text: string) => /${pattern}/.test(text)\n\nexport const page = (id: string) => \`<b>\${id}</b>\`\n` })
    expect(await began(ts('id, sum', '^\\d+$'), ts('id', '^\\d+$'))).toEqual(['all'])
    expect(await began(ts('id', '^\\w+$'), ts('id', '^\\d+$'))).toEqual(['isId'])
    expect(await began(ts('id', '^\\d+$', '// It keeps `them`.\n'), ts('id', '^\\d+$'))).toEqual([])
    const py = (sql, about) => ({ 'report/main.py': `import psycopg\n\ndef report(db):\n    \"\"\"${about}\n    \"\"\"\n    return db.execute(\n        \"\"\"\n        SELECT ${sql}\n        FROM orders\n        \"\"\"\n    )\n` })
    expect(await began(py('id, sum', 'All.'), py('id', 'All.'))).toEqual(['report'])
    expect(await began(py('id', 'All of them.'), py('id', 'All.'))).toEqual([])
  })
  it('takes of a value that holds many by their names only those who ask for one that changed', async () => {
    const shop = (settings, more = {}) => ({
      ...SHOP,
      'api/src/config.ts': `export const config = {\n${settings}\n}\n`,
      'api/src/tax.ts': "import { config } from './config'\n\nexport const taxed = (sum: number) => sum * config.rate\n",
      'api/src/mail.ts': "import { config as own } from './config'\n\nexport function send(text: string) {\n  return fetch(own?.mail, { method: 'POST', body: text })\n}\n",
      'api/src/start.ts': "import { config } from './config'\n\nexport function start() {\n  const { port, rate: tax } = config\n  return [port, tax]\n}\n",
      'api/src/show.ts': "import { config } from './config'\n\nexport const show = () => JSON.stringify(config)\n",
      ...more,
    })
    const [PORT, RATE, MAIL] = ['  port: 80,', '  rate: 0.2,', "  mail: 'http://mail',"]
    const was = shop([PORT, RATE, MAIL].join('\n'))
    const feels = async (after, before = was) => [...(await felt(after, before)).felt.nodes.values()].filter(({ far }) => far === 1).map(({ id }) => id).sort()
    expect(await feels(shop([PORT, '  rate: 0.22,', MAIL].join('\n')))).toEqual(['show', 'start', 'taxed'])
    expect(await feels(shop([PORT, RATE, "  mail: 'http://post',"].join('\n')))).toEqual(['send', 'show'])
    expect(await feels(shop([MAIL, RATE, PORT].join('\n')))).toEqual([])
    // One that is new is asked for by nobody who was there; one that came from elsewhere may be any of them.
    expect(await feels(shop([PORT, RATE, MAIL, '  most: 8,'].join('\n')))).toEqual(['show'])
    expect(await feels(shop([PORT, RATE, MAIL, '  ...process.env,'].join('\n')))).toEqual(['send', 'show', 'start', 'taxed'])
  })
  it('tells small values that stand together apart too', async () => {
    const shop = (values) => ({
      ...SHOP,
      'api/src/limits.ts': `${values.join('\n')}\n`,
      'api/src/tries.ts': "import { TRIES, WAIT as PAUSE } from './limits'\n\nexport const again = (count: number) => count < TRIES\nexport const wait = () => PAUSE\n",
      'api/src/size.ts': "import * as limits from './limits'\n\nexport const fits = (size: number) => size < limits.SIZE\n",
    })
    const [TRIES, WAIT, SIZE] = ['export const TRIES = 3', 'export const WAIT = 100 * TRIES', 'export const SIZE = 4096']
    const feels = async (after, before) => [...(await felt(shop(after), shop(before))).felt.nodes.values()].filter(({ far }) => far === 1).map(({ id }) => id).sort()
    expect(await feels([TRIES, WAIT, 'export const SIZE = 8192'], [TRIES, WAIT, SIZE])).toEqual(['fits'])
    // One that is made of another changes with it.
    expect(await feels(['export const TRIES = 4', WAIT, SIZE], [TRIES, WAIT, SIZE])).toEqual(['again', 'wait'])
    // A new one before the others gives the group another name, and changes none of them.
    expect(await feels(['export const MOST = 9', TRIES, WAIT, SIZE], [TRIES, WAIT, SIZE])).toEqual([])
    // Two stand each by itself, three as one.
    expect(await feels([TRIES, 'export const WAIT = 200', SIZE], [TRIES, SIZE])).toEqual(['wait'])
  })
  it('and those of a block of Go, where the bracket at its end belongs to none', async () => {
    const shop = (rows) => ({
      'go.mod': 'module shop\n\ngo 1.24\n',
      'money/rates.go': `package money\n\nconst (\n${rows.map((row) => `\t${row}\n`).join('')})\n`,
      'money/sum.go': 'package money\n\nfunc Sum(net int) int {\n\treturn net * Rate\n}\n\nfunc Many(count int) bool {\n\treturn count > Most\n}\n',
    })
    const feels = async (after, before) => [...(await felt(shop(after), shop(before))).felt.nodes.values()].filter(({ far }) => far === 1).map(({ id }) => id).sort()
    expect(await feels(['Most = 9', 'Rate = 4'], ['Most = 9', 'Rate = 3'])).toEqual(['Sum'])
    expect(await feels(['Most = 9', 'Rate = 3', 'More = 1'], ['Most = 9', 'Rate = 3'])).toEqual([])
    // What Go counts goes by its place.
    expect(await feels(['Least = iota', 'Most', 'Rate'], ['Most = iota', 'Rate'])).toEqual(['Many', 'Sum'])
  })
  it('knows a new address, and what no test calls', async () => {
    const more = { ...SHOP, 'api/src/server.ts': `${SHOP['api/src/server.ts']}app.delete('/api/orders/:id', drop)\n`.replace('place, refund }', 'drop, place, refund }'), 'api/src/orders.ts': `${SHOP['api/src/orders.ts']}\nexport function drop(req, res) {\n  return move(req.params.id, 'gone')\n}\n` }
    const { atlas, felt: got } = await felt(more)
    expect(named(atlas, got.doors)).toEqual(['DELETE /api/orders/:id 0 new'])
    expect(got.untold.map(({ id }) => id)).toEqual(['drop', 'DELETE /api/orders/:id'])
  })
  it('takes the function that answers an address before the line that gives it one', async () => {
    const go = (more, how) => ({ 'go.mod': 'module x.com/shop', 'web/server.go': `package web\n\nimport "net/http"\n\ntype Server struct{}\n\nfunc New() http.Handler {\n\tmux := http.NewServeMux()\n\ts := &Server{}\n\tmux.HandleFunc("GET /orders", s.list)\n${more}\treturn mux\n}\n`, 'web/orders.go': `package web\n\nimport "net/http"\n\nfunc (s *Server) list(w http.ResponseWriter, r *http.Request) {}\n${how}` })
    const drop = go('\tmux.HandleFunc("DELETE /orders/{id}", s.drop)\n', '\nfunc (s *Server) drop(w http.ResponseWriter, r *http.Request) {}\n')
    const { atlas, felt: got } = await felt(drop, go('', ''))
    expect(named(atlas, got.doors)).toEqual(['DELETE /orders/{id} 0 new'])
    expect(got.found.get(got.doors[0].id).node).toMatchObject({ path: 'web/orders.go', id: 'drop' })
    // The line alone, of a function that was there.
    const { felt: line } = await felt(drop, go('', '\nfunc (s *Server) drop(w http.ResponseWriter, r *http.Request) {}\n'))
    expect(line.doors.map(({ far }) => far)).toEqual([0])
    expect(line.found.get(line.doors[0].id).node.id).toBe('New')
  })
  it('takes a table that changed to those that ask it', async () => {
    const { atlas, starts, felt: got } = await felt({ ...SHOP, 'api/migrations/001.sql': SHOP['api/migrations/001.sql'].replace('sum int', 'sum bigint') })
    expect(starts.starts.map(({ id }) => id)).toEqual(['orders'])
    expect(named(atlas, got.doors)).toEqual(['Page Checkout 5', 'POST /api/orders/:id/refund 2', 'POST /api/orders 3'])
  })
  it('is told in the text one copies', async () => {
    const { atlas, felt: got } = await felt(VAT)
    expect(feltWords(atlas, got)).toEqual(['- Felt in `Page Checkout`, `POST /api/orders`', '- Tests that call it: `money/test/vat.test.ts`'])
    const compare = { title: 'VAT', headline: 'Nothing new', changes: [], from: 'main', to: 'vat', one: 'c1', two: 'c2', now: false }
    expect(markdownOf({ compare, atlas, book: { notes: {} }, felt: got })).toContain('### How far it is felt\n\n- Felt in `Page Checkout`')
    expect(markdownOf({ compare, atlas, book: { notes: {} } })).not.toContain('How far')
  })
  it('asks the same of a function nobody changed', async () => {
    const atlas = mapOf()
    const deep = desk.deep(atlas.after)
    const got = await new Felt(atlas, deep, { of: 'api/src/db.ts#move', starts: [{ path: 'api/src/db.ts', id: 'move' }] }).work(atlas)
    expect(named(atlas, got.doors)).toEqual(['POST /api/orders/:id/refund 1'])
    expect(got.tests).toEqual([])
  })
})

describe('the list of them', () => {
  afterEach(() => vi.useRealTimers())
  // lister has the ways of six doors, each of which ends when its turn is given.
  const lister = () => {
    const doors = Array.from({ length: 6 }, (_, n) => ({ id: `door${n}`, kind: 'route', text: `GET /${n}`, path: `src/${n}.js`, line: 1 }))
    const found = new Found({})
    const ends = new Map()
    found.doors = doors
    found.way = vi.fn((_, door) => new Promise((end) => ends.set(door.id, (steps) => end({ ...door, steps: steps.map((name) => ({ name, path: door.path, systems: [], data: [{ table: name, verbs: ['READ'] }] })) }))))
    const atlas = { at: () => null }
    return { found, ends, atlas }
  }
  it('is worked out some at a time, side by side, and does not wait for a slow one to show the others', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    const { found, ends, atlas } = lister()
    const news = vi.fn()
    const work = found.fill(atlas, { news })
    await vi.advanceTimersByTimeAsync(10)
    expect(found.way).toHaveBeenCalledTimes(6)
    ends.get('door0')(['orders'])
    await vi.advanceTimersByTimeAsync(200)
    expect([news.mock.calls.length, found.shown.length]).toEqual([0, 0])
    await vi.advanceTimersByTimeAsync(1500)
    expect([news.mock.calls.length, found.shown.map(({ id }) => id)]).toEqual([1, ['door0']])
    for (const [i, end] of [...ends.values()].entries()) end(i === 3 ? ['orders', 'lines', 'stock'] : ['orders'])
    await vi.advanceTimersByTimeAsync(100)
    await work
    // The one that says most comes first of those that came together.
    expect(found.shown.map(({ id }) => id)).toEqual(['door0', 'door3', 'door1', 'door2', 'door4', 'door5'])
    expect([found.ended, found.busy]).toEqual([true, false])
  })
})

describe('what a walkthrough tells', () => {
  const told = async (files, path, id) => (await walk(desk.deep(readProject(files)), { path, id })).steps
  const names = (steps) => steps.map(({ to }) => to.id)
  // work is a function that does as much as so many others of its file.
  const work = (name, count) => `export function ${name}(job) {\n${Array.from({ length: count }, (_, n) => `  ${name}${n}(job)\n`).join('')}  return job\n}\n${Array.from({ length: count }, (_, n) => `function ${name}${n}(job) {\n  job.push(${n})\n  job.sort()\n  return job\n}\n`).join('')}`
  const tool = (sizes) => ({
    'src/main.js': `${Object.keys(sizes).map((name) => `import { ${name} } from './${name}.js'\n`).join('')}\nfunction main(job) {\n${Object.keys(sizes).map((name) => `  ${name}(job)\n`).join('')}}\n\nfunction help() {}\n`,
    ...Object.fromEntries(Object.entries(sizes).map(([name, size]) => [`src/${name}.js`, work(name, size)])),
  })
  it('is no less of a program without data once more of it does much', async () => {
    const few = names(await told(tool({ read: 8, check: 3, pack: 8, write: 8 }), 'src/main.js', 'main'))
    const more = names(await told(tool({ read: 20, check: 3, pack: 20, write: 20 }), 'src/main.js', 'main'))
    for (const steps of [few, more]) expect(steps).toEqual(expect.arrayContaining(['read', 'check', 'pack', 'write']))
    expect(more.length).toBeLessThanOrEqual(14)
    expect(more.length).toBeGreaterThanOrEqual(few.length)
  })
  it('hangs together: each step begins where one before it has led', async () => {
    const files = tool({ read: 20, check: 3, pack: 20, write: 20 })
    for (const name of ['read', 'pack']) files[`src/${name}.js`] += `\nexport const deep${name} = 1\n`
    const steps = await told(files, 'src/main.js', 'main')
    const been = new Set(['main'])
    for (const { from, to } of steps) {
      expect(been).toContain(from.id)
      been.add(to.id)
    }
  })
  it('leaves out what all of the project calls, also over a file that hands it on', async () => {
    const shop = (users) => ({
      'shared/log.js': 'export function log(words) {\n  const line = words.join()\n  const time = Date.now()\n  return print(time, line)\n}\nfunction print() {}\n',
      'shared/index.js': "export { log } from './log.js'\n",
      'app/place.js': "import { log } from '../shared/index.js'\nimport { save } from '../db/save.js'\n\nexport function place(cart) {\n  log(['placed'])\n  save(cart)\n}\n",
      'db/save.js': "import { Pool } from 'pg'\nconst pool = new Pool()\nexport function save(cart) {\n  return pool.query('INSERT INTO orders (cart) VALUES ($1)', [cart])\n}\n",
      ...Object.fromEntries(Array.from({ length: users }, (_, n) => [`more/a${n}.js`, "import { log } from '../shared/index.js'\nlog([])\n"])),
    })
    expect(names(await told(shop(2), 'app/place.js', 'place'))).toEqual(['log', 'save'])
    expect(names(await told(shop(30), 'app/place.js', 'place'))).toEqual(['save'])
  })
})
