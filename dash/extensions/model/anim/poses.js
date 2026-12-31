// poses.js: what saves somebody who writes a movement its arithmetic: many bones at a time, turns told from how a bone stands
// at rest, a pose with left and right changed over, one from another clip, tracks that follow later, and a clip that runs
// backwards. Each takes a scene and the name of a clip, and gives another scene.
import { Cannot, clipNamed, need, setKey, track, withClip } from '../doc/edit.js'
import { atRest, find, formOf, namesOf, tracksIn } from '../doc/scene.js'
import { STILL, anglesOf, dot, inverse, mul, partsOf, rounded, sub, turnBack, turnOf, turned } from '../geo/vec.js'
import { REGIONS, otherSide, rolesIn } from '../rig/kinds.js'
import { restOf, under } from '../rig/rest.js'
import { onwards } from './acts.js'
import { valueAt } from './clip.js'
import { figureIn, rootOf } from './figure.js'

const ms = (n) => Math.round(n * 1000) / 1000
const still = (angles) => !angles || angles.every((n) => n === 0)
const round = (field, value) => (Array.isArray(value) ? rounded(value, field === 'rotation' ? 3 : 5) : ms(value))

// meant are the objects that some names mean: objects, or bones of skeletons by a word such as "upper body".
export function meant(scene, said) {
  return [...new Set(said.flatMap((one) => {
    const found = find(scene, String(one))
    if (found) return [found.object.name]
    const region = REGIONS[String(one).trim().toLowerCase()]
    const roots = region ? [...new Set([...namesOf(scene)].filter((name) => find(scene, name).object.bone).map((name) => rootOf(scene, name)))] : []
    const bones = roots.flatMap((root) => [...rolesIn(under(scene, [root])).roles]).filter(([, role]) => region.includes(role)).map(([name]) => name)
    if (!bones.length) need(scene, String(one))
    return bones
  }))] // prettier-ignore
}

// told is a turn about the scene's axes, from how an object stands at rest, as its own field has it; last are the angles
// before it, from which it goes on.
export function told(rest, object, turn, last) {
  const at = partsOf(rest.of(object.name)).turn
  return onwards(anglesOf(turned(turnOf(object.rotation ?? [0, 0, 0]), turned(turned(turnBack(at), turn), at))), last ?? object.rotation ?? [0, 0, 0])
}
// turnSince is that turn out of what the field says.
export function turnSince(rest, object, angles) {
  const at = partsOf(rest.of(object.name)).turn
  return turned(turned(at, turned(turnBack(turnOf(object.rotation ?? [0, 0, 0])), turnOf(angles))), turnBack(at))
}

const before = (scene, clip, name, field, time) => scene.clips[clip].tracks[name]?.[field]?.findLast(([at]) => at < time - 5e-4)?.[1]

// put puts one key of a pose. What had none so far stood at rest until the pose before: `moments` are the times of those that
// were said, to which this one is added when the pose is done.
function put(scene, clip, name, field, time, value, ease, moments) {
  const { tracks } = scene.clips[clip]
  let out = scene
  if (!tracks[name]?.[field] && time > 0) {
    const last = moments.filter((at) => at < time - 5e-4)
    const from = last.length ? Math.max(...last) : Object.values(tracks).some((fields) => Object.values(fields).some(([key]) => key[0] < time - 5e-4)) ? 0 : null
    if (from !== null) out = setKey(out, clip, name, field, from, atRest(find(scene, name).object, field))
  }
  return setKey(out, clip, name, field, time, value, ease)
}

// ---- many at a time

// posed puts poses into a clip: [[time, { object: { rotation, position, scale, "form …", reach, aim } | { by } }, ease], …]. by is a
// turn from how it stands at rest, about the scene's axes. null for an object is how it stands at rest.
export function posed(scene, clip, poses, moments = []) {
  const rest = restOf(scene)
  let out = scene
  for (const [time, pose, ease] of poses.toSorted((a, b) => a[0] - b[0])) {
    if (typeof time !== 'number' || !(time >= 0) || !pose || typeof pose !== 'object' || Array.isArray(pose)) throw new Cannot('a pose is [seconds, { object: { by: [x, y, z] } or { rotation, position, … } }, ease]')
    for (const [said, fields] of Object.entries(pose)) {
      const { object } = need(scene, said)
      const { name } = object
      if (fields !== null && (typeof fields !== 'object' || Array.isArray(fields))) throw new Cannot(`${name} at ${time} s takes { by: [x, y, z] }, a turn from how it stands at rest, or its fields, such as { rotation: [x, y, z] }`)
      if (fields?.by !== undefined && fields.rotation !== undefined) throw new Cannot(`${name} at ${time} s takes by, a turn from how it stands at rest, or rotation, the turn as its field has it, and not both`)
      // At rest again, with all that this clip moves of it.
      const own = fields ?? Object.fromEntries(['rotation', ...tracksIn(out.clips[clip].tracks[name] ?? {})].map((field) => [field, atRest(object, field)]))
      for (const [field, value] of Object.entries(own)) {
        if (field !== 'by') {
          out = put(out, clip, name, field, time, value, ease, moments)
          continue
        }
        if (!Array.isArray(value) || value.length !== 3 || value.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new Cannot(`${name} at ${time} s: by is three angles in degrees, about the scene's x, y and z`)
        // Where nothing is turned at rest the angles are as they were said, whole rounds and all.
        const plain = still(object.rotation) && partsOf(rest.of(name)).turn.every((n, k) => Math.abs(n - STILL[k]) < 1e-9)
        out = put(out, clip, name, 'rotation', time, plain ? value : round('rotation', told(rest, object, turnOf(value), before(out, clip, name, 'rotation', time))), ease, moments)
      }
    }
    moments.push(time)
  }
  return out
}

// ---- left and right

// Mirror has left and right change places, in the axes of the skeleton that something belongs to, or in the scene's.
class Mirror {
  constructor(scene) {
    this.scene = scene
    this.rest = restOf(scene)
    this.sides = new Map()
  }

  // side is the way to the left of a figure.
  side(name) {
    const root = find(this.scene, name)?.object.bone ? rootOf(this.scene, name) : ''
    if (!this.sides.has(root)) this.sides.set(root, root ? figureIn(this.scene, root, []).scened([1, 0, 0]) : [1, 0, 0])
    return this.sides.get(root)
  }

  // other is what a value goes to on the other side: [object, field].
  other(name, field) {
    const swapped = otherSide(name)
    const to = swapped !== name && find(this.scene, swapped) ? swapped : name
    const form = formOf(field) && otherSide(formOf(field))
    return [to, form && find(this.scene, to).object.forms?.[form] ? `form ${form}` : field]
  }

  value(name, field, value, to, last) {
    const [from, goes] = [name, to].map((one) => find(this.scene, one).object)
    const n = this.side(name)
    const flat = (v) => sub(v, mul(n, 2 * dot(n, v)))
    if (field === 'rotation') {
      const [x, y, z, w] = turnSince(this.rest, from, value)
      return round(field, told(this.rest, goes, [...mul(flat([x, y, z]), -1), w], last))
    }
    if (field === 'position') {
      // How far it went from where it is at rest, in the scene, and there in the group of the other.
      const way = along(this.over(name), sub(value, from.position ?? [0, 0, 0]))
      const back = along(inverse(this.over(to)), flat(way))
      return round(field, back.map((d, k) => d + (goes.position?.[k] ?? 0)))
    }
    if (field === 'scale') return round(field, value.map((d, k) => (d / (from.scale?.[k] || 1)) * (goes.scale?.[k] ?? 1)))
    return value
  }

  over(name) {
    const { path } = find(this.scene, name)
    return path.length ? this.rest.of(path.at(-1).name) : FLAT
  }
}
const FLAT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const along = (m, [x, y, z]) => [0, 1, 2].map((k) => m[k] * x + m[4 + k] * y + m[8 + k] * z)

// mirrored has left and right change places in all of a clip.
export function mirrored(scene, clip) {
  const mirror = new Mirror(scene)
  const tracks = {}
  for (const [name, fields] of Object.entries(clipNamed(scene, clip).tracks)) {
    for (const [field, keys] of Object.entries(fields)) {
      const [to, as] = mirror.other(name, field)
      let last
      ;(tracks[to] ??= {})[as] = keys.map(([time, value, ...ease]) => [time, (last = mirror.value(name, field, value, to, last)), ...ease])
    }
  }
  return withClip(scene, clip, { ...scene.clips[clip], tracks })
}

// copied puts poses of a clip at other times, or into another one: [{ from, clip, to, mirror, objects, ease }].
export function copied(scene, clip, list, moments = []) {
  let out = scene
  for (const one of list) {
    const { from, clip: source = clip, to, mirror = false, objects, ease } = one ?? {}
    for (const [what, time] of [['from', from], ['to', to]]) if (typeof time !== 'number' || !(time >= 0)) throw new Cannot(`copy takes { from, to }, both in seconds, and clip where the pose is from another: ${what} is ${JSON.stringify(time)}`)
    const name = Object.keys(out.clips).find((key) => key.toLowerCase() === String(source).trim().toLowerCase()) ?? source
    const only = objects ? new Set(meant(out, objects)) : null
    const side = mirror ? new Mirror(out) : null
    const pose = poseIn(out, name, from, clip, side).filter(([object]) => !only || only.has(object))
    if (!pose.length) throw new Cannot(`${name} moves none of ${objects?.join(', ') ?? 'its objects'}, so there is no pose of them to copy`)
    for (const [object, field, value] of pose) {
      const [goes, as] = side ? side.other(object, field) : [object, field]
      const last = before(out, clip, goes, as, to)
      out = put(out, clip, goes, as, to, side ? side.value(object, field, value, goes, last) : field === 'rotation' ? round3(onwards(value, last ?? value)) : value, ease, moments)
    }
    moments.push(to)
  }
  return out
}

// poseIn is all that a clip says at a time, [object, field, value] each, with what has to be said besides so that it is the
// same pose in the clip it goes to, and on its other side.
function poseIn(scene, name, time, clip, side) {
  const of = clipNamed(scene, name)
  if (time > of.length + 1e-9) throw new Cannot(`${name} ends at ${of.length} s, so it has no pose at ${time}`)
  const round = (of.play ?? 'loop') === 'loop'
  const still = (object, field) => [object, field, atRest(find(scene, object).object, field)]
  const pose = Object.entries(of.tracks).flatMap(([object, fields]) => Object.entries(fields).map(([field, keys]) => [object, field, valueAt(keys, time, round)]))
  // What the clip moves and the pose does not say is as it stands at rest there.
  if (name !== clip) for (const [object, fields] of Object.entries(scene.clips[clip].tracks)) for (const field of Object.keys(fields)) if (!of.tracks[object]?.[field]) pose.push(still(object, field))
  if (!side) return pose
  // What one side does and the other does not goes to the other, which stands at rest here.
  const has = new Set(pose.map(([object, field]) => `${object}\n${field}`))
  const others = pose.map(([object, field]) => side.other(object, field)).filter(([goes, as]) => !has.has(`${goes}\n${as}`))
  return [...pose, ...others.map(([goes, as]) => still(goes, as))]
}
const round3 = (value) => rounded(value, 3)

// ---- time

// delayed has the keys of some objects come later, or earlier below 0. In a loop they go on round its end.
export function delayed(scene, clip, list) {
  let out = scene
  for (const one of list) {
    const { objects, by } = one ?? {}
    if (!Array.isArray(objects) || typeof by !== 'number' || !Number.isFinite(by)) throw new Cannot('delay takes { objects: [names], by: seconds }')
    const { length, play = 'loop' } = out.clips[clip]
    if (Math.abs(by) >= length) throw new Cannot(`${clip} is ${length} s long: a delay is shorter than that, and ${by} is not`)
    const names = meant(out, objects).filter((name) => out.clips[clip].tracks[name])
    if (!names.length) throw new Cannot(`${clip} does not move ${objects.join(', ')}: it moves ${Object.keys(out.clips[clip].tracks).join(', ') || 'nothing'}`)
    for (const name of names) for (const [field, keys] of Object.entries(out.clips[clip].tracks[name])) out = track(out, clip, name, field, later(keys, by, length, play === 'loop', field))
  }
  return out
}

// later are the keys of a track so many seconds on.
function later(keys, by, length, loops, field) {
  if (keys.length < 2) return keys
  const list = (value) => [value].flat()
  const [first, last] = [list(keys[0][1]), list(keys.at(-1)[1])]
  // One that ends as it began, or whole rounds on, goes through its end without a jump.
  const gain = last.map((n, k) => n - first[k])
  const closes = gain.every((n) => Math.abs(field === 'rotation' ? n - 360 * Math.round(n / 360) : n) < 1e-3)
  const value = (time, rounds) => {
    const at = list(valueAt(keys, time, loops)).map((n, k) => n + rounds * gain[k])
    return typeof keys[0][1] === 'number' ? ms(at[0]) : rounded(at, 5)
  }
  if (!loops || !closes) {
    const moved = keys.map(([time, ...rest]) => [ms(time + by), ...rest])
    // What would stand before its beginning or after its end is cut off there.
    const inside = moved.filter(([time]) => time >= 0 && time <= length)
    if (moved[0][0] < 0 && !inside.some(([time]) => time === 0)) inside.unshift([0, value(-by, 0), ...easeAt(keys, -by)])
    if (moved.at(-1)[0] > length && !inside.some(([time]) => time === length)) inside.push([length, value(length - by, 0)])
    return inside
  }
  const shift = ((by % length) + length) % length
  const all = []
  for (const rounds of [-1, 0]) for (const [time, , ...ease] of keys.slice(0, -1)) all.push([ms(time + shift + rounds * length), value(time, rounds), ...ease])
  const inside = all.filter(([time]) => time >= 0 && time < length - 5e-4)
  // The seam lies at the clip's end as before: what it is there, it is at the beginning.
  const seam = ms(length - shift)
  if (!inside.length || inside[0][0] > 5e-4) inside.unshift([0, value(seam, -1), ...easeAt(keys, seam)])
  return [...inside, [length, value(seam, 0)]]
}
const easeAt = (keys, time) => {
  const [, , ease] = keys.findLast(([at]) => at <= time + 1e-9) ?? []
  // Half of a curve is another curve: only what is the same all the way stays so when it is cut.
  return ease === 'linear' || ease === 'hold' ? [ease] : []
}

const BACK = { 'ease-in': 'ease-out', 'ease-out': 'ease-in' }
const WILD = ['overshoot', 'bounce', 'elastic'] // no ease is one of these backwards: they go as moments
const MOMENTS = 16

// reversed is a clip that runs from its end to its beginning.
export function reversed(scene, clip) {
  const { length, tracks, ...rest } = clipNamed(scene, clip)
  const turn = (keys) => {
    const out = []
    for (let i = keys.length - 1; i >= 0; i--) {
      const at = ms(length - keys[i][0])
      const ease = keys[i - 1]?.[2]
      if (ease === 'hold') {
        // What stayed and then jumped jumps first and stays then.
        out.push([at, keys[i][1], 'linear'], [ms(Math.min(at + 0.001, length)), keys[i - 1][1], 'hold'])
        continue
      }
      if (WILD.includes(ease)) {
        const [from, to] = [keys[i - 1][0], keys[i][0]]
        for (let n = 0; n < MOMENTS; n++) {
          const time = to - ((to - from) * n) / MOMENTS
          out.push([ms(length - time), valueAt(keys, time), 'linear'])
        }
        continue
      }
      const back = Array.isArray(ease) ? [1 - ease[2], 1 - ease[3], 1 - ease[0], 1 - ease[1]].map((n) => rounded([n], 5)[0]) : (BACK[ease] ?? ease)
      out.push(back ? [at, keys[i][1], back] : [at, keys[i][1]])
    }
    return out
  }
  const others = Object.fromEntries(Object.entries(tracks).map(([name, fields]) => [name, Object.fromEntries(Object.entries(fields).map(([field, keys]) => [field, turn(keys)]))]))
  return withClip(scene, clip, { ...rest, length, tracks: others })
}


// repeated is a loop that goes round so many times in one: what is to go beside it may be longer than one round.
export function repeated(scene, clip, times) {
  const { length, tracks, ...rest } = clipNamed(scene, clip)
  const more = (keys, field) => {
    if (keys.length < 2) return keys
    const gain = field === 'rotation' ? keys.at(-1)[1].map((n, k) => 360 * Math.round((n - keys[0][1][k]) / 360)) : null
    // The last key of a round is the first one of the next.
    const ends = keys.at(-1)[0] >= length - 5e-4
    return Array.from({ length: times }, (_, n) => (ends && n < times - 1 ? keys.slice(0, -1) : keys).map(([time, value, ...ease]) => [ms(time + n * length), gain ? value.map((v, k) => v + n * gain[k]) : value, ...ease])).flat()
  }
  const all = Object.fromEntries(Object.entries(tracks).map(([name, fields]) => [name, Object.fromEntries(Object.entries(fields).map(([field, keys]) => [field, more(keys, field)]))]))
  return withClip(scene, clip, { ...rest, length: ms(length * times), tracks: all })
}
