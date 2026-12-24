// walk.js: what happens from one place in the code on: an address that is asked, a page that opens, a command, a message
// that comes in, or any function. It goes from function to function as the program does, in the order of the lines, and
// keeps the way that says something: the one that leads to other parts, to the data, to a message or to a system outside.
import { RANK } from './calls.js'
import { isComponent, isView } from './languages.js'
import { doneBy } from './lang/data.js'
import { closing } from './lang/each.js'
import { controllerOf, isRoutes } from './lang/rails.js'
import { SQL } from './outside.js'
import { layoutsOver, loadsBeside } from './pages.js'
import { dirOf } from './resolve.js'

const FAR = 9 // calls deep
const NODES = 160 // functions looked into
const STEPS = 14 // that are told
const FEW = 6 // steps: of a way so short more is told
const TOOL = 3 // functions of a way that call one: it is a tool of theirs
const CROWD = 24 // files that use one: what so many lean on is a tool of all, and says little of this way

// What begins a way, by the kinds of read/wires.js and read/inside.js.
export const DOORS = new Set(['route', 'page', 'command', 'rpc', 'take', 'start'])
// What such a class is asked for when a message or a command comes in.
const HANDLES = /^(?:__)?(?:handle|handler|execute|perform|run|process|consume|on_?message|receive|invoke|call|main|apply|serveHTTP)(?:_?async)?(?:__)?$|^Handle\w*$/i
// What a class of its own answers for an address: OrderView.as_view(), a servlet.
const VERBS = /^(?:do_?)?(?:get|post|put|patch|delete|dispatch|list|retrieve|create|update|partial_update|destroy|index|show|store)$/i
// What a page does by itself, in the words of Razor.
const OPENS = /^On(?:Initialized|ParametersSet|AfterRender)(?:Async)?$/
const MAKES = /^(?:constructor|__init__|initialize|new)$/i
const RUNS = new Set(['call', 'new', 'http', 'sent', 'late'])
// Of what is only named, these are handed on to be called later.
const CALLED = new Set(['function', 'method', 'component', 'command', 'route', 'rpc', 'take', 'page'])
const TYPES = new Set(['type'])
// An address that stands alone in what holds it, urlpatterns = [path(...)].
const LISTS = new Set(['route', 'value', 'values'])
const HOLDS = new Set(['function', 'method', 'component', 'class'])
const DATABASES = new Set([...SQL, 'sql'])
// What goes on for as long as the program does is called so in most of them: aeMain, runLoop, serve.
const LOOPS = /(?:^|_)(?:main|run|loop|serve|listen|start)(?:_|$)|(?:Main|Run|Loop|Serve|Listen|Start)(?![a-z])|^(?:run|serve|listen|start)(?=[A-Z])/
// A page that is written in words of its own holds more than its functions, and a widget keeps its state in a class
// beside it.
const PAGES = new Set(['vue', 'svelte', 'astro', 'razor', 'html', 'php', 'dart', 'swift'])
// What a framework calls by its name when it opens a page: the loader of Remix, load and actions of SvelteKit.
const LOADS = /^(?:loader|action|clientLoader|clientAction|load|actions|getServerSideProps|getStaticProps|getInitialProps|generateMetadata)$/

// What one asks of a job, a mailer or a service that its class has from elsewhere: OrderMailer.deliver_later(order).
const STARTS = /^(?:perform|dispatch|deliver|call|run|enqueue|delay|execute|invoke|handle|send|apply|start|schedule)/i

const key = ({ path, id, made }) => `${path}#${id}${made ? ' made' : ''}`

// spanOf is the line on which a statement ends that begins on one: what stands in its brackets is part of it.
function spanOf(text, line) {
  let at = 0
  for (let n = 1; n < line && at >= 0; n++) at = text.indexOf('\n', at) + 1 || -1
  if (at < 0) return line
  let end = text.indexOf('\n', at)
  if (end < 0) end = text.length
  for (let i = at; i < end; i++) {
    if (!'([{'.includes(text[i])) continue
    const to = closing(text, i, 60_000)
    if (to < 0) break
    i = to
    if (to > end) {
      end = text.indexOf('\n', to)
      if (end < 0) end = text.length
    }
  }
  return text.slice(0, end).split('\n').length
}

// answererOf is the file that answers an address where the address itself says who does, as those of Rails and Laravel
// do: 'api/v1/accounts#show', 'App\\Http\\Controllers\\OrderController#show'; null where it is the file it stands in.
export function answererOf(deep, { path, by }) {
  if (!by) return null
  const own = controllerOf(path, by)
  if (own && deep.state.files.has(own)) return own
  const who = by.replace(/#.*$/, '')
  const end = isRoutes(path) ? `/${who}_controller.rb` : `/${who.split('\\').pop()}.php`
  return deep.linksFrom(path).find(({ to }) => to.endsWith(end) && deep.state.files.has(to))?.to ?? null
}

// loadsOf are the functions a framework calls when it opens a page that stands in some files: [{ path, id, line }].
async function loadsOf(deep, paths) {
  const ones = await deep.read([...new Set(paths.flatMap((path) => [path, ...loadsBeside(deep.state, path)]))])
  return ones.flatMap((one) =>
    (one?.things ?? []).flatMap((thing, i) => {
      if (thing.over >= 0 || !LOADS.test(thing.name)) return []
      const inner = one.things.filter((other) => other.over === i)
      return (inner.length ? inner : [thing]).map(({ id, line }) => ({ path: one.path, id, line }))
    }),
  )
}

// doorAt is where an address, a page, a command or a message is answered: { path, id, lines, loads }, lines being the
// part of what holds it that belongs to this one, null for all of it; loads what else runs when a page opens.
export async function doorAt(deep, door) {
  const at = await answeredAt(deep, door)
  const loads = door.kind === 'page' ? (await loadsOf(deep, [door.path, at.path])).filter(({ path, id }) => path !== at.path || (id !== at.id && !at.page)) : []
  return loads.length ? { ...at, loads } : at
}
async function answeredAt(deep, { path, line = 1, kind = '', text = '', by }) {
  const other = answererOf(deep, { path, by })
  if (other) {
    const there = await deep.one(other)
    const action = by.replace(/^.*#/, '')
    const thing = there?.things.find((of) => of.name === action && of.kind === 'method')
    return { path: other, id: thing?.id ?? '', lines: null, ...(text && { text }) }
  }
  const one = await deep.one(path)
  const all = { path, id: '', lines: null, ...(text && { text }) }
  if (!one) return all
  let place = deep.thingAt(one, line)
  if (kind === 'page' && PAGES.has(one.language) && !(place >= 0 && one.things[place].kind === 'function')) {
    // Where the file of a page is empty, the layout beside it shows it all.
    const layout = !one.things.length && layoutsOver(deep.state, path).find((other) => other.endsWith('.svelte') && dirOf(other) === dirOf(path))
    return { ...all, path: layout || path, page: true }
  }
  if (kind === 'take' || kind === 'command') {
    // A class takes it, or is the command: by the method that is made for it.
    if (place < 0 && !one.through) place = one.things.findIndex((of) => of.kind === 'class' && of.over < 0)
    const box = place < 0 || one.things[place].kind === 'class' ? place : null
    const id = box === null ? null : handler(one, box, text)
    if (id) return { ...all, id }
  }
  // A page is what its file gives.
  if (kind === 'page' && !(place >= 0 && one.things[place].kind === 'page')) {
    const given = deep.typeOf(one, 'default')
    if (given !== null && given >= 0) place = given
    else if (place < 0 || line === 1) place = one.things.findIndex(({ kind: of }) => of === 'component' || of === 'function')
  }
  // A program that starts outside of any function does so with all that stands loose in its file.
  if (kind === 'start' && !(place >= 0 && HOLDS.has(one.things[place].kind))) place = one.things.findIndex(({ kind: of }) => of === 'start')
  if (place < 0) return all
  const thing = one.things[place]
  // What stands over a function, @app.post("/orders"), is about all of it.
  const above = line < thing.line && !thing.only
  const mine = (thing.offers ?? []).filter(([, of]) => DOORS.has(of))
  const whole = above || (mine.length < 2 && line <= thing.line) || (kind === 'page' && line === 1) || kind === 'start'
  return { ...all, id: thing.id, lines: whole ? null : [line, spanOf(one.text, line)] }
}

// usersOf are the files that use one, also those that have what it holds from a file that hands it on.
function usersOf(deep, path) {
  const names = new Set(deep.state.facts.get(path)?.names.map(([, name]) => name))
  const out = new Set()
  const doors = [path]
  for (const door of doors) {
    for (const { from, at } of deep.linksTo(door)) {
      if (deep.isTest(from) || (door !== path && !at.some(([, , some]) => some?.some((name) => names.has(name))))) continue
      out.add(from)
      const one = deep.all.get(from)
      if (one && doors.length < 8 && !doors.includes(from) && deep.hands(one, new Set([door]))) doors.push(from)
    }
  }
  return out
}

// usesFrom are the uses of a thing that count for a way, those on some of its lines alone where lines are given, and as
// they are there: what is made on one line may only be named on the next.
function usesFrom(one, place, lines) {
  const uses = one.uses[place] ?? []
  if (!lines) return uses
  return uses.flatMap((use) => {
    const on = use.lines.flatMap((line, i) => (line >= lines[0] && line <= lines[1] ? [{ line, how: use.hows[i] }] : []))
    return on.length ? [{ ...use, ...on.reduce((best, one) => (RANK[one.how] > RANK[best.how] ? one : best)) }] : []
  })
}

// walk answers the way: { start, steps, nodes, left }
//   start  { path, id, thing }
//   steps  [{ from, to, line, how, text, data, far }] in the order the program takes them: from and to are
//          { path, id, thing }, line is in the file of from, data is what to does itself to tables and systems outside,
//          [{ table, verbs, line } | { system, line }], and far says how deep the step is; at is the line that says
//          so where that is in another file, { path, line }
//   data   the same of the place it starts at
//   left   how many steps were left out, as they say least
// partOf(path) names the part of the map a file is in: a step into another one says more.
export async function walk(deep, start, { most = STEPS, nodes = NODES, partOf = dirOf } = {}) {
  const all = new Map()
  const at = (path, id) => {
    const one = deep.all.get(path)
    return one && { path, id, one, thing: id ? one.things[one.places.get(id)] : (one.through ?? null) }
  }
  const crowds = new Map()
  const crowded = (path) => {
    if (!crowds.has(path)) crowds.set(path, usersOf(deep, path).size > CROWD)
    return crowds.get(path)
  }
  const make = ({ path, id, lines = null, made = false, verbs = false, page = false, door = false }, far) => {
    const found = at(path, id)
    if (!found) return null
    const node = { ...found, far, lines, made, verbs, page, door, kids: [], ends: [] }
    all.set(key(node), node)
    return node
  }
  await deep.one(start.path)
  const first = make({ ...start, door: true }, 0)
  if (!first) return { start, steps: [], data: [], nodes: 0, left: 0 }
  // The line that gives an address to who answers it is no more than that.
  const isAddress = (node) => node === first && (!!node.lines || LISTS.has(node.thing?.kind))
  // What the framework calls beside it is told by the line it begins on.
  const loads = (start.loads ?? []).map(({ path, id, line }) => ({ ...(path === start.path ? { own: first.one.places.get(id) } : { path, name: id }), loads: { path, id }, at: { path, line }, line, lines: [line], times: 1, how: 'name' }))

  // ---- what leads where, one depth after the other: all files of one are read together

  let next = [first]
  for (let far = 0; next.length && far < FAR && all.size < nodes; far++) {
    const asked = next.flatMap((node) => [...filters(node), ...(node === first ? loads : []), ...placesOf(deep, node).flatMap((place) => usesFrom(node.one, place, node.lines)), ...shownBy(deep, node)].map((use) => ({ node, use })))
    const ways = asked.filter(({ use }) => use.path && use.how !== 'mark' && use.how !== 'type')
    await deep.led(ways.map(({ use }) => use))
    // Where each of them goes on is asked of all at once too.
    const led = await Promise.all(asked.map(async ({ node, use }) => {
      if (use.system || use.table || use.how === 'mark' || use.how === 'type' || (node.one.language === 'rb' && use.how === 'name' && !use.filter)) return null
      const found = use.loads ? { ...use.loads, sure: true } : use.own !== undefined ? { path: node.path, id: node.one.things[use.own].id, sure: !use.name } : deep.leads(use)
      const there = deep.all.get(found.path)
      if (!found.wants && found.path !== node.path && !use.answered && (isView(found.path) || (isComponent(there?.language) && (!found.id || there.things[there.places.get(found.id)].given)))) return { found, to: { path: found.path, id: '', page: true } }
      if (found.wants || (!found.id && !use.answered && !there?.through)) return null
      return { found, to: await landed(deep, found, use, isAddress(node)) }
    }))
    next = []
    for (const [i, { node, use }] of asked.entries()) {
      if (use.system) node.ends.push({ system: use.system, line: use.line })
      else if (use.table) node.ends.push({ table: use.table, verb: use.verb, line: use.line })
      if (!led[i]) continue
      const { found, to } = led[i]
      // Who asks a client of something outside, stripe.refunds.create(), talks to that.
      const outside = found.id ? deep.systemsOf(found.path, found.id) : []
      for (const system of outside) node.ends.push({ system, line: use.line })
      // Asked for something that is not written there, orders.Context.Orders: that says nothing but where it was asked.
      const asks = !found.sure && !use.answered && use.how !== 'new' && !to?.page && !to?.verbs
      if (outside.length || !to || deep.isTest(to.path) || (to.path === node.path && to.id === node.id) || (asks && !to.keeps && to.path === found.path && to.id === found.id)) continue
      const known = all.get(key(to))
      const kid = known ?? (all.size < nodes ? make(to, far + 1) : null)
      if (!kid) continue
      node.kids.push({ to: kid, use })
      if (to.keeps) kid.ends.push(...to.keeps)
      else if (!known) next.push(kid)
    }
  }

  // ---- what is worth telling: what leads somewhere

  // Another part of the project says more, and a page that is drawn is what the person gets to see; but not what such a
  // page lays around itself, is put together from, or calls to set its words.
  const page = ({ path, one }) => isView(path) && one.language !== 'razor'
  const apart = (from, to) => (page(from) ? 0 : isView(to.path) && from.one.language !== 'razor' ? 3 : partOf(to.path) !== partOf(from.path) && !crowded(to.path) ? 1 : 0)
  const worth = new Map()
  const weigh = (node, over = new Set()) => {
    if (worth.has(node)) return worth.get(node)
    if (over.has(node)) return 0
    const on = new Set([...over, node])
    let sum = new Set(node.ends.map(({ system, table }) => system ?? `t ${table}`)).size * 3
    for (const { to, use } of node.kids) {
      const own = weigh(to, on)
      sum += own * 0.8 + (use.how === 'sent' || use.how === 'http' ? 3 : 0) + apart(node, to)
    }
    worth.set(node, sum)
    return sum
  }
  weigh(first)

  // reaches are the systems and the tables one comes to from a function.
  const reached = new Map()
  const reaches = (node, over = new Set()) => {
    if (reached.has(node)) return reached.get(node)
    if (over.has(node)) return new Set()
    const on = new Set([...over, node])
    const out = new Set([...node.ends.map(({ system, table }) => system ?? `t ${table}`), ...node.kids.flatMap(({ to, use }) => [...(use.how === 'sent' || use.how === 'http' ? [use.how] : []), ...reaches(to, on)])])
    reached.set(node, out)
    return out
  }

  // ---- one step after the other

  // One that only gives or sets something of its own, order.getId(), says nothing of the way.
  const small = ({ kids, ends, thing }) => !kids.length && !ends.length && !!thing && thing.end - thing.line < 4 && thing.kind !== 'component'
  // dataOf is what a function does itself to tables and to systems outside, each once.
  const dataOf = (node) => {
    const out = new Map()
    // The tables say more than that there is a database.
    const inner = [...reaches(node)].some((one) => one.startsWith('t '))
    for (const { table, verb, system, line } of [...node.ends].sort((a, b) => a.line - b.line)) {
      if (system && inner && DATABASES.has(system)) continue
      const had = out.get(table ?? system)
      if (!had) out.set(table ?? system, table ? { table, verbs: [verb], line } : { system, line })
      else if (verb && !had.verbs.includes(verb)) had.verbs.push(verb)
    }
    return [...out.values()]
  }
  // A page is drawn once all is there that stands in it: at the end of what says so, view("orders", [...]), and of the
  // action where the framework does it by itself, where its class names it, or where what is given back is made at its
  // beginning.
  const when = ({ thing, one }, { to, use }) => {
    if (!isView(to.path) || use.at) return use.line
    if (use.line === thing?.line || thing?.kind === 'class' || (thing && /\bModelAndView\b/.test(one.text.split('\n')[use.line - 1]))) return thing.end
    return spanOf(one.text, use.line)
  }
  let steps = []
  let been = new Set([first])
  let broad = false
  const tell = (node, far) => {
    const asks = node.ends.some(({ table }) => table) // it says itself what it wants of the database
    for (const { to, use } of [...node.kids].sort((a, b) => when(node, a) - when(node, b))) {
      const over = use.how === 'http' || use.how === 'sent' // to another program: that is told, however short it is there
      if (been.has(to) || (use.how !== 'name' && !over && small(to))) continue
      const there = reaches(to)
      if (asks && there.size && [...there].every((one) => DATABASES.has(one))) continue
      const own = worth.get(to) + (over ? 3 : 0) + apart(node, to) + (broad ? breadth(node, to) : 0)
      // What answers an address is told in any case.
      if (own < 1 && !(isAddress(node) && use.how === 'name')) continue
      been.add(to)
      steps.push({ from: node, to, line: use.line, at: use.at, how: use.how, text: use.text, far, data: dataOf(to), worth: own })
      tell(to, far + 1)
    }
  }
  tell(first, 0)

  // A program that comes to no data and stays in one part, as many in C do, is told by what sets most in motion. What
  // many of its functions call is a tool of theirs.
  const calls = new Map()
  for (const node of all.values()) for (const to of new Set(node.kids.map((kid) => kid.to))) calls.set(to, (calls.get(to) ?? 0) + 1)
  const sets = new Map()
  const sizeOf = (node) => {
    if (sets.has(node)) return sets.get(node)
    const seen = new Set([node])
    for (const one of seen) for (const { to } of one.kids) seen.add(to)
    // Of those that were not looked into, what they call by its names.
    const beyond = [...seen].reduce((sum, one) => sum + (one.kids.length || !one.id ? 0 : (one.one.uses[one.one.places.get(one.id)] ?? []).filter(({ how }) => how === 'call' || how === 'new').length), 0)
    sets.set(node, seen.size + beyond / 2)
    return seen.size + beyond / 2
  }
  const away = (node, to) => (to.path === node.path ? 0 : crowded(to.path) ? -0.4 : 0.4)
  const breadth = (node, to) => (calls.get(to) > TOOL || page(node) ? 0 : Math.min(2.4, Math.log2(1 + sizeOf(to)) * 0.45) + away(node, to) + (LOOPS.test(to.thing?.name ?? '') ? 1.2 : 0))
  const strong = () => steps.filter(({ worth, how }) => worth >= 2 || how === 'name')
  if (strong().length < FEW && !reaches(first).size) {
    ;[steps, been, broad] = [[], new Set([first]), true]
    tell(first, 0)
  }

  // Small helpers say nothing where there is more to tell. Of a long way the steps that say least go first, those deep
  // down before those near the start; one that others start from stays with them. Of a program that comes to no data only
  // the length of its way says which are too small.
  const kept = new Set(!broad && strong().length >= 3 ? strong() : steps)
  const into = new Map(steps.map((step) => [step.to, step]))
  for (const { from } of kept) if (into.has(from)) kept.add(into.get(from))
  const says = new Map([...kept].map((step) => [step, step.worth * (broad ? 0.5 : 0.75) ** step.far]))
  while (kept.size > most) {
    const from = new Set([...kept].map((step) => step.from))
    const leaves = [...kept].filter(({ to }) => !from.has(to))
    leaves.sort((a, b) => says.get(a) - says.get(b) || b.far - a.far || steps.indexOf(b) - steps.indexOf(a))
    kept.delete(leaves[0])
  }
  const plain = ({ path, id, thing }) => ({ path, id, thing })
  return {
    start: plain(first),
    data: dataOf(first),
    steps: steps.filter((step) => kept.has(step)).map(({ from, to, line, at, how, text, data, far }) => ({ from: plain(from), to: plain(to), line, how, far, data, ...(text && { text }), ...(at && { at }) })),
    nodes: all.size,
    left: steps.length - kept.size,
  }
}

// filters are what a controller of Rails does before and after an action: before_action :set_order, only: :show.
function filters({ one, thing, path, door }) {
  if (!door || one.language !== 'rb' || thing?.kind !== 'method' || !/_controller\.rb$/.test(path)) return []
  const names = (said, word) => new RegExp(String.raw`\b${word}:\s*(%?i?\[[^\]]*(?:\]|$)|:\w+)`).exec(said)?.[1].match(/\w+/g)
  // What follows a comma or a bracket that opens goes on with it, on the next line too.
  return [...one.text.matchAll(/^[ \t]*(?:before|around|after)_action[ \t(]+(:\w+[!?]?(?:[ \t]*,\s*:\w+[!?]?)*)((?:[^\n]*[,[][ \t]*\n)*[^\n]*)$/gm)].flatMap(({ index, 1: own, 2: rest }) => {
    const [only, except] = [names(rest, 'only'), names(rest, 'except')]
    if ((only && !only.includes(thing.name)) || except?.includes(thing.name)) return []
    const line = one.text.slice(0, index).split('\n').length
    return (own.match(/\w+[!?]?/g) ?? []).flatMap((name) => {
      const at = one.things.findIndex((of) => of.kind === 'method' && of.over === thing.over && of.name === name)
      return at < 0 ? [] : [{ own: at, line, lines: [line], times: 1, how: 'name', filter: true }]
    })
  })
}

// shownBy are the pages a node draws by a name that is written elsewhere in its file: over the methods of a class,
// template_name = "orders/list.html", or as a value of its own, tplHome = "home".
function shownBy(deep, { one, id, thing, verbs }) {
  if (!thing || !id) return []
  if (thing.kind === 'class') return verbs ? pagesOver(one, one.places.get(id)) : []
  const named = pagesNamed(deep, one)
  if (!named.length) return []
  const rows = one.text.split('\n')
  return named.flatMap(({ name, use }) => {
    const said = new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`)
    const at = rows.slice(thing.line - 1, thing.end).findIndex((row) => row.includes(name) && said.test(row))
    return at < 0 ? [] : [{ ...use, line: thing.line + at, lines: [thing.line + at] }]
  })
}
// pagesOver are those that a class names over its methods.
const pagesOver = (one, place) => (one.uses[place] ?? []).filter(({ path }) => path && isView(path))
// pagesNamed are the pages a file gives a name of its own, outside of its functions: [{ name, use }].
const pagesOf = new WeakMap()
function pagesNamed(deep, one) {
  if (!pagesOf.has(one)) {
    const rows = one.text.split('\n')
    const loose = (line) => !CALLED.has(one.things[deep.thingAt(one, line)]?.kind)
    pagesOf.set(one, deep.linksFrom(one.path).flatMap(({ to, at }) => (isView(to) ? at.flatMap(([line]) => {
      const name = loose(line) && givenOn(rows[line - 1] ?? '', one.language)
      return name ? [{ name, use: { path: to, name: '', how: 'late', times: 1 } }] : []
    }) : [])))
  }
  return pagesOf.get(one)
}
// givenOn is the name a line gives to what it says: VIEW in static final String VIEW = "orders/form", tplHome in
// tplHome templates.TplName = "home".
function givenOn(row, language) {
  const head = /^([^='"`(]*?)\s*:?=(?![=>])/.exec(row)?.[1]
  if (!head) return null
  if (language === 'go') return head.match(/\b(?!(?:const|var)\b)[A-Za-z_]\w*/)?.[0]
  return (/([\w$]+)\??\s*:/.exec(head) ?? /([\w$]+)$/.exec(head))?.[1]
}

// placesOf are the places of a node's own code: of a class as a whole its constructor and what it is asked for.
function placesOf(deep, { one, id, thing, page, made, verbs }) {
  const place = id ? one.places.get(id) : -1
  // Of a component what it shows, what runs when it is made, and the functions that nothing in it asks for: one comes to
  // the others from there.
  if (page && isComponent(one.language)) {
    const asked = new Set(one.uses.flatMap((uses, i) => uses.flatMap(({ own }) => (own === undefined || own === i ? [] : [own]))))
    return one.things.flatMap(({ kind }, i) => (asked.has(i) && HOLDS.has(kind) ? [] : [i]))
  }
  // Of a page all that is in it: what it shows, what it does when it opens, and then what it does when asked.
  if (page) {
    const own = one.things.flatMap((_, i) => [i])
    return [...own.filter((i) => !OPENS.test(one.things[i].name) && one.things[i].over < 0), ...own.filter((i) => OPENS.test(one.things[i].name)), ...own.filter((i) => one.things[i].over >= 0 && !OPENS.test(one.things[i].name))]
  }
  if (!id && !one.through) return one.things.flatMap((of, i) => (of.over < 0 ? [i] : []))
  if (thing && thing.kind !== 'class') return [place]
  return one.things.flatMap((of, i) => (of.over === place && ((!made && HANDLES.test(of.name)) || (verbs && VERBS.test(of.name)) || MAKES.test(of.name) || of.name === thing?.name) ? [i] : []))
}

// keepsOf are the tables a type stands for by itself, as OrderRepository extends JpaRepository<Order, Integer> does, and
// what is done to them by one of its names.
function keepsOf(one, place, name) {
  const own = (place < 0 ? one.keeps : one.uses[place]).filter(({ table }) => table)
  return own.map(({ table, line }) => ({ table, verb: doneBy(name) ?? 'READ', line }))
}

// landed is where a call goes on: into the class that answers for an interface, and into what a handler does.
async function landed(deep, found, use, door = false) {
  const one = deep.all.get(found.path)
  if (!one) return null
  if (use.loads) return { ...use.loads, lines: null }
  if (use.answered) {
    const place = one.places.get(found.id)
    const thing = one.things[place]
    if (thing?.kind === 'class') return { path: found.path, id: handler(one, place, use.text) ?? found.id, lines: null }
    return { ...(await doorAt(deep, { path: found.path, line: use.answered, kind: 'route', text: use.text })), door: true }
  }
  const thing = found.id ? one.things[one.places.get(found.id)] : one.through
  // Only what a class does when it is made or asked says something of the way, or when it answers an address: there it
  // may be asked for what its framework gives it, Orders.as_view().
  if (thing?.kind === 'class' && door && use.how !== 'new') {
    const place = thing === one.through ? -1 : one.things.indexOf(thing)
    if (one.things.some((of) => of.over === place && VERBS.test(of.name)) || pagesOver(one, place).length) return { path: found.path, id: found.id, verbs: true }
  }
  if (!thing || found.lost) return null
  // Who asks an interface asks the class that is made after it, where there is only one.
  const box = thing.over >= 0 ? one.things[thing.over] : thing.kind === 'method' ? one.through : null
  const lacks = thing.kind === 'class' && RUNS.has(use.how) && use.how !== 'new' && use.name && use.name !== thing.name.split('.').pop()
  const type = TYPES.has(thing.kind) || lacks ? thing : box && (TYPES.has(box.kind) || box.kind === 'class') ? box : null
  if (lacks && STARTS.test(use.name)) {
    const id = handler(one, thing === one.through ? -1 : one.things.indexOf(thing))
    if (id) return { path: found.path, id }
  }
  if (type && (TYPES.has(type.kind) || lacks || thing.asks)) {
    const other = await deep.answerer(found.path, type.name.split('.').pop(), thing === type ? use.name : thing.name)
    if (other) return { ...other, lines: null }
    const keeps = use.name && RUNS.has(use.how) ? keepsOf(one, type === one.through ? -1 : one.things.indexOf(type), use.name) : []
    if (keeps.length) {
      const line = thing.line || type.line
      return { path: found.path, id: found.id, lines: null, keeps: keeps.map((end) => ({ ...end, line })) }
    }
  }
  if (TYPES.has(thing.kind) || thing.kind === 'value' || thing.kind === 'values' || thing.kind === 'table' || thing.kind === 'text') return null
  // What is only named is handed on, if it can be called.
  if (!RUNS.has(use.how) && !CALLED.has(thing.kind)) return null
  if (thing.kind === 'class') {
    if (!RUNS.has(use.how) && !HANDLES.test(use.name ?? '')) return null
    if (use.how === 'new') return { path: found.path, id: found.id, made: true }
  }
  return { path: found.path, id: found.id, lines: null }
}

// handler is the method of a class that takes a message: the one that names its type, or the one that is called so.
function handler(one, place, text = '') {
  const own = one.things.filter((of) => of.over === place && of.kind === 'method')
  const word = text.split(/[\s/:.]+/).pop()
  return (own.find((of) => HANDLES.test(of.name) && word && of.sign?.includes(word)) ?? own.find((of) => HANDLES.test(of.name)))?.id
}
