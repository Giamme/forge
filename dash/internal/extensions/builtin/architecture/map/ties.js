// ties.js: what one function, class or type uses, and what uses it, by their own names, whether the other files are
// open on the map or not: for the pane that tells of it, for a way through the code, and for an AI.

// ownOf are the places of a thing and of all it holds.
function ownOf(things, place) {
  const own = new Set([place])
  let more = true
  while (more) {
    more = false
    things.forEach((thing, i) => {
      if (!own.has(i) && own.has(thing.over)) more = !!own.add(i)
    })
  }
  return own
}

// How much a use says of what a thing does: what it calls comes before what it only names.
const RANK = { call: 0, http: 0, sent: 0, new: 0, late: 1, name: 2, mark: 3, type: 4 }

// tiesOf answers for a thing of a file, by what was read so far (read/deep.js):
//   uses     [{ path, id, name, thing, line, lines, times, how, text }]    thing is null for a file as a whole
//   used     the same, of who uses it, each with the line it does so on, and through, the type that was asked instead;
//            null until deep.users() was asked
//   tests    how many tests use it          left   how many files that use its file were not looked into
//   systems  [{ id, line, lines, times }]   tables [{ table, verbs, line, lines, times }]
//   bases    what a class or a type is made after, and made what is made after it: [{ path, id, name, thing }]
// A class uses what its methods do. What is inside of it is not told.
export function tiesOf(deep, one, id) {
  const { things, path } = one
  // A file that is all about one class stands for it.
  const own = id ? ownOf(things, one.places.get(id)) : new Set(things.keys())
  const all = { uses: new Map(), used: new Map(), systems: new Map(), tables: new Map() }
  const add = (map, name, make, { line, lines = [line], times = 1, how }) => {
    const known = map.get(name)
    if (!known) map.set(name, { ...make(), line, lines: [...lines], times, how })
    else {
      known.lines = [...new Set([...known.lines, ...lines])].sort((a, b) => a - b)
      known.line = Math.min(known.line, line)
      known.times += times
      if (RANK[how] < RANK[known.how]) known.how = how
    }
  }
  const there = (path, id, name = '') => {
    const thing = id ? (deep.all.get(path)?.things[deep.all.get(path).places.get(id)] ?? null) : null
    return () => ({ path, id: thing ? id : '', name: thing ? '' : name, thing })
  }
  for (const i of own) {
    for (const use of one.uses[i] ?? []) {
      if (use.own !== undefined) {
        if (!own.has(use.own)) add(all.uses, `${path}#${things[use.own].id}`, there(path, things[use.own].id), use)
      } else if (use.system) add(all.systems, use.system, () => ({ id: use.system }), use)
      else if (use.table) {
        add(all.tables, use.table, () => ({ table: use.table, verbs: [] }), use)
        const { verbs } = all.tables.get(use.table)
        if (!verbs.includes(use.verb)) verbs.push(use.verb)
      } else if (use.path) {
        const found = deep.leads(use)
        const [at, known] = found.wants ? [use.path, ''] : [found.path, found.id]
        const name = [use.of, use.name].filter(Boolean).join('.')
        add(all.uses, known ? `${at}#${known}` : `${at} ${name}`, there(at, known, name), use)
        if (use.text) all.uses.get(known ? `${at}#${known}` : `${at} ${name}`).text = use.text
      }
    }
  }
  things.forEach((thing, i) => {
    if (own.has(i)) return
    for (const use of one.uses[i]) if (use.own !== undefined && own.has(use.own)) add(all.used, `${path}#${thing.id}`, there(path, thing.id), use)
  })
  const everybody = deep.found.get(path)
  const found = everybody?.of?.get(id) ?? everybody
  const tests = new Set()
  for (const i of own) {
    for (const use of found?.by.get(things[i].id) ?? []) {
      if (deep.isTest(use.path)) tests.add(use.path)
      else if (use.path !== path || !own.has(one.places.get(use.id))) add(all.used, `${use.path}#${use.id}`, () => ({ ...there(use.path, use.id)(), ...(use.through && { through: use.through }) }), use)
    }
  }
  const { bases = [], kind } = (id ? things[one.places.get(id)] : one.through) ?? {}
  const typed = kind === 'class' || kind === 'type'
  const after = bases.map((name) => {
    const found = deep.classOf(one, name)
    return found && !found.wants ? there(found.one.path, found.at < 0 ? '' : found.one.things[found.at].id, name)() : { path: '', id: '', name, thing: null }
  })
  const made = typed ? (deep.made.get(`${path}#${id}`) ?? []).map((other) => there(other.path, other.id)()) : []
  const told = (map) => [...map.values()].sort((a, b) => (RANK[a.how] > 1) - (RANK[b.how] > 1) || a.line - b.line)
  return { uses: told(all.uses), used: found ? [...all.used.values()].sort((a, b) => (a.path === path ? 0 : 1) - (b.path === path ? 0 : 1) || (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line)) : null, tests: tests.size, left: found?.left ?? 0, systems: told(all.systems), tables: told(all.tables), bases: after, made }
}

// tiesBoth is that of a thing that is compared: each row says with was whether it is new or gone.
//   now, then: { deep, one, id }, one of them missing for a thing that came or went; nowAt(path, id): where a thing of
//   before is now, and what it is called there: [path, id]
export function tiesBoth(now, then, nowAt = (...where) => where) {
  if (!now || !then) {
    const { deep, one, id } = now ?? then
    return tiesOf(deep, one, id)
  }
  const [after, before] = [now, then].map(({ deep, one, id }) => tiesOf(deep, one, id))
  const both = (list, old, name) => {
    if (!list || !old) return list
    const had = new Map(old.map((one) => [name(one, true), one]))
    const has = new Set(list.map((one) => name(one, false)))
    return [...list.map((one) => (had.has(name(one, false)) ? one : { ...one, was: 'new' })), ...old.filter((one) => !has.has(name(one, true))).map((one) => ({ ...one, was: 'gone' }))]
  }
  const place = ({ path, id, name }, was) => {
    const [at, own] = was ? nowAt(path, id) : [path, id]
    return `${at}#${own || name}`
  }
  return {
    ...after,
    uses: both(after.uses, before.uses, place),
    used: both(after.used, before.used, place),
    systems: both(after.systems, before.systems, ({ id }) => id),
    tables: both(after.tables, before.tables, ({ table, verbs }) => `${table} ${verbs.toSorted()}`),
  }
}
