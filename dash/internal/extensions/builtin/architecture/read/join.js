// join.js: several repositories read as one project, each a folder at its top: a system. What one of them says of itself
// stays as it is. What is added is what joins them: an address that one calls and another answers, a package that one
// makes and another imports, a message that goes from one to the other, and the setting that holds another's address.
// The result is a state as scan.js makes it, so all that is told and drawn of a project is told and drawn of a system.
import { hash } from './keep.js'
import { dirOf, join } from './resolve.js'
import { isOf, serviceOf, settingsOf } from './services.js'
import { fits, isElsewhere, steps } from './wires.js'

// A message is taken for one between repositories only where its name says enough: 'order.paid', not 'change'.
const TELLING = /[a-z\d][-_.:/][a-z\d]|[a-z][A-Z][a-z]/
const MANY = 12 // who send or take one: more, and it is a word of a library
const KINDS = { npm: 'npm', python: 'py', cargo: 'crate', go: 'go' }

const literals = (all) => all.filter((step) => step !== '*').length

// wayOf reads a called address: its steps, and how it may go on where its end is put together: '/status${query}' is
// asked as /status, and may be asked as anything that begins so. sure says that enough of it is written to tell where
// nobody answers it.
function wayOf(address) {
  const said = steps(address)
  const path = address.replace(/[?#].*$/, '')
  const glued = /\/([\w.-]+)\$?\{[^/]*$/.exec(path)?.[1]
  const loose = !!glued || said.steps.at(-1) === '*'
  const all = glued ? [...said.steps.slice(0, -1), glued.toLowerCase()] : said.steps
  return { ...said, steps: all, loose, sure: !glued && literals(all) >= (loose ? 2 : 1) }
}

// scoreOf says how well an answered address fits a called one, 0 where it does not. One that ends in * answers all below.
function scoreOf(one, { steps: called, open }) {
  const plain = fits(called, one.steps, open)
  if (plain || !one.all) return plain
  const start = one.steps.slice(0, -1)
  return start.length && called.length >= start.length ? Math.max(0, fits(called.slice(0, start.length), start) - 5) : 0
}

// routesOf are the addresses a state answers: [{path, line, verb, steps, text, all}].
function routesOf(state) {
  return [...state.facts].flatMap(([path, said]) =>
    state.files.get(path)?.test
      ? []
      : said.offers
          .filter(([, kind]) => kind === 'route')
          .map(([line, , text]) => {
            const [, verb, address] = /^(\S+) (.*)$/.exec(text)
            return { path, line, verb, steps: steps(address).steps, text, all: /(^|\/)\*\w*$/.test(address) }
          }),
  )
}

// answerIn is who answers a call among some addresses: {one}, {below}, those that begin like one whose end is put together
// while it runs, or null.
function answerIn(routes, way, verb, enough) {
  let best = null
  for (const one of routes) {
    if (literals(one.steps) < enough && way.steps.length > 1) continue
    const score = scoreOf(one, way)
    if (!score) continue
    // The path says who answers; of two verbs of one path it is that which was asked for.
    const full = score + (one.verb === verb || one.verb === 'ANY' || verb === 'ANY' ? 0.5 : 0)
    if (!best || full > best.score) best = { one, score: full }
  }
  if (best) return best
  const start = way.steps.at(-1) === '*' ? way.steps.slice(0, -1) : way.steps
  if (!way.loose || literals(start) < Math.max(1, enough)) return null
  const below = routes.filter((one) => one.steps.length > start.length && fits(one.steps.slice(0, start.length), start))
  return below.length ? { below, score: 1 } : null
}

// sharedOf is the folder that some files are in.
function sharedOf(paths) {
  let at = dirOf(paths[0])
  while (at && !paths.every((path) => path.startsWith(`${at}/`))) at = dirOf(at)
  return at
}

// homesOf says for each repository which other one each service is that it speaks of: Map(name -> Map(service -> name)).
// names are what people said of it; then goes what a repository is called; then whom most of its calls lead to.
function homesOf(members, asks, names) {
  const homes = new Map(members.map(({ name }) => [name, new Map()]))
  const votes = new Map()
  for (const { from, service, found } of asks) {
    if (!service || !found) continue
    const key = `${from}\n${service}`
    const all = votes.get(key) ?? votes.set(key, new Map()).get(key)
    all.set(found.name, (all.get(found.name) ?? 0) + 1)
  }
  return (from, service) => {
    const known = homes.get(from)
    if (!known.has(service)) {
      const said = names[service]
      const called = members.filter(({ name, repo }) => name !== from && (isOf(name, service) || isOf(repo ?? '', service)))
      const voted = [...(votes.get(`${from}\n${service}`) ?? [])].sort((a, b) => b[1] - a[1])
      const home = said !== undefined ? (members.find(({ name }) => name === said)?.name ?? null) : called.length === 1 ? called[0].name : voted.length && voted[0][1] > (voted[1]?.[1] ?? 0) ? voted[0][0] : null
      known.set(service, home)
    }
    return known.get(service)
  }
}

// gather puts what each repository's state holds under its folder, into out, and answers their wires.
function gather(members, out) {
  const systems = new Map()
  const tables = new Map()
  const [calls, sent] = [[], []]
  for (const { name, state } of members) {
    const at = (path) => `${name}/${path}`
    for (const [path, file] of state.files) out.files.set(at(path), { ...file, path: at(path) })
    for (const [path, said] of state.facts) out.facts.set(at(path), said)
    for (const [path, said] of state.manifests) out.manifests.set(at(path), said)
    for (const path of state.paths) out.paths.add(at(path))
    for (const [path, file] of state.all) out.all.set(at(path), { ...file, path: at(path) })
    for (const link of state.links) out.links.push({ ...link, from: at(link.from), to: at(link.to) })
    for (const [path, ...rest] of state.lost) out.lost.push([at(path), ...rest])
    for (const [id, one] of state.outside) {
      const all = out.outside.get(id) ?? out.outside.set(id, { ...one, at: [] }).get(id)
      all.at.push(...one.at.map(([path, ...rest]) => [at(path), ...rest]))
    }
    for (const [id, one] of state.wires.systems) {
      const all = systems.get(id) ?? systems.set(id, { ...one, at: [] }).get(id)
      all.at.push(...one.at.map(([path, ...rest]) => [at(path), ...rest]))
    }
    // Two repositories may each have their orders: they are two tables.
    for (const [id, one] of state.wires.tables) tables.set(at(id), { ...one, at: one.at.map(([path, ...rest]) => [at(path), ...rest]), by: one.by.map(([path, ...rest]) => [at(path), ...rest]) })
    for (const one of state.wires.calls) calls.push({ ...one, from: at(one.from), to: at(one.to) })
    for (const one of state.wires.sent) sent.push({ ...one, from: at(one.from), to: at(one.to) })
    for (const key of ['unread', 'away', 'left']) out[key] += state[key]
  }
  return { systems, tables, calls, sent }
}

// asksOf are the calls that nothing in their own repository answers, each with the address of another that fits it best.
function asksOf(members, routes) {
  const asks = []
  for (const { name, state } of members) {
    const inner = new Set(state.wires.calls.map(({ from, line }) => `${from}\n${line}`))
    const own = state.manifests.get('package.json')?.name || name
    for (const [path, said] of state.facts) {
      if (state.files.get(path)?.test) continue
      for (const [line, kind, text] of said.offers) {
        if (kind !== 'call' || inner.has(`${path}\n${line}`)) continue
        const [, verb, address] = /^(\S+) (.*)$/.exec(text)
        const way = wayOf(address)
        if (isElsewhere(way.host) || !way.steps.length) continue
        const ask = { from: name, path, line, verb, text, way, service: serviceOf(address, said, own) }
        // Whoever answers it best; where two do so alike, nothing is said.
        const all = members.filter((other) => other.name !== name).flatMap((other) => {
          const found = answerIn(routes.get(other.name), way, verb, 2)
          return found?.one ? [{ name: other.name, ...found }] : []
        })
        all.sort((a, b) => b.score - a.score)
        if (all.length && !(all[1] && all[1].score === all[0].score)) ask.found = all[0]
        asks.push(ask)
      }
    }
  }
  return asks
}

// leadTo has each of them lead to who answers it: it adds to calls, and answers {gone, reached, gaps}. gone are the lines that
// led to a service, which is one of these repositories, and reached which file comes to which of them.
function leadTo(asks, { routes, homeOf, names, calls }) {
  const gone = new Set()
  const reached = new Set()
  const gaps = []
  for (const { from, path, line, verb, text, way, service, found } of asks) {
    const home = service ? homeOf(from, service) : null
    const known = home ? answerIn(routes.get(home), way, verb, 1) : null
    // Whose address it is counts for more than who has one like it.
    const answer = home ? known && { name: home, ...known } : service && names[service] !== undefined ? null : found
    const here = `${from}/${path}`
    if (home) gone.add(`${here}\n${line}`)
    if (!answer) {
      if (home && way.sure) gaps.push({ from: here, line, text, service, to: home })
      if (home) reached.add(`${here}\n${home}`) && calls.push({ from: here, to: home, line, answered: 0, text })
      continue
    }
    gone.add(`${here}\n${line}`)
    reached.add(`${here}\n${answer.name}`)
    const { one, below } = answer
    if (one) calls.push({ from: here, to: `${answer.name}/${one.path}`, line, answered: one.line, text: one.text })
    else calls.push({ from: here, to: join(answer.name, sharedOf(below.map((other) => other.path))), line, answered: 0, text })
  }
  return { gone, reached, gaps }
}

// settingLinks are for what only knows another's address, to hand it on or to send people there, is joined with it more loosely.
function settingLinks(members, homeOf, reached) {
  const out = []
  for (const { name, state } of members) {
    const own = state.manifests.get('package.json')?.name || name
    for (const [path, said] of state.facts) {
      if (state.files.get(path)?.test) continue
      for (const [service, at] of settingsOf(said)) {
        const home = isOf(own, service) || isOf(name, service) ? null : homeOf(name, service)
        if (!home || reached.has(`${name}/${path}\n${home}`)) continue
        out.push({ from: `${name}/${path}`, to: home, at: at.map(([line, setting]) => [line, 'name', [setting]]) })
      }
    }
  }
  return out
}

// madeIn are the packages the repositories make: Map('npm:name' -> {name, to}), to being the file one gets by its name.
function madeIn(members) {
  const made = new Map()
  for (const { name, state } of members) {
    for (const [path, said] of state.manifests) {
      const kind = KINDS[said.kind]
      const called = said.name || said.module
      if (!kind || !called || state.files.get(path)?.test || made.has(`${kind}:${called}`)) continue
      const folder = dirOf(path)
      const entries = [said.entry, ...(said.exports?.['.'] ?? [])].filter(Boolean).flatMap((entry) => [entry, entry.replace(/^\.?\/?(dist|build|lib)\//, 'src/').replace(/(\.d)?\.[mc]?[jt]s$/, '.ts')])
      const door = [...entries, 'src/index.ts', 'src/index.tsx', 'src/index.js', 'index.ts', 'index.js', 'src/lib.rs'].map((entry) => join(folder, entry)).find((entry) => entry && state.files.has(entry))
      made.set(`${kind}:${called}`, { name, to: join(name, door ?? folder) })
    }
  }
  return made
}

// messagesOf are those that one repository sends and another takes.
function messagesOf(members) {
  const out = []
  const said = new Map()
  for (const { name, state } of members) {
    for (const [path, { offers }] of state.facts) {
      if (state.files.get(path)?.test) continue
      for (const [line, kind, text] of offers) if ((kind === 'send' || kind === 'take') && TELLING.test(text)) (said.get(text) ?? said.set(text, { send: [], take: [] }).get(text))[kind].push({ name, path: `${name}/${path}`, line })
    }
  }
  for (const [text, { send, take }] of said) {
    if (send.length > MANY || take.length > MANY) continue
    for (const one of send) for (const other of take) if (one.name !== other.name) out.push({ from: one.path, to: other.path, line: one.line, answered: other.line, text })
  }
  return out
}

// joined makes one state of those of several repositories:
//   members: [{name, repo, state}]   name is the folder it has at the top, repo what its repository is called
//   names: {service: name}           which repository a service is, where its name does not say so
// Besides what a state has, it answers in members what it was made of, and in gaps the calls that go to one of them and
// that nothing there answers: [{from, line, text, service, to}], to being the repository.
export function joined(members, { names = {} } = {}) {
  const out = { commit: hash(members.map(({ name, state }) => `${name} ${state.sign}`).join('\n')).padStart(40, '0'), now: members.some(({ state }) => state.now), files: new Map(), facts: new Map(), manifests: new Map(), links: [], outside: new Map(), lost: [], unread: 0, away: 0, left: 0, paths: new Set(), all: new Map(), members }
  out.sign = `${out.commit}${JSON.stringify(names)}`
  const wires = gather(members, out)
  const { systems, calls } = wires

  // ---- addresses
  const routes = new Map(members.map(({ name, state }) => [name, routesOf(state)]))
  const asks = asksOf(members, routes)
  const homeOf = homesOf(members, asks, names)
  const { gone, reached, gaps } = leadTo(asks, { routes, homeOf, names, calls })
  out.links.push(...settingLinks(members, homeOf, reached))
  for (const [id, one] of systems) {
    if (!id.startsWith('service ')) continue
    one.at = one.at.filter(([path, line]) => !gone.has(`${path}\n${line}`))
    if (!one.at.length) systems.delete(id)
  }

  // ---- packages that one makes and another imports
  const made = madeIn(members)
  for (const [id, one] of out.outside) {
    const home = made.get(id)
    if (!home) continue
    const theirs = one.at.filter(([path]) => !path.startsWith(`${home.name}/`))
    for (const [path, all] of Map.groupBy(theirs, ([path]) => path)) out.links.push({ from: path, to: home.to, at: all.map(([, line, kind]) => [line, kind, out.facts.get(path)?.uses.find(([at]) => at === line)?.[3]].filter((said) => said !== undefined)) })
    one.at = one.at.filter(([path]) => path.startsWith(`${home.name}/`))
    if (!one.at.length) out.outside.delete(id)
  }

  // ---- messages
  wires.sent.push(...messagesOf(members))
  return { ...out, own: out.facts, wires, gaps, homeOf }
}
