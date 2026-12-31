// wires.js: how parts talk where no import shows it. One part calls an address that another answers, or sends a message
// that another takes; two read and write the same table; a compose file says which containers run side by side; an
// address or a package stands for a system outside, such as a database.
import { controllerOf } from './lang/rails.js'
import { isTest, languageOf } from './languages.js'
import { dirOf, join } from './resolve.js'
import { SQL, systemOf, systemOfImage } from './outside.js'
import { serviceOf, titleOfService } from './services.js'

// steps cuts an address into its steps, what is filled in while it runs as a star. It is open when it is put after a base
// that is not written there: 'orders/1', '${base}/orders'.
//   'https://x.test/api/orders/${id}?all=1' -> {host: 'x.test', steps: ['api', 'orders', '*'], open: false}
export function steps(address) {
  const rest = address.replace(/^(\$?\{[^}]*\}|\$\w+|%s|\\\([^)]*\))/, '')
  const [, host = '', path] = /^(?:https?:\/\/([^/]*))?(.*)$/.exec(rest)
  return {
    host: /[${}]/.test(host) ? '' : host.toLowerCase().replace(/:\d+$/, ''),
    steps: path
      .replace(/[?#].*$/, '')
      .split('/')
      .filter(Boolean)
      .map((step) => (/[${}<>:*\\]|^%\w$/.test(step) || /^\[.*\]$/.test(step) || /^\d+$/.test(step) ? '*' : step.toLowerCase())),
    open: !host && (rest !== address || !path.startsWith('/')),
  }
}

// fits counts the words an answered address has in common with a called one: the answered one may be only the end of
// it, as its router is mounted somewhere, and a called one that is open the end of the answered one. 0 when they differ.
export function fits(called, answered, open = false) {
  if ((answered.length > called.length && !open) || !answered.length || !called.length) return 0
  let same = 0
  let score = 0
  const from = called.length - answered.length
  for (let i = Math.max(0, -from); i < answered.length; i++) {
    const [a, b] = [called[from + i], answered[i]]
    if (a === '*' && b === '*') score += 3
    // What is filled in is a number or a name: /orders/${id} is not answered by /orders/new.
    else if (a === '*') {
      if (i === answered.length - 1) return 0
      score -= 4
    } else if (b !== '*') {
      if (a !== b) return 0
      same++
      score += 10
    }
  }
  // What stands before it must not be an address of its own kind: /users/:id is not answered by /:id alone.
  return same ? Math.max(1, score - Math.abs(from)) : 0
}

// isElsewhere says whether an address names a host of its own: not this computer, nor one that stands for any.
export const isElsewhere = (host) => host.includes('.') && !/^(localhost|127\.|0\.0\.0\.0|example\.|.*\.(local|test|example|internal)$)/.test(host)

// tableKey is one word for a table and for all that its users call it: orders, public.orders, Order; order_items and
// OrderItem; statuses and Status. It is no name to be shown: that is the table's own.
const ODD = { people: 'person', children: 'child' }
export const tableKey = (name) =>
  name
    .replace(/^.*\./, '')
    .replace(/_/g, '')
    .toLowerCase()
    .replace(/(people|children)$/, (many) => ODD[many])
    .replace(/ies$/, 'y')
    .replace(/([^s])s$/, '$1')
    .replace(/(s|x|z|sh|ch)e$/, '$1')
    .replace(/([^s])s$/, '$1')

// tablesOf answers the tables the project keeps: Map(key -> {name, at: [[path, line]], by: [[path, line, verb]]}), where
// each is made and who reads and writes it.
export function tablesOf(facts) {
  const tables = new Map()
  const aka = new Map() // another name it is used by: the class or the constant that stands for it
  const all = [...facts].filter(([path]) => !isTest(path))
  // The steps a database went through make its tables; they are not among those who use them.
  const step = /(^|\/)(migrat\w*|versions|alembic|seeds?)\/|\.sql$/i
  for (const [path, said] of all) {
    for (const [line, kind, name] of said.offers) {
      if (kind !== 'table') continue
      const key = tableKey(name)
      if (!tables.has(key)) tables.set(key, { name: name.replace(/^.*\./, ''), at: [], by: [] })
      tables.get(key).at.push([path, line])
      if (languageOf(path) === 'sql') continue
      const beside = said.names.find(([on]) => on === line) ?? said.names.findLast(([on]) => on < line && on >= line - 4) ?? said.names.find(([on]) => on > line && on <= line + 6)
      if (beside && !aka.has(tableKey(beside[1]))) aka.set(tableKey(beside[1]), key)
    }
  }
  for (const [path, said] of all) {
    if (step.test(path)) continue
    for (const [line, kind, text] of said.offers) {
      if (kind !== 'data') continue
      const [, verb, name, guess] = /^(\w+) (.+?)(\??)$/.exec(text)
      const named = tableKey(name.replace(/^.*::/, ''))
      const key = tables.has(named) ? named : aka.get(named)
      if (key) tables.get(key).by.push([path, line, verb])
      // A table an SQL text names is there, though nothing here makes it.
      else if (!guess && !/^(pg_|sqlite_|information_schema|sys\.)/i.test(name)) tables.set(named, { name: name.replace(/^.*\./, ''), at: [], by: [[path, line, verb]] })
    }
  }
  return tables
}

// sentOf joins what one file sends with those that take it: [{from, to, line, answered, text}].
export function sentOf(facts) {
  const sent = new Map()
  for (const [path, said] of facts) {
    if (isTest(path)) continue
    for (const [line, kind, name] of said.offers) {
      if (kind !== 'send' && kind !== 'take') continue
      if (!sent.has(name)) sent.set(name, { send: [], take: [] })
      sent.get(name)[kind].push([path, line])
    }
  }
  const out = []
  for (const [text, { send, take }] of sent) {
    // What very many send or take is a word of a library, not a message of the project.
    if (send.length > 12 || take.length > 12) continue
    for (const [from, line] of send) for (const [to, answered] of take) if (from !== to) out.push({ from, to, line, answered, text })
  }
  return out
}

// wiresOf answers
//   calls: [{from, to, line, answered, text}]          a call and the file and line that answer it
//   sent: [{from, to, line, answered, text}]           a message and the file and line that take it
//   tables: Map(key -> {name, at, by})                 the tables, where each is made, and who reads and writes it
//   systems: Map(id -> {id, title, sort, at: [[path, line, text]]})   what the project talks to outside
// A compose file tells of a whole folder, so what it says has the folder for its path, no line, and a text. outside are
// the packages the files import, as linksOf has them. What tests say does not count, nor what helps them does (helpers.js).
export function wiresOf({ facts: all, manifests, finder, outside, helpers = new Set() }) {
  const facts = new Map([...all].filter(([path]) => !isTest(path) && !helpers.has(path)))
  const answers = []
  for (const [path, said] of facts) {
    for (const [line, kind, text, by] of said.offers) {
      if (kind !== 'route') continue
      const [, verb, address] = /^(\S+) (.*)$/.exec(text)
      // Rails and Laravel write their addresses in one file, and each says which controller answers it.
      const other = by && (controllerOf(path, by) ?? finder.find(path, [line, by.replace(/#.*$/, '')])?.to)
      const place = other && facts.has(other) ? { path: other, line: facts.get(other).offers.find(([, kind, name]) => kind === 'action' && by.endsWith(`#${name}`))?.[0] ?? 0 } : { path, line }
      answers.push({ ...place, verb, steps: steps(address).steps, text })
    }
  }
  const systems = new Map()
  const talk = (system, path, line, text) => {
    if (!systems.has(system.id)) systems.set(system.id, { ...system, at: [] })
    systems.get(system.id).at.push(text ? [path, line, text] : [path, line])
  }
  // Two addresses are held against each other from their ends on: one that ends in a word is answered by those that do so
  // too, or in what is filled in.
  const own = manifests.get('package.json')?.name ?? ''
  const ends = new Map()
  const near = (end) => ends.get(end) ?? ends.set(end, answers.filter(({ steps }) => ['*', end].includes(steps.at(-1)))).get(end)
  const calls = []
  for (const [path, said] of facts) {
    for (const [line, kind, text] of said.offers) {
      if (kind !== 'call') continue
      const [, verb, address] = /^(\S+) (.*)$/.exec(text)
      const called = steps(address)
      if (isElsewhere(called.host)) {
        const system = systemOf('host', called.host)
        if (system) talk(system, path, line)
        continue
      }
      let best = null
      let tie = false
      for (const one of near(called.steps.at(-1))) {
        if (one.path === path || (one.verb !== verb && one.verb !== 'ANY' && verb !== 'ANY')) continue
        const score = fits(called.steps, one.steps, called.open)
        if (!score || (best && score < best.score)) continue
        tie = best !== null && score === best.score && best.one.path !== one.path
        best = { one, score }
      }
      // Two files that answer alike leave it open which is meant, so nothing is said.
      if (best && !tie) calls.push({ from: path, to: best.one.path, line, answered: best.one.line, text: best.one.text })
      if (best) continue
      // Nothing here answers it: it goes to a service of its own, by the name its address has.
      const service = serviceOf(address, said, own)
      if (service) talk({ id: `service ${service}`, title: titleOfService(service), sort: 'service' }, path, line, text)
    }
  }
  for (const { kind, name, at } of outside.values()) {
    const system = systemOf(kind, name)
    if (system) for (const [path, line, as] of at) if (as !== 'type' && facts.has(path)) talk(system, path, line)
  }
  for (const [path, said] of manifests) {
    if (said.kind !== 'compose' || isTest(path)) continue
    const at = dirOf(path)
    const place = (one) => (one?.build ? join(at, one.build) : null)
    for (const one of Object.values(said.services)) {
      const from = place(one)
      for (const name of one.after) {
        const other = said.services[name]
        const text = `waits for ${name}, in ${path}`
        const system = other?.image && systemOfImage(other.image)
        if (from && finder.folders.has(from) && system) talk(system, from, 0, text)
        const to = place(other)
        if (from && to && from !== to && finder.folders.has(from) && finder.folders.has(to)) calls.push({ from, to, line: 0, answered: 0, text })
      }
    }
  }
  // A mapper of tables says that there is a database, not which.
  const known = SQL.filter((id) => systems.has(id))
  if (systems.has('sql') && known.length === 1) {
    systems.get(known[0]).at.push(...systems.get('sql').at)
    systems.delete('sql')
  }
  return { calls, sent: sentOf(facts), systems, tables: tablesOf(facts) }
}
