// specs.js: what is specified, held against the code (read/specs.js). A requirement is joined with code where the project's
// own index says so, where somebody wrote it on the map, or where a scenario's name stands in a file, as it does in a test
// that proves it. Then the map can say what a part is to do, what no code or no test answers to, whether a change proposal
// was built as it was meant, and which requirements a comparison touches.
import { fileOf } from './things.js'

// joinedOf joins the requirements of a state with its files:
//   {all: Map(id -> requirement), of: Map(id -> [{path, ref, how, line}]), at: Map(path -> Set of ids), codes}
// how is 'listed' in the project's index, 'said' on the map, or 'named' by a scenario; found: [{path, line, code}] is where the
// names of scenarios stand.
export function joinedOf(specs, state, { said = {}, found = [] } = {}) {
  const all = new Map([...specs.caps.flatMap(({ requirements }) => requirements), ...specs.changes.flatMap(({ deltas }) => deltas.filter(({ delta }) => delta === 'added'))].map((one) => [one.id, one]))
  const of = new Map()
  const at = new Map()
  const others = new Map() // what the index names that is no file, such as a table
  const byName = new Map([...all.keys()].map((id) => [id.toLowerCase(), id]))
  const put = (name, ref, how, line = 0) => {
    const id = byName.get(name.toLowerCase())
    if (!id) return
    const path = fileOf(ref).replace(/^\.\//, '')
    const file = state.files.has(path) ? path : [...folderFiles(state, path)][0] ? path : null
    if (!file) {
      if (how === 'listed' && !ref.includes('/')) others.get(id)?.add(ref) ?? others.set(id, new Set([ref]))
      return
    }
    const list = of.get(id) ?? of.set(id, []).get(id)
    if (list.some((one) => one.ref === ref && one.line === line)) return
    list.push({ path, ref: ref.replace(/^\.\//, ''), how, line })
    at.get(path)?.add(id) ?? at.set(path, new Set([id]))
  }
  for (const [name, , refs] of specs.lists) for (const ref of refs) put(name, ref, 'listed')
  for (const [name, refs] of Object.entries(said)) for (const ref of refs) put(name, ref, 'said')
  const codes = new Map([...all.values()].flatMap(({ id, scenarios }) => scenarios.filter(({ code }) => code).map(({ code }) => [code, id])))
  const proved = new Map() // a scenario's name to where it stands
  for (const { path, line, code } of found) {
    if (!codes.has(code) || !state.files.has(path)) continue
    put(codes.get(code), path, 'named', line)
    proved.get(code)?.push({ path, line }) ?? proved.set(code, [{ path, line }])
  }
  return { all, of, at, others, proved, state }
}
function* folderFiles(state, folder) {
  for (const path of state.files.keys()) if (path.startsWith(`${folder}/`)) yield path
}

// standing says how far a requirement is answered: {code, tests} of its joins, and how many of its scenarios a test names.
export function standing({ of, proved, state }, { id, scenarios }) {
  const all = of.get(id) ?? []
  const isTest = ({ path }) => !!state.files.get(path)?.test
  return { code: all.filter((one) => !isTest(one)), tests: all.filter(isTest), proved: scenarios.filter(({ code }) => proved.get(code)?.some(isTest)).length }
}

// requirementsAt are those a part answers to, by the files in it.
export function requirementsAt(atlas, joined, id) {
  const paths = id === '' ? [...joined.at.keys()] : [...joined.at.keys()].filter((path) => atlas.at(path) !== null && (atlas.at(path) === id || atlas.holds(id, atlas.at(path))))
  return [...new Set(paths.flatMap((path) => [...joined.at.get(path)]))].map((one) => joined.all.get(one))
}

const bodyOf = ({ text, scenarios }) => JSON.stringify([text, scenarios.map(({ name, text: words }) => [name, words])])

// between says what a comparison does to what is specified: {added, changed, gone, silent}. silent are the requirements
// whose code changed though not a word of them did: is what they say still so?
export function between(atlas, before, after) {
  const [was, now] = [before?.all ?? new Map(), after?.all ?? new Map()]
  const touched = new Set([...atlas.files.keys()].filter((path) => atlas.get(path)?.was && !atlas.after?.files.get(path)?.test))
  const out = { added: [], changed: [], gone: [], silent: [] }
  for (const [id, one] of now) {
    const old = was.get(id)
    if (!old) out.added.push(one)
    else if (bodyOf(old) !== bodyOf(one)) out.changed.push(one)
    else {
      const files = [...new Set((after.of.get(id) ?? []).map(({ path }) => path))].filter((path) => touched.has(path))
      if (files.length) out.silent.push({ one, files })
    }
  }
  for (const [id, one] of was) if (!now.has(id)) out.gone.push(one)
  out.silent.sort((a, b) => b.files.length - a.files.length)
  return out
}

// meantBy is what a change proposal names of the code: the files its papers name, and those of the requirements it changes.
export function meantBy(change, joined) {
  const { state } = joined
  // A paper may leave out where a path begins: 'lib/orders.ts' of 'src/lib/orders.ts', if only one file ends so.
  const whole = (path) => {
    if (state.files.has(path) || state.paths.has(path) || !folderFiles(state, path).next().done) return path
    const ends = [...state.files.keys()].filter((one) => one.endsWith(`/${path}`))
    return ends.length === 1 ? ends[0] : null
  }
  const named = [...new Set(change.names.map(whole).filter(Boolean))]
  const wanted = change.names.filter((path) => !whole(path) && /\.\w+$/.test(path))
  const linked = change.deltas.filter(({ delta }) => delta !== 'added').flatMap(({ id }) => (joined.of.get(id) ?? []).map(({ path }) => path))
  return { named, wanted, linked: [...new Set(linked)] }
}

// builtOf holds a change proposal against a comparison: {both, missing, extra}: what it names and was changed, what it names
// and was not, and what was changed though it says nothing of it. Tests are left out of the last: they are always meant.
export function builtOf(atlas, change, joined) {
  const { named, wanted, linked } = meantBy(change, joined)
  const changed = [...atlas.files.keys()].filter((path) => atlas.get(path)?.was)
  const holds = (name, path) => path === name || path.startsWith(`${name}/`)
  const names = [...new Set([...named, ...wanted])]
  const both = names.filter((name) => changed.some((path) => holds(name, path)))
  return {
    both,
    missing: names.filter((name) => !both.includes(name)),
    extra: changed.filter((path) => !atlas.after?.files.get(path)?.test && !names.some((name) => holds(name, path)) && !linked.includes(path)),
    tasks: { done: change.tasks.filter(({ done }) => done).length, all: change.tasks.length },
  }
}

// proposalsIn are the change proposals a comparison has to do with, each held against it: those it writes or puts away,
// and those that name what it changes. before and after are {specs, joined} of its two versions, or null.
export function proposalsIn(atlas, before, after) {
  const { joined } = after ?? before
  const written = atlas.unmapped.map(({ path }) => path)
  const all = new Map([before, after].flatMap((one) => one?.specs.changes ?? []).map((one) => [one.id, one]))
  return [...all.values()].map((change) => ({ change, written: written.some((path) => path.startsWith(`${change.path}/`)), ...builtOf(atlas, change, joined) })).filter((one) => one.written || one.both.length)
}

// specsBetween is all of it for a comparison, null where neither version specifies anything.
export const specsBetween = (atlas, before, after) => (before || after ? { ...between(atlas, before?.joined, after?.joined), proposals: proposalsIn(atlas, before, after) } : null)
