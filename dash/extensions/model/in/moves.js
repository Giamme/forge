// moves.js: a file's movements as clips of its parts, in keys that a person can go on with. A file knows only straight
// lines, so what somebody drew with three keys lies in it as a film of thirty pictures a second: it is put back into as few
// keys as say the same, and mostly those are the ones that it was drawn with.
import { fewer } from '../anim/clip.js'
import { softer, widthOf } from '../anim/soft.js'
import { alike } from '../doc/fields.js'
import { MOST, freshName } from '../doc/scene.js'
import { SAME, clamp, inverse, product, round, rounded, seatOf } from '../geo/vec.js'
import { Box3, InterpolateDiscrete, InterpolateLinear, Vector3 } from '../vendor/three.js'

// How many keys a file's movements may have all together, and how many moments may be looked at to find them: in a model,
// whose text has to fit in its file, and in a file that is only looked at, which has to open at once.
export const MANY = { keys: 6000, work: 1_000_000 }
const BONED = 15_000 // keys that a movement of bones may have: each of them has its own
export const LOOKED = { keys: 60_000, work: 100_000 }

const STEP = 1 / 30
const FILM = 0.07 // seconds between two pictures of a film, at the most
const MOMENTS = 1200 // of a movement that are looked at
const JUMP = 0.001 // seconds that a jump takes
const SEEN = 32 // times as far from where it was as nobody sees: from here on somebody may
const MUCH = 'morphTargetInfluences'
const FIELDS = { position: 'position', quaternion: 'rotation', scale: 'scale' }

// clipsOf are the clips that a file's movements make of its parts: { clips, coarse }. coarse says that they had to leave
// something out that somebody may see.
export function clipsOf(file, parts, { keys: many, work }, bodies = parts) {
  const keys = parts.some(({ node }) => node.isBone) ? Math.max(many, BONED) : many
  const moves = movesOf(file, parts, bodies)
  const lines = moves.flatMap((one) => one.lines)
  // written is all of them, each line as `how` tells it: { few, soft }, the moments that are keys, and whether it runs
  // softly between them.
  const written = (how) => {
    const clips = {}
    let [all, most] = [0, 0]
    for (const { name, length, lines } of moves) {
      const tracks = {}
      for (const line of lines) {
        const { few, soft } = how(line)
        const track = few.map(({ time, value }, i) => [ms(time) / 1000, line.much ? round(value[0], 4) : rounded(value, 5), ...(soft || i === few.length - 1 ? [] : ['linear'])])
        ;(tracks[line.name] ??= {})[line.field] = soft ? track : held(track)
        all += track.length
        most = Math.max(most, track.length)
      }
      clips[name] = { length, tracks }
    }
    return { clips, fits: most <= MOST.keys && all <= keys }
  }
  for (let wide = 1; wide === 1 || lines.some(({ far, close }) => close * wide < far / 8); wide *= 2) {
    const { clips, fits } = written(({ moments, close }) => {
      const straight = fewer(moments, close * wide)
      const given = Math.min(work, moments.length * 120)
      const budget = { left: given }
      const soft = straight.length > 2 && given > 0 ? softer(moments, close * wide, straight.length - 1, budget) : null
      work -= given - budget.left
      return soft ? { few: soft, soft: true } : { few: straight }
    })
    if (fits) return { clips, coarse: wide > SEEN }
  }
  // Too much goes on in it: each of them gets as many keys as there may be, evenly.
  const each = clamp(Math.floor(keys / lines.length), 2, MOST.keys)
  const even = ({ moments }) => (moments.length <= each ? moments : Array.from({ length: each }, (_, i) => moments[Math.round((i * (moments.length - 1)) / (each - 1))]))
  return { clips: written((line) => ({ few: even(line), soft: true })).clips, coarse: true }
}

// movesOf are a file's movements: [{ name, length, lines }], a line for each field of a part that moves: where it is at
// the moments that tell of it, how far it goes, and how close to that nobody sees a difference. What moves a part may be a
// node that has no name, or several, one in the other: so everything is put where it is at many moments, and what the
// parts do meanwhile is written down.
function movesOf({ three, clips }, parts, bodies) {
  if (!clips.length || !(parts.length || bodies.length)) return []
  const nodes = new Map()
  three.traverse((node) => {
    nodes.set(node.uuid, node)
    if (node.name && !nodes.has(node.name)) nodes.set(node.name, node)
  })
  const over = (one) => {
    const way = []
    for (let node = one.node; node && node !== one.up.node; node = node.parent) way.push(node)
    return way
  }
  const least = { position: Math.max(...new Box3().setFromObject(three).getSize(new Vector3()).toArray()) * 1e-4, rotation: 0.02, scale: 1e-4 }
  const out = []
  for (const clip of clips.slice(0, MOST.clips)) {
    const moving = clip.tracks.flatMap((track) => {
      const at = track.name.lastIndexOf('.')
      const [node, field] = [nodes.get(track.name.slice(0, at)), track.name.slice(at + 1)]
      return node && (FIELDS[field] || field === MUCH) ? [{ node, field, track, value: track.createInterpolant() }] : []
    })
    const formed = moving.filter(({ field }) => field === MUCH)
    for (const one of formed) moving.splice(moving.indexOf(one), 1)
    const moved = new Set(moving.map((one) => one.node))
    const touched = parts.filter((one) => over(one).some((node) => moved.has(node)))
    if (!touched.length && !formed.length) continue
    const were = [...moved].map((node) => [node, node.position.clone(), node.quaternion.clone(), node.scale.clone()])
    const times = timesOf(clip, [...moving, ...formed])
    const places = new Map(touched.map((one) => [one, []]))
    for (const time of times) {
      for (const { node, field, value } of moving) node[field].fromArray(value.evaluate(time))
      three.updateMatrixWorld(true)
      for (const one of touched) places.get(one).push(seatOf(product(product(inverse(one.up.node.matrixWorld.elements) ?? SAME, one.node.matrixWorld.elements), one.after), 6))
    }
    for (const [node, position, turn, scale] of were) {
      node.position.copy(position)
      node.quaternion.copy(turn)
      node.scale.copy(scale)
    }
    three.updateMatrixWorld(true)

    const lines = [...places].flatMap(([one, list]) => {
      const nodes = over(one)
      const all = moving.filter(({ node }) => nodes.includes(node))
      // Where one node alone moves it, its place, its turn and its size have their own times.
      const alone = nodes.length === 1 && one.after.slice(12, 15).every((n) => Math.abs(n) < 1e-9)
      return Object.values(FIELDS).flatMap((field) => {
        const moments = toldBy(alone ? all.filter((it) => FIELDS[it.field] === field) : all, times).map((i) => ({ time: times[i], value: list[i][field] }))
        if (field === 'rotation') onwards(moments, one.place.rotation)
        if (!moments.some(({ value }) => value.some((n, k) => Math.abs(n - one.place[field][k]) > least[field]))) return []
        const far = Math.max(...[0, 1, 2].map((k) => widthOf(moments.map(({ value }) => value[k]))))
        // What goes far may be a little further off, but not by much.
        // What hangs on a bone goes by many times as much as it is off.
        return [{ name: one.name, field, moments, far, close: one.node.isBone ? clamp(far * 0.0005, least[field] / 4, least[field] * 1.5) : clamp(far * 0.002, least[field], least[field] * 10) }]
      })
    })
    lines.push(...formsBy(formed, bodies, times))
    if (lines.length) out.push({ name: freshName(new Set(out.map((one) => one.name)), clip.name || 'Movement'), length: ms(times.at(-1)) / 1000 || 1, lines })
  }
  return out
}

// formsBy are the lines of the forms that bodies turn into: how much there is of each.
function formsBy(formed, bodies, times) {
  const out = []
  for (const part of bodies) {
    const seen = new Set()
    for (const move of formed) {
      const names = part.own?.includes(move.node) ? move.node.morphTargetDictionary : null
      if (!names) continue
      const values = toldBy([move], times).map((i) => ({ time: times[i], value: [...move.value.evaluate(times[i])] }))
      for (const [from, i] of Object.entries(names)) {
        const name = Object.entries(part.forms ?? {}).find(([, one]) => one.from === from)?.[0]
        if (!name || seen.has(name)) continue
        seen.add(name)
        const moments = values.map(({ time, value }) => ({ time, value: [clamp(value[i], -2, 2)] }))
        const rest = move.node.morphTargetInfluences[i] ?? 0
        if (moments.every(({ value: [n] }) => Math.abs(n - rest) < 1e-4)) continue
        out.push({ name: part.body ?? part.name, field: `form ${name}`, much: true, moments, far: widthOf(moments.map(({ value }) => value[0])), close: 1e-3 })
      }
    }
  }
  return out
}

// ---- the moments that are looked at --------------------------------------------------------------------------

const ms = (time) => Math.round(time * 1000)

// timesOf are the moments of a movement that are looked at: each key of it, and many between them where something turns or
// goes along a curve.
function timesOf({ duration }, moving) {
  const long = Math.min(duration, 3600)
  const times = new Map([[0, 0]]) // by their milliseconds, of which each has one
  const add = (time) => time <= long && !times.has(ms(time)) && times.set(ms(time), time)
  let even = new Set(moving.map((one) => one.node)).size > 1
  for (const { track, field } of moving) {
    const goes = track.getInterpolation()
    if (goes !== InterpolateDiscrete && (goes !== InterpolateLinear || field === 'quaternion')) even = true
    track.times.forEach((time, i) => {
      add(time)
      if (goes === InterpolateDiscrete && i && time - JUMP > track.times[i - 1]) add(time - JUMP)
    })
  }
  add(long)
  const step = Math.max(STEP, long / MOMENTS)
  if (even) for (let time = step; time < long; time += step) if (!times.has(ms(time) - 1) && !times.has(ms(time) + 1)) add(time)
  return [...times.values()].sort((a, b) => a - b)
}

// toldBy are the places of the times that tell something of what some tracks move: those of their keys, and those between
// two keys that are apart. Between two pictures of a film nothing is told: a straight line there only cuts the corner of
// what was drawn.
function toldBy(tracks, times) {
  const own = new Set(tracks.flatMap(({ track }) => [...track.times].map(ms)))
  const is = times.map((time) => own.has(ms(time)))
  let before = -Infinity
  const gap = times.map((time, i) => (is[i] ? (before = time) : before))
  let after = Infinity
  for (let i = times.length - 1; i >= 0; i--) gap[i] = (is[i] ? (after = times[i]) : after) - gap[i]
  return times.flatMap((_, i) => (is[i] || gap[i] > FILM ? [i] : []))
}

// onwards has three angles go on from those before: two sets of them, and whole rounds more or less, say the same turn.
function onwards(moments, first) {
  let last = first
  for (const one of moments) {
    const [x, y, z] = one.value
    const ways = [[x, y, z], [x + 180, 180 - y, z + 180]].map((way) => way.map((n, k) => n + 360 * Math.round((last[k] - n) / 360))) // prettier-ignore
    const far = ways.map((way) => way.reduce((sum, n, k) => sum + Math.abs(n - last[k]), 0))
    one.value = last = far[1] < far[0] - 1e-6 ? ways[1] : ways[0]
  }
}

// ---- the keys that say them ----------------------------------------------------------------------------------

// held has what stays as it is and then jumps hold until it does.
function held(keys) {
  const out = []
  keys.forEach((key, i) => {
    const [before, next] = [out.at(-1), keys[i + 1]]
    if (before && next && next[0] - key[0] < JUMP * 1.5 && alike(before[1], key[1])) before[2] = 'hold'
    else out.push(key)
  })
  return out
}
