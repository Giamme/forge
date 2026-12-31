// setup.js: gives bodies a skeleton and has them hold on to it: finds where the bones go, puts them in the scene, and says of
// each body whether it bends with them or is held by one bone as it is. All of it gives another scene; nothing is written.
import { told, turnSince } from '../anim/poses.js'
import { Cannot, insert, move, need, separate } from '../doc/edit.js'
import { find, freshName, kindOf, namesOf, readObject, walk } from '../doc/scene.js'
import { localOf, placed } from '../geo/build.js'
import { SAME, add, boxCentre, boxOf, distance, dot, inverse, length, moved, mul, product, rounded, sub } from '../geo/vec.js'
import { fingersIn, fitted } from './fit.js'
import { FINGERS, roleOf } from './kinds.js'
import { restOf, under } from './rest.js'
import { LIMITS, bonesFor, chainFor, corrected, readBones, treeOf } from './skeleton.js'

const placeOf = (path) => path.reduce((matrix, one) => product(matrix, localOf(one)), SAME)

// bodiesOf are the bodies that some names mean, or all of a scene that are no part of its ground: shapes, joins and files.
export function bodiesOf(scene, names) {
  const out = []
  const look = (object) => {
    if (object.hidden || object.locked) return false
    if (object.shape || object.join) out.push(object.name)
    return !object.join
  }
  if (names?.length) for (const name of names) walk({ objects: [need(scene, name).object] }, look)
  else walk(scene, look)
  return [...new Set(out)]
}

// solidsOf are bodies as fit.js wants them, in the place that `back` leads into: [{ name, positions, index }].
export function solidsOf(scene, builder, names, back = SAME) {
  const has = new Set(names)
  const at = new Map()
  return placed(scene, builder).filter(({ object, made }) => has.has(object.name) && made?.mesh.index.length).map(({ object, matrix, made }) => {
    const to = product(back, matrix)
    const { positions, index } = made.mesh
    const out = new Float32Array(positions.length)
    for (let i = 0; i < positions.length; i += 3) out.set(moved(to, [positions[i], positions[i + 1], positions[i + 2]]), i)
    at.set(object.name, (at.get(object.name) ?? 0) + 1)
    return { name: object.name, positions: out, index }
  })
}

// homeOf is the innermost group that all of some objects lie in, or null.
function homeOf(scene, names) {
  const lines = names.map((name) => need(scene, name).path)
  let home = null
  for (let i = 0; lines.length && lines.every((path) => path[i] && !path[i].join && path[i].name === lines[0][i]?.name); i++) home = lines[0][i]
  return home?.name ?? null
}

// begun puts a skeleton in a scene: { scene, root, names, notes, other }: names are its bones, root the first of them, and
// other says which got another name than they are called by. how says
//   kind      humanoid, quadruped, bird, snake, chain or custom
//   bodies    what it is for
//   places    { joint: [x, y, z] }: joints that somebody knows better, in the scene
//   line      the places that a chain goes through
//   bones     those of a custom one: [{ name, from, to, parent }]
//   parent    the bone that it hangs on
//   count     how many bones a chain has
//   fingers   whether a hand gets them
//   name      what the bones of a chain are called, and what goes before the names of others
//   even      whether what is said of one side holds for the other
export function begun(scene, builder, { kind, bodies, places = {}, line, bones, parent = null, count, fingers = false, name, even = true }) {
  const home = parent ?? homeOf(scene, bodies.length ? bodies : [])
  if (parent) need(scene, parent)
  const over = home ? product(placeOf(need(scene, home).path), localOf(need(scene, home).object)) : SAME
  const back = inverse(over)
  if (!back) throw new Cannot(`${home} has no size in one direction, so no skeleton can lie in it`)
  // It is made in the group that the bodies lie in: there it looks to the front.
  const into = (p) => moved(back, p)
  const notes = []
  const list = drafted(scene, builder, { kind, bodies, places, line, bones, count, fingers, name, even, into, back, notes })
  return planted(scene, list, { home, back, notes })
}

// drafted are the bones that a skeleton is to have, in the group that it is made in; what is to be said of them goes into
// notes.
function drafted(scene, builder, { kind, bodies, places, line, bones, count, fingers, name, even, into, back, notes }) {
  if (kind === 'custom') {
    if (!bones?.length) throw new Cannot('a custom skeleton takes bones, each { name, from, to, parent }, with from and to as places in the scene')
    return readBones(bones, (one) => kindOf(find(scene, one)?.object ?? {}) === 'bone').map((one) => ({ ...one, from: into(one.from), to: into(one.to) }))
  }
  if (kind === 'chain' || (kind === 'snake' && line)) {
    if (!line || line.length < 2) throw new Cannot('a chain takes line: the places in the scene that it goes through, from where it hangs to its end')
    return chainFor(name ?? 'Chain', evened(line.map(into), count))
  }
  const solids = solidsOf(scene, builder, bodies, back)
  if (!solids.length) throw new Cannot('there is no body to find a skeleton in: name one, or say the bones yourself with the kind custom')
  const got = fitted(kind, solids, { count })
  if (kind === 'snake') return chainFor(name ?? 'Snake', got.line)
  const said = Object.fromEntries(Object.entries(places).map(([joint, at]) => [joint, into(at)]))
  const own = corrected(jointed(scene, bodies, got.places, back), said, { even, middle: got.places.Hips[0] })
  // What somebody says themselves is no guess.
  const known = Object.keys(places).map((one) => one.toLowerCase())
  notes.push(...got.notes.filter((note) => !known.some((one) => note.toLowerCase().includes(`"${one}"`))))
  const list = bonesFor(kind, own, { fingers: fingers && kind === 'humanoid' ? handed(solids, own, notes) : [] })
  return name ? list.map((one) => ({ ...one, name: `${name} ${one.name}`, up: one.up && `${name} ${one.up}` })) : list
}

// handed puts the joints of the fingers that hands have among the places, and gives the sides that have some.
function handed(solids, places, notes) {
  return ['Left', 'Right'].filter((side) => {
    const found = fingersIn(solids, places[`${side} hand`], places[`${side} hand end`])
    if (!found.length) notes.push(`No fingers were found on the ${side.toLowerCase()} hand.`)
    for (const [finger, joints] of found) joints.forEach((at, i) => (places[`${side} ${finger} ${i === 3 ? 'end' : i + 1}`] = at))
    return found.length > 0
  })
}

// planted puts drafted bones into a scene, under home or the bones that they hang on, as begun gives it.
function planted(scene, list, { home, back, notes }) {
  // A name that is taken already gets one more word, which says what it is.
  const used = namesOf(scene)
  const names = new Map()
  for (const one of list) {
    const own = used.has(one.name) ? freshName(used, `${one.name} bone`) : one.name
    used.add(own)
    names.set(one.name, own)
  }
  const told = list.map((one) => ({ ...one, name: names.get(one.name), up: names.get(one.up) ?? one.up }))
  const inside = new Set(names.values())
  // Those that hang on a bone that is there already go into it.
  let out = scene
  const groups = new Map()
  for (const one of told) if (!inside.has(one.up)) groups.set(one.up ?? home, [...(groups.get(one.up ?? home) ?? []), one.name])
  for (const [to, tops] of groups) {
    const own = to === home ? SAME : product(back, product(placeOf(need(scene, to).path), localOf(need(scene, to).object)))
    const branch = told.filter((one) => reaches(told, one, tops))
    const tree = treeOf(branch.map((one) => (inside.has(one.up) ? one : { ...one, up: null })), own)
    const problems = []
    const read = tree.map((one) => readObject(one, { used: new Set(), say: (where) => (_, message) => problems.push(`${where}: ${message}`) }))
    if (problems.length) throw new Cannot(problems[0])
    out = insert(out, read, { into: to })
  }
  return { scene: out, root: told[0].name, names: told.map((one) => one.name), notes, other: [...names].filter(([from, to]) => from !== to) }
}

// jointed has the joints of a skeleton be where a model of separate parts has its own: a group turns about its place, so an
// arm in one says itself where its shoulder is.
const JOINTS = ['upper arm', 'lower arm', 'hand', 'upper leg', 'lower leg', 'foot', 'front upper leg', 'front lower leg', 'front foot', 'back upper leg', 'back lower leg', 'back foot', 'upper wing', 'lower wing', 'wing tip']
function jointed(scene, bodies, places, back) {
  if (bodies.length < 3) return places
  const pivots = []
  const seen = new Set()
  for (const name of bodies) {
    for (let { path } = find(scene, name); path.length; path = path.slice(0, -1)) {
      const group = path.at(-1)
      if (seen.has(group.name) || group.mirror || group.repeat || path.some((one) => one.bone)) continue
      seen.add(group.name)
      pivots.push(moved(back, product(placeOf(path.slice(0, -1)), localOf(group)).slice(12, 15)))
    }
  }
  const out = { ...places }
  const taken = new Set()
  for (const side of ['Left', 'Right']) {
    JOINTS.forEach((joint, i) => {
      const limb = [0, 1, 2].map((n) => places[`${side} ${JOINTS[i - (i % 3) + n]}`])
      if (limb.includes(undefined)) return
      const name = `${side} ${joint}`
      const near = pivots.filter((p) => !taken.has(p)).map((p) => ({ p, far: distance(p, places[name]) })).sort((x, y) => x.far - y.far)[0]
      if (!near || near.far > (distance(limb[0], limb[1]) + distance(limb[1], limb[2])) * 0.3) return
      taken.add(near.p)
      out[name] = near.p
    })
  }
  const skull = pivots.filter((p) => !taken.has(p) && places['Head end'] && distance(p, places.Head) < distance(places.Neck, places['Head end']) * 0.2 && p[1] > places.Neck[1]).sort((a, b) => distance(a, places.Head) - distance(b, places.Head))[0]
  if (skull) out.Head = skull
  return out
}
const reaches = (list, one, tops) => {
  for (let at = one; at; at = list.find(({ name }) => name === at.up)) if (tops.includes(at.name)) return true
  return false
}

// evened has a line go through so many places as there are to be bones, one more: evenly along it, or just those said.
function evened(line, count) {
  if (!count || count === line.length - 1) return line
  const far = [0]
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + distance(line[i - 1], line[i]))
  return Array.from({ length: count + 1 }, (_, n) => {
    const at = (far.at(-1) * n) / count
    const i = Math.max(1, far.findIndex((one) => one >= at - 1e-12))
    const t = (at - far[i - 1]) / (far[i] - far[i - 1] || 1)
    return line[i - 1].map((v, k) => v + (line[i][k] - v) * t)
  })
}

// ---- whose a body is

const MOST = 400 // corners of a body that are looked at

// ownersOf says of each copy of some bodies which bone it is nearest to: { name: [{ bone, share, trunk, box }] }, bone being
// the one that has the largest share of its surface. A chest of armour and a boot do not bend: the bones of the trunk count
// as one there, with what only begins in it, such as a thigh, and the toes go with the foot. Where the others on it are soft,
// a shirt is no armour: then a body belongs to one bone only where it is all near to that.
export function ownersOf(scene, builder, names, bones, soft = false) {
  const segments = bones.map((name) => {
    const { object, path } = find(scene, name)
    const at = product(placeOf(path), localOf(object))
    const role = roleOf(name) ?? ''
    return { name, trunk: ['hips', 'trunk'].includes(role) || role.endsWith('shoulder'), up: role.endsWith('toes') ? path.findLast((one) => one.bone)?.name : null, from: at.slice(12, 15), to: moved(at, object.bone) }
  })
  const out = {}
  for (const { name, positions } of solidsOf(scene, builder, names)) {
    const box = boxOf(positions)
    const size = Math.max(distance(box.min, box.max), 1e-9)
    const middle = boxCentre(box)
    const holds = (p) => p.every((n, k) => n > box.min[k] - size * 0.02 && n < box.max[k] + size * 0.02)
    const much = new Map()
    const reaches = new Map() // corners that are about as near to a bone as to that which is nearest
    let seen = 0
    const step = Math.max(1, Math.ceil(positions.length / 3 / MOST)) * 3
    for (let i = 0; i < positions.length; i += step) {
      const p = [positions[i], positions[i + 1], positions[i + 2]]
      let best = null
      const fars = []
      for (const one of segments) {
        // Of two that meet in it, a ball at a joint goes with the one that turns there.
        const far = toSegment(p, one) - (distance(one.from, middle) < size * 0.25 ? size * 0.25 : distance(p, one.from) < distance(p, one.to) ? size * 1e-3 : 0)
        fars.push([one.name, far])
        if (!best || far < best.far - 1e-9) best = { far, one }
      }
      seen++
      for (const [bone, far] of fars) if (far < best.far + size * 0.12) reaches.set(bone, (reaches.get(bone) ?? 0) + 1)
      const own = best.one.up ?? best.one.name
      much.set(own, (much.get(own) ?? 0) + 1)
    }
    const all = [...much.values()].reduce((sum, n) => sum + n, 0)
    // The part between two joints goes a little beyond both: it is that bone's all the same.
    const parts = [...much].map(([bone, n]) => ({ ...segments.find((one) => one.name === bone), share: !soft && reaches.get(bone) >= seen * 0.88 ? 0.5 + n / all / 2 : n / all })).sort((x, y) => y.share - x.share)
    const trunk = soft ? [] : parts.filter((one) => one.trunk)
    // Only what has a part of the back in it is a chest; a shoulder alone is none.
    const chest = segments.some((one) => one.trunk && !roleOf(one.name).endsWith('shoulder') && holds(one.from))
    const sum = parts.filter((one) => one.trunk || (chest && holds(one.from) && !holds(one.to))).reduce((total, { share }) => total + share, 0)
    ;(out[name] ??= []).push(trunk.length && sum > parts[0].share ? { bone: trunk[0].name, share: sum, trunk: true, box } : { bone: parts[0].name, share: parts[0].share, trunk: parts[0].trunk, box })
  }
  return out
}
function toSegment(p, { from, to }) {
  const way = sub(to, from)
  const t = Math.max(0, Math.min(1, dot(sub(p, from), way) / (dot(way, way) || 1)))
  return distance(p, add(from, mul(way, t)))
}

// held has bodies hold on to a skeleton: { scene, bodies, bends, held, notes }, as bound gives it. root is the bone that they
// hold on to with all that hang on it. What there is several times goes along with a bone each time, and what is set in a skin
// with what holds that. ready has the builder make the bodies of a scene.
export async function held(scene, builder, ready, { bodies, root, how = 'auto' }) {
  const pairs = how === 'auto' && bodies.length > 1 ? pairsOf(scene, builder, bodies, root) : []
  const single = singled(scene, bodies, { own: (name) => how === 'parts' || pairs.includes(name) })
  await ready(single.scene)
  const made = bound(single.scene, builder, { bodies: single.bodies, root, how })
  if (how === 'auto' && made.bends.length && single.bodies.length > 1) {
    await ready(made.scene)
    Object.assign(made, seated(made.scene, builder, made))
  }
  return { ...made, bodies: single.bodies, notes: [...single.notes, ...made.notes] }
}

// pairsOf are the bodies of which one copy goes with one bone and another with another: a pair of shoes.
function pairsOf(scene, builder, bodies, root) {
  const twice = bodies.filter((name) => find(scene, name).object.mirror || find(scene, name).object.repeat)
  const owners = twice.length ? ownersOf(scene, builder, twice, under(scene, [root])) : {}
  return twice.filter((name) => owners[name]?.every(({ share }) => share >= DOMINANT) && new Set(owners[name].map(({ bone }) => bone)).size > 1)
}

// singled makes the copies of all that some bodies lie in objects of their own, since each of them goes along with other
// bones: { scene, bodies, notes }. own says of a body whether its own copies are meant as well.
function singled(scene, bodies, { own }) {
  let out = scene
  const all = new Set(bodies)
  const notes = []
  for (;;) {
    const next = [...all].flatMap((name) => {
      const { object, path } = find(out, name)
      return [...path, ...(own(name) ? [object] : [])].filter((one) => one.mirror || one.repeat).slice(0, 1)
    })[0]
    if (!next) break
    const inside = []
    walk({ objects: [next] }, (one) => void (all.has(one.name) && inside.push(one.name)))
    const { scene: made, name } = separate(out, next.name)
    out = made
    for (const one of inside) all.delete(one)
    // Which of the new ones were bodies: what stands where one of those stood.
    const group = find(out, name).object
    const orders = []
    walk({ objects: [next] }, (one) => void orders.push(all.has(one.name) || inside.includes(one.name)))
    for (const copy of group.children) {
      let i = 0
      walk({ objects: [copy] }, (one) => void (orders[i++] && all.add(one.name)))
    }
    notes.push(`The copies of ${next.name} are objects of their own now: ${group.children.map((one) => one.name).join(', ')}.`)
  }
  return { scene: out, bodies: [...all], notes }
}

const DOMINANT = 0.6 // the share of a body that one bone has to have for the body to be a part of it

// bound has bodies go along with a skeleton: { scene, bends, held, notes }, bends being the bodies that bend and held
// [body, bone] those that one bone holds as they are. how is "skin", "parts" or "auto": then one body alone bends, and of
// several each is a part where one bone has nearly all of it.
function bound(scene, builder, { bodies, root, how = 'auto', skin = {} }) {
  const bones = under(scene, [root])
  let out = scene
  let soft = false
  walk(scene, (object) => void (soft ||= !!object.skin && !bodies.includes(object.name) && object.skin.bones.some((one) => bones.includes(one))))
  const owners = how === 'skin' || (how === 'auto' && bodies.length === 1) ? {} : ownersOf(scene, builder, bodies, bones, soft && how === 'auto')
  const parts = bodies.filter((name) => owners[name] && (how === 'parts' || owners[name].every(({ share }) => share >= (soft ? 0.7 : DOMINANT))))
  const bends = bodies.filter((name) => !parts.includes(name))
  for (const name of bends) {
    const { object } = need(out, name)
    if (find(out, name).path.some((one) => one.bone && bones.includes(one.name))) out = move(out, [name], { into: find(out, root).path.at(-1)?.name ?? null })
    out = replaced(out, name, { ...(object.skin?.from ? {} : object.skin), ...skin, bones: [root] })
  }
  // What sits on a chest that does not bend goes along with that, and not with the bone that it is nearest to itself.
  const chests = parts.map((name) => owners[name][0]).filter((one) => one.trunk).sort((a, b) => distance(b.box.min, b.box.max) - distance(a.box.min, a.box.max))
  const on = (one) => chests.find(({ box }) => boxCentre(one.box).every((n, k) => n > box.min[k] - 0.1 * (box.max[k] - box.min[k]) && n < box.max[k] + 0.1 * (box.max[k] - box.min[k])))
  const held = parts.map((name) => [name, (owners[name][0].trunk && on(owners[name][0])?.bone) || owners[name][0].bone])
  // What lies in one group and goes to one bone goes there as that group.
  const goes = new Map(held)
  const whole = (object) => {
    if (goes.has(object.name)) return goes.get(object.name)
    if (!object.children || object.join || object.bone) return null
    const all = new Set(object.children.map(whole))
    return all.size === 1 ? [...all][0] : null
  }
  const moves = []
  const go = (object) => {
    if (object.bone) return
    const to = whole(object)
    if (to) moves.push([object.name, to])
    else if (!object.join) object.children?.forEach(go)
  }
  for (const object of out.objects) go(object)
  for (const [name, bone] of moves) out = move(out, [name], { into: bone })
  const went = carried(out, scene, bones)
  return { scene: emptied(went.scene, scene), bends, held, notes: went.notes }
}

const LITTLE = 0.2 // a body that is no larger, as a part of the one whose skin it sits in, does not bend with that

// seated has what is set in a skin, an eye in its socket or a button on a coat, go along with the bone that holds the skin
// around it, and not with the one that is nearest to itself. What a skin holds that bends there stays with its own bone.
function seated(scene, builder, { bends, held: parts }) {
  const skins = placed(scene, builder).flatMap(({ object, matrix, made, copy }) => {
    if (!bends.includes(object.name) || !made?.skin) return []
    const { positions } = made.mesh
    const { joints, weights } = copy ? made.skin.more[copy - 1] : made.skin
    const box = boxOf(positions)
    return [{ name: object.name, bones: made.skin.bones, joints, weights, size: distance(moved(matrix, box.min), moved(matrix, box.max)), at: Array.from({ length: positions.length / 3 }, (_, i) => moved(matrix, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]])) }]
  })
  const largest = Math.max(...skins.map(({ size }) => size))
  const sits = (name) => {
    const bones = solidsOf(scene, builder, [name]).map(({ positions }) => around(positions, skins.filter((one) => one.name !== name && one.size === largest)))
    return bones.length && bones.every((one) => one && one.bone === bones[0].bone) ? { bone: bones[0].bone, share: Math.min(...bones.map(({ share }) => share)), size: Math.max(...bones.map(({ size }) => size)) } : null
  }
  let out = scene
  const goes = new Map(parts)
  for (const name of [...goes.keys(), ...bends.filter((one) => skins.some((skin) => skin.name === one && skin.size < largest * LITTLE))]) {
    const found = sits(name)
    if (!found || goes.get(name) === found.bone || !(found.share >= DOMINANT || (found.size < largest * LITTLE && !goes.has(name)))) continue
    if (!goes.has(name)) out = replaced(out, name, undefined)
    out = move(out, [name], { into: found.bone })
    goes.set(name, found.bone)
  }
  return { scene: emptied(out, scene), bends: bends.filter((name) => !goes.has(name)), held: [...goes] }
}

// around says which bone holds the most of the skin that is about a body: { bone, share, size }, or null where none is.
function around(positions, skins) {
  const box = boxOf(positions)
  const size = distance(box.min, box.max)
  const step = Math.max(1, Math.ceil(positions.length / 3 / 200)) * 3
  const near = []
  for (let i = 0; i < positions.length; i += step) {
    const p = [positions[i], positions[i + 1], positions[i + 2]]
    let best = null
    for (const skin of skins) {
      const every = Math.ceil(skin.at.length / 12_000)
      for (let j = 0; j < skin.at.length; j += every) {
        const far = distance(p, skin.at[j])
        if (!best || far < best.far) best = { far, skin, j }
      }
    }
    if (best) near.push(best)
  }
  near.sort((a, b) => a.far - b.far)
  // It touches that skin, or as good as.
  if (!near.length || near[0].far > size * 0.25) return null
  const much = new Map()
  const some = near.slice(0, Math.ceil(near.length / 3))
  for (const { skin, j } of some) for (let k = 0; k < 4; k++) much.set(skin.bones[skin.joints[j * 4 + k]], (much.get(skin.bones[skin.joints[j * 4 + k]]) ?? 0) + skin.weights[j * 4 + k] / some.length)
  const [bone, share] = [...much].reduce((a, b) => (b[1] > a[1] ? b : a))
  return { bone, share, size }
}

// carried has the clips that moved the joints of a model of separate parts move the bones that are there now: a group whose
// parts all went into bones turned about the place where one of those begins.
function carried(scene, before, bones) {
  const [was, now] = [restOf(before), restOf(scene)]
  const empty = []
  walk(before, (object) => {
    const after = find(scene, object.name)?.object
    if (object.bone || object.join || !object.children?.length || !after) return
    let full = false
    walk({ objects: [after] }, (one) => void (full ||= kindOf(one) !== 'group'))
    if (!full) empty.push(object)
  })
  const clips = { ...scene.clips }
  const [goes, lost] = [[], []]
  for (const [clip, { tracks }] of Object.entries(scene.clips)) {
    const next = { ...tracks }
    for (const object of empty) {
      const { rotation, ...others } = next[object.name] ?? {}
      const at = was.of(object.name).slice(12, 15)
      const bone = rotation && bones.find((one) => !next[one]?.rotation && distance(now.of(one).slice(12, 15), at) < length(find(scene, one).object.bone) * 0.05)
      if (bone) {
        let last
        const into = find(scene, bone).object
        next[bone] = { ...next[bone], rotation: rotation.map(([time, value, ...ease]) => [time, (last = rounded(told(now, into, turnSince(was, object, value), last), 3)), ...ease]) }
        delete next[object.name]
        if (Object.keys(others).length) next[object.name] = others
        if (!goes.includes(clip)) goes.push(clip)
      }
      if (next[object.name]) lost.push(`${object.name} in ${clip}`)
    }
    clips[clip] = { ...scene.clips[clip], tracks: next }
  }
  return {
    scene: { ...scene, clips },
    notes: [
      ...(goes.length ? [`${goes.length === 1 ? 'The clip' : 'The clips'} ${goes.join(', ')} ${goes.length === 1 ? 'moves' : 'move'} the bones now, where the parts turned by themselves before.`] : []),
      ...(lost.length ? [`Clips still move groups that hold nothing now, so that shows no more: ${lost.join(', ')}. Say it anew for the bones there, with animate or motion.`] : []),
    ],
  }
}

// emptied takes away the groups that had something in them before and have nothing now.
function emptied(scene, before) {
  const had = new Set()
  walk(before, (object) => void (object.children?.length && !object.bone && had.add(object.name)))
  const used = new Set(Object.values(scene.clips).flatMap(({ tracks }) => Object.keys(tracks)))
  const go = (list) => list.map((object) => (object.children && !object.join ? { ...object, children: go(object.children) } : object)).filter((object) => !(had.has(object.name) && object.children && !object.children.length && !used.has(object.name)))
  return { ...scene, objects: go(scene.objects) }
}

function replaced(scene, name, skin) {
  const own = ({ skin: _, ...object }) => (skin ? { ...object, skin } : object)
  const go = (list) => list.map((object) => (object.name === name ? own(object) : object.children ? { ...object, children: go(object.children) } : object))
  return { ...scene, objects: go(scene.objects) }
}

// ---- what is wrong with it

// heldBy says how a body holds on to its bones: { bones, points, most, idle, far, coarse }: most is how many of its points
// each bone has the most of, idle are bones that hold nothing, far [[bone, how many, where]] where points hold on to one that
// is far off, and coarse are the joints about which there are too few points to bend.
export function heldBy(scene, builder, name) {
  const { object, path } = find(scene, name)
  const made = builder.of(object, scene)
  if (!made?.skin || !made.mesh.from) return null
  const { joints, weights, bones } = made.skin
  const matrix = product(placeOf(path), localOf(object))
  const segments = bones.map((bone) => {
    const { object: one, path: line } = find(scene, bone)
    const at = product(placeOf(line), localOf(one))
    return { name: bone, up: line.findLast((over) => over.bone)?.name, from: at.slice(12, 15), to: moved(at, one.bone) }
  })
  const [most, near, far] = [new Map(), new Map(), new Map()]
  const seen = new Set()
  const p = made.mesh.positions
  const size = distance(moved(matrix, made.box.min), moved(matrix, made.box.max))
  const long = Math.max(...segments.map(({ from, to }) => distance(from, to)), 0)
  for (let i = 0; i < joints.length / 4; i++) {
    const point = made.mesh.from[i]
    if (seen.has(point)) continue
    seen.add(point)
    let best = 0
    for (let j = 1; j < 4; j++) if (weights[i * 4 + j] > weights[i * 4 + best]) best = j
    const bone = segments[joints[i * 4 + best]]
    most.set(bone.name, (most.get(bone.name) ?? 0) + 1)
    const at = moved(matrix, [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]])
    // Horns and long hair are far from the bone of a head, and its own all the same.
    if (roleOf(bone.name) !== 'head' && toSegment(at, bone) > Math.max(size * 0.3, long * 0.8)) far.set(bone.name, [(far.get(bone.name)?.[0] ?? 0) + 1, at])
    // About a joint both bones have a part of what is there.
    for (let j = 0; j < 4; j++) if (weights[i * 4 + j] > 0.12 && weights[i * 4 + j] < 0.88) near.set(segments[joints[i * 4 + j]].name, (near.get(segments[joints[i * 4 + j]].name) ?? 0) + 1)
  }
  const idle = bones.filter((bone) => !most.has(bone) && !near.has(bone))
  // What one bone alone is told to hold does not bend, and is not meant to.
  const stiff = new Set(object.skin.rigid?.map((one) => one.bone))
  const coarse = segments.filter(({ name: bone, up }) => up && !stiff.has(bone) && !stiff.has(up) && bones.includes(up) && most.has(bone) && most.has(up) && (near.get(bone) ?? 0) < 6).map((one) => one.name)
  return { bones, points: seen.size, most, idle, far: [...far].map(([bone, [n, at]]) => [bone, n, at]), coarse }
}

// limitsFor are how far the joints of a skeleton of ours turn: { bone: limits }.
export function limitsFor(scene, names) {
  const out = {}
  for (const name of names) {
    const [x, y, z] = find(scene, name).object.bone
    // One that stands out to the side, as in a T, bends about other axes.
    if (/arm|leg/.test(roleOf(name) ?? '') && -y < Math.hypot(x, y, z) * 0.7) continue
    const role = roleOf(name)
    if (!role || / front | back |finger/.test(role) || FINGERS.some((one) => role.includes(one))) continue
    const own = LIMITS[role.replace(/^(left|right) /, '')] ?? (role === 'trunk' ? LIMITS.spine : null)
    if (!own) continue
    out[name] = own
  }
  return out
}

