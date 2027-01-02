// skeleton.js: bones as objects of a scene, out of places in it: those that fit.js finds in a body, those that somebody
// says, or both. All bones of a skeleton stand unturned at rest, so a turn about x is the same for every one of them: below
// 0 it brings what hangs down to the front.
import { readObject } from '../doc/scene.js'
import { distance, inverse, mix, moved, rounded, sub } from '../geo/vec.js'
import { KINDS, fingersOf, otherSide } from './kinds.js'

const plain = (name) => String(name).toLowerCase().replace(/[^a-z\d]/g, '')

// The place at which a bone ends that no other bone goes on from.
const ENDS = { Head: 'Head end', hand: 'hand end', toes: 'toe end', 'wing tip': 'wing end', 'front foot': 'front foot end', 'back foot': 'back foot end' }
const endOf = (name) => ENDS[name] ?? (/^(Left|Right) /.test(name) ? `${name.split(' ')[0]} ${ENDS[name.slice(name.indexOf(' ') + 1)]}` : null)

// jointsFor are the names of the places that a kind of skeleton takes, ends and all.
export const jointsFor = (kind) => KINDS[kind].bones.flatMap(([name]) => [name, endOf(name)]).filter((name) => name && !name.endsWith('undefined'))

// corrected puts what somebody says of the joints over what was found. What is said of one side holds for the other as well,
// unless that is said too. The lower arm and the lower leg go along when both ends of a limb were said.
export function corrected(places, said, { even = true, middle = 0 } = {}) {
  const out = { ...places }
  const names = new Map(Object.keys(places).map((name) => [plain(name), name]))
  const own = new Map()
  for (const [name, place] of Object.entries(said ?? {})) {
    const known = names.get(plain(name))
    if (!known) throw new Error(`there is no joint called ${name}: there are ${Object.keys(places).join(', ')}`)
    own.set(known, place)
  }
  if (even) for (const [name, [x, y, z]] of [...own]) {
    const other = otherSide(name)
    if (other !== name && !own.has(other)) own.set(other, [2 * middle - x, y, z])
  }
  for (const [name, place] of own) out[name] = place
  for (const side of ['Left', 'Right']) {
    for (const [from, between, to] of [['upper arm', 'lower arm', 'hand'], ['upper leg', 'lower leg', 'foot'], ['front upper leg', 'front lower leg', 'front foot'], ['back upper leg', 'back lower leg', 'back foot'], ['upper wing', 'lower wing', 'wing tip']]) {
      const [a, b, c] = [from, between, to].map((one) => `${side} ${one}`)
      if (!out[b] || own.has(b) || (!own.has(a) && !own.has(c))) continue
      const part = distance(places[a], places[b]) / (distance(places[a], places[b]) + distance(places[b], places[c]) || 1)
      const off = sub(places[b], mix(places[a], places[c], part)) // as far beside the line as it was
      out[b] = mix(out[a], out[c], part).map((n, k) => n + off[k])
    }
    // The end of a hand and of a foot go where they go.
    for (const [joint, end] of [['hand', 'hand end'], ['foot', 'toes'], ['foot', 'toe end'], ['wing tip', 'wing end'], ['front foot', 'front foot end'], ['back foot', 'back foot end']]) {
      const [a, b] = [`${side} ${joint}`, `${side} ${end}`]
      if (own.has(a) && !own.has(b) && out[b]) out[b] = places[b].map((n, k) => n + own.get(a)[k] - places[a][k])
    }
  }
  if (own.has('Head') && !own.has('Head end') && out['Head end']) out['Head end'] = places['Head end'].map((n, k) => (k === 1 ? Math.max(n, own.get('Head')[1] + (places['Head end'][1] - places.Head[1]) * 0.5) : n + own.get('Head')[k] - places.Head[k]))
  return out
}

// bonesFor are the bones of a kind between its places: [{ name, up, from, to }], each after the one it hangs on.
export function bonesFor(kind, places, { fingers = [] } = {}) {
  const list = KINDS[kind].bones.filter(([name]) => places[name])
  const tail = Object.keys(places).filter((name) => /^Tail \d+$/.test(name)).toSorted((a, b) => a.slice(5) - b.slice(5))
  tail.forEach((name, i) => list.push([name, i ? tail[i - 1] : 'Hips']))
  for (const side of fingers) list.push(...fingersOf(side).filter(([name]) => places[name]))
  const goes = (name) => {
    const end = endOf(name)
    if (places[end]) return places[end]
    if (/^Tail/.test(name)) return places[`Tail ${Number(name.slice(5)) + 1}`] ?? places['Tail end']
    if (name === 'Chest') return places.Neck
    if (/hand$/.test(name) && places[`${name.replace('hand', 'middle')} 1`]) return places[`${name.replace('hand', 'middle')} 1`]
    if (/ \d$/.test(name)) return places[name.replace(/\d$/, (n) => Number(n) + 1)] ?? places[name.replace(/\d$/, 'end')]
    const next = list.find(([, up]) => up === name)
    return next && places[next[0]]
  }
  return list.map(([name, up]) => ({ name, up, from: places[name], to: goes(name) ?? places[name].map((n, k) => n + (k === 1 ? 0.05 : 0)) }))
}

// chainFor are bones one after the other through places.
export const chainFor = (name, line) => line.slice(1).map((to, i) => ({ name: `${name} ${i + 1}`, up: i ? `${name} ${i}` : null, from: line[i], to }))

// treeOf makes objects of bones: what hangs on another lies in it. over is the matrix of the group that they go in, in which
// they stand unturned; more has fields for some of them by their names.
export function treeOf(bones, over, more = {}) {
  const back = inverse(over)
  if (!back) throw new Error('the group that the skeleton goes in has no size in one direction')
  const at = new Map(bones.map(({ name, from, to }) => [name, { from: moved(back, from), to: moved(back, to) }]))
  const names = new Set(at.keys())
  const go = ({ name, up }) => {
    const { from, to } = at.get(name)
    const base = names.has(up) ? at.get(up).from : [0, 0, 0]
    const tip = rounded(sub(to, from), 5)
    return {
      name,
      bone: tip.some((n) => n) ? tip : [0, 0.01, 0],
      ...more[name],
      position: rounded(sub(from, base), 5),
      children: bones.filter((one) => one.up === name).map(go),
    }
  }
  return bones.filter(({ up }) => !names.has(up)).map(go)
}

// LIMITS are how far the joints of a person turn, for bones that stand unturned.
const both = (low, high) => ({ low, high })
export const LIMITS = {
  'lower leg': both([0, 0, 0], [150, 0, 0]),
  'lower arm': both([-150, -90, -90], [5, 90, 90]),
  'upper leg': both([-130, -45, -50], [45, 45, 50]),
  foot: both([-45, -25, -20], [50, 25, 20]),
  toes: both([-50, 0, 0], [40, 0, 0]),
  neck: both([-40, -50, -35], [40, 50, 35]),
  head: both([-40, -60, -35], [40, 60, 35]),
  spine: both([-25, -30, -25], [45, 30, 25]),
  chest: both([-20, -30, -20], [35, 30, 20]),
}

// readBones reads a skeleton that somebody says bone by bone: [{ name, from, to, parent }], places in the scene. isBone says
// of a name whether there is a bone of it already: one may hang on that.
export function readBones(list, isBone = () => false) {
  const names = new Set()
  return list.map((one) => {
    const { name, bone } = readObject({ name: one?.name, bone: one?.to, position: one?.from }, { used: new Set(), say: () => (_, message) => fail(`${one?.name ?? 'a bone'}: ${message}`) }) ?? fail('bones are a list, each { name, from, to, parent }')
    if (!one.name || !bone || !Array.isArray(one.from)) fail(`a bone takes a name, from and to, both places in the scene, and the parent that it hangs on: ${JSON.stringify(one)}`)
    if (names.has(name)) fail(`there are two bones called ${name}`)
    if (one.parent !== undefined && one.parent !== null && !names.has(one.parent) && !isBone(one.parent)) fail(`${name} hangs on ${one.parent}, which has to come before it in the list, or be a bone of the scene`)
    names.add(name)
    return { name, up: one.parent ?? null, from: one.from.map(Number), to: one.to.map(Number) }
  })
}
const fail = (message) => {
  throw new Error(message)
}
