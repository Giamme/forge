// What a type has and who answers for it: how one gets from a call to the code that runs, over fields, interfaces and the
// classes made after them, in the languages that say it in as many ways; and who uses such a class without naming it.
import { describe, expect, it, vi } from 'vitest'
import { insideOf } from '../../../internal/extensions/builtin/architecture/read/inside.js'
import { factsOf } from '../../../internal/extensions/builtin/architecture/read/languages.js'
import { standsIn } from '../../../internal/extensions/builtin/architecture/read/types.js'
import { walk } from '../../../internal/extensions/builtin/architecture/read/walk.js'
import { deskOf, linksIn, readProject } from './read-project.js'

const desk = await deskOf()
const deepOf = (files) => desk.deep(readProject(files))
const at = ({ path, id }) => `${path}#${id}`
// uses says where all that a function calls leads: 'core/till.go#Till.Count:9 call'.
async function uses(files, path, id) {
  const deep = deepOf(files)
  const one = await deep.one(path)
  const some = one.uses[one.places.get(id)].filter(({ how }) => how !== 'name' && how !== 'type')
  await deep.led(some.filter((use) => use.path))
  return some.map((use) => `${at(use.path ? deep.leads(use) : { path, id: one.things[use.own].id })}:${use.lines.join(',')} ${use.how}`)
}
// users says who uses something, over the whole project: 'src/shop.js#Shop.sell:12 call through Orders'.
async function users(files, path, id) {
  const { by } = await deepOf(files).users(path)
  return (by.get(id) ?? []).map((use) => `${at(use)}:${use.line} ${use.how}${use.through ? ` through ${use.through}` : ''}`).sort()
}
// way is what happens from a function on: 'pg/orders.go#Save WRITE orders'.
const way = async (files, path, id) => (await walk(deepOf(files), { path, id })).steps.map(({ to, data }) => [at(to), ...data.map(({ table, verbs, system }) => system ?? `${verbs.join('+')} ${table}`)].join(' '))

const MOD = { 'go.mod': 'module x.com/shop\n' }

describe('the types of Go, all files of a folder being one', () => {
  const APP = {
    ...MOD,
    'core/app.go': 'package core\n\ntype App struct {\n\tDesk\n\ttills map[string]*Till\n\tOnSale func() *Till\n}\n\ntype Desk struct{ name string }\n\nfunc (d *Desk) Open() error { return nil }\n',
    'core/till.go': 'package core\n\ntype Till struct{ sum int }\n\nfunc (t *Till) Count() int { return t.sum }\n\nfunc (a *App) Till(name string) *Till { return a.tills[name] }\n\nfunc (a *App) All() []*Till { return nil }\n\nfunc NewTill() (*Till, error) { return &Till{}, nil }\n',
  }
  const page = (body) => ({ ...APP, 'web/page.go': `package web\n\nimport "x.com/shop/core"\n\ntype page struct{ app *core.App }\n\nfunc (p *page) show() int {\n${body}}\n` })
  it.each([
    ['a method of what it is made of', '\treturn p.app.Open()\n', ['core/app.go#Desk.Open:8 call']],
    ['what a function gives back', '\ttill := p.app.Till("one")\n\treturn till.Count()\n', ['core/till.go#App.Till:8 call', 'core/till.go#Till.Count:9 call']],
    ['one call after the other', '\treturn p.app.Till("two").Count()\n', ['core/till.go#App.Till:8 call', 'core/till.go#Till.Count:8 call']],
    ['each of a list', '\tfor _, one := range p.app.All() {\n\t\tone.Count()\n\t}\n\treturn 0\n', ['core/till.go#App.All:8 call', 'core/till.go#Till.Count:9 call']],
    ['the first of what a function gives', '\ttill, err := core.NewTill()\n\tif err != nil {\n\t\treturn 0\n\t}\n\treturn till.Count()\n', ['core/till.go#NewTill:8 call', 'core/till.go#Till.Count:12 call']],
    ['a field that holds a function', '\treturn p.app.OnSale().Count()\n', ['core/till.go#Till.Count:8 call']],
    ['nothing where a name of its own hides the package', '\tcore := load()\n\treturn core.Count()\n', []],
  ])('leads to %s', async (_, body, said) => {
    expect(await uses(page(body), 'web/page.go', 'page.show')).toEqual(said)
  })
  it('says of each file what its types have, and what its functions give', () => {
    const { types, gives } = factsOf('core/store.go', 'package core\n\nimport "context"\n\ntype Store interface {\n\tGet(ctx context.Context, id string) (*Order, error)\n\tClose()\n}\n\ntype pg struct {\n\tbase\n\tdb, spare *Pool\n\tnames []string\n}\n\nvar _ Store = (*pg)(nil)\n\nfunc (p *pg) Get(ctx context.Context, id string) (*Order, error) { return nil, nil }\n\nfunc New(db *Pool) *pg { return &pg{db: db} }\n\nfunc size() int { return 1 }\n')
    expect(types.split(';').sort()).toEqual(['Store ? Get22:Order Close00', 'pg * +base .db:Pool .spare:Pool =Store Get22:Order'])
    expect(gives).toBe('New:pg')
  })
  it('takes a text in backticks as it stands, also one that ends with a backslash', async () => {
    const files = { ...MOD, 'a.go': 'package a\n\nfunc run() {\n\tprint(`C:\\`)\n\tstop()\n}\n\nfunc stop() {}\n' }
    expect(await uses(files, 'a.go', 'run')).toEqual(['a.go#stop:5 call'])
  })
  it('takes the file that is not only for some systems', async () => {
    const lock = (body) => `package disk\n\ntype File struct{}\n\nfunc (f *File) Lock() { ${body} }\n`
    const files = { ...MOD, 'disk/lock_windows.go': lock('a()'), 'disk/lock_unix.go': lock('b()'), 'disk/use.go': 'package disk\n\nfunc use(f *File) { f.Lock() }\n' }
    const deep = deepOf(files)
    expect(deep.types.home(deep.types.at('disk', 'File'))).toBe('disk/lock_unix.go')
    expect(await uses(files, 'disk/use.go', 'use')).toEqual(['disk/lock_unix.go#File.Lock:3 call'])
  })
})

describe('who answers for an interface of Go', () => {
  const ORDERS = {
    ...MOD,
    'core/orders.go': 'package core\n\n// Orders keeps them.\ntype Orders interface {\n\tSave(order Order) error\n\tFind(id string) (Order, error)\n}\n\ntype Order struct{ ID string }\n',
    'pg/orders.go': 'package pg\n\nimport "x.com/shop/core"\n\ntype store struct{ db *pool }\n\ntype pool struct{}\n\nfunc (s *store) Save(order core.Order) error {\n\treturn s.db.Exec("INSERT INTO orders (id) VALUES ($1)", order.ID)\n}\n\nfunc (s *store) Find(id string) (core.Order, error) { return core.Order{}, nil }\n',
    'web/server.go': 'package web\n\nimport "x.com/shop/core"\n\ntype Server struct{ orders core.Orders }\n\nfunc (s *Server) place() {\n\ts.orders.Save(core.Order{})\n}\n',
  }
  const answering = (files) => {
    const { types } = deepOf(files)
    return types.answering(types.at('core', 'Orders')).map(({ folder, name }) => `${folder}.${name}`)
  }
  const other = (name, more = '', gives = 'core.Order') => `package other\n\nimport "x.com/shop/core"\n\ntype ${name} struct{ ${more} }\n\nfunc (o *${name}) Save(order core.Order) error { return nil }\n\nfunc (o *${name}) Find(id string) (${gives}, error) { return nil, nil }\n`
  it('is the type that has all it asks for', () => {
    expect(answering(ORDERS)).toEqual(['pg.store'])
    expect(answering({ ...ORDERS, 'pg/orders.go': ORDERS['pg/orders.go'].replace('Find(id string)', 'Find(id string, deep bool)') })).toEqual([])
  })
  it.each([
    ['one that stands in for it', { 'mocks/orders.go': other('Orders') }],
    ['one that says so by its name', { 'other/orders.go': other('fakeStore') }],
    ['one that gives something else', { 'other/orders.go': other('Bin', '', 'core.Page') }],
    ['one that is made of it, or that it is made of', { 'other/orders.go': 'package other\n\nimport "x.com/shop/core"\n\ntype Asks struct{ core.Orders }\n' }],
  ])('is not %s', (_, more) => {
    expect(answering({ ...ORDERS, ...more })).toEqual(['pg.store'])
  })
  it('is both where both are meant, and the one that says so before others', () => {
    expect(answering({ ...ORDERS, 'other/orders.go': other('Files') }).sort()).toEqual(['other.Files', 'pg.store'])
    expect(answering({ ...ORDERS, 'other/orders.go': `${other('Files')}\nvar _ core.Orders = (*Files)(nil)\n` })).toEqual(['other.Files'])
  })
  it('has the way go on in it, down to the table', async () => {
    expect(await way(ORDERS, 'web/server.go', 'Server.place')).toEqual(['pg/orders.go#store.Save WRITE order'])
    expect(await way({ ...ORDERS, 'other/orders.go': other('Files') }, 'web/server.go', 'Server.place')).toEqual([])
  })
  it('is used by who asks the interface, also in the file of the interface itself', async () => {
    expect(await users(ORDERS, 'pg/orders.go', 'store.Save')).toEqual(['web/server.go#Server.place:8 call through Orders'])
    const files = { ...ORDERS, 'core/orders.go': `${ORDERS['core/orders.go']}\nfunc Keep(orders Orders) error {\n\treturn orders.Save(Order{})\n}\n` }
    expect(await users(files, 'pg/orders.go', 'store.Save')).toEqual(['core/orders.go#Keep:12 call through Orders', 'web/server.go#Server.place:8 call through Orders'])
  })
  it('knows a stand-in by its file or its name', () => {
    expect([['a/fake/store.go', 'Store'], ['a/store.go', 'MockStore'], ['a/store.go', 'storeStub'], ['testutil/a.go', 'Store']].map((one) => standsIn(...one))).toEqual([true, true, true, true])
    expect([['a/store.go', 'Store'], ['a/contest.go', 'Contest'], ['a/smock.go', 'Attestation']].map((one) => standsIn(...one))).toEqual([false, false, false])
  })
})

describe('what a type only asks for', () => {
  // asks lists the methods of a file that have no work of their own, and bases what each of its types is made after.
  const asks = (path, text) => insideOf(path, text).things.filter((one) => one.asks).map(({ id }) => id)
  const bases = (path, text) => {
    const { things, through } = insideOf(path, text)
    return [...(through ? [through] : []), ...things].filter((one) => one.bases?.length).map(({ name, bases }) => `${name}: ${bases.join(' ')}`)
  }
  it.each([
    ['Store.java', 'package a;\npublic interface Store<T extends Order> extends Reads<T>, Writes {\n  Order find(int id);\n  void save(\n      Order order,\n      boolean now\n  ) throws IOException;\n  default int count() { return 0; }\n}\n', ['find', 'save'], ['Store: Reads Writes']],
    ['Topics.kt', 'interface Topics : Reads {\n    fun all(sort: Sort = Sort.NONE): Flow<List<Topic>>\n    fun size() = 3\n    suspend fun sync(\n        id: String,\n    ): Boolean\n}\nclass Offline(private val dao: Dao) : Topics {\n    override fun all(sort: Sort) = dao.all()\n}\n', ['Topics.all', 'Topics.sync'], ['Topics: Reads', 'Offline: Topics']],
    ['IOrders.cs', 'namespace A;\npublic interface IOrders : IReads {\n    Task<Order> GetAsync(int id, bool deep = false);\n    int Size() => 3;\n}\npublic abstract class Base { protected abstract Task Run(int a); public virtual void Go() { } }\n', ['IOrders.GetAsync'], ['IOrders: IReads']],
    ['store.py', 'class Store(ABC):\n    @abstractmethod\n    def save(self, order: Order) -> None:\n        """Saves it."""\n    def load(self, id: int): ...\n    def go(self):\n        raise NotImplementedError("no")\n    def all(self):\n        """All of them."""\n        return self.x\nclass Pg(Store):\n    def save(self, order): return 1\n', ['Store.save', 'Store.load', 'Store.go'], ['Store: ABC', 'Pg: Store']],
    ['store.ts', 'export abstract class Store {\n  abstract save(order: Order): Promise<void>\n  protected abstract load(\n    id: string,\n  ): Promise<Order>\n  all() { return [] }\n}\nexport class Pg extends Store implements Reads<Order> {\n  save(order: Order) { return x }\n}\n', ['Store.save', 'Store.load'], ['Pg: Store Reads']],
    ['store.php', '<?php\ninterface Store extends Reads {\n    public function save(Order $order): void;\n}\nabstract class Base implements Store {\n    abstract protected function go(int $a = 3): void;\n    public function run() { $this->go(); }\n}\n', ['Store.save', 'Base.go'], ['Store: Reads', 'Base: Store']],
    ['store.rb', 'class Store\n  def save(order)\n    raise NotImplementedError, "no"\n  end\n  def all\n    []\n  end\nend\nclass Pg < Store\n  def save(order)\n    1\n  end\nend\n', ['Store.save'], ['Pg: Store']],
    ['Store.swift', 'protocol Store: Reads {\n    func save(_ order: Order) async throws -> Bool\n}\nfinal class Pg: Store {\n    func save(_ order: Order) async throws -> Bool { true }\n}\n', ['Store.save'], ['Store: Reads', 'Pg: Store']],
    ['store.rs', "pub trait Store: Reads + Send + 'static {\n    fn save(&self, order: Order) -> Result<()>;\n    fn load(\n        &self,\n        id: u32,\n    ) -> Result<Order>;\n    fn both(&self) -> bool {\n        true\n    }\n}\npub struct Pg {\n    pool: Pool,\n}\n", ['Store.save', 'Store.load'], ['Store: Reads Send']],
  ])('in %s', (path, text, some, made) => {
    expect([asks(path, text), bases(path, text)]).toEqual([some, made])
  })
  it('and in Rust and Go what is written of a type before it, or in another place than it', () => {
    const rust = insideOf('store.rs', "impl Pg {\n    pub fn new() -> Self { Pg {} }\n}\nimpl<T> fmt::Display for Pg<T>\nwhere\n    T: Clone,\n{\n    fn fmt(&self) -> fmt::Result { Ok(()) }\n}\npub struct Pg<T> {\n    a: T,\n}\nimpl dyn Store {\n    fn all(&self) {}\n}\npub trait Store {}\n")
    expect(rust.things.map(({ kind, id, line, end, bases }) => `${kind} ${id} ${line}-${end}${bases ? ` ${bases}` : ''}`)).toEqual(['method Pg.new 2-2', 'method Pg.fmt 8-8', 'type Pg 10-12 Display', 'method Store.all 14-14', 'class Store 16-16'])
    const go = insideOf('server.go', 'package a\n\nfunc (s *Server) save() {}\n\ntype Server struct{}\n\nfunc (o *Other) Go() {}\n')
    expect(go.things.map(({ kind, id, away }) => `${kind} ${id}${away ? ' elsewhere' : ''}`)).toEqual(['class Other elsewhere', 'method Server.save', 'type Server', 'method Other.Go'])
  })
})

describe('who answers for an interface or a parent, where one alone does', () => {
  const answers = async (files, path, type, name) => {
    const found = await deepOf(files).answerer(path, type, name)
    return found && at(found)
  }
  const TOPICS = {
    'data/Topics.kt': 'package data\n\ninterface Topics {\n    fun all(): List<String>\n    fun size() = 3\n}\n',
    'data/Offline.kt': 'package data\n\nclass Offline(private val dao: Dao) : Topics {\n    override fun all() = dao.all()\n}\n',
    'data/Dao.kt': 'package data\n\nclass Dao {\n    fun all(): List<String> = listOf()\n}\n',
  }
  it('is the class that is made after it, and no stand-in of it', async () => {
    expect(await answers(TOPICS, 'data/Topics.kt', 'Topics', 'all')).toBe('data/Offline.kt#Offline.all')
    expect(await answers({ ...TOPICS, 'testing/FakeTopics.kt': 'package testing\n\nimport data.Topics\n\nclass FakeTopics : Topics {\n    override fun all() = listOf("a")\n}\n' }, 'data/Topics.kt', 'Topics', 'all')).toBe('data/Offline.kt#Offline.all')
  })
  it('is nobody where two are meant, or where it is not asked for that', async () => {
    expect(await answers({ ...TOPICS, 'data/Online.kt': 'package data\n\nclass Online : Topics {\n    override fun all() = listOf("a")\n}\n' }, 'data/Topics.kt', 'Topics', 'all')).toBeNull()
    expect(await answers(TOPICS, 'data/Topics.kt', 'Topics', 'remove')).toBeNull()
  })
  it('is found over several of them, and through files that only hand on', async () => {
    const files = {
      'src/store/base.ts': 'export abstract class Store {\n  abstract save(order: string): void\n}\n',
      'src/store/index.ts': "export { Store } from './base'\n",
      'src/store/sql.ts': "import { Store } from './index'\n\nexport abstract class SqlStore extends Store {\n  abstract save(order: string): void\n  query() {}\n}\n",
      'src/store/pg.ts': "import { SqlStore } from './sql'\n\nexport class PgStore extends SqlStore {\n  save(order: string) {\n    this.query()\n  }\n}\n",
    }
    expect(await answers(files, 'src/store/base.ts', 'Store', 'save')).toBe('src/store/pg.ts#PgStore.save')
    // Under a name of its own too, where a file gives its class without one.
    const given = { 'src/base.js': 'export default class Store {\n  save() {\n    throw new Error()\n  }\n}\n', 'src/pg.js': "import Base from './base.js'\n\nexport class Pg extends Base {\n  save() {\n    return 1\n  }\n}\n", 'src/other.js': "import { Base } from './more.js'\n\nexport class Other extends Base {}\n", 'src/more.js': 'export class Base {}\n' }
    expect((await deepOf(given).makers('src/base.js', 'Store')).map(at)).toEqual(['src/pg.js#Pg'])
  })
  it('is no single one of a crowd', async () => {
    const shape = (n) => [`src/shape${n}.ts`, `import { Shape } from './shape'\n\nexport class Shape${n} extends Shape {\n${n ? '' : '  draw() {\n    return 1\n  }\n'}}\n`]
    const files = (count) => ({ 'src/shape.ts': 'export abstract class Shape {\n  abstract draw(): number\n}\n', ...Object.fromEntries(Array.from({ length: count }, (_, n) => shape(n))) })
    expect(await answers(files(4), 'src/shape.ts', 'Shape', 'draw')).toBe('src/shape0.ts#Shape0.draw')
    expect(await answers(files(13), 'src/shape.ts', 'Shape', 'draw')).toBeNull()
  })
})

describe('a walkthrough behind an interface', () => {
  it('of Rust goes on in the type that has the trait', async () => {
    const files = {
      'Cargo.toml': '[package]\nname = "shop"\n',
      'src/main.rs': 'mod store;\nmod pg;\nmod till;\n\nfn main() {}\n',
      'src/store.rs': 'pub trait Store {\n    fn save(&self, order: &str);\n}\n',
      'src/pg.rs': 'use crate::store::Store;\n\npub struct Pg {\n    pool: Pool,\n}\n\nimpl Store for Pg {\n    fn save(&self, order: &str) {\n        sqlx::query("INSERT INTO orders (id) VALUES ($1)").bind(order).execute(&self.pool);\n    }\n}\n',
      'src/till.rs': 'use crate::store::Store;\nuse std::sync::Arc;\n\npub struct Till {\n    store: Arc<dyn Store>,\n    names: Vec<String>,\n}\n\nimpl Till {\n    pub fn sell(&self, order: &str) {\n        self.store.save(order);\n        self.names.len();\n    }\n}\n',
    }
    expect(await way(files, 'src/till.rs', 'Till.sell')).toEqual(['src/pg.rs#Pg.save WRITE order'])
    expect(await users(files, 'src/pg.rs', 'Pg.save')).toEqual(['src/till.rs#Till.sell:11 call through Store'])
  })
  it.each([
    ['Java', 'src/shop/Till.java', 'Till.sell', {
      'src/shop/Orders.java': 'package shop;\n\npublic interface Orders {\n  void place(String cart);\n}\n',
      'src/shop/PgOrders.java': 'package shop;\n\npublic class PgOrders implements Orders {\n  public void place(String cart) {\n    jdbc.update("INSERT INTO orders (id) VALUES (?)", cart);\n  }\n}\n',
      'src/shop/Till.java': 'package shop;\n\npublic class Till {\n  private final Orders orders;\n\n  void sell() {\n    orders.place("tea");\n  }\n}\n',
    }, 'src/shop/PgOrders.java#PgOrders.place WRITE order'],
    ['C#', 'Till.cs', 'Till.Sell', {
      'IOrders.cs': 'namespace Shop;\n\npublic interface IOrders\n{\n    Task PlaceAsync(string cart);\n}\n',
      'PgOrders.cs': 'namespace Shop;\n\npublic class PgOrders : IOrders\n{\n    public async Task PlaceAsync(string cart)\n    {\n        await db.ExecuteAsync("INSERT INTO orders (id) VALUES (@cart)");\n    }\n}\n',
      'Till.cs': 'namespace Shop;\n\npublic class Till(IOrders orders)\n{\n    public async Task Sell()\n    {\n        await orders.PlaceAsync("tea");\n    }\n}\n',
    }, 'PgOrders.cs#PgOrders.PlaceAsync WRITE order'],
    ['Python', 'shop/till.py', 'Till.sell', {
      'shop/__init__.py': '',
      'shop/orders.py': 'from abc import ABC, abstractmethod\n\n\nclass Orders(ABC):\n    @abstractmethod\n    def place(self, cart): ...\n\n\nclass PgOrders(Orders):\n    def place(self, cart):\n        self.db.execute("INSERT INTO orders (id) VALUES (%s)", cart)\n',
      'shop/till.py': 'from .orders import Orders\n\n\nclass Till:\n    def __init__(self, orders: Orders):\n        self.orders = orders\n\n    def sell(self):\n        self.orders.place("tea")\n\n\ndef open(): ...\n',
    }, 'shop/orders.py#PgOrders.place WRITE order'],
  ])('of %s goes on in the class that answers', async (_, path, id, files, said) => {
    expect(await way(files, path, id)).toEqual([said])
  })
})

describe('who uses a class', () => {
  const PAINT = {
    'src/painter.ts': 'export class Painter {\n  draw() {\n    return 1\n  }\n  show() {\n    this.draw()\n  }\n}\n',
    'src/solid.ts': "import { Painter } from './painter'\n\nexport class Solid extends Painter {\n  draw() {\n    return 3\n  }\n  turn() {}\n}\n",
    'src/map.ts': "import { Painter } from './painter'\nimport { Solid } from './solid'\n\nexport function flat() {\n  const painter = new Painter()\n  painter.draw()\n}\nexport function solid() {\n  const box = new Solid()\n  box.draw()\n  box.show()\n}\n",
  }
  it('does not use the one that is made after it, but where the class itself calls what that has anew', async () => {
    expect(await users(PAINT, 'src/solid.ts', 'draw')).toEqual(['src/map.ts#solid:10 call', 'src/painter.ts#show:6 call through Painter'])
    expect((await users(PAINT, 'src/solid.ts', '')).filter((one) => one.includes('flat'))).toEqual([])
    // What it has from its parent leads there.
    expect(await users(PAINT, 'src/painter.ts', 'show')).toEqual(['src/map.ts#solid:11 call'])
  })
  it('is not who asks something that the class only holds', async () => {
    const files = {
      'src/panel.ts': 'export class Panel {\n  parts: string[] = []\n  remove(name: string) {\n    return name\n  }\n  size() {}\n}\n',
      'src/app.ts': "import { Panel } from './panel'\n\nexport class App {\n  panel: Panel\n  drop() {\n    this.panel.parts.remove('a')\n  }\n  shut() {\n    this.panel.remove('b')\n  }\n}\n",
    }
    expect(await users(files, 'src/panel.ts', 'remove')).toEqual(['src/app.ts#shut:9 call'])
  })
  it('asks a child for what a grandparent leaves open, where each has one child alone', async () => {
    const line = (more = '') => ({
      'src/view.ts': 'export abstract class View {\n  abstract show(): void\n}\n',
      'src/page.ts': "import { View } from './view'\n\nexport abstract class Page extends View {\n  abstract title(): string\n}\n",
      'src/cart.ts': "import { Page } from './page'\n\nexport class Cart extends Page {\n  show() {}\n  title() {\n    return 'Cart'\n  }\n}\n",
      'src/main.ts': "import { View } from './view'\n\nexport function open(view: View) {\n  view.show()\n}\n",
      ...(more && { 'src/more.ts': more }),
    })
    expect(await users(line(), 'src/cart.ts', 'show')).toEqual(['src/main.ts#open:4 call through View'])
    expect(await users(line("import { Page } from './page'\n\nexport class Till extends Page {\n  show() {}\n  title() {\n    return 'Till'\n  }\n}\n"), 'src/cart.ts', 'show')).toEqual([])
  })
})

describe('what a name is, as each language says it', () => {
  it.each([
    ['C#: the type before the name', 'Till.cs', 'namespace Shop;\n\npublic class Till\n{\n    private readonly Orders orders;\n\n    public void Sell()\n    {\n        orders.Place();\n    }\n}\n', 'Till.Sell', 'Orders.cs', 'namespace Shop;\n\npublic class Orders\n{\n    public void Place() { }\n\n    public void Drop() { }\n}\n', ['Orders.cs#Place:9 call']],
    ['PHP: with its sign', 'src/Till.php', '<?php\nnamespace Shop;\n\nuse Shop\\Orders;\n\nclass Till\n{\n    public function __construct(private Orders $orders) {}\n\n    public function sell()\n    {\n        $this->orders->place();\n    }\n}\n', 'sell', 'src/Orders.php', '<?php\nnamespace Shop;\n\nclass Orders\n{\n    public function place() {}\n\n    public function drop() {}\n}\n', ['src/Orders.php#place:12 call']],
    ['Python: what a type gives under its own name', 'till.py', 'from orders import Order\n\n\ndef sell(id):\n    order = Order.find(id)\n    order.place()\n\n\ndef shut(): ...\n', 'sell', 'orders.py', 'class Order:\n    @classmethod\n    def find(cls, id):\n        return cls()\n\n    def place(self):\n        return 1\n', ['orders.py#find:5 call', 'orders.py#place:6 call']],
    ['TypeScript: after a colon, in what it is wrapped in', 'src/till.ts', "import { Orders } from './orders'\n\nexport async function sell(orders?: Readonly<Orders>) {\n  orders.place()\n}\nexport function shut() {}\n", 'sell', 'src/orders.ts', 'export class Orders {\n  place() {}\n  drop() {}\n}\n', ['src/orders.ts#place:4 call']],
    // two words side by side are a type and a name only where a language puts them so
    ['TypeScript: not where two words stand side by side', 'src/till.ts', "import { Orders } from './orders'\n\nexport function sell() {\n  // the Orders shelf, of old\n  shelf.place()\n}\nexport function shut() {}\n", 'sell', 'src/orders.ts', 'export class Orders {\n  place() {}\n  drop() {}\n}\n', []],
  ])('%s', async (_, path, text, id, other, theirs, said) => {
    const manifest = path.endsWith('.php') ? { 'composer.json': '{ "autoload": { "psr-4": { "Shop\\\\": "src/" } } }' } : {}
    expect(await uses({ ...manifest, [path]: text, [other]: theirs }, path, id)).toEqual(said)
  })
  it('says the same whatever is asked first', async () => {
    const files = { 'src/a.ts': "import { b } from './b'\n\nexport class One {\n  size = b(1)\n  open() {\n    b(2)\n    this.shut()\n  }\n  shut() {\n    help()\n  }\n}\n\nfunction help() {\n  return new One()\n}\nhelp()\n", 'src/b.ts': 'export const b = (n) => n\n' }
    const ones = await Promise.all([[0, 1, 2, 3, 4], [4, 2, 0, 3, 1]].map(async (order) => {
      const { things, uses: all } = await deepOf(files).one('src/a.ts')
      for (const i of order) expect(all[i]).toBe(all[i])
      return things.map(({ id }, i) => `${id}: ${all[i].map((use) => `${use.path ?? things[use.own].id} ${use.lines}`).join(', ')}`)
    }))
    expect(ones[0]).toEqual(['One: src/b.ts 4', 'One.open: src/b.ts 6, One.shut 7', 'One.shut: help 10', 'help: One 15', 'When it loads: help 17'])
    expect(ones[1]).toEqual(ones[0])
  })
})

describe('Rust', () => {
  it('takes a module of a file before a library of the same name', () => {
    const files = {
      'Cargo.toml': '[workspace]\nmembers = ["app", "git"]\n\n[workspace.dependencies]\ngit = { path = "git" }\nserde = "1"\n',
      'git/Cargo.toml': '[package]\nname = "git"\n',
      'git/src/lib.rs': 'pub fn clone() {}\n',
      'app/Cargo.toml': '[package]\nname = "app"\n\n[dependencies]\ngit.workspace = true\nserde.workspace = true\n',
      'app/src/main.rs': 'mod own;\n\nuse git::clone;\nuse serde::Serialize;\n\nfn main() {}\n',
      'app/src/own.rs': 'mod git;\n\npub use git::Local;\n',
      'app/src/own/git.rs': 'pub struct Local;\n',
    }
    const state = readProject(files)
    expect(linksIn(state).filter((one) => one.includes('git'))).toEqual(['app/src/main.rs -> git/src/lib.rs', 'app/src/own.rs -> app/src/own/git.rs'])
    expect([...state.outside.keys()]).toEqual(['crate:serde'])
  })
})

describe('reading what is in the files', () => {
  const many = (count) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`src/a${n}.js`, `export const a${n} = () => ${n}\n`]))
  it('holds so many at once, those asked for last, and all of them for as long as some work takes', async () => {
    const files = many(960)
    const paths = Object.keys(files)
    const deep = deepOf(files)
    await deep.read(paths.slice(0, 900))
    // The oldest is asked for again, with new ones for which others have to go.
    const some = await deep.read([paths[0], ...paths.slice(900, 940)])
    expect(some.every(Boolean)).toBe(true)
    expect([deep.all.size, deep.all.has(paths[0]), deep.all.has(paths[1])]).toEqual([900, true, false])
    await deep.hold(async () => {
      await deep.read(paths)
      expect(deep.all.size).toBe(960)
    })
    expect(deep.all.size).toBe(900)
  })
  it('lets the page draw while it works out who uses what is in one', async () => {
    const files = { 'till.js': 'export const count = (n) => n\n' }
    for (let i = 0; i < 40; i++) files[`page${i}.js`] = `import { count } from './till.js'\n\nexport const show${i} = () => count(${i})\n`
    const deep = deepOf(files)
    await deep.read(Object.keys(files))
    let turns = 0
    let on = true
    const page = () => ++turns && on && setTimeout(page)
    // A slow computer: 5 ms go by each time it looks at the clock.
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 5))
    page()
    const { by } = await deep.users('till.js')
    on = false
    clock.mockRestore()
    expect(by.get('count')).toHaveLength(40)
    expect(turns).toBeGreaterThan(8)
  })
  it('asks once for all that is wanted at one time, and names what may be wanted next', async () => {
    const files = {
      'src/a.js': "import { b } from './b.js'\nexport const a = () => b()\n",
      'src/b.js': "import { c } from './c.js'\nexport const b = () => c()\n",
      'src/c.js': "import { d } from './d.js'\nexport const c = () => d()\n",
      'src/d.js': 'export const d = () => 1\n',
      'src/e.js': 'export const e = () => 1\n',
      'src/a.test.js': "import { a } from './a.js'\na()\n",
    }
    const deep = deepOf(files)
    const asked = []
    const { texts } = deep
    deep.texts = (state, paths, next) => asked.push([paths, next]) && texts(state, paths)
    const [one, other] = await Promise.all([deep.one('src/a.js'), deep.read(['src/e.js', 'src/a.js'])])
    expect(other[1]).toBe(one)
    expect(asked).toEqual([[['src/a.js', 'src/e.js'], ['src/b.js', 'src/c.js']]])
    await deep.one('src/c.js')
    expect(asked[1]).toEqual([['src/c.js'], ['src/d.js']])
  })
})
