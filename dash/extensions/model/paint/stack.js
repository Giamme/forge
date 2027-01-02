// stack.js: the layers of a material, or of the paint on one object, as a list that somebody works on: rowsOf shows it, and
// put, change, move, group, ungroup, hide, rename, duplicate and drop give another list. None of them changes what it got.
//
// A path says where a layer is: a list of numbers from 0 for the lowest, [2, 0] being the first in the group that is the third.
// Whoever writes one may also say "3.1", which is the same counted from 1, the number 3, or the name of a layer. Paths that
// go in count as the list is before the change. All that change something answer { layers, paths }, paths being where those
// that it was about are now. What cannot be is an Error in a plain sentence.
import { MOST, PAINTS, inBounds, relinked } from './fields.js'

const isGroup = (layer) => layer?.kind === 'group'
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
export const saidOf = (path) => path.map((i) => i + 1).join('.')

// titleOf is what a layer is called: by its own name, or by what it is.
export const titleOf = (layer) => layer.name ?? layer.text?.split('\n')[0] ?? PAINTS[layer.kind]?.label ?? layer.kind

// rowsOf lists the layers with those in groups: [{ path, said, depth, layer, group, hidden }], the uppermost first and what
// is in a group after it. hidden says that it does not show, by itself or by a group that it is in. With up they come from
// the lowest up, a group before what is in it: as covers in brush.js has them.
export function rowsOf(layers, { up = false } = {}) {
  const out = []
  const go = (list, path, hidden) => {
    const order = up ? list.keys() : [...list.keys()].reverse()
    for (const i of order) {
      const layer = list[i]
      const row = { path: [...path, i], said: saidOf([...path, i]), depth: path.length, layer, group: isGroup(layer), hidden: hidden || Boolean(layer.hidden) }
      out.push(row)
      if (row.group) go(layer.layers, row.path, row.hidden)
    }
  }
  go(layers, [], false)
  return out
}

// belowOf lists the layers that lie further down than one, the nearest first: what a mask by layer can go by. A group that it
// is in does not count, as that is not laid yet.
export function belowOf(layers, path) {
  const before = (one) => {
    for (let i = 0; i < Math.min(one.length, path.length); i++) if (one[i] !== path[i]) return one[i] < path[i]
    return false
  }
  return rowsOf(layers).filter((row) => before(row.path))
}

// PRESSED are the kinds that are pressed on a body in one place.
export const PRESSED = new Set(['text', 'decal', 'label'])

// alongWith has words, a picture or a label lie right on the coat of a material that chips off, so that they go off along with it:
// that is the uppermost layer with a name that lies where nothing has worn off. One that says on, or null for it, stays as it is.
export function alongWith(layer, layers) {
  if (!PRESSED.has(layer?.kind) || layer.on !== undefined) return layer
  const coat = rowsOf(layers ?? [], { up: true }).map((row) => row.layer).findLast((one) => one.name && !one.hidden && [one.mask ?? []].flat().some((mask) => mask.by === 'wear' && mask.invert))
  return coat ? { ...layer, on: coat.name } : layer
}

// pathOf finds the layer that somebody means: its path.
export function pathOf(layers, said) {
  if (Array.isArray(said)) {
    if (at(layers, said)) return said
    throw new Error(`there is no layer ${saidOf(said)}${there(layers)}`)
  }
  const text = String(said).trim()
  if (/^\d+(\.\d+)*$/.test(text)) {
    const path = text.split('.').map((n) => Number(n) - 1)
    if (path.every((n) => n >= 0) && at(layers, path)) return path
    throw new Error(`there is no layer ${text}${there(layers)}`)
  }
  const rows = rowsOf(layers, { up: true })
  const same = (one, other) => one.toLowerCase() === other.toLowerCase()
  const named = rows.filter(({ layer }) => layer.name && same(layer.name, text))
  const found = named.length ? named : rows.filter(({ layer }) => !layer.name && (same(layer.kind, text) || same(titleOf(layer), text)))
  if (found.length === 1) return found[0].path
  if (found.length) throw new Error(`${count(found.length, 'layer')} are called ${text}, ${found.map((one) => one.said).join(', ')}: say the number, or give them names`)
  throw new Error(`there is no layer ${text}${there(layers)}`)
}

const there = (layers) => {
  const rows = rowsOf(layers, { up: true })
  return rows.length ? `: there ${rows.length === 1 ? 'is' : 'are'} ${rows.slice(0, 30).map(({ said, layer }) => `${said} ${titleOf(layer)}`).join(', ')}${rows.length > 30 ? ` and ${rows.length - 30} more` : ''}, 1 being the lowest` : ': there are none yet'
}

// at is the layer at a path, or undefined.
export const at = (layers, path) => path.reduce((of, i, n) => (n ? of?.layers?.[i] : of?.[i]), layers)

// listAt is the list that a path lies in, and within has work make another of the one that a path leads to.
const listAt = (layers, path) => (path.length ? (at(layers, path)?.layers ?? []) : layers)
function within(layers, path, work) {
  if (!path.length) return work(layers)
  const [i, ...rest] = path
  return layers.with(i, { ...layers[i], layers: within(layers[i].layers, rest, work) })
}

const done = (layers, paths) => {
  inBounds(layers)
  const full = (list) => {
    if (list.length > MOST.layers) throw new Error(`${MOST.layers} layers side by side at most: put some in a group`)
    for (const one of list) if (isGroup(one)) full(one.layers)
  }
  full(layers)
  return { layers, paths }
}

// put adds some layers, one over the other: on top of all, or of a group (into), or so that the first of them gets a place
// there, from 0 (at).
export function put(layers, some, { into = null, at: place } = {}) {
  const own = [some].flat()
  const path = into === null ? [] : groupAt(layers, into)
  const list = listAt(layers, path)
  const to = place ?? list.length
  if (!Number.isInteger(to) || to < 0 || to > list.length) throw new Error(`the place is a number from 1 to ${list.length + 1}, and not ${to + 1}`)
  return done(within(layers, path, (now) => now.toSpliced(to, 0, ...own)), own.map((_, i) => [...path, to + i]))
}

function groupAt(layers, said) {
  const path = pathOf(layers, said)
  if (!isGroup(at(layers, path))) throw new Error(`${titleOf(at(layers, path))} is no group: layers go into a group, or beside others`)
  return path
}

// change says some fields of a layer anew: null has one be what it is when left out.
export function change(layers, said, set) {
  const path = pathOf(layers, said)
  const { kind: was } = at(layers, path)
  const next = (layer) => {
    const { kind = was, ...rest } = { ...layer, ...set }
    return { kind, ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== null && value !== undefined)) }
  }
  return done(replaced(layers, path, next), [path])
}
const replaced = (layers, path, work) => within(layers, path.slice(0, -1), (list) => list.with(path.at(-1), work(list[path.at(-1)])))

export const hide = (layers, said, hidden = true) => each(layers, said, (all, path) => change(all, path, { hidden: hidden || null }).layers)
export const rename = (layers, said, name) => change(layers, said, { name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || null })

function each(layers, said, work) {
  const paths = pathsOf(layers, said)
  return { layers: paths.reduce(work, layers), paths }
}

// pathsOf are the paths of one layer or of a list of them (numbers alone are one path), without those that lie in another of them, in the order of the list.
export function pathsOf(layers, said) {
  const isPath = Array.isArray(said) && said.length > 0 && said.every(Number.isInteger)
  const all = (Array.isArray(said) && !isPath ? said : [said]).map((one) => pathOf(layers, one))
  const starts = (path, other) => other.length <= path.length && other.every((n, i) => path[i] === n)
  const own = all.filter((path, i) => !all.some((other, j) => i !== j && starts(path, other) && (other.length < path.length || j < i)))
  return own.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]
    return a.length - b.length
  })
}

// drop takes layers away.
export function drop(layers, said) {
  const paths = pathsOf(layers, said)
  return { ...done(paths.toReversed().reduce((all, path) => within(all, path.slice(0, -1), (list) => list.toSpliced(path.at(-1), 1)), layers), []), gone: paths.map((path) => at(layers, path)) }
}

// move takes layers to a place, which counts before they go: to is the path of the layer in whose place the lowest of them
// comes, or one past the last in a list; [...group, n] is in that group.
export function move(layers, said, to) {
  const paths = pathsOf(layers, said)
  const goal = Array.isArray(to) ? to : String(to).split('.').map((n) => Number(n) - 1)
  const list = goal.slice(0, -1)
  if (!goal.length || goal.some((n) => !Number.isInteger(n) || n < 0) || (list.length && !isGroup(at(layers, list))) || goal.at(-1) > listAt(layers, list).length) throw new Error(`there is no place ${goal.every(Number.isInteger) ? saidOf(goal) : to} to go to${there(layers)}`)
  for (const path of paths) if (path.length <= list.length && path.every((n, i) => list[i] === n)) throw new Error(`${titleOf(at(layers, path))} cannot go into itself`)
  const own = paths.map((path) => at(layers, path))
  // A mark stands where they go, so that the place is right whatever goes before it.
  const mark = { kind: 'fill' }
  let out = within(layers, list, (now) => now.toSpliced(goal.at(-1), 0, mark))
  for (const path of paths.toReversed()) {
    const now = path.slice()
    if (path.length >= goal.length && list.every((n, i) => path[i] === n) && path[list.length] >= goal.at(-1)) now[list.length] += 1
    out = within(out, now.slice(0, -1), (all) => all.toSpliced(now.at(-1), 1))
  }
  const place = rowsOf(out, { up: true }).find(({ layer }) => layer === mark).path
  out = within(out, place.slice(0, -1), (all) => all.toSpliced(place.at(-1), 1, ...own))
  return done(out, own.map((_, i) => place.with(-1, place.at(-1) + i)))
}

// group puts layers into a new group, which comes where the uppermost of them was. fields are the group's own.
export function group(layers, said, fields = {}) {
  const paths = pathsOf(layers, said)
  if (!paths.length) throw new Error('say which layers go into the group')
  const top = paths.at(-1)
  const { layers: marked } = put(layers, { kind: 'group', ...fields, layers: [] }, { into: top.length > 1 ? top.slice(0, -1) : null, at: top.at(-1) + 1 })
  const { layers: next, paths: now } = move(marked, paths, [...top.with(-1, top.at(-1) + 1), 0])
  return { layers: next, paths: [now[0].slice(0, -1)] }
}

// ungroup puts the layers of a group in its place. Its opacity and its mask go on each of them, so that nothing looks
// another way; what they cannot say for it, a way to mix or channels of its own, has it stay a group.
export function ungroup(layers, said) {
  const path = groupAt(layers, said)
  const { layers: own, opacity = 1, mask, select, blend = 'normal', only, hidden } = at(layers, path)
  if (blend !== 'normal' || only) throw new Error(`the group mixes as one (${[blend === 'normal' ? '' : `blend ${blend}`, only ? 'only' : ''].filter(Boolean).join(', ')}), which its layers cannot do by themselves: take that off it first`)
  const more = [...[mask ?? []].flat(), ...(select ? [{ by: 'select', select }] : [])]
  const loose = own.map((layer) => {
    const masks = [layer.mask ?? []].flat()
    const all = !more.length ? masks : !masks.length ? more : [masks.length > 1 ? { by: 'group', masks } : masks[0], { ...(more.length > 1 ? { by: 'group', masks: more } : more[0]), how: 'times' }]
    return { ...layer, ...(hidden ? { hidden } : {}), ...(opacity === 1 ? {} : { opacity: Number(((layer.opacity ?? 1) * opacity).toFixed(4)) }), ...(all.length ? { mask: all } : {}) }
  })
  return done(within(layers, path.slice(0, -1), (list) => list.toSpliced(path.at(-1), 1, ...loose)), loose.map((_, i) => path.with(-1, path.at(-1) + i)))
}

// duplicate puts a copy of each layer right above it.
export function duplicate(layers, said) {
  const names = new Set(rowsOf(layers).map(({ layer }) => layer.name).filter(Boolean))
  let out = layers
  const paths = []
  for (const path of pathsOf(layers, said).toReversed()) {
    const called = {}
    const [copy] = relinked([again(at(layers, path), names, called)], called)
    out = within(out, path.slice(0, -1), (list) => list.toSpliced(path.at(-1) + 1, 0, copy))
    paths.unshift(copy)
  }
  return done(out, paths.map((copy) => rowsOf(out, { up: true }).find(({ layer }) => layer === copy).path))
}

// again is a layer once more, whose names no other has. called hears what those that lie in it are called now, which masks of
// the copy go by.
function again(layer, names, called, within = false) {
  const out = { ...layer }
  if (layer.name) out.name = freeName(names, layer.name)
  if (layer.name && within) called[layer.name] = out.name
  if (isGroup(layer)) out.layers = layer.layers.map((one) => again(one, names, called, true))
  return out
}

// freeName is a name that no layer has yet, and that is taken from then on.
export function freeName(names, wanted) {
  const [, stem] = /^(.*?)(?: \d+)?$/.exec(wanted)
  let name = wanted
  for (let i = 2; names.has(name); i++) name = `${stem} ${i}`
  names.add(name)
  return name
}

// named gives a layer a name where it has none, by what it is: { layers, name }.
export function named(layers, said) {
  const path = pathOf(layers, said)
  const layer = at(layers, path)
  const names = new Set(rowsOf(layers).map((row) => row.layer.name).filter(Boolean))
  const twice = layer.name && rowsOf(layers).filter((row) => row.layer.name === layer.name).length > 1
  if (layer.name && !twice) return { layers, name: layer.name }
  const name = freeName(names, titleOf(layer).slice(0, 56))
  return { layers: change(layers, path, { name }).layers, name }
}

// masked is a material's layers with the masks that somebody painted on them for one body (paint.masks): { layers, lost },
// lost being the names of those layers that are not there any more. Strokes on one without a mask begin with all of it when the first rubs out.
export function masked(layers, masks) {
  const lost = []
  const out = masks.reduce((all, { layer: name, strokes, full = Boolean(strokes[0]?.erase), how, live }) => {
    const row = rowsOf(all).find((one) => one.layer.name === name)
    if (!row) return lost.push(name), all
    const before = [row.layer.mask ?? []].flat()
    return replaced(all, row.path, (layer) => ({ ...layer, mask: [...before, { by: 'strokes', strokes, ...(full && !before.length ? { full } : {}), ...(how ? { how } : {}), ...(live ? { live } : {}) }] }))
  }, layers)
  return { layers: out, lost }
}
