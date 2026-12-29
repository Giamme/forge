// moves.js: a file's movements as clips of its parts, in keys that a person can go on with. A file knows only straight
// lines, so what somebody drew with three keys lies in it as a film of thirty pictures a second: it is put back into as few
// keys as say the same, and mostly those are the ones that it was drawn with.
import { fewer, valueAt } from '../anim/clip.js'
import { alike } from '../doc/fields.js'
import { MOST, freshName } from '../doc/scene.js'
import { SAME, clamp, inverse, product, rounded, seatOf } from '../geo/vec.js'
import { Box3, InterpolateDiscrete, InterpolateLinear, Vector3 } from '../vendor/three.js'

// How many keys a file's movements may have all together, and how many moments may be looked at to find them: in a model,
// whose text has to fit in its file, and in a file that is only looked at, which has to open at once.
export const MANY = { keys: 6000, work: 1_000_000 }
export const LOOKED = { keys: 60_000, work: 100_000 }

const STEP = 1 / 30
const FILM = 0.07 // seconds between two pictures of a film, at the most
const MOMENTS = 1200 // of a movement that are looked at
const JUMP = 0.001 // seconds that a jump takes
const SEEN = 32 // times as far from where it was as nobody sees: from here on somebody may
const FIELDS = { position: 'position', quaternion: 'rotation', scale: 'scale' }

// clipsOf are the clips that a file's movements make of its parts: { clips, coarse }. coarse says that they had to leave
// something out that somebody may see.
export function clipsOf(file, parts, { keys, work }) {
  const moves = movesOf(file, parts)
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
        const track = few.map(({ time, value }, i) => [ms(time) / 1000, rounded(value, 5), ...(soft || i === few.length - 1 ? [] : ['linear'])])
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
function movesOf({ three, clips }, parts) {
  if (!clips.length || !parts.length) return []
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
      return node && FIELDS[field] ? [{ node, field, track, value: track.createInterpolant() }] : []
    })
    const moved = new Set(moving.map((one) => one.node))
    const touched = parts.filter((one) => over(one).some((node) => moved.has(node)))
    if (!touched.length) continue
    const were = [...moved].map((node) => [node, node.position.clone(), node.quaternion.clone(), node.scale.clone()])
    const times = timesOf(clip, moving)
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
        return [{ name: one.name, field, moments, far, close: clamp(far * 0.002, least[field], least[field] * 10) }]
      })
    })
    if (lines.length) out.push({ name: freshName(new Set(out.map((one) => one.name)), clip.name || 'Movement'), length: ms(times.at(-1)) / 1000 || 1, lines })
  }
  return out
}

const widthOf = (list) => Math.max(...list) - Math.min(...list)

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

// softer tells moments by a few keys of a track that runs softly through them, never further off than `close`. It is null
// where that takes more than `most`, or more than budget.left moments to look at.
export function softer(moments, close, most, budget = { left: Infinity }) {
  const end = moments.length - 1
  // off is how far a track through some of the moments goes by those between two of them, as far as that matters.
  const off = (places, from, to, enough = Infinity) => {
    const keys = places.map((i) => [moments[i].time, moments[i].value])
    let far = 0
    for (let i = places[Math.max(0, from)]; i <= places[Math.min(places.length - 1, to)] && far < enough; i++) {
      const value = valueAt(keys, moments[i].time, true)
      moments[i].value.forEach((n, k) => (far = Math.max(far, Math.abs(n - value[k]))))
      budget.left--
    }
    return far
  }
  // better puts one more key between two of them, where it does the most: { places, far }.
  const better = (places, gap) => {
    let best = { far: Infinity }
    const attempt = (i) => {
      const tried = places.toSpliced(gap + 1, 0, i)
      const far = off(tried, gap - 1, gap + 3, best.far)
      if (far < best.far) best = { places: tried, far, i }
    }
    const [from, to] = [places[gap] + 1, places[gap + 1]]
    const step = Math.ceil((to - from) / 40)
    for (let i = from; i < to; i += step) attempt(i)
    if (step > 1) for (let i = Math.max(from, best.i - step + 1), last = Math.min(to, best.i + step); i < last; i++) attempt(i)
    return best
  }

  // It begins with keys where the numbers turn round, come to rest and go on.
  const lines = moments[0].value.map((_, k) => moments.map(({ value }) => value[k])).filter((line) => widthOf(line) > close)
  let places = [...new Set([0, end, ...lines.flatMap((line) => [...turns(line, close), ...rests(line, close)])])].sort((a, b) => a - b)
  // It gets one more for as long as it goes astray somewhere, and then those around that may stand better.
  const far = places.slice(1).map((_, gap) => off(places, gap, gap + 1))
  for (;;) {
    const gap = far.indexOf(Math.max(...far))
    if (far[gap] <= close) break
    if (places.length >= most || budget.left < 0) return null
    places = better(places, gap).places
    for (let round = 0, moved = true; moved && round < 4; round++) {
      moved = false
      for (let i = Math.max(1, gap - 1); i <= Math.min(places.length - 2, gap + 3); i++) {
        const now = off(places, i - 2, i + 2)
        if (now <= close) continue
        const other = better(places.toSpliced(i, 1), i - 1)
        if (other.far < now * 0.95) [places, moved] = [other.places, true]
      }
    }
    far.splice(gap, 0, 0)
    for (let i = Math.max(0, gap - 3); i < Math.min(far.length, gap + 6); i++) far[i] = off(places, i, i + 1)
  }
  // Now that they are all there, one may do for two of them, or none for one.
  for (let i = 1; i < places.length - 1 && budget.left > 0; ) {
    const without = places.toSpliced(i, 1)
    const less = off(without, i - 2, i + 1) <= close ? { places: without, far: 0 } : i < without.length - 1 ? better(without.toSpliced(i, 1), i - 1) : { far: Infinity }
    if (less.far <= close) [places, i] = [less.places, Math.max(1, i - 2)]
    else i++
  }
  return places.length > most ? null : places.map((i) => moments[i])
}

// turns are the places where a number turns round, and goes back by more than `close`.
function turns(line, close) {
  const out = []
  let [way, far] = [0, 0] // where it goes, and the furthest it came that way
  line.forEach((n, i) => {
    const on = n - line[far]
    if (way && on * way >= 0) far = i
    else if (Math.abs(on) > close) {
      if (way) out.push(far)
      ;[way, far] = [Math.sign(on), i]
    }
  })
  return out
}

// rests are the places where it comes to rest, and where it goes on.
function rests(line, close) {
  const out = []
  let since = 0
  for (let i = 1; i <= line.length; i++) {
    if (Math.abs(line[i] - line[since]) < close / 50) continue
    if (i - since > 3) out.push(since, i - 1)
    since = i
  }
  return out
}
