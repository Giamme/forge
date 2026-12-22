// wires.js: how parts talk where no import shows it. One part calls an address that another answers; a compose file
// says which containers run side by side; an address or a package stands for a system outside, such as a database.
import { isTest } from './languages.js'
import { dirOf, join } from './resolve.js'
import { SQL, systemOf, systemOfImage } from './outside.js'

// steps cuts an address into its steps, what is filled in while it runs as a star.
//   'https://x.test/api/orders/${id}?all=1' -> {host: 'x.test', steps: ['api', 'orders', '*']}
export function steps(address) {
  const [, host = '', path] = /^(?:https?:\/\/([^/]*))?(.*)$/.exec(address.replace(/^(\$\{[^}]*\}|\{[^}]*\})/, ''))
  return {
    host: /[${}]/.test(host) ? '' : host.toLowerCase().replace(/:\d+$/, ''),
    steps: path
      .replace(/[?#].*$/, '')
      .split('/')
      .filter(Boolean)
      .map((step) => (/[${}<>:*]/.test(step) || /^\[.*\]$/.test(step) || /^\d+$/.test(step) ? '*' : step.toLowerCase())),
  }
}

// fits counts the words an answered address has in common with a called one: the answered one may be only the end of
// it, as its router is mounted somewhere. 0 when they differ.
export function fits(called, answered) {
  if (answered.length > called.length || !answered.length) return 0
  let same = 0
  const from = called.length - answered.length
  for (let i = 0; i < answered.length; i++) {
    const [a, b] = [called[from + i], answered[i]]
    if (b === '*' || a === '*') continue
    if (a !== b) return 0
    same++
  }
  // What stands before it must not be an address of its own kind: /users/:id is not answered by /:id alone.
  return same ? same * 10 - from : 0
}

// wiresOf answers
//   calls: [{from, to, line, answered, text}]          a call and the file and line that answer it
//   systems: Map(id -> {id, title, sort, at: [[path, line, text]]})   what the project talks to outside
// A compose file tells of a whole folder, so what it says has the folder for its path, no line, and a text.
export function wiresOf({ facts, manifests, finder }) {
  const answers = []
  for (const [path, said] of facts) {
    if (isTest(path)) continue
    for (const [line, kind, text] of said.offers) {
      if (kind !== 'route') continue
      const [, verb, address] = /^(\S+) (.*)$/.exec(text)
      answers.push({ path, line, verb, steps: steps(address).steps, text })
    }
  }
  const systems = new Map()
  const talk = (system, path, line, text) => {
    if (!systems.has(system.id)) systems.set(system.id, { ...system, at: [] })
    systems.get(system.id).at.push(text ? [path, line, text] : [path, line])
  }
  const calls = []
  for (const [path, said] of facts) {
    if (isTest(path)) continue
    for (const [line, kind, text] of said.offers) {
      if (kind !== 'call') continue
      const [, verb, address] = /^(\S+) (.*)$/.exec(text)
      const called = steps(address)
      if (called.host && called.host.includes('.') && !/^(localhost|127\.|0\.0\.0\.0|example\.|.*\.(local|test|example|internal)$)/.test(called.host)) {
        const system = systemOf('host', called.host)
        if (system) talk(system, path, line)
        continue
      }
      let best = null
      let tie = false
      for (const one of answers) {
        if (one.path === path || (one.verb !== verb && one.verb !== 'ANY' && verb !== 'ANY')) continue
        const score = fits(called.steps, one.steps)
        if (!score || (best && score < best.score)) continue
        tie = best !== null && score === best.score && best.one.path !== one.path
        best = { one, score }
      }
      // Two files that answer alike leave it open which is meant, so nothing is said.
      if (best && !tie) calls.push({ from: path, to: best.one.path, line, answered: best.one.line, text: best.one.text })
    }
    for (const use of said.uses) {
      if (use[2] === 'type') continue
      const found = finder.find(path, use)
      const system = found.out && systemOf(found.out.kind, found.out.name)
      if (system) talk(system, path, use[0])
    }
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
  return { calls, systems }
}
