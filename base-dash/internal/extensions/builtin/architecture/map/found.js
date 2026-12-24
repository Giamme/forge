// found.js: the flows the code itself tells of. Something comes in: an address that is asked, a page that opens, a
// command, a message, or the program starts. From there it goes from function to function down to the data
// (read/walk.js). Here those places are listed, the ones that say most are chosen, and the way of each is written as a
// flow, as people and the Architect write them: steps from one to the next, each with what happens there.
import { breath } from '../read/breath.js'
import { isView } from '../read/languages.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { doorAt, DOORS, walk } from '../read/walk.js'
import { closed, nameOfThing, titleOf } from './names.js'

const BATCH = 8 // ways that are worked out before the next ones show
const AT_ONCE = 6 // followed side by side: what they ask git for goes in one question
const CODE = 160 // letters of a line of code
const PATIENCE = 1500 // before those that are there show, in a project where the others take longer

// ---- where something comes in

// doorsOf lists them: [{ id, kind, text, path, line, by }], kind being one of read/walk.js: DOORS, and text what it is
// called: 'POST /orders', '/checkout', 'send-mails'; of a program that starts it is empty.
export function doorsOf(atlas) {
  return atlas.once('doors', () => {
    const out = []
    for (const [path, { after }] of atlas.files) {
      if (!after || atlas.after.files.get(path).test) continue
      for (const [line, kind, said, by] of after.said.offers) {
        const text = said.replace(/^ANY /, '')
        if (DOORS.has(kind)) out.push({ id: `${kind} ${text} ${path}`, kind, text, path, line, ...(by && { by }) })
      }
    }
    return out
  })
}

// doorOfThing is a function as such a place: a way can begin at any.
export const doorOfThing = ({ path, thing }) => ({ id: `function ${path}#${thing.id}`, kind: 'function', text: nameOfThing(thing), path, line: thing.line, at: { path, id: thing.id, lines: null } })

// aside are the places a project keeps for what is not its own work: what they do is told last.
const ASIDE = /(^|\/)(examples?|samples?|demos?|scripts?|tools?|hack|deps|third_party|vendor|benches|benchmarks?|docs?|fixtures|playground|stories)\/|(^|\/)(?:build\.(?:rs|go|zig)|(?:run_?)?tests?\.\w+)$/i
const VERBS = { POST: 6, PUT: 4, PATCH: 4, DELETE: 3, GET: 2 }
// What an address begins with that says nothing of what it is about.
const PLAIN = /^(api|rest|v\d+|[:{[<*(].*|)$/i

// topicOf is what one is about: all the addresses of orders say it.
function topicOf({ kind, text, path }) {
  if (kind === 'route' || kind === 'page') return text.replace(/^[A-Z]+ /, '').split('/').find((step) => !PLAIN.test(step))?.toLowerCase() ?? ''
  if (kind === 'command') return text.split(' ').slice(0, 2).join(' ')
  if (kind === 'rpc') return text.split('.')[0]
  return kind === 'start' ? dirOf(path) : text
}
const saysOf = ({ kind, text }) => (kind === 'route' ? (VERBS[text.split(' ')[0]] ?? 3) : 3) - (/[:{[<]/.test(text) ? 0.5 : 0)

// How many of a kind come in one turn: an address says more of a project than that it starts.
const TURN = { route: 3, page: 2, command: 2 }

// chosen puts them in the order in which they are looked into: of each thing the project is about the place that does
// most, the things with most places first, and addresses, pages, commands and messages in turn. leans(path) is how many
// files one uses: of the programs that start the one that uses most is what the project is about.
export function chosen(doors, leans = () => 0) {
  const kinds = new Map([...DOORS].map((kind) => [kind, new Map()]))
  for (const door of doors) {
    const topics = kinds.get(door.kind)
    const topic = topicOf(door)
    topics.get(topic)?.push(door) ?? topics.set(topic, [door])
  }
  const turns = [...kinds].map(([kind, topics]) => {
    const rows = [...topics.values()].map((all) => all.sort((a, b) => saysOf(b) - saysOf(a) || (kind === 'start' ? leans(b.path) - leans(a.path) : 0) || a.text.length - b.text.length))
    rows.sort((a, b) => (kind === 'start' ? leans(b[0].path) - leans(a[0].path) : b.length - a.length))
    // One of each, then the second of each.
    const all = Array.from({ length: Math.max(0, ...rows.map((all) => all.length)) }, (_, i) => rows.flatMap((all) => all[i] ?? [])).flat()
    const by = TURN[kind] ?? 1
    return Array.from({ length: Math.ceil(all.length / by) }, (_, i) => all.slice(i * by, (i + 1) * by))
  })
  const out = Array.from({ length: Math.max(0, ...turns.map((all) => all.length)) }, (_, i) => turns.flatMap((all) => all[i] ?? [])).flat()
  return [...out.filter(({ path }) => !ASIDE.test(path)), ...out.filter(({ path }) => ASIDE.test(path))]
}

// ---- a way as a flow

const refer = ({ path, id }) => (id ? `${path}#${id}` : path)
// What a component shows is that component, by its file. Where a framework takes an address from the names of files, one of
// them says little without its folder: orders/[id], checkout/+page.svelte. So does a page that a server draws,
// orders/index.html.erb.
const BLAND = /^(?:index|page|layout|route|\+[\w.-]+|[[$_@].*)$/
const nameOf = ({ path, thing }) => {
  const file = baseOf(path)
  const own = thing && thing.kind !== 'markup' && thing.kind !== 'text'
  const name = own ? nameOfThing(thing) : file
  const stem = file.replace(/\.[^.]+$/, '')
  return dirOf(path) && (own ? thing.given && name === stem && BLAND.test(stem) : isView(path) || BLAND.test(stem)) ? `${baseOf(dirOf(path))}/${name}` : name
}

// drawnWords says what a file that a server draws is to who gets it.
const drawnWords = (path) => (/mail/i.test(path) ? 'The mail it writes.' : /\.(?:jbuilder|(?:json|xml|js|csv|txt|text|rss|atom)\.\w+)$/.test(path) ? 'The answer it gives.' : 'The page it shows.')

// titleOfDoor is what a way is called by where it begins.
export const titleOfDoor = (atlas, { kind, text, path }) => (kind === 'start' ? `${titleOf(atlas, path)} starts` : kind === 'page' ? `Page ${text}` : text)

// flowOf writes a way as a flow: { id, title, door, found: true, steps, left }. Its first step is where it begins, and has
// no from. A step is { from, to, name, path, line, about, code, at, via, data, systems, far }:
//   name     the function's, of the class it is in, line the one it begins on, about what is said of it there
//   code     the line that leads there, at { path, line } where it is written, via { kind, text } how, if by no plain call
//   data     what it does there: [{ table, verbs } | { system }], by the names one knows them by; systems are their parts
//            on the map
export function flowOf(atlas, deep, door, way) {
  const { wires } = atlas.after
  const systems = atlas.outside().filter(({ sort }) => sort !== 'package')
  const bases = systems.filter(({ sort }) => sort === 'database')
  const title = (id) => systems.find((one) => one.id === `system:${id}`)?.name ?? wires.systems.get(id)?.title ?? id
  const dataOf = (all) => ({
    data: all.map(({ table, verbs, system }) => (system ? { system: title(system) } : { table: wires.tables.get(table)?.name ?? table, verbs })),
    systems: [...new Set(all.flatMap(({ table, system }) => (system ? [`system:${system}`] : table && bases.length === 1 ? [bases[0].id] : [])))].filter((id) => atlas.get(id)),
  })
  const row = (path, line) => deep.all.get(path)?.raw.split('\n')[line - 1]?.trim().slice(0, CODE) ?? ''
  // A page that goes by the name of its file begins where what it gives does, or what it shows.
  const begin = () => {
    const { path, thing } = way.start
    if (door.kind !== 'page' || (path === door.path && thing && door.line >= thing.top && door.line <= thing.end)) return { path: door.path, line: door.line }
    return { path, line: (thing ?? deep.all.get(path)?.things.find(({ kind }) => kind === 'markup'))?.line || door.line }
  }
  const first = begin()
  const placeOf = (place) => ({ to: refer(place), name: nameOf(place), of: place.thing?.of?.split('.').pop() ?? '', path: place.path, line: place.thing?.line || 1, about: place.thing?.about ?? '' })
  return {
    id: door.id,
    title: titleOfDoor(atlas, door),
    door,
    found: true,
    steps: [
      { ...placeOf(way.start), ...dataOf(way.data), at: first, code: row(first.path, first.line), far: 0 },
      ...way.steps.map(({ from, to, line, at = { path: from.path, line }, how, text, far, data }) => ({
        from: refer(from),
        ...placeOf(to),
        ...(isView(to.path) && !isView(from.path) && !to.thing?.about && { about: drawnWords(to.path) }),
        ...dataOf(data),
        code: row(at.path, at.line),
        at,
        ...((how === 'http' || how === 'sent') && text && { via: { kind: how, text } }),
        far,
      })),
    ],
    left: way.left,
  }
}

// passes names what a way goes through, each once: the parts of the map, or its files where all are in one, and the
// systems outside: { parts, systems }.
export function passes(atlas, { steps }) {
  const once = (all) => [...new Set(all)]
  const files = once(steps.map(({ path }) => atlas.at(path)).filter((id) => id !== null))
  const parts = once(files.map((id) => atlas.chain(id).at(-2) ?? '')).filter(Boolean)
  return {
    parts: once((parts.length > 1 ? parts : files).map((id) => titleOf(atlas, id))),
    systems: once(steps.flatMap(({ systems, data }) => [...systems.map((id) => titleOf(atlas, id)), ...data.flatMap(({ system }) => system ?? [])])),
  }
}
// passesWords says it: 'Routes, Orders and 3 more, down to PostgreSQL and Stripe'.
export function passesWords(atlas, flow) {
  const { parts, systems } = passes(atlas, flow)
  return `${list(parts)}${systems.length ? `, down to ${list(systems)}` : ''}`
}

// ---- the words of a step

const list = (names) => (names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])
// dataWords says what a step does to the tables: 'reads orders and lines, writes payments'.
export function dataWords(data) {
  const with_ = (...verbs) => data.filter((one) => one.table && verbs.length === one.verbs.length && verbs.every((verb) => one.verbs.includes(verb))).map(({ table }) => table)
  const [reads, writes, both] = [with_('READ'), with_('WRITE'), with_('READ', 'WRITE')]
  return [reads.length && `reads ${list(reads)}`, writes.length && `writes ${list(writes)}`, both.length && `reads and writes ${list(both)}`].filter(Boolean).join(', ')
}
const systemsIn = (data) => data.flatMap(({ system }) => system ?? [])

// stepWords says a step in a sentence, for a document, for an AI, and for a flow that is kept.
export function stepWords({ about, via, data }) {
  const words = [via && `${via.kind === 'http' ? 'asks' : 'sends'} ${via.text}`, dataWords(data), systemsIn(data).length && `talks to ${list(systemsIn(data))}`].filter(Boolean).join(', ')
  const said = words && `${words[0].toUpperCase()}${words.slice(1)}.`
  return about && said ? `${closed(about)} ${said}` : about || said
}

// keptOf is a found flow as the project's map file keeps it.
export const keptOf = ({ title, steps }) => ({
  title,
  steps: steps.map((step) => ({ ...(step.from && { from: step.from }), to: step.to, ...(stepWords(step) && { says: stepWords(step) }), where: `${step.at.path}:${step.at.line}` })),
})

// ---- working them out

// Found works the ways of one state out, a few at a time, and keeps them.
export class Found {
  constructor(deep) {
    this.deep = deep
    this.known = new Map() // the id of a door to its flow
    this.late = new Map() // flows of the state before that were open when this one came, until they are worked out anew
    this.shown = [] // the flows of the list, those that were worked out first before the others
    this.wanted = BATCH // how many the list is to have
    this.tried = 0
    this.busy = false
  }
  // way answers the flow that begins at a door; at of one that is a function is the place as read/walk.js takes it.
  async way(atlas, door) {
    if (this.known.has(door.id)) return this.known.get(door.id)
    const { deep } = this
    return deep.hold(async () => {
      const start = door.at ?? (await doorAt(deep, door))
      const partOf = (path) => (atlas.at(path) === null ? '' : (atlas.chain(atlas.at(path)).at(-2) ?? ''))
      const flow = flowOf(atlas, deep, door, await walk(deep, start, { partOf }))
      this.known.set(door.id, flow)
      return flow
    })
  }
  // more wants a few more in the list. fill looks into the next ones that were chosen until as many of them lead
  // somewhere; on() says whether to go on, and what was broken off is short until it is filled again. news() tells that
  // some have come before the last did.
  more(atlas, how) {
    this.wanted = this.shown.length + BATCH
    return this.fill(atlas, how)
  }
  get short() {
    return !this.busy && !this.ended && this.shown.length < this.wanted
  }
  async fill(atlas, { on = () => true, news = () => {} } = {}) {
    if (this.busy) return
    this.busy = true
    const richness = (flow) => Object.values(passes(atlas, flow)).flat().length * 2 + Math.min(flow.steps.length, 12) * 0.5 + new Set(flow.steps.flatMap(({ data }) => data.map((one) => one.table ?? one.system))).size
    const found = []
    const show = () => {
      const rich = new Map(found.map((flow) => [flow, richness(flow)]))
      this.shown.push(...found.sort((a, b) => rich.get(b) - rich.get(a)))
      found.length = 0
    }
    let since = performance.now()
    // What was found is held back no longer than that, however long the next one takes.
    const tell = () => {
      if (!found.length || performance.now() - since < PATIENCE) return
      show()
      news()
      since = performance.now()
    }
    try {
      const doors = (this.doors ??= chosen(doorsOf(atlas), (path) => atlas.from.get(path)?.length ?? 0))
      const ahead = []
      const more = () => this.shown.length + found.length < this.wanted && on()
      while (this.tried < doors.length && more()) {
        while (ahead.length < AT_ONCE && this.tried + ahead.length < doors.length) ahead.push(this.way(atlas, doors[this.tried + ahead.length]).catch(() => null))
        const late = setTimeout(tell, since + PATIENCE - performance.now() + 1)
        const flow = await ahead.shift()
        clearTimeout(late)
        this.tried++
        if (flow && (flow.steps.length > 2 || flow.steps.some(({ data }) => data.length))) found.push(flow)
        await breath()
        tell()
      }
    } finally {
      show()
      this.busy = false
    }
  }
  get ended() {
    return !!this.doors && this.tried >= this.doors.length
  }
}
