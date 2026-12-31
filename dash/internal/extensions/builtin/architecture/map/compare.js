// compare.js: what one state of the project does to the architecture of another, said from the top: a link between two
// files is told as a link between the highest two parts that had none, once, with every line that makes it. Where a
// change closes a circle, breaks a rule or brings in a system, it says so first.
import { baseOf, dirOf } from '../read/resolve.js'
import { runs, strongest } from './atlas.js'
import { cyclesOf, round } from './cycles.js'
import { gapsBetween } from './joins.js'
import { listOf, many, titleOf } from './names.js'
import { breakWords, brokenRules, freshOf, ruleWords } from './rules.js'
import { OFFERS } from './sorts.js'

// By what one part uses another where no plain import does.
const BY = { type: [', for its types only'], name: [', by its name in a text'], call: [', over its addresses'], sent: [', by messages'] }

const MIGRATIONS = /^((?:.+\/)?(?:migrations?|migrate))\/[^/]+$/i

// How much a change says of the architecture; the list is in this order.
const WEIGHT = { rule: 100, gap: 98, cycle: 95, system: 80, part: 75, link: 60, moved: 50, route: 45, page: 45, table: 45, take: 44, command: 43, package: 40, setting: 35, size: 20, small: 10 }

const lineUses = (link, side) => link[side].map(({ from, line, kind, names, text, to, answered }) => ({ path: from, line, side, kind, ...(names && { names }), ...(text && { text }), ...(answered && { to, answered }) }))
const evidence = (links, side) => links.flatMap((link) => lineUses(link, side))

// ends lists the parts that hold a link's end on its own side of where the two part: the folders from the top, or the
// file alone when it stands there itself.
function ends(atlas, link) {
  const { deep } = atlas.meet(link)
  const side = (id) => {
    const chain = atlas.chain(id).slice(deep)
    return chain.length > 1 && atlas.get(id).kind === 'file' ? chain.slice(0, -1) : chain
  }
  return [side(link.from), side(link.to)]
}

// firsts groups the links that are only on one side by the highest pair of parts that had no link on the other. Those
// between parts that had one are small: they add to what was there.
function firsts(atlas, was, other) {
  const had = atlas.once(`pairs ${other}`, () => {
    const all = new Set()
    const seen = new Set()
    for (const link of atlas.links) {
      if (!link[other].length) continue
      const [a, b] = ends(atlas, link)
      const name = `${a[a.length - 1]}\n${b[b.length - 1]}`
      if (seen.has(name)) continue
      seen.add(name)
      for (const one of a) for (const two of b) all.add(`${one}\n${two}`)
    }
    return all
  })
  const out = new Map()
  for (const link of atlas.links) {
    if (link.was !== was) continue
    const [a, b] = ends(atlas, link)
    let pair = null
    for (let sum = 0; !pair && sum <= a.length + b.length - 2; sum++) {
      for (let i = Math.max(0, sum - b.length + 1); i <= Math.min(sum, a.length - 1); i++) {
        if (had.has(`${a[i]}\n${b[sum - i]}`)) continue
        pair = [a[i], b[sum - i]]
        break
      }
    }
    const name = pair ? pair.join('\n') : `small ${atlas.meet(link).over}`
    out.get(name)?.links.push(link) ?? out.set(name, { ...(pair ? { from: pair[0], to: pair[1] } : { over: atlas.meet(link).over }), links: [link] })
  }
  return [...out.values()]
}

// offered counts what the files of a state offer of a kind: text to where.
function offered(state, atlas, kind) {
  const out = new Map()
  for (const [path, said] of state.facts) {
    if (!state.files.has(path) || (state.files.get(path).test && !atlas.tests) || atlas.hides(path)) continue
    for (const [line, sort, text] of said.offers) if (sort === kind) out.get(text)?.push({ path, line }) ?? out.set(text, [{ path, line }])
  }
  return out
}

// needs lists the outside packages the manifests of a state ask for: 'npm react' -> {name, kind, version, path, by}. The
// manifests of one project may ask for several versions, by: Map(path -> version); the first is that of the highest.
function needs(state) {
  const out = new Map()
  const steps = (path) => path.split('/').length
  for (const [path, { kind, needs: all }] of [...state.manifests].sort(([a], [b]) => steps(a) - steps(b) || (a < b ? -1 : 1))) {
    for (const [name, version] of Object.entries(all ?? {})) {
      if (/^(path|workspace|file|link):/.test(version)) continue
      const id = `${kind} ${name}`
      if (!out.has(id)) out.set(id, { name, kind, version, path, by: new Map() })
      out.get(id).by.set(path, version)
    }
  }
  return out
}
const major = (version) => /(\d+)(?:\.(\d+))?/.exec(version)?.slice(1, 3).map(Number)
const isBig = (one, two) => {
  const [a, b] = [major(one), major(two)]
  return !!a && !!b && (a[0] !== b[0] || (a[0] === 0 && a[1] !== b[1]))
}
// raised finds the packages that are asked for in another large version now, each manifest held against what it said
// itself before, and against all of them where none of those is left.
function raised(had, has) {
  return [...has].flatMap(([id, { name, kind, by }]) => {
    const old = had.get(id)?.by
    if (!old) return []
    const same = [...by.keys()].some((path) => old.has(path))
    const found = [...by].find(([path, version]) => (same ? old.has(path) && isBig(old.get(path), version) : [...old.values()].every((was) => isBig(was, version))))
    return found ? [{ name, kind, path: found[0], version: found[1], was: old.get(found[0]) ?? [...old.values()][0] }] : []
  })
}

// changesOf answers every change, the ones that say most first:
//   { id, kind, tone, weight, was, say, parts, road, links, at, count }
//   tone: 'bad' wants a look · 'good' mends something · '' is neither
//   say: words and {part}, {file}, {name}    at: where it is, {path, line, side}
export function changesOf(atlas) {
  if (!atlas.before) return []
  return atlas.once('changes', () => {
    const { before, after } = atlas
    const out = []
    const add = (kind, was, id, more) => out.push({ id: `${kind} ${was} ${id}`, kind, was, tone: '', weight: WEIGHT[kind], parts: [], links: [], at: [], ...more })

    // ---- circles and rules
    const cycles = { before: cyclesOf(atlas, 'before'), after: cyclesOf(atlas, 'after') }
    const known = (list, one) => list.find((other) => other.over === one.over && one.parts.every((part) => other.parts.includes(part)))
    for (const cycle of cycles.after) {
      if (known(cycles.before, cycle)) continue
      const grew = cycles.before.some((other) => other.over === cycle.over && other.parts.some((part) => cycle.parts.includes(part)))
      // Of all the ways round, the one that goes over what is new: two that needed each other before are no news.
      const had = new Set(atlas.inside(cycle.over).roads.filter((road) => road.links.some((link) => link.before.some(runs))).map((road) => road.id))
      const way = round(cycle.parts, cycle.next, cycle.roads.filter((road) => !had.has(road.id)))
      const roads = way.map((part, i) => cycle.roads.find((road) => road.from === part && road.to === way[(i + 1) % way.length]))
      const links = roads.flatMap((road) => road?.links.filter((link) => link.was === 'new') ?? [])
      const say = way.length === 2 ? [{ part: way[0] }, ' and ', { part: way[1] }, ' now need each other'] : [...way.flatMap((part) => [{ part }, ' → ']), { part: way[0] }, ' is a circle now']
      add('cycle', 'new', cycle.id, { tone: 'bad', cycle, say: grew && cycle.parts.length > way.length ? [...say, `, in a knot of ${cycle.parts.length} parts`] : say, parts: way, roads: roads.filter(Boolean), links, at: evidence(links, 'after'), weight: WEIGHT.cycle - atlas.get(cycle.over).deep })
    }
    for (const cycle of cycles.before) {
      if (cycles.after.some((other) => other.over === cycle.over && other.parts.some((part) => cycle.parts.includes(part)))) continue
      const links = atlas.inside(cycle.over).roads.filter((road) => cycle.parts.includes(road.from) && cycle.parts.includes(road.to)).flatMap((road) => road.links.filter((link) => link.was === 'gone'))
      const shown = cycle.way.filter((part) => atlas.get(part))
      add('cycle', 'gone', cycle.id, { tone: 'good', cycle, say: [...shown.flatMap((part, i) => [...(i ? [i === shown.length - 1 ? ' and ' : ', '] : []), { part }]), ' no longer need each other'], parts: shown, links, at: evidence(links, 'before'), weight: WEIGHT.cycle - 20 - atlas.get(cycle.over).deep })
    }
    const wasBroken = new Map(brokenRules(atlas, 'before').map((one) => [one.id, one]))
    for (const one of brokenRules(atlas, 'after')) {
      const old = wasBroken.get(one.id)
      const fresh = freshOf(atlas, one, old)
      if (!fresh.length) continue
      add('rule', 'new', one.id, { tone: 'bad', broken: one, ...breakWords(atlas, one, fresh, !!old), links: fresh.map(({ link }) => link).filter(Boolean), at: fresh.flatMap(({ uses }) => uses.map((use) => ({ path: use.from, line: use.line, side: 'after', kind: use.kind }))) })
    }
    for (const [id, one] of wasBroken) {
      if (brokenRules(atlas, 'after').some((other) => other.id === id)) continue
      add('rule', 'gone', id, { tone: 'good', broken: one, say: one.rule ? ['The rule holds again: ', ...ruleWords(atlas, one.rule)] : [`The layers hold again between ${one.layers[0].title} and ${one.layers[1].title}`], links: one.links.map(({ link }) => link).filter(Boolean), weight: WEIGHT.rule - 25 })
    }

    // ---- what one repository of a system asks of another, and has no answer now, or has one again
    for (const [side, other, was] of [['after', 'before', 'new'], ['before', 'after', 'gone']]) {
      const had = new Set(gapsBetween(atlas, other).flatMap(({ gaps }) => gaps.map(({ key }) => key)))
      for (const { from, to, gaps } of gapsBetween(atlas, side)) {
        const own = gaps.filter(({ key }) => !had.has(key))
        if (!own.length) continue
        const asked = names(own.map((one) => one.asked))
        // One that is gone has its answer now, unless it is no longer asked.
        const still = was === 'gone' && own.every(({ from: path, text }) => atlas.after?.facts.get(path)?.offers.some(([, kind, said]) => kind === 'call' && said === text))
        add('gap', was, `${from} ${to}`, {
          tone: was === 'new' ? 'bad' : 'good',
          say: was === 'new' ? [{ part: from }, ' asks ', { part: to }, ' for what nothing there answers: ', ...asked] : still ? [{ part: to }, ' answers now what ', { part: from }, ' asks it for: ', ...asked] : [{ part: from }, ' no longer asks ', { part: to }, ' for what nothing answers: ', ...asked],
          parts: [from, to],
          links: atlas.between(from, to).filter((link) => own.some((gap) => link[side].some((use) => use.from === gap.from && use.line === gap.line))),
          at: own.map(({ from: path, line }) => ({ path, line, side, kind: 'call' })),
          weight: WEIGHT.gap - (was === 'gone' ? 25 : 0),
        })
      }
    }

    // ---- outside: systems, and the packages the manifests ask for
    for (const one of atlas.outside()) {
      if (!one.was || one.sort === 'package') continue
      const parts = [...new Set(one.at.map(({ path }) => top(atlas, atlas.at(path))).filter(Boolean))]
      add('system', one.was, one.id, { system: one, say: one.was === 'new' ? ['Talks to ', { name: one.title }, ' now, from ', ...listOf(parts)] : ['No longer talks to ', { name: one.title }], parts, at: one.at.map((at) => ({ ...at, side: one.was === 'new' ? 'after' : 'before' })) })
    }
    const [had, has] = [needs(before), needs(after)]
    const fresh = [...has].filter(([id]) => !had.has(id)).map(([, one]) => one)
    const gone = [...had].filter(([id]) => !has.has(id)).map(([, one]) => one)
    const other = raised(had, has)
    if (fresh.length) add('package', 'new', 'all', { say: [`${many(fresh.length, 'new package')}: `, ...names(fresh.map((one) => one.name))], packages: fresh, at: fresh.map(({ path }) => ({ path, line: 0, side: 'after' })) })
    if (gone.length) add('package', 'gone', 'all', { say: [`${many(gone.length, 'package')} less: `, ...names(gone.map((one) => one.name))], packages: gone, at: gone.map(({ path }) => ({ path, line: 0, side: 'before' })), weight: WEIGHT.package - 5 })
    if (other.length) add('package', 'changed', 'all', { say: [`${many(other.length, 'package')} in another version: `, ...names(other.map((one) => `${one.name} ${one.version}`))], packages: other, at: other.map(({ path }) => ({ path, line: 0, side: 'after' })) })

    // ---- parts
    const inNew = (id) => atlas.chain(id).slice(0, -1).some((over) => over !== '' && atlas.get(over).was === 'new')
    const inGone = (id) => atlas.chain(id).slice(0, -1).some((over) => over !== '' && atlas.get(over).was === 'gone')
    const movedFrom = new Map()
    for (const part of atlas.parts.values()) {
      if (part.id === '' || part.outside || part.kind !== 'folder' || atlas.chain(part.id).some((over) => movedFrom.has(over))) continue
      const from = movedAll(atlas, part)
      if (from === null) continue
      movedFrom.set(part.id, from)
      add('moved', 'changed', part.id, { say: [{ name: from }, ' moved to ', { part: part.id }], parts: [part.id], from, count: part.files, at: [] })
    }
    const left = new Set(movedFrom.values())
    const migrations = new Map()
    for (const part of atlas.parts.values()) {
      if (part.id === '' || part.outside) continue
      const folder = part.kind === 'folder'
      const over = part.over ? [' in ', { part: part.over }] : []
      const size = `${many(part.files, 'file')}, ${many(part.lines, 'line')}`
      if (part.was === 'new' && folder && !inNew(part.id)) {
        const near = around(atlas, part.id, 'new')
        // Tools that change a database make a folder for each step: no part of the architecture, and one line for all.
        const steps = MIGRATIONS.exec(part.path)?.[1]
        if (steps && !near.used.length) {
          migrations.get(steps)?.push(part) ?? migrations.set(steps, [part])
          continue
        }
        add('part', 'new', part.id, { say: ['New part ', { part: part.id }, ...over, ...(near.used.length ? [', used by ', ...listOf(near.used)] : [', used by nothing yet'])], parts: [part.id], count: part.files, size, ...near, weight: WEIGHT.part - part.deep })
      }
      // Of one that moved nothing is said where it was.
      if (part.was === 'gone' && folder && !inGone(part.id) && !left.has(part.path)) add('part', 'gone', part.id, { say: [{ part: part.id }, ...over, ' is gone'], parts: [part.id], count: part.files, size, ...around(atlas, part.id, 'gone'), weight: WEIGHT.part - part.deep - 0.5 })
    }
    for (const [path, parts] of migrations) add('small', 'new', `migrations ${path}`, { say: [parts.length === 1 ? 'A new migration in ' : `${parts.length} new migrations in `, atlas.at(path) ? { part: atlas.at(path) } : path], parts: parts.map(({ id }) => id), count: parts.length })
    // Files that moved by themselves are told by where they went, each way once.
    const ways = new Map()
    for (const part of atlas.parts.values()) {
      if (!part.moved || atlas.chain(part.id).some((over) => movedFrom.has(over))) continue
      const way = `${dirOf(part.moved)}\n${dirOf(part.path)}`
      ways.get(way)?.push(part) ?? ways.set(way, [part])
    }
    for (const [way, moved] of ways) {
      const [from, to] = way.split('\n')
      const [a, b] = [atlas.at(from), atlas.at(to)]
      const what = moved.length === 1 ? { part: moved[0].id } : `${many(moved.length, 'file')}`
      const more = { parts: [...new Set([...moved.map((part) => part.id).slice(0, 12), a, b])].filter((id) => id), count: moved.length, moves: moved.map((part) => [part.moved, part.id]) }
      if (a === b) add('moved', 'changed', way.replace('\n', ' '), { say: moved.length === 1 ? [{ name: baseOf(moved[0].moved) }, ' is called ', what, ' now'] : [what, ' in ', { part: b }, ' are called otherwise now'], ...more, weight: WEIGHT.small })
      else {
        const near = a === null || top(atlas, a) === top(atlas, b)
        add('moved', 'changed', way.replace('\n', ' '), { say: [what, ' moved from ', a === null ? { name: from } : { part: near ? a : top(atlas, a) }, ' to ', { part: near ? b : top(atlas, b) }], ...more, weight: WEIGHT.moved - (near ? 15 : 0) })
      }
    }

    // ---- links between parts that are there before and after. One that goes against a rule was told with that.
    const against = new Set(out.filter((one) => one.kind === 'rule' && one.was === 'new').flatMap((one) => one.links))
    for (const [was, otherSide, side] of [['new', 'before', 'after'], ['gone', 'after', 'before']]) {
      const small = new Map()
      for (const { from, to, over, links } of firsts(atlas, was, otherSide)) {
        // What a new part uses is told with the part.
        const told = (id) => atlas.get(id).kind === 'package' || atlas.chain(id).some((one) => one !== '' && atlas.get(one).was === was && atlas.get(one).kind !== 'file')
        const own = links.filter((link) => !told(link.from) && !told(link.to))
        if (!own.length || own.every((link) => against.has(link))) continue
        // A new file that joins its folder's work is no news of the folder, and neither are two files side by side.
        if (over !== undefined || [from, to].some((id) => atlas.get(id).kind === 'file' && atlas.get(id).was === was) || [from, to].every((id) => atlas.get(id).kind === 'file')) {
          const at = over ?? atlas.meet(own[0]).over
          small.get(at)?.push(...own) ?? small.set(at, [...own])
          continue
        }
        const [a, b] = [atlas.get(from), atlas.get(to)]
        const soft = own.every((link) => link.soft)
        const kinds = [...new Set(own.map((link) => link.kind))]
        const by = BY[soft || kinds.length === 1 ? strongest(kinds) : ''] ?? []
        const file = a.kind === 'file' || b.kind === 'file'
        const [one, two] = [atlas.closer(from, own.map((link) => link.from)), atlas.closer(to, own.map((link) => link.to))]
        add('link', was, `${from} ${to}`, {
          say: [{ part: one }, was === 'new' ? ' now uses ' : ' no longer uses ', { part: two }, ...by],
          parts: [one, two],
          road: { from: one, to: two },
          links: own,
          at: evidence(own, side),
          weight: WEIGHT.link - Math.min(a.deep, b.deep) * 3 - (file ? 6 : 0) - (soft ? 6 : 0) - (was === 'gone' ? 1 : 0),
        })
      }
      const said = (n) => `${many(n, was === 'new' ? 'new link' : 'link')}${was === 'new' ? '' : ' less'} between `
      for (const [over, links] of small) add('small', was, over, { say: over === '' ? [`${said(links.length)}parts that were joined before`] : [`${said(links.length)}files in `, { part: over }], parts: over === '' ? [] : [over], links, at: evidence(links, side), weight: WEIGHT.small - (was === 'gone' ? 1 : 0) })
    }

    // ---- what it answers, stores and needs
    for (const [kind, verb] of [['route', 'Answers'], ['page', 'Shows'], ['command', 'Has'], ['take', 'Takes'], ['table', 'Stores'], ['setting', 'Reads']]) {
      const [one, more] = OFFERS[kind]
      const [old, now] = [offered(before, atlas, kind), offered(after, atlas, kind)]
      const added = [...now].filter(([text]) => !old.has(text))
      const left = [...old].filter(([text]) => !now.has(text))
      const list = (some, was) => {
        const parts = [...new Set(some.flatMap(([, at]) => at.map(({ path }) => top(atlas, atlas.at(was === 'gone' ? atlas.nowAt(path) : path)))).filter(Boolean))]
        const words = was === 'new' ? `${verb} ${many(some.length, `new ${one}`, `new ${more}`)}: ` : `${many(some.length, one, more)} less: `
        add(kind, was, 'all', { say: [words, ...names(some.map(([text]) => text))], items: some.map(([text, at]) => ({ text, ...at[0], side: was === 'new' ? 'after' : 'before' })), parts, at: some.flatMap(([, at]) => at.map((where) => ({ ...where, side: was === 'new' ? 'after' : 'before' }))), weight: WEIGHT[kind] - (was === 'gone' ? 1 : 0), tone: '' })
      }
      if (added.length) list(added, 'new')
      if (left.length) list(left, 'gone')
    }

    // ---- files that grew much
    for (const [path, { before: old, after: now }] of atlas.files) {
      if (!old || !now) continue
      if (now.lines >= 800 && now.lines >= old.lines * 1.4 && now.lines - old.lines >= 250) add('size', 'changed', path, { say: [{ part: path }, ` grew from ${many(old.lines, 'line')} to ${now.lines.toLocaleString('en')}`], parts: [path], at: [{ path, line: 1, side: 'after' }] })
      if (old.lines >= 800 && now.lines <= old.lines * 0.6) add('size', 'changed', path, { tone: 'good', say: [{ part: path }, ` went from ${many(old.lines, 'line')} to ${now.lines.toLocaleString('en')}`], parts: [path], at: [{ path, line: 1, side: 'after' }] })
    }
    return out.sort((a, b) => b.weight - a.weight || b.links.length - a.links.length || (a.id < b.id ? -1 : 1))
  })
}

// top is the part to name for a file: the highest folder that tells it apart, no deeper than the second level.
function top(atlas, id) {
  if (id === null) return null
  const chain = atlas.chain(id)
  return chain[Math.min(2, chain.length - 1)] ?? id
}

const names = (all) => all.slice(0, 4).flatMap((name, i) => [...(i ? [', '] : []), { name }]).concat(all.length > 4 ? [` and ${all.length - 4} more`] : [])

// around is what a part that came or went used, and what used it.
function around(atlas, id, was) {
  const side = was === 'new' ? 'after' : 'before'
  const [uses, used] = ['from', 'to'].map((dir) => atlas.neighbours(id, dir))
  const links = [...uses, ...used].flatMap((one) => one.links)
  return { uses: uses.map((one) => one.part), used: used.map((one) => one.part), links, at: evidence(links, side) }
}

// movedAll is the folder that most files of a part came from, each to the place it had there; null when there is no such,
// or when it still holds something.
function movedAll(atlas, part) {
  if (!atlas.moved.size) return null
  const all = atlas.under(part.id)
  const from = new Map()
  for (const path of all) {
    const was = atlas.get(path).moved
    const inner = path.slice(part.path.length + 1)
    if (was?.endsWith(`/${inner}`)) from.set(was.slice(0, -inner.length - 1), (from.get(was.slice(0, -inner.length - 1)) ?? 0) + 1)
  }
  const [folder, moved] = [...from].reduce((best, one) => (one[1] > best[1] ? one : best), [null, 0])
  if (folder === null || folder === part.path || moved < all.length * 0.6) return null
  const now = atlas.at(folder)
  return now === null || atlas.get(now).was === 'gone' ? folder : null
}

// placeOf is the smallest folder that holds all that changed: where to look first.
export function placeOf(atlas) {
  let at = ''
  for (;;) {
    const some = atlas.get(at).parts.filter((id) => atlas.get(id).was)
    if (some.length !== 1 || atlas.get(some[0]).kind !== 'folder' || !atlas.get(some[0]).parts.length) return at
    at = some[0]
  }
}

// headline says a comparison in a few words: '2 new parts, 1 circle, 3 new links'.
export function headline(atlas, changes = changesOf(atlas)) {
  const count = (kind, was) => changes.filter((one) => one.kind === kind && one.was === was).length
  const some = (n, one, more) => (n ? [many(n, one, more)] : [])
  const asks = (was) => changes.filter((one) => one.kind === 'gap' && one.was === was).reduce((sum, { at }) => sum + at.length, 0)
  const words = [
    ...some(count('rule', 'new'), 'broken rule'),
    ...some(asks('new'), 'call without an answer', 'calls without an answer'),
    ...some(count('cycle', 'new'), 'new circle'),
    ...some(count('rule', 'gone'), 'rule holds again', 'rules hold again'),
    ...some(asks('gone'), 'call has its answer', 'calls have their answer'),
    ...some(count('part', 'new'), 'new part'),
    ...some(count('part', 'gone'), 'part gone', 'parts gone'),
    ...some(count('system', 'new'), 'new system'),
    ...some(count('link', 'new'), 'new link'),
    ...some(count('link', 'gone'), 'link gone', 'links gone'),
    ...some(changes.filter((one) => one.kind === 'moved').length, 'move'),
    ...some(count('cycle', 'gone'), 'circle less', 'circles less'),
  ]
  if (words.length) return words.slice(0, 4).join(', ')
  if (changes.some((one) => ['route', 'page', 'command', 'take', 'table', 'setting', 'package'].includes(one.kind))) return 'The same parts and links; other addresses, data or packages'
  return changes.length ? 'The same parts and links; only small things inside them' : atlas.root.changed || atlas.unmapped.length ? 'The architecture stays as it is' : 'Nothing changed'
}

// unmappedWords says which files changed that have no place on the map, '' when there are none. write writes a path.
export function unmappedWords({ root, unmapped }, write = baseOf) {
  const [count, names] = [unmapped.length, unmapped.slice(0, 3).map(({ path }) => write(path))]
  if (!count) return ''
  const which = count > 3 ? `, such as ${names[0]}` : `: ${names.join(', ').replace(/, ([^,]*)$/, ' and $1')}`
  return `${many(count, root.changed ? 'more file' : 'file')} changed that ${count === 1 ? 'is' : 'are'} not on the map${which}.`
}

// wordsOf writes a change as plain text.
export function wordsOf(atlas, say) {
  return say.map((one) => (typeof one === 'string' ? one : one.part !== undefined ? titleOf(atlas, one.part) : one.name ?? baseOf(one.file ?? ''))).join('')
}
