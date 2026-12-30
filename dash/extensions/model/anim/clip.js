// clip.js: movement: where an object is at a moment of a clip, and a clip as evenly spaced moments for files that know
// no curves. A track is a list of keys [time, value] or [time, value, ease], in the order of their times.
import { alike } from '../doc/fields.js'
import { clamp, turnOf } from '../geo/vec.js'
import { easeOf } from './ease.js'

// valueAt is a track's value at a time. round says that the clip begins again at its end: a track that ends as it
// began goes through that place without a stop.
export function valueAt(keys, time, round = false) {
  // How much there is of a form is one number: it goes as a list of one does.
  if (typeof keys[0][1] === 'number') return valueAt(keys.map(([t, value, ...ease]) => [t, [value], ...ease]), time, round)[0]
  const last = keys.length - 1
  if (time <= keys[0][0] || last === 0) return keys[0][1]
  if (time >= keys[last][0]) return keys[last][1]
  let i = 0
  let high = last
  while (high - i > 1) {
    const middle = (i + high) >> 1
    if (keys[middle][0] <= time) i = middle
    else high = middle
  }
  const [from, to] = [keys[i], keys[i + 1]]
  const t = (time - from[0]) / (to[0] - from[0])
  if (from[2] && from[2] !== 'smooth') {
    const by = easeOf(from[2])(t)
    return from[1].map((n, k) => n + (to[1][k] - n) * by)
  }
  const wide = to[0] - from[0]
  const ring = round && alike(keys[0][1], keys[last][1])
  return from[1].map((a, k) => {
    const b = to[1][k]
    const [ma, mb] = [slopeAt(keys, i, k, ring) * wide, slopeAt(keys, i + 1, k, ring) * wide]
    const [t2, t3] = [t * t, t * t * t]
    return a * (2 * t3 - 3 * t2 + 1) + ma * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + mb * (t3 - t2)
  })
}

// slopeAt is how fast a smooth track goes through a key: never further than its two neighbours, so that it does not
// swing past a key, and not at all where it turns round or begins or ends.
function slopeAt(keys, i, k, ring) {
  const last = keys.length - 1
  const step = (a) => (a < 0 || a >= last ? null : keys[a][2] && keys[a][2] !== 'smooth' ? null : [keys[a + 1][0] - keys[a][0], (keys[a + 1][1][k] - keys[a][1][k]) / (keys[a + 1][0] - keys[a][0])])
  const before = ring && i === 0 ? step(last - 1) : step(i - 1)
  const after = ring && i === last ? step(0) : step(i)
  if (!before || !after) return 0
  const [[h0, s0], [h1, s1]] = [before, after]
  if (s0 * s1 <= 0) return 0
  const p = Math.abs((s0 * h1 + s1 * h0) / (h0 + h1))
  return Math.sign(s0) * 2 * Math.min(Math.abs(s0), Math.abs(s1), p / 2)
}

// poseAt is where every object of a clip is at a time: { name: { position, rotation, scale } }, of each only what moves.
export function poseAt(clip, time) {
  const out = {}
  const round = (clip.play ?? 'loop') === 'loop'
  for (const [name, tracks] of Object.entries(clip.tracks)) {
    out[name] = {}
    for (const [field, keys] of Object.entries(tracks)) out[name][field] = valueAt(keys, time, round)
  }
  return out
}

// placeIn is the time in a clip after it has played for some seconds.
export function placeIn({ length, play = 'loop' }, seconds) {
  if (play === 'once') return Math.min(seconds, length)
  if (play === 'swing') {
    const at = seconds % (length * 2)
    return at <= length ? at : length * 2 - at
  }
  return seconds % length
}

export const lastKey = (clip) => Math.max(0, ...Object.values(clip.tracks).flatMap((tracks) => Object.values(tracks).map((keys) => keys[keys.length - 1][0])))

// ---- for files -----------------------------------------------------------------------------------------------

const STEP = 1 / 30

// baked is a track as moments with straight lines between them: { times, values }, turns as quaternions. A clip that
// swings goes there and back. step is how far apart they are at the most where it goes along a curve, in seconds.
export function baked(clip, field, keys, step = STEP) {
  const round = (clip.play ?? 'loop') === 'loop'
  const times = new Set()
  keys.forEach((key, i) => {
    times.add(key[0])
    const next = keys[i + 1]
    if (!next) return
    const long = next[0] - key[0]
    if (key[2] === 'hold') return times.add(next[0] - Math.min(0.001, long / 2))
    // Between two keys at one speed nothing is needed, but a turn of more than a third of a round has more than one way.
    const wide = field === 'rotation' ? Math.max(...next[1].map((n, k) => Math.abs(n - key[1][k]))) : 0
    const steps = key[2] === 'linear' ? Math.ceil(wide / 30) : Math.max(Math.ceil(long / step), Math.ceil(wide / 30))
    for (let i = 1; i < steps; i++) times.add(key[0] + (long * i) / steps)
  })
  const own = new Set(keys.map(([time]) => time))
  const moments = [...times].sort((a, b) => a - b).map((time) => ({ time, value: field === 'rotation' ? turnOf(valueAt(keys, time, round)) : [valueAt(keys, time, round)].flat(), stays: own.has(time) }))
  if (field === 'rotation') near(moments)
  const few = fewer(moments, field === 'rotation' ? 1e-4 : 1e-5)
  return clip.play === 'swing' ? [...few, ...few.slice(0, -1).reverse().map(({ time, value }) => ({ time: clip.length * 2 - time, value }))] : few
}

// sampled are the moments of a turn that no key says, such as that of a bone that reaches: at(seconds) is a quaternion, after
// so many seconds of the clip.
export function sampled(clip, at) {
  const { length, play = 'loop' } = clip
  const whole = play === 'swing' ? length * 2 : length
  const count = clamp(Math.ceil(whole * PACE), 2, 7200)
  // The very end of one that begins again is its beginning.
  const last = play === 'once' ? whole : whole * (1 - 1e-9)
  const moments = Array.from({ length: count + 1 }, (_, i) => ({ time: (whole * i) / count, value: at(i === count ? last : (whole * i) / count) }))
  near(moments)
  const few = fewer(moments, 1e-4)
  const [first] = few
  return few.every(({ value }) => value.every((n, k) => Math.abs(n - first.value[k]) < 1e-6)) ? [first] : few
}
const PACE = 60 // moments a second

// near has every quaternion be the one of the two that say the same turn that is nearer to that before it.
function near(moments) {
  for (let i = 1; i < moments.length; i++) if (moments[i].value.reduce((sum, n, k) => sum + n * moments[i - 1].value[k], 0) < 0) moments[i].value = moments[i].value.map((n) => -n)
}

// fewer leaves out the moments that lie on a straight line between those that stay, or as near to it as `close`. One that
// says that it stays does so all the same.
export function fewer(moments, close) {
  if (moments.length < 3) return moments
  const out = [moments[0]]
  // How steep a line from the last one that stays may be, for each number, so that it goes by all since.
  let steep = null
  const begin = () => (steep = moments[0].value.map(() => [-Infinity, Infinity]))
  begin()
  for (let i = 1; i < moments.length; i++) {
    const { time, value } = moments[i]
    const slope = () => value.map((n, k) => (n - out.at(-1).value[k]) / (time - out.at(-1).time))
    if ((i > 1 && moments[i - 1].stays) || slope().some((n, k) => n < steep[k][0] || n > steep[k][1])) {
      out.push(moments[i - 1])
      begin()
    }
    const wide = close / (time - out.at(-1).time)
    slope().forEach((n, k) => (steep[k] = [Math.max(steep[k][0], n - wide), Math.min(steep[k][1], n + wide)]))
  }
  return [...out, moments.at(-1)]
}
