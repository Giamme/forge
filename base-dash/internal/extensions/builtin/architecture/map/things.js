// things.js: what is in a file, as parts of the map: its functions, its classes with their methods, its types. A file
// is entered when somebody looks into it; then what joins its things with each other and with the rest of the project
// is known as well. They are parts and links as those between files are (atlas.js), so all that draws, lights or lists
// parts takes them; only they are kept apart, for the project's own sums and findings are about its files.
import { languageOf } from '../read/languages.js'

// How a use is told on the map: one that runs, one that waits, an address, a message, and what only names something.
const KIND = { call: '', new: '', late: 'late', http: 'call', sent: 'sent', mark: 'type', type: 'type' }
const isTypeName = (name) => /^[A-Z]/.test(name) && !/^[A-Z][A-Z\d_]+$/.test(name)
const kindOf = (use, thing, name = '') => KIND[use.how] ?? (thing ? (thing.kind === 'type' || thing.kind === 'types' ? 'type' : thing.kind === 'value' || thing.kind === 'values' ? 'const' : '') : isTypeName(name) ? 'type' : /^[A-Z]/.test(name) ? 'const' : '')

// fileOf is the file a thing is in, by its name: 'src/store.ts#Store.save'. A folder may be called C#.
export const fileOf = (id) => /^.*?\.\w+(?=#)/.exec(id)?.[0] ?? (/#[^/]*$/.test(id) ? id.slice(0, id.lastIndexOf('#')) : id)

const rowsOf = (one) => (one.rows ??= one.raw.split('\n'))
// linesOf are the numbers of the lines a thing is written on, with what stands over it.
export const linesOf = (thing) => {
  if (thing.only) return thing.only
  const out = []
  for (const [from, to] of [...(thing.away ? [] : [[thing.top, thing.end]]), ...thing.more]) for (let n = from; n <= to; n++) out.push(n)
  return out.sort((a, b) => a - b)
}
// diffOf says how one list of lines became another: [[was, is]], the places in the two, null where a line is not in one
// of them. What went stands before what came in its place.
const MOST = 3e6 // of longer ones only what is the same at both ends is told apart
export function diffOf(a, b) {
  let [from, last, end] = [0, a.length, b.length]
  while (from < last && from < end && a[from] === b[from]) from++
  while (last > from && end > from && a[last - 1] === b[end - 1]) [last, end] = [last - 1, end - 1]
  const [n, m] = [last - from, end - from]
  const out = Array.from({ length: from }, (_, i) => [i, i])
  if (n * m > MOST) for (const [long, side] of [[n, 0], [m, 1]]) for (let i = 0; i < long; i++) out.push(side ? [null, from + i] : [from + i, null])
  else {
    // The longest run of lines they share, from the end to the start.
    const all = new Uint16Array((n + 1) * (m + 1))
    const at = (i, j) => all[i * (m + 1) + j]
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) all[i * (m + 1) + j] = a[from + i] === b[from + j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    for (let i = 0, j = 0; i < n || j < m; ) {
      if (i < n && j < m && a[from + i] === b[from + j]) out.push([from + i++, from + j++])
      else if (i < n && (j === m || at(i + 1, j) >= at(i, j + 1))) out.push([from + i++, null])
      else out.push([null, from + j++])
    }
  }
  for (let i = 0; last + i < a.length; i++) out.push([last + i, end + i])
  return out
}

// joinsOf lists what joins the things of a file with each other and with the rest of the project, by what was read so
// far: [{ from: [path, id], to: [path, id], base, use }], id being '' for a file as a whole and base the file at the
// other end as the scan names it. users is what deep.users() found; without it the names that are taken say it.
export function joinsOf(deep, one, users = null) {
  const { path, things } = one
  const out = []
  for (const [i, uses] of one.uses.entries()) {
    const from = [path, things[i].id]
    for (const use of uses) {
      const { line, lines, times, text, answered } = use
      const said = (kind, names) => ({ line, lines, times, kind, ...(names && { names }), ...(text && { text, answered }) })
      if (use.own !== undefined) out.push({ from, to: [path, things[use.own].id], use: said(kindOf(use, things[use.own]), [things[use.own].name]) })
      else if (use.system) out.push({ from, to: [`system:${use.system}`, ''], base: `system:${use.system}`, use: said('') })
      else if (use.path) {
        const found = deep.leads(use)
        const base = use.any && found.sure ? found.path : use.path
        const there = found.path === base && found.id ? deep.all.get(base) : null
        out.push({ from, to: [base, there ? found.id : ''], base, use: said(kindOf(use, there?.things[there.places.get(found.id)], use.field ? '' : use.name), use.name ? [use.name] : undefined) })
      }
    }
  }
  if (users) {
    for (const [id, all] of users.by) {
      const thing = things[one.places.get(id)]
      for (const { path: from, id: by, line, lines, times, how } of all) out.push({ from: [from, by], to: [path, id], base: from, into: true, use: { line, lines, times, kind: kindOf({ how }, thing), names: thing && [thing.name] } })
    }
    return out
  }
  for (const { from, at } of deep.linksTo(path)) {
    for (const [line, kind, names] of at) {
      for (const name of names ?? ['']) {
        const place = name ? deep.typeOf(one, name) : null
        out.push({ from: [from, ''], to: [path, place === null || place < 0 ? '' : things[place].id], base: from, into: true, use: { line, lines: [line], times: 1, kind, ...(name && { names: [name] }) } })
      }
    }
  }
  return out
}

// enter puts what is in some files on the map, in place of those that were entered before.
//   insides: Map(path as the map has it -> { before, after }), each { one, joins }, or missing where the file was not
export function enter(atlas, insides) {
  for (const path of atlas.entered ?? []) if (atlas.parts.has(path)) atlas.parts.get(path).parts = []
  atlas.things.clear()
  for (const ends of [atlas.from, atlas.to]) for (const id of atlas.entered ?? []) for (const key of [...ends.keys()]) if (key.startsWith(`${id}#`)) ends.delete(key)
  // What was worked out of their folders holds; what is said of them does not.
  for (const all of [atlas.kept, atlas.kept.get('chains') ?? new Map()]) for (const key of [...all.keys()]) if (key.includes('#') || key === 'layered' || key === 'crowded' || key.startsWith('inside ') || key.startsWith('within ')) all.delete(key)
  atlas.entered = [...insides.keys()].filter((path) => atlas.parts.get(path)?.kind === 'file')
  for (const path of atlas.entered) fill(atlas, atlas.parts.get(path), insides.get(path))
  join(atlas, insides)
}

// pairsOf sets what is in a file beside what was in it: [{ id, thing, one, over, deep, was, more, less, diff, old }], those
// that hold others before what they hold, and else in the order they stand in.
//   before, after: { one }, one of them missing for a file that came or went; compared: there are two states
//   old: { thing, one } as it was; diff: [[was, is]], the numbers of its lines, null where a line is not in one of them
export function pairsOf({ before, after }, compared) {
  const named = new Map()
  const order = []
  const { thingsOf, idOf, overOf } = namesOf(before?.one, after?.one)
  after?.one.things.forEach((thing, i) => {
    named.set(thing.id, { after: thing, over: thing.over < 0 ? '' : after.one.things[thing.over].id })
    order.push([thing.id, i])
  })
  // One that is gone stands where it stood, after the last before it that is still there.
  let last = -1
  for (const thing of thingsOf()) {
    const id = idOf(thing)
    if (named.has(id)) {
      named.get(id).before = thing
      last = order.find(([own]) => own === id)[1]
    } else if (thing.id) {
      named.set(id, { before: thing, over: overOf(thing) })
      order.push([id, last + 0.5])
    }
  }
  order.sort((a, b) => a[1] - b[1])
  const deep = (id, turn = 0) => {
    const { over } = named.get(id)
    return !over || turn > 6 ? 0 : 1 + deep(over, turn + 1)
  }
  const out = []
  for (const [id, , far] of order.map((one, i) => [...one, deep(one[0]), i]).sort((a, b) => a[2] - b[2] || a[3] - b[3])) {
    const { after: now, before: then, over } = named.get(id)
    const [side, thing] = now ? [after, now] : [before, then]
    const one = { id, thing, one: side.one, over, deep: far, was: '', more: 0, less: 0, ...(now && then && { old: { thing: then, one: before.one } }) }
    if (compared && now && then) {
      const numbers = [linesOf(then), linesOf(now)]
      const [a, b] = [before.one, after.one].map((one, side) => numbers[side].map((n) => rowsOf(one)[n - 1] ?? ''))
      if (a.length !== b.length || a.some((line, i) => line !== b[i])) {
        const diff = diffOf(a, b).map(([was, is]) => [was === null ? null : numbers[0][was], is === null ? null : numbers[1][is]])
        Object.assign(one, { was: 'changed', more: diff.filter(([was]) => was === null).length, less: diff.filter(([, is]) => is === null).length, diff })
      }
    } else if (compared) Object.assign(one, { was: now ? 'new' : 'gone', [now ? 'more' : 'less']: linesOf(thing).length })
    out.push(one)
  }
  return out
}

// nowIn answers what a thing of a file, by its name before, is called in it now.
export const nowIn = ({ before, after }) => {
  const { idOf } = namesOf(before?.one, after?.one)
  return (id) => idOf({ id })
}

// namesOf says what the things of a file that was are called in the file that is. Where a file is all about one class the
// things of that go by their own names, and no longer so once something else stands beside it: then they are known by
// their whole names, and the class itself is among them.
function namesOf(then, now) {
  const things = then?.things ?? []
  const overOf = ({ over }) => (over < 0 ? '' : things[over].id)
  const depth = (one) => one.through?.name.split('.').length ?? 0
  if (!then || !now || depth(then) === depth(now)) return { thingsOf: () => things, idOf: ({ id }) => id, overOf }
  const own = then.through ? `${then.through.name}.` : ''
  const theirs = now.through ? `${now.through.name}.` : ''
  const whole = (id) => `${own}${id}`.replace(/\.$/, '')
  const short = (name) => (name.startsWith(theirs) ? name.slice(theirs.length) : name)
  // What the file as a whole stands for now is no thing of it.
  const isAll = (name) => theirs.startsWith(`${name}.`)
  const known = new Set([...things, ...now.things].map(({ id }) => id))
  return {
    thingsOf: () => [...(then.through ? [{ ...then.through, id: '', over: -1 }] : []), ...things].filter(({ id }) => !isAll(whole(id))),
    idOf: ({ id }) => short(whole(id)),
    overOf: (thing) => {
      const name = whole(overOf(thing))
      return isAll(name) || !known.has(short(name)) ? '' : short(name)
    },
  }
}

function fill(atlas, file, sides) {
  const path = file.id
  file.count = { new: 0, gone: 0, changed: 0 }
  for (const { id, thing, one, over: holder, was, more, less, diff, old } of pairsOf(sides, !!atlas.before)) {
    const over = holder ? `${path}#${holder}` : path
    const lines = linesOf(thing).length
    const part = { id: `${path}#${id}`, kind: 'thing', sort: thing.kind, over, path, name: thing.name, deep: atlas.get(over).deep + 1, parts: [], files: 0, lines, languages: { [languageOf(path)]: lines }, was, changed: was ? 1 : 0, more, less, thing, one, ...(old && { old }), ...(diff && { diff }) }
    if (was) file.count[was]++
    atlas.things.set(part.id, part)
    atlas.get(over).parts.push(part.id)
  }
  for (const part of [file, ...atlas.things.values()]) if (part.path === path && part.parts.length) part.most = mostOf(atlas, part)
}

// mostOf says what a file or a class holds most of, and how many: ['function', 12]. Methods count as functions there;
// what has no name of its own does not count.
const ALONE = new Set(['start', 'markup', 'text'])
function mostOf(atlas, part) {
  const all = {}
  const count = (id) => {
    const { thing, parts } = atlas.get(id)
    const kind = thing.kind === 'method' && part.kind === 'file' ? 'function' : thing.kind
    if (!ALONE.has(kind) && !(kind === 'class' && parts.length)) all[kind] = (all[kind] ?? 0) + (thing.names?.length ?? 1)
    parts.forEach(count)
  }
  part.parts.forEach(count)
  return Object.entries(all).sort((a, b) => b[1] - a[1])[0] ?? null
}

// endsOf counts what a thing uses, and what uses it, by their names: { uses, used }. A class uses what its methods do.
export function endsOf(atlas, id) {
  const own = [id, ...atlas.within(id)]
  const count = (way) => {
    const names = new Set(own.flatMap((one) => [...(atlas.things.get(one)?.ends?.[way] ?? [])]).filter((one) => !own.includes(one)))
    // A file that only says it takes something is no other end once it is known where in it that is used.
    const files = new Set([...names].filter((name) => !name.endsWith('#')).map(fileOf))
    return [...names].filter((name) => !name.endsWith('#') || !files.has(fileOf(name))).length
  }
  return { uses: count('uses'), used: count('used') }
}

// join makes the links of the things, and keeps them with those of the files.
function join(atlas, insides) {
  const all = new Map()
  // Of a thing that is compared, those it has now.
  const noted = (id, way, name, side) => {
    const part = atlas.things.get(id)
    if (part && (side === 'after') !== (part.was === 'gone')) ((part.ends ??= { uses: new Set(), used: new Set() })[way]).add(name)
  }
  const names = new Map([...insides].map(([path, sides]) => [path, nowIn(sides)]))
  for (const [path, sides] of insides) {
    if (!atlas.parts.has(path)) continue
    for (const side of ['before', 'after']) {
      if (!sides[side]) continue
      const here = (some) => (side === 'before' ? atlas.nowAt(some) : some)
      const partOf = ([some, own]) => {
        const at = atlas.at(here(some))
        const id = side === 'before' ? (names.get(at)?.(own) ?? own) : own
        const thing = id && at !== null ? `${at}#${id}` : ''
        return atlas.things.has(thing) ? thing : at
      }
      for (const { from, to, base, into, use } of sides[side].joins) {
        const [a, b] = [partOf(from), partOf(to)]
        if (!into) noted(a, 'uses', to[1] && atlas.things.has(b) ? b : `${to[0]}#${to[1] || (use.names?.[0] ?? '')}`, side)
        noted(b, 'used', atlas.things.has(a) ? a : from.join('#'), side)
        // What another entered file uses it tells itself.
        if (into && insides.get(here(from[0]))?.[side]) continue
        if (a === null || b === null || a === b || atlas.holds(a, b) || atlas.holds(b, a)) continue
        const name = `${a}\n${b}`
        const link = all.get(name) ?? all.set(name, { from: a, to: b, before: [], after: [], base: base === undefined ? null : baseOf(atlas, into ? [base, from] : [base, to], here, path, into) }).get(name)
        link[side].push({ ...use, from: from[0], to: to[0] })
      }
    }
  }
  atlas.inner = new Map()
  for (const link of all.values()) {
    atlas.told(link)
    if (link.base) atlas.inner.get(link.base)?.push(link) ?? atlas.inner.set(link.base, [link])
    for (const [ends, id] of [[atlas.from, link.from], [atlas.to, link.to]]) if (atlas.things.has(id)) ends.get(id)?.push(link) ?? ends.set(id, [link])
  }
}
// baseOf is the link between the two files that one of their things is a part of.
function baseOf(atlas, [base], here, path, into) {
  const other = atlas.at(here(base))
  return (into ? atlas.to.get(path)?.find((link) => link.from === other) : atlas.from.get(path)?.find((link) => link.to === other)) ?? null
}
