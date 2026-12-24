// felt.js: how far a change is felt: by what calls the functions that changed, and what calls those, up to the pages,
// the addresses and the commands somebody comes in by (read/reach.js); and which tests would notice. The same is asked of
// a function nobody changed yet: that is what a change there would reach.
import { changedIn, sayingOf } from '../read/members.js'
import { reach, testsOf, wayTo } from '../read/reach.js'
import { baseOf } from '../read/resolve.js'
import { doorsOf, flowOf, titleOfDoor } from './found.js'
import { many } from './names.js'
import { linesOf } from './things.js'

// What somebody sees first comes first.
const ORDER = ['page', 'route', 'rpc', 'command', 'take', 'start']
// What runs, so that a test can notice it.
const RUNS = new Set(['function', 'method', 'component', 'class', 'route', 'page', 'command', 'rpc', 'take'])
export const runs = (thing) => RUNS.has(thing?.kind)

const said = (one, thing) => sayingOf(one, linesOf(thing))

// startsOf are the functions a comparison changed, where a change of theirs is felt: { starts, lines, also, some }
//   starts  [{ path, id, was, thing, only }], of a class only its methods where nothing else of it changed; only says
//           which names of a value changed where it holds many (members.js)
//   lines   Map(path -> Set of the numbers of its lines that changed), of files that were there before
//   also    the files that ask a table that changed, as reach() takes them
//   some    [read, all], how many of the changed files were read
// inside(path) lists what is in a file, set beside what was in it (things.js: pairsOf), null for one that is not read.
export function startsOf(atlas, inside) {
  const [starts, lines, also] = [[], new Map(), []]
  let [read, all] = [0, 0]
  const { tables = new Map() } = atlas.after.wires
  for (const [here, { before, after }] of atlas.files) {
    if (!after || !atlas.get(here)?.was) continue
    all++
    const pairs = inside(here)
    if (!pairs) continue
    read++
    const { path } = after
    const changed = new Set()
    const then = pairs.find(({ was, old }) => old || was === 'gone')
    for (const one of pairs) {
      const { id, thing, was, old } = one
      if (was !== 'new' && was !== 'changed') continue
      for (const line of linesIn(one)) changed.add(line)
      if (was === 'changed' && (said(one.one, thing) === said(old.one, old.thing) || !ownIn(one, pairs))) continue
      const only = then && changedIn(one.one, thing, then.old?.one ?? then.one, old?.thing)
      if (only && !only.names.size) continue
      const start = { path, id, was, thing, ...(only && { only }) }
      starts.push(start)
      if (thing.kind !== 'table') continue
      const own = new Set(linesOf(thing))
      for (const [table, { at, by }] of tables) {
        if (!at.some(([file, line]) => file === path && own.has(line))) continue
        const first = new Map(by.toReversed().map(([file, line]) => [file, line]))
        for (const [file, line] of first) also.push({ path: file, line, how: 'data', fits: (use) => use.table === table, to: start })
      }
    }
    if (before) lines.set(path, changed)
  }
  return { starts, lines, also, some: [read, all] }
}
// startsIn are the places that a change of a file begins at, or of one thing in it with all it holds.
export function startsIn(one, own = null) {
  if (!one) return []
  const within = (thing) => !own || (!!thing && (thing === own || within(one.things[thing.over])))
  return [...(own ? [] : [{ path: one.path, id: '' }]), ...one.things.filter(within).map((thing) => ({ path: one.path, id: thing.id, thing }))]
}
// linesIn are the lines of a thing that changed; where only some went, the one that comes after them.
function linesIn({ thing, was, diff }) {
  if (was === 'new') return linesOf(thing)
  return diff.flatMap(([then, now], i) => (then === null ? [now] : now === null ? [diff.slice(i).find(([, line]) => line !== null)?.[1] ?? thing.end] : []))
}
// ownIn says whether a thing that holds others changed outside of them.
function ownIn({ id, diff }, pairs) {
  const kids = pairs.filter(({ over }) => over === id)
  const now = new Set(kids.flatMap(({ was, thing }) => (was === 'gone' ? [] : linesOf(thing))))
  const then = new Set(kids.flatMap(({ was, thing, old }) => (was === 'gone' ? linesOf(thing) : old ? linesOf(old.thing) : [])))
  return diff.some(([was, is]) => (was === null ? !now.has(is) : is === null && !then.has(was)))
}

// Felt is what was found, and grows while it is looked for:
//   doors  [{ id, door, far, was, title }], what people see first, and of a kind the nearest first
//   tests  [{ path, line, to }], the nearest first; untold are the starts that no test comes to
//   flows  the ways from a door to the change that were asked of it
//   far    Map(id of a part of the map -> how many calls away the nearest of it is)
//   links  the pairs of files the change goes over: Set of 'path of the one that calls\npath of the one it calls'
export class Felt {
  // of: what it is about, '' for a comparison or the id of a part; from as startsOf answers it
  constructor(atlas, deep, { of = '', starts, lines = new Map(), also = [], some = null }) {
    Object.assign(this, { of, deep, starts, lines, also, some, busy: false, done: false, left: 0, unread: 0, doors: [], tests: [], untold: [], far: new Map(), links: new Set(), found: new Map(), nodes: new Map(), flows: new Set() })
    this.news = new Map(doorsOf(atlas).map((door) => [door.id, door]))
    this.had = new Set([...atlas.files.values()].flatMap(({ before }) => (before?.said.offers ?? []).map(([, kind, text]) => `${kind} ${text.replace(/^ANY /, '')}`)))
  }

  // work looks for all of it: on() says whether to go on, news() that there is more.
  async work(atlas, { on = () => true, news = () => {} } = {}) {
    this.busy = true
    // Of a file that is new all lines are.
    const touched = ({ path }, [from, to]) => !this.lines.has(path) || [...this.lines.get(path)].some((line) => line >= from && line <= to)
    try {
      const got = await reach(this.deep, this.starts, {
        doors: [...this.news.values()],
        also: this.also,
        touched,
        on,
        news: (got) => {
          this.take(atlas, got)
          news()
        },
      })
      this.take(atlas, got)
      this.done = on()
    } finally {
      this.busy = false
    }
    return this
  }

  take(atlas, got) {
    const { starts } = this
    const compared = !!atlas.before && !this.of
    this.nodes = got.nodes
    this.left = got.left
    this.unread = got.unread
    this.found = got.doors
    this.doors = [...got.doors.values()]
      .map(({ door, far }) => ({ id: door.id, door, far, was: compared && !this.had.has(`${door.kind} ${door.text}`) ? 'new' : '' }))
      .sort((a, b) => ORDER.indexOf(a.door.kind) - ORDER.indexOf(b.door.kind) || a.far - b.far || (a.door.text < b.door.text ? -1 : 1))
    this.tests = [...got.tests.values()].sort((a, b) => a.to.far - b.to.far || (a.path < b.path ? -1 : 1))
    this.untold = starts.filter((start) => runs(start.thing) && !testsOf(got, start).size)
    this.far = new Map()
    this.links = new Set()
    const put = (id, far) => far < (this.far.get(id) ?? Infinity) && this.far.set(id, far)
    for (const { path, id, far } of got.nodes.values()) {
      const file = atlas.at(path)
      if (file === null) continue
      if (id) for (let own = id; own; own = own.includes('.') ? own.slice(0, own.lastIndexOf('.')) : '') put(`${file}#${own}`, far)
      for (const over of atlas.chain(file)) put(over, far)
    }
    // All that call one of them, not only the nearest.
    for (const node of got.nodes.values()) {
      for (const caller of node.callers) {
        const from = got.nodes.get(caller)
        if (!from || from.path === node.path) continue
        const [one, other] = [atlas.at(from.path), atlas.at(node.path)]
        if (one !== null && other !== null) this.links.add(`${one}\n${other}`)
      }
    }
  }

  // flow is the way from one of the doors to the change, as one can go along it on the map.
  async flow(atlas, id) {
    const one = this.found.get(id)
    const nodes = wayTo(one)
    await this.deep.read([one.door.path, ...nodes.map(({ path }) => path)])
    const at = ({ path, id }) => {
      const { things, places } = this.deep.all.get(path) ?? {}
      return { path, id, thing: (id && things?.[places.get(id)]) || null }
    }
    const steps = nodes.slice(1).map((node, i) => ({ from: at(nodes[i]), to: at(node), line: nodes[i].line, how: nodes[i].how, far: i, data: [] }))
    const flow = { ...flowOf(atlas, this.deep, one.door, { start: at(nodes[0]), data: [], steps, left: 0 }), id: `felt ${this.of} ${id}`, felt: true, of: this.of }
    this.flows.add(flow)
    return flow
  }
}

// feltIn says in one line where it is felt: 'Felt in 2 pages, 4 addresses and 1 command'; '' where it is nowhere.
const KINDS = { page: ['page'], route: ['address', 'addresses'], rpc: ['call'], command: ['command'], take: ['message'], start: ['program'] }
export function feltIn({ doors }) {
  const all = Object.entries(KINDS).flatMap(([kind, words]) => {
    const count = doors.filter(({ door }) => door.kind === kind).length
    return count ? [many(count, ...words)] : []
  })
  return all.length ? `Felt in ${all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]}` : ''
}

// feltWords names it in Markdown, one line for each of where it is felt, the tests that call it, and what no test calls.
export function feltWords(atlas, { doors, tests, untold }, { most = 12 } = {}) {
  const some = (all, say) => `${all.slice(0, most).map((one) => `\`${say(one)}\``).join(', ')}${all.length > most ? ` and ${all.length - most} more` : ''}`
  return [
    ...(doors.length ? [`- Felt in ${some(doors, ({ door }) => titleOfDoor(atlas, door))}`] : ['- No page, address or command leads to it']),
    ...(tests.length ? [`- Tests that call it: ${some(tests, ({ path }) => path)}`] : []),
    ...(untold.length ? [`- No test calls ${some(untold, ({ path, id }) => `${id || baseOf(path)} (${baseOf(path)})`)}`] : []),
  ]
}
