// What is inside the files: their functions, classes and types, and which of them calls which, over files, folders,
// languages and the network.
import { describe, expect, it } from 'vitest'
import { feltFrom } from '../../../internal/extensions/builtin/architecture/ai/code.js'
import { reachWords } from '../../../internal/extensions/builtin/architecture/map/tales.js'
import { enter, pairsOf } from '../../../internal/extensions/builtin/architecture/map/things.js'
import { deskOf, readProject } from './read-project.js'

const desk = await deskOf()
const deepOf = (files) => desk.deep(readProject(files))

// held says what is in a file, each thing in one line: 'method Shop.sell 10-13'.
const held = async (path, text) => (await deepOf({ [path]: text }).one(path)).things.map(({ kind, id, line, end }) => `${kind} ${id} ${line}-${end}`)
// callers says who uses something of a file, over the whole project: 'src/shop.js#Shop.sell:12 call'.
async function callers(files, path, id) {
  const { by } = await deepOf(files).users(path)
  return (by.get(id) ?? []).map((use) => `${use.path}#${use.id}:${use.line} ${use.how}`).sort()
}

describe('a file that cannot be read', () => {
  it('stops nobody who comes to it on the way to something else', async () => {
    const deep = deepOf({
      'src/base.js': 'export class Base {\n  open() {}\n}\n',
      'src/box.js': "import { Base } from './base.js'\nexport class Box extends Base {\n  shut() {}\n}\n",
      'src/use.js': "import { Box } from './box.js'\nexport function go() {\n  const box = new Box()\n  box.open()\n  box.shut()\n}\n",
    })
    const { texts } = deep
    deep.texts = async (state, paths) => new Map([...(await texts(state, paths))].filter(([path]) => path !== 'src/base.js'))
    expect(await deep.one('src/base.js')).toBeNull()
    const { places, uses } = await deep.one('src/use.js')
    const found = await Promise.all(uses[places.get('go')].map((use) => deep.lead(use)))
    // What its class has from there is told of the class.
    expect(found.map(({ path, id, sure }) => `${path}#${id} ${sure}`)).toEqual(['src/box.js#Box true', 'src/box.js#Box false', 'src/box.js#Box.shut true'])
  })
})

describe('what a file holds', () => {
  it('in TypeScript: functions, classes with their methods, types, values and components', async () => {
    const text = `import { save } from './db'
export const PRICE = 3
export interface Cart { cups: number }
export class Shop {
  constructor(private readonly db: Db) {}
  async sell(cart: Cart) {
    return save(cart)
  }
}
export const total = (cart: Cart) => {
  return cart.cups * PRICE
}
export default function Page({ cart }: { cart: Cart }) {
  return <main>{total(cart)}</main>
}
`
    expect(await held('src/page.tsx', text)).toEqual([
      'value PRICE 2-2',
      'type Cart 3-3',
      'class Shop 4-9',
      'method Shop.constructor 5-5',
      'method Shop.sell 6-8',
      'function total 10-12',
      'component Page 13-15',
    ])
  })
  it('with what is said over each, and what it takes', async () => {
    const one = await deepOf({ 'a.ts': '/**\n * What a cart comes to.\n * @param cart the cart\n */\nexport function total(cart: Cart): Money {\n  return cart\n}\n\n// vat takes its part.\nfunction vat() {}\n' }).one('a.ts')
    expect(one.things.map(({ about }) => about)).toEqual(['What a cart comes to.', 'vat takes its part.'])
    expect(one.things[0].sign).toBe('(cart: Cart): Money')
  })
  it('with what one calls it with, also where it is handed to another to be made of', async () => {
    const text = `export const onlyStaff = createMiddleware(async (context, next) => {
  await next()
})
const Total = memo(function Total({ of, sum = 0 }: Props) { return sum })
const single = one => one
const typed = async (id: string): Promise<Map<string, number>> => load(id)
const later = (id: string): (() => void) => () => {}
const plain = (id): () => void => {
  return () => {}
}
const either = (a: number): string | { x: number } => a
function shape(a: number): { x: number } {
  return { x: a }
}
function wide(
  a: number,
  b: string,
): void {}
const NAMES = LIST.map((one) => one.name)
const slow = new Promise((go) => setTimeout(go))
const format = (one: Money): string => FORMAT.format(one.cents / 100)
`
    const { things } = await deepOf({ 'a.tsx': text }).one('a.tsx')
    expect(things.map(({ name, kind, sign }) => `${kind === 'component' ? 'function' : kind} ${name}${sign ?? ''}`)).toEqual([
      'function onlyStaff(context, next)',
      'function Total({ of, sum = 0 }: Props)',
      'function single(one)',
      'function typed(id: string): Promise<Map<string, number>>',
      'function later(id: string): (() => void)',
      'function plain(id): () => void',
      'function either(a: number): string | { x: number }',
      'function shape(a: number): { x: number }',
      'function wide(a: number, b: string): void',
      // What only runs over a list is a value, and no function.
      'value NAMES',
      'value slow',
      // What it calls has its name too.
      'function format(one: Money): string',
    ])
  })
  it.each([
    ['app/main.py', 'class Till:\n    def open(self):\n        return self.count()\n\n    def count(self):\n        return 0\n\n\n@app.post("/orders")\ndef order(cart):\n    return Till()\n', ['class Till 1-6', 'method Till.open 2-3', 'method Till.count 5-6', 'function order 10-11']],
    ['core/price.go', 'package core\n\ntype Desk struct {\n\tdb *Store\n}\n\nfunc (d *Desk) Sell() error {\n\treturn d.db.Save()\n}\n\nfunc Price() int { return 1 }\n', ['type Desk 3-5', 'method Desk.Sell 7-9', 'function Price 11-11']],
    ['src/lib.rs', 'pub struct Desk { db: Store }\n\nimpl Desk {\n    pub fn sell(&self) -> u32 {\n        self.db.save()\n    }\n}\n\npub fn price() -> u32 { 1 }\n', ['type Desk 1-1', 'method Desk.sell 4-6', 'function price 9-9']],
    ['Shop.java', 'package shop;\n\npublic class Shop {\n    private final Desk desk;\n\n    public int sell(Cart cart) {\n        return desk.save(cart);\n    }\n}\n', ['class Shop 3-9', 'method Shop.sell 6-8']],
    ['Shop.cs', 'namespace Shop;\n\npublic class Shop\n{\n    public async Task<int> Sell(Cart cart)\n    {\n        return await desk.Save(cart);\n    }\n}\n', ['class Shop 3-9', 'method Shop.Sell 5-8']],
    ['app/shop.rb', 'class Shop\n  def sell(cart)\n    Desk.save(cart)\n  end\nend\n', ['class Shop 1-5', 'method Shop.sell 2-4']],
    ['app/Shop.php', '<?php\nclass Shop\n{\n    public function sell(Cart $cart): int\n    {\n        return $this->desk->save($cart);\n    }\n}\n', ['class Shop 2-8', 'method Shop.sell 4-7']],
    ['src/shop.c', '#include "desk.h"\n\nstatic int total(int cups) {\n    return cups * 3;\n}\n\nint sell(int cups)\n{\n    return save(total(cups));\n}\n', ['function total 3-5', 'function sell 7-10']],
  ])('in %s', async (path, text, said) => {
    expect((await held(path, text)).filter((one) => !one.startsWith('value') && !one.startsWith('start'))).toEqual(said)
  })
  it('a table of a migration, and an address that has no function of a name', async () => {
    expect(await held('db/001.sql', 'CREATE TABLE orders (\n  id uuid primary key\n);\n')).toEqual(['table orders 1-3'])
    expect(await held('src/routes.js', "import { Router } from 'express'\nconst orders = Router()\norders.post('/orders', async (req, res) => {\n  res.end()\n})\n")).toEqual(['value orders 2-2', 'route POST /orders 3-5'])
  })
})

describe('who calls it', () => {
  const DB = { 'src/db/index.ts': "export { save } from './orders'\n", 'src/db/orders.ts': 'export function save(sum: number) {\n  return sum\n}\nexport const spare = 1\n' }
  it('by the names files import, also where another file only passes them on', async () => {
    const files = { ...DB, 'src/shop.ts': "import { save as keep } from './db/index'\n\nexport class Shop {\n  sell() {\n    return keep(3)\n  }\n}\n" }
    expect(await callers(files, 'src/db/orders.ts', 'save')).toEqual(['src/db/index.ts#text:1 name', 'src/shop.ts#Shop.sell:5 call'])
    expect(await callers(files, 'src/db/orders.ts', 'spare')).toEqual([])
  })
  it('through an object that gathers what others hold', async () => {
    const files = {
      'client/index.js': "import * as orders from './orders.js'\nimport * as stock from './stock.js'\n\nexport const api = { orders, shelf: stock }\n",
      'client/orders.js': 'export const place = (cart) => cart\n',
      'client/stock.js': 'export const left = () => 1\n',
      'pages/checkout.jsx': "import { api } from '../client/index.js'\n\nexport function Checkout({ cart }) {\n  const buy = () => api.orders.place(cart)\n  return <button onClick={buy}>{api.shelf.left()}</button>\n}\n",
    }
    expect(await callers(files, 'client/orders.js', 'place')).toEqual(['pages/checkout.jsx#Checkout:4 call'])
    expect(await callers(files, 'client/stock.js', 'left')).toEqual(['pages/checkout.jsx#Checkout:5 call'])
  })
  it('through the type of what a class was handed', async () => {
    const files = {
      'src/store.ts': 'export class Store {\n  save(cart: string) {\n    return cart\n  }\n  drop() {}\n}\n',
      'src/shop.ts': "import { Store } from './store'\n\nexport class Shop {\n  constructor(private readonly store: Store) {}\n  sell() {\n    return this.store.save('tea')\n  }\n}\n\nexport function clear(store: Store) {\n  store.drop()\n}\n",
    }
    // Where a file is all about one class its methods go by their own names.
    expect(await callers(files, 'src/store.ts', 'save')).toEqual(['src/shop.ts#Shop.sell:6 call'])
    expect(await callers(files, 'src/store.ts', 'drop')).toEqual(['src/shop.ts#clear:11 call'])
  })
  it('through a variable that says what it is, or was made as one', async () => {
    const files = {
      'src/store.ts': 'export class Store {\n  save(cart: string) {\n    return cart\n  }\n  drop() {}\n}\n',
      'src/main.ts': "import { Store } from './store'\n\nconst store = new Store()\n\nexport function sell() {\n  return store.save('tea')\n}\n",
      'src/store.test.ts': "import { Store } from './store'\n\nlet sut: Store\nbeforeEach(() => {\n  sut = new Store()\n})\nit('drops', () => {\n  sut.drop()\n})\n",
    }
    expect(await callers(files, 'src/store.ts', 'save')).toEqual(['src/main.ts#sell:6 call'])
    expect((await callers(files, 'src/store.ts', 'drop')).map((one) => one.replace(/#.*:/, ':'))).toEqual(['src/store.test.ts:8 call'])
    // In one file too, where another class has a method of that name.
    const { things, uses } = await deepOf({ 'src/all.ts': 'class Shelf {\n  save() {}\n}\nclass Store {\n  save() {}\n}\nconst store = new Store()\nexport const sell = () => store.save()\n' }).one('src/all.ts')
    expect(uses[things.findIndex(({ name }) => name === 'sell')].map(({ own, how }) => `${things[own].id} ${how}`)).toEqual(['store name', 'Store.save call'])
  })
  it('through an interface, where one class alone answers for it', async () => {
    const files = {
      'src/main/java/shop/Orders.java': 'package shop;\n\npublic interface Orders {\n    int place(String cart);\n}\n',
      'src/main/java/shop/OrdersInStore.java': 'package shop;\n\npublic class OrdersInStore implements Orders {\n    public int place(String cart) {\n        return 1;\n    }\n}\n',
      'src/main/java/shop/web/Till.java': 'package shop.web;\n\nimport shop.Orders;\n\npublic class Till {\n    private final Orders orders;\n\n    int sell() {\n        return orders.place("tea");\n    }\n}\n',
    }
    expect(await callers(files, 'src/main/java/shop/OrdersInStore.java', 'OrdersInStore.place')).toEqual(['src/main/java/shop/web/Till.java#Till.sell:9 call'])
  })
  it('in Go over the files of a package, and from another one', async () => {
    const files = {
      'go.mod': 'module x.com/shop',
      'core/desk.go': 'package core\n\ntype Desk struct {\n\tdb *Store\n}\n\nfunc (d *Desk) Sell() error {\n\treturn d.db.Save()\n}\n',
      'core/store.go': 'package core\n\ntype Store struct{}\n\nfunc (s *Store) Save() error { return nil }\n',
      'web/page.go': 'package web\n\nimport "x.com/shop/core"\n\nfunc Page(desk *core.Desk) error {\n\treturn desk.Sell()\n}\n',
    }
    expect(await callers(files, 'core/store.go', 'Store.Save')).toEqual(['core/desk.go#Desk.Sell:8 call'])
    expect(await callers(files, 'core/desk.go', 'Desk.Sell')).toEqual(['web/page.go#Page:6 call'])
  })
  it('in Python through what a class keeps of its own', async () => {
    const files = {
      'shop/__init__.py': '',
      'shop/orders.py': 'class Orders:\n    def add(self, cart):\n        return cart\n',
      'shop/till.py': 'from .orders import Orders\n\n\nclass Till:\n    def __init__(self):\n        self.orders = Orders()\n\n    def sell(self, cart):\n        return self.orders.add(cart)\n',
    }
    expect(await callers(files, 'shop/orders.py', 'Orders.add')).toEqual(['shop/till.py#sell:9 call'])
  })
  it('over an address', async () => {
    const files = {
      'web/orders.js': "export async function place(cart) {\n  return fetch('/api/orders', { method: 'POST', body: JSON.stringify(cart) })\n}\n",
      'api/server.js': "import express from 'express'\nimport { add } from './add.js'\nconst app = express()\napp.post('/api/orders', (req, res) => add(req.body))\n",
      'api/add.js': 'export const add = (cart) => cart\n',
    }
    expect(await callers(files, 'api/add.js', 'add')).toEqual(['api/server.js#POST /api/orders:4 call'])
  })
  it('is found by its name where very many use its file, and how many were not looked into is said', async () => {
    const many = (count, make) => Object.fromEntries(Array.from({ length: count }, (_, i) => make(i)))
    const files = {
      'db/store.ts': 'export function open() {}\nexport function close() {}\nexport default function all() {}\n',
      ...many(150, (i) => [`app/a${i}.ts`, `import { open } from '../db/store'\nexport const a${i} = () => open()\n`]),
      'app/z.ts': "import { close } from '../db/store'\nexport const stop = () => close()\n",
      'app/zz.ts': "import all from '../db/store'\nexport const every = () => all()\n",
    }
    const desk = await deskOf()
    const state = readProject(files)
    const deep = desk.deep(state)
    const by = async (id) => {
      const { by, left } = await deep.usersOf('db/store.ts', id)
      return [(by.get(id) ?? []).length, left]
    }
    expect([await by('close'), await by('open')]).toEqual([[1, 0], [150, 0]])
    // What is given without a name may be called anything: of those that use the file eighty are looked into.
    expect((await by('all'))[1]).toBe(72)
    const atlas = desk.atlas({ after: state, name: 'shop' })
    const { felt } = await feltFrom(desk, atlas, 'db/store.ts#close')
    expect(reachWords(atlas, felt, 'close')).toContain('- stop (app/z.ts:2), 1 call away')
    expect(reachWords(atlas, felt, 'close')).not.toContain('not looked into')
    const { felt: other } = await feltFrom(desk, atlas, 'db/store.ts#all')
    expect(reachWords(atlas, other, 'all')).toMatch(/72 files that use a file on the way were not looked into/)
  })
  it('counts the tests that do, and does not take one name for another', async () => {
    const files = { ...DB, 'src/db/orders.test.ts': "import { save } from './orders'\n\nit('saves', () => {\n  save(1)\n})\n", 'src/other.ts': "import { spare } from './db/orders'\n\nfunction save() {}\n\nexport const run = () => save()\n" }
    expect((await callers(files, 'src/db/orders.ts', 'save')).map((one) => one.replace(/#.*:/, ':'))).toEqual(['src/db/index.ts:1 name', 'src/db/orders.test.ts:4 call'])
  })
})

describe('what a change did inside a file', () => {
  const orders = ({ drop = '  drop() {\n    return 3\n  }\n', list = 2, more = '' } = {}) => `export class Orders {\n  save() {\n    return 1\n  }\n${drop}  list() {\n    return ${list}\n  }\n}\n${more}`
  const HELP = '\nexport function help() {\n  return 0\n}\n'
  // told says each thing with what became of it: 'Orders.list changed +1 -1'.
  async function told(was, is, path = 'orders.ts') {
    const side = async (text) => (text === null ? undefined : { one: await deepOf({ [path]: text }).one(path) })
    return pairsOf({ before: await side(was), after: await side(is) }, true).map(({ id, over, was: what, more, less }) => `${over ? `${over} > ` : ''}${id} ${what || 'same'}${more ? ` +${more}` : ''}${less ? ` -${less}` : ''}`)
  }
  it('names what is new, gone or changed, in the order it stands in', async () => {
    expect(await told(orders(), orders({ drop: '', list: 9 }))).toEqual(['save same', 'drop gone -3', 'list changed +1 -1'])
    expect(await told(null, orders())).toEqual(['save new +3', 'drop new +3', 'list new +3'])
    expect(await told(orders().replace('list', 'all'), orders())).toEqual(['save same', 'drop same', 'all gone -3', 'list new +3'])
  })
  it('knows a method again when its class is no longer alone in the file, or is so from now on', async () => {
    expect(await told(orders(), orders({ more: HELP }))).toEqual(['Orders same', 'help new +3', 'Orders > Orders.save same', 'Orders > Orders.drop same', 'Orders > Orders.list same'])
    expect(await told(orders({ more: HELP }), orders({ drop: '' }))).toEqual(['save same', 'drop gone -3', 'list same', 'help gone -3'])
    expect(await told(orders(), orders({ drop: '', more: HELP }))).toEqual(['Orders changed -3', 'help new +3', 'Orders > Orders.save same', 'Orders > Orders.drop gone -3', 'Orders > Orders.list same'])
  })
  it('and who calls it, on the map and beside it', async () => {
    const till = "import { Orders } from './orders'\n\nexport function sell(orders: Orders) {\n  return orders.save()\n}\n"
    const [before, after] = [readProject({ 'src/orders.ts': orders(), 'src/till.ts': till }, { commit: 'c1' }), readProject({ 'src/orders.ts': orders({ more: HELP }), 'src/till.ts': till }, { commit: 'c2' })]
    const atlas = desk.atlas({ before, after, moved: new Map(), sizes: new Map(), name: 'shop' })
    enter(atlas, await desk.insides(atlas, ['src/orders.ts', 'src/till.ts'], { users: true }))
    expect(atlas.linksOf('src/orders.ts#Orders.save', 'to').map(({ from, was }) => [from, was])).toEqual([['src/till.ts#sell', '']])
    expect(desk.ties(atlas, atlas.get('src/orders.ts#Orders.save')).used.map(({ id, was }) => [id, was])).toEqual([['sell', undefined]])
    expect(desk.ties(atlas, atlas.get('src/orders.ts#Orders')).used.map(({ id, was }) => [id, was])).toEqual([['sell', undefined]])
    expect(desk.ties(atlas, atlas.get('src/till.ts#sell')).uses.map(({ id, was }) => [id, was])).toEqual([['Orders.save', undefined], ['Orders', undefined]])
  })
})
