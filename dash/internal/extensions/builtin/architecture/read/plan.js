// plan.js: a change that nobody has made yet: parts that are to come, to go or to move, and what is to use what. Of a state
// it makes the one there would be, so that a plan is seen and judged like any other comparison: by the rules, the layers
// and the circles, before there is a line of it.
import { hash } from './keep.js'

// The file that stands in a folder of which it is not said yet what will be in it.
export const PLANNED = 'to be written'
const MOST = 200

const words = (value, most = 1000) => (typeof value === 'string' ? value.trim().slice(0, most) : '')
const pathOf = (value) => words(value).replace(/^\.\//, '').replace(/\/+$/, '')
const list = (value, make) => (Array.isArray(value) ? value.slice(0, MOST).map((one) => (one && typeof one === 'object' ? make(one) : null)).filter(Boolean) : [])
const ends = ({ from, to }) => (pathOf(from) && pathOf(to) && pathOf(from) !== pathOf(to) ? { from: pathOf(from), to: pathOf(to) } : null)

// planOf keeps what makes sense of what somebody wrote: {add: [{path, about}], remove: [path], move, link, unlink: [{from,
// to}]}; null where nothing is left.
export function planOf(raw) {
  const said = raw && typeof raw === 'object' ? raw : {}
  const plan = {
    add: list(said.add, ({ path, about }) => (pathOf(path) ? { path: pathOf(path), ...(words(about) && { about: words(about) }) } : null)),
    remove: Array.isArray(said.remove) ? said.remove.slice(0, MOST).map(pathOf).filter(Boolean) : [],
    move: list(said.move, ends),
    link: list(said.link, ends),
    unlink: list(said.unlink, ends),
  }
  return Object.values(plan).some((all) => all.length) ? plan : null
}

const isFile = (path) => /[^/]\.[\w-]+$/.test(path)
const isIn = (path, folder) => path === folder || path.startsWith(`${folder}/`)

// planned is a state with a plan carried out: {state, moved}, moved being the files that only change place. The same plan
// of the same state is the same state.
export function planned(state, plan) {
  const name = JSON.stringify(plan)
  state.plans ??= new Map()
  if (!state.plans.has(name)) state.plans.set(name, make(state, plan, name))
  return state.plans.get(name)
}

function make(state, { add, remove, move, link, unlink }, name) {
  const moved = new Map()
  // nowAt is where a path is with the plan: null where it is gone.
  const nowAt = (path) => {
    const way = move.find(({ from }) => isIn(path, from))
    const to = way ? way.to + path.slice(way.from.length) : path
    return remove.some((one) => isIn(path, one)) ? null : to
  }
  const mapped = (all, change = (value) => value) => {
    const out = new Map()
    for (const [path, value] of all) {
      const to = nowAt(path)
      if (to !== null) out.set(to, to === path ? value : change(value, to))
    }
    return out
  }
  const placed = (value, path) => ({ ...value, path })
  const files = mapped(state.files, placed)
  const facts = mapped(state.facts)
  for (const path of state.files.keys()) if (nowAt(path) !== null && nowAt(path) !== path) moved.set(path, nowAt(path))
  const paths = new Set([...state.paths].map(nowAt).filter((path) => path !== null))
  for (const { path } of add) {
    if ([...files.keys()].some((one) => isIn(one, path))) continue
    const file = isFile(path) ? path : `${path}/${PLANNED}`
    files.set(file, { path: file, blob: `plan ${file}`, size: 0, test: false })
    facts.set(file, { lines: 0, uses: [], says: [], names: [], offers: [] })
    paths.add(file)
  }
  // Both ends of a link as they are then; what somebody plans to cut is cut in all that is in the two.
  const joined = (all) =>
    all.flatMap((one) => {
      const [from, to] = [nowAt(one.from), nowAt(one.to)]
      return from === null || to === null || unlink.some((cut) => isIn(from, cut.from) && isIn(to, cut.to)) ? [] : [{ ...one, from, to }]
    })
  const lines = (all) => all.flatMap(([path, ...rest]) => (nowAt(path) === null || unlink.some((cut) => isIn(nowAt(path), cut.from) && cut.to === rest.at(-1)) ? [] : [[nowAt(path), ...rest]]))
  const outside = (all, prefix) =>
    new Map(
      [...all]
        .map(([id, one]) => [id, { ...one, at: lines(one.at).filter(([path]) => !unlink.some((cut) => cut.to === `${prefix}${id}` && isIn(path, cut.from))) }])
        .filter(([, { at }]) => at.length),
    )
  const systems = outside(state.wires.systems, 'system:')
  const packages = outside(state.outside, 'package:')
  const links = joined(state.links)
  const endOf = (path) => (files.has(path) || !files.has(`${path}/${PLANNED}`) ? path : `${path}/${PLANNED}`)
  for (const { from, to } of link) {
    const [, kind, id] = /^(system|package):(.+)$/.exec(to) ?? []
    if (!kind) links.push({ from: endOf(from), to: endOf(to), at: [[0, '']] })
    else {
      const all = kind === 'system' ? systems : packages
      const one = all.get(id) ?? (kind === 'system' ? { id, title: id, sort: 'service', at: [] } : { kind: id.split(':')[0], name: id.slice(id.indexOf(':') + 1), at: [] })
      all.set(id, { ...one, at: [...one.at, [endOf(from), 0, '']] })
    }
  }
  const { wires } = state
  const commit = hash(`${state.sign} ${name}`).padStart(40, '0')
  const next = {
    ...state,
    commit,
    sign: commit,
    now: false,
    files,
    facts,
    own: facts,
    paths,
    all: mapped(state.all, placed),
    manifests: mapped(state.manifests),
    links,
    outside: packages,
    lost: lines(state.lost),
    near: joined(state.near ?? []),
    wires: { calls: joined(wires.calls), sent: joined(wires.sent), systems, tables: new Map([...wires.tables].map(([id, one]) => [id, { ...one, at: lines(one.at), by: lines(one.by) }])) },
    ...(state.gaps && { gaps: state.gaps.flatMap((gap) => (nowAt(gap.from) === null ? [] : [{ ...gap, from: nowAt(gap.from) }])) }),
    deep: null,
    found: null,
    sum: undefined,
    nearIn: undefined,
    plans: undefined,
  }
  return { state: next, moved }
}

// placesIn are the parts of a map that a plan is about, those it is to be joined with too: the folder around it where that
// is only one.
export function placesIn(atlas, { add, remove, move, link, unlink }) {
  const paths = [...add.map(({ path }) => path), ...remove, ...move.map(({ to }) => to), ...[...link, ...unlink].flatMap(({ from, to }) => [from, to])]
  const ids = [...new Set(paths.map((path) => atlas.at(path)).filter((id) => id !== null))]
  return ids.length > 1 ? ids : ids.map((id) => atlas.get(id).over ?? '')
}

// wrongIn are the paths of a plan that a map does not know: what is to go, to move or to be cut has to be there.
export function wrongIn(atlas, { add, remove, move, link, unlink }) {
  const comes = [...add.map(({ path }) => path), ...move.map(({ to }) => to)]
  const isThere = (path) => atlas.at(path) !== null || /^(system|package):/.test(path)
  const isKnown = (path) => isThere(path) || comes.some((one) => isIn(path, one) || isIn(one, path))
  return [...new Set([...remove, ...move.map(({ from }) => from), ...unlink.flatMap(({ from, to }) => [from, to])].filter((path) => !isThere(path)).concat(link.flatMap(({ from, to }) => [from, to]).filter((path) => !isKnown(path))))]
}
